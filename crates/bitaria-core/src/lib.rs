mod beat_grid_service;
pub mod catalog_ext;
pub mod config;
pub mod core;
mod dsp_api;
pub mod error;
pub mod features;
pub mod hooks;
pub mod library_store;
pub mod local_library;
mod playback_flow;
pub mod preferences;
pub mod providers;
pub mod queue;
pub mod skins;

pub use bitaria_dsp::{
    AudioSpectrumFrame, BeatGridSnapshot, BeatGridStatus, TempoKind, builtin_dsp_presets,
    compute_frequency_response_db, parse_autoeq_text,
};
pub use bitaria_protocol::{
    AlbumDetail, AlbumSummary, ArtistDetail, ArtistSummary, AudioQualityTier, AuthSessionStatus,
    AuthoritativeStreamFormat, AutoEqHeadphoneEntry, AutoEqImportResult, CommentFloorPage,
    CommentItem, CommentPage, CommentResourceType, CommentSortOrder, CrossfeedMode,
    DEFAULT_LEGACY_PROVIDER_ID, DisplayTrackItem, DspConfig, DspPreset, DspSignalSummary,
    HostOperatingState, ListenTogetherRoomInfo, ListenTogetherStatus, ListenTogetherSyncPlaylist,
    ListenTogetherUser, LyricBundle, OutputRouteKind, PeqBand, PeqFilterType, PlayMode,
    PlayableItem, PlaybackPhase, PlaybackProgressSnapshot, PlaylistDetail, PlaylistSummary,
    ProviderCapabilities, ProviderCapability, ProviderHandshake, QrLoginTicket, QrPollState, ReplayGainInfo,
    ReplayGainMode, ReplayGainScanReport, ResolvedAudioStream, SampleBitDepth, SearchCategory,
    SearchPage, SignalPathSnapshot, SourceOriginTag, TrackQualityOption, TrackSummary,
    format_resource_key, parse_resource_key,
};
pub use bitaria_provider::{
    AudioSourceProvider, CredentialVault, JsProviderManifest, JsProviderSandbox,
    MemoryCredentialVault, MemorySandboxStorage, NETEASE_PROVIDER_ID, PlatformCredentialVault,
    ProviderLaunchConfig, ProviderRegistry, QQ_MUSIC_PROVIDER_ID, SandboxStorageBridge,
    create_builtin_qq_provider, create_js_provider_from_manifest, create_qq_provider_from_script,
    qq_music_manifest,
};
pub use config::{
    CoreConfig, DEFAULT_PROVIDER_TIMEOUT_SECS, DEFAULT_URL_EXPIRY_MARGIN_MS,
    DiscoveredProviderPackage, PlaybackSettings, clear_provider_uninstalled,
    default_desktop_config_dir, default_downloads_dir, discover_provider_packages,
    mark_provider_uninstalled, migrate_directory_files, provider_package_dir, provider_plugins_dir,
    resolve_default_sidecar_launch, resolve_effective_download_dir,
    resolve_installed_netease_bridge_bin, resolve_installed_qq_provider_script,
    seed_bundled_providers_if_needed,
};
pub use core::BitAriaCore;
pub use error::CoreError;
pub use hooks::{
    DEFAULT_FALLBACK_HOOK_TIMEOUT_MS, DEFAULT_LIST_HOOK_TIMEOUT_MS, HookPipeline,
    HookPluginDescriptor, TrackHookPlugin,
};
pub use library_store::{CrossSourcePlaylistRecord, LibraryStore, PluginTrackLink, ProviderRecord};
pub use local_library::{LocalAlbumGroup, LocalArtistGroup, LocalLibrarySnapshot, LocalTrackEntry};
pub use queue::{CoreEvent, MediaKeyAction, QueueSnapshot};
pub use skins::{
    InstalledSkinPackage, SkinManifestFile, clear_skin_uninstalled, list_installed_skin_packages,
    load_skin_package_from_dir, mark_skin_uninstalled, seed_bundled_skins_if_needed,
    skin_package_dir, skin_plugins_dir, validate_safe_skin_css, validate_skin_id,
};
pub use features::{
    FeatureManifestFile, InstalledFeaturePackage, clear_feature_uninstalled, feature_package_dir,
    feature_plugins_dir, list_installed_feature_packages, load_feature_package_from_dir,
    mark_feature_uninstalled, seed_bundled_features_if_needed, validate_feature_id,
};
