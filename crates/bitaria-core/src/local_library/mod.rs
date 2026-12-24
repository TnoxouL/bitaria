mod aggregate;
mod containers;
pub mod cue;
mod mp4_ogg;
pub mod tag_io;
mod tags;

use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use bitaria_protocol::ReplayGainInfo;
use serde::{Deserialize, Serialize};

use aggregate::sort_tracks;
pub use aggregate::{aggregate_albums, aggregate_artists};
use containers::{parse_flac_reader, parse_mp3_reader, parse_ncm_file, parse_wav_reader};
use mp4_ogg::{parse_mp4_or_aac_reader, parse_ogg_reader};

pub(super) const MAX_TAG_PAYLOAD_BYTES: usize = 4 * 1024 * 1024;
pub(super) const MAX_OGG_TAIL_SCAN_BYTES: usize = 64 * 1024;
pub(super) const MAX_MP3_SYNC_SCAN_BYTES: usize = 128 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LocalTrackEntry {
    pub path: String,
    pub title: String,
    #[serde(default)]
    pub artists: Vec<String>,
    pub album: String,
    pub album_artist: Option<String>,
    pub track_number: Option<u32>,
    pub disc_number: Option<u32>,
    pub year: Option<u32>,
    pub duration_ms: Option<u64>,
    pub format: String,
    pub sample_rate_hz: Option<u32>,
    pub bit_depth: Option<u16>,
    pub channels: Option<u16>,
    pub file_size_bytes: u64,
    #[serde(default)]
    pub cover_data_url: Option<String>,
    #[serde(default)]
    pub replay_gain: Option<ReplayGainInfo>,
    #[serde(default)]
    pub cue_start_ms: Option<u64>,
    #[serde(default)]
    pub cue_end_ms: Option<u64>,
    #[serde(default)]
    pub cue_sheet_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LocalAlbumGroup {
    pub key: String,
    pub title: String,
    pub album_artist: Option<String>,
    pub track_count: usize,
    pub total_duration_ms: u64,
    #[serde(default)]
    pub tracks: Vec<LocalTrackEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocalArtistGroup {
    pub name: String,
    pub track_count: usize,
    pub album_count: usize,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct LocalLibrarySnapshot {
    #[serde(default)]
    pub folders: Vec<String>,
    #[serde(default)]
    pub tracks: Vec<LocalTrackEntry>,
    #[serde(default)]
    pub albums: Vec<LocalAlbumGroup>,
    #[serde(default)]
    pub artists: Vec<LocalArtistGroup>,
    pub last_scan_unix_ms: Option<u64>,
    #[serde(default)]
    pub skipped_files: Vec<String>,
}

#[derive(Debug, Default)]
pub(super) struct ParsedMetadata {
    pub title: Option<String>,
    pub artists: Vec<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub track_number: Option<u32>,
    pub disc_number: Option<u32>,
    pub year: Option<u32>,
    pub duration_ms: Option<u64>,
    pub sample_rate_hz: Option<u32>,
    pub bit_depth: Option<u16>,
    pub channels: Option<u16>,
}

pub fn load_local_library_cache(path: &Path) -> (LocalLibrarySnapshot, Option<String>) {
    crate::preferences::load_json_or_default(path, "local library cache")
}

pub fn save_local_library_cache(
    path: &Path,
    snapshot: &LocalLibrarySnapshot,
) -> std::io::Result<()> {
    crate::preferences::save_json_atomic(path, snapshot)
}

pub fn is_supported_audio_extension(ext: &str) -> bool {
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "flac"
            | "ncm"
            | "wav"
            | "alac"
            | "m4a"
            | "mp3"
            | "ogg"
            | "ape"
            | "dsf"
            | "aiff"
            | "aif"
            | "aac"
            | "wv"
    )
}

pub fn scan_local_folders(folders: &[String]) -> LocalLibrarySnapshot {
    let mut visited_dirs: HashSet<PathBuf> = HashSet::new();
    let mut seen_files: HashSet<PathBuf> = HashSet::new();
    let mut cue_files: Vec<PathBuf> = Vec::new();
    let mut tracks: Vec<LocalTrackEntry> = Vec::new();
    let mut skipped_files: Vec<String> = Vec::new();

    for folder in folders {
        let root = PathBuf::from(folder);
        if !root.exists() {
            skipped_files.push(format!("{folder}: directory does not exist"));
            continue;
        }
        if !root.is_dir() {
            skipped_files.push(format!("{folder}: path is not a directory"));
            continue;
        }
        let mut stack = vec![root];
        while let Some(dir) = stack.pop() {
            let canonical_dir = match fs::canonicalize(&dir) {
                Ok(p) => p,
                Err(err) => {
                    skipped_files.push(format!("{}: {err}", dir.display()));
                    continue;
                }
            };
            if !visited_dirs.insert(canonical_dir) {
                continue;
            }
            let entries = match fs::read_dir(&dir) {
                Ok(rd) => rd,
                Err(err) => {
                    skipped_files.push(format!("{}: {err}", dir.display()));
                    continue;
                }
            };
            for entry_res in entries {
                let entry = match entry_res {
                    Ok(e) => e,
                    Err(err) => {
                        skipped_files.push(format!("{}: {err}", dir.display()));
                        continue;
                    }
                };
                let path = entry.path();
                let meta = match fs::metadata(&path) {
                    Ok(m) => m,
                    Err(err) => {
                        skipped_files.push(format!("{}: {err}", path.display()));
                        continue;
                    }
                };
                if meta.is_dir() {
                    stack.push(path);
                    continue;
                }
                if !meta.is_file() {
                    continue;
                }
                let Some(ext) = path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.to_ascii_lowercase())
                else {
                    continue;
                };
                if ext == "cue" {
                    cue_files.push(path);
                    continue;
                }
                if !is_supported_audio_extension(&ext) {
                    continue;
                }
                let dedup_path = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
                if !seen_files.insert(dedup_path) {
                    continue;
                }
                match parse_audio_file(&path, &ext, meta.len()) {
                    Ok(track) => tracks.push(track),
                    Err(reason) => {
                        skipped_files.push(format!("{}: {reason}", path.display()));
                    }
                }
            }
        }
    }

    cue::expand_cue_sheets(&cue_files, &mut tracks, &mut skipped_files);
    sort_tracks(&mut tracks);
    let albums = aggregate_albums(&tracks);
    let artists = aggregate_artists(&tracks);

    LocalLibrarySnapshot {
        folders: folders.to_vec(),
        tracks,
        albums,
        artists,
        last_scan_unix_ms: Some(current_unix_ms()),
        skipped_files,
    }
}

fn current_unix_ms() -> u64 {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    u64::try_from(millis).unwrap_or(u64::MAX)
}

pub(super) fn read_up_to<R: Read>(reader: &mut R, buf: &mut [u8]) -> usize {
    let mut total = 0;
    while total < buf.len() {
        match reader.read(&mut buf[total..]) {
            Ok(0) => break,
            Ok(n) => total += n,
            Err(_) => break,
        }
    }
    total
}

fn parse_audio_file(
    path: &Path,
    ext: &str,
    file_size_bytes: u64,
) -> Result<LocalTrackEntry, String> {
    let parsed = match ext {
        "ncm" => parse_ncm_file(path)?,
        "flac" => {
            let file = File::open(path).map_err(|e| e.to_string())?;
            let mut reader = BufReader::new(file);
            parse_flac_reader(&mut reader).unwrap_or_default()
        }
        "wav" => {
            let file = File::open(path).map_err(|e| e.to_string())?;
            let mut reader = BufReader::new(file);
            parse_wav_reader(&mut reader, file_size_bytes).unwrap_or_default()
        }
        "mp3" => {
            let file = File::open(path).map_err(|e| e.to_string())?;
            let mut reader = BufReader::new(file);
            parse_mp3_reader(&mut reader, file_size_bytes).unwrap_or_default()
        }
        "m4a" | "alac" | "aac" => {
            let file = File::open(path).map_err(|e| e.to_string())?;
            let mut reader = BufReader::new(file);
            parse_mp4_or_aac_reader(&mut reader, file_size_bytes, ext).unwrap_or_default()
        }
        "ogg" => {
            let file = File::open(path).map_err(|e| e.to_string())?;
            let mut reader = BufReader::new(file);
            parse_ogg_reader(&mut reader, file_size_bytes).unwrap_or_default()
        }
        _ => {
            File::open(path).map_err(|e| e.to_string())?;
            ParsedMetadata::default()
        }
    };

    let fallback_title = path
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.trim().is_empty())
        .or_else(|| path.file_name().and_then(|s| s.to_str()))
        .unwrap_or("Unknown Title")
        .to_string();

    let fallback_album = path
        .parent()
        .and_then(|p| p.file_name())
        .and_then(|s| s.to_str())
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Unknown Album")
        .to_string();

    let title = parsed
        .title
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback_title);

    let album = parsed
        .album
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback_album);

    Ok(LocalTrackEntry {
        path: path.to_string_lossy().into_owned(),
        title,
        artists: parsed.artists,
        album,
        album_artist: parsed.album_artist.filter(|s| !s.trim().is_empty()),
        track_number: parsed.track_number,
        disc_number: parsed.disc_number,
        year: parsed.year,
        duration_ms: parsed.duration_ms,
        format: ext.to_string(),
        sample_rate_hz: parsed.sample_rate_hz,
        bit_depth: parsed.bit_depth,
        channels: parsed.channels,
        file_size_bytes,
        cover_data_url: tag_io::extract_embedded_cover_data_url(path),
        replay_gain: tag_io::read_replay_gain_tags(path),
        cue_start_ms: None,
        cue_end_ms: None,
        cue_sheet_path: None,
    })
}
