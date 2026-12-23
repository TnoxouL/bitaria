use std::ffi::c_void;
use std::mem::size_of;
use std::ptr::{addr_of, null, null_mut};
use std::sync::mpsc::{self, SyncSender};
use std::thread::{self, JoinHandle};

use bitaria_protocol::AuthoritativeStreamFormat;
use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
use windows::Win32::Media::Audio::{
    AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
    AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, IAudioClient, IAudioRenderClient, IMMDevice,
    IMMDeviceEnumerator, MMDeviceEnumerator, WAVE_FORMAT_PCM, WAVEFORMATEX, WAVEFORMATEXTENSIBLE,
    WAVEFORMATEXTENSIBLE_0, eConsole, eRender,
};
use windows::Win32::Media::KernelStreaming::{KSDATAFORMAT_SUBTYPE_PCM, WAVE_FORMAT_EXTENSIBLE};
use windows::Win32::System::Com::{
    CLSCTX, CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
    CoUninitialize,
};
use windows::core::{GUID, HRESULT, IUnknown_Vtbl, Interface};

use crate::device::AudioBackendKind;
use crate::error::OutputError;
use crate::sink::FallbackSharedSink;

const SHARED_STREAM_FLAGS: u32 =
    AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
const _: () = assert!(SHARED_STREAM_FLAGS == 0x8800_0000);

const BUFFER_DURATION_100NS: i64 = 1_000_000;
const SPEAKER_STEREO_MASK: u32 = 0x3;
const OUTPUT_CHANNELS: u16 = 2;
const OUTPUT_BITS_PER_SAMPLE: u16 = 32;

struct ComInitGuard {
    should_uninit: bool,
}

impl ComInitGuard {
    fn init_mta() -> Result<Self, OutputError> {
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        if hr.is_ok() {
            Ok(Self {
                should_uninit: true,
            })
        } else if hr == RPC_E_CHANGED_MODE {
            Ok(Self {
                should_uninit: false,
            })
        } else {
            Err(OutputError::FallbackSink(format!(
                "CoInitializeEx failed: 0x{:08X}",
                hr.0 as u32
            )))
        }
    }
}

impl Drop for ComInitGuard {
    fn drop(&mut self) {
        if self.should_uninit {
            unsafe {
                CoUninitialize();
            }
        }
    }
}

#[repr(C)]
struct RawImmDeviceVtbl {
    base: IUnknown_Vtbl,
    activate: unsafe extern "system" fn(
        *mut c_void,
        *const GUID,
        CLSCTX,
        *const c_void,
        *mut *mut c_void,
    ) -> HRESULT,
}

fn activate_audio_client(endpoint: &IMMDevice) -> Result<IAudioClient, OutputError> {
    let mut raw_client: *mut c_void = null_mut();
    let vtbl = (Interface::vtable(endpoint) as *const _) as *const RawImmDeviceVtbl;
    let hr = unsafe {
        ((*vtbl).activate)(
            Interface::as_raw(endpoint),
            &IAudioClient::IID,
            CLSCTX_ALL,
            null(),
            &mut raw_client,
        )
    };
    hr.ok()
        .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
    if raw_client.is_null() {
        return Err(OutputError::FallbackSink(
            "IMMDevice::Activate returned null IAudioClient".into(),
        ));
    }
    Ok(unsafe { IAudioClient::from_raw(raw_client) })
}

struct ActiveWasapiStream {
    audio_client: IAudioClient,
    render_client: IAudioRenderClient,
    buffer_frames: u32,
    started: bool,
}

impl ActiveWasapiStream {
    fn open(format: &AuthoritativeStreamFormat) -> Result<(Self, u32), OutputError> {
        let enumerator: IMMDeviceEnumerator =
            unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }
                .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
        let endpoint = unsafe { enumerator.GetDefaultAudioEndpoint(eRender, eConsole) }
            .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
        let mut audio_client = activate_audio_client(&endpoint)?;

        let mix_rate_hz = match unsafe { audio_client.GetMixFormat() } {
            Ok(mix_ptr) if !mix_ptr.is_null() => {
                let rate = unsafe { (*mix_ptr).nSamplesPerSec };
                unsafe {
                    CoTaskMemFree(Some(mix_ptr.cast()));
                }
                rate
            }
            _ => format.sample_rate_hz,
        };

        let block_align = OUTPUT_CHANNELS * (OUTPUT_BITS_PER_SAMPLE / 8);
        let avg_bytes_per_sec = format
            .sample_rate_hz
            .checked_mul(u32::from(block_align))
            .ok_or_else(|| OutputError::FallbackSink("sample_rate_hz overflow".into()))?;

        let extensible = WAVEFORMATEXTENSIBLE {
            Format: WAVEFORMATEX {
                wFormatTag: WAVE_FORMAT_EXTENSIBLE as u16,
                nChannels: OUTPUT_CHANNELS,
                nSamplesPerSec: format.sample_rate_hz,
                nAvgBytesPerSec: avg_bytes_per_sec,
                nBlockAlign: block_align,
                wBitsPerSample: OUTPUT_BITS_PER_SAMPLE,
                cbSize: (size_of::<WAVEFORMATEXTENSIBLE>() - size_of::<WAVEFORMATEX>()) as u16,
            },
            Samples: WAVEFORMATEXTENSIBLE_0 {
                wValidBitsPerSample: OUTPUT_BITS_PER_SAMPLE,
            },
            dwChannelMask: SPEAKER_STEREO_MASK,
            SubFormat: KSDATAFORMAT_SUBTYPE_PCM,
        };

        let init_ext = unsafe {
            audio_client.Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                SHARED_STREAM_FLAGS,
                BUFFER_DURATION_100NS,
                0,
                addr_of!(extensible.Format),
                None,
            )
        };

        if init_ext.is_err() {
            audio_client = activate_audio_client(&endpoint)?;
            let basic = WAVEFORMATEX {
                wFormatTag: WAVE_FORMAT_PCM as u16,
                nChannels: OUTPUT_CHANNELS,
                nSamplesPerSec: format.sample_rate_hz,
                nAvgBytesPerSec: avg_bytes_per_sec,
                nBlockAlign: block_align,
                wBitsPerSample: OUTPUT_BITS_PER_SAMPLE,
                cbSize: 0,
            };
            unsafe {
                audio_client.Initialize(
                    AUDCLNT_SHAREMODE_SHARED,
                    SHARED_STREAM_FLAGS,
                    BUFFER_DURATION_100NS,
                    0,
                    addr_of!(basic),
                    None,
                )
            }
            .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
        }

        let buffer_frames = unsafe { audio_client.GetBufferSize() }
            .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
        let render_client: IAudioRenderClient = unsafe { audio_client.GetService() }
            .map_err(|err| OutputError::FallbackSink(err.to_string()))?;

        Ok((
            Self {
                audio_client,
                render_client,
                buffer_frames,
                started: false,
            },
            mix_rate_hz,
        ))
    }

    fn write_pcm(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        if samples.is_empty() {
            return Ok(0);
        }
        let ch = usize::from(OUTPUT_CHANNELS);
        let input_frames = samples.len() / ch;
        if input_frames == 0 {
            return Ok(0);
        }

        let padding = unsafe { self.audio_client.GetCurrentPadding() }
            .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
        let available_frames = self.buffer_frames.saturating_sub(padding) as usize;
        let frames_to_write = input_frames.min(available_frames);
        if frames_to_write == 0 {
            if !self.started {
                unsafe { self.audio_client.Start() }
                    .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
                self.started = true;
            }
            return Ok(0);
        }

        let dst_bytes = unsafe { self.render_client.GetBuffer(frames_to_write as u32) }
            .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
        if dst_bytes.is_null() || !(dst_bytes as usize).is_multiple_of(std::mem::align_of::<i32>())
        {
            let _ = unsafe { self.render_client.ReleaseBuffer(0, 0) };
            return Err(OutputError::FallbackSink(
                "WASAPI GetBuffer returned null or unaligned PCM pointer".into(),
            ));
        }
        let sample_count = frames_to_write * ch;
        let dst_samples =
            unsafe { std::slice::from_raw_parts_mut(dst_bytes.cast::<i32>(), sample_count) };
        dst_samples.copy_from_slice(&samples[..sample_count]);

        unsafe { self.render_client.ReleaseBuffer(frames_to_write as u32, 0) }
            .map_err(|err| OutputError::FallbackSink(err.to_string()))?;

        if !self.started {
            unsafe { self.audio_client.Start() }
                .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
            self.started = true;
        }

        Ok(sample_count)
    }

    fn pause(&mut self) -> Result<(), OutputError> {
        if self.started {
            unsafe { self.audio_client.Stop() }
                .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
            self.started = false;
        }
        Ok(())
    }

    fn flush(&mut self) -> Result<(), OutputError> {
        if self.started {
            unsafe { self.audio_client.Stop() }
                .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
            self.started = false;
        }
        unsafe { self.audio_client.Reset() }
            .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
        Ok(())
    }
}

impl Drop for ActiveWasapiStream {
    fn drop(&mut self) {
        if self.started {
            unsafe {
                let _ = self.audio_client.Stop();
            }
        }
    }
}

enum WasapiWorkerCommand {
    Configure {
        format: AuthoritativeStreamFormat,
        reply: SyncSender<Result<u32, OutputError>>,
    },
    Write {
        samples: Vec<i32>,
        reply: SyncSender<Result<usize, OutputError>>,
    },
    Pause {
        reply: SyncSender<Result<(), OutputError>>,
    },
    Flush {
        reply: SyncSender<Result<(), OutputError>>,
    },
    Shutdown,
}

fn run_wasapi_worker(rx: mpsc::Receiver<WasapiWorkerCommand>) {
    let com_guard = ComInitGuard::init_mta();
    let mut active_stream: Option<ActiveWasapiStream> = None;

    while let Ok(cmd) = rx.recv() {
        if let Err(ref com_err) = com_guard {
            let msg = com_err.to_string();
            match cmd {
                WasapiWorkerCommand::Configure { reply, .. } => {
                    let _ = reply.send(Err(OutputError::FallbackSink(msg)));
                }
                WasapiWorkerCommand::Write { reply, .. } => {
                    let _ = reply.send(Err(OutputError::FallbackSink(msg)));
                }
                WasapiWorkerCommand::Pause { reply } | WasapiWorkerCommand::Flush { reply } => {
                    let _ = reply.send(Err(OutputError::FallbackSink(msg)));
                }
                WasapiWorkerCommand::Shutdown => break,
            }
            continue;
        }

        match cmd {
            WasapiWorkerCommand::Configure { format, reply } => {
                active_stream = None;
                let res = ActiveWasapiStream::open(&format).map(|(stream, mix_rate)| {
                    active_stream = Some(stream);
                    mix_rate
                });
                let _ = reply.send(res);
            }
            WasapiWorkerCommand::Write { samples, reply } => {
                let res = match active_stream.as_mut() {
                    Some(stream) => stream.write_pcm(&samples),
                    None => Err(OutputError::StreamNotConfigured),
                };
                let _ = reply.send(res);
            }
            WasapiWorkerCommand::Pause { reply } => {
                let res = match active_stream.as_mut() {
                    Some(stream) => stream.pause(),
                    None => Ok(()),
                };
                let _ = reply.send(res);
            }
            WasapiWorkerCommand::Flush { reply } => {
                let res = match active_stream.as_mut() {
                    Some(stream) => stream.flush(),
                    None => Ok(()),
                };
                let _ = reply.send(res);
            }
            WasapiWorkerCommand::Shutdown => break,
        }
    }
}

#[derive(Default)]
pub struct WindowsWasapiSharedFallbackSink {
    tx: Option<SyncSender<WasapiWorkerCommand>>,
    worker: Option<JoinHandle<()>>,
    hardware_rate_hz: Option<u32>,
}

impl WindowsWasapiSharedFallbackSink {
    pub fn new() -> Self {
        Self::default()
    }

    fn ensure_worker(&mut self) -> Result<&SyncSender<WasapiWorkerCommand>, OutputError> {
        if self.tx.is_none() {
            let (tx, rx) = mpsc::sync_channel(4);
            let handle = thread::Builder::new()
                .name("bitaria-wasapi-shared".into())
                .spawn(move || run_wasapi_worker(rx))
                .map_err(|err| OutputError::FallbackSink(err.to_string()))?;
            self.tx = Some(tx);
            self.worker = Some(handle);
        }
        self.tx
            .as_ref()
            .ok_or_else(|| OutputError::FallbackSink("WASAPI worker unavailable".into()))
    }
}

impl FallbackSharedSink for WindowsWasapiSharedFallbackSink {
    fn configure_stream(&mut self, format: &AuthoritativeStreamFormat) -> Result<(), OutputError> {
        format.validate()?;
        let tx = self.ensure_worker()?.clone();
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        tx.send(WasapiWorkerCommand::Configure {
            format: format.clone(),
            reply: reply_tx,
        })
        .map_err(|_| OutputError::FallbackSink("WASAPI worker stopped".into()))?;
        let mix_rate = reply_rx
            .recv()
            .map_err(|_| OutputError::FallbackSink("WASAPI worker disconnected".into()))??;
        self.hardware_rate_hz = Some(mix_rate);
        Ok(())
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        if self.hardware_rate_hz.is_none() {
            return Err(OutputError::StreamNotConfigured);
        }
        if samples.is_empty() {
            return Ok(0);
        }
        let tx = self.ensure_worker()?.clone();
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        tx.send(WasapiWorkerCommand::Write {
            samples: samples.to_vec(),
            reply: reply_tx,
        })
        .map_err(|_| OutputError::FallbackSink("WASAPI worker stopped".into()))?;
        reply_rx
            .recv()
            .map_err(|_| OutputError::FallbackSink("WASAPI worker disconnected".into()))?
    }

    fn pause(&mut self) -> Result<(), OutputError> {
        let Some(ref tx) = self.tx else {
            return Ok(());
        };
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        tx.send(WasapiWorkerCommand::Pause { reply: reply_tx })
            .map_err(|_| OutputError::FallbackSink("WASAPI worker stopped".into()))?;
        reply_rx
            .recv()
            .map_err(|_| OutputError::FallbackSink("WASAPI worker disconnected".into()))?
    }

    fn flush(&mut self) -> Result<(), OutputError> {
        let Some(ref tx) = self.tx else {
            return Ok(());
        };
        let (reply_tx, reply_rx) = mpsc::sync_channel(1);
        tx.send(WasapiWorkerCommand::Flush { reply: reply_tx })
            .map_err(|_| OutputError::FallbackSink("WASAPI worker stopped".into()))?;
        reply_rx
            .recv()
            .map_err(|_| OutputError::FallbackSink("WASAPI worker disconnected".into()))?
    }

    fn hardware_sample_rate_hz(&self) -> Option<u32> {
        self.hardware_rate_hz
    }

    fn backend_kind(&self) -> AudioBackendKind {
        AudioBackendKind::WindowsWasapiShared
    }
}

impl Drop for WindowsWasapiSharedFallbackSink {
    fn drop(&mut self) {
        if let Some(tx) = self.tx.take() {
            let _ = tx.send(WasapiWorkerCommand::Shutdown);
        }
        if let Some(handle) = self.worker.take() {
            let _ = handle.join();
        }
    }
}
