use std::sync::atomic::Ordering;

use bitaria_core::MediaKeyAction;
use tauri::menu::MenuBuilder;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::AppState;

const TRAY_ID: &str = "bitaria-tray";
const MENU_SHOW_HIDE: &str = "tray_show_hide";
const MENU_PLAY_PAUSE: &str = "tray_play_pause";
const MENU_PREV_TRACK: &str = "tray_prev_track";
const MENU_NEXT_TRACK: &str = "tray_next_track";
const MENU_QUIT: &str = "tray_quit";

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_visible().unwrap_or(false) {
            let _ = window.hide();
        } else {
            show_main_window(app);
        }
    }
}

fn dispatch_media_key(app: &AppHandle, action: MediaKeyAction) {
    let core = app.state::<AppState>().core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _ = core.handle_media_key(action);
    });
}

pub fn init_tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = MenuBuilder::new(app)
        .text(MENU_SHOW_HIDE, "显示 / 隐藏")
        .separator()
        .text(MENU_PLAY_PAUSE, "播放 / 暂停")
        .text(MENU_PREV_TRACK, "上一首")
        .text(MENU_NEXT_TRACK, "下一首")
        .separator()
        .text(MENU_QUIT, "退出")
        .build()?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("BitAria")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_SHOW_HIDE => toggle_main_window(app),
            MENU_PLAY_PAUSE => dispatch_media_key(app, MediaKeyAction::PlayPause),
            MENU_PREV_TRACK => dispatch_media_key(app, MediaKeyAction::PrevTrack),
            MENU_NEXT_TRACK => dispatch_media_key(app, MediaKeyAction::NextTrack),
            MENU_QUIT => {
                let state = app.state::<AppState>();
                state.quitting.store(true, Ordering::Release);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
            | TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } => {
                show_main_window(tray.app_handle());
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let _tray = builder.build(app)?;
    Ok(())
}
