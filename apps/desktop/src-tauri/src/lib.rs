mod app_log;
mod audio_assoc;
mod commands;
mod media_keys;
#[cfg(target_os = "linux")]
mod mpris;
#[cfg(target_os = "macos")]
mod now_playing;
mod plugins;
mod provider_commands;
mod smtc;
mod storage_commands;
mod tray;
mod updater_commands;
#[cfg(windows)]
mod win_frame;
#[cfg(windows)]
mod win_taskbar;
mod window_commands;

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use bitaria_core::{BitAriaCore, CoreConfig, CoreEvent, LyricBundle};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

use media_keys::MediaKeyController;
use smtc::SmtcController;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PersistedWindowState {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

fn window_state_file(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("window-state.json"))
}

fn load_window_state(app: &tauri::AppHandle) -> Option<PersistedWindowState> {
    let path = window_state_file(app)?;
    let raw = fs::read_to_string(path).ok()?;
    let parsed: PersistedWindowState = serde_json::from_str(&raw).ok()?;
    if parsed.width < 600 || parsed.height < 480 || parsed.x < -10_000 || parsed.y < -10_000 {
        return None;
    }
    Some(parsed)
}

fn save_window_state(app: &tauri::AppHandle, state: &PersistedWindowState) {
    let Some(path) = window_state_file(app) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string_pretty(state) {
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, &json).is_ok() {
            let _ = fs::rename(&tmp, &path);
        } else {
            let _ = fs::write(path, json);
        }
    }
}

fn schedule_save_window_state(
    app: &tauri::AppHandle,
    slot: &Arc<Mutex<Option<PersistedWindowState>>>,
    seq: &Arc<AtomicU64>,
) {
    let ticket = seq.fetch_add(1, Ordering::AcqRel) + 1;
    let app_clone = app.clone();
    let slot_clone = Arc::clone(slot);
    let seq_clone = Arc::clone(seq);
    let _ = thread::Builder::new()
        .name("bitaria-win-save".to_string())
        .spawn(move || {
            thread::sleep(Duration::from_millis(250));
            if seq_clone.load(Ordering::Acquire) != ticket {
                return;
            }
            if let Some(snapshot) = slot_clone.lock().unwrap_or_else(|p| p.into_inner()).clone() {
                save_window_state(&app_clone, &snapshot);
            }
        });
}

fn capture_window_state(win: &WebviewWindow, slot: &Mutex<Option<PersistedWindowState>>) {
    if win.is_minimized().unwrap_or(false) {
        return;
    }
    let maximized = win.is_maximized().unwrap_or(false);
    let mut guard = slot.lock().unwrap_or_else(|p| p.into_inner());
    if maximized {
        if let Some(existing) = guard.as_mut() {
            existing.maximized = true;
        } else if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
            *guard = Some(PersistedWindowState {
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                maximized: true,
            });
        }
        return;
    }
    if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size())
        && size.width >= 600
        && size.height >= 480
        && pos.x > -10_000
        && pos.y > -10_000
    {
        *guard = Some(PersistedWindowState {
            x: pos.x,
            y: pos.y,
            width: size.width,
            height: size.height,
            maximized: false,
        });
    }
}

pub struct AppState {
    pub core: BitAriaCore,
    pub quitting: Arc<AtomicBool>,
    pub media_keys: MediaKeyController,
    pub lyrics_locked: Arc<AtomicBool>,
    pub latest_lyric: Arc<Mutex<Option<LyricBundle>>>,
    pub smtc: Arc<Mutex<Option<SmtcController>>>,
    #[cfg(windows)]
    pub win_taskbar: Arc<Mutex<Option<win_taskbar::WinTaskbarController>>>,
    window_state: Arc<Mutex<Option<PersistedWindowState>>>,
    window_save_seq: Arc<AtomicU64>,
}

pub fn run() {
    #[cfg(windows)]
    let _single_instance = match win_frame::acquire_single_instance_or_focus() {
        Some(guard) => guard,
        None => return,
    };
    app_log::init_startup_log();
    let _ = bitaria_core::seed_bundled_providers_if_needed();
    let _ = bitaria_core::seed_bundled_skins_if_needed();
    let _ = bitaria_core::seed_bundled_features_if_needed();
    let core = BitAriaCore::new(CoreConfig::desktop_default()).expect("initialize BitAriaCore");
    let media_keys_enabled = core.playback_settings().global_media_keys_enabled;
    let media_keys = MediaKeyController::new(core.clone(), media_keys_enabled);
    let quitting = Arc::new(AtomicBool::new(false));
    let lyrics_locked = Arc::new(AtomicBool::new(false));
    let latest_lyric: Arc<Mutex<Option<LyricBundle>>> = Arc::new(Mutex::new(None));
    let smtc: Arc<Mutex<Option<SmtcController>>> = Arc::new(Mutex::new(None));
    #[cfg(windows)]
    let win_taskbar: Arc<Mutex<Option<win_taskbar::WinTaskbarController>>> =
        Arc::new(Mutex::new(None));
    let window_state: Arc<Mutex<Option<PersistedWindowState>>> = Arc::new(Mutex::new(None));
    let window_save_seq = Arc::new(AtomicU64::new(0));
    let event_rx = core.subscribe_events();
    let setup_core = core.clone();
    let setup_smtc = Arc::clone(&smtc);
    #[cfg(windows)]
    let setup_taskbar = Arc::clone(&win_taskbar);
    let setup_win_state = Arc::clone(&window_state);

    let app = tauri::Builder::default()
        .manage(AppState {
            core,
            quitting,
            media_keys,
            lyrics_locked,
            latest_lyric,
            smtc,
            #[cfg(windows)]
            win_taskbar,
            window_state,
            window_save_seq,
        })
        .setup(move |app| {
            tray::init_tray(app.handle())?;
            if let Some(main_win) = app.get_webview_window("main") {
                if let Some(icon) = app.default_window_icon().cloned() {
                    let _ = main_win.set_icon(icon);
                }
                #[cfg(windows)]
                if let Ok(hwnd) = main_win.hwnd() {
                    win_frame::enable_fancyzones_compatible_frame(hwnd.0 as isize);
                    let ctrl = SmtcController::new(hwnd.0 as isize, setup_core.clone());
                    *setup_smtc.lock().unwrap_or_else(|p| p.into_inner()) = Some(ctrl);
                    let tb = win_taskbar::WinTaskbarController::init(
                        hwnd.0 as isize,
                        setup_core.clone(),
                        app.handle().clone(),
                    );
                    *setup_taskbar.lock().unwrap_or_else(|p| p.into_inner()) = Some(tb);
                }
                #[cfg(target_os = "macos")]
                {
                    let _ = main_win.set_decorations(true);
                    let _ = main_win.set_title_bar_style(tauri::TitleBarStyle::Overlay);
                }
                #[cfg(target_os = "linux")]
                mpris::register_app_handle(app.handle().clone());
                #[cfg(any(target_os = "linux", target_os = "macos"))]
                {
                    let ctrl = SmtcController::new(0, setup_core.clone());
                    *setup_smtc.lock().unwrap_or_else(|p| p.into_inner()) = Some(ctrl);
                }
                if let Some(saved) = load_window_state(app.handle()) {
                    let _ = main_win.set_size(PhysicalSize::new(saved.width, saved.height));
                    let _ = main_win.set_position(PhysicalPosition::new(saved.x, saved.y));
                    if saved.maximized {
                        let _ = main_win.maximize();
                    }
                    *setup_win_state.lock().unwrap_or_else(|p| p.into_inner()) = Some(saved);
                }
                let fallback_app = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(900));
                    if let Some(win) = fallback_app.get_webview_window("main")
                        && !win.is_visible().unwrap_or(true)
                    {
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                });
            }
            let setup_cli_core = setup_core.clone();
            let cli_paths: Vec<PathBuf> = std::env::args_os()
                .skip(1)
                .map(PathBuf::from)
                .filter(|p| {
                    p.is_file()
                        && p.extension()
                            .and_then(|e| e.to_str())
                            .map(|ext| {
                                audio_assoc::SUPPORTED_AUDIO_EXTENSIONS
                                    .contains(&ext.to_lowercase().as_str())
                            })
                            .unwrap_or(false)
                })
                .collect();
            if let Some(first_path) = cli_paths.into_iter().next() {
                let _ = thread::Builder::new()
                    .name("bitaria-open-args".to_string())
                    .spawn(move || {
                        let title = first_path
                            .file_stem()
                            .and_then(|s| s.to_str())
                            .map(ToOwned::to_owned);
                        let _ =
                            setup_cli_core.play_item_now(bitaria_core::PlayableItem::LocalFile {
                                path: first_path.to_string_lossy().to_string(),
                                title,
                            });
                    });
            }
            let handle = app.handle().clone();
            let title_ctrl = window_commands::WindowTitleController::new(handle.clone());
            let event_smtc = Arc::clone(&setup_smtc);
            #[cfg(windows)]
            let event_taskbar = Arc::clone(&setup_taskbar);
            let _ = thread::Builder::new()
                .name("bitaria-tauri-events".to_string())
                .spawn(move || {
                    while let Ok(evt) = event_rx.recv() {
                        app_log::log_core_event(&evt);
                        match &evt {
                            CoreEvent::TrackChanged { item, .. } => {
                                title_ctrl.update_track(item);
                            }
                            CoreEvent::Progress { snapshot } => {
                                title_ctrl.update_playback(&snapshot.phase);
                            }
                            _ => {}
                        }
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
                        #[cfg(windows)]
                        if let Ok(guard) = event_taskbar.lock()
                            && let Some(tb) = guard.as_ref()
                        {
                            match &evt {
                                CoreEvent::TrackChanged { item, .. } => {
                                    tb.update_track(item);
                                }
                                CoreEvent::Progress { snapshot } => {
                                    tb.update_playback(&snapshot.phase);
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
            commands::replace_upcoming_queue,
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
            storage_commands::comment_like,
            storage_commands::download_track,
            storage_commands::fetch_image_data_url,
            audio_assoc::get_audio_associations,
            audio_assoc::set_audio_associations,
            updater_commands::check_for_updates,
            updater_commands::download_and_install_update,
            updater_commands::open_external_url,
            tray::tray_menu_hide,
            tray::tray_menu_show_main,
            tray::tray_menu_open_settings,
            tray::tray_menu_quit,
            provider_commands::list_audio_providers,
            provider_commands::set_netease_provider_enabled,
            provider_commands::set_qq_provider_enabled,
            provider_commands::set_audio_provider_enabled,
            provider_commands::set_primary_audio_provider,
            provider_commands::provider_qr_create,
            provider_commands::provider_qr_poll,
            provider_commands::provider_auth_status,
            provider_commands::provider_auth_logout,
            provider_commands::provider_import_cookies,
            provider_commands::provider_invoke_extension,
            provider_commands::read_provider_ui_bundle,
            provider_commands::pick_provider_package_file,
            provider_commands::install_provider_package,
            provider_commands::install_provider_package_from_url,
            provider_commands::uninstall_provider_package,
            provider_commands::list_skin_packages,
            provider_commands::pick_skin_package_file,
            provider_commands::install_skin_package,
            provider_commands::install_skin_package_from_url,
            provider_commands::uninstall_skin_package,
            provider_commands::list_feature_packages,
            provider_commands::pick_feature_package_file,
            provider_commands::install_feature_package,
            provider_commands::install_feature_package_from_url,
            provider_commands::uninstall_feature_package,
            plugins::local_installer::pick_local_plugin_files,
            plugins::local_installer::install_local_plugin_packages,
            app_log::log_client_event,
            app_log::open_logs_dir,
            storage_commands::get_dsp_config,
            storage_commands::get_audio_spectrum,
            storage_commands::get_current_beat_grid,
            storage_commands::retry_current_beat_grid,
            storage_commands::set_dsp_config,
            storage_commands::get_dsp_presets,
            storage_commands::save_dsp_preset,
            storage_commands::delete_dsp_preset,
            storage_commands::parse_autoeq_text,
            storage_commands::scan_local_replay_gain,
            storage_commands::search_autoeq_headphones,
            storage_commands::fetch_autoeq_profile,
        ])
        .build(tauri::generate_context!())
        .expect("build BitAria desktop application");

    app.run(|app, event| match event {
        tauri::RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_),
            ..
        } if label == "main" => {
            if let Some(window) = app.get_webview_window("main") {
                let state = app.state::<AppState>();
                capture_window_state(&window, &state.window_state);
                schedule_save_window_state(app, &state.window_state, &state.window_save_seq);
            }
        }
        tauri::RunEvent::WindowEvent {
            label,
            event: tauri::WindowEvent::CloseRequested { api, .. },
            ..
        } if label == "main" => {
            let state = app.state::<AppState>();
            if let Some(window) = app.get_webview_window("main") {
                capture_window_state(&window, &state.window_state);
                if let Some(snapshot) = state
                    .window_state
                    .lock()
                    .unwrap_or_else(|p| p.into_inner())
                    .clone()
                {
                    save_window_state(app, &snapshot);
                }
            }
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
            if let Some(snapshot) = state
                .window_state
                .lock()
                .unwrap_or_else(|p| p.into_inner())
                .clone()
            {
                save_window_state(app, &snapshot);
            }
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
