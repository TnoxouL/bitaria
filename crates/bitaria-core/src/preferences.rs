use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use bitaria_protocol::PlayableItem;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::config::PlaybackSettings;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PersistedPlaybackSession {
    #[serde(default)]
    pub items: Vec<PlayableItem>,
    #[serde(default)]
    pub current_index: Option<usize>,
    #[serde(default)]
    pub position_ms: u64,
}

static TEMP_FILE_SEQ: AtomicU64 = AtomicU64::new(1);

pub fn load_json_or_default<T>(path: &Path, label: &str) -> (T, Option<String>)
where
    T: DeserializeOwned + Default,
{
    match fs::read(path) {
        Ok(bytes) => match serde_json::from_slice::<T>(&bytes) {
            Ok(parsed) => (parsed, None),
            Err(err) => {
                let backup_note = match create_corrupted_backup(path) {
                    Some(bak) => format!(" (backed up to {})", bak.display()),
                    None => String::new(),
                };
                let msg = format!(
                    "corrupted {label} at {}{backup_note}: {err}",
                    path.display()
                );
                (T::default(), Some(msg))
            }
        },
        Err(err) if err.kind() == ErrorKind::NotFound => (T::default(), None),
        Err(err) => {
            let msg = format!("failed reading {label} at {}: {err}", path.display());
            (T::default(), Some(msg))
        }
    }
}

pub fn save_json_atomic<T>(path: &Path, value: &T) -> std::io::Result<()>
where
    T: Serialize,
{
    let parent = match path.parent() {
        Some(dir) if !dir.as_os_str().is_empty() => {
            fs::create_dir_all(dir)?;
            dir
        }
        _ => Path::new("."),
    };

    let bytes = serde_json::to_vec_pretty(value).map_err(std::io::Error::other)?;
    let seq = TEMP_FILE_SEQ.fetch_add(1, Ordering::Relaxed);
    let file_name = path.file_name().and_then(|n| n.to_str()).unwrap_or("state");
    let tmp_path = parent.join(format!(".{file_name}.tmp.{}.{seq}", std::process::id()));

    let write_res = (|| -> std::io::Result<()> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;
        file.write_all(&bytes)?;
        file.flush()?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    Ok(())
}

pub fn load_preferences(path: &Path) -> (PlaybackSettings, Option<String>) {
    load_json_or_default(path, "preferences")
}

pub fn save_preferences(path: &Path, settings: &PlaybackSettings) -> std::io::Result<()> {
    save_json_atomic(path, settings)
}

pub fn load_playback_session(path: &Path) -> (PersistedPlaybackSession, Option<String>) {
    load_json_or_default(path, "playback session")
}

pub fn save_playback_session(
    path: &Path,
    session: &PersistedPlaybackSession,
) -> std::io::Result<()> {
    save_json_atomic(path, session)
}

fn create_corrupted_backup(path: &Path) -> Option<PathBuf> {
    let mut bak_os = path.as_os_str().to_os_string();
    bak_os.push(".bak");
    let bak_path = PathBuf::from(bak_os);
    fs::copy(path, &bak_path).ok().map(|_| bak_path)
}
