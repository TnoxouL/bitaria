use std::sync::Arc;
use std::time::Duration;

use bitaria_protocol::{
    AlbumDetail, ArtistDetail, AudioQualityTier, AuthSessionStatus, CommentFloorPage, CommentPage,
    CommentResourceType, CommentSortOrder, ListenTogetherRoomInfo, ListenTogetherStatus,
    ListenTogetherSyncPlaylist, LyricBundle, PlaylistDetail, PlaylistSummary, ProviderHandshake,
    QrLoginTicket, QrPollState, ResolvedAudioStream, SearchCategory, SearchPage,
    TrackQualityOption, TrackSummary,
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::error::ProviderHostError;
use crate::host::StdioProviderHost;
use crate::process::ProviderLaunchConfig;
use crate::vault::CredentialVault;

pub const NETEASE_PROVIDER_ID: &str = "netease";

#[derive(Debug, Deserialize)]
struct CookieSnapshotEnvelope {
    cookie_snapshot: String,
}

pub struct NeteaseProviderClient {
    host: StdioProviderHost,
}

impl NeteaseProviderClient {
    pub fn new(launch_config: ProviderLaunchConfig, vault: Arc<dyn CredentialVault>) -> Self {
        Self {
            host: StdioProviderHost::new(launch_config, NETEASE_PROVIDER_ID, vault),
        }
    }

    pub fn with_host(host: StdioProviderHost) -> Self {
        Self { host }
    }

    pub fn with_default_timeout(mut self, timeout: Duration) -> Self {
        self.host = self.host.with_default_timeout(timeout);
        self
    }

    pub fn host(&self) -> &StdioProviderHost {
        &self.host
    }

    pub fn vault(&self) -> &Arc<dyn CredentialVault> {
        self.host.vault()
    }

    pub fn handshake(&self) -> Result<ProviderHandshake, ProviderHostError> {
        let handshake: ProviderHandshake = self.host.call("provider.handshake", json!({}))?;
        self.host.verify_handshake(handshake)
    }

    pub fn call_raw_rpc(&self, method: &str, params: Value) -> Result<Value, ProviderHostError> {
        self.host.call(method, params)
    }

    pub fn import_cookies(&self, cookie_snapshot: &str) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call(
            "auth.import_cookies",
            json!({ "cookie_snapshot": cookie_snapshot }),
        )?;
        self.host
            .vault()
            .save_secret(self.host.provider_id(), cookie_snapshot)?;
        Ok(())
    }

    pub fn export_cookies(&self) -> Result<String, ProviderHostError> {
        let raw: Value = self.host.call("auth.export_cookies", json!({}))?;
        extract_cookie_snapshot("auth.export_cookies", raw)
    }

    pub fn qr_create(&self) -> Result<QrLoginTicket, ProviderHostError> {
        self.host.call("auth.qr_create", json!({}))
    }

    pub fn qr_poll(&self, unikey: &str) -> Result<QrPollState, ProviderHostError> {
        let state: QrPollState = self
            .host
            .call("auth.qr_poll", json!({ "unikey": unikey }))?;
        if let QrPollState::Authorized {
            ref cookie_snapshot,
        } = state
        {
            self.host
                .vault()
                .save_secret(self.host.provider_id(), cookie_snapshot)?;
        }
        Ok(state)
    }

    pub fn auth_status(&self) -> Result<AuthSessionStatus, ProviderHostError> {
        self.host.call("auth.status", json!({}))
    }

    pub fn auth_refresh(&self) -> Result<String, ProviderHostError> {
        let raw: Value = self.host.call("auth.refresh", json!({}))?;
        let snapshot = match extract_cookie_snapshot("auth.refresh", raw) {
            Ok(cookie) if !cookie.is_empty() => cookie,
            _ => self.export_cookies()?,
        };
        if !snapshot.is_empty() {
            self.host
                .vault()
                .save_secret(self.host.provider_id(), &snapshot)?;
        }
        Ok(snapshot)
    }

    pub fn auth_logout(&self) -> Result<(), ProviderHostError> {
        self.host.vault().purge_secret(self.host.provider_id())?;
        let _: Option<Value> = self.host.call_if_alive("auth.logout", json!({}))?;
        Ok(())
    }

    pub fn daily_signin(&self) -> Result<Value, ProviderHostError> {
        self.host.call("auth.daily_signin", json!({}))
    }

    pub fn cloud_upload(
        &self,
        file_path: &str,
        title: Option<&str>,
        artist: Option<&str>,
        album: Option<&str>,
    ) -> Result<Value, ProviderHostError> {
        self.host.call(
            "catalog.cloud_upload",
            json!({
                "file_path": file_path,
                "title": title.unwrap_or(""),
                "artist": artist.unwrap_or(""),
                "album": album.unwrap_or(""),
            }),
        )
    }

    pub fn comment_add(
        &self,
        resource_type: CommentResourceType,
        resource_id: &str,
        content: &str,
    ) -> Result<Value, ProviderHostError> {
        self.host.call(
            "comment.add",
            json!({
                "resource_type": resource_type,
                "resource_id": resource_id,
                "content": content,
            }),
        )
    }

    pub fn comment_like(
        &self,
        resource_type: CommentResourceType,
        resource_id: &str,
        comment_id: &str,
        liked: bool,
    ) -> Result<Value, ProviderHostError> {
        self.host.call(
            "comment.like",
            json!({
                "resource_type": resource_type,
                "resource_id": resource_id,
                "comment_id": comment_id,
                "liked": liked,
            }),
        )
    }

    pub fn resolve_stream(
        &self,
        id: &str,
        level: AudioQualityTier,
        allow_unblock: bool,
    ) -> Result<ResolvedAudioStream, ProviderHostError> {
        self.host.call(
            "track.resolve_stream",
            json!({
                "id": id,
                "level": level.as_wire_str(),
                "allow_unblock": allow_unblock,
            }),
        )
    }

    pub fn search(
        &self,
        keywords: &str,
        category: SearchCategory,
        limit: u32,
        offset: u32,
    ) -> Result<SearchPage, ProviderHostError> {
        self.host.call(
            "catalog.search",
            json!({
                "keywords": keywords,
                "category": category,
                "limit": limit,
                "offset": offset,
            }),
        )
    }

    pub fn user_playlists(
        &self,
        uid: Option<&str>,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        let raw: Value = self.host.call(
            "catalog.user_playlists",
            json!({
                "uid": uid,
                "limit": limit,
                "offset": offset,
            }),
        )?;
        decode_nullable_vec("catalog.user_playlists", raw)
    }

    pub fn playlist_detail(&self, id: &str) -> Result<PlaylistDetail, ProviderHostError> {
        self.host
            .call("catalog.playlist_detail", json!({ "id": id }))
    }

    pub fn daily_recommend(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        let raw: Value = self.host.call("catalog.daily_recommend", json!({}))?;
        decode_nullable_vec("catalog.daily_recommend", raw)
    }

    pub fn personal_fm(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        let raw: Value = self.host.call("catalog.personal_fm", json!({}))?;
        decode_nullable_vec("catalog.personal_fm", raw)
    }

    pub fn cloud_tracks(&self, limit: u32, offset: u32) -> Result<SearchPage, ProviderHostError> {
        self.host.call(
            "catalog.cloud_tracks",
            json!({
                "limit": limit,
                "offset": offset,
            }),
        )
    }

    pub fn podcast_episodes(
        &self,
        radio_id: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<TrackSummary>, ProviderHostError> {
        let raw: Value = self.host.call(
            "catalog.podcast_episodes",
            json!({
                "radio_id": radio_id,
                "limit": limit,
                "offset": offset,
            }),
        )?;
        decode_nullable_vec("catalog.podcast_episodes", raw)
    }

    pub fn lyric(&self, id: &str, is_cloud: bool) -> Result<LyricBundle, ProviderHostError> {
        self.host.call(
            "lyric.get",
            json!({
                "id": id,
                "is_cloud": is_cloud,
            }),
        )
    }

    pub fn scrobble(
        &self,
        id: &str,
        source_id: &str,
        played_seconds: u64,
    ) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call(
            "track.scrobble",
            json!({
                "id": id,
                "source_id": source_id,
                "played_seconds": played_seconds,
            }),
        )?;
        Ok(())
    }

    pub fn track_like(&self, id: &str, like: bool) -> Result<(), ProviderHostError> {
        let _: Value = self
            .host
            .call("track.like", json!({ "id": id, "like": like }))?;
        Ok(())
    }

    pub fn liked_ids(&self, uid: Option<&str>) -> Result<Vec<String>, ProviderHostError> {
        let raw: Value = self.host.call("catalog.liked_ids", json!({ "uid": uid }))?;
        decode_nullable_vec("catalog.liked_ids", raw)
    }

    pub fn playlist_subscribe(&self, id: &str, subscribe: bool) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call(
            "playlist.subscribe",
            json!({ "id": id, "subscribe": subscribe }),
        )?;
        Ok(())
    }

    pub fn intelligence_list(
        &self,
        song_id: &str,
        playlist_id: &str,
        start_song_id: Option<&str>,
        count: u32,
    ) -> Result<Vec<TrackSummary>, ProviderHostError> {
        let raw: Value = self.host.call(
            "catalog.intelligence_list",
            json!({
                "song_id": song_id,
                "playlist_id": playlist_id,
                "start_song_id": start_song_id,
                "count": count,
            }),
        )?;
        decode_nullable_vec("catalog.intelligence_list", raw)
    }

    pub fn recommend_playlists(&self) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        let raw: Value = self.host.call("catalog.recommend_playlists", json!({}))?;
        decode_nullable_vec("catalog.recommend_playlists", raw)
    }

    pub fn toplists(&self) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        let raw: Value = self.host.call("catalog.toplists", json!({}))?;
        decode_nullable_vec("catalog.toplists", raw)
    }

    pub fn artist_detail(&self, id: &str, limit: u32) -> Result<ArtistDetail, ProviderHostError> {
        self.host
            .call("catalog.artist_detail", json!({ "id": id, "limit": limit }))
    }

    pub fn album_detail(&self, id: &str) -> Result<AlbumDetail, ProviderHostError> {
        self.host.call("catalog.album_detail", json!({ "id": id }))
    }

    pub fn recent_tracks(&self, limit: u32) -> Result<Vec<TrackSummary>, ProviderHostError> {
        let raw: Value = self
            .host
            .call("catalog.recent_tracks", json!({ "limit": limit }))?;
        decode_nullable_vec("catalog.recent_tracks", raw)
    }

    pub fn subscribed_podcasts(
        &self,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        let raw: Value = self.host.call(
            "catalog.subscribed_podcasts",
            json!({ "limit": limit, "offset": offset }),
        )?;
        decode_nullable_vec("catalog.subscribed_podcasts", raw)
    }

    pub fn personal_roaming(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        let raw: Value = self.host.call("catalog.personal_roaming", json!({}))?;
        decode_nullable_vec("catalog.personal_roaming", raw)
    }

    pub fn comment_list(
        &self,
        resource_type: CommentResourceType,
        resource_id: &str,
        sort: CommentSortOrder,
        page_no: u32,
        page_size: u32,
        cursor: Option<&str>,
    ) -> Result<CommentPage, ProviderHostError> {
        self.host.call(
            "comment.list",
            json!({
                "resource_type": resource_type,
                "resource_id": resource_id,
                "sort": sort,
                "page_no": page_no,
                "page_size": page_size,
                "cursor": cursor,
            }),
        )
    }

    pub fn comment_floor(
        &self,
        resource_type: CommentResourceType,
        resource_id: &str,
        parent_comment_id: &str,
        limit: u32,
        time_ms: i64,
    ) -> Result<CommentFloorPage, ProviderHostError> {
        self.host.call(
            "comment.floor",
            json!({
                "resource_type": resource_type,
                "resource_id": resource_id,
                "parent_comment_id": parent_comment_id,
                "limit": limit,
                "time_ms": time_ms,
            }),
        )
    }

    pub fn track_qualities(&self, id: &str) -> Result<Vec<TrackQualityOption>, ProviderHostError> {
        let raw: Value = self
            .host
            .call("track.available_qualities", json!({ "id": id }))?;
        decode_nullable_vec("track.available_qualities", raw)
    }

    pub fn playlist_create(
        &self,
        name: &str,
        privacy: bool,
    ) -> Result<PlaylistSummary, ProviderHostError> {
        self.host.call(
            "playlist.create",
            json!({
                "name": name,
                "privacy": privacy,
            }),
        )
    }

    pub fn playlist_update(
        &self,
        id: &str,
        name: &str,
        description: Option<&str>,
    ) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call(
            "playlist.update",
            json!({
                "id": id,
                "name": name,
                "description": description,
            }),
        )?;
        Ok(())
    }

    pub fn playlist_delete(&self, id: &str) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call("playlist.delete", json!({ "id": id }))?;
        Ok(())
    }

    pub fn playlist_tracks_modify(
        &self,
        playlist_id: &str,
        track_ids: &[String],
        add: bool,
    ) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call(
            "playlist.tracks_modify",
            json!({
                "playlist_id": playlist_id,
                "track_ids": track_ids,
                "add": add,
            }),
        )?;
        Ok(())
    }

    pub fn personal_fm_mode(
        &self,
        mode: &str,
        sub_mode: Option<&str>,
        limit: u32,
    ) -> Result<Vec<TrackSummary>, ProviderHostError> {
        let raw: Value = self.host.call(
            "catalog.personal_fm_mode",
            json!({
                "mode": mode,
                "sub_mode": sub_mode,
                "limit": limit,
            }),
        )?;
        decode_nullable_vec("catalog.personal_fm_mode", raw)
    }

    pub fn fm_trash(&self, id: &str) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call("catalog.fm_trash", json!({ "id": id }))?;
        Ok(())
    }

    pub fn listen_together_status(&self) -> Result<ListenTogetherStatus, ProviderHostError> {
        self.host.call("listen_together.status", json!({}))
    }

    pub fn listen_together_room_create(&self) -> Result<ListenTogetherRoomInfo, ProviderHostError> {
        self.host.call("listen_together.room_create", json!({}))
    }

    pub fn listen_together_room_check(
        &self,
        room_id: &str,
    ) -> Result<ListenTogetherRoomInfo, ProviderHostError> {
        self.host
            .call("listen_together.room_check", json!({ "room_id": room_id }))
    }

    pub fn listen_together_accept(
        &self,
        room_id: &str,
        inviter_id: &str,
    ) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call(
            "listen_together.accept",
            json!({ "room_id": room_id, "inviter_id": inviter_id }),
        )?;
        Ok(())
    }

    pub fn listen_together_heartbeat(
        &self,
        room_id: &str,
        song_id: &str,
        play_status: &str,
        progress_ms: u64,
    ) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call(
            "listen_together.heartbeat",
            json!({
                "room_id": room_id,
                "song_id": song_id,
                "play_status": play_status,
                "progress_ms": progress_ms,
            }),
        )?;
        Ok(())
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
    ) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call(
            "listen_together.play_command",
            json!({
                "room_id": room_id,
                "command_type": command_type,
                "progress_ms": progress_ms,
                "play_status": play_status,
                "former_song_id": former_song_id,
                "target_song_id": target_song_id,
                "client_seq": client_seq,
            }),
        )?;
        Ok(())
    }

    pub fn listen_together_sync_list_command(
        &self,
        room_id: &str,
        command_type: &str,
        user_id: &str,
        version: &str,
        display_list: &[String],
        random_list: &[String],
    ) -> Result<(), ProviderHostError> {
        let _: Value = self.host.call(
            "listen_together.sync_list_command",
            json!({
                "room_id": room_id,
                "command_type": command_type,
                "user_id": user_id,
                "version": version,
                "display_list": display_list,
                "random_list": random_list,
            }),
        )?;
        Ok(())
    }

    pub fn listen_together_sync_playlist_get(
        &self,
        room_id: &str,
    ) -> Result<ListenTogetherSyncPlaylist, ProviderHostError> {
        self.host.call(
            "listen_together.sync_playlist_get",
            json!({ "room_id": room_id }),
        )
    }

    pub fn listen_together_end(&self, room_id: &str) -> Result<(), ProviderHostError> {
        let _: Value = self
            .host
            .call("listen_together.end", json!({ "room_id": room_id }))?;
        Ok(())
    }
}

fn extract_cookie_snapshot(method: &str, value: Value) -> Result<String, ProviderHostError> {
    match value {
        Value::Null => Ok(String::new()),
        Value::String(text) => Ok(text),
        other => {
            let parsed: CookieSnapshotEnvelope =
                serde_json::from_value(other).map_err(|source| {
                    ProviderHostError::PayloadDeserialize {
                        method: method.to_string(),
                        source,
                    }
                })?;
            Ok(parsed.cookie_snapshot)
        }
    }
}

fn decode_nullable_vec<T>(method: &str, value: Value) -> Result<Vec<T>, ProviderHostError>
where
    T: serde::de::DeserializeOwned,
{
    if value.is_null() {
        return Ok(Vec::new());
    }
    serde_json::from_value(value).map_err(|source| ProviderHostError::PayloadDeserialize {
        method: method.to_string(),
        source,
    })
}
