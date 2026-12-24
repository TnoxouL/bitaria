use std::io::Cursor;
use std::path::Path;

use bitaria_protocol::ReplayGainInfo;
use lofty::config::WriteOptions;
use lofty::file::TaggedFileExt;
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, ItemKey, ItemValue, Tag, TagExt, TagItem};

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0];
        let b1 = if chunk.len() > 1 { chunk[1] } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] } else { 0 };
        out.push(TABLE[(b0 >> 2) as usize] as char);
        out.push(TABLE[(((b0 & 0x03) << 4) | (b1 >> 4)) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(((b1 & 0x0f) << 2) | (b2 >> 6)) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(b2 & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

pub fn write_audio_metadata(
    path: &Path,
    title: &str,
    artist: &str,
    album: Option<&str>,
    cover_bytes: Option<&[u8]>,
) -> Result<(), String> {
    let mut tagged = Probe::open(path)
        .map_err(|e| format!("open audio for tagging failed: {e}"))?
        .read()
        .map_err(|e| format!("read audio for tagging failed: {e}"))?;

    let tag_type = tagged.primary_tag_type();
    if tagged.tag(tag_type).is_none() {
        tagged.insert_tag(Tag::new(tag_type));
    }
    let Some(tag) = tagged.tag_mut(tag_type) else {
        return Err("failed creating primary tag".to_string());
    };

    if !title.trim().is_empty() {
        tag.set_title(title.trim().to_string());
    }
    if !artist.trim().is_empty() {
        tag.set_artist(artist.trim().to_string());
    }
    if let Some(alb) = album.map(str::trim).filter(|s| !s.is_empty()) {
        tag.set_album(alb.to_string());
    }
    if let Some(bytes) = cover_bytes
        && !bytes.is_empty()
    {
        let mut cursor = Cursor::new(bytes);
        if let Ok(mut pic) = Picture::from_reader(&mut cursor) {
            pic.set_pic_type(PictureType::CoverFront);
            tag.remove_picture_type(PictureType::CoverFront);
            tag.push_picture(pic);
        }
    }

    tag.save_to_path(path, WriteOptions::default())
        .map_err(|e| format!("save audio tags failed: {e}"))
}

pub fn extract_embedded_cover_data_url(path: &Path) -> Option<String> {
    let tagged = Probe::open(path).ok()?.read().ok()?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag())?;
    let pic = tag
        .pictures()
        .iter()
        .find(|p| p.pic_type() == PictureType::CoverFront)
        .or_else(|| tag.pictures().first())?;
    let data = pic.data();
    if data.is_empty() || data.len() > 768 * 1024 {
        return None;
    }
    let mime = match pic.mime_type() {
        Some(MimeType::Png) => "image/png",
        Some(MimeType::Gif) => "image/gif",
        Some(MimeType::Bmp) => "image/bmp",
        _ => "image/jpeg",
    };
    Some(format!("data:{mime};base64,{}", encode_base64(data)))
}

fn parse_rg_db(raw: &str) -> Option<f64> {
    let cleaned = raw
        .trim()
        .trim_end_matches("dB")
        .trim_end_matches("db")
        .trim_end_matches("DB")
        .trim();
    cleaned.parse::<f64>().ok().filter(|v| v.is_finite())
}

fn parse_rg_peak(raw: &str) -> Option<f64> {
    raw.trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite() && *v >= 0.0)
}

pub fn read_replay_gain_tags(path: &Path) -> Option<ReplayGainInfo> {
    let tagged = Probe::open(path).ok()?.read().ok()?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag())?;
    let mut info = ReplayGainInfo::default();
    for item in tag.items() {
        let Some(val) = item.value().text() else {
            continue;
        };
        match item.key() {
            ItemKey::ReplayGainTrackGain => info.track_gain_db = parse_rg_db(val),
            ItemKey::ReplayGainTrackPeak => info.track_peak = parse_rg_peak(val),
            ItemKey::ReplayGainAlbumGain => info.album_gain_db = parse_rg_db(val),
            ItemKey::ReplayGainAlbumPeak => info.album_peak = parse_rg_peak(val),
            ItemKey::Unknown(name) => match name.to_ascii_uppercase().as_str() {
                "REPLAYGAIN_TRACK_GAIN" => info.track_gain_db = parse_rg_db(val),
                "REPLAYGAIN_TRACK_PEAK" => info.track_peak = parse_rg_peak(val),
                "REPLAYGAIN_ALBUM_GAIN" => info.album_gain_db = parse_rg_db(val),
                "REPLAYGAIN_ALBUM_PEAK" => info.album_peak = parse_rg_peak(val),
                _ => {}
            },
            _ => {}
        }
    }
    if info.track_gain_db.is_some()
        || info.album_gain_db.is_some()
        || info.track_peak.is_some()
        || info.album_peak.is_some()
    {
        Some(info)
    } else {
        None
    }
}

pub fn write_replay_gain_tags(path: &Path, info: &ReplayGainInfo) -> Result<(), String> {
    let mut tagged = Probe::open(path)
        .map_err(|e| format!("open audio for replaygain failed: {e}"))?
        .read()
        .map_err(|e| format!("read audio for replaygain failed: {e}"))?;
    let tag_type = tagged.primary_tag_type();
    if tagged.tag(tag_type).is_none() {
        tagged.insert_tag(Tag::new(tag_type));
    }
    let Some(tag) = tagged.tag_mut(tag_type) else {
        return Err("failed creating primary tag".to_string());
    };

    if let Some(gain) = info.track_gain_db {
        tag.remove_key(&ItemKey::ReplayGainTrackGain);
        tag.insert(TagItem::new(
            ItemKey::ReplayGainTrackGain,
            ItemValue::Text(format!("{gain:+.2} dB")),
        ));
    }
    if let Some(peak) = info.track_peak {
        tag.remove_key(&ItemKey::ReplayGainTrackPeak);
        tag.insert(TagItem::new(
            ItemKey::ReplayGainTrackPeak,
            ItemValue::Text(format!("{peak:.6}")),
        ));
    }
    if let Some(gain) = info.album_gain_db {
        tag.remove_key(&ItemKey::ReplayGainAlbumGain);
        tag.insert(TagItem::new(
            ItemKey::ReplayGainAlbumGain,
            ItemValue::Text(format!("{gain:+.2} dB")),
        ));
    }
    if let Some(peak) = info.album_peak {
        tag.remove_key(&ItemKey::ReplayGainAlbumPeak);
        tag.insert(TagItem::new(
            ItemKey::ReplayGainAlbumPeak,
            ItemValue::Text(format!("{peak:.6}")),
        ));
    }

    tag.save_to_path(path, WriteOptions::default())
        .map_err(|e| format!("save replaygain tags failed: {e}"))
}
