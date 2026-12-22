use bitaria_core::{
    AudioQualityTier, AuthSessionStatus, BitAriaCore, LyricBundle, PlayableItem,
    PlaybackProgressSnapshot, PlaybackSettings, PlaylistDetail, PlaylistSummary, QrLoginTicket,
    QrPollState, QueueSnapshot, SearchCategory, SearchPage, TrackSummary,
};
use serde::Serialize;
use tauri::State;

use crate::AppState;

#[derive(Debug, Clone, Serialize)]
pub struct InitialWorkbenchState {
    pub progress: PlaybackProgressSnapshot,
    pub queue: QueueSnapshot,
    pub settings: PlaybackSettings,
}

async fn run_core<T, F>(core: BitAriaCore, task: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce(BitAriaCore) -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || task(core))
        .await
        .map_err(|err| format!("background task join error: {err}"))?
}

#[tauri::command]
pub async fn get_initial_state(
    state: State<'_, AppState>,
) -> Result<InitialWorkbenchState, String> {
    let core = state.core.clone();
    run_core(core, |c| {
        Ok(InitialWorkbenchState {
            progress: c.progress_snapshot(),
            queue: c.queue_snapshot(),
            settings: c.playback_settings(),
        })
    })
    .await
}

#[tauri::command]
pub async fn qr_create(state: State<'_, AppState>) -> Result<QrLoginTicket, String> {
    let core = state.core.clone();
    run_core(core, |c| c.qr_create().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn qr_poll(state: State<'_, AppState>, unikey: String) -> Result<QrPollState, String> {
    let core = state.core.clone();
    run_core(core, move |c| c.qr_poll(&unikey).map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn auth_status(state: State<'_, AppState>) -> Result<AuthSessionStatus, String> {
    let core = state.core.clone();
    run_core(core, |c| c.auth_status().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn auth_refresh(state: State<'_, AppState>) -> Result<String, String> {
    let core = state.core.clone();
    run_core(core, |c| c.auth_refresh().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn auth_logout(state: State<'_, AppState>) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, |c| c.auth_logout().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn import_cookies(
    state: State<'_, AppState>,
    cookie_snapshot: String,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.import_cookies(&cookie_snapshot)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn set_quality_tier(
    state: State<'_, AppState>,
    tier: AudioQualityTier,
) -> Result<PlaybackSettings, String> {
    let core = state.core.clone();
    run_core(core, move |c| Ok(c.set_quality_tier(tier))).await
}

#[tauri::command]
pub async fn set_allow_unblock(
    state: State<'_, AppState>,
    allow_unblock: bool,
) -> Result<PlaybackSettings, String> {
    let core = state.core.clone();
    run_core(core, move |c| Ok(c.set_allow_unblock(allow_unblock))).await
}

#[tauri::command]
pub async fn search_catalog(
    state: State<'_, AppState>,
    keywords: String,
    category: SearchCategory,
    limit: u32,
    offset: u32,
) -> Result<SearchPage, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.search(&keywords, category, limit, offset)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn user_playlists(
    state: State<'_, AppState>,
    uid: Option<String>,
    limit: u32,
    offset: u32,
) -> Result<Vec<PlaylistSummary>, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.user_playlists(uid.as_deref(), limit, offset)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn playlist_detail(
    state: State<'_, AppState>,
    id: String,
) -> Result<PlaylistDetail, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.playlist_detail(&id).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn daily_recommend(state: State<'_, AppState>) -> Result<Vec<TrackSummary>, String> {
    let core = state.core.clone();
    run_core(core, |c| c.daily_recommend().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn personal_fm(state: State<'_, AppState>) -> Result<Vec<TrackSummary>, String> {
    let core = state.core.clone();
    run_core(core, |c| c.personal_fm().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn cloud_tracks(
    state: State<'_, AppState>,
    limit: u32,
    offset: u32,
) -> Result<SearchPage, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.cloud_tracks(limit, offset).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn podcast_episodes(
    state: State<'_, AppState>,
    radio_id: String,
    limit: u32,
    offset: u32,
) -> Result<Vec<TrackSummary>, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.podcast_episodes(&radio_id, limit, offset)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn get_lyric(
    state: State<'_, AppState>,
    id: String,
    is_cloud: bool,
) -> Result<LyricBundle, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.lyric(&id, is_cloud).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn replace_queue_and_play(
    state: State<'_, AppState>,
    items: Vec<PlayableItem>,
    start_index: usize,
) -> Result<PlaybackProgressSnapshot, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.replace_queue_and_play(items, start_index)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn enqueue_item(
    state: State<'_, AppState>,
    item: PlayableItem,
) -> Result<QueueSnapshot, String> {
    let core = state.core.clone();
    run_core(core, move |c| Ok(c.enqueue(item))).await
}

#[tauri::command]
pub async fn play_local_file(
    state: State<'_, AppState>,
    path: String,
) -> Result<PlaybackProgressSnapshot, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.play_local_file(path).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn pick_local_audio_file() -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(|| {
            let picked = rfd::FileDialog::new()
                .add_filter(
                    "Lossless & NCM Audio",
                    &[
                        "flac", "ncm", "wav", "alac", "m4a", "mp3", "ogg", "ape", "dsf",
                    ],
                )
                .pick_file();
            Ok(picked.map(|p| p.to_string_lossy().into_owned()))
        })
        .await
        .map_err(|err| format!("file dialog failed: {err}"))?
    }
    #[cfg(not(windows))]
    {
        Ok(None)
    }
}

#[tauri::command]
pub async fn play_queue_index(
    state: State<'_, AppState>,
    index: usize,
) -> Result<PlaybackProgressSnapshot, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.play_index(index).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn next_track(state: State<'_, AppState>) -> Result<PlaybackProgressSnapshot, String> {
    let core = state.core.clone();
    run_core(core, |c| c.next_track().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn prev_track(state: State<'_, AppState>) -> Result<PlaybackProgressSnapshot, String> {
    let core = state.core.clone();
    run_core(core, |c| c.prev_track().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn pause_playback(
    state: State<'_, AppState>,
) -> Result<PlaybackProgressSnapshot, String> {
    let core = state.core.clone();
    run_core(core, |c| c.pause().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn resume_playback(
    state: State<'_, AppState>,
) -> Result<PlaybackProgressSnapshot, String> {
    let core = state.core.clone();
    run_core(core, |c| c.resume().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn seek_playback(
    state: State<'_, AppState>,
    target_ms: u64,
) -> Result<PlaybackProgressSnapshot, String> {
    let core = state.core.clone();
    run_core(core, move |c| c.seek(target_ms).map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn stop_playback(state: State<'_, AppState>) -> Result<PlaybackProgressSnapshot, String> {
    let core = state.core.clone();
    run_core(core, |c| c.stop().map_err(|e| e.to_string())).await
}
