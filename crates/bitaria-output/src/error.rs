use bitaria_protocol::ContractValidationError;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum OutputError {
    #[error("invalid stream format: {0}")]
    InvalidFormat(#[from] ContractValidationError),
    #[error("stream is not configured")]
    StreamNotConfigured,
    #[error("ring capacity must be a non-zero power of two, got {0}")]
    InvalidRingCapacity(u32),
    #[error("invalid shared memory ring: {0}")]
    InvalidSharedRing(String),
    #[error("control frame serialization failed: {0}")]
    FrameCodec(String),
    #[error("external host disconnected: {0}")]
    HostDisconnected(String),
    #[error("unsupported external host protocol version: {0}")]
    UnsupportedProtocolVersion(u32),
    #[error("unexpected external host response: {0}")]
    UnexpectedHostResponse(String),
    #[error("external host error [{code}]: {message}")]
    HostProtocolError { code: String, message: String },
    #[error("timed out waiting for audio ring buffer space")]
    BufferFullTimeout,
    #[error("fallback shared audio sink error: {0}")]
    FallbackSink(String),
}
