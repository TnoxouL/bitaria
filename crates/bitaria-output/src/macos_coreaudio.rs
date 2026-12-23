use std::collections::VecDeque;
use std::ffi::{CStr, c_char, c_void};
use std::mem::size_of;
use std::ptr::null;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use bitaria_protocol::AuthoritativeStreamFormat;
use coreaudio_sys::{
    AudioBufferList, AudioDeviceCreateIOProcID, AudioDeviceDestroyIOProcID, AudioDeviceID,
    AudioDeviceIOProcID, AudioDeviceStart, AudioDeviceStop, AudioObjectGetPropertyData,
    AudioObjectGetPropertyDataSize, AudioObjectPropertyAddress, AudioObjectSetPropertyData,
    AudioTimeStamp, AudioValueRange, CFIndex, CFRelease, CFStringGetCString, CFStringRef, OSStatus,
    kAudioDevicePropertyAvailableNominalSampleRates, kAudioDevicePropertyHogMode,
    kAudioDevicePropertyNominalSampleRate, kAudioDevicePropertyStreamConfiguration,
    kAudioHardwarePropertyDefaultOutputDevice, kAudioHardwarePropertyDevices,
    kAudioObjectPropertyName, kAudioObjectPropertyScopeGlobal, kAudioObjectPropertyScopeOutput,
    kAudioObjectSystemObject, kCFStringEncodingUTF8,
};

use crate::device::{AudioBackendKind, AudioDeviceDescriptor, AudioDeviceEnumerator};
use crate::error::OutputError;
use crate::sink::FallbackSharedSink;

const OUTPUT_CHANNELS: usize = 2;
const STANDARD_RATES: &[u32] = &[
    44_100, 48_000, 88_200, 96_000, 176_400, 192_000, 352_800, 384_000,
];
const MAX_RING_SAMPLES: usize = 192_000 * 2;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub enum MacOsOutputPreference {
    #[default]
    AutoShared,
    CoreAudioHogExclusive {
        device_id: Option<u32>,
    },
}

const AUDIO_OBJECT_PROPERTY_ELEMENT_MAIN: u32 = 0;

fn prop_addr(selector: u32, scope: u32) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress {
        mSelector: selector,
        mScope: scope,
        mElement: AUDIO_OBJECT_PROPERTY_ELEMENT_MAIN,
    }
}

fn get_default_output_device() -> Result<AudioDeviceID, String> {
    let addr = prop_addr(
        kAudioHardwarePropertyDefaultOutputDevice,
        kAudioObjectPropertyScopeGlobal,
    );
    let mut device_id: AudioDeviceID = 0;
    let mut size = size_of::<AudioDeviceID>() as u32;
    let status = unsafe {
        AudioObjectGetPropertyData(
            kAudioObjectSystemObject,
            &addr,
            0,
            null(),
            &mut size,
            (&mut device_id as *mut AudioDeviceID).cast::<c_void>(),
        )
    };
    if status != 0 || device_id == 0 {
        return Err(format!(
            "failed to query default CoreAudio output device (status={status})"
        ));
    }
    Ok(device_id)
}

fn device_has_output_channels(device_id: AudioDeviceID) -> bool {
    let addr = prop_addr(
        kAudioDevicePropertyStreamConfiguration,
        kAudioObjectPropertyScopeOutput,
    );
    let mut size: u32 = 0;
    let status = unsafe { AudioObjectGetPropertyDataSize(device_id, &addr, 0, null(), &mut size) };
    if status != 0 || size < size_of::<AudioBufferList>() as u32 {
        return false;
    }
    let mut raw = vec![0_u8; size as usize];
    let status = unsafe {
        AudioObjectGetPropertyData(
            device_id,
            &addr,
            0,
            null(),
            &mut size,
            raw.as_mut_ptr().cast::<c_void>(),
        )
    };
    if status != 0 {
        return false;
    }
    let list = unsafe { &*(raw.as_ptr().cast::<AudioBufferList>()) };
    if list.mNumberBuffers == 0 {
        return false;
    }
    let buffers =
        unsafe { std::slice::from_raw_parts(list.mBuffers.as_ptr(), list.mNumberBuffers as usize) };
    buffers.iter().any(|b| b.mNumberChannels > 0)
}

fn get_device_name(device_id: AudioDeviceID) -> String {
    let addr = prop_addr(kAudioObjectPropertyName, kAudioObjectPropertyScopeGlobal);
    let mut name_ref: CFStringRef = null();
    let mut size = size_of::<CFStringRef>() as u32;
    let status = unsafe {
        AudioObjectGetPropertyData(
            device_id,
            &addr,
            0,
            null(),
            &mut size,
            (&mut name_ref as *mut CFStringRef).cast::<c_void>(),
        )
    };
    if status != 0 || name_ref.is_null() {
        return format!("CoreAudio Device #{device_id}");
    }
    let mut buf = [0 as c_char; 256];
    let ok = unsafe {
        CFStringGetCString(
            name_ref,
            buf.as_mut_ptr(),
            buf.len() as CFIndex,
            kCFStringEncodingUTF8,
        )
    };
    unsafe {
        CFRelease(name_ref.cast::<c_void>());
    }
    if ok != 0 {
        unsafe { CStr::from_ptr(buf.as_ptr()) }
            .to_string_lossy()
            .into_owned()
    } else {
        format!("CoreAudio Device #{device_id}")
    }
}

fn get_available_sample_rates(device_id: AudioDeviceID) -> Vec<u32> {
    let addr = prop_addr(
        kAudioDevicePropertyAvailableNominalSampleRates,
        kAudioObjectPropertyScopeGlobal,
    );
    let mut size: u32 = 0;
    let status = unsafe { AudioObjectGetPropertyDataSize(device_id, &addr, 0, null(), &mut size) };
    if status != 0 || size == 0 {
        return vec![44_100, 48_000];
    }
    let count = size as usize / size_of::<AudioValueRange>();
    let mut ranges = vec![
        AudioValueRange {
            mMinimum: 0.0,
            mMaximum: 0.0,
        };
        count
    ];
    let status = unsafe {
        AudioObjectGetPropertyData(
            device_id,
            &addr,
            0,
            null(),
            &mut size,
            ranges.as_mut_ptr().cast::<c_void>(),
        )
    };
    if status != 0 {
        return vec![44_100, 48_000];
    }

    let mut rates = Vec::new();
    for range in ranges {
        if (range.mMaximum - range.mMinimum).abs() < 1.0 {
            let hz = range.mMinimum.round() as u32;
            if hz > 0 && !rates.contains(&hz) {
                rates.push(hz);
            }
        } else {
            for &std_hz in STANDARD_RATES {
                let f = f64::from(std_hz);
                if f >= range.mMinimum && f <= range.mMaximum && !rates.contains(&std_hz) {
                    rates.push(std_hz);
                }
            }
        }
    }
    rates.sort_unstable();
    if rates.is_empty() {
        vec![44_100, 48_000]
    } else {
        rates
    }
}

fn get_nominal_sample_rate(device_id: AudioDeviceID) -> Option<u32> {
    let addr = prop_addr(
        kAudioDevicePropertyNominalSampleRate,
        kAudioObjectPropertyScopeGlobal,
    );
    let mut rate: f64 = 0.0;
    let mut size = size_of::<f64>() as u32;
    let status = unsafe {
        AudioObjectGetPropertyData(
            device_id,
            &addr,
            0,
            null(),
            &mut size,
            (&mut rate as *mut f64).cast::<c_void>(),
        )
    };
    if status == 0 && rate > 0.0 {
        Some(rate.round() as u32)
    } else {
        None
    }
}

fn set_nominal_sample_rate_and_wait(
    device_id: AudioDeviceID,
    target_hz: u32,
) -> Result<u32, String> {
    if let Some(cur) = get_nominal_sample_rate(device_id)
        && cur == target_hz
    {
        return Ok(cur);
    }

    let addr = prop_addr(
        kAudioDevicePropertyNominalSampleRate,
        kAudioObjectPropertyScopeGlobal,
    );
    let target = f64::from(target_hz);
    let status = unsafe {
        AudioObjectSetPropertyData(
            device_id,
            &addr,
            0,
            null(),
            size_of::<f64>() as u32,
            (&target as *const f64).cast::<c_void>(),
        )
    };
    if status != 0 {
        return Err(format!(
            "failed to set CoreAudio nominal sample rate to {target_hz} Hz (status={status})"
        ));
    }

    let deadline = Instant::now() + Duration::from_millis(1200);
    while Instant::now() < deadline {
        if let Some(cur) = get_nominal_sample_rate(device_id)
            && cur == target_hz
        {
            return Ok(cur);
        }
        thread::sleep(Duration::from_millis(20));
    }

    Err(format!(
        "timed out waiting for CoreAudio device #{device_id} to lock {target_hz} Hz"
    ))
}

fn get_hog_owner(device_id: AudioDeviceID) -> Result<libc::pid_t, String> {
    let addr = prop_addr(kAudioDevicePropertyHogMode, kAudioObjectPropertyScopeGlobal);
    let mut owner: libc::pid_t = -1;
    let mut size = size_of::<libc::pid_t>() as u32;
    let status = unsafe {
        AudioObjectGetPropertyData(
            device_id,
            &addr,
            0,
            null(),
            &mut size,
            (&mut owner as *mut libc::pid_t).cast::<c_void>(),
        )
    };
    if status != 0 {
        return Err(format!("failed to read Hog Mode owner (status={status})"));
    }
    Ok(owner)
}

fn acquire_hog_mode(device_id: AudioDeviceID) -> Result<(), String> {
    let my_pid = unsafe { libc::getpid() };
    let current = get_hog_owner(device_id)?;
    if current != -1 && current != my_pid {
        return Err(format!(
            "CoreAudio device #{device_id} is hogged by pid {current}"
        ));
    }
    let addr = prop_addr(kAudioDevicePropertyHogMode, kAudioObjectPropertyScopeGlobal);
    let status = unsafe {
        AudioObjectSetPropertyData(
            device_id,
            &addr,
            0,
            null(),
            size_of::<libc::pid_t>() as u32,
            (&my_pid as *const libc::pid_t).cast::<c_void>(),
        )
    };
    if status != 0 {
        return Err(format!("failed to acquire Hog Mode (status={status})"));
    }
    let verified = get_hog_owner(device_id)?;
    if verified != my_pid {
        return Err(format!(
            "Hog Mode verification failed: expected pid {my_pid}, got {verified}"
        ));
    }
    Ok(())
}

fn release_hog_mode(device_id: AudioDeviceID) {
    let my_pid = unsafe { libc::getpid() };
    if get_hog_owner(device_id).ok() != Some(my_pid) {
        return;
    }
    let addr = prop_addr(kAudioDevicePropertyHogMode, kAudioObjectPropertyScopeGlobal);
    let free_pid: libc::pid_t = -1;
    let _ = unsafe {
        AudioObjectSetPropertyData(
            device_id,
            &addr,
            0,
            null(),
            size_of::<libc::pid_t>() as u32,
            (&free_pid as *const libc::pid_t).cast::<c_void>(),
        )
    };
}

unsafe extern "C" fn render_io_proc(
    _in_device: AudioDeviceID,
    _in_now: *const AudioTimeStamp,
    _in_input_data: *const AudioBufferList,
    _in_input_time: *const AudioTimeStamp,
    out_output_data: *mut AudioBufferList,
    _in_output_time: *const AudioTimeStamp,
    in_client_data: *mut c_void,
) -> OSStatus {
    if out_output_data.is_null() || in_client_data.is_null() {
        return 0;
    }
    let queue_arc = unsafe { &*(in_client_data.cast::<Arc<Mutex<VecDeque<f32>>>>()) };
    let mut guard = match queue_arc.try_lock() {
        Ok(g) => g,
        Err(_) => return 0,
    };

    let list = unsafe { &mut *out_output_data };
    let buffers = unsafe {
        std::slice::from_raw_parts_mut(list.mBuffers.as_mut_ptr(), list.mNumberBuffers as usize)
    };

    for buf in buffers {
        if buf.mData.is_null() || buf.mDataByteSize == 0 {
            continue;
        }
        let sample_count = buf.mDataByteSize as usize / size_of::<f32>();
        let out_slice =
            unsafe { std::slice::from_raw_parts_mut(buf.mData.cast::<f32>(), sample_count) };
        for slot in out_slice.iter_mut() {
            *slot = guard.pop_front().unwrap_or(0.0);
        }
    }
    0
}

struct ActiveCoreAudioStream {
    device_id: AudioDeviceID,
    proc_id: AudioDeviceIOProcID,
    queue: Arc<Mutex<VecDeque<f32>>>,
    client_data_ptr: *mut Arc<Mutex<VecDeque<f32>>>,
    hog_acquired: bool,
    actual_rate_hz: u32,
    backend: AudioBackendKind,
    started: bool,
}

unsafe impl Send for ActiveCoreAudioStream {}

impl ActiveCoreAudioStream {
    fn open(
        device_id: AudioDeviceID,
        format: &AuthoritativeStreamFormat,
        want_exclusive: bool,
    ) -> Result<(Self, Option<String>), OutputError> {
        let mut hog_acquired = false;
        let mut fallback_reason = None;
        let mut backend = AudioBackendKind::MacOsCoreAudioShared;

        if want_exclusive {
            let rates = get_available_sample_rates(device_id);
            if !rates.contains(&format.sample_rate_hz) {
                fallback_reason = Some(format!(
                    "CoreAudio device #{device_id} does not support {} Hz natively",
                    format.sample_rate_hz
                ));
            } else {
                match acquire_hog_mode(device_id) {
                    Ok(()) => {
                        hog_acquired = true;
                        match set_nominal_sample_rate_and_wait(device_id, format.sample_rate_hz) {
                            Ok(_) => {
                                backend = AudioBackendKind::MacOsCoreAudioExclusive;
                            }
                            Err(err) => {
                                release_hog_mode(device_id);
                                hog_acquired = false;
                                fallback_reason = Some(err);
                            }
                        }
                    }
                    Err(err) => {
                        fallback_reason = Some(err);
                    }
                }
            }
        }

        let actual_rate_hz = get_nominal_sample_rate(device_id).unwrap_or(format.sample_rate_hz);
        let queue = Arc::new(Mutex::new(VecDeque::with_capacity(16_384)));
        let client_data_ptr = Box::into_raw(Box::new(Arc::clone(&queue)));
        let mut proc_id: AudioDeviceIOProcID = None;

        let status = unsafe {
            AudioDeviceCreateIOProcID(
                device_id,
                Some(render_io_proc),
                client_data_ptr.cast::<c_void>(),
                &mut proc_id,
            )
        };
        if status != 0 {
            unsafe {
                drop(Box::from_raw(client_data_ptr));
            }
            if hog_acquired {
                release_hog_mode(device_id);
            }
            return Err(OutputError::FallbackSink(format!(
                "AudioDeviceCreateIOProcID failed (status={status})"
            )));
        }

        Ok((
            Self {
                device_id,
                proc_id,
                queue,
                client_data_ptr,
                hog_acquired,
                actual_rate_hz,
                backend,
                started: false,
            },
            fallback_reason,
        ))
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        let mut guard = self.queue.lock().unwrap_or_else(|p| p.into_inner());
        let free = MAX_RING_SAMPLES.saturating_sub(guard.len());
        let to_write = samples.len().min(free);
        let aligned = (to_write / OUTPUT_CHANNELS) * OUTPUT_CHANNELS;
        for &sample in &samples[..aligned] {
            guard.push_back((sample as f64 / 2_147_483_648.0) as f32);
        }
        drop(guard);

        if !self.started && aligned > 0 {
            let status = unsafe { AudioDeviceStart(self.device_id, self.proc_id) };
            if status != 0 {
                return Err(OutputError::FallbackSink(format!(
                    "AudioDeviceStart failed (status={status})"
                )));
            }
            self.started = true;
        }
        Ok(aligned)
    }

    fn pause(&mut self) -> Result<(), OutputError> {
        if self.started {
            let _ = unsafe { AudioDeviceStop(self.device_id, self.proc_id) };
            self.started = false;
        }
        Ok(())
    }

    fn flush(&mut self) -> Result<(), OutputError> {
        self.queue.lock().unwrap_or_else(|p| p.into_inner()).clear();
        Ok(())
    }
}

impl Drop for ActiveCoreAudioStream {
    fn drop(&mut self) {
        if self.started {
            let _ = unsafe { AudioDeviceStop(self.device_id, self.proc_id) };
        }
        let _ = unsafe { AudioDeviceDestroyIOProcID(self.device_id, self.proc_id) };
        if !self.client_data_ptr.is_null() {
            unsafe {
                drop(Box::from_raw(self.client_data_ptr));
            }
        }
        if self.hog_acquired {
            release_hog_mode(self.device_id);
        }
    }
}

#[derive(Debug, Default, Clone, Copy)]
pub struct MacOsCoreAudioDeviceEnumerator;

impl AudioDeviceEnumerator for MacOsCoreAudioDeviceEnumerator {
    fn list_output_devices(&self) -> Result<Vec<AudioDeviceDescriptor>, OutputError> {
        let addr = prop_addr(
            kAudioHardwarePropertyDevices,
            kAudioObjectPropertyScopeGlobal,
        );
        let mut size: u32 = 0;
        let status = unsafe {
            AudioObjectGetPropertyDataSize(kAudioObjectSystemObject, &addr, 0, null(), &mut size)
        };
        if status != 0 || size == 0 {
            return Ok(Vec::new());
        }
        let count = size as usize / size_of::<AudioDeviceID>();
        let mut ids = vec![0 as AudioDeviceID; count];
        let status = unsafe {
            AudioObjectGetPropertyData(
                kAudioObjectSystemObject,
                &addr,
                0,
                null(),
                &mut size,
                ids.as_mut_ptr().cast::<c_void>(),
            )
        };
        if status != 0 {
            return Ok(Vec::new());
        }

        let default_id = get_default_output_device().ok();
        let mut out = Vec::new();
        for id in ids {
            if !device_has_output_channels(id) {
                continue;
            }
            out.push(AudioDeviceDescriptor {
                id: id.to_string(),
                name: get_device_name(id),
                is_default: Some(id) == default_id,
                supported_sample_rates_hz: get_available_sample_rates(id),
                supports_exclusive: true,
                backend: AudioBackendKind::MacOsCoreAudioExclusive,
            });
        }
        Ok(out)
    }
}

pub struct MacOsCoreAudioSink {
    preference: MacOsOutputPreference,
    stream: Option<ActiveCoreAudioStream>,
    configured_rate_hz: Option<u32>,
    active_backend: AudioBackendKind,
    last_fallback_reason: Option<String>,
}

impl Default for MacOsCoreAudioSink {
    fn default() -> Self {
        Self::new(MacOsOutputPreference::AutoShared)
    }
}

impl MacOsCoreAudioSink {
    pub fn new(preference: MacOsOutputPreference) -> Self {
        Self {
            preference,
            stream: None,
            configured_rate_hz: None,
            active_backend: AudioBackendKind::SilentFallback,
            last_fallback_reason: None,
        }
    }

    pub fn set_preference(&mut self, preference: MacOsOutputPreference) {
        self.preference = preference;
    }

    pub fn last_fallback_reason(&self) -> Option<&str> {
        self.last_fallback_reason.as_deref()
    }
}

impl FallbackSharedSink for MacOsCoreAudioSink {
    fn configure_stream(&mut self, format: &AuthoritativeStreamFormat) -> Result<(), OutputError> {
        format.validate()?;
        self.stream = None;
        self.last_fallback_reason = None;

        let (target_device, want_exclusive) = match self.preference {
            MacOsOutputPreference::AutoShared => (get_default_output_device().ok(), false),
            MacOsOutputPreference::CoreAudioHogExclusive { device_id } => {
                (device_id.or_else(|| get_default_output_device().ok()), true)
            }
        };

        if let Some(dev_id) = target_device {
            match ActiveCoreAudioStream::open(dev_id, format, want_exclusive) {
                Ok((stream, fallback_reason)) => {
                    self.configured_rate_hz = Some(stream.actual_rate_hz);
                    self.active_backend = stream.backend;
                    self.last_fallback_reason = fallback_reason;
                    self.stream = Some(stream);
                    return Ok(());
                }
                Err(err) => {
                    self.last_fallback_reason = Some(err.to_string());
                }
            }
        } else {
            self.last_fallback_reason = Some("no CoreAudio output device available".to_string());
        }

        self.configured_rate_hz = Some(format.sample_rate_hz);
        self.active_backend = AudioBackendKind::SilentFallback;
        Ok(())
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        if self.configured_rate_hz.is_none() {
            return Err(OutputError::StreamNotConfigured);
        }
        if let Some(ref mut stream) = self.stream {
            return stream.write_samples(samples);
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
