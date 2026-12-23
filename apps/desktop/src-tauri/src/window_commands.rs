use std::sync::atomic::Ordering;

use bitaria_core::LyricBundle;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use crate::AppState;

pub const LYRICS_WINDOW_LABEL: &str = "desktop-lyrics";
pub const DESKTOP_LYRICS_STATE_EVENT: &str = "bitaria://desktop-lyrics-state";

#[derive(Debug, Clone, Serialize)]
pub struct DesktopLyricsState {
    pub visible: bool,
    pub locked: bool,
}

fn emit_lyrics_state(app: &AppHandle, state: &DesktopLyricsState) {
    let _ = app.emit(DESKTOP_LYRICS_STATE_EVENT, state);
}

#[tauri::command]
pub async fn window_minimize(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        win.minimize().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn window_toggle_maximize(app: AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("main") {
        let is_max = win.is_maximized().map_err(|e| e.to_string())?;
        if is_max {
            win.unmaximize().map_err(|e| e.to_string())?;
            return Ok(false);
        }
        win.maximize().map_err(|e| e.to_string())?;
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
pub async fn window_is_maximized(app: AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("main") {
        return win.is_maximized().map_err(|e| e.to_string());
    }
    Ok(false)
}

#[tauri::command]
pub async fn window_close(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    let close_to_tray = state.core.playback_settings().close_to_tray;
    if close_to_tray {
        if let Some(win) = app.get_webview_window("main") {
            win.hide().map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    state.quitting.store(true, Ordering::Release);
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub async fn window_start_dragging(app: AppHandle, label: Option<String>) -> Result<(), String> {
    let target = label.as_deref().unwrap_or("main");
    if let Some(win) = app.get_webview_window(target) {
        win.start_dragging().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn toggle_desktop_lyrics(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DesktopLyricsState, String> {
    if let Some(win) = app.get_webview_window(LYRICS_WINDOW_LABEL) {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            win.hide().map_err(|e| e.to_string())?;
            let next = DesktopLyricsState {
                visible: false,
                locked: state.lyrics_locked.load(Ordering::Acquire),
            };
            emit_lyrics_state(&app, &next);
            return Ok(next);
        }
        win.show().map_err(|e| e.to_string())?;
        let next = DesktopLyricsState {
            visible: true,
            locked: state.lyrics_locked.load(Ordering::Acquire),
        };
        emit_lyrics_state(&app, &next);
        return Ok(next);
    }

    let builder = WebviewWindowBuilder::new(
        &app,
        LYRICS_WINDOW_LABEL,
        WebviewUrl::App("index.html?window=lyrics".into()),
    )
    .title("BitAria Lyrics")
    .inner_size(820.0, 148.0)
    .min_inner_size(420.0, 96.0)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .shadow(false)
    .resizable(true);

    let win = builder.build().map_err(|e| e.to_string())?;
    let locked = state.lyrics_locked.load(Ordering::Acquire);
    let _ = win.set_ignore_cursor_events(locked);
    let app_for_evt = app.clone();
    let locked_for_evt = std::sync::Arc::clone(&state.lyrics_locked);
    win.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed | WindowEvent::CloseRequested { .. }) {
            let next = DesktopLyricsState {
                visible: false,
                locked: locked_for_evt.load(Ordering::Acquire),
            };
            emit_lyrics_state(&app_for_evt, &next);
        }
    });
    let next = DesktopLyricsState {
        visible: true,
        locked,
    };
    emit_lyrics_state(&app, &next);
    Ok(next)
}

#[tauri::command]
pub async fn set_desktop_lyrics_locked(
    app: AppHandle,
    state: State<'_, AppState>,
    locked: bool,
) -> Result<DesktopLyricsState, String> {
    state.lyrics_locked.store(locked, Ordering::Release);
    let mut visible = false;
    if let Some(win) = app.get_webview_window(LYRICS_WINDOW_LABEL) {
        win.set_ignore_cursor_events(locked)
            .map_err(|e| e.to_string())?;
        visible = win.is_visible().unwrap_or(false);
    }
    let next = DesktopLyricsState { visible, locked };
    emit_lyrics_state(&app, &next);
    Ok(next)
}

#[tauri::command]
pub async fn get_desktop_lyrics_state(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DesktopLyricsState, String> {
    let visible = app
        .get_webview_window(LYRICS_WINDOW_LABEL)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    Ok(DesktopLyricsState {
        visible,
        locked: state.lyrics_locked.load(Ordering::Acquire),
    })
}

#[tauri::command]
pub async fn get_cached_lyric(state: State<'_, AppState>) -> Result<Option<LyricBundle>, String> {
    Ok(state
        .latest_lyric
        .lock()
        .unwrap_or_else(|p| p.into_inner())
        .clone())
}
