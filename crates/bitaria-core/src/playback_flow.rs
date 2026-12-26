use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use bitaria_protocol::{AudioQualityTier, DEFAULT_LEGACY_PROVIDER_ID, PlayableItem, TrackSummary};
use bitaria_provider::{
    CredentialVault, NeteaseProviderClient, ProviderLaunchConfig, ProviderRegistry,
};
use bitaria_session::{
    PlaybackSessionController, SessionEvent, SessionMediaSource, StreamCacheSpec,
};

use crate::config::{PlaybackSettings, resolve_effective_download_dir};
use crate::beat_grid_service::BeatGridService;
use crate::error::CoreError;
use crate::hooks::HookPipeline;
use crate::local_library::LocalLibrarySnapshot;
use crate::preferences::{PersistedPlaybackSession, save_playback_session};
use crate::queue::{CoreEvent, resolve_auto_next_index};

const MAX_AUTO_RECOVERY_ATTEMPTS: u32 = 2;
const PLAYBACK_PERSIST_INTERVAL_MS: u64 = 5_000;

pub(crate) struct CoreState {
    pub(crate) queue: Vec<PlayableItem>,
    pub(crate) current_index: Option<usize>,
    pub(crate) shuffle_order: Vec<usize>,
    pub(crate) settings: PlaybackSettings,
    pub(crate) preferences_path: Option<PathBuf>,
    pub(crate) playback_session_path: Option<PathBuf>,
    pub(crate) restored_position_ms: Option<u64>,
    pub(crate) last_persisted_pos_ms: u64,
    pub(crate) last_persisted_at_ms: u64,
    pub(crate) local_library: LocalLibrarySnapshot,
    pub(crate) local_library_cache_path: Option<PathBuf>,
    pub(crate) audio_cache_dir: Option<PathBuf>,
    pub(crate) ffmpeg_bin: Option<PathBuf>,
    pub(crate) url_expiry_margin_ms: u64,
    pub(crate) active_stream_expires_at_ms: Option<u64>,
    pub(crate) preloaded_index: Option<usize>,
    pub(crate) preloaded_expires_at_ms: Option<u64>,
    pub(crate) preloaded_source: Option<SessionMediaSource>,
    pub(crate) recovery_attempts: u32,
    pub(crate) queue_generation: u64,
    pub(crate) beat_grid: Arc<BeatGridService>,
}

#[derive(Default)]
pub(crate) struct CoreEventHub {
    subscribers: Mutex<Vec<Sender<CoreEvent>>>,
    startup_warnings: Mutex<Vec<String>>,
}

impl CoreEventHub {
    pub(crate) fn push_startup_warning(&self, message: String) {
        self.startup_warnings
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .push(message);
    }

    pub(crate) fn subscribe(&self) -> Receiver<CoreEvent> {
        let (tx, rx) = mpsc::channel();
        let pending = std::mem::take(
            &mut *self
                .startup_warnings
                .lock()
                .unwrap_or_else(|p| p.into_inner()),
        );
        for message in pending {
            let _ = tx.send(CoreEvent::CoreError { message });
        }
        self.subscribers
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .push(tx);
        rx
    }

    pub(crate) fn publish(&self, event: CoreEvent) {
        let mut guard = self.subscribers.lock().unwrap_or_else(|p| p.into_inner());
        guard.retain(|tx| tx.send(event.clone()).is_ok());
    }
}

pub(crate) struct CoreInner {
    pub(crate) netease_launch: ProviderLaunchConfig,
    pub(crate) provider_vault: Arc<dyn CredentialVault>,
    pub(crate) provider_timeout: Duration,
    pub(crate) netease_client: Mutex<Option<Arc<NeteaseProviderClient>>>,
    pub(crate) registry: Arc<ProviderRegistry>,
    pub(crate) hooks: Arc<HookPipeline>,
    pub(crate) session: PlaybackSessionController,
    pub(crate) state: Arc<Mutex<CoreState>>,
    pub(crate) hub: Arc<CoreEventHub>,
    pub(crate) coordinator_stop: Arc<AtomicBool>,
    pub(crate) coordinator: Mutex<Option<JoinHandle<()>>>,
}

impl Drop for CoreInner {
    fn drop(&mut self) {
        let snap = self.session.snapshot();
        if snap.current_item.is_some() {
            persist_playback_session_now(&self.state, snap.position_ms);
        }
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
        if let Some(client) = self
            .netease_client
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .take()
        {
            client.host().shutdown();
        }
    }
}

pub(crate) fn normalized_folder_key(raw: &str) -> PathBuf {
    let path = Path::new(raw);
    fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

pub(crate) fn current_unix_ms() -> u64 {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    u64::try_from(millis).unwrap_or(u64::MAX)
}

pub(crate) fn persist_playback_session_now(state: &Mutex<CoreState>, position_ms: u64) {
    let payload = {
        let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
        let Some(path) = guard.playback_session_path.clone() else {
            return;
        };
        guard.last_persisted_pos_ms = position_ms;
        guard.last_persisted_at_ms = current_unix_ms();
        let data = PersistedPlaybackSession {
            items: guard.queue.clone(),
            current_index: guard.current_index,
            position_ms,
        };
        (path, data)
    };
    let _ = save_playback_session(&payload.0, &payload.1);
}

pub(crate) fn maybe_persist_playback_progress(state: &Mutex<CoreState>, position_ms: u64) {
    let now_ms = current_unix_ms();
    let payload = {
        let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
        let Some(path) = guard.playback_session_path.clone() else {
            return;
        };
        let elapsed = now_ms.saturating_sub(guard.last_persisted_at_ms);
        let moved = position_ms.abs_diff(guard.last_persisted_pos_ms);
        if elapsed < PLAYBACK_PERSIST_INTERVAL_MS && moved < PLAYBACK_PERSIST_INTERVAL_MS {
            return;
        }
        guard.last_persisted_pos_ms = position_ms;
        guard.last_persisted_at_ms = now_ms;
        let data = PersistedPlaybackSession {
            items: guard.queue.clone(),
            current_index: guard.current_index,
            position_ms,
        };
        (path, data)
    };
    let _ = save_playback_session(&payload.0, &payload.1);
}

fn normalize_match_token(raw: &str) -> String {
    raw.chars()
        .filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect::<String>()
        .trim()
        .to_ascii_lowercase()
}

fn audio_ext_priority(ext: &str) -> Option<u8> {
    match ext.to_ascii_lowercase().as_str() {
        "flac" | "wav" | "alac" | "aiff" | "ape" | "wv" => Some(3),
        "m4a" | "aac" | "opus" | "ogg" => Some(2),
        "mp3" => Some(1),
        _ => None,
    }
}

fn find_downloaded_audio_for_track(
    settings: &PlaybackSettings,
    track: &TrackSummary,
) -> Option<PathBuf> {
    let dir = resolve_effective_download_dir(&settings.download_dir);
    let entries = fs::read_dir(&dir).ok()?;
    let title_norm = normalize_match_token(&track.title);
    if title_norm.is_empty() {
        return None;
    }
    let artist_joined = normalize_match_token(&track.artists.join(" & "));
    let first_artist = track
        .artists
        .first()
        .map(|a| normalize_match_token(a))
        .unwrap_or_default();

    let mut best: Option<(u8, PathBuf)> = None;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.len() < 4096 {
            continue;
        }
        let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        let Some(prio) = audio_ext_priority(ext) else {
            continue;
        };
        let Some(stem_raw) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let stem = normalize_match_token(stem_raw);
        let exact_title = stem == title_norm;
        let artist_title = !artist_joined.is_empty()
            && (stem == format!("{artist_joined} - {title_norm}")
                || stem == format!("{title_norm} - {artist_joined}"));
        let first_artist_title = !first_artist.is_empty()
            && (stem == format!("{first_artist} - {title_norm}")
                || stem == format!("{title_norm} - {first_artist}"));
        let suffix_match = stem.ends_with(&format!(" - {title_norm}"));
        if exact_title || artist_title || first_artist_title || suffix_match {
            let score = prio + if artist_title || first_artist_title { 4 } else { 0 };
            if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
                best = Some((score, path));
            }
        }
    }
    best.map(|(_, p)| p)
}

fn find_cached_audio_for_track(
    audio_cache_dir: Option<&PathBuf>,
    pid: &str,
    track_id: &str,
    preferred_tier: AudioQualityTier,
) -> Option<PathBuf> {
    let dir = audio_cache_dir?;
    let entries = fs::read_dir(dir).ok()?;
    let prefix = format!("{pid}_{track_id}_").to_ascii_lowercase();
    let tier_tag = format!("{preferred_tier:?}").to_ascii_lowercase();
    let mut best: Option<(u8, u64, PathBuf)> = None;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name_raw) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name_raw.starts_with('.') || name_raw.ends_with(".part") {
            continue;
        }
        let name = name_raw.to_ascii_lowercase();
        if !name.starts_with(&prefix) {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.len() < 4096 {
            continue;
        }
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");
        let ext_score = audio_ext_priority(ext).unwrap_or(0);
        let tier_score = if name.contains(&format!("_{tier_tag}")) { 4 } else { 0 };
        let score = ext_score + tier_score;
        let len = meta.len();
        if best
            .as_ref()
            .map(|(s, l, _)| score > *s || (score == *s && len > *l))
            .unwrap_or(true)
        {
            best = Some((score, len, path));
        }
    }
    best.map(|(_, _, p)| p)
}

pub(crate) fn resolve_source_for_item(
    registry: &ProviderRegistry,
    item: &PlayableItem,
    settings: &PlaybackSettings,
    ffmpeg_bin: Option<&PathBuf>,
    audio_cache_dir: Option<&PathBuf>,
) -> Result<(SessionMediaSource, Option<u64>), CoreError> {
    match item {
        PlayableItem::LocalFile { path, .. } => {
            let rg =
                crate::local_library::tag_io::read_replay_gain_tags(std::path::Path::new(path));
            let source = SessionMediaSource::local_file(path)
                .with_optional_ffmpeg_bin(ffmpeg_bin.cloned())
                .with_replay_gain(rg);
            Ok((source, None))
        }
        PlayableItem::ProviderTrack { track } => {
            if let Some(downloaded_path) = find_downloaded_audio_for_track(settings, track) {
                let rg = crate::local_library::tag_io::read_replay_gain_tags(&downloaded_path);
                let source = SessionMediaSource::local_file(&downloaded_path)
                    .with_optional_ffmpeg_bin(ffmpeg_bin.cloned())
                    .with_replay_gain(rg);
                return Ok((source, None));
            }
            let pid = if track.provider_id.trim().is_empty() {
                DEFAULT_LEGACY_PROVIDER_ID
            } else {
                track.provider_id.trim()
            };
            let stream = match registry.resolve_stream(
                pid,
                &track.id,
                settings.quality_tier,
                settings.allow_unblock,
            ) {
                Ok(s) => s,
                Err(err) => {
                    if let Some(cached_path) = find_cached_audio_for_track(
                        audio_cache_dir,
                        pid,
                        &track.id,
                        settings.quality_tier,
                    ) {
                        let rg = crate::local_library::tag_io::read_replay_gain_tags(&cached_path);
                        let source = SessionMediaSource::local_file(&cached_path)
                            .with_optional_ffmpeg_bin(ffmpeg_bin.cloned())
                            .with_replay_gain(rg);
                        return Ok((source, None));
                    }
                    return Err(err.into());
                }
            };
            let expires_at = stream.expires_at_unix_ms;
            let container_tag = stream
                .container_hint
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("raw");
            let cache_spec = audio_cache_dir.map(|dir| StreamCacheSpec {
                cache_dir: dir.clone(),
                cache_key: format!(
                    "{pid}_{}_{:?}_{container_tag}",
                    track.id, settings.quality_tier
                )
                .to_ascii_lowercase(),
                max_bytes: u64::from(settings.audio_cache_max_mb)
                    .saturating_mul(1024)
                    .saturating_mul(1024),
            });
            let source = SessionMediaSource::remote_stream(stream, Some(settings.quality_tier))
                .with_optional_ffmpeg_bin(ffmpeg_bin.cloned())
                .with_cache_spec(cache_spec);
            Ok((source, expires_at))
        }
    }
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn load_index_into_session(
    registry: &ProviderRegistry,
    session: &PlaybackSessionController,
    state: &Mutex<CoreState>,
    hub: &CoreEventHub,
    index: usize,
    item: PlayableItem,
    queue_len: usize,
    start_offset_ms: Option<u64>,
) -> Result<(), CoreError> {
    let (settings, ffmpeg_bin, audio_cache_dir, beat_grid) = {
        let guard = state.lock().unwrap_or_else(|p| p.into_inner());
        (
            guard.settings.clone(),
            guard.ffmpeg_bin.clone(),
            guard.audio_cache_dir.clone(),
            Arc::clone(&guard.beat_grid),
        )
    };
    let (source, expires_at) = resolve_source_for_item(
        registry,
        &item,
        &settings,
        ffmpeg_bin.as_ref(),
        audio_cache_dir.as_ref(),
    )?;

    {
        let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
        guard.current_index = Some(index);
        guard.restored_position_ms = None;
        guard.active_stream_expires_at_ms = expires_at;
        guard.preloaded_index = None;
        guard.preloaded_expires_at_ms = None;
        guard.preloaded_source = None;
        guard.queue_generation = guard.queue_generation.wrapping_add(1);
        if start_offset_ms.is_none() {
            guard.recovery_attempts = 0;
        }
    }

    let hint_duration_ms = match &item {
        PlayableItem::ProviderTrack { track, .. } => track
            .duration_ms
            .and_then(|v| u32::try_from(v).ok())
            .filter(|&v| v > 0),
        PlayableItem::LocalFile { .. } => None,
    };
    beat_grid.start_analysis(&item, &source, hint_duration_ms);

    session.set_queue_context(Some(index), queue_len)?;
    session.load_and_play(item.clone(), source, start_offset_ms)?;
    persist_playback_session_now(state, start_offset_ms.unwrap_or(0));

    let snap = session.snapshot();
    hub.publish(CoreEvent::TrackChanged {
        item,
        queue_index: Some(index),
        queue_len,
        signal_path: snap.signal_path,
    });
    Ok(())
}

pub(crate) fn run_coordinator(
    rx: Receiver<SessionEvent>,
    stop_flag: Arc<AtomicBool>,
    registry: Arc<ProviderRegistry>,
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
                if snapshot.current_item.is_some() {
                    maybe_persist_playback_progress(&state, snapshot.position_ms);
                }
                hub.publish(CoreEvent::Progress { snapshot });
            }
            SessionEvent::PreloadWindowReached { .. } => {
                handle_preload_window(&registry, &session, &state, &hub);
            }
            SessionEvent::TrackTransitioned {
                item, signal_path, ..
            } => {
                let maybe_advanced = {
                    let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
                    if let Some(pre_idx) = guard.preloaded_index
                        && guard.queue.get(pre_idx) == Some(&item)
                    {
                        guard.current_index = Some(pre_idx);
                        guard.active_stream_expires_at_ms = guard.preloaded_expires_at_ms.take();
                        let source = guard.preloaded_source.take();
                        guard.preloaded_index = None;
                        guard.recovery_attempts = 0;
                        Some((pre_idx, guard.queue.len(), source, Arc::clone(&guard.beat_grid)))
                    } else if guard
                        .current_index
                        .is_some_and(|cur| guard.queue.get(cur) == Some(&item))
                    {
                        None
                    } else if let Some(auto_idx) = resolve_auto_next_index(
                        guard.settings.play_mode,
                        guard.queue.len(),
                        guard.current_index,
                        &guard.shuffle_order,
                    ) && guard.queue.get(auto_idx) == Some(&item)
                    {
                        guard.current_index = Some(auto_idx);
                        guard.active_stream_expires_at_ms = guard.preloaded_expires_at_ms.take();
                        let source = guard.preloaded_source.take();
                        guard.preloaded_index = None;
                        guard.recovery_attempts = 0;
                        Some((auto_idx, guard.queue.len(), source, Arc::clone(&guard.beat_grid)))
                    } else {
                        None
                    }
                };
                if let Some((new_idx, queue_len, preloaded_source, beat_grid)) = maybe_advanced {
                    if let Some(src) = preloaded_source {
                        let hint_duration_ms = match &item {
                            PlayableItem::ProviderTrack { track, .. } => track
                                .duration_ms
                                .and_then(|v| u32::try_from(v).ok())
                                .filter(|&v| v > 0),
                            PlayableItem::LocalFile { .. } => None,
                        };
                        beat_grid.start_analysis(&item, &src, hint_duration_ms);
                    }
                    let _ = session.set_queue_context(Some(new_idx), queue_len);
                    persist_playback_session_now(&state, 0);
                    hub.publish(CoreEvent::TrackChanged {
                        item,
                        queue_index: Some(new_idx),
                        queue_len,
                        signal_path,
                    });
                }
            }
            SessionEvent::TrackEnded => {
                auto_advance_with_skip(&registry, &session, &state, &hub);
            }
            SessionEvent::StreamFailed {
                is_http_forbidden,
                position_ms,
                message,
            } => {
                if is_http_forbidden
                    && try_recover_forbidden_stream(&registry, &session, &state, &hub, position_ms)
                {
                    continue;
                }
                hub.publish(CoreEvent::CoreError { message });
            }
        }
    }
}

const MAX_AUTO_SKIP_TRACKS: usize = 10;

pub(crate) fn is_skippable_track_error(err: &CoreError) -> bool {
    let lower = err.to_string().to_ascii_lowercase();
    lower.contains("unavailable")
        || lower.contains("vip")
        || lower.contains("付费")
        || lower.contains("版权")
        || lower.contains("无可用音源")
        || lower.contains("无法播放")
        || lower.contains("-32098")
        || lower.contains("403")
        || lower.contains("vkey")
}

fn auto_advance_with_skip(
    registry: &ProviderRegistry,
    session: &PlaybackSessionController,
    state: &Mutex<CoreState>,
    hub: &CoreEventHub,
) {
    let mut visited = std::collections::HashSet::new();
    let mut skipped: usize = 0;

    loop {
        let maybe_next = {
            let guard = state.lock().unwrap_or_else(|p| p.into_inner());
            let next_idx = resolve_auto_next_index(
                guard.settings.play_mode,
                guard.queue.len(),
                guard.current_index,
                &guard.shuffle_order,
            );
            next_idx.and_then(|idx| {
                let item = guard.queue.get(idx)?.clone();
                Some((idx, item, guard.queue.len(), guard.settings.play_mode))
            })
        };

        let Some((next_idx, next_item, queue_len, play_mode)) = maybe_next else {
            return;
        };
        if !visited.insert(next_idx) {
            return;
        }

        match load_index_into_session(
            registry, session, state, hub, next_idx, next_item, queue_len, None,
        ) {
            Ok(()) => {
                if skipped > 0 {
                    hub.publish(CoreEvent::CoreError {
                        message: format!("已自动跳过 {skipped} 首需要 VIP 或暂无音源的曲目"),
                    });
                }
                return;
            }
            Err(err) => {
                let can_skip = play_mode != crate::PlayMode::RepeatOne
                    && queue_len > 1
                    && skipped < MAX_AUTO_SKIP_TRACKS
                    && is_skippable_track_error(&err);
                if can_skip {
                    skipped += 1;
                    let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
                    guard.current_index = Some(next_idx);
                    continue;
                }
                hub.publish(CoreEvent::CoreError {
                    message: err.to_string(),
                });
                return;
            }
        }
    }
}

fn handle_preload_window(
    registry: &ProviderRegistry,
    session: &PlaybackSessionController,
    state: &Mutex<CoreState>,
    _hub: &CoreEventHub,
) {
    let maybe_target = {
        let guard = state.lock().unwrap_or_else(|p| p.into_inner());
        let Some(next_idx) = resolve_auto_next_index(
            guard.settings.play_mode,
            guard.queue.len(),
            guard.current_index,
            &guard.shuffle_order,
        ) else {
            return;
        };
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
            guard.audio_cache_dir.clone(),
            guard.queue_generation,
        ))
    };

    let Some((next_idx, next_item, settings, ffmpeg_bin, audio_cache_dir, expected_gen)) =
        maybe_target
    else {
        return;
    };

    match resolve_source_for_item(
        registry,
        &next_item,
        &settings,
        ffmpeg_bin.as_ref(),
        audio_cache_dir.as_ref(),
    ) {
        Ok((next_source, next_expires_at)) => {
            let stale = {
                let guard = state.lock().unwrap_or_else(|p| p.into_inner());
                guard.queue_generation != expected_gen
            };
            if stale {
                return;
            }
            let saved_source = next_source.clone();
            if session.preload_next(next_item, next_source).is_ok() {
                let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
                if guard.queue_generation == expected_gen {
                    guard.preloaded_index = Some(next_idx);
                    guard.preloaded_expires_at_ms = next_expires_at;
                    guard.preloaded_source = Some(saved_source);
                } else {
                    drop(guard);
                    let _ = session.clear_preloaded_next();
                }
            }
        }
        Err(err) => {
            let mut guard = state.lock().unwrap_or_else(|p| p.into_inner());
            if guard.queue_generation == expected_gen {
                guard.preloaded_index = Some(next_idx);
            }
            drop(guard);
            if !is_skippable_track_error(&err) {
                let _ = err;
            }
        }
    }
}

fn try_recover_forbidden_stream(
    registry: &ProviderRegistry,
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
        registry,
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
