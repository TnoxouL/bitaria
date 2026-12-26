use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::thread;

use bitaria_output::AudioOutputSink;
use bitaria_protocol::{
    AudioQualityTier, AuthSessionStatus, LyricBundle, PlayMode, PlayableItem, PlaybackPhase,
    PlaybackProgressSnapshot, PlaylistDetail, PlaylistSummary, ProviderHandshake, QrLoginTicket,
    QrPollState, SearchCategory, SearchPage, TrackSummary,
};
use bitaria_provider::{AudioSourceProvider, NeteaseProviderClient, ProviderRegistry};
use bitaria_session::PlaybackSessionController;

use crate::beat_grid_service::BeatGridService;
use crate::config::{CoreConfig, PlaybackSettings};
use crate::error::CoreError;
use crate::hooks::HookPipeline;
use crate::local_library::{LocalLibrarySnapshot, load_local_library_cache};
use crate::playback_flow::{
    CoreEventHub, CoreInner, CoreState, current_unix_ms, load_index_into_session,
    normalized_folder_key, persist_playback_session_now, run_coordinator,
};
use crate::preferences::{load_playback_session, load_preferences, save_preferences};
use crate::queue::{
    CoreEvent, MediaKeyAction, QueueSnapshot, build_shuffle_order, resolve_manual_next_index,
    resolve_manual_prev_index,
};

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
        let hub = Arc::new(CoreEventHub::default());
        let preferences_path = config.preferences_path.clone();
        let local_library_cache_path = config.local_library_cache_path.clone();
        let playback_session_path = config.playback_session_path.clone();

        let settings = if let Some(ref path) = preferences_path {
            if path.exists() {
                let (loaded, warning) = load_preferences(path);
                if let Some(msg) = warning {
                    hub.push_startup_warning(msg);
                }
                loaded
            } else {
                config.settings.clone()
            }
        } else {
            config.settings.clone()
        };

        let mut local_library = if let Some(ref path) = local_library_cache_path {
            if path.exists() {
                let (loaded, warning) = load_local_library_cache(path);
                if let Some(msg) = warning {
                    hub.push_startup_warning(msg);
                }
                loaded
            } else {
                LocalLibrarySnapshot::default()
            }
        } else {
            LocalLibrarySnapshot::default()
        };

        if local_library.folders.is_empty() && !settings.local_folders.is_empty() {
            local_library.folders = settings.local_folders.clone();
        }

        let restored_session = if settings.remember_last_session
            && let Some(ref path) = playback_session_path
            && path.exists()
        {
            let (loaded, warning) = load_playback_session(path);
            if let Some(msg) = warning {
                hub.push_startup_warning(msg);
            }
            loaded
        } else {
            Default::default()
        };

        let restored_queue = restored_session.items;
        let restored_index = restored_session
            .current_index
            .filter(|&idx| idx < restored_queue.len());
        let restored_position_ms = restored_index.map(|_| restored_session.position_ms);
        let restored_shuffle =
            if settings.play_mode == PlayMode::Shuffle && !restored_queue.is_empty() {
                build_shuffle_order(restored_queue.len(), restored_index)
            } else {
                Vec::new()
            };

        let initial_dsp = settings.dsp_config.sanitized();
        let _ = session.set_dsp_config(initial_dsp);

        let netease_launch = config.provider_launch;
        let provider_vault = config.vault;
        let provider_timeout = config.provider_timeout;
        let registry = Arc::new(ProviderRegistry::new());
        let initial_netease = if netease_launch.program.is_file()
            || crate::config::resolve_installed_netease_bridge_bin().is_some()
        {
            let client = Arc::new(
                NeteaseProviderClient::new(netease_launch.clone(), Arc::clone(&provider_vault))
                    .with_default_timeout(provider_timeout),
            );
            let _ = registry.register(Arc::clone(&client) as Arc<dyn AudioSourceProvider>);
            Some(client)
        } else {
            None
        };
        let hooks = Arc::new(HookPipeline::default());
        let beat_grid = Arc::new(BeatGridService::new(config.audio_cache_dir.as_deref()));
        let state = Arc::new(Mutex::new(CoreState {
            queue: restored_queue,
            current_index: restored_index,
            shuffle_order: restored_shuffle,
            settings,
            preferences_path,
            playback_session_path,
            restored_position_ms,
            last_persisted_pos_ms: restored_position_ms.unwrap_or(0),
            last_persisted_at_ms: current_unix_ms(),
            local_library,
            local_library_cache_path,
            audio_cache_dir: config.audio_cache_dir,
            ffmpeg_bin: config.ffmpeg_bin,
            url_expiry_margin_ms: config.url_expiry_margin_ms,
            active_stream_expires_at_ms: None,
            preloaded_index: None,
            preloaded_expires_at_ms: None,
            preloaded_source: None,
            recovery_attempts: 0,
            queue_generation: 0,
            beat_grid,
        }));
        let coordinator_stop = Arc::new(AtomicBool::new(false));
        let session_rx = session.subscribe();

        let coord_registry = Arc::clone(&registry);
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
                    coord_registry,
                    coord_session,
                    coord_state,
                    coord_hub,
                );
            })
            .map_err(|err| CoreError::Session(bitaria_session::SessionError::WorkerSpawn(err)))?;

        Ok(Self {
            inner: Arc::new(CoreInner {
                netease_launch,
                provider_vault,
                provider_timeout,
                netease_client: Mutex::new(initial_netease),
                registry,
                hooks,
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
        let mut snap = self.inner.session.snapshot();
        if matches!(snap.phase, PlaybackPhase::Idle) && snap.current_item.is_none() {
            let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            if let (Some(idx), Some(pos_ms)) = (guard.current_index, guard.restored_position_ms)
                && let Some(item) = guard.queue.get(idx).cloned()
            {
                let duration_ms = match &item {
                    PlayableItem::ProviderTrack { track } => track.duration_ms,
                    PlayableItem::LocalFile { path, .. } => guard
                        .local_library
                        .tracks
                        .iter()
                        .find(|t| t.path == *path)
                        .and_then(|t| t.duration_ms),
                };
                snap.phase = PlaybackPhase::Paused;
                snap.current_item = Some(item);
                snap.position_ms = duration_ms.map_or(pos_ms, |dur| pos_ms.min(dur));
                snap.duration_ms = duration_ms;
                snap.queue_index = Some(idx);
                snap.queue_len = guard.queue.len();
            }
        }
        snap
    }

    pub fn queue_snapshot(&self) -> QueueSnapshot {
        let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
        QueueSnapshot {
            items: guard.queue.clone(),
            current_index: guard.current_index,
            play_mode: guard.settings.play_mode,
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

    pub(crate) fn persist_and_emit_settings(
        &self,
        out: &PlaybackSettings,
        pref_path: Option<PathBuf>,
    ) {
        if let Some(path) = pref_path
            && let Err(err) = save_preferences(&path, out)
        {
            self.inner.hub.publish(CoreEvent::CoreError {
                message: format!("failed saving preferences: {err}"),
            });
        }
        self.inner.hub.publish(CoreEvent::SettingsChanged {
            settings: out.clone(),
        });
    }

    fn update_settings<F>(&self, mutate: F) -> PlaybackSettings
    where
        F: FnOnce(&mut CoreState),
    {
        let (out, pref_path) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            mutate(&mut guard);
            (guard.settings.clone(), guard.preferences_path.clone())
        };
        self.persist_and_emit_settings(&out, pref_path);
        out
    }

    pub fn set_quality_tier(&self, tier: AudioQualityTier) -> PlaybackSettings {
        let (out, pref_path, active_online) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            let changed = guard.settings.quality_tier != tier;
            guard.settings.quality_tier = tier;
            guard.preloaded_index = None;
            guard.preloaded_expires_at_ms = None;
            guard.queue_generation = guard.queue_generation.wrapping_add(1);
            let active = guard.current_index.and_then(|idx| {
                let item = guard.queue.get(idx)?.clone();
                matches!(item, PlayableItem::ProviderTrack { .. }).then_some((
                    idx,
                    item,
                    guard.queue.len(),
                ))
            });
            let _ = changed;
            (
                guard.settings.clone(),
                guard.preferences_path.clone(),
                active,
            )
        };
        self.persist_and_emit_settings(&out, pref_path);
        let _ = self.inner.session.clear_preloaded_next();

        if let Some((index, item, queue_len)) = active_online {
            let snap = self.inner.session.snapshot();
            let is_active_phase =
                matches!(snap.phase, PlaybackPhase::Playing | PlaybackPhase::Paused);
            if is_active_phase {
                let was_paused = matches!(snap.phase, PlaybackPhase::Paused);
                let resume_ms = snap.position_ms;
                match load_index_into_session(
                    &self.inner.registry,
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
        let out = self.update_settings(|guard| {
            guard.settings.allow_unblock = allow_unblock;
            guard.preloaded_index = None;
            guard.preloaded_expires_at_ms = None;
            guard.queue_generation = guard.queue_generation.wrapping_add(1);
        });
        let _ = self.inner.session.clear_preloaded_next();
        out
    }

    pub fn set_scrobble_enabled(&self, enabled: bool) -> PlaybackSettings {
        self.update_settings(|guard| {
            guard.settings.scrobble_enabled = enabled;
        })
    }

    pub fn set_play_mode(&self, mode: PlayMode) -> PlaybackSettings {
        let out = self.update_settings(|guard| {
            guard.settings.play_mode = mode;
            guard.preloaded_index = None;
            guard.preloaded_expires_at_ms = None;
            guard.queue_generation = guard.queue_generation.wrapping_add(1);
            if mode == PlayMode::Shuffle {
                guard.shuffle_order = build_shuffle_order(guard.queue.len(), guard.current_index);
            } else {
                guard.shuffle_order.clear();
            }
        });
        let _ = self.inner.session.clear_preloaded_next();
        out
    }

    pub fn set_show_ai_qualities(&self, enabled: bool) -> PlaybackSettings {
        self.update_settings(|guard| {
            guard.settings.show_ai_qualities = enabled;
        })
    }

    pub fn set_close_to_tray(&self, enabled: bool) -> PlaybackSettings {
        self.update_settings(|guard| {
            guard.settings.close_to_tray = enabled;
        })
    }

    pub fn set_global_media_keys_enabled(&self, enabled: bool) -> PlaybackSettings {
        self.update_settings(|guard| {
            guard.settings.global_media_keys_enabled = enabled;
        })
    }

    pub fn update_general_settings(
        &self,
        remember_last_session: Option<bool>,
        auto_play_on_startup: Option<bool>,
        double_click_replaces_queue: Option<bool>,
        audio_cache_max_mb: Option<u32>,
        reduce_motion: Option<bool>,
        ui_font_family: Option<String>,
        download_naming_format: Option<String>,
    ) -> PlaybackSettings {
        self.update_settings(|guard| {
            if let Some(v) = remember_last_session {
                guard.settings.remember_last_session = v;
            }
            if let Some(v) = auto_play_on_startup {
                guard.settings.auto_play_on_startup = v;
            }
            if let Some(v) = double_click_replaces_queue {
                guard.settings.double_click_replaces_queue = v;
            }
            if let Some(v) = audio_cache_max_mb {
                guard.settings.audio_cache_max_mb = v.clamp(256, 51_200);
            }
            if let Some(v) = reduce_motion {
                guard.settings.reduce_motion = v;
            }
            if let Some(v) = ui_font_family {
                guard.settings.ui_font_family = v;
            }
            if let Some(v) = download_naming_format {
                guard.settings.download_naming_format = v;
            }
        })
    }

    pub fn handle_media_key(&self, action: MediaKeyAction) -> Result<(), CoreError> {
        match action {
            MediaKeyAction::PlayPause => {
                let phase = self.progress_snapshot().phase;
                match phase {
                    PlaybackPhase::Playing => self.pause().map(|_| ()),
                    PlaybackPhase::Paused => self.resume().map(|_| ()),
                    PlaybackPhase::Stopped | PlaybackPhase::Idle | PlaybackPhase::Failed { .. } => {
                        let start_idx = {
                            let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
                            if guard.queue.is_empty() {
                                None
                            } else {
                                Some(
                                    guard
                                        .current_index
                                        .filter(|&i| i < guard.queue.len())
                                        .unwrap_or(0),
                                )
                            }
                        };
                        match start_idx {
                            Some(idx) => self.play_index(idx).map(|_| ()),
                            None => Ok(()),
                        }
                    }
                    PlaybackPhase::Loading => Ok(()),
                }
            }
            MediaKeyAction::NextTrack => self.next_track().map(|_| ()),
            MediaKeyAction::PrevTrack => self.prev_track().map(|_| ()),
            MediaKeyAction::Stop => self.stop().map(|_| ()),
        }
    }

    pub fn get_local_library(&self) -> LocalLibrarySnapshot {
        self.inner
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .local_library
            .clone()
    }

    pub fn add_local_folder(&self, path: &str) -> Result<LocalLibrarySnapshot, CoreError> {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidPath(
                "folder path must not be empty".to_string(),
            ));
        }
        let target_key = normalized_folder_key(trimmed);
        let (changed, out_settings, pref_path) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            let already_exists = guard
                .settings
                .local_folders
                .iter()
                .any(|existing| normalized_folder_key(existing) == target_key);
            if !already_exists {
                guard.settings.local_folders.push(trimmed.to_string());
            }
            (
                !already_exists,
                guard.settings.clone(),
                guard.preferences_path.clone(),
            )
        };
        if changed {
            self.persist_and_emit_settings(&out_settings, pref_path);
        }
        self.scan_local_library()
    }

    pub fn remove_local_folder(&self, path: &str) -> Result<LocalLibrarySnapshot, CoreError> {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Err(CoreError::InvalidPath(
                "folder path must not be empty".to_string(),
            ));
        }
        let target_key = normalized_folder_key(trimmed);
        let (changed, out_settings, pref_path) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            let before = guard.settings.local_folders.len();
            guard
                .settings
                .local_folders
                .retain(|existing| normalized_folder_key(existing) != target_key);
            (
                guard.settings.local_folders.len() != before,
                guard.settings.clone(),
                guard.preferences_path.clone(),
            )
        };
        if changed {
            self.persist_and_emit_settings(&out_settings, pref_path);
        }
        self.scan_local_library()
    }

    pub fn handshake(&self) -> Result<ProviderHandshake, CoreError> {
        Ok(self.inner.registry.primary()?.handshake()?)
    }

    pub fn import_cookies(&self, cookie_snapshot: &str) -> Result<(), CoreError> {
        let primary = self.inner.registry.primary()?;
        primary.import_cookies(cookie_snapshot)?;
        if let Ok(status) = primary.auth_status() {
            self.inner.hub.publish(CoreEvent::AuthChanged { status });
        }
        Ok(())
    }

    pub fn qr_create(&self) -> Result<QrLoginTicket, CoreError> {
        Ok(self.inner.registry.primary()?.qr_create()?)
    }

    pub fn qr_poll(&self, unikey: &str) -> Result<QrPollState, CoreError> {
        let primary = self.inner.registry.primary()?;
        let state = primary.qr_poll(unikey)?;
        if matches!(state, QrPollState::Authorized { .. })
            && let Ok(status) = primary.auth_status()
        {
            self.inner.hub.publish(CoreEvent::AuthChanged { status });
        }
        Ok(state)
    }

    pub fn auth_status(&self) -> Result<AuthSessionStatus, CoreError> {
        Ok(self.inner.registry.primary()?.auth_status()?)
    }

    pub fn auth_refresh(&self) -> Result<String, CoreError> {
        Ok(self.inner.registry.primary()?.auth_refresh()?)
    }

    pub fn auth_logout(&self) -> Result<(), CoreError> {
        self.inner.registry.primary()?.auth_logout()?;
        self.inner.hub.publish(CoreEvent::AuthChanged {
            status: AuthSessionStatus {
                logged_in: false,
                user_id: None,
                nickname: None,
                avatar_url: None,
                vip_type: None,
                vip_icon_url: None,
                vip_dynamic_icon_url: None,
                vip_label: None,
            },
        });
        Ok(())
    }

    pub fn daily_signin(&self) -> Result<serde_json::Value, CoreError> {
        let Some(pid) = self.first_provider_with_capability(|c| c.daily_signin) else {
            return Err(CoreError::Storage("当前未启用支持每日签到的音源插件".to_string()));
        };
        self.provider_invoke_extension(&pid, "daily_signin", serde_json::json!({}))
    }

    pub fn comment_add(
        &self,
        resource_type: bitaria_protocol::CommentResourceType,
        resource_id: &str,
        content: &str,
    ) -> Result<serde_json::Value, CoreError> {
        let Some(pid) = self.first_provider_with_capability(|c| c.comments) else {
            return Err(CoreError::Storage("当前未启用支持评论区的音源插件".to_string()));
        };
        Ok(self
            .inner
            .registry
            .get(&pid)?
            .comment_add(resource_type, resource_id, content)?)
    }

    pub fn comment_like(
        &self,
        resource_type: bitaria_protocol::CommentResourceType,
        resource_id: &str,
        comment_id: &str,
        liked: bool,
    ) -> Result<serde_json::Value, CoreError> {
        let Some(pid) = self.first_provider_with_capability(|c| c.comments) else {
            return Err(CoreError::Storage("当前未启用支持评论区的音源插件".to_string()));
        };
        Ok(self
            .inner
            .registry
            .get(&pid)?
            .comment_like(resource_type, resource_id, comment_id, liked)?)
    }

    pub fn resolve_track_stream(
        &self,
        track_id: &str,
    ) -> Result<bitaria_protocol::ResolvedAudioStream, CoreError> {
        let (tier, allow_unblock) = {
            let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            (guard.settings.quality_tier, guard.settings.allow_unblock)
        };
        Ok(self
            .inner
            .registry
            .primary()?
            .resolve_stream(track_id, tier, allow_unblock)?)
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
            .registry
            .primary()?
            .search(keywords, category, limit, offset)?)
    }

    pub fn user_playlists(
        &self,
        uid: Option<&str>,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<PlaylistSummary>, CoreError> {
        self.aggregated_user_playlists(uid, limit, offset)
    }

    pub fn playlist_detail(&self, id: &str) -> Result<PlaylistDetail, CoreError> {
        self.routed_playlist_detail(id)
    }

    pub fn daily_recommend(&self) -> Result<Vec<TrackSummary>, CoreError> {
        let Ok(primary) = self.inner.registry.primary() else {
            return Ok(Vec::new());
        };
        Ok(primary.daily_recommend()?)
    }

    pub fn personal_fm(&self) -> Result<Vec<TrackSummary>, CoreError> {
        let Ok(primary) = self.inner.registry.primary() else {
            return Ok(Vec::new());
        };
        Ok(primary.personal_fm()?)
    }

    pub fn cloud_tracks(&self, limit: u32, offset: u32) -> Result<SearchPage, CoreError> {
        let Some(pid) = self.first_provider_with_capability(|c| c.cloud_drive) else {
            return Ok(SearchPage {
                tracks: Vec::new(),
                playlists: Vec::new(),
                total: 0,
                has_more: false,
            });
        };
        let raw = self.provider_invoke_extension(
            &pid,
            "cloud_tracks",
            serde_json::json!({ "limit": limit, "offset": offset }),
        )?;
        serde_json::from_value(raw).map_err(|err| CoreError::Storage(err.to_string()))
    }

    pub fn podcast_episodes(
        &self,
        radio_id: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<TrackSummary>, CoreError> {
        Ok(self
            .inner
            .registry
            .primary()?
            .podcast_episodes(radio_id, limit, offset)?)
    }

    pub fn lyric(&self, id: &str, is_cloud: bool) -> Result<LyricBundle, CoreError> {
        let is_numeric = !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit());
        if !is_numeric {
            let primary_id = self.inner.registry.primary_id().unwrap_or_default();
            for pid in self.inner.registry.list_ids() {
                if pid != primary_id
                    && let Ok(bundle) = self.inner.registry.get_lyric(&pid, id, is_cloud)
                {
                    return Ok(bundle);
                }
            }
        }
        Ok(self.inner.registry.primary()?.get_lyric(id, is_cloud)?)
    }

    pub fn scrobble(
        &self,
        id: &str,
        source_id: &str,
        played_seconds: u64,
    ) -> Result<(), CoreError> {
        if let Some(client) = self
            .inner
            .netease_client
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .clone()
        {
            client.scrobble(id, source_id, played_seconds)?;
        }
        Ok(())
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
            guard.queue_generation = guard.queue_generation.wrapping_add(1);
            if guard.settings.play_mode == PlayMode::Shuffle {
                guard.shuffle_order = build_shuffle_order(guard.queue.len(), Some(start_index));
            } else {
                guard.shuffle_order.clear();
            }
        }
        let _ = self.inner.session.clear_preloaded_next();
        self.play_index(start_index)
    }

    pub fn enqueue(&self, item: PlayableItem) -> QueueSnapshot {
        let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
        guard.queue.push(item);
        let new_idx = guard.queue.len() - 1;
        if guard.settings.play_mode == PlayMode::Shuffle {
            if guard.shuffle_order.len() == new_idx {
                guard.shuffle_order.push(new_idx);
            } else {
                guard.shuffle_order = build_shuffle_order(guard.queue.len(), guard.current_index);
            }
        }
        let snap = QueueSnapshot {
            items: guard.queue.clone(),
            current_index: guard.current_index,
            play_mode: guard.settings.play_mode,
        };
        let cur = guard.current_index;
        let len = guard.queue.len();
        drop(guard);
        let _ = self.inner.session.set_queue_context(cur, len);
        let pos_ms = self.progress_snapshot().position_ms;
        persist_playback_session_now(&self.inner.state, pos_ms);
        snap
    }

    pub fn replace_upcoming_queue(&self, items: Vec<PlayableItem>) -> QueueSnapshot {
        let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(cur) = guard.current_index {
            let keep_len = (cur + 1).min(guard.queue.len());
            guard.queue.truncate(keep_len);
            guard.queue.extend(items);
        } else {
            guard.queue = items;
        }
        guard.preloaded_index = None;
        guard.preloaded_expires_at_ms = None;
        guard.queue_generation = guard.queue_generation.wrapping_add(1);
        if guard.settings.play_mode == PlayMode::Shuffle {
            guard.shuffle_order = build_shuffle_order(guard.queue.len(), guard.current_index);
        } else {
            guard.shuffle_order.clear();
        }
        let snap = QueueSnapshot {
            items: guard.queue.clone(),
            current_index: guard.current_index,
            play_mode: guard.settings.play_mode,
        };
        let cur = guard.current_index;
        let len = guard.queue.len();
        drop(guard);
        let _ = self.inner.session.set_queue_context(cur, len);
        let pos_ms = self.progress_snapshot().position_ms;
        persist_playback_session_now(&self.inner.state, pos_ms);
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
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            if guard.queue.is_empty() {
                return Err(CoreError::EmptyQueue);
            }
            if index >= guard.queue.len() {
                return Err(CoreError::QueueIndexOutOfBounds {
                    index,
                    len: guard.queue.len(),
                });
            }
            if guard.settings.play_mode == PlayMode::Shuffle
                && (guard.shuffle_order.len() != guard.queue.len()
                    || !guard.shuffle_order.contains(&index))
            {
                guard.shuffle_order = build_shuffle_order(guard.queue.len(), Some(index));
            }
            (guard.queue[index].clone(), guard.queue.len())
        };

        load_index_into_session(
            &self.inner.registry,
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
        self.step_track_with_skip(true)
    }

    pub fn prev_track(&self) -> Result<PlaybackProgressSnapshot, CoreError> {
        self.step_track_with_skip(false)
    }

    fn step_track_with_skip(&self, forward: bool) -> Result<PlaybackProgressSnapshot, CoreError> {
        let mut visited = std::collections::HashSet::new();
        let mut skipped: usize = 0;

        loop {
            let (target_idx, queue_len) = {
                let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
                let idx = if forward {
                    resolve_manual_next_index(
                        guard.settings.play_mode,
                        guard.queue.len(),
                        guard.current_index,
                        &guard.shuffle_order,
                    )?
                } else {
                    resolve_manual_prev_index(
                        guard.settings.play_mode,
                        guard.queue.len(),
                        guard.current_index,
                        &guard.shuffle_order,
                    )?
                };
                (idx, guard.queue.len())
            };

            if !visited.insert(target_idx) {
                return Err(CoreError::Storage(
                    "队列中连续多首曲目均需 VIP 或暂无可用音源".to_string(),
                ));
            }

            match self.play_index(target_idx) {
                Ok(snap) => {
                    if skipped > 0 {
                        self.inner.hub.publish(CoreEvent::CoreError {
                            message: format!("已自动跳过 {skipped} 首需要 VIP 或暂无音源的曲目"),
                        });
                    }
                    return Ok(snap);
                }
                Err(err) => {
                    if queue_len > 1
                        && skipped < 10
                        && crate::playback_flow::is_skippable_track_error(&err)
                    {
                        skipped += 1;
                        let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
                        guard.current_index = Some(target_idx);
                        continue;
                    }
                    return Err(err);
                }
            }
        }
    }

    pub fn pause(&self) -> Result<PlaybackProgressSnapshot, CoreError> {
        self.inner.session.pause()?;
        let snap = self.inner.session.snapshot();
        persist_playback_session_now(&self.inner.state, snap.position_ms);
        Ok(snap)
    }

    pub fn resume(&self) -> Result<PlaybackProgressSnapshot, CoreError> {
        if let Some((index, item, queue_len, pos_ms)) = self.restored_pending_track(None) {
            load_index_into_session(
                &self.inner.registry,
                &self.inner.session,
                &self.inner.state,
                &self.inner.hub,
                index,
                item,
                queue_len,
                Some(pos_ms),
            )?;
            return Ok(self.inner.session.snapshot());
        }
        if let Some((index, item, queue_len, pos_ms)) = self.expired_current_track(None) {
            load_index_into_session(
                &self.inner.registry,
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
        if let Some((index, item, queue_len, _)) = self.restored_pending_track(Some(target_ms)) {
            load_index_into_session(
                &self.inner.registry,
                &self.inner.session,
                &self.inner.state,
                &self.inner.hub,
                index,
                item,
                queue_len,
                Some(target_ms),
            )?;
            return Ok(self.inner.session.snapshot());
        }
        if let Some((index, item, queue_len, _)) = self.expired_current_track(Some(target_ms)) {
            load_index_into_session(
                &self.inner.registry,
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
            Ok(()) => {
                let snap = self.inner.session.snapshot();
                persist_playback_session_now(&self.inner.state, snap.position_ms);
                Ok(snap)
            }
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
                        &self.inner.registry,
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
            guard.restored_position_ms = None;
            guard.preloaded_index = None;
            guard.preloaded_expires_at_ms = None;
            guard.active_stream_expires_at_ms = None;
            guard.recovery_attempts = 0;
            guard.queue_generation = guard.queue_generation.wrapping_add(1);
        }
        self.inner.session.stop()?;
        let snap = self.inner.session.snapshot();
        persist_playback_session_now(&self.inner.state, 0);
        Ok(snap)
    }

    pub fn shutdown(&self) {
        let snap = self.progress_snapshot();
        if snap.current_item.is_some() {
            persist_playback_session_now(&self.inner.state, snap.position_ms);
        }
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
        if let Some(client) = self
            .inner
            .netease_client
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .take()
        {
            client.host().shutdown();
        }
    }

    fn restored_pending_track(
        &self,
        override_pos_ms: Option<u64>,
    ) -> Option<(usize, PlayableItem, usize, u64)> {
        let raw_snap = self.inner.session.snapshot();
        if raw_snap.current_item.is_some() {
            return None;
        }
        let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
        let saved_pos = guard.restored_position_ms?;
        let idx = guard.current_index?;
        let item = guard.queue.get(idx)?.clone();
        let pos_ms = override_pos_ms.unwrap_or(saved_pos);
        Some((idx, item, guard.queue.len(), pos_ms))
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
