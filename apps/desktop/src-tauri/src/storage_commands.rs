use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use bitaria_core::preferences::{load_json_or_default, save_json_atomic};
use bitaria_core::{
    PlaybackSettings, default_desktop_config_dir, migrate_directory_files,
    resolve_effective_download_dir,
};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::AppState;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PersistedPluginsState {
    #[serde(default)]
    pub active_theme_id: Option<String>,
    #[serde(default)]
    pub active_slot_ids: HashMap<String, String>,
    #[serde(default)]
    pub custom_themes: Vec<serde_json::Value>,
    #[serde(default)]
    pub plugin_settings: HashMap<String, serde_json::Value>,
    #[serde(default)]
    pub suspended_by_layout: HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct StoragePathsInfo {
    pub config_dir: String,
    pub plugins_dir: String,
    pub audio_cache_dir: String,
    pub download_dir: String,
    pub logs_dir: String,
    pub audio_cache_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct DownloadDirChangeResult {
    pub download_dir: String,
    pub migrated_files: usize,
    pub settings: PlaybackSettings,
    pub local_library: bitaria_core::LocalLibrarySnapshot,
}

fn plugins_state_path() -> PathBuf {
    default_desktop_config_dir().join("plugins_state.json")
}

fn plugins_dir_path() -> PathBuf {
    default_desktop_config_dir().join("plugins")
}

fn audio_cache_dir_path() -> PathBuf {
    default_desktop_config_dir().join("cache").join("audio")
}

fn dir_size_bytes(dir: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    let mut total = 0_u64;
    for entry in entries.flatten() {
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                total = total.saturating_add(meta.len());
            } else if meta.is_dir() {
                total = total.saturating_add(dir_size_bytes(&entry.path()));
            }
        }
    }
    total
}

fn build_storage_info(download_dir_cfg: &str) -> StoragePathsInfo {
    let config_dir = default_desktop_config_dir();
    let plugins_dir = plugins_dir_path();
    let audio_cache_dir = audio_cache_dir_path();
    let download_dir = resolve_effective_download_dir(download_dir_cfg);
    let logs_dir = crate::app_log::logs_dir_path();
    let _ = fs::create_dir_all(&plugins_dir);
    let _ = fs::create_dir_all(&audio_cache_dir);
    let _ = fs::create_dir_all(&download_dir);
    let _ = fs::create_dir_all(&logs_dir);
    StoragePathsInfo {
        config_dir: config_dir.to_string_lossy().into_owned(),
        plugins_dir: plugins_dir.to_string_lossy().into_owned(),
        audio_cache_dir: audio_cache_dir.to_string_lossy().into_owned(),
        download_dir: download_dir.to_string_lossy().into_owned(),
        logs_dir: logs_dir.to_string_lossy().into_owned(),
        audio_cache_bytes: dir_size_bytes(&audio_cache_dir),
    }
}

#[tauri::command]
pub async fn get_plugins_state() -> Result<PersistedPluginsState, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let _ = fs::create_dir_all(plugins_dir_path());
        let path = plugins_state_path();
        let (state, _) = load_json_or_default::<PersistedPluginsState>(&path, "plugins state");
        Ok(state)
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn save_plugins_state(state: PersistedPluginsState) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _ = fs::create_dir_all(plugins_dir_path());
        let path = plugins_state_path();
        save_json_atomic(&path, &state).map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn get_storage_info(state: State<'_, AppState>) -> Result<StoragePathsInfo, String> {
    let dl_cfg = state.core.playback_settings().download_dir;
    tauri::async_runtime::spawn_blocking(move || Ok(build_storage_info(&dl_cfg)))
        .await
        .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn clear_audio_cache(state: State<'_, AppState>) -> Result<StoragePathsInfo, String> {
    let dl_cfg = state.core.playback_settings().download_dir;
    tauri::async_runtime::spawn_blocking(move || {
        let cache_dir = audio_cache_dir_path();
        if let Ok(entries) = fs::read_dir(&cache_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() {
                    let _ = fs::remove_file(&path);
                }
            }
        }
        Ok(build_storage_info(&dl_cfg))
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn set_download_dir(
    state: State<'_, AppState>,
    new_dir: String,
    migrate_files: bool,
) -> Result<DownloadDirChangeResult, String> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let trimmed = new_dir.trim();
        if trimmed.is_empty() {
            return Err("download directory path must not be empty".to_string());
        }
        let target = PathBuf::from(trimmed);
        fs::create_dir_all(&target).map_err(|e| format!("create target dir failed: {e}"))?;
        let old_cfg = core.playback_settings().download_dir;
        let old_dir = resolve_effective_download_dir(&old_cfg);
        let migrated_files = if migrate_files {
            migrate_directory_files(&old_dir, &target)
        } else {
            0
        };
        let settings = core.set_download_dir(trimmed);
        let local_library = core.scan_local_library().map_err(|e| e.to_string())?;
        Ok(DownloadDirChangeResult {
            download_dir: target.to_string_lossy().into_owned(),
            migrated_files,
            settings,
            local_library,
        })
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn update_general_settings(
    state: State<'_, AppState>,
    remember_last_session: Option<bool>,
    auto_play_on_startup: Option<bool>,
    double_click_replaces_queue: Option<bool>,
    audio_cache_max_mb: Option<u32>,
    reduce_motion: Option<bool>,
    ui_font_family: Option<String>,
    download_naming_format: Option<String>,
) -> Result<PlaybackSettings, String> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        Ok(core.update_general_settings(
            remember_last_session,
            auto_play_on_startup,
            double_click_replaces_queue,
            audio_cache_max_mb,
            reduce_motion,
            ui_font_family,
            download_naming_format,
        ))
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn daily_signin(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.daily_signin().map_err(|e| e.to_string()))
        .await
        .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn cloud_upload(
    state: State<'_, AppState>,
    file_path: String,
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
) -> Result<serde_json::Value, String> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.cloud_upload(
            &file_path,
            title.as_deref(),
            artist.as_deref(),
            album.as_deref(),
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn comment_add(
    state: State<'_, AppState>,
    resource_type: bitaria_core::CommentResourceType,
    resource_id: String,
    content: String,
) -> Result<serde_json::Value, String> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.comment_add(resource_type, &resource_id, &content)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn comment_like(
    state: State<'_, AppState>,
    resource_type: bitaria_core::CommentResourceType,
    resource_id: String,
    comment_id: String,
    liked: bool,
) -> Result<serde_json::Value, String> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.comment_like(resource_type, &resource_id, &comment_id, liked)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

fn sanitize_filename(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "track".to_string()
    } else {
        trimmed.chars().take(100).collect()
    }
}

fn format_download_stem(
    format_key: &str,
    title: &str,
    artist: &str,
    album: Option<&str>,
) -> String {
    let t = sanitize_filename(title);
    let a = sanitize_filename(artist);
    let alb = album.map(sanitize_filename).unwrap_or_default();
    match format_key {
        "title_artist" => format!("{t} - {a}"),
        "title_only" => t,
        "artist_album_title" if !alb.is_empty() => format!("{a} - {alb} - {t}"),
        _ => format!("{a} - {t}"),
    }
}

fn fetch_cover_bytes(cover_url: &str) -> Option<Vec<u8>> {
    let trimmed = cover_url.trim();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return None;
    }
    let sized = if trimmed.contains("music.126.net") && !trimmed.contains("param=") {
        let sep = if trimmed.contains('?') { '&' } else { '?' };
        format!("{trimmed}{sep}param=500y500")
    } else {
        trimmed.to_string()
    };
    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let mut cmd = std::process::Command::new(curl_bin);
    cmd.args(["-sS", "-L", "--fail", "--max-time", "10", &sized]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let output = cmd.output().ok()?;
    if !output.status.success() || output.stdout.is_empty() || output.stdout.len() > 2 * 1024 * 1024
    {
        return None;
    }
    Some(output.stdout)
}

#[tauri::command]
pub async fn download_track(
    state: State<'_, AppState>,
    track_id: String,
    title: String,
    artist: String,
    album: Option<String>,
    cover_url: Option<String>,
) -> Result<String, String> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let stream = core
            .resolve_track_stream(&track_id)
            .map_err(|e| e.to_string())?;
        let prefs = core.playback_settings();
        let dir = resolve_effective_download_dir(&prefs.download_dir);
        fs::create_dir_all(&dir).map_err(|e| format!("create download dir failed: {e}"))?;
        let ext = stream
            .container_hint
            .as_deref()
            .map(|s| {
                s.chars()
                    .filter(|c| c.is_ascii_alphanumeric())
                    .collect::<String>()
                    .to_ascii_lowercase()
            })
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "flac".to_string());
        let stem = format_download_stem(
            &prefs.download_naming_format,
            &title,
            &artist,
            album.as_deref(),
        );
        let file_name = format!("{stem}.{ext}");
        let out_path = dir.join(file_name);
        let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
        let mut cmd = std::process::Command::new(curl_bin);
        cmd.args(["-sS", "-L", "--fail", "--connect-timeout", "15", "-o"])
            .arg(&out_path);
        for h in &stream.headers {
            cmd.arg("-H").arg(format!("{}: {}", h.name, h.value));
        }
        cmd.arg(&stream.url);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let status = cmd
            .status()
            .map_err(|e| format!("spawn download command failed: {e}"))?;
        if !status.success() {
            let _ = fs::remove_file(&out_path);
            return Err("download failed: upstream returned non-zero status".to_string());
        }
        let cover_bytes = cover_url.as_deref().and_then(fetch_cover_bytes);
        let _ = bitaria_core::local_library::tag_io::write_audio_metadata(
            &out_path,
            &title,
            &artist,
            album.as_deref(),
            cover_bytes.as_deref(),
        );
        let _ = core.scan_local_library();
        Ok(out_path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0];
        let b1 = if chunk.len() > 1 { chunk[1] } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] } else { 0 };
        out.push(TABLE[(b0 >> 2) as usize] as char);
        out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(b2 & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[tauri::command]
pub async fn fetch_image_data_url(url: String) -> Result<String, String> {
    let trimmed = url.trim().to_string();
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("invalid image url".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let thumb_url = if trimmed.contains("music.126.net") && !trimmed.contains("param=") {
            let sep = if trimmed.contains('?') { '&' } else { '?' };
            format!("{trimmed}{sep}param=64y64")
        } else {
            trimmed
        };
        let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
        let mut cmd = std::process::Command::new(curl_bin);
        cmd.args(["-sS", "-L", "--fail", "--max-time", "6", &thumb_url]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let output = cmd.output().map_err(|e| e.to_string())?;
        if !output.status.success() || output.stdout.is_empty() || output.stdout.len() > 512_000 {
            return Err("failed fetching thumbnail".to_string());
        }
        Ok(format!(
            "data:image/jpeg;base64,{}",
            encode_base64(&output.stdout)
        ))
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub fn get_dsp_config(state: State<'_, AppState>) -> bitaria_core::DspConfig {
    state.core.dsp_config()
}

#[tauri::command]
pub fn get_audio_spectrum(state: State<'_, AppState>) -> bitaria_core::AudioSpectrumFrame {
    state.core.audio_spectrum()
}

#[tauri::command]
pub fn get_current_beat_grid(state: State<'_, AppState>) -> bitaria_core::BeatGridSnapshot {
    state.core.current_beat_grid()
}

#[tauri::command]
pub fn retry_current_beat_grid(state: State<'_, AppState>) {
    state.core.retry_current_beat_grid();
}

#[tauri::command]
pub fn set_dsp_config(
    state: State<'_, AppState>,
    config: bitaria_core::DspConfig,
) -> Result<bitaria_core::DspConfig, String> {
    state.core.set_dsp_config(config).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_dsp_presets(state: State<'_, AppState>) -> Vec<bitaria_core::DspPreset> {
    state.core.dsp_presets()
}

#[tauri::command]
pub fn save_dsp_preset(
    state: State<'_, AppState>,
    preset: bitaria_core::DspPreset,
) -> Result<Vec<bitaria_core::DspPreset>, String> {
    state
        .core
        .save_dsp_preset(preset)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_dsp_preset(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<bitaria_core::DspPreset>, String> {
    state
        .core
        .delete_dsp_preset(&id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn parse_autoeq_text(
    state: State<'_, AppState>,
    text: String,
) -> Result<bitaria_core::AutoEqImportResult, String> {
    state
        .core
        .parse_autoeq_text(&text)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn scan_local_replay_gain(
    state: State<'_, AppState>,
    force_rescan: Option<bool>,
) -> Result<bitaria_core::ReplayGainScanReport, String> {
    let core = state.core.clone();
    let force = force_rescan.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        core.scan_local_replay_gain(force).map_err(|e| e.to_string())
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn search_autoeq_headphones(
    state: State<'_, AppState>,
    query: String,
) -> Result<Vec<bitaria_core::AutoEqHeadphoneEntry>, String> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.search_autoeq_headphones(&query)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn fetch_autoeq_profile(
    state: State<'_, AppState>,
    rel_path: String,
) -> Result<bitaria_core::AutoEqImportResult, String> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.fetch_autoeq_profile(&rel_path)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|err| format!("background task join error: {err}"))?
}
