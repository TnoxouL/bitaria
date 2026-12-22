pub mod catalog_ext;
pub mod config;
pub mod core;
pub mod error;
pub mod queue;

pub use bitaria_protocol::{
    AlbumDetail, AlbumSummary, ArtistDetail, ArtistSummary, AudioQualityTier, AuthSessionStatus,
    AuthoritativeStreamFormat, CommentFloorPage, CommentItem, CommentPage, CommentResourceType,
    CommentSortOrder, HostOperatingState, LyricBundle, OutputRouteKind, PlayableItem,
    PlaybackPhase, PlaybackProgressSnapshot, PlaylistDetail, PlaylistSummary, ProviderCapability,
    ProviderHandshake, QrLoginTicket, QrPollState, ResolvedAudioStream, SampleBitDepth,
    SearchCategory, SearchPage, SignalPathSnapshot, SourceOriginTag, TrackQualityOption,
    TrackSummary,
};
pub use bitaria_provider::{
    CredentialVault, MemoryCredentialVault, NETEASE_PROVIDER_ID, PlatformCredentialVault,
    ProviderLaunchConfig,
};
pub use config::{
    CoreConfig, DEFAULT_PROVIDER_TIMEOUT_SECS, DEFAULT_URL_EXPIRY_MARGIN_MS, PlaybackSettings,
    resolve_default_sidecar_launch,
};
pub use core::BitAriaCore;
pub use error::CoreError;
pub use queue::{CoreEvent, QueueSnapshot};
