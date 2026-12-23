use serde::{Deserialize, Serialize};

use crate::error::OutputError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AudioBackendKind {
    ExternalHost,
    WindowsWasapiShared,
    LinuxPipeWire,
    LinuxAlsaExclusive,
    MacOsCoreAudioExclusive,
    MacOsCoreAudioShared,
    SilentFallback,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioDeviceDescriptor {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub supported_sample_rates_hz: Vec<u32>,
    pub supports_exclusive: bool,
    pub backend: AudioBackendKind,
}

pub trait AudioDeviceEnumerator: Send + Sync {
    fn list_output_devices(&self) -> Result<Vec<AudioDeviceDescriptor>, OutputError>;
}

#[derive(Debug, Default, Clone, Copy)]
pub struct EmptyDeviceEnumerator;

impl AudioDeviceEnumerator for EmptyDeviceEnumerator {
    fn list_output_devices(&self) -> Result<Vec<AudioDeviceDescriptor>, OutputError> {
        Ok(Vec::new())
    }
}
