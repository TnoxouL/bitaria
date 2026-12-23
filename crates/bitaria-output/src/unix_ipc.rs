use std::ffi::{CString, OsString};
use std::io::{Read, Write};
use std::os::fd::RawFd;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::ptr::null_mut;

use crate::error::OutputError;
use crate::ring::{PcmRingProducer, RING_HEADER_BYTES, SharedPcmRing, required_ring_bytes};
use crate::sink::ExternalHostTransport;
use crate::wire::{
    HostControlRequest, HostControlResponse, WireStreamFormat, decode_control_response_line,
    encode_control_request_line,
};

pub const DEFAULT_UNIX_CONTROL_SOCKET_NAME: &str = "daclock-control-v1.sock";
pub const DEFAULT_POSIX_SHM_NAME: &str = "/daclock-pcm-ring-v1";

const MAX_CONTROL_LINE_BYTES: usize = 65_536;

pub fn default_unix_control_socket_path() -> PathBuf {
    resolve_unix_control_socket_path(std::env::var_os("XDG_RUNTIME_DIR"))
}

fn resolve_unix_control_socket_path(xdg_runtime_dir: Option<OsString>) -> PathBuf {
    if let Some(dir) = xdg_runtime_dir
        && !dir.is_empty()
    {
        return PathBuf::from(dir).join(DEFAULT_UNIX_CONTROL_SOCKET_NAME);
    }
    PathBuf::from("/tmp").join(DEFAULT_UNIX_CONTROL_SOCKET_NAME)
}

fn normalize_shm_cstr(name: &str) -> Result<CString, OutputError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(OutputError::InvalidSharedRing(
            "POSIX shared memory name must not be empty".into(),
        ));
    }
    let prefixed = if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    };
    CString::new(prefixed)
        .map_err(|err| OutputError::InvalidSharedRing(format!("invalid shm name: {err}")))
}

struct MappedPosixRingGuard {
    ptr: *mut libc::c_void,
    len: usize,
    fd: RawFd,
    unlink_name: Option<CString>,
}

unsafe impl Send for MappedPosixRingGuard {}
unsafe impl Sync for MappedPosixRingGuard {}

impl Drop for MappedPosixRingGuard {
    fn drop(&mut self) {
        unsafe {
            if !self.ptr.is_null() && self.ptr != libc::MAP_FAILED && self.len > 0 {
                let _ = libc::munmap(self.ptr, self.len);
            }
            if self.fd >= 0 {
                let _ = libc::close(self.fd);
            }
            if let Some(ref name) = self.unlink_name {
                let _ = libc::shm_unlink(name.as_ptr());
            }
        }
    }
}

pub struct PosixSharedRingHost {
    shm_name: String,
    ring: SharedPcmRing,
}

impl PosixSharedRingHost {
    pub fn create(
        shm_name: impl Into<String>,
        capacity_samples: u32,
        initial_format: WireStreamFormat,
    ) -> Result<Self, OutputError> {
        let shm_name = shm_name.into();
        let c_name = normalize_shm_cstr(&shm_name)?;
        let total_bytes = required_ring_bytes(capacity_samples)?;

        let fd = unsafe {
            let _ = libc::shm_unlink(c_name.as_ptr());
            libc::shm_open(
                c_name.as_ptr(),
                libc::O_CREAT | libc::O_RDWR,
                0o600 as libc::c_uint,
            )
        };
        if fd < 0 {
            let err = std::io::Error::last_os_error();
            return Err(OutputError::InvalidSharedRing(format!(
                "shm_open failed for {shm_name}: {err}"
            )));
        }

        let truncated = unsafe { libc::ftruncate(fd, total_bytes as libc::off_t) };
        if truncated != 0 {
            let err = std::io::Error::last_os_error();
            unsafe {
                let _ = libc::close(fd);
                let _ = libc::shm_unlink(c_name.as_ptr());
            }
            return Err(OutputError::InvalidSharedRing(format!(
                "ftruncate failed for {shm_name}: {err}"
            )));
        }

        let mapped = unsafe {
            libc::mmap(
                null_mut(),
                total_bytes,
                libc::PROT_READ | libc::PROT_WRITE,
                libc::MAP_SHARED,
                fd,
                0,
            )
        };
        if mapped.is_null() || mapped == libc::MAP_FAILED {
            let err = std::io::Error::last_os_error();
            unsafe {
                let _ = libc::close(fd);
                let _ = libc::shm_unlink(c_name.as_ptr());
            }
            return Err(OutputError::InvalidSharedRing(format!(
                "mmap failed for {shm_name}: {err}"
            )));
        }

        let guard = MappedPosixRingGuard {
            ptr: mapped,
            len: total_bytes,
            fd,
            unlink_name: Some(c_name),
        };
        let ring = unsafe {
            SharedPcmRing::initialize_raw_with_keepalive(
                mapped.cast::<u8>(),
                total_bytes,
                capacity_samples,
                initial_format,
                Some(Box::new(guard)),
            )?
        };
        Ok(Self { shm_name, ring })
    }

    pub fn shm_name(&self) -> &str {
        &self.shm_name
    }

    pub fn ring(&self) -> &SharedPcmRing {
        &self.ring
    }
}

struct ActiveUnixConnection {
    stream: UnixStream,
    read_buffer: Vec<u8>,
    ring: SharedPcmRing,
    producer: PcmRingProducer,
}

pub struct UnixExternalHostTransport {
    socket_path: PathBuf,
    shm_name: String,
    connection: Option<ActiveUnixConnection>,
}

impl Default for UnixExternalHostTransport {
    fn default() -> Self {
        Self::new(default_unix_control_socket_path(), DEFAULT_POSIX_SHM_NAME)
    }
}

impl UnixExternalHostTransport {
    pub fn new(socket_path: impl Into<PathBuf>, shm_name: impl Into<String>) -> Self {
        Self {
            socket_path: socket_path.into(),
            shm_name: shm_name.into(),
            connection: None,
        }
    }

    pub fn socket_path(&self) -> &Path {
        &self.socket_path
    }

    pub fn shm_name(&self) -> &str {
        &self.shm_name
    }

    pub fn shared_ring(&self) -> Option<&SharedPcmRing> {
        self.connection.as_ref().map(|conn| &conn.ring)
    }

    fn attach_shared_ring(&self) -> Result<SharedPcmRing, OutputError> {
        let c_name = normalize_shm_cstr(&self.shm_name)?;
        let fd = unsafe { libc::shm_open(c_name.as_ptr(), libc::O_RDWR, 0 as libc::c_uint) };
        if fd < 0 {
            let err = std::io::Error::last_os_error();
            return Err(OutputError::HostDisconnected(format!(
                "shm_open failed for {}: {err}",
                self.shm_name
            )));
        }

        let mut stat_buf: libc::stat = unsafe { std::mem::zeroed() };
        if unsafe { libc::fstat(fd, &mut stat_buf) } != 0 {
            let err = std::io::Error::last_os_error();
            unsafe {
                let _ = libc::close(fd);
            }
            return Err(OutputError::InvalidSharedRing(format!(
                "fstat failed for {}: {err}",
                self.shm_name
            )));
        }

        let region_len = usize::try_from(stat_buf.st_size).unwrap_or(0);
        if region_len < RING_HEADER_BYTES {
            unsafe {
                let _ = libc::close(fd);
            }
            return Err(OutputError::InvalidSharedRing(format!(
                "POSIX shared ring too small ({region_len} < {RING_HEADER_BYTES})"
            )));
        }

        let mapped = unsafe {
            libc::mmap(
                null_mut(),
                region_len,
                libc::PROT_READ | libc::PROT_WRITE,
                libc::MAP_SHARED,
                fd,
                0,
            )
        };
        if mapped.is_null() || mapped == libc::MAP_FAILED {
            let err = std::io::Error::last_os_error();
            unsafe {
                let _ = libc::close(fd);
            }
            return Err(OutputError::InvalidSharedRing(format!(
                "mmap failed for {}: {err}",
                self.shm_name
            )));
        }

        let guard = MappedPosixRingGuard {
            ptr: mapped,
            len: region_len,
            fd,
            unlink_name: None,
        };
        unsafe {
            SharedPcmRing::attach_raw_with_keepalive(
                mapped.cast::<u8>(),
                region_len,
                Some(Box::new(guard)),
            )
        }
    }

    fn read_response_line(
        stream: &mut UnixStream,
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
            let bytes_read = stream
                .read(&mut chunk)
                .map_err(|err| OutputError::HostDisconnected(err.to_string()))?;
            if bytes_read == 0 {
                return Err(OutputError::HostDisconnected(
                    "control socket closed by external host".into(),
                ));
            }
            read_buffer.extend_from_slice(&chunk[..bytes_read]);
        }
    }
}

impl ExternalHostTransport for UnixExternalHostTransport {
    fn is_connected(&self) -> bool {
        self.connection.is_some()
    }

    fn connect(&mut self) -> Result<(), OutputError> {
        self.disconnect();
        let stream = UnixStream::connect(&self.socket_path).map_err(|err| {
            OutputError::HostDisconnected(format!(
                "unix control socket connect failed ({}): {err}",
                self.socket_path.display()
            ))
        })?;
        let ring = self.attach_shared_ring()?;
        let producer = ring.producer();
        self.connection = Some(ActiveUnixConnection {
            stream,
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
            .ok_or_else(|| OutputError::HostDisconnected("control socket not connected".into()))?;

        if let Err(err) = conn.stream.write_all(encoded.as_bytes()) {
            self.disconnect();
            return Err(OutputError::HostDisconnected(err.to_string()));
        }

        let raw_line = match Self::read_response_line(&mut conn.stream, &mut conn.read_buffer) {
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
