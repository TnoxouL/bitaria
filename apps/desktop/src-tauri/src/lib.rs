mod commands;
mod media_keys;
mod tray;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

use bitaria_core::{BitAriaCore, CoreConfig};
use tauri::{Emitter, Manager};

use media_keys::MediaKeyController;

pub struct AppState {
    pub core: BitAriaCore,
    pub quitting: Arc<AtomicBool>,
    pub media_keys: MediaKeyController,
}

pub fn run() {
    let core = BitAriaCore::new(CoreConfig::desktop_default()).expect("initialize BitAriaCore");
    let media_keys_enabled = core.playback_settings().global_media_keys_enabled;
    let media_keys = MediaKeyController::new(core.clone(), media_keys_enabled);
    let quitting = Arc::new(AtomicBool::new(false));
    let event_rx = core.subscribe_events();

    let app = tauri::Builder::default()
        .manage(AppState {
            core,
            quitting,
            media_keys,
        })
        .setup(move |app| {
            tray::init_tray(app.handle())?;
            let handle = app.handle().clone();
            let _ = thread::Builder::new()
                .name("bitaria-tauri-events".to_string())
                .spawn(move || {
                    while let Ok(evt) = event_rx.recv() {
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
            state.media_keys.shutdown();
            state.core.shutdown();
        }
        _ => {}
    });
}
