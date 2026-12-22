use std::collections::{HashMap, HashSet};

use super::{LocalAlbumGroup, LocalArtistGroup, LocalTrackEntry};

pub fn aggregate_albums(tracks: &[LocalTrackEntry]) -> Vec<LocalAlbumGroup> {
    let mut groups: HashMap<String, (String, Option<String>, Vec<LocalTrackEntry>)> =
        HashMap::new();

    for track in tracks {
        let (key, album_title, album_artist) = album_group_key_and_labels(track);
        let entry = groups
            .entry(key)
            .or_insert_with(|| (album_title, album_artist, Vec::new()));
        if entry.1.is_none() && track.album_artist.is_some() {
            entry.1 = track.album_artist.clone();
        }
        entry.2.push(track.clone());
    }

    let mut albums: Vec<LocalAlbumGroup> = groups
        .into_iter()
        .map(|(key, (title, album_artist, mut group_tracks))| {
            group_tracks.sort_by(|a, b| {
                (
                    a.disc_number.unwrap_or(u32::MAX),
                    a.track_number.unwrap_or(u32::MAX),
                    a.title.to_lowercase(),
                    &a.path,
                )
                    .cmp(&(
                        b.disc_number.unwrap_or(u32::MAX),
                        b.track_number.unwrap_or(u32::MAX),
                        b.title.to_lowercase(),
                        &b.path,
                    ))
            });
            let track_count = group_tracks.len();
            let total_duration_ms = group_tracks
                .iter()
                .filter_map(|t| t.duration_ms)
                .fold(0_u64, u64::saturating_add);
            LocalAlbumGroup {
                key,
                title,
                album_artist,
                track_count,
                total_duration_ms,
                tracks: group_tracks,
            }
        })
        .collect();

    albums.sort_by(|a, b| {
        (
            a.title.to_lowercase(),
            a.album_artist.as_deref().unwrap_or("").to_lowercase(),
            &a.key,
        )
            .cmp(&(
                b.title.to_lowercase(),
                b.album_artist.as_deref().unwrap_or("").to_lowercase(),
                &b.key,
            ))
    });
    albums
}

pub fn aggregate_artists(tracks: &[LocalTrackEntry]) -> Vec<LocalArtistGroup> {
    struct ArtistAcc {
        display_name: String,
        track_count: usize,
        album_keys: HashSet<String>,
    }

    let mut map: HashMap<String, ArtistAcc> = HashMap::new();
    for track in tracks {
        let (album_key, _, _) = album_group_key_and_labels(track);
        let mut names: Vec<&str> = track
            .artists
            .iter()
            .map(String::as_str)
            .filter(|s| !s.trim().is_empty())
            .collect();
        if names.is_empty()
            && let Some(aa) = track.album_artist.as_deref()
            && !aa.trim().is_empty()
        {
            names.push(aa);
        }
        if names.is_empty() {
            names.push("Unknown Artist");
        }
        let mut seen_for_track = HashSet::new();
        for raw_name in names {
            let trimmed = raw_name.trim();
            let norm = normalize_label(trimmed);
            if !seen_for_track.insert(norm.clone()) {
                continue;
            }
            let acc = map.entry(norm).or_insert_with(|| ArtistAcc {
                display_name: trimmed.to_string(),
                track_count: 0,
                album_keys: HashSet::new(),
            });
            acc.track_count += 1;
            acc.album_keys.insert(album_key.clone());
        }
    }

    let mut out: Vec<LocalArtistGroup> = map
        .into_values()
        .map(|acc| LocalArtistGroup {
            name: acc.display_name,
            track_count: acc.track_count,
            album_count: acc.album_keys.len(),
        })
        .collect();

    out.sort_by(|a, b| (a.name.to_lowercase(), &a.name).cmp(&(b.name.to_lowercase(), &b.name)));
    out
}

pub(super) fn sort_tracks(tracks: &mut [LocalTrackEntry]) {
    tracks.sort_by(|a, b| {
        (
            a.album.to_lowercase(),
            a.disc_number.unwrap_or(u32::MAX),
            a.track_number.unwrap_or(u32::MAX),
            a.title.to_lowercase(),
            &a.path,
        )
            .cmp(&(
                b.album.to_lowercase(),
                b.disc_number.unwrap_or(u32::MAX),
                b.track_number.unwrap_or(u32::MAX),
                b.title.to_lowercase(),
                &b.path,
            ))
    });
}

fn album_group_key_and_labels(track: &LocalTrackEntry) -> (String, String, Option<String>) {
    let album_title = if track.album.trim().is_empty() {
        "Unknown Album".to_string()
    } else {
        track.album.trim().to_string()
    };
    let effective_artist = track
        .album_artist
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            track
                .artists
                .iter()
                .map(String::as_str)
                .find(|s| !s.trim().is_empty())
        })
        .map(|s| s.trim().to_string());
    let norm_album = normalize_label(&album_title);
    let norm_artist = effective_artist
        .as_deref()
        .map(normalize_label)
        .unwrap_or_default();
    let key = format!("{norm_album}::{norm_artist}");
    (key, album_title, effective_artist)
}

fn normalize_label(raw: &str) -> String {
    raw.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}
