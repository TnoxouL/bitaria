use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use super::LocalTrackEntry;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CueTrackSpec {
    pub track_number: u32,
    pub title: String,
    pub performer: Option<String>,
    pub file_name: String,
    pub start_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedCueSheet {
    pub album_title: Option<String>,
    pub album_performer: Option<String>,
    pub year: Option<u32>,
    pub tracks: Vec<CueTrackSpec>,
}

fn strip_quotes(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() >= 2 && trimmed.starts_with('"') && trimmed.ends_with('"') {
        trimmed[1..trimmed.len() - 1].trim().to_string()
    } else {
        trimmed.to_string()
    }
}

fn parse_cue_timestamp_ms(raw: &str) -> Option<u64> {
    let parts: Vec<&str> = raw.trim().split(':').collect();
    if parts.len() != 3 {
        return None;
    }
    let minutes: u64 = parts[0].trim().parse().ok()?;
    let seconds: u64 = parts[1].trim().parse().ok()?;
    let frames: u64 = parts[2].trim().parse().ok()?;
    let total_ms = minutes
        .saturating_mul(60_000)
        .saturating_add(seconds.saturating_mul(1_000))
        .saturating_add(frames.saturating_mul(1_000) / 75);
    Some(total_ms)
}

fn extract_file_name(rest: &str) -> Option<String> {
    let trimmed = rest.trim();
    if let Some(after_quote) = trimmed.strip_prefix('"') {
        let end = after_quote.find('"')?;
        let name = after_quote[..end].trim();
        if !name.is_empty() {
            return Some(name.to_string());
        }
        return None;
    }
    let first = trimmed.split_whitespace().next()?;
    if first.is_empty() {
        None
    } else {
        Some(first.to_string())
    }
}

pub fn parse_cue_sheet_text(content: &str) -> ParsedCueSheet {
    let cleaned = content.strip_prefix('\u{feff}').unwrap_or(content);
    let mut album_title: Option<String> = None;
    let mut album_performer: Option<String> = None;
    let mut year: Option<u32> = None;
    let mut current_file: Option<String> = None;
    let mut current_track: Option<(u32, Option<String>, Option<String>, Option<u64>, String)> = None;
    let mut tracks: Vec<CueTrackSpec> = Vec::new();

    let flush_track = |cur: &mut Option<(u32, Option<String>, Option<String>, Option<u64>, String)>,
                       out: &mut Vec<CueTrackSpec>| {
        if let Some((num, title, perf, start_ms, file_name)) = cur.take()
            && let Some(ms) = start_ms
        {
            out.push(CueTrackSpec {
                track_number: num,
                title: title.unwrap_or_else(|| format!("Track {num:02}")),
                performer: perf,
                file_name,
                start_ms: ms,
            });
        }
    };

    for raw_line in cleaned.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let mut parts = line.splitn(2, char::is_whitespace);
        let cmd = parts.next().unwrap_or("").to_ascii_uppercase();
        let rest = parts.next().unwrap_or("").trim();

        match cmd.as_str() {
            "REM" => {
                let mut rem_parts = rest.splitn(2, char::is_whitespace);
                let key = rem_parts.next().unwrap_or("").to_ascii_uppercase();
                let val = rem_parts.next().unwrap_or("").trim();
                if key == "DATE" && year.is_none() {
                    let digits: String = val.chars().take(4).collect();
                    if let Ok(parsed_year) = digits.parse::<u32>() {
                        year = Some(parsed_year);
                    }
                }
            }
            "FILE" => {
                flush_track(&mut current_track, &mut tracks);
                current_file = extract_file_name(rest);
            }
            "TRACK" => {
                flush_track(&mut current_track, &mut tracks);
                let mut tparts = rest.split_whitespace();
                let num = tparts.next().and_then(|s| s.parse::<u32>().ok());
                let kind = tparts.next().unwrap_or("").to_ascii_uppercase();
                if let (Some(n), Some(file_name)) = (num, current_file.clone())
                    && kind == "AUDIO"
                {
                    current_track = Some((n, None, None, None, file_name));
                }
            }
            "TITLE" => {
                let val = strip_quotes(rest);
                if !val.is_empty() {
                    if let Some(ref mut cur) = current_track {
                        cur.1 = Some(val);
                    } else if album_title.is_none() {
                        album_title = Some(val);
                    }
                }
            }
            "PERFORMER" => {
                let val = strip_quotes(rest);
                if !val.is_empty() {
                    if let Some(ref mut cur) = current_track {
                        cur.2 = Some(val);
                    } else if album_performer.is_none() {
                        album_performer = Some(val);
                    }
                }
            }
            "INDEX" => {
                let mut iparts = rest.split_whitespace();
                let idx_code = iparts.next().unwrap_or("");
                let ts = iparts.next().unwrap_or("");
                if idx_code == "01"
                    && let Some(ref mut cur) = current_track
                    && let Some(ms) = parse_cue_timestamp_ms(ts)
                {
                    cur.3 = Some(ms);
                }
            }
            _ => {}
        }
    }
    flush_track(&mut current_track, &mut tracks);

    ParsedCueSheet {
        album_title,
        album_performer,
        year,
        tracks,
    }
}

fn decode_cue_bytes(bytes: &[u8]) -> String {
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return utf8.to_string();
    }
    String::from_utf8_lossy(bytes).into_owned()
}

pub fn expand_cue_sheets(
    cue_files: &[PathBuf],
    tracks: &mut Vec<LocalTrackEntry>,
    skipped_files: &mut Vec<String>,
) {
    if cue_files.is_empty() {
        return;
    }

    let mut by_canonical: HashMap<PathBuf, LocalTrackEntry> = HashMap::new();
    for track in tracks.iter() {
        let p = PathBuf::from(&track.path);
        let key = fs::canonicalize(&p).unwrap_or(p);
        by_canonical.insert(key, track.clone());
    }

    let mut replaced_sources: HashSet<PathBuf> = HashSet::new();
    let mut expanded_entries: Vec<LocalTrackEntry> = Vec::new();

    for cue_path in cue_files {
        let Ok(bytes) = fs::read(cue_path) else {
            skipped_files.push(format!("{}: unable to read cue sheet", cue_path.display()));
            continue;
        };
        let sheet = parse_cue_sheet_text(&decode_cue_bytes(&bytes));
        if sheet.tracks.is_empty() {
            continue;
        }
        let Some(cue_dir) = cue_path.parent() else {
            continue;
        };

        let mut grouped: Vec<(PathBuf, Vec<CueTrackSpec>)> = Vec::new();
        for spec in sheet.tracks {
            let candidate = cue_dir.join(&spec.file_name);
            let resolved = if candidate.is_file() {
                candidate
            } else {
                let stem = Path::new(&spec.file_name)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("");
                let mut found = None;
                for ext in ["flac", "wav", "ape", "wv", "alac", "m4a", "mp3"] {
                    let alt = cue_dir.join(format!("{stem}.{ext}"));
                    if alt.is_file() {
                        found = Some(alt);
                        break;
                    }
                }
                match found {
                    Some(p) => p,
                    None => continue,
                }
            };
            let canon = fs::canonicalize(&resolved).unwrap_or(resolved);
            if let Some((_, list)) = grouped.iter_mut().find(|(k, _)| k == &canon) {
                list.push(spec);
            } else {
                grouped.push((canon, vec![spec]));
            }
        }

        for (audio_canon, specs) in grouped {
            let Some(base) = by_canonical.get(&audio_canon) else {
                continue;
            };
            replaced_sources.insert(audio_canon.clone());
            let total_ms = base.duration_ms;
            let cue_path_str = cue_path.to_string_lossy().into_owned();
            for (idx, spec) in specs.iter().enumerate() {
                let end_ms = specs
                    .get(idx + 1)
                    .map(|next| next.start_ms)
                    .or(total_ms);
                let dur_ms = end_ms.map(|e| e.saturating_sub(spec.start_ms));
                let artist = spec
                    .performer
                    .clone()
                    .or_else(|| sheet.album_performer.clone())
                    .filter(|s| !s.trim().is_empty());
                let artists = match artist {
                    Some(a) => vec![a],
                    None => base.artists.clone(),
                };
                expanded_entries.push(LocalTrackEntry {
                    path: base.path.clone(),
                    title: spec.title.clone(),
                    artists,
                    album: sheet
                        .album_title
                        .clone()
                        .unwrap_or_else(|| base.album.clone()),
                    album_artist: sheet
                        .album_performer
                        .clone()
                        .or_else(|| base.album_artist.clone()),
                    track_number: Some(spec.track_number),
                    disc_number: base.disc_number,
                    year: sheet.year.or(base.year),
                    duration_ms: dur_ms,
                    format: base.format.clone(),
                    sample_rate_hz: base.sample_rate_hz,
                    bit_depth: base.bit_depth,
                    channels: base.channels,
                    file_size_bytes: base.file_size_bytes,
                    cover_data_url: base.cover_data_url.clone(),
                    replay_gain: base.replay_gain.clone(),
                    cue_start_ms: Some(spec.start_ms),
                    cue_end_ms: end_ms,
                    cue_sheet_path: Some(cue_path_str.clone()),
                });
            }
        }
    }

    if !replaced_sources.is_empty() {
        tracks.retain(|t| {
            let p = PathBuf::from(&t.path);
            let key = fs::canonicalize(&p).unwrap_or(p);
            !replaced_sources.contains(&key)
        });
        tracks.extend(expanded_entries);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_standard_cue_sheet_with_timestamps() {
        let sample = concat!(
            "\u{feff}REM DATE 2024\n",
            "PERFORMER \"Yorushika\"\n",
            "TITLE \"Gentou\"\n",
            "FILE \"Gentou.flac\" WAVE\n",
            "  TRACK 01 AUDIO\n",
            "    TITLE \"Natsu no Shouzou\"\n",
            "    INDEX 01 00:00:00\n",
            "  TRACK 02 AUDIO\n",
            "    TITLE \"Miyako Ochi\"\n",
            "    PERFORMER \"n-buna\"\n",
            "    INDEX 01 04:12:37\n",
        );
        let sheet = parse_cue_sheet_text(sample);
        assert_eq!(sheet.album_title.as_deref(), Some("Gentou"));
        assert_eq!(sheet.album_performer.as_deref(), Some("Yorushika"));
        assert_eq!(sheet.year, Some(2024));
        assert_eq!(sheet.tracks.len(), 2);
        assert_eq!(sheet.tracks[0].start_ms, 0);
        assert_eq!(sheet.tracks[1].start_ms, 4 * 60_000 + 12 * 1_000 + 37 * 1_000 / 75);
        assert_eq!(sheet.tracks[1].performer.as_deref(), Some("n-buna"));
    }
}
