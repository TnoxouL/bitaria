use std::collections::HashMap;
use std::fs::File;
use std::io::{self, Cursor, ErrorKind, Read, Seek, SeekFrom, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, RwLock, Weak};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use rand::RngCore;
use rand::rngs::OsRng;

use crate::cipher::xor_stream_at_offset;
use crate::container::{ParsedNcmHeader, parse_ncm_header};
use crate::error::NcmError;
use crate::metadata::NcmTrackMetadata;

const MAX_HTTP_HEADER_BYTES: usize = 16 * 1024;
const POLL_READ_TIMEOUT: Duration = Duration::from_millis(50);
const POLL_WRITE_TIMEOUT: Duration = Duration::from_millis(50);
const IDLE_CONN_TIMEOUT: Duration = Duration::from_secs(5);
const STREAM_CHUNK_BYTES: usize = 16 * 1024;
const MAX_CONCURRENT_CONNS: usize = 16;

#[derive(Debug)]
enum BackingSource {
    File(PathBuf),
    Memory(Arc<[u8]>),
}

#[derive(Debug)]
struct RegisteredEntry {
    header: ParsedNcmHeader,
    source: BackingSource,
    revoked: AtomicBool,
}

#[derive(Debug)]
struct ServerState {
    shutdown: AtomicBool,
    active_conns: AtomicUsize,
    entries: RwLock<HashMap<String, Arc<RegisteredEntry>>>,
}

impl ServerState {
    fn new() -> Self {
        Self {
            shutdown: AtomicBool::new(false),
            active_conns: AtomicUsize::new(0),
            entries: RwLock::new(HashMap::new()),
        }
    }

    fn insert(&self, token: String, entry: Arc<RegisteredEntry>) {
        if let Ok(mut guard) = self.entries.write() {
            guard.insert(token, entry);
        }
    }

    fn remove(&self, token: &str) {
        if let Ok(mut guard) = self.entries.write() {
            guard.remove(token);
        }
    }

    fn lookup(&self, token: &str, ext: &str) -> Option<Arc<RegisteredEntry>> {
        let guard = self.entries.read().ok()?;
        let entry = guard.get(token)?;
        if entry.revoked.load(Ordering::Acquire) || entry.header.container_format != ext {
            return None;
        }
        Some(Arc::clone(entry))
    }

    fn clear_all(&self) {
        if let Ok(mut guard) = self.entries.write() {
            for entry in guard.values() {
                entry.revoked.store(true, Ordering::Release);
            }
            guard.clear();
        }
    }
}

#[derive(Debug)]
pub struct NcmLoopbackLease {
    state: Weak<ServerState>,
    entry: Arc<RegisteredEntry>,
    token: String,
    url: String,
}

impl NcmLoopbackLease {
    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn token(&self) -> &str {
        &self.token
    }

    pub fn container_format(&self) -> &str {
        &self.entry.header.container_format
    }

    pub fn audio_len(&self) -> u64 {
        self.entry.header.audio_data_len
    }

    pub fn metadata(&self) -> Option<&NcmTrackMetadata> {
        self.entry.header.metadata.as_ref()
    }

    pub fn cover_art(&self) -> Option<&[u8]> {
        self.entry.header.cover_art.as_deref()
    }

    pub fn revoke(&self) {
        self.entry.revoked.store(true, Ordering::Release);
        if let Some(state) = self.state.upgrade() {
            state.remove(&self.token);
        }
    }
}

impl Drop for NcmLoopbackLease {
    fn drop(&mut self) {
        self.revoke();
    }
}

#[derive(Debug)]
pub struct NcmLoopbackServer {
    local_addr: SocketAddr,
    state: Arc<ServerState>,
    accept_thread: Option<JoinHandle<()>>,
}

impl NcmLoopbackServer {
    pub fn new() -> Result<Self, NcmError> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        let local_addr = listener.local_addr()?;
        let state = Arc::new(ServerState::new());
        let thread_state = Arc::clone(&state);

        let accept_thread = thread::Builder::new()
            .name("bitaria-ncm-loopback".to_string())
            .spawn(move || run_accept_loop(listener, thread_state))?;

        Ok(Self {
            local_addr,
            state,
            accept_thread: Some(accept_thread),
        })
    }

    pub fn local_addr(&self) -> SocketAddr {
        self.local_addr
    }

    pub fn register_file(&self, path: impl AsRef<Path>) -> Result<NcmLoopbackLease, NcmError> {
        let path_buf = path.as_ref().to_path_buf();
        let mut file = File::open(&path_buf)?;
        let total_len = file.metadata()?.len();
        let header = parse_ncm_header(&mut file, total_len)?;
        drop(file);
        Ok(self.issue_lease(header, BackingSource::File(path_buf)))
    }

    pub fn register_bytes(&self, bytes: Arc<[u8]>) -> Result<NcmLoopbackLease, NcmError> {
        let total_len = bytes.len() as u64;
        let mut cursor = Cursor::new(&bytes[..]);
        let header = parse_ncm_header(&mut cursor, total_len)?;
        Ok(self.issue_lease(header, BackingSource::Memory(bytes)))
    }

    fn issue_lease(&self, header: ParsedNcmHeader, source: BackingSource) -> NcmLoopbackLease {
        let token = generate_hex_token_256();
        let url = format!(
            "http://{}/ncm/{}.{}",
            self.local_addr, token, header.container_format
        );
        let entry = Arc::new(RegisteredEntry {
            header,
            source,
            revoked: AtomicBool::new(false),
        });
        self.state.insert(token.clone(), Arc::clone(&entry));
        NcmLoopbackLease {
            state: Arc::downgrade(&self.state),
            entry,
            token,
            url,
        }
    }
}

impl Drop for NcmLoopbackServer {
    fn drop(&mut self) {
        self.state.shutdown.store(true, Ordering::Release);
        self.state.clear_all();
        let _ = TcpStream::connect_timeout(&self.local_addr, Duration::from_millis(200));
        if let Some(handle) = self.accept_thread.take() {
            let _ = handle.join();
        }
    }
}

fn generate_hex_token_256() -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut raw = [0u8; 32];
    OsRng.fill_bytes(&mut raw);
    let mut out = String::with_capacity(64);
    for byte in raw {
        out.push(char::from(HEX[usize::from(byte >> 4)]));
        out.push(char::from(HEX[usize::from(byte & 0x0F)]));
    }
    out
}

struct ConnSlotGuard<'a>(&'a AtomicUsize);

impl Drop for ConnSlotGuard<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}

fn run_accept_loop(listener: TcpListener, state: Arc<ServerState>) {
    let mut workers: Vec<JoinHandle<()>> = Vec::new();
    while !state.shutdown.load(Ordering::Acquire) {
        match listener.accept() {
            Ok((stream, _)) => {
                if state.shutdown.load(Ordering::Acquire) {
                    break;
                }
                workers.retain(|h| !h.is_finished());
                if state.active_conns.fetch_add(1, Ordering::AcqRel) >= MAX_CONCURRENT_CONNS {
                    state.active_conns.fetch_sub(1, Ordering::AcqRel);
                    drop(stream);
                    continue;
                }
                let conn_state = Arc::clone(&state);
                match thread::Builder::new()
                    .name("bitaria-ncm-conn".to_string())
                    .spawn(move || {
                        let _slot = ConnSlotGuard(&conn_state.active_conns);
                        handle_connection(stream, &conn_state);
                    }) {
                    Ok(handle) => workers.push(handle),
                    Err(_) => {
                        state.active_conns.fetch_sub(1, Ordering::AcqRel);
                    }
                }
            }
            Err(err) if err.kind() == ErrorKind::Interrupted => continue,
            Err(_) => {
                if state.shutdown.load(Ordering::Acquire) {
                    break;
                }
            }
        }
    }
    for worker in workers {
        let _ = worker.join();
    }
}

fn read_next_http_head(
    stream: &mut TcpStream,
    pending: &mut Vec<u8>,
    shutdown: &AtomicBool,
) -> io::Result<Option<Vec<u8>>> {
    let deadline = Instant::now() + IDLE_CONN_TIMEOUT;
    let mut scratch = [0u8; 2048];
    loop {
        if let Some(pos) = pending.windows(4).position(|w| w == b"\r\n\r\n") {
            let head = pending[..pos].to_vec();
            pending.drain(..pos + 4);
            return Ok(Some(head));
        }
        if pending.len() >= MAX_HTTP_HEADER_BYTES {
            return Err(io::Error::new(
                ErrorKind::InvalidData,
                "HTTP header too large",
            ));
        }
        if shutdown.load(Ordering::Acquire) {
            return Ok(None);
        }
        match stream.read(&mut scratch) {
            Ok(0) => return Ok(None),
            Ok(n) => pending.extend_from_slice(&scratch[..n]),
            Err(err)
                if err.kind() == ErrorKind::WouldBlock || err.kind() == ErrorKind::TimedOut =>
            {
                if shutdown.load(Ordering::Acquire) || Instant::now() >= deadline {
                    return Ok(None);
                }
            }
            Err(err) if err.kind() == ErrorKind::Interrupted => continue,
            Err(err) => return Err(err),
        }
    }
}

enum RangeDecision {
    Full,
    Partial { start: u64, end: u64 },
    Unsatisfiable,
}

fn evaluate_range_header(raw_range: Option<&str>, total: u64) -> RangeDecision {
    let Some(raw) = raw_range else {
        return RangeDecision::Full;
    };
    let trimmed = raw.trim();
    let has_bytes_unit = trimmed
        .as_bytes()
        .get(..6)
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case(b"bytes="));
    if !has_bytes_unit {
        return RangeDecision::Full;
    }
    if total == 0 {
        return RangeDecision::Unsatisfiable;
    }
    let spec = trimmed[6..].trim();
    if spec.contains(',') {
        return RangeDecision::Full;
    }
    let Some((start_str, end_str)) = spec.split_once('-') else {
        return RangeDecision::Full;
    };
    let start_str = start_str.trim();
    let end_str = end_str.trim();

    if start_str.is_empty() {
        let Ok(suffix) = end_str.parse::<u64>() else {
            return RangeDecision::Full;
        };
        if suffix == 0 {
            return RangeDecision::Unsatisfiable;
        }
        let start = total.saturating_sub(suffix);
        return RangeDecision::Partial {
            start,
            end: total - 1,
        };
    }

    let Ok(start) = start_str.parse::<u64>() else {
        return RangeDecision::Full;
    };
    if !end_str.is_empty() {
        let Ok(end) = end_str.parse::<u64>() else {
            return RangeDecision::Full;
        };
        if start > end {
            return RangeDecision::Full;
        }
        if start >= total {
            return RangeDecision::Unsatisfiable;
        }
        return RangeDecision::Partial {
            start,
            end: end.min(total - 1),
        };
    }

    if start >= total {
        return RangeDecision::Unsatisfiable;
    }
    RangeDecision::Partial {
        start,
        end: total - 1,
    }
}

fn content_type_for_ext(ext: &str) -> &'static str {
    match ext {
        "flac" => "audio/flac",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        _ => "application/octet-stream",
    }
}

fn parse_ncm_route(raw_target: &str) -> Option<(&str, &str)> {
    let path = raw_target.split('?').next().unwrap_or(raw_target);
    let tail = path.strip_prefix("/ncm/")?;
    let (token, ext) = tail.split_once('.')?;
    if token.len() != 64 || !token.bytes().all(|b| b.is_ascii_hexdigit()) || ext.is_empty() {
        return None;
    }
    Some((token, ext))
}

fn handle_connection(mut stream: TcpStream, state: &ServerState) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(POLL_READ_TIMEOUT));
    let _ = stream.set_write_timeout(Some(POLL_WRITE_TIMEOUT));

    let mut pending = Vec::new();
    while !state.shutdown.load(Ordering::Acquire) {
        let Ok(Some(head_bytes)) = read_next_http_head(&mut stream, &mut pending, &state.shutdown)
        else {
            break;
        };
        let Ok(head_text) = std::str::from_utf8(&head_bytes) else {
            let _ = stream.write_all(
                b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            );
            break;
        };

        let mut lines = head_text.split("\r\n");
        let Some(request_line) = lines.next() else {
            break;
        };
        let mut parts = request_line.split_whitespace();
        let (Some(method), Some(target), Some(version)) =
            (parts.next(), parts.next(), parts.next())
        else {
            let _ = stream.write_all(
                b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            );
            break;
        };

        let mut range_val: Option<&str> = None;
        let mut conn_val: Option<&str> = None;
        for line in lines {
            if let Some((name, val)) = line.split_once(':') {
                let name = name.trim();
                let val = val.trim();
                if name.eq_ignore_ascii_case("range") {
                    range_val = Some(val);
                } else if name.eq_ignore_ascii_case("connection") {
                    conn_val = Some(val);
                }
            }
        }

        let should_close = conn_val.is_some_and(|v| v.to_ascii_lowercase().contains("close"))
            || (version.eq_ignore_ascii_case("HTTP/1.0")
                && !conn_val.is_some_and(|v| v.to_ascii_lowercase().contains("keep-alive")));
        let conn_hdr = if should_close { "close" } else { "keep-alive" };

        let is_head = method == "HEAD";
        let is_get = method == "GET";
        if !is_get && !is_head {
            let resp = concat!(
                "HTTP/1.1 405 Method Not Allowed\r\n",
                "Allow: GET, HEAD\r\n",
                "Content-Length: 0\r\n",
                "Connection: close\r\n\r\n"
            );
            let _ = stream.write_all(resp.as_bytes());
            break;
        }

        let Some((token, ext)) = parse_ncm_route(target) else {
            let _ = stream.write_all(
                b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            );
            break;
        };

        let Some(entry) = state.lookup(token, ext) else {
            let _ = stream.write_all(
                b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            );
            break;
        };

        let total = entry.header.audio_data_len;
        let mime = content_type_for_ext(&entry.header.container_format);

        match evaluate_range_header(range_val, total) {
            RangeDecision::Unsatisfiable => {
                let hdr = format!(
                    "HTTP/1.1 416 Range Not Satisfiable\r\n\
                     Accept-Ranges: bytes\r\n\
                     Content-Range: bytes */{total}\r\n\
                     Content-Length: 0\r\n\
                     Connection: {conn_hdr}\r\n\r\n"
                );
                if stream.write_all(hdr.as_bytes()).is_err() || should_close {
                    break;
                }
            }
            RangeDecision::Full => {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\n\
                     Content-Type: {mime}\r\n\
                     Accept-Ranges: bytes\r\n\
                     Content-Length: {total}\r\n\
                     Connection: {conn_hdr}\r\n\r\n"
                );
                if stream.write_all(hdr.as_bytes()).is_err() {
                    break;
                }
                if is_get
                    && total > 0
                    && stream_decrypted_slice(&mut stream, &entry, 0, total, &state.shutdown)
                        .is_err()
                {
                    break;
                }
                if should_close {
                    break;
                }
            }
            RangeDecision::Partial { start, end } => {
                let slice_len = end - start + 1;
                let hdr = format!(
                    "HTTP/1.1 206 Partial Content\r\n\
                     Content-Type: {mime}\r\n\
                     Accept-Ranges: bytes\r\n\
                     Content-Range: bytes {start}-{end}/{total}\r\n\
                     Content-Length: {slice_len}\r\n\
                     Connection: {conn_hdr}\r\n\r\n"
                );
                if stream.write_all(hdr.as_bytes()).is_err() {
                    break;
                }
                if is_get
                    && stream_decrypted_slice(
                        &mut stream,
                        &entry,
                        start,
                        slice_len,
                        &state.shutdown,
                    )
                    .is_err()
                {
                    break;
                }
                if should_close {
                    break;
                }
            }
        }
    }
}

fn write_all_cancellable(
    stream: &mut TcpStream,
    buf: &[u8],
    entry: &RegisteredEntry,
    shutdown: &AtomicBool,
) -> io::Result<()> {
    let mut written = 0usize;
    while written < buf.len() {
        if shutdown.load(Ordering::Acquire) || entry.revoked.load(Ordering::Acquire) {
            return Err(io::Error::new(
                ErrorKind::Interrupted,
                "stream aborted or revoked",
            ));
        }
        match stream.write(&buf[written..]) {
            Ok(0) => {
                return Err(io::Error::new(
                    ErrorKind::WriteZero,
                    "loopback socket closed during write",
                ));
            }
            Ok(n) => written += n,
            Err(err)
                if err.kind() == ErrorKind::WouldBlock
                    || err.kind() == ErrorKind::TimedOut
                    || err.kind() == ErrorKind::Interrupted =>
            {
                continue;
            }
            Err(err) => return Err(err),
        }
    }
    Ok(())
}

fn stream_decrypted_slice(
    stream: &mut TcpStream,
    entry: &RegisteredEntry,
    start_offset: u64,
    length: u64,
    shutdown: &AtomicBool,
) -> io::Result<()> {
    let mut remaining = length;
    let mut current_offset = start_offset;
    let mut chunk = [0u8; STREAM_CHUNK_BYTES];

    match &entry.source {
        BackingSource::Memory(bytes) => {
            while remaining > 0 {
                if shutdown.load(Ordering::Acquire) || entry.revoked.load(Ordering::Acquire) {
                    return Err(io::Error::new(
                        ErrorKind::Interrupted,
                        "stream aborted or revoked",
                    ));
                }
                let step = (remaining.min(STREAM_CHUNK_BYTES as u64)) as usize;
                let raw_start = (entry.header.audio_data_offset + current_offset) as usize;
                chunk[..step].copy_from_slice(&bytes[raw_start..raw_start + step]);
                xor_stream_at_offset(&entry.header.stream_lut, current_offset, &mut chunk[..step]);
                write_all_cancellable(stream, &chunk[..step], entry, shutdown)?;
                current_offset += step as u64;
                remaining -= step as u64;
            }
        }
        BackingSource::File(path) => {
            let mut file = File::open(path)?;
            file.seek(SeekFrom::Start(
                entry.header.audio_data_offset + start_offset,
            ))?;
            while remaining > 0 {
                if shutdown.load(Ordering::Acquire) || entry.revoked.load(Ordering::Acquire) {
                    return Err(io::Error::new(
                        ErrorKind::Interrupted,
                        "stream aborted or revoked",
                    ));
                }
                let want = (remaining.min(STREAM_CHUNK_BYTES as u64)) as usize;
                let got = file.read(&mut chunk[..want])?;
                if got == 0 {
                    return Err(io::Error::new(
                        ErrorKind::UnexpectedEof,
                        "truncated backing NCM file",
                    ));
                }
                xor_stream_at_offset(&entry.header.stream_lut, current_offset, &mut chunk[..got]);
                write_all_cancellable(stream, &chunk[..got], entry, shutdown)?;
                current_offset += got as u64;
                remaining -= got as u64;
            }
        }
    }
    stream.flush()
}
