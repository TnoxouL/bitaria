use bitaria_decoder::DecoderError;
use bitaria_ncm::NcmError;
use bitaria_output::OutputError;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SessionError {
    #[error("decoder error: {0}")]
    Decoder(#[from] DecoderError),
    #[error("ncm loopback error: {0}")]
    Ncm(#[from] NcmError),
    #[error("audio output error: {0}")]
    Output(#[from] OutputError),
    #[error("invalid media source: {0}")]
    InvalidSource(String),
    #[error("no active track in playback session")]
    NoActiveTrack,
    #[error("failed to spawn playback session worker: {0}")]
    WorkerSpawn(#[from] std::io::Error),
    #[error("playback session transport worker has shut down")]
    WorkerShutDown,
}

impl SessionError {
    pub fn is_http_forbidden(&self) -> bool {
        matches!(self, Self::Decoder(err) if err.is_http_forbidden())
    }
}
