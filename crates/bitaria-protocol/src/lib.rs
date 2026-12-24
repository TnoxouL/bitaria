pub mod audio;
pub mod catalog;
pub mod dsp;
pub mod jsonrpc;
pub mod playback;

pub use audio::{
    AudioQualityTier, AuthoritativeStreamFormat, ContractValidationError, HostOperatingState,
    OutputRouteKind, SampleBitDepth, SignalPathSnapshot, SourceOriginTag,
};
pub use catalog::{
    AlbumDetail, AlbumSummary, ArtistDetail, ArtistSummary, AuthSessionStatus, CommentFloorPage,
    CommentItem, CommentPage, CommentResourceType, CommentSortOrder, DEFAULT_LEGACY_PROVIDER_ID,
    DisplayTrackItem, HeaderPair, ListenTogetherRoomInfo, ListenTogetherStatus,
    ListenTogetherSyncPlaylist, ListenTogetherUser, LyricBundle, PlaylistDetail, PlaylistSummary,
    ProviderCapabilities, ProviderCapability, ProviderHandshake, QrLoginTicket, QrPollState, ResolvedAudioStream,
    SearchCategory, SearchPage, TrackQualityOption, TrackSummary, format_resource_key,
    parse_resource_key,
};
pub use dsp::{
    AutoEqHeadphoneEntry, AutoEqImportResult, CrossfeedMode, DspConfig, DspPreset,
    DspSignalSummary, PeqBand, PeqFilterType, ReplayGainInfo, ReplayGainMode, ReplayGainScanReport,
    default_10band_peq,
};
pub use jsonrpc::{
    JSONRPC_VERSION, JsonRpcErrorCode, JsonRpcErrorPayload, JsonRpcFrameError, JsonRpcRequest,
    JsonRpcResponse, PROVIDER_PROTOCOL_VERSION, decode_request_line, decode_response_line,
    encode_request_line, encode_response_line,
};
pub use playback::{PlayMode, PlayableItem, PlaybackPhase, PlaybackProgressSnapshot};
