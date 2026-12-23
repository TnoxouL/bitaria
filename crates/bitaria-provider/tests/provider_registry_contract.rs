use std::sync::Arc;

use bitaria_protocol::{
    AudioQualityTier, DEFAULT_LEGACY_PROVIDER_ID, DisplayTrackItem, PlaylistSummary,
    ProviderCapability, ProviderHandshake, ResolvedAudioStream, SearchCategory, SearchPage,
    SourceOriginTag, TrackSummary, format_resource_key, parse_resource_key,
};
use bitaria_provider::{AudioSourceProvider, ProviderHostError, ProviderRegistry};

struct MockProvider {
    id: String,
    stream_url: String,
    tracks: Vec<TrackSummary>,
}

impl AudioSourceProvider for MockProvider {
    fn provider_id(&self) -> &str {
        &self.id
    }

    fn handshake(&self) -> Result<ProviderHandshake, ProviderHostError> {
        Ok(ProviderHandshake {
            provider_id: self.id.clone(),
            display_name: self.id.to_uppercase(),
            protocol_version: 1,
            capabilities: vec![ProviderCapability::Search, ProviderCapability::TokenLogin],
        })
    }

    fn search(
        &self,
        _keywords: &str,
        _category: SearchCategory,
        _limit: u32,
        _offset: u32,
    ) -> Result<SearchPage, ProviderHostError> {
        Ok(SearchPage {
            tracks: self.tracks.clone(),
            playlists: Vec::new(),
            total: self.tracks.len() as u32,
            has_more: false,
        })
    }

    fn resolve_stream(
        &self,
        track_id: &str,
        _tier: AudioQualityTier,
        _allow_unblock: bool,
    ) -> Result<ResolvedAudioStream, ProviderHostError> {
        Ok(ResolvedAudioStream {
            url: format!("{}/{}", self.stream_url, track_id),
            headers: Vec::new(),
            container_hint: Some("flac".to_string()),
            declared_bitrate_bps: Some(1_411_000),
            size_bytes: Some(24_000_000),
            expires_at_unix_ms: None,
            origin_tag: SourceOriginTag::OfficialOriginal,
        })
    }
}

fn sample_track(provider_id: &str, id: &str, title: &str) -> TrackSummary {
    TrackSummary {
        id: id.to_string(),
        provider_id: provider_id.to_string(),
        title: title.to_string(),
        artists: vec!["Artist".to_string()],
        artist_ids: vec!["a1".to_string()],
        album: "Album".to_string(),
        album_id: Some("alb1".to_string()),
        cover_url: None,
        duration_ms: Some(210_000),
        is_cloud: false,
        is_podcast: false,
        requires_vip: false,
    }
}

#[test]
fn resource_key_formats_and_falls_back_legacy_bare_ids_to_netease() {
    assert_eq!(format_resource_key("subsonic", "tr-42"), "subsonic:tr-42");
    assert_eq!(format_resource_key("", "186016"), "netease:186016");
    assert_eq!(
        parse_resource_key("subsonic:tr-42"),
        ("subsonic".to_string(), "tr-42".to_string())
    );
    assert_eq!(
        parse_resource_key("186016"),
        (DEFAULT_LEGACY_PROVIDER_ID.to_string(), "186016".to_string())
    );

    let legacy_playlist: PlaylistSummary = serde_json::from_str(
        r#"{"id":"9001","title":"Legacy","cover_url":null,"track_count":12,"creator_name":null}"#,
    )
    .expect("legacy playlist json should default provider_id");
    assert_eq!(legacy_playlist.provider_id, "netease");

    let item = DisplayTrackItem::single(sample_track("netease", "1", "Song"));
    assert!(item.alternates.is_empty());
    assert!(item.badges.is_empty());
}

#[test]
fn registry_routes_streams_by_provider_and_aggregates_search_primary_first() {
    let registry = ProviderRegistry::new();
    let ncm = Arc::new(MockProvider {
        id: "netease".to_string(),
        stream_url: "https://ncm.example".to_string(),
        tracks: vec![sample_track("netease", "101", "Track A")],
    });
    let nas = Arc::new(MockProvider {
        id: "subsonic".to_string(),
        stream_url: "https://nas.example".to_string(),
        tracks: vec![sample_track("subsonic", "tr-7", "Track B")],
    });
    registry.register(ncm).expect("register netease");
    registry.register(nas).expect("register subsonic");
    registry.set_primary("subsonic").expect("set primary");

    let page = registry.search_all("Track", SearchCategory::Track, 20, 0);
    assert_eq!(page.tracks.len(), 2);
    assert_eq!(page.tracks[0].provider_id, "subsonic");
    assert_eq!(page.tracks[1].provider_id, "netease");

    let s1 = registry
        .resolve_stream("subsonic", "tr-7", AudioQualityTier::Hires, false)
        .expect("resolve subsonic");
    assert_eq!(s1.url, "https://nas.example/tr-7");

    let s2 = registry
        .resolve_stream("", "101", AudioQualityTier::Lossless, false)
        .expect("empty provider falls back to netease");
    assert_eq!(s2.url, "https://ncm.example/101");
}
