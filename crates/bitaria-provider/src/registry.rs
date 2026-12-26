use std::collections::HashMap;
use std::sync::{Arc, RwLock};

use bitaria_protocol::{
    AlbumDetail, ArtistDetail, AudioQualityTier, AuthSessionStatus, CommentFloorPage, CommentPage,
    CommentResourceType, CommentSortOrder, DEFAULT_LEGACY_PROVIDER_ID, LyricBundle, PlaylistDetail,
    PlaylistSummary, ProviderCapabilities, ProviderHandshake, QrLoginTicket, QrPollState,
    ResolvedAudioStream, SearchCategory, SearchPage, TrackQualityOption, TrackSummary,
};

use crate::client::NeteaseProviderClient;
use crate::error::ProviderHostError;

pub trait AudioSourceProvider: Send + Sync {
    fn provider_id(&self) -> &str;

    fn handshake(&self) -> Result<ProviderHandshake, ProviderHostError>;

    fn search(
        &self,
        keywords: &str,
        category: SearchCategory,
        limit: u32,
        offset: u32,
    ) -> Result<SearchPage, ProviderHostError>;

    fn resolve_stream(
        &self,
        track_id: &str,
        tier: AudioQualityTier,
        allow_unblock: bool,
    ) -> Result<ResolvedAudioStream, ProviderHostError>;

    fn get_lyric(
        &self,
        _track_id: &str,
        _is_cloud: bool,
    ) -> Result<LyricBundle, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "lyric",
        })
    }

    fn user_playlists(
        &self,
        _user_id: Option<&str>,
        _limit: u32,
        _offset: u32,
    ) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "user_playlists",
        })
    }

    fn playlist_detail(&self, _playlist_id: &str) -> Result<PlaylistDetail, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "playlist_detail",
        })
    }

    fn qr_create(&self) -> Result<QrLoginTicket, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "qr_login",
        })
    }

    fn qr_poll(&self, _unikey: &str) -> Result<QrPollState, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "qr_login",
        })
    }

    fn auth_status(&self) -> Result<AuthSessionStatus, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "auth_status",
        })
    }

    fn auth_logout(&self) -> Result<(), ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "auth_logout",
        })
    }

    fn import_cookies(&self, _cookie_snapshot: &str) -> Result<(), ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "token_login",
        })
    }

    fn daily_recommend(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "daily_recommend",
        })
    }

    fn personal_fm(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "personal_fm",
        })
    }

    fn recommend_playlists(&self) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "recommend_playlists",
        })
    }

    fn toplists(&self) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "toplists",
        })
    }

    fn auth_refresh(&self) -> Result<String, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "auth_refresh",
        })
    }

    fn track_like(&self, _track_id: &str, _like: bool) -> Result<(), ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "track_like",
        })
    }

    fn liked_ids(&self, _user_id: Option<&str>) -> Result<Vec<String>, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "liked_ids",
        })
    }

    fn playlist_subscribe(
        &self,
        _playlist_id: &str,
        _subscribe: bool,
    ) -> Result<(), ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "playlist_subscribe",
        })
    }

    fn artist_detail(
        &self,
        _artist_id: &str,
        _limit: u32,
    ) -> Result<ArtistDetail, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "artist_detail",
        })
    }

    fn album_detail(&self, _album_id: &str) -> Result<AlbumDetail, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "album_detail",
        })
    }

    fn recent_tracks(&self, _limit: u32) -> Result<Vec<TrackSummary>, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "recent_tracks",
        })
    }

    fn subscribed_podcasts(
        &self,
        _limit: u32,
        _offset: u32,
    ) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "podcasts",
        })
    }

    fn podcast_episodes(
        &self,
        _radio_id: &str,
        _limit: u32,
        _offset: u32,
    ) -> Result<Vec<TrackSummary>, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "podcasts",
        })
    }

    fn personal_roaming(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        self.personal_fm()
    }

    fn personal_fm_mode(
        &self,
        _mode: &str,
        _sub_mode: Option<&str>,
        _limit: u32,
    ) -> Result<Vec<TrackSummary>, ProviderHostError> {
        self.personal_fm()
    }

    fn fm_trash(&self, _track_id: &str) -> Result<(), ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "fm_trash",
        })
    }

    fn comment_list(
        &self,
        _resource_type: CommentResourceType,
        _resource_id: &str,
        _sort_order: CommentSortOrder,
        _page_no: u32,
        _page_size: u32,
        _cursor: Option<&str>,
    ) -> Result<CommentPage, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "comments",
        })
    }

    fn comment_floor(
        &self,
        _resource_type: CommentResourceType,
        _resource_id: &str,
        _parent_comment_id: &str,
        _limit: u32,
        _time_ms: i64,
    ) -> Result<CommentFloorPage, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "comments",
        })
    }

    fn comment_add(
        &self,
        _resource_type: CommentResourceType,
        _resource_id: &str,
        _content: &str,
    ) -> Result<serde_json::Value, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "comments",
        })
    }

    fn comment_like(
        &self,
        _resource_type: CommentResourceType,
        _resource_id: &str,
        _comment_id: &str,
        _liked: bool,
    ) -> Result<serde_json::Value, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "comments",
        })
    }

    fn track_qualities(
        &self,
        _track_id: &str,
    ) -> Result<Vec<TrackQualityOption>, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "track_qualities",
        })
    }

    fn playlist_create(
        &self,
        _name: &str,
        _privacy: bool,
    ) -> Result<PlaylistSummary, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "playlist_manage",
        })
    }

    fn playlist_update(
        &self,
        _id: &str,
        _name: &str,
        _description: Option<&str>,
    ) -> Result<(), ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "playlist_manage",
        })
    }

    fn playlist_delete(&self, _id: &str) -> Result<(), ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "playlist_manage",
        })
    }

    fn playlist_tracks_modify(
        &self,
        _playlist_id: &str,
        _track_ids: &[String],
        _add: bool,
    ) -> Result<(), ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "playlist_manage",
        })
    }

    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities::default()
    }

    fn invoke_extension(
        &self,
        _action: &str,
        _params: serde_json::Value,
    ) -> Result<serde_json::Value, ProviderHostError> {
        Err(ProviderHostError::UnsupportedCapability {
            provider_id: self.provider_id().to_string(),
            capability: "extension",
        })
    }
}

impl AudioSourceProvider for NeteaseProviderClient {
    fn provider_id(&self) -> &str {
        self.host().provider_id()
    }

    fn handshake(&self) -> Result<ProviderHandshake, ProviderHostError> {
        NeteaseProviderClient::handshake(self)
    }

    fn search(
        &self,
        keywords: &str,
        category: SearchCategory,
        limit: u32,
        offset: u32,
    ) -> Result<SearchPage, ProviderHostError> {
        NeteaseProviderClient::search(self, keywords, category, limit, offset)
    }

    fn resolve_stream(
        &self,
        track_id: &str,
        tier: AudioQualityTier,
        allow_unblock: bool,
    ) -> Result<ResolvedAudioStream, ProviderHostError> {
        NeteaseProviderClient::resolve_stream(self, track_id, tier, allow_unblock)
    }

    fn get_lyric(&self, track_id: &str, is_cloud: bool) -> Result<LyricBundle, ProviderHostError> {
        NeteaseProviderClient::lyric(self, track_id, is_cloud)
    }

    fn user_playlists(
        &self,
        user_id: Option<&str>,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        NeteaseProviderClient::user_playlists(self, user_id, limit, offset)
    }

    fn playlist_detail(&self, playlist_id: &str) -> Result<PlaylistDetail, ProviderHostError> {
        NeteaseProviderClient::playlist_detail(self, playlist_id)
    }

    fn qr_create(&self) -> Result<QrLoginTicket, ProviderHostError> {
        NeteaseProviderClient::qr_create(self)
    }

    fn qr_poll(&self, unikey: &str) -> Result<QrPollState, ProviderHostError> {
        NeteaseProviderClient::qr_poll(self, unikey)
    }

    fn auth_status(&self) -> Result<AuthSessionStatus, ProviderHostError> {
        NeteaseProviderClient::auth_status(self)
    }

    fn auth_logout(&self) -> Result<(), ProviderHostError> {
        NeteaseProviderClient::auth_logout(self)
    }

    fn import_cookies(&self, cookie_snapshot: &str) -> Result<(), ProviderHostError> {
        NeteaseProviderClient::import_cookies(self, cookie_snapshot)
    }

    fn daily_recommend(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        NeteaseProviderClient::daily_recommend(self)
    }

    fn personal_fm(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        NeteaseProviderClient::personal_fm(self)
    }

    fn recommend_playlists(&self) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        NeteaseProviderClient::recommend_playlists(self)
    }

    fn toplists(&self) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        NeteaseProviderClient::toplists(self)
    }

    fn auth_refresh(&self) -> Result<String, ProviderHostError> {
        NeteaseProviderClient::auth_refresh(self)
    }

    fn track_like(&self, track_id: &str, like: bool) -> Result<(), ProviderHostError> {
        NeteaseProviderClient::track_like(self, track_id, like)
    }

    fn liked_ids(&self, user_id: Option<&str>) -> Result<Vec<String>, ProviderHostError> {
        NeteaseProviderClient::liked_ids(self, user_id)
    }

    fn playlist_subscribe(
        &self,
        playlist_id: &str,
        subscribe: bool,
    ) -> Result<(), ProviderHostError> {
        NeteaseProviderClient::playlist_subscribe(self, playlist_id, subscribe)
    }

    fn artist_detail(
        &self,
        artist_id: &str,
        limit: u32,
    ) -> Result<ArtistDetail, ProviderHostError> {
        NeteaseProviderClient::artist_detail(self, artist_id, limit)
    }

    fn album_detail(&self, album_id: &str) -> Result<AlbumDetail, ProviderHostError> {
        NeteaseProviderClient::album_detail(self, album_id)
    }

    fn recent_tracks(&self, limit: u32) -> Result<Vec<TrackSummary>, ProviderHostError> {
        NeteaseProviderClient::recent_tracks(self, limit)
    }

    fn subscribed_podcasts(
        &self,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<PlaylistSummary>, ProviderHostError> {
        NeteaseProviderClient::subscribed_podcasts(self, limit, offset)
    }

    fn podcast_episodes(
        &self,
        radio_id: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Vec<TrackSummary>, ProviderHostError> {
        NeteaseProviderClient::podcast_episodes(self, radio_id, limit, offset)
    }

    fn personal_roaming(&self) -> Result<Vec<TrackSummary>, ProviderHostError> {
        NeteaseProviderClient::personal_roaming(self)
    }

    fn personal_fm_mode(
        &self,
        mode: &str,
        sub_mode: Option<&str>,
        limit: u32,
    ) -> Result<Vec<TrackSummary>, ProviderHostError> {
        NeteaseProviderClient::personal_fm_mode(self, mode, sub_mode, limit)
    }

    fn fm_trash(&self, track_id: &str) -> Result<(), ProviderHostError> {
        NeteaseProviderClient::fm_trash(self, track_id)
    }

    fn comment_list(
        &self,
        resource_type: CommentResourceType,
        resource_id: &str,
        sort_order: CommentSortOrder,
        page_no: u32,
        page_size: u32,
        cursor: Option<&str>,
    ) -> Result<CommentPage, ProviderHostError> {
        NeteaseProviderClient::comment_list(
            self,
            resource_type,
            resource_id,
            sort_order,
            page_no,
            page_size,
            cursor,
        )
    }

    fn comment_floor(
        &self,
        resource_type: CommentResourceType,
        resource_id: &str,
        parent_comment_id: &str,
        limit: u32,
        time_ms: i64,
    ) -> Result<CommentFloorPage, ProviderHostError> {
        NeteaseProviderClient::comment_floor(
            self,
            resource_type,
            resource_id,
            parent_comment_id,
            limit,
            time_ms,
        )
    }

    fn comment_add(
        &self,
        resource_type: CommentResourceType,
        resource_id: &str,
        content: &str,
    ) -> Result<serde_json::Value, ProviderHostError> {
        NeteaseProviderClient::comment_add(self, resource_type, resource_id, content)
    }

    fn comment_like(
        &self,
        resource_type: CommentResourceType,
        resource_id: &str,
        comment_id: &str,
        liked: bool,
    ) -> Result<serde_json::Value, ProviderHostError> {
        NeteaseProviderClient::comment_like(self, resource_type, resource_id, comment_id, liked)
    }

    fn track_qualities(
        &self,
        track_id: &str,
    ) -> Result<Vec<TrackQualityOption>, ProviderHostError> {
        NeteaseProviderClient::track_qualities(self, track_id)
    }

    fn playlist_create(
        &self,
        name: &str,
        privacy: bool,
    ) -> Result<PlaylistSummary, ProviderHostError> {
        NeteaseProviderClient::playlist_create(self, name, privacy)
    }

    fn playlist_update(
        &self,
        id: &str,
        name: &str,
        description: Option<&str>,
    ) -> Result<(), ProviderHostError> {
        NeteaseProviderClient::playlist_update(self, id, name, description)
    }

    fn playlist_delete(&self, id: &str) -> Result<(), ProviderHostError> {
        NeteaseProviderClient::playlist_delete(self, id)
    }

    fn playlist_tracks_modify(
        &self,
        playlist_id: &str,
        track_ids: &[String],
        add: bool,
    ) -> Result<(), ProviderHostError> {
        NeteaseProviderClient::playlist_tracks_modify(self, playlist_id, track_ids, add)
    }

    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            daily_signin: true,
            cloud_drive: true,
            heartbeat_mode: true,
            personal_roaming: true,
            listen_together: true,
            comments: true,
            qr_login: true,
        }
    }

    fn invoke_extension(
        &self,
        action: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, ProviderHostError> {
        match action {
            "daily_signin" => NeteaseProviderClient::daily_signin(self),
            "cloud_tracks" => {
                let limit = params.get("limit").and_then(|v| v.as_u64()).unwrap_or(50) as u32;
                let offset = params.get("offset").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
                let page = NeteaseProviderClient::cloud_tracks(self, limit, offset)?;
                serde_json::to_value(page).map_err(ProviderHostError::PayloadSerialize)
            }
            "cloud_upload" => {
                let file_path = params
                    .get("file_path")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let title = params.get("title").and_then(|v| v.as_str());
                let artist = params.get("artist").and_then(|v| v.as_str());
                let album = params.get("album").and_then(|v| v.as_str());
                NeteaseProviderClient::cloud_upload(self, file_path, title, artist, album)
            }
            "personal_roaming" => {
                let tracks = NeteaseProviderClient::personal_roaming(self)?;
                serde_json::to_value(tracks).map_err(ProviderHostError::PayloadSerialize)
            }
            "intelligence_list" => {
                let song_id = params
                    .get("song_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let playlist_id = params
                    .get("playlist_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let start_song_id = params.get("start_song_id").and_then(|v| v.as_str());
                let count = params.get("count").and_then(|v| v.as_u64()).unwrap_or(50) as u32;
                let tracks = NeteaseProviderClient::intelligence_list(
                    self,
                    song_id,
                    playlist_id,
                    start_song_id,
                    count,
                )?;
                serde_json::to_value(tracks).map_err(ProviderHostError::PayloadSerialize)
            }
            "listen_together_status" => {
                let status = NeteaseProviderClient::listen_together_status(self)?;
                serde_json::to_value(status).map_err(ProviderHostError::PayloadSerialize)
            }
            "listen_together_room_create" => {
                let info = NeteaseProviderClient::listen_together_room_create(self)?;
                serde_json::to_value(info).map_err(ProviderHostError::PayloadSerialize)
            }
            "listen_together_room_check" => {
                let room_id = params
                    .get("room_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let info = NeteaseProviderClient::listen_together_room_check(self, room_id)?;
                serde_json::to_value(info).map_err(ProviderHostError::PayloadSerialize)
            }
            "listen_together_accept" => {
                let room_id = params
                    .get("room_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let inviter_id = params
                    .get("inviter_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                NeteaseProviderClient::listen_together_accept(self, room_id, inviter_id)?;
                Ok(serde_json::json!({ "ok": true }))
            }
            "listen_together_heartbeat" => {
                let room_id = params
                    .get("room_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let song_id = params
                    .get("song_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let play_status = params
                    .get("play_status")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let progress_ms = params
                    .get("progress_ms")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                NeteaseProviderClient::listen_together_heartbeat(
                    self,
                    room_id,
                    song_id,
                    play_status,
                    progress_ms,
                )?;
                Ok(serde_json::json!({ "ok": true }))
            }
            "listen_together_play_command" => {
                let room_id = params.get("room_id").and_then(|v| v.as_str()).unwrap_or_default();
                let command_type = params
                    .get("command_type")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let progress_ms = params.get("progress_ms").and_then(|v| v.as_u64()).unwrap_or(0);
                let play_status = params
                    .get("play_status")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let former_song_id = params
                    .get("former_song_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let target_song_id = params
                    .get("target_song_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let client_seq = params
                    .get("client_seq")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                NeteaseProviderClient::listen_together_play_command(
                    self,
                    room_id,
                    command_type,
                    progress_ms,
                    play_status,
                    former_song_id,
                    target_song_id,
                    client_seq,
                )?;
                Ok(serde_json::json!({ "ok": true }))
            }
            "listen_together_sync_list_command" => {
                let room_id = params.get("room_id").and_then(|v| v.as_str()).unwrap_or_default();
                let command_type = params
                    .get("command_type")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let user_id = params.get("user_id").and_then(|v| v.as_str()).unwrap_or_default();
                let version = params.get("version").and_then(|v| v.as_str()).unwrap_or_default();
                let display_list: Vec<String> = params
                    .get("display_list")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                let random_list: Vec<String> = params
                    .get("random_list")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                NeteaseProviderClient::listen_together_sync_list_command(
                    self,
                    room_id,
                    command_type,
                    user_id,
                    version,
                    &display_list,
                    &random_list,
                )?;
                Ok(serde_json::json!({ "ok": true }))
            }
            "listen_together_sync_playlist_get" => {
                let room_id = params
                    .get("room_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let playlist =
                    NeteaseProviderClient::listen_together_sync_playlist_get(self, room_id)?;
                serde_json::to_value(playlist).map_err(ProviderHostError::PayloadSerialize)
            }
            "listen_together_end" => {
                let room_id = params
                    .get("room_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                NeteaseProviderClient::listen_together_end(self, room_id)?;
                Ok(serde_json::json!({ "ok": true }))
            }
            "listen_together_multi_status" => {
                self.call_raw_rpc("listen_together.multi_status", serde_json::json!({}))
            }
            "listen_together_multi_create" => {
                self.call_raw_rpc("listen_together.multi_create", params)
            }
            "listen_together_multi_join" => {
                self.call_raw_rpc("listen_together.multi_join", params)
            }
            "listen_together_multi_heartbeat" => {
                self.call_raw_rpc("listen_together.multi_heartbeat", params)
            }
            "listen_together_multi_operate" => {
                self.call_raw_rpc("listen_together.multi_operate", params)
            }
            "listen_together_multi_exit" => {
                self.call_raw_rpc("listen_together.multi_exit", params)
            }
            "listen_together_multi_chat_history" => {
                self.call_raw_rpc("listen_together.multi_chat_history", params)
            }
            "listen_together_multi_chat_send" => {
                self.call_raw_rpc("listen_together.multi_chat_send", params)
            }
            _ => Err(ProviderHostError::UnsupportedCapability {
                provider_id: self.provider_id().to_string(),
                capability: "extension",
            }),
        }
    }
}

#[derive(Default)]
struct RegistryInner {
    providers: HashMap<String, Arc<dyn AudioSourceProvider>>,
    order: Vec<String>,
    primary_id: Option<String>,
}

#[derive(Default)]
pub struct ProviderRegistry {
    inner: RwLock<RegistryInner>,
}

impl ProviderRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(
        &self,
        provider: Arc<dyn AudioSourceProvider>,
    ) -> Result<(), ProviderHostError> {
        let id = provider.provider_id().trim().to_string();
        if id.is_empty() {
            return Err(ProviderHostError::InvalidProviderId(
                "provider_id must not be empty".to_string(),
            ));
        }
        let mut guard = self.inner.write().unwrap_or_else(|p| p.into_inner());
        if !guard.providers.contains_key(&id) {
            guard.order.push(id.clone());
        }
        guard.providers.insert(id.clone(), provider);
        if guard.primary_id.is_none() {
            guard.primary_id = Some(id);
        }
        Ok(())
    }

    pub fn unregister(&self, provider_id: &str) -> Option<Arc<dyn AudioSourceProvider>> {
        let mut guard = self.inner.write().unwrap_or_else(|p| p.into_inner());
        let removed = guard.providers.remove(provider_id);
        if removed.is_some() {
            guard.order.retain(|id| id != provider_id);
            if guard.primary_id.as_deref() == Some(provider_id) {
                guard.primary_id = guard.order.first().cloned();
            }
        }
        removed
    }

    pub fn get(
        &self,
        provider_id: &str,
    ) -> Result<Arc<dyn AudioSourceProvider>, ProviderHostError> {
        let key = if provider_id.trim().is_empty() {
            DEFAULT_LEGACY_PROVIDER_ID
        } else {
            provider_id.trim()
        };
        let guard = self.inner.read().unwrap_or_else(|p| p.into_inner());
        guard
            .providers
            .get(key)
            .cloned()
            .ok_or_else(|| ProviderHostError::ProviderNotFound(key.to_string()))
    }

    pub fn primary(&self) -> Result<Arc<dyn AudioSourceProvider>, ProviderHostError> {
        let guard = self.inner.read().unwrap_or_else(|p| p.into_inner());
        let id = guard
            .primary_id
            .as_deref()
            .unwrap_or(DEFAULT_LEGACY_PROVIDER_ID);
        guard
            .providers
            .get(id)
            .cloned()
            .ok_or_else(|| ProviderHostError::ProviderNotFound(id.to_string()))
    }

    pub fn primary_id(&self) -> Option<String> {
        self.inner
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .primary_id
            .clone()
    }

    pub fn set_primary(&self, provider_id: &str) -> Result<(), ProviderHostError> {
        let key = provider_id.trim();
        let mut guard = self.inner.write().unwrap_or_else(|p| p.into_inner());
        if !guard.providers.contains_key(key) {
            return Err(ProviderHostError::ProviderNotFound(key.to_string()));
        }
        guard.primary_id = Some(key.to_string());
        Ok(())
    }

    pub fn list_ids(&self) -> Vec<String> {
        self.inner
            .read()
            .unwrap_or_else(|p| p.into_inner())
            .order
            .clone()
    }

    pub fn resolve_stream(
        &self,
        provider_id: &str,
        track_id: &str,
        tier: AudioQualityTier,
        allow_unblock: bool,
    ) -> Result<ResolvedAudioStream, ProviderHostError> {
        let provider = self.get(provider_id)?;
        provider.resolve_stream(track_id, tier, allow_unblock)
    }

    pub fn get_lyric(
        &self,
        provider_id: &str,
        track_id: &str,
        is_cloud: bool,
    ) -> Result<LyricBundle, ProviderHostError> {
        let provider = self.get(provider_id)?;
        provider.get_lyric(track_id, is_cloud)
    }

    pub fn qr_create(&self, provider_id: &str) -> Result<QrLoginTicket, ProviderHostError> {
        self.get(provider_id)?.qr_create()
    }

    pub fn qr_poll(
        &self,
        provider_id: &str,
        unikey: &str,
    ) -> Result<QrPollState, ProviderHostError> {
        self.get(provider_id)?.qr_poll(unikey)
    }

    pub fn auth_status(&self, provider_id: &str) -> Result<AuthSessionStatus, ProviderHostError> {
        self.get(provider_id)?.auth_status()
    }

    pub fn auth_logout(&self, provider_id: &str) -> Result<(), ProviderHostError> {
        self.get(provider_id)?.auth_logout()
    }

    pub fn import_cookies(
        &self,
        provider_id: &str,
        cookie_snapshot: &str,
    ) -> Result<(), ProviderHostError> {
        self.get(provider_id)?.import_cookies(cookie_snapshot)
    }

    pub fn capabilities(&self, provider_id: &str) -> ProviderCapabilities {
        self.get(provider_id)
            .map(|p| p.capabilities())
            .unwrap_or_default()
    }

    pub fn invoke_extension(
        &self,
        provider_id: &str,
        action: &str,
        params: serde_json::Value,
    ) -> Result<serde_json::Value, ProviderHostError> {
        self.get(provider_id)?.invoke_extension(action, params)
    }

    pub fn search_all(
        &self,
        keywords: &str,
        category: SearchCategory,
        limit: u32,
        offset: u32,
    ) -> SearchPage {
        let providers: Vec<Arc<dyn AudioSourceProvider>> = {
            let guard = self.inner.read().unwrap_or_else(|p| p.into_inner());
            let mut ordered = Vec::with_capacity(guard.order.len());
            if let Some(ref primary) = guard.primary_id
                && let Some(p) = guard.providers.get(primary)
            {
                ordered.push(Arc::clone(p));
            }
            for id in &guard.order {
                if guard.primary_id.as_deref() != Some(id.as_str())
                    && let Some(p) = guard.providers.get(id)
                {
                    ordered.push(Arc::clone(p));
                }
            }
            ordered
        };

        let mut merged = SearchPage {
            tracks: Vec::new(),
            playlists: Vec::new(),
            total: 0,
            has_more: false,
        };
        for provider in providers {
            if let Ok(page) = provider.search(keywords, category, limit, offset) {
                merged.tracks.extend(page.tracks);
                merged.playlists.extend(page.playlists);
                merged.total = merged.total.saturating_add(page.total);
                merged.has_more |= page.has_more;
            }
        }
        merged
    }
}
