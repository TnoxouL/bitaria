use std::io::Cursor;
use std::path::Path;

use lofty::config::WriteOptions;
use lofty::file::TaggedFileExt;
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::probe::Probe;
use lofty::tag::{Accessor, Tag, TagExt};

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
