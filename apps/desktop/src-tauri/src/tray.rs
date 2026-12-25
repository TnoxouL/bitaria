use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};

use crate::AppState;

const TRAY_ID: &str = "bitaria-tray";
const TRAY_MENU_LABEL: &str = "tray-menu";
const TRAY_MENU_W: f64 = 228.0;
const TRAY_MENU_H: f64 = 304.0;
const FOCUS_GUARD_MS: u64 = 260;

static LAST_TRAY_SHOWN_MS: AtomicU64 = AtomicU64::new(0);

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(windows)]
fn apply_windows_rounded_corners(win: &tauri::WebviewWindow) {
    use std::ffi::c_void;
    use std::mem::size_of;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Dwm::{
        DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmSetWindowAttribute,
    };

    if let Ok(hwnd) = win.hwnd() {
        let pref = DWMWCP_ROUND;
        unsafe {
            let _ = DwmSetWindowAttribute(
                HWND(hwnd.0 as *mut _),
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &pref as *const _ as *const c_void,
                size_of::<u32>() as u32,
            );
        }
    }
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn hide_tray_menu_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(TRAY_MENU_LABEL) {
        let _ = win.hide();
    }
}

fn position_tray_menu(win: &tauri::WebviewWindow, cursor: PhysicalPosition<f64>) {
    let scale = win.scale_factor().unwrap_or(1.0);
    let win_w = (TRAY_MENU_W * scale).round() as i32;
    let win_h = (TRAY_MENU_H * scale).round() as i32;
    let mut x = cursor.x.round() as i32 - win_w + 16;
    let mut y = cursor.y.round() as i32 - win_h - 8;

    if let Ok(Some(monitor)) = win.current_monitor() {
        let mon_pos = monitor.position();
        let mon_size = monitor.size();
        let min_x = mon_pos.x + 8;
        let max_x = mon_pos.x + mon_size.width as i32 - win_w - 8;
        let min_y = mon_pos.y + 8;
        let max_y = mon_pos.y + mon_size.height as i32 - win_h - 8;
        if y < min_y {
            y = cursor.y.round() as i32 + 8;
        }
        x = x.clamp(min_x, max_x.max(min_x));
        y = y.clamp(min_y, max_y.max(min_y));
    } else {
        x = x.max(8);
        y = y.max(8);
    }

    let _ = win.set_position(PhysicalPosition::new(x, y));
}

fn ensure_tray_menu_window(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    if let Some(win) = app.get_webview_window(TRAY_MENU_LABEL) {
        return Some(win);
    }

    let builder = WebviewWindowBuilder::new(
        app,
        TRAY_MENU_LABEL,
        WebviewUrl::App("index.html?window=tray-menu".into()),
    )
    .title("BitAria Tray Menu")
    .inner_size(TRAY_MENU_W, TRAY_MENU_H)
    .decorations(false)
    .transparent(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .shadow(true)
    .resizable(false)
    .visible(false);

    let win = builder.build().ok()?;
    #[cfg(windows)]
    apply_windows_rounded_corners(&win);
    let app_clone = app.clone();
    win.on_window_event(move |event| {
        if matches!(event, WindowEvent::Focused(false)) {
            let shown_at = LAST_TRAY_SHOWN_MS.load(Ordering::Acquire);
            if now_epoch_ms().saturating_sub(shown_at) >= FOCUS_GUARD_MS {
                hide_tray_menu_window(&app_clone);
            }
        }
    });
    Some(win)
}

fn show_tray_menu(app: &AppHandle, cursor: PhysicalPosition<f64>) {
    let Some(win) = ensure_tray_menu_window(app) else {
        return;
    };
    if win.is_visible().unwrap_or(false) {
        let _ = win.hide();
        return;
    }
    LAST_TRAY_SHOWN_MS.store(now_epoch_ms(), Ordering::Release);
    position_tray_menu(&win, cursor);
    let _ = app.emit("bitaria://tray-menu-open", ());
    let _ = win.show();
    let _ = win.set_focus();
}

#[tauri::command]
pub fn tray_menu_hide(app: AppHandle) {
    hide_tray_menu_window(&app);
}

#[tauri::command]
pub fn tray_menu_show_main(app: AppHandle) {
    hide_tray_menu_window(&app);
    show_main_window(&app);
}

#[tauri::command]
pub fn tray_menu_open_settings(app: AppHandle) {
    hide_tray_menu_window(&app);
    show_main_window(&app);
    let _ = app.emit("bitaria://open-settings", ());
}

#[tauri::command]
pub fn tray_menu_quit(app: AppHandle) {
    hide_tray_menu_window(&app);
    let state = app.state::<AppState>();
    state.quitting.store(true, Ordering::Release);
    app.exit(0);
}

pub fn init_tray(app: &AppHandle) -> tauri::Result<()> {
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("BitAria")
        .show_menu_on_left_click(false)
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
                hide_tray_menu_window(tray.app_handle());
                show_main_window(tray.app_handle());
            }
            TrayIconEvent::Click {
                button: MouseButton::Right,
                button_state: MouseButtonState::Up,
                position,
                ..
            } => {
                show_tray_menu(tray.app_handle(), position);
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let _tray = builder.build(app)?;
    let _ = ensure_tray_menu_window(app);
    Ok(())
}
