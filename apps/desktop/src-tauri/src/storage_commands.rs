use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use bitaria_core::preferences::{load_json_or_default, save_json_atomic};
use bitaria_core::{PlaybackSettings, default_desktop_config_dir};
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
}

#[derive(Debug, Clone, Serialize)]
pub struct StoragePathsInfo {
    pub config_dir: String,
    pub plugins_dir: String,
    pub audio_cache_dir: String,
    pub audio_cache_bytes: u64,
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

fn build_storage_info() -> StoragePathsInfo {
    let config_dir = default_desktop_config_dir();
    let plugins_dir = plugins_dir_path();
    let audio_cache_dir = audio_cache_dir_path();
    let _ = fs::create_dir_all(&plugins_dir);
    let _ = fs::create_dir_all(&audio_cache_dir);
    StoragePathsInfo {
        config_dir: config_dir.to_string_lossy().into_owned(),
        plugins_dir: plugins_dir.to_string_lossy().into_owned(),
        audio_cache_dir: audio_cache_dir.to_string_lossy().into_owned(),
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
pub async fn get_storage_info() -> Result<StoragePathsInfo, String> {
    tauri::async_runtime::spawn_blocking(|| Ok(build_storage_info()))
        .await
        .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn clear_audio_cache() -> Result<StoragePathsInfo, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let cache_dir = audio_cache_dir_path();
        if let Ok(entries) = fs::read_dir(&cache_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() {
                    let _ = fs::remove_file(&path);
                }
            }
        }
        Ok(build_storage_info())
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
