mod commands;
mod media_keys;
#[cfg(target_os = "linux")]
mod mpris;
#[cfg(target_os = "macos")]
mod now_playing;
mod smtc;
mod storage_commands;
mod tray;
mod window_commands;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use bitaria_core::{BitAriaCore, CoreConfig, CoreEvent, LyricBundle};
use tauri::{Emitter, Manager};

use media_keys::MediaKeyController;
use smtc::SmtcController;

pub struct AppState {
    pub core: BitAriaCore,
    pub quitting: Arc<AtomicBool>,
    pub media_keys: MediaKeyController,
    pub lyrics_locked: Arc<AtomicBool>,
    pub latest_lyric: Arc<Mutex<Option<LyricBundle>>>,
    pub smtc: Arc<Mutex<Option<SmtcController>>>,
}

pub fn run() {
    let core = BitAriaCore::new(CoreConfig::desktop_default()).expect("initialize BitAriaCore");
    let media_keys_enabled = core.playback_settings().global_media_keys_enabled;
    let media_keys = MediaKeyController::new(core.clone(), media_keys_enabled);
    let quitting = Arc::new(AtomicBool::new(false));
    let lyrics_locked = Arc::new(AtomicBool::new(false));
    let latest_lyric: Arc<Mutex<Option<LyricBundle>>> = Arc::new(Mutex::new(None));
    let smtc: Arc<Mutex<Option<SmtcController>>> = Arc::new(Mutex::new(None));
    let event_rx = core.subscribe_events();
    let setup_core = core.clone();
    let setup_smtc = Arc::clone(&smtc);

    let app = tauri::Builder::default()
        .manage(AppState {
            core,
            quitting,
            media_keys,
            lyrics_locked,
            latest_lyric,
            smtc,
        })
        .setup(move |app| {
            tray::init_tray(app.handle())?;
            if let Some(main_win) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon().cloned() {
                    let _ = main_win.set_icon(icon);
                }
                #[cfg(windows)]
                if let Ok(hwnd) = main_win.hwnd() {
                    let ctrl = SmtcController::new(hwnd.0 as isize, setup_core.clone());
                    *setup_smtc.lock().unwrap_or_else(|p| p.into_inner()) = Some(ctrl);
                }
                #[cfg(any(target_os = "linux", target_os = "macos"))]
                {
                    let ctrl = SmtcController::new(0, setup_core.clone());
                    *setup_smtc.lock().unwrap_or_else(|p| p.into_inner()) = Some(ctrl);
                }
            }
            let handle = app.handle().clone();
            let event_smtc = Arc::clone(&setup_smtc);
            let _ = thread::Builder::new()
                .name("bitaria-tauri-events".to_string())
                .spawn(move || {
                    while let Ok(evt) = event_rx.recv() {
                        if let Ok(guard) = event_smtc.lock()
                            && let Some(ctrl) = guard.as_ref()
                        {
                            match &evt {
                                CoreEvent::TrackChanged { item, .. } => {
                                    ctrl.update_track(item);
                                }
                                CoreEvent::Progress { snapshot } => {
                                    ctrl.update_playback(
                                        &snapshot.phase,
                                        snapshot.position_ms,
                                        snapshot.duration_ms,
                                    );
                                }
                                _ => {}
                            }
                        }
                        let _ = handle.emit("bitaria://event", evt);
                    }
                });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_initial_state,
            commands::qr_create,
            commands::qr_poll,
            commands::auth_status,
            commands::auth_refresh,
            commands::auth_logout,
            commands::import_cookies,
            commands::set_quality_tier,
            commands::set_allow_unblock,
            commands::set_scrobble_enabled,
            commands::set_play_mode,
            commands::set_show_ai_qualities,
            commands::set_close_to_tray,
            commands::set_global_media_keys_enabled,
            commands::search_catalog,
            commands::user_playlists,
            commands::playlist_detail,
            commands::daily_recommend,
            commands::personal_fm,
            commands::cloud_tracks,
            commands::podcast_episodes,
            commands::get_lyric,
            commands::replace_queue_and_play,
            commands::enqueue_item,
            commands::play_local_file,
            commands::pick_local_audio_file,
            commands::play_queue_index,
            commands::next_track,
            commands::prev_track,
            commands::pause_playback,
            commands::resume_playback,
            commands::seek_playback,
            commands::stop_playback,
            commands::track_like,
            commands::liked_ids,
            commands::playlist_subscribe,
            commands::intelligence_list,
            commands::recommend_playlists,
            commands::toplists,
            commands::artist_detail,
            commands::album_detail,
            commands::recent_tracks,
            commands::subscribed_podcasts,
            commands::personal_roaming,
            commands::comment_list,
            commands::comment_floor,
            commands::get_track_qualities,
            commands::playlist_create,
            commands::playlist_update,
            commands::playlist_delete,
            commands::playlist_tracks_modify,
            commands::get_local_library,
            commands::add_local_folder,
            commands::remove_local_folder,
            commands::scan_local_library,
            commands::pick_local_folder,
            commands::quit_app,
            commands::personal_fm_mode,
            commands::fm_trash,
            commands::listen_together_status,
            commands::listen_together_room_create,
            commands::listen_together_room_check,
            commands::listen_together_accept,
            commands::listen_together_heartbeat,
            commands::listen_together_play_command,
            commands::listen_together_sync_list_command,
            commands::listen_together_sync_playlist_get,
            commands::listen_together_end,
            window_commands::window_minimize,
            window_commands::window_toggle_maximize,
            window_commands::window_is_maximized,
            window_commands::window_close,
            window_commands::window_start_dragging,
            window_commands::toggle_desktop_lyrics,
            window_commands::set_desktop_lyrics_locked,
            window_commands::get_desktop_lyrics_state,
            window_commands::get_cached_lyric,
            storage_commands::get_plugins_state,
            storage_commands::save_plugins_state,
            storage_commands::get_storage_info,
            storage_commands::clear_audio_cache,
            storage_commands::set_download_dir,
            storage_commands::update_general_settings,
            storage_commands::daily_signin,
            storage_commands::cloud_upload,
            storage_commands::comment_add,
            storage_commands::download_track,
            storage_commands::fetch_image_data_url,
        ])
        .build(tauri::generate_context!())
        .expect("build BitAria desktop application");

    app.run(|app, event| match event {
        tauri::RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::CloseRequested { api, .. },
            ..
        } if label == "main" => {
            let state = app.state::<AppState>();
            let is_quitting = state.quitting.load(Ordering::Acquire);
            let close_to_tray = state.core.playback_settings().close_to_tray;
            if close_to_tray && !is_quitting {
                api.prevent_close();
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            }
        }
        tauri::RunEvent::Exit => {
            let state = app.state::<AppState>();
            state.quitting.store(true, Ordering::Release);
            if let Some(mut ctrl) = state.smtc.lock().unwrap_or_else(|p| p.into_inner()).take() {
                ctrl.shutdown();
            }
            state.media_keys.shutdown();
            state.core.shutdown();
        }
        _ => {}
    });
}
