use serde::{Deserialize, Deserializer, Serialize};

use crate::audio::{AudioQualityTier, SourceOriginTag};

fn deserialize_null_default_vec<'de, D, T>(deserializer: D) -> Result<Vec<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    let opt = Option::<Vec<T>>::deserialize(deserializer)?;
    Ok(opt.unwrap_or_default())
}

pub const DEFAULT_LEGACY_PROVIDER_ID: &str = "netease";

fn default_legacy_provider_id() -> String {
    DEFAULT_LEGACY_PROVIDER_ID.to_string()
}

pub fn format_resource_key(provider_id: &str, native_id: &str) -> String {
    let clean_provider = provider_id.trim();
    let provider = if clean_provider.is_empty() {
        DEFAULT_LEGACY_PROVIDER_ID
    } else {
        clean_provider
    };
    format!("{provider}:{}", native_id.trim())
}

pub fn parse_resource_key(raw: &str) -> (String, String) {
    let trimmed = raw.trim();
    if let Some((provider, native)) = trimmed.split_once(':') {
        let p = provider.trim();
        let n = native.trim();
        if !p.is_empty() && !n.is_empty() {
            return (p.to_string(), n.to_string());
        }
    }
    (DEFAULT_LEGACY_PROVIDER_ID.to_string(), trimmed.to_string())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderCapability {
    QrLogin,
    OAuthLogin,
    TokenLogin,
    Search,
    UserPlaylists,
    DailyRecommend,
    PersonalFm,
    CloudDisk,
    Podcast,
    LrcLyric,
    WordByWordLyric,
    Comments,
    Scrobble,
    OptionalUnblockReplacement,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderCapabilities {
    #[serde(default)]
    pub daily_signin: bool,
    #[serde(default)]
    pub cloud_drive: bool,
    #[serde(default)]
    pub heartbeat_mode: bool,
    #[serde(default)]
    pub personal_roaming: bool,
    #[serde(default)]
    pub listen_together: bool,
    #[serde(default)]
    pub comments: bool,
    #[serde(default)]
    pub qr_login: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderHandshake {
    pub provider_id: String,
    pub display_name: String,
    pub protocol_version: u32,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub capabilities: Vec<ProviderCapability>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuthSessionStatus {
    pub logged_in: bool,
    pub user_id: Option<i64>,
    pub nickname: Option<String>,
    pub avatar_url: Option<String>,
    pub vip_type: Option<i32>,
    #[serde(default)]
    pub vip_icon_url: Option<String>,
    #[serde(default)]
    pub vip_dynamic_icon_url: Option<String>,
    #[serde(default)]
    pub vip_label: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QrLoginTicket {
    pub unikey: String,
    pub qr_url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum QrPollState {
    Expired,
    WaitingScan,
    WaitingConfirm { nickname: Option<String> },
    Authorized { cookie_snapshot: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrackSummary {
    pub id: String,
    pub provider_id: String,
    pub title: String,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub artists: Vec<String>,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub artist_ids: Vec<String>,
    pub album: String,
    #[serde(default)]
    pub album_id: Option<String>,
    pub cover_url: Option<String>,
    pub duration_ms: Option<u64>,
    pub is_cloud: bool,
    pub is_podcast: bool,
    #[serde(default)]
    pub requires_vip: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DisplayTrackItem {
    pub primary: TrackSummary,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub alternates: Vec<TrackSummary>,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub badges: Vec<String>,
}

impl DisplayTrackItem {
    pub fn single(track: TrackSummary) -> Self {
        Self {
            primary: track,
            alternates: Vec::new(),
            badges: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlaylistSummary {
    pub id: String,
    #[serde(default = "default_legacy_provider_id")]
    pub provider_id: String,
    pub title: String,
    pub cover_url: Option<String>,
    pub track_count: u32,
    pub creator_name: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub creator_id: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlaylistDetail {
    pub summary: PlaylistSummary,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub tracks: Vec<TrackSummary>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SearchCategory {
    Track,
    Album,
    Artist,
    Playlist,
    Podcast,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SearchPage {
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub tracks: Vec<TrackSummary>,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub playlists: Vec<PlaylistSummary>,
    pub total: u32,
    pub has_more: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LyricBundle {
    pub original_lrc: String,
    pub translated_lrc: Option<String>,
    pub romanized_lrc: Option<String>,
    pub word_by_word_yrc: Option<String>,
    pub word_translated_lrc: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HeaderPair {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResolvedAudioStream {
    pub url: String,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub headers: Vec<HeaderPair>,
    pub container_hint: Option<String>,
    pub declared_bitrate_bps: Option<u32>,
    pub size_bytes: Option<u64>,
    pub expires_at_unix_ms: Option<u64>,
    pub origin_tag: SourceOriginTag,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrackQualityOption {
    pub tier: AudioQualityTier,
    pub sample_rate_hz: Option<u32>,
    pub bitrate_bps: Option<u32>,
    pub size_bytes: Option<u64>,
    #[serde(default)]
    pub is_ai_remaster: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ListenTogetherUser {
    pub user_id: String,
    pub nickname: String,
    pub avatar_url: Option<String>,
    pub role: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ListenTogetherRoomInfo {
    pub room_id: String,
    pub creator_id: Option<String>,
    pub room_type: Option<String>,
    pub status: Option<String>,
    pub joinable: bool,
    pub share_url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ListenTogetherStatus {
    pub in_room: bool,
    pub room_id: Option<String>,
    pub creator_id: Option<String>,
    pub status: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub users: Vec<ListenTogetherUser>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ListenTogetherSyncPlaylist {
    pub room_id: String,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub song_ids: Vec<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumSummary {
    pub id: String,
    #[serde(default = "default_legacy_provider_id")]
    pub provider_id: String,
    pub title: String,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub artists: Vec<String>,
    pub cover_url: Option<String>,
    pub publish_time_ms: Option<i64>,
    pub track_count: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlbumDetail {
    pub summary: AlbumSummary,
    pub description: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub tracks: Vec<TrackSummary>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArtistSummary {
    pub id: String,
    #[serde(default = "default_legacy_provider_id")]
    pub provider_id: String,
    pub name: String,
    pub avatar_url: Option<String>,
    pub brief_desc: Option<String>,
    pub music_count: u32,
    pub album_count: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArtistDetail {
    pub artist: ArtistSummary,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub hot_tracks: Vec<TrackSummary>,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub albums: Vec<AlbumSummary>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CommentResourceType {
    Track,
    Playlist,
    Album,
    Podcast,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CommentSortOrder {
    Hot,
    Latest,
    Recommend,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommentReplyRef {
    pub user_id: i64,
    pub nickname: String,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommentItem {
    pub comment_id: String,
    pub user_id: i64,
    pub nickname: String,
    pub avatar_url: Option<String>,
    pub content: String,
    pub time_ms: i64,
    pub liked_count: u32,
    #[serde(default)]
    pub liked: bool,
    pub reply_count: u32,
    #[serde(default)]
    pub ip_location: Option<String>,
    #[serde(default)]
    pub vip_icon_url: Option<String>,
    #[serde(default)]
    pub be_replied: Option<CommentReplyRef>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommentPage {
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub comments: Vec<CommentItem>,
    pub total: u32,
    pub has_more: bool,
    pub cursor: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CommentFloorPage {
    pub owner_comment: Option<CommentItem>,
    #[serde(default, deserialize_with = "deserialize_null_default_vec")]
    pub comments: Vec<CommentItem>,
    pub total: u32,
    pub has_more: bool,
    pub next_time_ms: Option<i64>,
}
