use std::mem::size_of;

use windows::Win32::Foundation::{
    CloseHandle, ERROR_PIPE_BUSY, GetLastError, HANDLE, INVALID_HANDLE_VALUE,
};
use windows::Win32::Storage::FileSystem::{
    CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_GENERIC_READ, FILE_GENERIC_WRITE, FILE_SHARE_NONE,
    OPEN_EXISTING, ReadFile, WriteFile,
};
use windows::Win32::System::Memory::{
    FILE_MAP_READ, FILE_MAP_WRITE, MEMORY_BASIC_INFORMATION, MEMORY_MAPPED_VIEW_ADDRESS,
    MapViewOfFile, OpenFileMappingW, UnmapViewOfFile, VirtualQuery,
};
use windows::Win32::System::Pipes::WaitNamedPipeW;
use windows::core::PCWSTR;

use crate::error::OutputError;
use crate::ring::{PcmRingProducer, RING_HEADER_BYTES, SharedPcmRing};
use crate::sink::ExternalHostTransport;
use crate::wire::{
    DEFAULT_CONTROL_PIPE_NAME, DEFAULT_SHARED_RING_NAME, HostControlRequest, HostControlResponse,
    WireStreamFormat, decode_control_response_line, encode_control_request_line,
};

const MAX_CONTROL_LINE_BYTES: usize = 65_536;

fn encode_wide_null(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

struct PipeHandleGuard(HANDLE);

unsafe impl Send for PipeHandleGuard {}

impl Drop for PipeHandleGuard {
    fn drop(&mut self) {
        if !self.0.is_invalid() {
            unsafe {
                let _ = CloseHandle(self.0);
            }
        }
    }
}

struct MappedRingGuard {
    view: MEMORY_MAPPED_VIEW_ADDRESS,
    mapping: HANDLE,
}

unsafe impl Send for MappedRingGuard {}
unsafe impl Sync for MappedRingGuard {}

impl Drop for MappedRingGuard {
    fn drop(&mut self) {
        unsafe {
            if !self.view.Value.is_null() {
                let _ = UnmapViewOfFile(self.view);
            }
            if !self.mapping.is_invalid() {
                let _ = CloseHandle(self.mapping);
            }
        }
    }
}

struct ActiveWindowsConnection {
    pipe: PipeHandleGuard,
    read_buffer: Vec<u8>,
    ring: SharedPcmRing,
    producer: PcmRingProducer,
}

pub struct WindowsExternalHostTransport {
    pipe_name: String,
    ring_name: String,
    connection: Option<ActiveWindowsConnection>,
}

impl Default for WindowsExternalHostTransport {
    fn default() -> Self {
        Self::new(DEFAULT_CONTROL_PIPE_NAME, DEFAULT_SHARED_RING_NAME)
    }
}

impl WindowsExternalHostTransport {
    pub fn new(pipe_name: impl Into<String>, ring_name: impl Into<String>) -> Self {
        Self {
            pipe_name: pipe_name.into(),
            ring_name: ring_name.into(),
            connection: None,
        }
    }

    pub fn shared_ring(&self) -> Option<&SharedPcmRing> {
        self.connection.as_ref().map(|conn| &conn.ring)
    }

    fn open_pipe(&self) -> Result<PipeHandleGuard, OutputError> {
        let wide_name = encode_wide_null(&self.pipe_name);
        let desired_access = (FILE_GENERIC_READ | FILE_GENERIC_WRITE).0;

        let attempt_open = || unsafe {
            CreateFileW(
                PCWSTR(wide_name.as_ptr()),
                desired_access,
                FILE_SHARE_NONE,
                None,
                OPEN_EXISTING,
                FILE_ATTRIBUTE_NORMAL,
                None,
            )
        };

        let handle = match attempt_open() {
            Ok(h) => h,
            Err(first_err) => {
                let last_err = unsafe { GetLastError() };
                if last_err == ERROR_PIPE_BUSY {
                    let waited = unsafe { WaitNamedPipeW(PCWSTR(wide_name.as_ptr()), 150) };
                    if waited.as_bool() {
                        attempt_open()
                            .map_err(|err| OutputError::HostDisconnected(err.to_string()))?
                    } else {
                        return Err(OutputError::HostDisconnected(first_err.to_string()));
                    }
                } else {
                    return Err(OutputError::HostDisconnected(first_err.to_string()));
                }
            }
        };

        if handle == INVALID_HANDLE_VALUE || handle.is_invalid() {
            return Err(OutputError::HostDisconnected(
                "CreateFileW returned invalid pipe handle".into(),
            ));
        }

        Ok(PipeHandleGuard(handle))
    }

    fn attach_shared_ring(&self) -> Result<SharedPcmRing, OutputError> {
        let wide_name = encode_wide_null(&self.ring_name);
        let desired_map = FILE_MAP_READ | FILE_MAP_WRITE;

        let mapping = unsafe { OpenFileMappingW(desired_map.0, false, PCWSTR(wide_name.as_ptr())) }
            .map_err(|err| OutputError::HostDisconnected(err.to_string()))?;
        if mapping.is_invalid() {
            return Err(OutputError::HostDisconnected(
                "OpenFileMappingW returned invalid handle".into(),
            ));
        }

        let view = unsafe { MapViewOfFile(mapping, desired_map, 0, 0, 0) };
        if view.Value.is_null() {
            unsafe {
                let _ = CloseHandle(mapping);
            }
            return Err(OutputError::InvalidSharedRing(
                "MapViewOfFile returned null address".into(),
            ));
        }

        let guard = MappedRingGuard { view, mapping };

        let mut mbi = MEMORY_BASIC_INFORMATION::default();
        let queried = unsafe {
            VirtualQuery(
                Some(view.Value),
                &mut mbi,
                size_of::<MEMORY_BASIC_INFORMATION>(),
            )
        };
        if queried == 0 || mbi.RegionSize < RING_HEADER_BYTES {
            return Err(OutputError::InvalidSharedRing(format!(
                "VirtualQuery failed or mapped region too small ({})",
                mbi.RegionSize
            )));
        }

        let base_ptr = view.Value.cast::<u8>();
        unsafe {
            SharedPcmRing::attach_raw_with_keepalive(
                base_ptr,
                mbi.RegionSize,
                Some(Box::new(guard)),
            )
        }
    }

    fn write_all_pipe(handle: HANDLE, payload: &[u8]) -> Result<(), OutputError> {
        let mut offset = 0usize;
        while offset < payload.len() {
            let mut written = 0_u32;
            unsafe { WriteFile(handle, Some(&payload[offset..]), Some(&mut written), None) }
                .map_err(|err| OutputError::HostDisconnected(err.to_string()))?;
            if written == 0 {
                return Err(OutputError::HostDisconnected(
                    "WriteFile wrote zero bytes to control pipe".into(),
                ));
            }
            offset += written as usize;
        }
        Ok(())
    }

    fn read_response_line(
        handle: HANDLE,
        read_buffer: &mut Vec<u8>,
    ) -> Result<String, OutputError> {
        let mut chunk = [0_u8; 1024];
        loop {
            if let Some(newline_pos) = read_buffer.iter().position(|&b| b == b'\n') {
                let line_bytes: Vec<u8> = read_buffer.drain(..=newline_pos).collect();
                return String::from_utf8(line_bytes)
                    .map_err(|err| OutputError::FrameCodec(err.to_string()));
            }
            if read_buffer.len() > MAX_CONTROL_LINE_BYTES {
                read_buffer.clear();
                return Err(OutputError::FrameCodec(
                    "control response line exceeded 64 KiB".into(),
                ));
            }

            let mut bytes_read = 0_u32;
            unsafe { ReadFile(handle, Some(&mut chunk), Some(&mut bytes_read), None) }
                .map_err(|err| OutputError::HostDisconnected(err.to_string()))?;
            if bytes_read == 0 {
                return Err(OutputError::HostDisconnected(
                    "control pipe closed by external host".into(),
                ));
            }
            read_buffer.extend_from_slice(&chunk[..bytes_read as usize]);
        }
    }
}

impl ExternalHostTransport for WindowsExternalHostTransport {
    fn is_connected(&self) -> bool {
        self.connection.is_some()
    }

    fn connect(&mut self) -> Result<(), OutputError> {
        self.disconnect();
        let pipe = self.open_pipe()?;
        let ring = self.attach_shared_ring()?;
        let producer = ring.producer();
        self.connection = Some(ActiveWindowsConnection {
            pipe,
            read_buffer: Vec::with_capacity(1024),
            ring,
            producer,
        });
        Ok(())
    }

    fn disconnect(&mut self) {
        self.connection = None;
    }

    fn send_control(
        &mut self,
        request: &HostControlRequest,
    ) -> Result<HostControlResponse, OutputError> {
        let encoded = encode_control_request_line(request)?;
        let conn = self
            .connection
            .as_mut()
            .ok_or_else(|| OutputError::HostDisconnected("control pipe not connected".into()))?;

        if let Err(err) = Self::write_all_pipe(conn.pipe.0, encoded.as_bytes()) {
            self.disconnect();
            return Err(err);
        }

        let raw_line = match Self::read_response_line(conn.pipe.0, &mut conn.read_buffer) {
            Ok(line) => line,
            Err(err) => {
                self.disconnect();
                return Err(err);
            }
        };

        decode_control_response_line(&raw_line)
    }

    fn reset_ring_generation(&mut self, format: WireStreamFormat) -> Result<u64, OutputError> {
        let conn = self
            .connection
            .as_mut()
            .ok_or_else(|| OutputError::HostDisconnected("shared ring not attached".into()))?;
        conn.producer.reset_generation(format)
    }

    fn write_ring_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        let conn = self
            .connection
            .as_mut()
            .ok_or_else(|| OutputError::HostDisconnected("shared ring not attached".into()))?;
        Ok(conn.producer.write_samples(samples))
    }
}
