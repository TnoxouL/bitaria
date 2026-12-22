mod config;
mod probe;
mod session;

pub use bitaria_protocol::{AuthoritativeStreamFormat, HeaderPair, SampleBitDepth};
pub use config::{DecodeSourceConfig, DecoderError};
pub use session::FfmpegDecodeSession;
