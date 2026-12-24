use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::dsp::DspSignalSummary;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ContractValidationError {
    #[error("sample rate must be positive, got {0}")]
    InvalidSampleRate(u32),
    #[error("channel count must be positive, got {0}")]
    InvalidChannels(u16),
    #[error("valid bits must be in 1..=32, got {0}")]
    InvalidValidBits(u16),
    #[error("valid bits {valid_bits} exceed container bit depth {container_bits}")]
    ValidBitsExceedContainer {
        valid_bits: u16,
        container_bits: u16,
    },
    #[error("unsupported or excluded audio quality tier: {0}")]
    UnsupportedQualityTier(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SampleBitDepth {
    Pcm16,
    Pcm24,
    Pcm32,
}

impl SampleBitDepth {
    pub fn bits(self) -> u16 {
        match self {
            Self::Pcm16 => 16,
            Self::Pcm24 => 24,
            Self::Pcm32 => 32,
        }
    }

    pub fn from_valid_bits(valid_bits: u16) -> Self {
        if valid_bits <= 16 {
            Self::Pcm16
        } else if valid_bits <= 24 {
            Self::Pcm24
        } else {
            Self::Pcm32
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AudioQualityTier {
    Standard,
    Higher,
    Exhigh,
    Lossless,
    Hires,
    Jyeffect,
    Sky,
    Vivid,
    Dolby,
    Jymaster,
}

impl AudioQualityTier {
    pub fn as_wire_str(self) -> &'static str {
        match self {
            Self::Standard => "standard",
            Self::Higher => "higher",
            Self::Exhigh => "exhigh",
            Self::Lossless => "lossless",
            Self::Hires => "hires",
            Self::Jyeffect => "jyeffect",
            Self::Sky => "sky",
            Self::Vivid => "vivid",
            Self::Dolby => "dolby",
            Self::Jymaster => "jymaster",
        }
    }

    pub fn parse_wire(value: &str) -> Result<Self, ContractValidationError> {
        match value.trim() {
            "standard" => Ok(Self::Standard),
            "higher" => Ok(Self::Higher),
            "exhigh" => Ok(Self::Exhigh),
            "lossless" => Ok(Self::Lossless),
            "hires" => Ok(Self::Hires),
            "jyeffect" => Ok(Self::Jyeffect),
            "sky" => Ok(Self::Sky),
            "vivid" => Ok(Self::Vivid),
            "dolby" => Ok(Self::Dolby),
            "jymaster" => Ok(Self::Jymaster),
            other => Err(ContractValidationError::UnsupportedQualityTier(
                other.to_string(),
            )),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuthoritativeStreamFormat {
    pub sample_rate_hz: u32,
    pub valid_bits: u16,
    pub bit_depth: SampleBitDepth,
    pub channels: u16,
    pub codec_name: String,
    pub duration_ms: Option<u64>,
}

impl AuthoritativeStreamFormat {
    pub fn validate(&self) -> Result<(), ContractValidationError> {
        if self.sample_rate_hz == 0 {
            return Err(ContractValidationError::InvalidSampleRate(0));
        }
        if self.channels == 0 {
            return Err(ContractValidationError::InvalidChannels(0));
        }
        if self.valid_bits == 0 || self.valid_bits > 32 {
            return Err(ContractValidationError::InvalidValidBits(self.valid_bits));
        }
        let container_bits = self.bit_depth.bits();
        if self.valid_bits > container_bits {
            return Err(ContractValidationError::ValidBitsExceedContainer {
                valid_bits: self.valid_bits,
                container_bits,
            });
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HostOperatingState {
    SilentBypassBitPerfect,
    SoftLimitedMixing,
    FocusExclusive,
    GamingBypass,
    OfflineSharedFallback,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum OutputRouteKind {
    ExternalHostBitPerfect,
    ExternalHostRateAdapted { integer_divisor: bool },
    WindowsSharedFallback,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SourceOriginTag {
    OfficialOriginal,
    FreeTrialPreview { start_ms: u64, end_ms: u64 },
    UnblockedThirdPartyReplacement,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignalPathSnapshot {
    pub requested_quality: Option<AudioQualityTier>,
    pub source_origin: SourceOriginTag,
    pub authoritative_format: Option<AuthoritativeStreamFormat>,
    pub hardware_sample_rate_hz: Option<u32>,
    pub output_route: OutputRouteKind,
    pub host_state: HostOperatingState,
    pub external_host_connected: bool,
    pub stream_generation: u64,
    #[serde(default)]
    pub dsp: DspSignalSummary,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub host_diagnostic: Option<String>,
}

impl Default for SignalPathSnapshot {
    fn default() -> Self {
        Self {
            requested_quality: None,
            source_origin: SourceOriginTag::OfficialOriginal,
            authoritative_format: None,
            hardware_sample_rate_hz: None,
            output_route: OutputRouteKind::WindowsSharedFallback,
            host_state: HostOperatingState::OfflineSharedFallback,
            external_host_connected: false,
            stream_generation: 0,
            dsp: DspSignalSummary::default(),
            host_diagnostic: None,
        }
    }
}
