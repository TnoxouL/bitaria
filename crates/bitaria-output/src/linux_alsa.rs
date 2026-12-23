use std::ffi::CString;

use alsa::pcm::{Access, Format, HwParams, PCM};
use alsa::{Direction, ValueOr};
use bitaria_protocol::AuthoritativeStreamFormat;

use crate::device::{AudioBackendKind, AudioDeviceDescriptor, AudioDeviceEnumerator};
use crate::error::OutputError;
use crate::sink::FallbackSharedSink;

const OUTPUT_CHANNELS: u32 = 2;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum LinuxOutputPreference {
    #[default]
    AutoPipeWireShared,
    AlsaHardwareExclusive {
        device_name: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NegotiatedSampleFormat {
    S32Le,
    S243Le,
    S24Le,
    S16Le,
}

impl NegotiatedSampleFormat {
    fn to_alsa(self) -> Format {
        match self {
            Self::S32Le => Format::s32(),
            Self::S243Le => Format::S243LE,
            Self::S24Le => Format::s24(),
            Self::S16Le => Format::s16(),
        }
    }
}

pub fn pack_i32_to_s24_3le(samples: &[i32], out: &mut Vec<u8>) {
    out.clear();
    out.reserve(samples.len() * 3);
    for &sample in samples {
        let bytes = sample.to_le_bytes();
        out.extend_from_slice(&bytes[1..4]);
    }
}

pub fn pack_i32_to_s24_le(samples: &[i32], out: &mut Vec<i32>) {
    out.clear();
    out.reserve(samples.len());
    for &sample in samples {
        out.push(sample >> 8);
    }
}

pub fn pack_i32_to_s16_le(samples: &[i32], out: &mut Vec<i16>) {
    out.clear();
    out.reserve(samples.len());
    for &sample in samples {
        out.push((sample >> 16) as i16);
    }
}

fn classify_alsa_errno(err: &alsa::Error) -> &'static str {
    match err.errno() {
        libc::EBUSY => "audio device busy (EBUSY)",
        libc::EINVAL => "unsupported hardware sample rate or format (EINVAL)",
        libc::ENOENT | libc::ENODEV => "audio device unavailable or disconnected (ENODEV)",
        _ => "ALSA device open or parameter negotiation failed",
    }
}

struct ActiveAlsaStream {
    pcm: PCM,
    format: NegotiatedSampleFormat,
    actual_rate_hz: u32,
    backend: AudioBackendKind,
    scratch_bytes: Vec<u8>,
    scratch_i32: Vec<i32>,
    scratch_i16: Vec<i16>,
}

impl ActiveAlsaStream {
    fn open(
        device_name: &str,
        format: &AuthoritativeStreamFormat,
        require_exact_rate: bool,
        backend: AudioBackendKind,
    ) -> Result<Self, String> {
        let pcm = PCM::new(device_name, Direction::Playback, false)
            .map_err(|err| format!("{device_name}: {} ({err})", classify_alsa_errno(&err)))?;

        let candidates = [
            NegotiatedSampleFormat::S32Le,
            NegotiatedSampleFormat::S243Le,
            NegotiatedSampleFormat::S24Le,
            NegotiatedSampleFormat::S16Le,
        ];

        let mut negotiated: Option<(NegotiatedSampleFormat, u32)> = None;
        let mut last_err = String::new();

        for candidate in candidates {
            let hwp = match HwParams::any(&pcm) {
                Ok(h) => h,
                Err(err) => {
                    last_err = format!("HwParams::any failed: {err}");
                    continue;
                }
            };
            if let Err(err) = hwp.set_access(Access::RWInterleaved) {
                last_err = format!("set_access failed: {err}");
                continue;
            }
            if let Err(err) = hwp.set_channels(OUTPUT_CHANNELS) {
                last_err = format!("set_channels failed: {err}");
                continue;
            }
            if let Err(err) = hwp.set_format(candidate.to_alsa()) {
                last_err = format!("set_format({candidate:?}) failed: {err}");
                continue;
            }
            if let Err(err) = hwp.set_rate(format.sample_rate_hz, ValueOr::Nearest) {
                last_err = format!("set_rate({}) failed: {err}", format.sample_rate_hz);
                continue;
            }
            let actual_rate = match hwp.get_rate() {
                Ok(r) => r,
                Err(err) => {
                    last_err = format!("get_rate failed: {err}");
                    continue;
                }
            };
            if require_exact_rate && actual_rate != format.sample_rate_hz {
                last_err = format!(
                    "hardware rate mismatch: requested {} Hz, got {} Hz",
                    format.sample_rate_hz, actual_rate
                );
                continue;
            }
            if let Err(err) = pcm.hw_params(&hwp) {
                last_err = format!(
                    "hw_params commit failed: {} ({err})",
                    classify_alsa_errno(&err)
                );
                continue;
            }
            negotiated = Some((candidate, actual_rate));
            break;
        }

        let Some((negotiated_fmt, actual_rate_hz)) = negotiated else {
            return Err(format!("{device_name}: {last_err}"));
        };

        pcm.prepare()
            .map_err(|err| format!("{device_name}: prepare failed ({err})"))?;

        Ok(Self {
            pcm,
            format: negotiated_fmt,
            actual_rate_hz,
            backend,
            scratch_bytes: Vec::new(),
            scratch_i32: Vec::new(),
            scratch_i16: Vec::new(),
        })
    }

    fn write_interleaved(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        let ch = OUTPUT_CHANNELS as usize;
        let frames = samples.len() / ch;
        if frames == 0 {
            return Ok(0);
        }
        let aligned = &samples[..frames * ch];

        let res = match self.format {
            NegotiatedSampleFormat::S32Le => {
                let io = self
                    .pcm
                    .io_i32()
                    .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
                io.writei(aligned)
            }
            NegotiatedSampleFormat::S243Le => {
                pack_i32_to_s24_3le(aligned, &mut self.scratch_bytes);
                let io = self.pcm.io_bytes();
                io.writei(&self.scratch_bytes)
            }
            NegotiatedSampleFormat::S24Le => {
                pack_i32_to_s24_le(aligned, &mut self.scratch_i32);
                let io = self
                    .pcm
                    .io_i32()
                    .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
                io.writei(&self.scratch_i32)
            }
            NegotiatedSampleFormat::S16Le => {
                pack_i32_to_s16_le(aligned, &mut self.scratch_i16);
                let io = self
                    .pcm
                    .io_i16()
                    .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
                io.writei(&self.scratch_i16)
            }
        };

        match res {
            Ok(written_frames) => Ok(written_frames * ch),
            Err(err) if err.errno() == libc::EPIPE || err.errno() == libc::ESTRPIPE => {
                self.pcm
                    .try_recover(err, true)
                    .map_err(|rec| OutputError::FallbackSink(rec.to_string()))?;
                Ok(0)
            }
            Err(err) => Err(OutputError::FallbackSink(err.to_string())),
        }
    }

    fn pause(&mut self) -> Result<(), OutputError> {
        let _ = self.pcm.drop();
        let _ = self.pcm.prepare();
        Ok(())
    }

    fn flush(&mut self) -> Result<(), OutputError> {
        let _ = self.pcm.drop();
        let _ = self.pcm.prepare();
        Ok(())
    }
}

#[derive(Debug, Default, Clone, Copy)]
pub struct LinuxAlsaDeviceEnumerator;

impl AudioDeviceEnumerator for LinuxAlsaDeviceEnumerator {
    fn list_output_devices(&self) -> Result<Vec<AudioDeviceDescriptor>, OutputError> {
        let mut devices = vec![
            AudioDeviceDescriptor {
                id: "pipewire".to_string(),
                name: "PipeWire Default Output".to_string(),
                is_default: true,
                supported_sample_rates_hz: vec![44_100, 48_000, 88_200, 96_000, 176_400, 192_000],
                supports_exclusive: false,
                backend: AudioBackendKind::LinuxPipeWire,
            },
            AudioDeviceDescriptor {
                id: "default".to_string(),
                name: "ALSA Default Output".to_string(),
                is_default: false,
                supported_sample_rates_hz: vec![44_100, 48_000, 96_000],
                supports_exclusive: false,
                backend: AudioBackendKind::LinuxPipeWire,
            },
        ];

        let pcm_hint = CString::new("pcm").ok();
        if let Some(hint_name) = pcm_hint
            && let Ok(iter) = alsa::device_name::HintIter::new(None, &hint_name)
        {
            for hint in iter {
                let Some(name) = hint.name else {
                    continue;
                };
                if !name.starts_with("hw:") {
                    continue;
                }
                if matches!(hint.direction, Some(Direction::Capture)) {
                    continue;
                }
                let display = hint
                    .desc
                    .as_deref()
                    .and_then(|d| d.lines().next())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| name.clone());
                devices.push(AudioDeviceDescriptor {
                    id: name,
                    name: display,
                    is_default: false,
                    supported_sample_rates_hz: vec![44_100, 48_000, 88_200, 96_000, 192_000],
                    supports_exclusive: true,
                    backend: AudioBackendKind::LinuxAlsaExclusive,
                });
            }
        }

        Ok(devices)
    }
}

pub struct LinuxNativeSharedSink {
    preference: LinuxOutputPreference,
    stream: Option<ActiveAlsaStream>,
    configured_rate_hz: Option<u32>,
    active_backend: AudioBackendKind,
    last_fallback_reason: Option<String>,
}

impl Default for LinuxNativeSharedSink {
    fn default() -> Self {
        Self::new(LinuxOutputPreference::AutoPipeWireShared)
    }
}

impl LinuxNativeSharedSink {
    pub fn new(preference: LinuxOutputPreference) -> Self {
        Self {
            preference,
            stream: None,
            configured_rate_hz: None,
            active_backend: AudioBackendKind::SilentFallback,
            last_fallback_reason: None,
        }
    }

    pub fn set_preference(&mut self, preference: LinuxOutputPreference) {
        self.preference = preference;
    }

    pub fn last_fallback_reason(&self) -> Option<&str> {
        self.last_fallback_reason.as_deref()
    }
}

impl FallbackSharedSink for LinuxNativeSharedSink {
    fn configure_stream(&mut self, format: &AuthoritativeStreamFormat) -> Result<(), OutputError> {
        format.validate()?;
        self.stream = None;
        self.last_fallback_reason = None;

        if let LinuxOutputPreference::AlsaHardwareExclusive { ref device_name } = self.preference {
            match ActiveAlsaStream::open(
                device_name,
                format,
                true,
                AudioBackendKind::LinuxAlsaExclusive,
            ) {
                Ok(stream) => {
                    self.configured_rate_hz = Some(stream.actual_rate_hz);
                    self.active_backend = stream.backend;
                    self.stream = Some(stream);
                    return Ok(());
                }
                Err(reason) => {
                    self.last_fallback_reason = Some(reason);
                }
            }
        }

        for device in ["pipewire", "default"] {
            if let Ok(stream) =
                ActiveAlsaStream::open(device, format, false, AudioBackendKind::LinuxPipeWire)
            {
                self.configured_rate_hz = Some(stream.actual_rate_hz);
                self.active_backend = stream.backend;
                self.stream = Some(stream);
                return Ok(());
            }
        }

        self.configured_rate_hz = Some(format.sample_rate_hz);
        self.active_backend = AudioBackendKind::SilentFallback;
        if self.last_fallback_reason.is_none() {
            self.last_fallback_reason =
                Some("no active PipeWire or ALSA playback device available".to_string());
        }
        Ok(())
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        if self.configured_rate_hz.is_none() {
            return Err(OutputError::StreamNotConfigured);
        }
        if let Some(ref mut stream) = self.stream {
            return stream.write_interleaved(samples);
        }
        Ok(samples.len())
    }

    fn pause(&mut self) -> Result<(), OutputError> {
        if let Some(ref mut stream) = self.stream {
            stream.pause()?;
        }
        Ok(())
    }

    fn flush(&mut self) -> Result<(), OutputError> {
        if let Some(ref mut stream) = self.stream {
            stream.flush()?;
        }
        Ok(())
    }

    fn hardware_sample_rate_hz(&self) -> Option<u32> {
        self.configured_rate_hz
    }

    fn backend_kind(&self) -> AudioBackendKind {
        self.active_backend
    }
}
