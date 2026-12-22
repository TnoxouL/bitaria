mod commands;

use std::thread;

use bitaria_core::{BitAriaCore, CoreConfig};
use tauri::Emitter;

pub struct AppState {
    pub core: BitAriaCore,
}

pub fn run() {
    let core = BitAriaCore::new(CoreConfig::default()).expect("initialize BitAriaCore");
    let event_rx = core.subscribe_events();
    let shutdown_core = core.clone();

    tauri::Builder::default()
        .manage(AppState { core })
        .setup(move |app| {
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
        .on_window_event(move |window, event| {
            if let tauri::WindowEvent::Destroyed = event
                && window.label() == "main"
            {
                shutdown_core.shutdown();
            }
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
        ])
        .run(tauri::generate_context!())
        .expect("run BitAria desktop application");
}
