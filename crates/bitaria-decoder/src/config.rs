use std::ffi::OsString;
use std::path::{Path, PathBuf};

use bitaria_protocol::{ContractValidationError, HeaderPair, ResolvedAudioStream};
use thiserror::Error;

#[derive(Debug, PartialEq, Eq, Error)]
pub enum DecoderError {
    #[error("invalid decoder source configuration: {0}")]
    InvalidConfig(String),
    #[error("ffmpeg executable not found: {0}")]
    FfmpegNotFound(String),
    #[error("failed to spawn ffmpeg process: {0}")]
    SpawnFailed(String),
    #[error("failed to probe authoritative WAV stream header: {0}")]
    HeaderProbeFailed(String),
    #[error("upstream audio stream returned HTTP 403 Forbidden")]
    HttpForbidden,
    #[error("upstream audio stream I/O error: {0}")]
    UpstreamIo(String),
    #[error("ffmpeg exited with status {exit_code:?}: {stderr_tail}")]
    ProcessFailed {
        exit_code: Option<i32>,
        stderr_tail: String,
    },
    #[error("authoritative format violated protocol contract: {0}")]
    ContractViolation(#[from] ContractValidationError),
}

impl DecoderError {
    pub fn is_http_forbidden(&self) -> bool {
        matches!(self, Self::HttpForbidden)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodeSourceConfig {
    pub target: String,
    pub seek_position_ms: Option<u64>,
    pub headers: Vec<HeaderPair>,
    pub ffmpeg_bin: Option<PathBuf>,
}

impl DecodeSourceConfig {
    pub fn new(target: impl Into<String>) -> Self {
        Self {
            target: target.into(),
            seek_position_ms: None,
            headers: Vec::new(),
            ffmpeg_bin: None,
        }
    }

    pub fn from_path(path: impl AsRef<Path>) -> Self {
        Self::new(path.as_ref().to_string_lossy().into_owned())
    }

    pub fn from_resolved_stream(stream: &ResolvedAudioStream) -> Self {
        Self {
            target: stream.url.clone(),
            seek_position_ms: None,
            headers: stream.headers.clone(),
            ffmpeg_bin: None,
        }
    }

    pub fn with_seek_position_ms(mut self, seek_position_ms: Option<u64>) -> Self {
        self.seek_position_ms = seek_position_ms;
        self
    }

    pub fn with_headers(mut self, headers: Vec<HeaderPair>) -> Self {
        self.headers = headers;
        self
    }

    pub fn with_ffmpeg_bin(mut self, ffmpeg_bin: impl Into<PathBuf>) -> Self {
        self.ffmpeg_bin = Some(ffmpeg_bin.into());
        self
    }

    pub(crate) fn resolve_ffmpeg_program(&self) -> PathBuf {
        if let Some(custom) = &self.ffmpeg_bin {
            return custom.clone();
        }
        if let Ok(exe_path) = std::env::current_exe()
            && let Some(exe_dir) = exe_path.parent()
        {
            let candidates = if cfg!(windows) {
                ["ffmpeg.exe", "ffmpeg"]
            } else {
                ["ffmpeg", "ffmpeg.exe"]
            };
            for name in candidates {
                let candidate = exe_dir.join(name);
                if candidate.is_file() {
                    return candidate;
                }
            }
        }
        PathBuf::from("ffmpeg")
    }

    pub(crate) fn build_ffmpeg_args(
        &self,
        downmix_stereo: bool,
    ) -> Result<Vec<OsString>, DecoderError> {
        let trimmed_target = self.target.trim();
        if trimmed_target.is_empty() {
            return Err(DecoderError::InvalidConfig(
                "decode target must not be empty".to_string(),
            ));
        }

        let mut args = vec![OsString::from("-nostdin"), OsString::from("-hide_banner")];

        if is_http_url(trimmed_target) {
            if !self.headers.is_empty() {
                let joined_headers = format_http_headers(&self.headers)?;
                args.push(OsString::from("-headers"));
                args.push(OsString::from(joined_headers));
            }
            if !is_loopback_http_url(trimmed_target) {
                args.extend([
                    OsString::from("-reconnect"),
                    OsString::from("1"),
                    OsString::from("-reconnect_streamed"),
                    OsString::from("1"),
                    OsString::from("-reconnect_on_network_error"),
                    OsString::from("1"),
                    OsString::from("-reconnect_delay_max"),
                    OsString::from("5"),
                ]);
            }
            args.extend([OsString::from("-rw_timeout"), OsString::from("10000000")]);
        }

        if let Some(seek_ms) = self.seek_position_ms
            && seek_ms > 0
        {
            args.push(OsString::from("-ss"));
            args.push(OsString::from(format!(
                "{}.{:03}",
                seek_ms / 1000,
                seek_ms % 1000
            )));
        }

        args.extend([
            OsString::from("-i"),
            OsString::from(trimmed_target),
            OsString::from("-vn"),
            OsString::from("-sn"),
            OsString::from("-dn"),
            OsString::from("-map"),
            OsString::from("0:a:0"),
        ]);

        if downmix_stereo {
            args.extend([OsString::from("-ac"), OsString::from("2")]);
        }

        args.extend([
            OsString::from("-c:a"),
            OsString::from("pcm_s32le"),
            OsString::from("-f"),
            OsString::from("wav"),
            OsString::from("pipe:1"),
        ]);
        args.shrink_to_fit();
        Ok(args)
    }
}

fn is_http_url(target: &str) -> bool {
    let lower_prefix: String = target
        .chars()
        .take(8)
        .collect::<String>()
        .to_ascii_lowercase();
    lower_prefix.starts_with("http://") || lower_prefix.starts_with("https://")
}

fn is_loopback_http_url(target: &str) -> bool {
    let lower = target.to_ascii_lowercase();
    let Some(after_scheme) = lower
        .strip_prefix("http://")
        .or_else(|| lower.strip_prefix("https://"))
    else {
        return false;
    };
    let authority = after_scheme.split(['/', '?', '#']).next().unwrap_or("");
    let host_port = authority
        .rsplit_once('@')
        .map_or(authority, |(_, right)| right);
    let host = if let Some(bracketed) = host_port.strip_prefix('[') {
        bracketed.split(']').next().unwrap_or("")
    } else {
        host_port.split(':').next().unwrap_or("")
    };
    matches!(host, "127.0.0.1" | "localhost" | "::1")
}

fn format_http_headers(headers: &[HeaderPair]) -> Result<String, DecoderError> {
    let mut formatted = String::new();
    for pair in headers {
        let name = pair.name.trim();
        let value = pair.value.trim();
        if name.is_empty() || name.contains(['\r', '\n', ':']) || value.contains(['\r', '\n']) {
            return Err(DecoderError::InvalidConfig(format!(
                "invalid HTTP header pair for name '{name}'"
            )));
        }
        formatted.push_str(name);
        formatted.push_str(": ");
        formatted.push_str(value);
        formatted.push_str("\r\n");
    }
    Ok(formatted)
}
