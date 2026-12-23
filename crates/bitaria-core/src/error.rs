use bitaria_provider::ProviderHostError;
use bitaria_session::SessionError;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("provider error: {0}")]
    Provider(#[from] ProviderHostError),
    #[error("playback session error: {0}")]
    Session(#[from] SessionError),
    #[error("queue index {index} out of bounds (len={len})")]
    QueueIndexOutOfBounds { index: usize, len: usize },
    #[error("queue is empty")]
    EmptyQueue,
    #[error("invalid local file path: {0}")]
    InvalidPath(String),
    #[error("storage error: {0}")]
    Storage(String),
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
}
