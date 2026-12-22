use bitaria_protocol::{
    AlbumDetail, ArtistDetail, CommentFloorPage, CommentPage, CommentResourceType,
    CommentSortOrder, PlaylistSummary, TrackQualityOption, TrackSummary,
};

use crate::core::BitAriaCore;
use crate::error::CoreError;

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
        Ok(self
            .inner
            .provider
            .intelligence_list(song_id, playlist_id, start_song_id, count)?)
    }

    pub fn recommend_playlists(&self) -> Result<Vec<PlaylistSummary>, CoreError> {
        Ok(self.inner.provider.recommend_playlists()?)
    }

    pub fn toplists(&self) -> Result<Vec<PlaylistSummary>, CoreError> {
        Ok(self.inner.provider.toplists()?)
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
        Ok(self.inner.provider.personal_roaming()?)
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
}
