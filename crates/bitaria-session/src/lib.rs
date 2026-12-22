mod controller;
mod engine;
mod error;
mod event;
mod source;
mod stream_cache;
mod track;

pub use bitaria_protocol::{
    AudioQualityTier, AuthoritativeStreamFormat, PlayableItem, PlaybackPhase,
    PlaybackProgressSnapshot, ResolvedAudioStream, SignalPathSnapshot, SourceOriginTag,
};
pub use controller::PlaybackSessionController;
pub use engine::{PRELOAD_WINDOW_MS, PROGRESS_BROADCAST_INTERVAL};
pub use error::SessionError;
pub use event::SessionEvent;
pub use source::{SessionMediaSource, SessionSourceKind};
pub use stream_cache::StreamCacheSpec;
