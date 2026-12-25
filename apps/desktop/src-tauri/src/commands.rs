use std::sync::atomic::Ordering;

use bitaria_core::{
    AlbumDetail, ArtistDetail, AudioQualityTier, AuthSessionStatus, BitAriaCore, CommentFloorPage,
    CommentPage, CommentResourceType, CommentSortOrder, ListenTogetherRoomInfo,
    ListenTogetherStatus, ListenTogetherSyncPlaylist, LocalLibrarySnapshot, LyricBundle, PlayMode,
    PlayableItem, PlaybackProgressSnapshot, PlaybackSettings, PlaylistDetail, PlaylistSummary,
    QrLoginTicket, QrPollState, QueueSnapshot, SearchCategory, SearchPage, TrackQualityOption,
    TrackSummary,
};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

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
pub async fn set_scrobble_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<PlaybackSettings, String> {
    let core = state.core.clone();
    run_core(core, move |c| Ok(c.set_scrobble_enabled(enabled))).await
}

#[tauri::command]
pub async fn set_play_mode(
    state: State<'_, AppState>,
    mode: PlayMode,
) -> Result<PlaybackSettings, String> {
    let core = state.core.clone();
    run_core(core, move |c| Ok(c.set_play_mode(mode))).await
}

#[tauri::command]
pub async fn set_show_ai_qualities(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<PlaybackSettings, String> {
    let core = state.core.clone();
    run_core(core, move |c| Ok(c.set_show_ai_qualities(enabled))).await
}

#[tauri::command]
pub async fn set_close_to_tray(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<PlaybackSettings, String> {
    let core = state.core.clone();
    run_core(core, move |c| Ok(c.set_close_to_tray(enabled))).await
}

#[tauri::command]
pub async fn set_global_media_keys_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<PlaybackSettings, String> {
    let core = state.core.clone();
    let media_keys = state.media_keys.clone();
    run_core(core, move |c| {
        let updated = c.set_global_media_keys_enabled(enabled);
        media_keys.set_enabled(enabled);
        Ok(updated)
    })
    .await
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
        let active_ids = c.list_provider_ids();
        if active_ids.is_empty() {
            return Ok(SearchPage {
                tracks: Vec::new(),
                playlists: Vec::new(),
                total: 0,
                has_more: false,
            });
        }
        if matches!(category, SearchCategory::Track) {
            return Ok(c.search_across_providers(&keywords, category, limit, offset));
        }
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
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    is_cloud: bool,
) -> Result<LyricBundle, String> {
    let core = state.core.clone();
    let bundle = run_core(core, move |c| {
        c.lyric(&id, is_cloud).map_err(|e| e.to_string())
    })
    .await?;
    *state.latest_lyric.lock().unwrap_or_else(|p| p.into_inner()) = Some(bundle.clone());
    let _ = app.emit("bitaria://lyric", &bundle);
    Ok(bundle)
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
pub async fn replace_upcoming_queue(
    state: State<'_, AppState>,
    items: Vec<PlayableItem>,
) -> Result<QueueSnapshot, String> {
    let core = state.core.clone();
    run_core(core, move |c| Ok(c.replace_upcoming_queue(items))).await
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

#[tauri::command]
pub async fn track_like(state: State<'_, AppState>, id: String, like: bool) -> Result<(), String> {
    let core = state.core.clone();
    let tid = id.clone();
    run_core(core, move |c| {
        c.track_like(&tid, like).map_err(|e| e.to_string())
    })
    .await?;
    #[cfg(windows)]
    if let Ok(guard) = state.win_taskbar.lock()
        && let Some(tb) = guard.as_ref()
    {
        tb.set_liked_state(&id, like);
    }
    Ok(())
}

#[tauri::command]
pub async fn liked_ids(
    state: State<'_, AppState>,
    uid: Option<String>,
) -> Result<Vec<String>, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.liked_ids(uid.as_deref()).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn playlist_subscribe(
    state: State<'_, AppState>,
    id: String,
    subscribe: bool,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.playlist_subscribe(&id, subscribe)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn intelligence_list(
    state: State<'_, AppState>,
    song_id: String,
    playlist_id: String,
    start_song_id: Option<String>,
    count: u32,
) -> Result<Vec<TrackSummary>, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.intelligence_list(&song_id, &playlist_id, start_song_id.as_deref(), count)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn recommend_playlists(
    state: State<'_, AppState>,
) -> Result<Vec<PlaylistSummary>, String> {
    let core = state.core.clone();
    run_core(core, |c| c.recommend_playlists().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn toplists(state: State<'_, AppState>) -> Result<Vec<PlaylistSummary>, String> {
    let core = state.core.clone();
    run_core(core, |c| c.toplists().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn artist_detail(
    state: State<'_, AppState>,
    id: String,
    limit: u32,
) -> Result<ArtistDetail, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.artist_detail(&id, limit).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn album_detail(state: State<'_, AppState>, id: String) -> Result<AlbumDetail, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.album_detail(&id).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn recent_tracks(
    state: State<'_, AppState>,
    limit: u32,
) -> Result<Vec<TrackSummary>, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.recent_tracks(limit).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn subscribed_podcasts(
    state: State<'_, AppState>,
    limit: u32,
    offset: u32,
) -> Result<Vec<PlaylistSummary>, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.subscribed_podcasts(limit, offset)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn personal_roaming(state: State<'_, AppState>) -> Result<Vec<TrackSummary>, String> {
    let core = state.core.clone();
    run_core(core, |c| c.personal_roaming().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn comment_list(
    state: State<'_, AppState>,
    resource_type: CommentResourceType,
    resource_id: String,
    sort: CommentSortOrder,
    page_no: u32,
    page_size: u32,
    cursor: Option<String>,
) -> Result<CommentPage, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.comment_list(
            resource_type,
            &resource_id,
            sort,
            page_no,
            page_size,
            cursor.as_deref(),
        )
        .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn comment_floor(
    state: State<'_, AppState>,
    resource_type: CommentResourceType,
    resource_id: String,
    parent_comment_id: String,
    limit: u32,
    time_ms: i64,
) -> Result<CommentFloorPage, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.comment_floor(
            resource_type,
            &resource_id,
            &parent_comment_id,
            limit,
            time_ms,
        )
        .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn get_track_qualities(
    state: State<'_, AppState>,
    id: String,
) -> Result<Vec<TrackQualityOption>, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.track_qualities(&id).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn playlist_create(
    state: State<'_, AppState>,
    name: String,
    privacy: bool,
) -> Result<PlaylistSummary, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.playlist_create(&name, privacy).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn playlist_update(
    state: State<'_, AppState>,
    id: String,
    name: String,
    description: Option<String>,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.playlist_update(&id, &name, description.as_deref())
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn playlist_delete(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.playlist_delete(&id).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn playlist_tracks_modify(
    state: State<'_, AppState>,
    playlist_id: String,
    track_ids: Vec<String>,
    add: bool,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.playlist_tracks_modify(&playlist_id, &track_ids, add)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn get_local_library(state: State<'_, AppState>) -> Result<LocalLibrarySnapshot, String> {
    let core = state.core.clone();
    run_core(core, |c| Ok(c.get_local_library())).await
}

#[tauri::command]
pub async fn add_local_folder(
    state: State<'_, AppState>,
    path: String,
) -> Result<LocalLibrarySnapshot, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.add_local_folder(&path).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn remove_local_folder(
    state: State<'_, AppState>,
    path: String,
) -> Result<LocalLibrarySnapshot, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.remove_local_folder(&path).map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn scan_local_library(
    state: State<'_, AppState>,
) -> Result<LocalLibrarySnapshot, String> {
    let core = state.core.clone();
    run_core(core, |c| c.scan_local_library().map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn pick_local_folder() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let picked = rfd::FileDialog::new().pick_folder();
        Ok(picked.map(|p| p.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|err| format!("folder dialog failed: {err}"))?
}

#[tauri::command]
pub async fn quit_app(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.quitting.store(true, Ordering::Release);
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub async fn personal_fm_mode(
    state: State<'_, AppState>,
    mode: String,
    sub_mode: Option<String>,
    limit: u32,
) -> Result<Vec<TrackSummary>, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.personal_fm_mode(&mode, sub_mode.as_deref(), limit)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn fm_trash(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| c.fm_trash(&id).map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn listen_together_status(
    state: State<'_, AppState>,
) -> Result<ListenTogetherStatus, String> {
    let core = state.core.clone();
    run_core(core, |c| {
        c.listen_together_status().map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn listen_together_room_create(
    state: State<'_, AppState>,
) -> Result<ListenTogetherRoomInfo, String> {
    let core = state.core.clone();
    run_core(core, |c| {
        c.listen_together_room_create().map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn listen_together_room_check(
    state: State<'_, AppState>,
    room_id: String,
) -> Result<ListenTogetherRoomInfo, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.listen_together_room_check(&room_id)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn listen_together_accept(
    state: State<'_, AppState>,
    room_id: String,
    inviter_id: String,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.listen_together_accept(&room_id, &inviter_id)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn listen_together_heartbeat(
    state: State<'_, AppState>,
    room_id: String,
    song_id: String,
    play_status: String,
    progress_ms: u64,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.listen_together_heartbeat(&room_id, &song_id, &play_status, progress_ms)
            .map_err(|e| e.to_string())
    })
    .await
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn listen_together_play_command(
    state: State<'_, AppState>,
    room_id: String,
    command_type: String,
    progress_ms: u64,
    play_status: String,
    former_song_id: String,
    target_song_id: String,
    client_seq: String,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.listen_together_play_command(
            &room_id,
            &command_type,
            progress_ms,
            &play_status,
            &former_song_id,
            &target_song_id,
            &client_seq,
        )
        .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn listen_together_sync_list_command(
    state: State<'_, AppState>,
    room_id: String,
    command_type: String,
    user_id: String,
    version: String,
    display_list: Vec<String>,
    random_list: Vec<String>,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.listen_together_sync_list_command(
            &room_id,
            &command_type,
            &user_id,
            &version,
            &display_list,
            &random_list,
        )
        .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn listen_together_sync_playlist_get(
    state: State<'_, AppState>,
    room_id: String,
) -> Result<ListenTogetherSyncPlaylist, String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.listen_together_sync_playlist_get(&room_id)
            .map_err(|e| e.to_string())
    })
    .await
}

#[tauri::command]
pub async fn listen_together_end(
    state: State<'_, AppState>,
    room_id: String,
) -> Result<(), String> {
    let core = state.core.clone();
    run_core(core, move |c| {
        c.listen_together_end(&room_id).map_err(|e| e.to_string())
    })
    .await
}
