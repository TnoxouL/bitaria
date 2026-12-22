use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

use bitaria_protocol::ResolvedAudioStream;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

static CACHE_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StreamCacheSpec {
    pub cache_dir: PathBuf,
    pub cache_key: String,
    pub max_bytes: u64,
}

pub(crate) struct StreamCacheHandle {
    final_path: PathBuf,
    part_path: PathBuf,
    total_bytes: Option<u64>,
    completed: Arc<AtomicBool>,
    cancelled: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
}

impl StreamCacheHandle {
    pub(crate) fn start_or_hit(stream: &ResolvedAudioStream, spec: &StreamCacheSpec) -> Self {
        let _ = fs::create_dir_all(&spec.cache_dir);
        let ext = sanitize_ext(stream.container_hint.as_deref());
        let safe_key = sanitize_key(&spec.cache_key);
        let final_path = spec.cache_dir.join(format!("{safe_key}.{ext}"));
        let seq = CACHE_SEQ.fetch_add(1, Ordering::Relaxed);
        let part_path = spec
            .cache_dir
            .join(format!(".{safe_key}.{}.{seq}.part", std::process::id()));

        let completed = Arc::new(AtomicBool::new(false));
        let cancelled = Arc::new(AtomicBool::new(false));
        let child: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));

        if is_valid_cached_file(&final_path, stream.size_bytes) {
            completed.store(true, Ordering::Release);
            touch_file_mtime(&final_path);
            return Self {
                final_path,
                part_path,
                total_bytes: stream.size_bytes,
                completed,
                cancelled,
                child,
            };
        }

        let url = stream.url.clone();
        let headers = stream.headers.clone();
        let bg_final = final_path.clone();
        let bg_part = part_path.clone();
        let bg_dir = spec.cache_dir.clone();
        let max_bytes = spec.max_bytes;
        let bg_completed = Arc::clone(&completed);
        let bg_cancelled = Arc::clone(&cancelled);
        let bg_child = Arc::clone(&child);
        let expected_size = stream.size_bytes;

        let _ = thread::Builder::new()
            .name("bitaria-stream-cache".to_string())
            .spawn(move || {
                let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
                let mut cmd = Command::new(curl_bin);
                cmd.args(["-sS", "-L", "--fail", "--connect-timeout", "10", "-o"])
                    .arg(&bg_part);
                for h in &headers {
                    cmd.arg("-H").arg(format!("{}: {}", h.name, h.value));
                }
                cmd.arg(&url)
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null());
                #[cfg(windows)]
                cmd.creation_flags(CREATE_NO_WINDOW);

                let Ok(spawned) = cmd.spawn() else {
                    let _ = fs::remove_file(&bg_part);
                    return;
                };
                {
                    let mut guard = bg_child.lock().unwrap_or_else(|p| p.into_inner());
                    if bg_cancelled.load(Ordering::Acquire) {
                        let mut c = spawned;
                        let _ = c.kill();
                        let _ = c.wait();
                        let _ = fs::remove_file(&bg_part);
                        return;
                    }
                    *guard = Some(spawned);
                }

                let status_ok = loop {
                    if bg_cancelled.load(Ordering::Acquire) {
                        if let Some(mut c) =
                            bg_child.lock().unwrap_or_else(|p| p.into_inner()).take()
                        {
                            let _ = c.kill();
                            let _ = c.wait();
                        }
                        break false;
                    }
                    let done = {
                        let mut guard = bg_child.lock().unwrap_or_else(|p| p.into_inner());
                        match guard.as_mut() {
                            Some(c) => match c.try_wait() {
                                Ok(Some(st)) => {
                                    *guard = None;
                                    Some(st.success())
                                }
                                Ok(None) => None,
                                Err(_) => {
                                    *guard = None;
                                    Some(false)
                                }
                            },
                            None => Some(false),
                        }
                    };
                    if let Some(ok) = done {
                        break ok;
                    }
                    thread::sleep(std::time::Duration::from_millis(80));
                };

                if status_ok
                    && !bg_cancelled.load(Ordering::Acquire)
                    && is_valid_cached_file(&bg_part, expected_size)
                {
                    if fs::rename(&bg_part, &bg_final).is_ok() {
                        bg_completed.store(true, Ordering::Release);
                        enforce_lru_budget(&bg_dir, max_bytes);
                        return;
                    }
                }
                let _ = fs::remove_file(&bg_part);
            });

        Self {
            final_path,
            part_path,
            total_bytes: stream.size_bytes,
            completed,
            cancelled,
            child,
        }
    }

    pub(crate) fn cached_ready_path(&self) -> Option<&Path> {
        if self.completed.load(Ordering::Acquire) && self.final_path.is_file() {
            Some(&self.final_path)
        } else {
            None
        }
    }

    pub(crate) fn estimated_buffered_ms(
        &self,
        duration_ms: Option<u64>,
        position_ms: u64,
    ) -> Option<u64> {
        let dur = duration_ms?;
        if dur == 0 {
            return Some(0);
        }
        if self.completed.load(Ordering::Acquire) {
            return Some(dur);
        }
        let downloaded = fs::metadata(&self.part_path).ok()?.len();
        let total = self.total_bytes?;
        if total == 0 {
            return None;
        }
        let scaled = ((u128::from(dur) * u128::from(downloaded)) / u128::from(total)) as u64;
        Some(scaled.min(dur).max(position_ms.min(dur)))
    }

    pub(crate) fn cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
        if let Some(mut c) = self.child.lock().unwrap_or_else(|p| p.into_inner()).take() {
            let _ = c.kill();
            let _ = c.wait();
        }
        let _ = fs::remove_file(&self.part_path);
    }
}

impl Drop for StreamCacheHandle {
    fn drop(&mut self) {
        if !self.completed.load(Ordering::Acquire) {
            self.cancel();
        }
    }
}

fn is_valid_cached_file(path: &Path, expected_size: Option<u64>) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() || meta.len() < 4096 {
        return false;
    }
    if let Some(expected) = expected_size
        && expected > 8192
        && meta.len() < expected.saturating_mul(95) / 100
    {
        return false;
    }
    true
}

fn sanitize_ext(hint: Option<&str>) -> String {
    let cleaned: String = hint
        .unwrap_or("bin")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect::<String>()
        .to_ascii_lowercase();
    if cleaned.is_empty() {
        "bin".to_string()
    } else {
        cleaned
    }
}

fn sanitize_key(raw: &str) -> String {
    raw.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .take(96)
        .collect()
}

fn touch_file_mtime(path: &Path) {
    let _ = fs::OpenOptions::new().write(true).open(path);
}

fn enforce_lru_budget(dir: &Path, max_bytes: u64) {
    if max_bytes == 0 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, u64, u128)> = Vec::new();
    let mut total: u64 = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.starts_with('.'))
        {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let len = meta.len();
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_nanos());
        total = total.saturating_add(len);
        files.push((path, len, mtime));
    }
    if total <= max_bytes {
        return;
    }
    files.sort_by_key(|f| f.2);
    for (path, len, _) in files {
        if total <= max_bytes {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(len);
        }
    }
    let _ = SystemTime::now();
}
