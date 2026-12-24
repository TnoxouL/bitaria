use bitaria_protocol::{
    AlbumDetail, ArtistDetail, CommentFloorPage, CommentPage, CommentResourceType,
    CommentSortOrder, ListenTogetherRoomInfo, ListenTogetherStatus, ListenTogetherSyncPlaylist,
    PlaylistSummary, TrackQualityOption, TrackSummary,
};

use crate::config::{PlaybackSettings, resolve_effective_download_dir};
use crate::core::BitAriaCore;
use crate::error::CoreError;
use crate::local_library::{LocalLibrarySnapshot, save_local_library_cache, scan_local_folders};
use crate::queue::CoreEvent;

impl BitAriaCore {
    pub fn track_like(&self, id: &str, like: bool) -> Result<(), CoreError> {
        Ok(self.inner.provider.track_like(id, like)?)
    }

    pub fn liked_ids(&self, uid: Option<&str>) -> Result<Vec<String>, CoreError> {
        Ok(self.inner.provider.liked_ids(uid)?)
    }

    pub fn playlist_subscribe(&self, id: &str, subscribe: bool) -> Result<(), CoreError> {
        Ok(self.inner.provider.playlist_subscribe(id, subscribe)?)
    }

    pub fn intelligence_list(
        &self,
        song_id: &str,
        playlist_id: &str,
        start_song_id: Option<&str>,
        count: u32,
    ) -> Result<Vec<TrackSummary>, CoreError> {
        let Some(pid) = self.first_provider_with_capability(|c| c.heartbeat_mode) else {
            return Err(CoreError::Storage("当前未启用支持心动模式的音源插件".to_string()));
        };
        let provider = self.inner.registry.get(&pid)?;
        let is_numeric = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
        let resolved_pid = if is_numeric(playlist_id) {
            playlist_id.to_string()
        } else {
            let list = provider.user_playlists(None, 5, 0)?;
            list.first()
                .map(|p| p.id.clone())
                .ok_or_else(|| CoreError::Storage("未找到支持心动模式的红心歌单".to_string()))?
        };
        let resolved_song = if is_numeric(song_id) {
            song_id.to_string()
        } else {
            let detail = provider.playlist_detail(&resolved_pid)?;
            detail
                .tracks
                .iter()
                .find(|t| is_numeric(&t.id))
                .map(|t| t.id.clone())
                .ok_or_else(|| {
                    CoreError::Storage("红心歌单中暂无可用于心动模式的曲目".to_string())
                })?
        };
        let resolved_start = start_song_id
            .filter(|s| is_numeric(s))
            .unwrap_or(&resolved_song);
        let raw = self.provider_invoke_extension(
            &pid,
            "intelligence_list",
            serde_json::json!({
                "song_id": resolved_song,
                "playlist_id": resolved_pid,
                "start_song_id": resolved_start,
                "count": count,
            }),
        )?;
        serde_json::from_value(raw).map_err(|err| CoreError::Storage(err.to_string()))
    }

    pub fn recommend_playlists(&self) -> Result<Vec<PlaylistSummary>, CoreError> {
        let Ok(primary) = self.inner.registry.primary() else {
            return Ok(Vec::new());
        };
        Ok(primary.recommend_playlists()?)
    }

    pub fn toplists(&self) -> Result<Vec<PlaylistSummary>, CoreError> {
        let Ok(primary) = self.inner.registry.primary() else {
            return Ok(Vec::new());
        };
        Ok(primary.toplists()?)
    }

    pub fn artist_detail(&self, id: &str, limit: u32) -> Result<ArtistDetail, CoreError> {
        Ok(self.inner.provider.artist_detail(id, limit)?)
    }

    pub fn album_detail(&self, id: &str) -> Result<AlbumDetail, CoreError> {
        Ok(self.inner.provider.album_detail(id)?)
    }

    pub fn recent_tracks(&self, limit: u32) -> Result<Vec<TrackSummary>, CoreError> {
        Ok(self.inner.provider.recent_tracks(limit)?)
    }

    pub fn subscribed_podcasts(
        &self,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<PlaylistSummary>, CoreError> {
        Ok(self.inner.provider.subscribed_podcasts(limit, offset)?)
    }

    pub fn personal_roaming(&self) -> Result<Vec<TrackSummary>, CoreError> {
        let Ok(primary) = self.inner.registry.primary() else {
            return Ok(Vec::new());
        };
        if primary.provider_id() == bitaria_provider::NETEASE_PROVIDER_ID {
            return Ok(self.inner.provider.personal_roaming()?);
        }
        Ok(primary.personal_fm()?)
    }

    pub fn comment_list(
        &self,
        resource_type: CommentResourceType,
        resource_id: &str,
        sort: CommentSortOrder,
        page_no: u32,
        page_size: u32,
        cursor: Option<&str>,
    ) -> Result<CommentPage, CoreError> {
        Ok(self.inner.provider.comment_list(
            resource_type,
            resource_id,
            sort,
            page_no,
            page_size,
            cursor,
        )?)
    }

    pub fn comment_floor(
        &self,
        resource_type: CommentResourceType,
        resource_id: &str,
        parent_comment_id: &str,
        limit: u32,
        time_ms: i64,
    ) -> Result<CommentFloorPage, CoreError> {
        Ok(self.inner.provider.comment_floor(
            resource_type,
            resource_id,
            parent_comment_id,
            limit,
            time_ms,
        )?)
    }

    pub fn track_qualities(&self, id: &str) -> Result<Vec<TrackQualityOption>, CoreError> {
        Ok(self.inner.provider.track_qualities(id)?)
    }

    pub fn playlist_create(&self, name: &str, privacy: bool) -> Result<PlaylistSummary, CoreError> {
        Ok(self.inner.provider.playlist_create(name, privacy)?)
    }

    pub fn playlist_update(
        &self,
        id: &str,
        name: &str,
        description: Option<&str>,
    ) -> Result<(), CoreError> {
        Ok(self.inner.provider.playlist_update(id, name, description)?)
    }

    pub fn playlist_delete(&self, id: &str) -> Result<(), CoreError> {
        Ok(self.inner.provider.playlist_delete(id)?)
    }

    pub fn playlist_tracks_modify(
        &self,
        playlist_id: &str,
        track_ids: &[String],
        add: bool,
    ) -> Result<(), CoreError> {
        Ok(self
            .inner
            .provider
            .playlist_tracks_modify(playlist_id, track_ids, add)?)
    }

    pub fn personal_fm_mode(
        &self,
        mode: &str,
        sub_mode: Option<&str>,
        limit: u32,
    ) -> Result<Vec<TrackSummary>, CoreError> {
        let Ok(primary) = self.inner.registry.primary() else {
            return Ok(Vec::new());
        };
        if primary.provider_id() == bitaria_provider::NETEASE_PROVIDER_ID {
            return Ok(self
                .inner
                .provider
                .personal_fm_mode(mode, sub_mode, limit)?);
        }
        Ok(primary.personal_fm()?)
    }

    pub fn fm_trash(&self, id: &str) -> Result<(), CoreError> {
        Ok(self.inner.provider.fm_trash(id)?)
    }

    pub fn listen_together_status(&self) -> Result<ListenTogetherStatus, CoreError> {
        Ok(self.inner.provider.listen_together_status()?)
    }

    pub fn listen_together_room_create(&self) -> Result<ListenTogetherRoomInfo, CoreError> {
        Ok(self.inner.provider.listen_together_room_create()?)
    }

    pub fn listen_together_room_check(
        &self,
        room_id: &str,
    ) -> Result<ListenTogetherRoomInfo, CoreError> {
        Ok(self.inner.provider.listen_together_room_check(room_id)?)
    }

    pub fn listen_together_accept(&self, room_id: &str, inviter_id: &str) -> Result<(), CoreError> {
        Ok(self
            .inner
            .provider
            .listen_together_accept(room_id, inviter_id)?)
    }

    pub fn listen_together_heartbeat(
        &self,
        room_id: &str,
        song_id: &str,
        play_status: &str,
        progress_ms: u64,
    ) -> Result<(), CoreError> {
        Ok(self.inner.provider.listen_together_heartbeat(
            room_id,
            song_id,
            play_status,
            progress_ms,
        )?)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn listen_together_play_command(
        &self,
        room_id: &str,
        command_type: &str,
        progress_ms: u64,
        play_status: &str,
        former_song_id: &str,
        target_song_id: &str,
        client_seq: &str,
    ) -> Result<(), CoreError> {
        Ok(self.inner.provider.listen_together_play_command(
            room_id,
            command_type,
            progress_ms,
            play_status,
            former_song_id,
            target_song_id,
            client_seq,
        )?)
    }

    pub fn listen_together_sync_list_command(
        &self,
        room_id: &str,
        command_type: &str,
        user_id: &str,
        version: &str,
        display_list: &[String],
        random_list: &[String],
    ) -> Result<(), CoreError> {
        Ok(self.inner.provider.listen_together_sync_list_command(
            room_id,
            command_type,
            user_id,
            version,
            display_list,
            random_list,
        )?)
    }

    pub fn listen_together_sync_playlist_get(
        &self,
        room_id: &str,
    ) -> Result<ListenTogetherSyncPlaylist, CoreError> {
        Ok(self
            .inner
            .provider
            .listen_together_sync_playlist_get(room_id)?)
    }

    pub fn listen_together_end(&self, room_id: &str) -> Result<(), CoreError> {
        Ok(self.inner.provider.listen_together_end(room_id)?)
    }

    pub fn cloud_upload(
        &self,
        file_path: &str,
        title: Option<&str>,
        artist: Option<&str>,
        album: Option<&str>,
    ) -> Result<serde_json::Value, CoreError> {
        Ok(self
            .inner
            .provider
            .cloud_upload(file_path, title, artist, album)?)
    }

    pub fn set_download_dir(&self, new_dir: &str) -> PlaybackSettings {
        let (out_settings, pref_path) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            guard.settings.download_dir = new_dir.trim().to_string();
            (guard.settings.clone(), guard.preferences_path.clone())
        };
        self.persist_and_emit_settings(&out_settings, pref_path);
        out_settings
    }

    pub fn scan_local_library(&self) -> Result<LocalLibrarySnapshot, CoreError> {
        let (mut folders, dl_dir, cache_path) = {
            let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            let dl = resolve_effective_download_dir(&guard.settings.download_dir);
            (
                guard.settings.local_folders.clone(),
                dl,
                guard.local_library_cache_path.clone(),
            )
        };
        let _ = std::fs::create_dir_all(&dl_dir);
        let dl_str = dl_dir.to_string_lossy().into_owned();
        let dl_key = dl_str
            .trim()
            .trim_end_matches(['/', '\\'])
            .to_ascii_lowercase();
        let already = folders
            .iter()
            .any(|f| f.trim().trim_end_matches(['/', '\\']).to_ascii_lowercase() == dl_key);
        if !already {
            folders.insert(0, dl_str);
        }

        let snapshot = scan_local_folders(&folders);
        {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            guard.local_library = snapshot.clone();
        }
        if let Some(path) = cache_path
            && let Err(err) = save_local_library_cache(&path, &snapshot)
        {
            self.inner.hub.publish(CoreEvent::CoreError {
                message: format!("failed saving local library cache: {err}"),
            });
        }
        Ok(snapshot)
    }
}
