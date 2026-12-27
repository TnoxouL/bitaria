use std::sync::atomic::Ordering;
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::Duration;

use bitaria_core::{LyricBundle, PlayableItem, PlaybackPhase};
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
        if matches!(
            event,
            WindowEvent::Destroyed | WindowEvent::CloseRequested { .. }
        ) {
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

const DEFAULT_TITLE: &str = "BitAria";
const MARQUEE_MAX_WIDTH: usize = 22;
const MARQUEE_GAP: &str = "    ";
const MARQUEE_TICK_MS: u64 = 450;
const MARQUEE_PAUSE_TICKS: usize = 3;

struct TitleState {
    full_title: String,
    is_playing: bool,
    scroll_offset: usize,
    pause_ticks: usize,
    last_applied: String,
    shutdown: bool,
}

pub struct WindowTitleController {
    shared: Arc<(Mutex<TitleState>, Condvar)>,
}

impl WindowTitleController {
    pub fn new(app: AppHandle) -> Self {
        let shared = Arc::new((
            Mutex::new(TitleState {
                full_title: DEFAULT_TITLE.to_string(),
                is_playing: false,
                scroll_offset: 0,
                pause_ticks: MARQUEE_PAUSE_TICKS,
                last_applied: String::new(),
                shutdown: false,
            }),
            Condvar::new(),
        ));

        let worker_shared = Arc::clone(&shared);
        let _ = thread::Builder::new()
            .name("bitaria-window-title".to_string())
            .spawn(move || run_title_loop(app, worker_shared));

        Self { shared }
    }

    pub fn update_track(&self, item: &PlayableItem) {
        let formatted = format_track_title(item);
        let (lock, cvar) = &*self.shared;
        if let Ok(mut state) = lock.lock()
            && state.full_title != formatted
        {
            state.full_title = formatted;
            state.scroll_offset = 0;
            state.pause_ticks = MARQUEE_PAUSE_TICKS;
            cvar.notify_all();
        }
    }

    pub fn update_playback(&self, phase: &PlaybackPhase) {
        let playing = matches!(phase, PlaybackPhase::Playing);
        let stopped = matches!(phase, PlaybackPhase::Stopped | PlaybackPhase::Idle);
        let (lock, cvar) = &*self.shared;
        if let Ok(mut state) = lock.lock() {
            let mut changed = false;
            if state.is_playing != playing {
                state.is_playing = playing;
                if !playing {
                    state.scroll_offset = 0;
                    state.pause_ticks = MARQUEE_PAUSE_TICKS;
                }
                changed = true;
            }
            if stopped && state.full_title != DEFAULT_TITLE {
                state.full_title = DEFAULT_TITLE.to_string();
                state.scroll_offset = 0;
                state.pause_ticks = MARQUEE_PAUSE_TICKS;
                changed = true;
            }
            if changed {
                cvar.notify_all();
            }
        }
    }
}

impl Drop for WindowTitleController {
    fn drop(&mut self) {
        let (lock, cvar) = &*self.shared;
        if let Ok(mut state) = lock.lock() {
            state.shutdown = true;
            cvar.notify_all();
        }
    }
}

fn run_title_loop(app: AppHandle, shared: Arc<(Mutex<TitleState>, Condvar)>) {
    let (lock, cvar) = &*shared;
    loop {
        let (next_title, should_tick) = {
            let mut state = lock.lock().unwrap_or_else(|p| p.into_inner());
            if state.shutdown {
                return;
            }
            let width = display_width(&state.full_title);
            let needs_scroll = state.is_playing && width > MARQUEE_MAX_WIDTH;
            let rendered = if needs_scroll {
                marquee_slice(&state.full_title, state.scroll_offset, MARQUEE_MAX_WIDTH)
            } else {
                state.full_title.clone()
            };

            let to_apply = if rendered != state.last_applied {
                state.last_applied = rendered.clone();
                Some(rendered)
            } else {
                None
            };

            if needs_scroll {
                if state.pause_ticks > 0 {
                    state.pause_ticks -= 1;
                } else {
                    let loop_len = state.full_title.chars().count() + MARQUEE_GAP.chars().count();
                    state.scroll_offset = (state.scroll_offset + 1) % loop_len.max(1);
                    if state.scroll_offset == 0 {
                        state.pause_ticks = MARQUEE_PAUSE_TICKS;
                    }
                }
            }
            (to_apply, needs_scroll)
        };

        if let Some(title) = next_title
            && let Some(win) = app.get_webview_window("main")
        {
            let _ = win.set_title(&title);
        }

        let guard = lock.lock().unwrap_or_else(|p| p.into_inner());
        if guard.shutdown {
            return;
        }
        if should_tick {
            drop(cvar.wait_timeout(guard, Duration::from_millis(MARQUEE_TICK_MS)));
        } else {
            drop(cvar.wait(guard));
        }
    }
}

fn format_track_title(item: &PlayableItem) -> String {
    match item {
        PlayableItem::ProviderTrack { track, .. } => {
            let title = track.title.trim();
            let artist = track.artists.join(" / ");
            let artist = artist.trim();
            if title.is_empty() {
                DEFAULT_TITLE.to_string()
            } else if artist.is_empty() {
                title.to_string()
            } else {
                format!("{title} - {artist}")
            }
        }
        PlayableItem::LocalFile { title, path } => {
            let resolved = title
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| {
                    std::path::Path::new(path)
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or(DEFAULT_TITLE)
                        .to_string()
                });
            if resolved.is_empty() {
                DEFAULT_TITLE.to_string()
            } else {
                resolved
            }
        }
    }
}

fn char_width(ch: char) -> usize {
    let cp = ch as u32;
    let wide = (0x1100..=0x115F).contains(&cp)
        || (0x2E80..=0xA4CF).contains(&cp)
        || (0xAC00..=0xD7A3).contains(&cp)
        || (0xF900..=0xFAFF).contains(&cp)
        || (0xFE10..=0xFE6F).contains(&cp)
        || (0xFF00..=0xFF60).contains(&cp)
        || (0xFFE0..=0xFFE6).contains(&cp)
        || (0x20000..=0x3FFFF).contains(&cp);
    if wide { 2 } else { 1 }
}

fn display_width(text: &str) -> usize {
    text.chars().map(char_width).sum()
}

fn marquee_slice(text: &str, char_offset: usize, max_width: usize) -> String {
    let mut ring: Vec<char> = text.chars().collect();
    ring.extend(MARQUEE_GAP.chars());
    let len = ring.len();
    if len == 0 {
        return DEFAULT_TITLE.to_string();
    }
    let start = char_offset % len;
    let mut out = String::new();
    let mut width = 0usize;
    for step in 0..len {
        let ch = ring[(start + step) % len];
        let w = char_width(ch);
        if width + w > max_width {
            break;
        }
        out.push(ch);
        width += w;
    }
    out
}
