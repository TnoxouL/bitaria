use std::ffi::c_void;
use std::mem::size_of;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;

use bitaria_core::{BitAriaCore, MediaKeyAction, PlayableItem, PlaybackPhase};
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, RgbaImage};
use tauri::{AppHandle, Emitter};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DWMWA_FORCE_ICONIC_REPRESENTATION, DWMWA_HAS_ICONIC_BITMAP, DwmInvalidateIconicBitmaps,
    DwmSetIconicLivePreviewBitmap, DwmSetIconicThumbnail, DwmSetWindowAttribute,
};
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateBitmap, CreateDIBSection, DIB_RGB_COLORS,
    DeleteObject, GetDC, HBITMAP, ReleaseDC,
};
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance};
use windows::Win32::UI::Shell::{
    DefSubclassProc, ITaskbarList3, SetWindowSubclass, THBF_ENABLED, THBN_CLICKED, THB_FLAGS,
    THB_ICON, THB_TOOLTIP, THUMBBUTTON, TaskbarList,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateIconIndirect, DestroyIcon, GetClientRect, HICON, ICONINFO, PostMessageW,
    RegisterWindowMessageW, WM_APP, WM_COMMAND, WM_DWMSENDICONICLIVEPREVIEWBITMAP,
    WM_DWMSENDICONICTHUMBNAIL,
};
use windows::core::{BOOL, PCWSTR, w};

const TASKBAR_SUBCLASS_ID: usize = 0xB17A_0002;
const WM_TASKBAR_SYNC: u32 = WM_APP + 0x41;

const BTN_ID_PREV: u32 = 0x5101;
const BTN_ID_PLAY_PAUSE: u32 = 0x5102;
const BTN_ID_NEXT: u32 = 0x5103;
const BTN_ID_LIKE: u32 = 0x5104;

struct TaskbarIcons {
    prev: HICON,
    play: HICON,
    pause: HICON,
    next: HICON,
    heart_outline: HICON,
    heart_filled: HICON,
}

unsafe impl Send for TaskbarIcons {}
unsafe impl Sync for TaskbarIcons {}

impl Drop for TaskbarIcons {
    fn drop(&mut self) {
        unsafe {
            let _ = DestroyIcon(self.prev);
            let _ = DestroyIcon(self.play);
            let _ = DestroyIcon(self.pause);
            let _ = DestroyIcon(self.next);
            let _ = DestroyIcon(self.heart_outline);
            let _ = DestroyIcon(self.heart_filled);
        }
    }
}

struct TaskbarShared {
    hwnd_raw: isize,
    core: BitAriaCore,
    app: AppHandle,
    taskbar_created_msg: u32,
    buttons_added: AtomicBool,
    cover_seq: AtomicU64,
    state: Mutex<TaskbarPlaybackState>,
    icons: TaskbarIcons,
}

#[derive(Default)]
struct TaskbarPlaybackState {
    track_id: Option<String>,
    title: String,
    artist: String,
    cover_url: Option<String>,
    cover_image: Option<Arc<RgbaImage>>,
    is_playing: bool,
    is_liked: bool,
    iconic_enabled: bool,
}

static GLOBAL_TASKBAR: OnceLock<Arc<TaskbarShared>> = OnceLock::new();

pub struct WinTaskbarController {
    shared: Arc<TaskbarShared>,
}

impl WinTaskbarController {
    pub fn init(hwnd_raw: isize, core: BitAriaCore, app: AppHandle) -> Self {
        let shared = GLOBAL_TASKBAR
            .get_or_init(|| {
                let msg = unsafe { RegisterWindowMessageW(w!("TaskbarButtonCreated")) };
                Arc::new(TaskbarShared {
                    hwnd_raw,
                    core,
                    app,
                    taskbar_created_msg: msg,
                    buttons_added: AtomicBool::new(false),
                    cover_seq: AtomicU64::new(0),
                    state: Mutex::new(TaskbarPlaybackState::default()),
                    icons: build_taskbar_icons(),
                })
            })
            .clone();

        let hwnd = HWND(hwnd_raw as *mut c_void);
        unsafe {
            let _ = SetWindowSubclass(hwnd, Some(taskbar_subclass_proc), TASKBAR_SUBCLASS_ID, 0);
            let _ = PostMessageW(Some(hwnd), WM_TASKBAR_SYNC, WPARAM(0), LPARAM(0));
        }
        Self { shared }
    }

    pub fn update_track(&self, item: &PlayableItem) {
        let (track_id, title, artist, cover_url) = match item {
            PlayableItem::ProviderTrack { track } => (
                Some(track.id.clone()),
                track.title.clone(),
                track.artists.join(" / "),
                track.cover_url.clone(),
            ),
            PlayableItem::LocalFile { path, title } => {
                let fallback = std::path::Path::new(path)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("本地音频")
                    .to_string();
                (None, title.clone().unwrap_or(fallback), "本地曲库".to_string(), None)
            }
        };

        let mut need_fetch_cover = false;
        {
            let mut guard = self.shared.state.lock().unwrap_or_else(|p| p.into_inner());
            let same_cover = guard.cover_url.is_some() && guard.cover_url == cover_url;
            guard.track_id = track_id.clone();
            guard.title = title;
            guard.artist = artist;
            if !same_cover {
                guard.cover_url = cover_url.clone();
                guard.cover_image = None;
                need_fetch_cover = cover_url.is_some();
            }
        }

        if let Some(tid) = track_id {
            let shared_like = Arc::clone(&self.shared);
            let _ = thread::Builder::new()
                .name("bitaria-tb-like-check".to_string())
                .spawn(move || {
                    if let Ok(ids) = shared_like.core.liked_ids(None) {
                        let liked = ids.iter().any(|id| id == &tid);
                        let mut guard = shared_like.state.lock().unwrap_or_else(|p| p.into_inner());
                        if guard.track_id.as_deref() == Some(tid.as_str()) {
                            guard.is_liked = liked;
                            drop(guard);
                            post_sync(&shared_like);
                        }
                    }
                });
        } else {
            let mut guard = self.shared.state.lock().unwrap_or_else(|p| p.into_inner());
            guard.is_liked = false;
        }

        if need_fetch_cover && let Some(url) = cover_url {
            let ticket = self.shared.cover_seq.fetch_add(1, Ordering::AcqRel) + 1;
            let shared_cover = Arc::clone(&self.shared);
            let _ = thread::Builder::new()
                .name("bitaria-tb-cover".to_string())
                .spawn(move || {
                    if let Some(img) = fetch_and_decode_square_cover(&url) {
                        if shared_cover.cover_seq.load(Ordering::Acquire) != ticket {
                            return;
                        }
                        {
                            let mut guard =
                                shared_cover.state.lock().unwrap_or_else(|p| p.into_inner());
                            guard.cover_image = Some(Arc::new(img));
                        }
                        post_sync(&shared_cover);
                    }
                });
        }

        post_sync(&self.shared);
    }

    pub fn update_playback(&self, phase: &PlaybackPhase) {
        let next_playing = matches!(phase, PlaybackPhase::Playing);
        let changed = {
            let mut guard = self.shared.state.lock().unwrap_or_else(|p| p.into_inner());
            if guard.is_playing != next_playing {
                guard.is_playing = next_playing;
                true
            } else {
                false
            }
        };
        if changed {
            post_sync(&self.shared);
        }
    }

    pub fn set_liked_state(&self, track_id: &str, liked: bool) {
        let changed = {
            let mut guard = self.shared.state.lock().unwrap_or_else(|p| p.into_inner());
            if guard.track_id.as_deref() == Some(track_id) && guard.is_liked != liked {
                guard.is_liked = liked;
                true
            } else {
                false
            }
        };
        if changed {
            post_sync(&self.shared);
        }
    }
}

fn post_sync(shared: &TaskbarShared) {
    let hwnd = HWND(shared.hwnd_raw as *mut c_void);
    unsafe {
        let _ = PostMessageW(Some(hwnd), WM_TASKBAR_SYNC, WPARAM(0), LPARAM(0));
    }
}

fn fetch_and_decode_square_cover(raw_url: &str) -> Option<RgbaImage> {
    let url = if raw_url.starts_with("http://") {
        format!("https://{}", &raw_url["http://".len()..])
    } else {
        raw_url.to_string()
    };
    let resp = ureq::get(&url)
        .set("Referer", "https://music.163.com/")
        .set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)")
        .call()
        .ok()?;
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut resp.into_reader(), &mut bytes).ok()?;
    let dyn_img = image::load_from_memory(&bytes).ok()?;
    Some(crop_center_square(&dyn_img, 256))
}

fn crop_center_square(img: &DynamicImage, target: u32) -> RgbaImage {
    let (w, h) = img.dimensions();
    let side = w.min(h).max(1);
    let x = (w - side) / 2;
    let y = (h - side) / 2;
    let cropped = img.crop_imm(x, y, side, side);
    cropped.resize_exact(target, target, FilterType::Triangle).to_rgba8()
}

fn create_hbitmap_from_rgba(rgba: &RgbaImage) -> Option<HBITMAP> {
    let (w, h) = rgba.dimensions();
    if w == 0 || h == 0 {
        return None;
    }
    let bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w as i32,
            biHeight: -(h as i32),
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits_ptr: *mut c_void = std::ptr::null_mut();
    unsafe {
        let hdc = GetDC(None);
        let hbm = CreateDIBSection(Some(hdc), &bmi, DIB_RGB_COLORS, &mut bits_ptr, None, 0).ok()?;
        ReleaseDC(None, hdc);
        if bits_ptr.is_null() {
            let _ = DeleteObject(hbm.into());
            return None;
        }
        let dst = std::slice::from_raw_parts_mut(bits_ptr as *mut u8, (w * h * 4) as usize);
        let src = rgba.as_raw();
        for (d, s) in dst.chunks_exact_mut(4).zip(src.chunks_exact(4)) {
            let a = s[3] as u16;
            d[0] = ((s[2] as u16 * a) / 255) as u8;
            d[1] = ((s[1] as u16 * a) / 255) as u8;
            d[2] = ((s[0] as u16 * a) / 255) as u8;
            d[3] = s[3];
        }
        Some(hbm)
    }
}

fn create_hicon_from_rgba(rgba: &RgbaImage) -> HICON {
    let (w, h) = rgba.dimensions();
    let Some(color_bm) = create_hbitmap_from_rgba(rgba) else {
        return HICON::default();
    };
    let mask_bytes = vec![0u8; ((w as usize + 7) / 8) * h as usize];
    unsafe {
        let mask_bm = CreateBitmap(w as i32, h as i32, 1, 1, Some(mask_bytes.as_ptr() as *const _));
        let info = ICONINFO {
            fIcon: BOOL(1),
            xHotspot: 0,
            yHotspot: 0,
            hbmMask: mask_bm,
            hbmColor: color_bm,
        };
        let icon = CreateIconIndirect(&info).unwrap_or_default();
        let _ = DeleteObject(color_bm.into());
        let _ = DeleteObject(mask_bm.into());
        icon
    }
}

fn build_taskbar_icons() -> TaskbarIcons {
    TaskbarIcons {
        prev: create_hicon_from_rgba(&draw_prev_icon()),
        play: create_hicon_from_rgba(&draw_play_icon()),
        pause: create_hicon_from_rgba(&draw_pause_icon()),
        next: create_hicon_from_rgba(&draw_next_icon()),
        heart_outline: create_hicon_from_rgba(&draw_heart_icon(false)),
        heart_filled: create_hicon_from_rgba(&draw_heart_icon(true)),
    }
}

fn blend_pixel(img: &mut RgbaImage, x: i32, y: i32, color: [u8; 4], cov: f32) {
    if x < 0 || y < 0 || x >= img.width() as i32 || y >= img.height() as i32 || cov <= 0.0 {
        return;
    }
    let a = (color[3] as f32 * cov.clamp(0.0, 1.0)).round() as u8;
    if a == 0 {
        return;
    }
    let px = img.get_pixel_mut(x as u32, y as u32);
    if a > px[3] {
        *px = image::Rgba([color[0], color[1], color[2], a]);
    }
}

fn draw_prev_icon() -> RgbaImage {
    let mut img = RgbaImage::new(24, 24);
    let col = [232, 232, 236, 255];
    for y in 5..19 {
        for x in 5..8 {
            blend_pixel(&mut img, x, y, col, 1.0);
        }
    }
    for y in 5..19 {
        let dy = (y as f32 - 11.5).abs();
        let half = 6.5 - dy;
        let left = (18.5 - half * 1.45).max(9.0);
        for x in 9..19 {
            let xf = x as f32;
            if xf >= left {
                blend_pixel(&mut img, x, y, col, (xf - left + 0.8).clamp(0.0, 1.0));
            }
        }
    }
    img
}

fn draw_next_icon() -> RgbaImage {
    let mut img = RgbaImage::new(24, 24);
    let col = [232, 232, 236, 255];
    for y in 5..19 {
        for x in 16..19 {
            blend_pixel(&mut img, x, y, col, 1.0);
        }
    }
    for y in 5..19 {
        let dy = (y as f32 - 11.5).abs();
        let half = 6.5 - dy;
        let right = (5.5 + half * 1.45).min(15.0);
        for x in 5..15 {
            let xf = x as f32;
            if xf <= right {
                blend_pixel(&mut img, x, y, col, (right - xf + 0.8).clamp(0.0, 1.0));
            }
        }
    }
    img
}

fn draw_play_icon() -> RgbaImage {
    let mut img = RgbaImage::new(24, 24);
    let col = [255, 255, 255, 255];
    for y in 4..20 {
        let dy = (y as f32 - 11.5).abs();
        let half = 7.5 - dy;
        let right = (6.5 + half * 1.55).min(19.0);
        for x in 6..20 {
            let xf = x as f32;
            if xf <= right {
                blend_pixel(&mut img, x, y, col, (right - xf + 0.8).clamp(0.0, 1.0));
            }
        }
    }
    img
}

fn draw_pause_icon() -> RgbaImage {
    let mut img = RgbaImage::new(24, 24);
    let col = [255, 255, 255, 255];
    for y in 5..19 {
        for x in 6..10 {
            blend_pixel(&mut img, x, y, col, 1.0);
        }
        for x in 14..18 {
            blend_pixel(&mut img, x, y, col, 1.0);
        }
    }
    img
}

fn draw_heart_icon(filled: bool) -> RgbaImage {
    let mut img = RgbaImage::new(24, 24);
    let col = if filled {
        [255, 62, 96, 255]
    } else {
        [218, 218, 224, 255]
    };
    for y in 0..24 {
        for x in 0..24 {
            let nx = (x as f32 - 11.5) / 7.2;
            let ny = -(y as f32 - 12.2) / 7.2;
            let v = (nx * nx + ny * ny - 1.0).powi(3) - nx * nx * ny * ny * ny;
            if filled {
                if v <= 0.08 {
                    let cov = ((0.08 - v) / 0.16).clamp(0.0, 1.0);
                    blend_pixel(&mut img, x, y, col, cov);
                }
            } else if v <= 0.08 && v >= -0.32 {
                let cov = (1.0 - ((v + 0.12).abs() / 0.22)).clamp(0.0, 1.0);
                blend_pixel(&mut img, x, y, col, cov);
            }
        }
    }
    img
}

fn fill_tip_utf16(dst: &mut [u16; 260], text: &str) {
    dst.fill(0);
    for (slot, unit) in dst.iter_mut().take(259).zip(text.encode_utf16()) {
        *slot = unit;
    }
}

fn make_thumb_button(id: u32, icon: HICON, tip: &str) -> THUMBBUTTON {
    let mut btn = THUMBBUTTON {
        dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
        iId: id,
        hIcon: icon,
        dwFlags: THBF_ENABLED,
        ..Default::default()
    };
    fill_tip_utf16(&mut btn.szTip, tip);
    btn
}

fn sync_taskbar_on_ui_thread(hwnd: HWND, shared: &TaskbarShared) {
    let (title, artist, is_playing, is_liked, has_cover, prev_iconic) = {
        let guard = shared.state.lock().unwrap_or_else(|p| p.into_inner());
        (
            guard.title.clone(),
            guard.artist.clone(),
            guard.is_playing,
            guard.is_liked,
            guard.cover_image.is_some(),
            guard.iconic_enabled,
        )
    };

    unsafe {
        if let Ok(tb) = CoCreateInstance::<_, ITaskbarList3>(&TaskbarList, None, CLSCTX_INPROC_SERVER)
        {
            let _ = tb.HrInit();
            let buttons = [
                make_thumb_button(BTN_ID_PREV, shared.icons.prev, "上一首"),
                make_thumb_button(
                    BTN_ID_PLAY_PAUSE,
                    if is_playing {
                        shared.icons.pause
                    } else {
                        shared.icons.play
                    },
                    if is_playing { "暂停" } else { "播放" },
                ),
                make_thumb_button(BTN_ID_NEXT, shared.icons.next, "下一首"),
                make_thumb_button(
                    BTN_ID_LIKE,
                    if is_liked {
                        shared.icons.heart_filled
                    } else {
                        shared.icons.heart_outline
                    },
                    if is_liked { "取消喜欢" } else { "喜欢" },
                ),
            ];
            if !shared.buttons_added.load(Ordering::Acquire) {
                if tb.ThumbBarAddButtons(hwnd, &buttons).is_ok() {
                    shared.buttons_added.store(true, Ordering::Release);
                }
            } else {
                let _ = tb.ThumbBarUpdateButtons(hwnd, &buttons);
            }

            let tooltip = if title.is_empty() {
                "BitAria".to_string()
            } else if artist.is_empty() {
                title
            } else {
                format!("{title} - {artist}")
            };
            let wide: Vec<u16> = tooltip.encode_utf16().chain(std::iter::once(0)).collect();
            let _ = tb.SetThumbnailTooltip(hwnd, PCWSTR(wide.as_ptr()));
        }

        if has_cover != prev_iconic {
            let flag = BOOL(if has_cover { 1 } else { 0 });
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_FORCE_ICONIC_REPRESENTATION,
                &flag as *const BOOL as *const c_void,
                size_of::<BOOL>() as u32,
            );
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_HAS_ICONIC_BITMAP,
                &flag as *const BOOL as *const c_void,
                size_of::<BOOL>() as u32,
            );
            let mut guard = shared.state.lock().unwrap_or_else(|p| p.into_inner());
            guard.iconic_enabled = has_cover;
        }
        if has_cover {
            let _ = DwmInvalidateIconicBitmaps(hwnd);
        }
    }
}

fn handle_iconic_thumbnail(hwnd: HWND, lparam: LPARAM, shared: &TaskbarShared) {
    let max_w = ((lparam.0 >> 16) & 0xFFFF) as u32;
    let max_h = (lparam.0 & 0xFFFF) as u32;
    let side = max_w.min(max_h).clamp(32, 512);
    let cover = {
        let guard = shared.state.lock().unwrap_or_else(|p| p.into_inner());
        guard.cover_image.clone()
    };
    let Some(img) = cover else {
        return;
    };
    let resized = image::imageops::resize(img.as_ref(), side, side, FilterType::Triangle);
    if let Some(hbm) = create_hbitmap_from_rgba(&resized) {
        unsafe {
            let _ = DwmSetIconicThumbnail(hwnd, hbm, 0);
            let _ = DeleteObject(hbm.into());
        }
    }
}

fn handle_iconic_live_preview(hwnd: HWND, shared: &TaskbarShared) {
    let cover = {
        let guard = shared.state.lock().unwrap_or_else(|p| p.into_inner());
        guard.cover_image.clone()
    };
    let Some(img) = cover else {
        return;
    };
    let mut rect = windows::Win32::Foundation::RECT::default();
    unsafe {
        if GetClientRect(hwnd, &mut rect).is_err() {
            return;
        }
    }
    let w = (rect.right - rect.left).max(320) as u32;
    let h = (rect.bottom - rect.top).max(240) as u32;
    let side = (w.min(h) as f32 * 0.55) as u32;
    let side = side.clamp(128, 420);
    let resized = image::imageops::resize(img.as_ref(), side, side, FilterType::Triangle);
    let mut canvas = RgbaImage::from_pixel(w, h, image::Rgba([18, 18, 22, 255]));
    let ox = (w - side) / 2;
    let oy = (h - side) / 2;
    image::imageops::overlay(&mut canvas, &resized, i64::from(ox), i64::from(oy));
    if let Some(hbm) = create_hbitmap_from_rgba(&canvas) {
        let pt = POINT { x: 0, y: 0 };
        unsafe {
            let _ = DwmSetIconicLivePreviewBitmap(hwnd, hbm, Some(&pt), 0);
            let _ = DeleteObject(hbm.into());
        }
    }
}

fn handle_thumb_button_click(btn_id: u32, shared: &Arc<TaskbarShared>) {
    match btn_id {
        BTN_ID_PREV => {
            let _ = shared.core.handle_media_key(MediaKeyAction::PrevTrack);
        }
        BTN_ID_PLAY_PAUSE => {
            let _ = shared.core.handle_media_key(MediaKeyAction::PlayPause);
        }
        BTN_ID_NEXT => {
            let _ = shared.core.handle_media_key(MediaKeyAction::NextTrack);
        }
        BTN_ID_LIKE => {
            let (tid, next_like) = {
                let guard = shared.state.lock().unwrap_or_else(|p| p.into_inner());
                let Some(id) = guard.track_id.clone() else {
                    return;
                };
                (id, !guard.is_liked)
            };
            let shared_clone = Arc::clone(shared);
            let _ = thread::Builder::new()
                .name("bitaria-tb-like".to_string())
                .spawn(move || {
                    if shared_clone.core.track_like(&tid, next_like).is_ok() {
                        {
                            let mut guard =
                                shared_clone.state.lock().unwrap_or_else(|p| p.into_inner());
                            if guard.track_id.as_deref() == Some(tid.as_str()) {
                                guard.is_liked = next_like;
                            }
                        }
                        post_sync(&shared_clone);
                        let _ = shared_clone.app.emit(
                            "bitaria://track-liked-changed",
                            serde_json::json!({ "track_id": tid, "liked": next_like }),
                        );
                    }
                });
        }
        _ => {}
    }
}

unsafe extern "system" fn taskbar_subclass_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _uid: usize,
    _ref_data: usize,
) -> LRESULT {
    if let Some(shared) = GLOBAL_TASKBAR.get() {
        if msg == shared.taskbar_created_msg && shared.taskbar_created_msg != 0 {
            shared.buttons_added.store(false, Ordering::Release);
            sync_taskbar_on_ui_thread(hwnd, shared);
            return LRESULT(0);
        }
        if msg == WM_TASKBAR_SYNC {
            sync_taskbar_on_ui_thread(hwnd, shared);
            return LRESULT(0);
        }
        if msg == WM_DWMSENDICONICTHUMBNAIL {
            handle_iconic_thumbnail(hwnd, lparam, shared);
            return LRESULT(0);
        }
        if msg == WM_DWMSENDICONICLIVEPREVIEWBITMAP {
            handle_iconic_live_preview(hwnd, shared);
            return LRESULT(0);
        }
        if msg == WM_COMMAND {
            let code = ((wparam.0 >> 16) & 0xFFFF) as u32;
            let id = (wparam.0 & 0xFFFF) as u32;
            if code == THBN_CLICKED {
                handle_thumb_button_click(id, shared);
                return LRESULT(0);
            }
        }
    }
    unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
}
