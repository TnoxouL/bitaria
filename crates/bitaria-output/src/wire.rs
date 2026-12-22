use bitaria_protocol::{AuthoritativeStreamFormat, HostOperatingState, SampleBitDepth};
use serde::{Deserialize, Serialize};

use crate::error::OutputError;

pub const DEFAULT_CONTROL_PIPE_NAME: &str = r"\\.\pipe\daclock-control-v1";
pub const DEFAULT_SHARED_RING_NAME: &str = r"Local\daclock-pcm-ring-v1";
pub const HOST_IPC_PROTOCOL_VERSION: u32 = 1;
pub const DEFAULT_CLIENT_NAME: &str = "bitaria";
pub const TRANSPORT_STEREO_CHANNELS: u16 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct WireStreamFormat {
    pub sample_rate_hz: u32,
    pub bit_depth: SampleBitDepth,
    pub channels: u16,
}

impl WireStreamFormat {
    pub fn from_authoritative(format: &AuthoritativeStreamFormat) -> Self {
        Self {
            sample_rate_hz: format.sample_rate_hz,
            bit_depth: format.bit_depth,
            channels: TRANSPORT_STEREO_CHANNELS,
        }
    }

    pub fn validate(&self) -> Result<(), OutputError> {
        if self.sample_rate_hz == 0 {
            return Err(OutputError::FrameCodec(
                "wire sample_rate_hz must be non-zero".into(),
            ));
        }
        if self.channels == 0 {
            return Err(OutputError::FrameCodec(
                "wire channels must be non-zero".into(),
            ));
        }
        Ok(())
    }
}

impl From<&AuthoritativeStreamFormat> for WireStreamFormat {
    fn from(value: &AuthoritativeStreamFormat) -> Self {
        Self::from_authoritative(value)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WireOperatingMode {
    SilentBypassBitPerfect,
    SoftLimitedMixing,
    FocusExclusive,
    GamingBypass,
}

impl WireOperatingMode {
    pub fn to_host_operating_state(self) -> HostOperatingState {
        match self {
            Self::SilentBypassBitPerfect => HostOperatingState::SilentBypassBitPerfect,
            Self::SoftLimitedMixing => HostOperatingState::SoftLimitedMixing,
            Self::FocusExclusive => HostOperatingState::FocusExclusive,
            Self::GamingBypass => HostOperatingState::GamingBypass,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WireSignalPathState {
    pub source_format: Option<WireStreamFormat>,
    pub hardware_sample_rate_hz: u32,
    pub integer_downsampled: bool,
    pub operating_mode: WireOperatingMode,
    pub client_connected: bool,
    pub generation: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HostControlErrorPayload {
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum HostControlRequest {
    Hello {
        protocol_version: u32,
        client_name: String,
    },
    ConfigureStream {
        format: WireStreamFormat,
        generation: u64,
    },
    Pause,
    Flush {
        generation: u64,
    },
    GetSignalPath,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum HostControlResponse {
    Ack { protocol_version: u32 },
    SignalPath { state: WireSignalPathState },
    Error { error: HostControlErrorPayload },
}

pub fn encode_control_request_line(request: &HostControlRequest) -> Result<String, OutputError> {
    if let HostControlRequest::ConfigureStream { format, .. } = request {
        format.validate()?;
    }
    let mut line =
        serde_json::to_string(request).map_err(|err| OutputError::FrameCodec(err.to_string()))?;
    line.push('\n');
    Ok(line)
}

pub fn decode_control_request_line(line: &str) -> Result<HostControlRequest, OutputError> {
    let trimmed = line.trim_end_matches(['\r', '\n']);
    if trimmed.is_empty() {
        return Err(OutputError::FrameCodec(
            "empty control request frame".into(),
        ));
    }
    let parsed: HostControlRequest =
        serde_json::from_str(trimmed).map_err(|err| OutputError::FrameCodec(err.to_string()))?;
    if let HostControlRequest::ConfigureStream { ref format, .. } = parsed {
        format.validate()?;
    }
    Ok(parsed)
}

pub fn encode_control_response_line(response: &HostControlResponse) -> Result<String, OutputError> {
    if let HostControlResponse::SignalPath { state } = response
        && let Some(fmt) = &state.source_format
    {
        fmt.validate()?;
    }
    let mut line =
        serde_json::to_string(response).map_err(|err| OutputError::FrameCodec(err.to_string()))?;
    line.push('\n');
    Ok(line)
}

pub fn decode_control_response_line(line: &str) -> Result<HostControlResponse, OutputError> {
    let trimmed = line.trim_end_matches(['\r', '\n']);
    if trimmed.is_empty() {
        return Err(OutputError::FrameCodec(
            "empty control response frame".into(),
        ));
    }
    let parsed: HostControlResponse =
        serde_json::from_str(trimmed).map_err(|err| OutputError::FrameCodec(err.to_string()))?;
    if let HostControlResponse::SignalPath { ref state } = parsed
        && let Some(ref fmt) = state.source_format
    {
        fmt.validate()?;
    }
    Ok(parsed)
}
