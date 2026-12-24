use std::collections::HashMap;
use std::sync::{Arc, RwLock};

use bitaria_protocol::{
    AudioQualityTier, AuthSessionStatus, DEFAULT_LEGACY_PROVIDER_ID, LyricBundle, PlaylistDetail,
    PlaylistSummary, ProviderCapabilities, ProviderHandshake, QrLoginTicket, QrPollState,
    ResolvedAudioStream, SearchCategory, SearchPage, TrackSummary,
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
            "listen_together_end" => {
                let room_id = params
                    .get("room_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                NeteaseProviderClient::listen_together_end(self, room_id)?;
                Ok(serde_json::json!({ "ok": true }))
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
