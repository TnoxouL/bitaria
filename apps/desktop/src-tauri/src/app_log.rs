use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use bitaria_core::{CoreEvent, PlayableItem, default_desktop_config_dir};

const MAX_LOG_FILE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_ROTATED_FILES: usize = 3;

static LOG_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

pub fn logs_dir_path() -> PathBuf {
    default_desktop_config_dir().join("logs")
}

pub fn active_log_file_path() -> PathBuf {
    logs_dir_path().join("bitaria.log")
}

fn sanitize_sensitive(raw: &str) -> String {
    let mut out = raw.replace(['\r', '\n'], " ");
    for key in [
        "MUSIC_U=",
        "__csrf=",
        "qm_keyst=",
        "qqmusic_key=",
        "p_skey=",
        "skey=",
        "pt4_token=",
        "qrsig=",
        "vkey=",
    ] {
        let mut search_from = 0;
        while let Some(rel) = out[search_from..].find(key) {
            let start = search_from + rel + key.len();
            let end = out[start..]
                .find(|c: char| matches!(c, ';' | '&' | ' ' | '"' | '\'' | ')'))
                .map(|i| start + i)
                .unwrap_or(out.len());
            out.replace_range(start..end, "***");
            search_from = start + 3;
        }
    }
    out
}

fn format_utc_timestamp() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let days = secs / 86_400;
    let rem = secs % 86_400;
    let h = rem / 3_600;
    let m = (rem % 3_600) / 60;
    let s = rem % 60;

    let z = days as i64 + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if mo <= 2 { y + 1 } else { y };
    format!("{year:04}-{mo:02}-{d:02}T{h:02}:{m:02}:{s:02}Z")
}

fn rotate_if_needed(path: &PathBuf) {
    let Ok(meta) = fs::metadata(path) else {
        return;
    };
    if meta.len() < MAX_LOG_FILE_BYTES {
        return;
    }
    let dir = logs_dir_path();
    for idx in (1..=MAX_ROTATED_FILES).rev() {
        let dst = dir.join(format!("bitaria.log.{idx}"));
        if idx == MAX_ROTATED_FILES {
            let _ = fs::remove_file(&dst);
        }
        let src = if idx == 1 {
            path.clone()
        } else {
            dir.join(format!("bitaria.log.{}", idx - 1))
        };
        if src.exists() {
            let _ = fs::rename(&src, &dst);
        }
    }
}

pub fn write_log(level: &str, category: &str, message: &str) {
    let lock = LOG_LOCK.get_or_init(|| Mutex::new(()));
    let _guard = lock.lock().unwrap_or_else(|p| p.into_inner());
    let dir = logs_dir_path();
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let path = active_log_file_path();
    rotate_if_needed(&path);
    let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) else {
        return;
    };
    let ts = format_utc_timestamp();
    let lvl = level.trim().to_ascii_uppercase();
    let cat = category.trim();
    let body = sanitize_sensitive(message.trim());
    let _ = writeln!(file, "[{ts}] [{lvl}] [{cat}] {body}");
}

pub fn init_startup_log() {
    write_log(
        "INFO",
        "app",
        &format!(
            "BitAria v{} starting (os={}, arch={}, log_file={})",
            env!("CARGO_PKG_VERSION"),
            std::env::consts::OS,
            std::env::consts::ARCH,
            active_log_file_path().display()
        ),
    );
}

pub fn log_core_event(evt: &CoreEvent) {
    match evt {
        CoreEvent::CoreError { message } => {
            write_log("ERROR", "core", message);
        }
        CoreEvent::TrackChanged {
            item, signal_path, ..
        } => {
            let desc = match item {
                PlayableItem::ProviderTrack { track } => {
                    format!("{}:{} - {}", track.provider_id, track.id, track.title)
                }
                PlayableItem::LocalFile { path, .. } => format!("local:{path}"),
            };
            let fmt_str = signal_path
                .authoritative_format
                .as_ref()
                .map(|f| {
                    format!(
                        "{} {}Hz/{}bit",
                        f.codec_name, f.sample_rate_hz, f.valid_bits
                    )
                })
                .unwrap_or_else(|| "unknown".to_string());
            let diag = if !signal_path.external_host_connected {
                signal_path
                    .host_diagnostic
                    .as_deref()
                    .map(|reason| format!(" reason={reason}"))
                    .unwrap_or_default()
            } else {
                String::new()
            };
            write_log(
                "INFO",
                "playback",
                &format!(
                    "track_changed={} fmt={} direct={}{}",
                    desc, fmt_str, signal_path.external_host_connected, diag
                ),
            );
        }
        CoreEvent::StreamRecovered { item, position_ms } => {
            let desc = match item {
                PlayableItem::ProviderTrack { track } => {
                    format!("{}:{} - {}", track.provider_id, track.id, track.title)
                }
                PlayableItem::LocalFile { path, .. } => format!("local:{path}"),
            };
            write_log(
                "WARN",
                "playback",
                &format!("stream_recovered={} pos_ms={position_ms}", desc),
            );
        }
        CoreEvent::AuthChanged { status } => {
            write_log(
                "INFO",
                "auth",
                &format!(
                    "auth_changed logged_in={} uid={:?} vip={:?}",
                    status.logged_in, status.user_id, status.vip_type
                ),
            );
        }
        CoreEvent::Progress { .. } | CoreEvent::SettingsChanged { .. } => {}
    }
}

#[tauri::command]
pub fn log_client_event(level: String, category: String, message: String) {
    write_log(&level, &category, &message);
}

#[tauri::command]
pub fn open_logs_dir() -> Result<String, String> {
    let dir = logs_dir_path();
    fs::create_dir_all(&dir).map_err(|err| format!("创建日志目录失败：{err}"))?;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(&dir)
            .spawn()
            .map_err(|err| format!("打开日志目录失败：{err}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&dir)
            .spawn()
            .map_err(|err| format!("打开日志目录失败：{err}"))?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(&dir)
            .spawn()
            .map_err(|err| format!("打开日志目录失败：{err}"))?;
    }
    Ok(dir.to_string_lossy().into_owned())
}
