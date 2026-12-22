use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use bitaria_output::AudioOutputSink;
use bitaria_protocol::{
    AudioQualityTier, AuthSessionStatus, LyricBundle, PlayableItem, PlaybackProgressSnapshot,
    PlaylistDetail, PlaylistSummary, ProviderHandshake, QrLoginTicket, QrPollState, SearchCategory,
    SearchPage, TrackSummary,
};
use bitaria_provider::NeteaseProviderClient;
use bitaria_session::{PlaybackSessionController, SessionEvent, SessionMediaSource};

use crate::config::{CoreConfig, PlaybackSettings};
use crate::error::CoreError;
use crate::queue::{CoreEvent, QueueSnapshot};

const MAX_AUTO_RECOVERY_ATTEMPTS: u32 = 2;

struct CoreState {
    queue: Vec<PlayableItem>,
    current_index: Option<usize>,
    settings: PlaybackSettings,
    ffmpeg_bin: Option<PathBuf>,
    url_expiry_margin_ms: u64,
    active_stream_expires_at_ms: Option<u64>,
    preloaded_index: Option<usize>,
    preloaded_expires_at_ms: Option<u64>,
    recovery_attempts: u32,
}

#[derive(Default)]
struct CoreEventHub {
    subscribers: Mutex<Vec<Sender<CoreEvent>>>,
}

impl CoreEventHub {
    fn subscribe(&self) -> Receiver<CoreEvent> {
        let (tx, rx) = mpsc::channel();
        self.subscribers
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .push(tx);
        rx
    }

    fn publish(&self, event: CoreEvent) {
        let mut guard = self.subscribers.lock().unwrap_or_else(|p| p.into_inner());
        guard.retain(|tx| tx.send(event.clone()).is_ok());
    }
}

pub(crate) struct CoreInner {
    pub(crate) provider: Arc<NeteaseProviderClient>,
    session: PlaybackSessionController,
    state: Arc<Mutex<CoreState>>,
    hub: Arc<CoreEventHub>,
    coordinator_stop: Arc<AtomicBool>,
    coordinator: Mutex<Option<JoinHandle<()>>>,
}

impl Drop for CoreInner {
    fn drop(&mut self) {
        self.coordinator_stop.store(true, Ordering::Release);
        self.session.shutdown();
        if let Some(handle) = self
            .coordinator
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .take()
            && handle.thread().id() != thread::current().id()
        {
            let _ = handle.join();
        }
        self.provider.host().shutdown();
    }
}

#[derive(Clone)]
pub struct BitAriaCore {
    pub(crate) inner: Arc<CoreInner>,
}

impl BitAriaCore {
    pub fn new(config: CoreConfig) -> Result<Self, CoreError> {
        let session = PlaybackSessionController::new_platform_default()?;
        Self::with_session(config, session)
    }

    pub fn with_sink(
        config: CoreConfig,
        sink: Box<dyn AudioOutputSink>,
    ) -> Result<Self, CoreError> {
        let session = PlaybackSessionController::new(sink)?;
        Self::with_session(config, session)
    }

    fn with_session(
        config: CoreConfig,
        session: PlaybackSessionController,
    ) -> Result<Self, CoreError> {
        let provider = Arc::new(
            NeteaseProviderClient::new(config.provider_launch, config.vault)
                .with_default_timeout(config.provider_timeout),
        );
        let state = Arc::new(Mutex::new(CoreState {
            queue: Vec::new(),
            current_index: None,
            settings: config.settings,
            ffmpeg_bin: config.ffmpeg_bin,
            url_expiry_margin_ms: config.url_expiry_margin_ms,
            active_stream_expires_at_ms: None,
            preloaded_index: None,
            preloaded_expires_at_ms: None,
            recovery_attempts: 0,
        }));
        let hub = Arc::new(CoreEventHub::default());
        let coordinator_stop = Arc::new(AtomicBool::new(false));
        let session_rx = session.subscribe();

        let coord_provider = Arc::clone(&provider);
        let coord_session = session.clone();
        let coord_state = Arc::clone(&state);
        let coord_hub = Arc::clone(&hub);
        let coord_stop = Arc::clone(&coordinator_stop);

        let handle = thread::Builder::new()
            .name("bitaria-core-coordinator".to_string())
            .spawn(move || {
                run_coordinator(
                    session_rx,
                    coord_stop,
                    coord_provider,
                    coord_session,
                    coord_state,
                    coord_hub,
                );
            })
            .map_err(|err| CoreError::Session(bitaria_session::SessionError::WorkerSpawn(err)))?;

        Ok(Self {
            inner: Arc::new(CoreInner {
                provider,
                session,
                state,
                hub,
                coordinator_stop,
                coordinator: Mutex::new(Some(handle)),
            }),
        })
    }

    pub fn subscribe_events(&self) -> Receiver<CoreEvent> {
        self.inner.hub.subscribe()
    }

    pub fn progress_snapshot(&self) -> PlaybackProgressSnapshot {
        self.inner.session.snapshot()
    }

    pub fn queue_snapshot(&self) -> QueueSnapshot {
        let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
        QueueSnapshot {
            items: guard.queue.clone(),
            current_index: guard.current_index,
        }
    }

    pub fn playback_settings(&self) -> PlaybackSettings {
        self.inner
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .settings
            .clone()
    }

    pub fn set_quality_tier(&self, tier: AudioQualityTier) -> PlaybackSettings {
        let (out, active_online) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            let changed = guard.settings.quality_tier != tier;
            guard.settings.quality_tier = tier;
            guard.preloaded_index = None;
            guard.preloaded_expires_at_ms = None;
            let active = if changed {
                guard.current_index.and_then(|idx| {
                    let item = guard.queue.get(idx)?.clone();
                    matches!(item, PlayableItem::ProviderTrack { .. }).then_some((
                        idx,
                        item,
                        guard.queue.len(),
                    ))
                })
            } else {
                None
            };
            (guard.settings.clone(), active)
        };
        let _ = self.inner.session.clear_preloaded_next();

        if let Some((index, item, queue_len)) = active_online {
            let snap = self.inner.session.snapshot();
            let is_active_phase = matches!(
                snap.phase,
                bitaria_protocol::PlaybackPhase::Playing | bitaria_protocol::PlaybackPhase::Paused
            );
            if is_active_phase {
                let was_paused = matches!(snap.phase, bitaria_protocol::PlaybackPhase::Paused);
                let resume_ms = snap.position_ms;
                match load_index_into_session(
                    &self.inner.provider,
                    &self.inner.session,
                    &self.inner.state,
                    &self.inner.hub,
                    index,
                    item,
                    queue_len,
                    Some(resume_ms),
                ) {
                    Ok(()) => {
                        if was_paused {
                            let _ = self.inner.session.pause();
                        }
                    }
                    Err(err) => {
                        self.inner.hub.publish(CoreEvent::CoreError {
                            message: format!("dynamic quality switch failed: {err}"),
                        });
                    }
                }
            }
        }
        out
    }

    pub fn set_allow_unblock(&self, allow_unblock: bool) -> PlaybackSettings {
        let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
        guard.settings.allow_unblock = allow_unblock;
        guard.preloaded_index = None;
        guard.preloaded_expires_at_ms = None;
        let out = guard.settings.clone();
        drop(guard);
        let _ = self.inner.session.clear_preloaded_next();
        out
    }

    pub fn set_scrobble_enabled(&self, enabled: bool) -> PlaybackSettings {
        let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
        guard.settings.scrobble_enabled = enabled;
        guard.settings.clone()
    }

    pub fn handshake(&self) -> Result<ProviderHandshake, CoreError> {
        Ok(self.inner.provider.handshake()?)
    }

    pub fn import_cookies(&self, cookie_snapshot: &str) -> Result<(), CoreError> {
        self.inner.provider.import_cookies(cookie_snapshot)?;
        if let Ok(status) = self.inner.provider.auth_status() {
            self.inner.hub.publish(CoreEvent::AuthChanged { status });
        }
        Ok(())
    }

    pub fn qr_create(&self) -> Result<QrLoginTicket, CoreError> {
        Ok(self.inner.provider.qr_create()?)
    }

    pub fn qr_poll(&self, unikey: &str) -> Result<QrPollState, CoreError> {
        let state = self.inner.provider.qr_poll(unikey)?;
        if matches!(state, QrPollState::Authorized { .. })
            && let Ok(status) = self.inner.provider.auth_status()
        {
            self.inner.hub.publish(CoreEvent::AuthChanged { status });
        }
        Ok(state)
    }

    pub fn auth_status(&self) -> Result<AuthSessionStatus, CoreError> {
        Ok(self.inner.provider.auth_status()?)
    }

    pub fn auth_refresh(&self) -> Result<String, CoreError> {
        Ok(self.inner.provider.auth_refresh()?)
    }

    pub fn auth_logout(&self) -> Result<(), CoreError> {
        self.inner.provider.auth_logout()?;
        self.inner.hub.publish(CoreEvent::AuthChanged {
            status: AuthSessionStatus {
                logged_in: false,
                user_id: None,
                nickname: None,
                avatar_url: None,
                vip_type: None,
            },
        });
        Ok(())
    }

    pub fn search(
        &self,
        keywords: &str,
        category: SearchCategory,
        limit: u32,
        offset: u32,
    ) -> Result<SearchPage, CoreError> {
        Ok(self
            .inner
            .provider
            .search(keywords, category, limit, offset)?)
    }

    pub fn user_playlists(
        &self,
        uid: Option<&str>,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<PlaylistSummary>, CoreError> {
        Ok(self.inner.provider.user_playlists(uid, limit, offset)?)
    }

    pub fn playlist_detail(&self, id: &str) -> Result<PlaylistDetail, CoreError> {
        Ok(self.inner.provider.playlist_detail(id)?)
    }

    pub fn daily_recommend(&self) -> Result<Vec<TrackSummary>, CoreError> {
        Ok(self.inner.provider.daily_recommend()?)
    }

    pub fn personal_fm(&self) -> Result<Vec<TrackSummary>, CoreError> {
        Ok(self.inner.provider.personal_fm()?)
    }

    pub fn cloud_tracks(&self, limit: u32, offset: u32) -> Result<SearchPage, CoreError> {
        Ok(self.inner.provider.cloud_tracks(limit, offset)?)
    }

    pub fn podcast_episodes(
        &self,
        radio_id: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<TrackSummary>, CoreError> {
        Ok(self
            .inner
            .provider
            .podcast_episodes(radio_id, limit, offset)?)
    }

    pub fn lyric(&self, id: &str, is_cloud: bool) -> Result<LyricBundle, CoreError> {
        Ok(self.inner.provider.lyric(id, is_cloud)?)
    }

    pub fn scrobble(
        &self,
        id: &str,
        source_id: &str,
        played_seconds: u64,
    ) -> Result<(), CoreError> {
        Ok(self
            .inner
            .provider
            .scrobble(id, source_id, played_seconds)?)
    }

    pub fn replace_queue_and_play(
        &self,
        items: Vec<PlayableItem>,
        start_index: usize,
    ) -> Result<PlaybackProgressSnapshot, CoreError> {
        if items.is_empty() {
            return Err(CoreError::EmptyQueue);
        }
        if start_index >= items.len() {
            return Err(CoreError::QueueIndexOutOfBounds {
                index: start_index,
                len: items.len(),
            });
        }
        {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            guard.queue = items;
            guard.current_index = None;
            guard.preloaded_index = None;
            guard.preloaded_expires_at_ms = None;
            guard.active_stream_expires_at_ms = None;
            guard.recovery_attempts = 0;
        }
        let _ = self.inner.session.clear_preloaded_next();
        self.play_index(start_index)
    }

    pub fn enqueue(&self, item: PlayableItem) -> QueueSnapshot {
        let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
        guard.queue.push(item);
        let snap = QueueSnapshot {
            items: guard.queue.clone(),
            current_index: guard.current_index,
        };
        let cur = guard.current_index;
        let len = guard.queue.len();
        drop(guard);
        let _ = self.inner.session.set_queue_context(cur, len);
        snap
    }

    pub fn play_item_now(&self, item: PlayableItem) -> Result<PlaybackProgressSnapshot, CoreError> {
        self.replace_queue_and_play(vec![item], 0)
    }

    pub fn play_local_file(
        &self,
        path: impl Into<String>,
    ) -> Result<PlaybackProgressSnapshot, CoreError> {
        let raw_path = path.into();
        let trimmed = raw_path.trim();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidPath("path must not be empty".to_string()));
        }
        let title = PathBuf::from(trimmed)
            .file_name()
            .and_then(|n| n.to_str())
            .map(ToOwned::to_owned);
        self.play_item_now(PlayableItem::LocalFile {
            path: trimmed.to_string(),
            title,
        })
    }

    pub fn play_index(&self, index: usize) -> Result<PlaybackProgressSnapshot, CoreError> {
        let (item, queue_len) = {
            let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            if guard.queue.is_empty() {
                return Err(CoreError::EmptyQueue);
            }
            if index >= guard.queue.len() {
                return Err(CoreError::QueueIndexOutOfBounds {
                    index,
                    len: guard.queue.len(),
                });
            }
            (guard.queue[index].clone(), guard.queue.len())
        };

        load_index_into_session(
            &self.inner.provider,
            &self.inner.session,
            &self.inner.state,
            &self.inner.hub,
            index,
            item,
            queue_len,
            None,
        )?;
        Ok(self.inner.session.snapshot())
    }

    pub fn next_track(&self) -> Result<PlaybackProgressSnapshot, CoreError> {
        let next_idx = {
            let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            if guard.queue.is_empty() {
                return Err(CoreError::EmptyQueue);
            }
            match guard.current_index {
                Some(idx) if idx + 1 < guard.queue.len() => idx + 1,
                Some(idx) => {
                    return Err(CoreError::QueueIndexOutOfBounds {
                        index: idx + 1,
                        len: guard.queue.len(),
                    });
                }
                None => 0,
            }
        };
        self.play_index(next_idx)
    }

    pub fn prev_track(&self) -> Result<PlaybackProgressSnapshot, CoreError> {
        let prev_idx = {
            let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            if guard.queue.is_empty() {
                return Err(CoreError::EmptyQueue);
            }
            match guard.current_index {
                Some(idx) if idx > 0 => idx - 1,
                _ => 0,
            }
        };
        self.play_index(prev_idx)
    }

    pub fn pause(&self) -> Result<PlaybackProgressSnapshot, CoreError> {
        self.inner.session.pause()?;
        Ok(self.inner.session.snapshot())
    }

    pub fn resume(&self) -> Result<PlaybackProgressSnapshot, CoreError> {
        if let Some((index, item, queue_len, pos_ms)) = self.expired_current_track(None) {
            load_index_into_session(
                &self.inner.provider,
                &self.inner.session,
                &self.inner.state,
                &self.inner.hub,
                index,
                item.clone(),
                queue_len,
                Some(pos_ms),
            )?;
            self.inner.hub.publish(CoreEvent::StreamRecovered {
                item,
                position_ms: pos_ms,
            });
            return Ok(self.inner.session.snapshot());
        }
        self.inner.session.resume()?;
        Ok(self.inner.session.snapshot())
    }

    pub fn seek(&self, target_ms: u64) -> Result<PlaybackProgressSnapshot, CoreError> {
        if let Some((index, item, queue_len, _)) = self.expired_current_track(Some(target_ms)) {
            load_index_into_session(
                &self.inner.provider,
                &self.inner.session,
                &self.inner.state,
                &self.inner.hub,
                index,
                item.clone(),
                queue_len,
                Some(target_ms),
            )?;
            self.inner.hub.publish(CoreEvent::StreamRecovered {
                item,
                position_ms: target_ms,
            });
            return Ok(self.inner.session.snapshot());
        }

        match self.inner.session.seek(target_ms) {
            Ok(()) => Ok(self.inner.session.snapshot()),
            Err(err) if err.is_http_forbidden() => {
                let maybe_current = {
                    let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
                    guard.current_index.and_then(|idx| {
                        let item = guard.queue.get(idx)?.clone();
                        matches!(item, PlayableItem::ProviderTrack { .. }).then_some((
                            idx,
                            item,
                            guard.queue.len(),
                        ))
                    })
                };
                if let Some((index, item, queue_len)) = maybe_current {
                    load_index_into_session(
                        &self.inner.provider,
                        &self.inner.session,
                        &self.inner.state,
                        &self.inner.hub,
                        index,
                        item.clone(),
                        queue_len,
                        Some(target_ms),
                    )?;
                    self.inner.hub.publish(CoreEvent::StreamRecovered {
                        item,
                        position_ms: target_ms,
                    });
                    return Ok(self.inner.session.snapshot());
                }
                Err(CoreError::Session(err))
            }
            Err(err) => Err(CoreError::Session(err)),
        }
    }

    pub fn stop(&self) -> Result<PlaybackProgressSnapshot, CoreError> {
        {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            guard.preloaded_index = None;
            guard.preloaded_expires_at_ms = None;
            guard.active_stream_expires_at_ms = None;
            guard.recovery_attempts = 0;
        }
        self.inner.session.stop()?;
        Ok(self.inner.session.snapshot())
    }

    pub fn shutdown(&self) {
        self.inner.coordinator_stop.store(true, Ordering::Release);
        self.inner.session.shutdown();
        if let Some(handle) = self
            .inner
            .coordinator
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .take()
            && handle.thread().id() != thread::current().id()
        {
            let _ = handle.join();
        }
        self.inner.provider.host().shutdown();
    }

    fn expired_current_track(
        &self,
        override_pos_ms: Option<u64>,
    ) -> Option<(usize, PlayableItem, usize, u64)> {
        let now_ms = current_unix_ms();
        let (index, item, queue_len) = {
            let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            let expires_at = guard.active_stream_expires_at_ms?;
            if now_ms.saturating_add(guard.url_expiry_margin_ms) < expires_at {
                return None;
            }
            let idx = guard.current_index?;
            let item = guard.queue.get(idx)?.clone();
            if !matches!(item, PlayableItem::ProviderTrack { .. }) {
                return None;
            }
            (idx, item, guard.queue.len())
        };
        let pos_ms = override_pos_ms.unwrap_or_else(|| self.inner.session.snapshot().position_ms);
        Some((index, item, queue_len, pos_ms))
    }
}

fn current_unix_ms() -> u64 {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    u64::try_from(millis).unwrap_or(u64::MAX)
}

fn resolve_source_for_item(
    provider: &NeteaseProviderClient,
    item: &PlayableItem,
    settings: &PlaybackSettings,
    ffmpeg_bin: Option<&PathBuf>,
) -> Result<(SessionMediaSource, Option<u64>), CoreError> {
    match item {
        PlayableItem::LocalFile { path, .. } => {
            let source =
                SessionMediaSource::local_file(path).with_optional_ffmpeg_bin(ffmpeg_bin.cloned());
            Ok((source, None))
        }
        PlayableItem::ProviderTrack { track } => {
            let stream = provider.resolve_stream(
                &track.id,
                settings.quality_tier,
                settings.allow_unblock,
            )?;
            let expires_at = stream.expires_at_unix_ms;
            let source = SessionMediaSource::remote_stream(stream, Some(settings.quality_tier))
                .with_optional_ffmpeg_bin(ffmpeg_bin.cloned());
            Ok((source, expires_at))
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn load_index_into_session(
    provider: &NeteaseProviderClient,
    session: &PlaybackSessionController,
    state: &Mutex<CoreState>,
    hub: &CoreEventHub,
    index: usize,
    item: PlayableItem,
    queue_len: usize,
    start_offset_ms: Option<u64>,
) -> Result<(), CoreError> {
    let (settings, ffmpeg_bin) = {
        let guard = state.lock().unwrap_or_else(|p| p.into_inner());
        (guard.settings.clone(), guard.ffmpeg_bin.clone())
    };
    let (source, expires_at) =
        resolve_source_for_item(provider, &item, &settings, ffmpeg_bin.as_ref())?;

    {
        let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
        guard.current_index = Some(index);
        guard.active_stream_expires_at_ms = expires_at;
        guard.preloaded_index = None;
        guard.preloaded_expires_at_ms = None;
        if start_offset_ms.is_none() {
            guard.recovery_attempts = 0;
        }
    }

    session.set_queue_context(Some(index), queue_len)?;
    session.load_and_play(item.clone(), source, start_offset_ms)?;

    let snap = session.snapshot();
    hub.publish(CoreEvent::TrackChanged {
        item,
        queue_index: Some(index),
        queue_len,
        signal_path: snap.signal_path,
    });
    Ok(())
}

fn run_coordinator(
    rx: Receiver<SessionEvent>,
    stop_flag: Arc<AtomicBool>,
    provider: Arc<NeteaseProviderClient>,
    session: PlaybackSessionController,
    state: Arc<Mutex<CoreState>>,
    hub: Arc<CoreEventHub>,
) {
    loop {
        if stop_flag.load(Ordering::Acquire) {
            break;
        }
        let event = match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(evt) => evt,
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => break,
        };
        if stop_flag.load(Ordering::Acquire) {
            break;
        }
        match event {
            SessionEvent::Progress(snapshot) => {
                hub.publish(CoreEvent::Progress { snapshot });
            }
            SessionEvent::PreloadWindowReached { .. } => {
                handle_preload_window(&provider, &session, &state, &hub);
            }
            SessionEvent::TrackTransitioned {
                item, signal_path, ..
            } => {
                let maybe_advanced = {
                    let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
                    if let Some(cur) = guard.current_index
                        && guard.queue.get(cur) == Some(&item)
                    {
                        None
                    } else {
                        let next_idx = guard
                            .preloaded_index
                            .filter(|&i| guard.queue.get(i) == Some(&item))
                            .or_else(|| {
                                guard
                                    .current_index
                                    .map(|i| i + 1)
                                    .filter(|&i| guard.queue.get(i) == Some(&item))
                            });
                        if let Some(valid_idx) = next_idx {
                            guard.current_index = Some(valid_idx);
                            guard.active_stream_expires_at_ms =
                                guard.preloaded_expires_at_ms.take();
                            guard.preloaded_index = None;
                            guard.recovery_attempts = 0;
                            Some((valid_idx, guard.queue.len()))
                        } else {
                            None
                        }
                    }
                };
                if let Some((new_idx, queue_len)) = maybe_advanced {
                    let _ = session.set_queue_context(Some(new_idx), queue_len);
                    hub.publish(CoreEvent::TrackChanged {
                        item,
                        queue_index: Some(new_idx),
                        queue_len,
                        signal_path,
                    });
                }
            }
            SessionEvent::TrackEnded => {
                let maybe_next = {
                    let guard = state.lock().unwrap_or_else(|p| p.into_inner());
                    guard.current_index.and_then(|idx| {
                        let next_idx = idx + 1;
                        let item = guard.queue.get(next_idx)?.clone();
                        Some((next_idx, item, guard.queue.len()))
                    })
                };
                if let Some((next_idx, next_item, queue_len)) = maybe_next
                    && let Err(err) = load_index_into_session(
                        &provider, &session, &state, &hub, next_idx, next_item, queue_len, None,
                    )
                {
                    hub.publish(CoreEvent::CoreError {
                        message: err.to_string(),
                    });
                }
            }
            SessionEvent::StreamFailed {
                is_http_forbidden,
                position_ms,
                message,
            } => {
                if is_http_forbidden
                    && try_recover_forbidden_stream(&provider, &session, &state, &hub, position_ms)
                {
                    continue;
                }
                hub.publish(CoreEvent::CoreError { message });
            }
        }
    }
}

fn handle_preload_window(
    provider: &NeteaseProviderClient,
    session: &PlaybackSessionController,
    state: &Mutex<CoreState>,
    hub: &CoreEventHub,
) {
    let maybe_target = {
        let guard = state.lock().unwrap_or_else(|p| p.into_inner());
        let Some(cur) = guard.current_index else {
            return;
        };
        let next_idx = cur + 1;
        if guard.preloaded_index == Some(next_idx) {
            return;
        }
        let Some(next_item) = guard.queue.get(next_idx).cloned() else {
            return;
        };
        Some((
            next_idx,
            next_item,
            guard.settings.clone(),
            guard.ffmpeg_bin.clone(),
        ))
    };

    let Some((next_idx, next_item, settings, ffmpeg_bin)) = maybe_target else {
        return;
    };

    match resolve_source_for_item(provider, &next_item, &settings, ffmpeg_bin.as_ref()) {
        Ok((next_source, next_expires_at)) => {
            if session.preload_next(next_item, next_source).is_ok() {
                let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
                guard.preloaded_index = Some(next_idx);
                guard.preloaded_expires_at_ms = next_expires_at;
            }
        }
        Err(err) => {
            hub.publish(CoreEvent::CoreError {
                message: format!("failed preloading next track: {err}"),
            });
        }
    }
}

fn try_recover_forbidden_stream(
    provider: &NeteaseProviderClient,
    session: &PlaybackSessionController,
    state: &Mutex<CoreState>,
    hub: &CoreEventHub,
    position_ms: u64,
) -> bool {
    let maybe_target = {
        let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
        if guard.recovery_attempts >= MAX_AUTO_RECOVERY_ATTEMPTS {
            return false;
        }
        let Some(cur) = guard.current_index else {
            return false;
        };
        let Some(item) = guard.queue.get(cur).cloned() else {
            return false;
        };
        if !matches!(item, PlayableItem::ProviderTrack { .. }) {
            return false;
        }
        guard.recovery_attempts += 1;
        Some((cur, item, guard.queue.len()))
    };

    let Some((index, item, queue_len)) = maybe_target else {
        return false;
    };

    match load_index_into_session(
        provider,
        session,
        state,
        hub,
        index,
        item.clone(),
        queue_len,
        Some(position_ms),
    ) {
        Ok(()) => {
            hub.publish(CoreEvent::StreamRecovered { item, position_ms });
            true
        }
        Err(err) => {
            hub.publish(CoreEvent::CoreError {
                message: format!("stream 403 recovery failed: {err}"),
            });
            false
        }
    }
}
