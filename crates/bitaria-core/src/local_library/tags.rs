use super::ParsedMetadata;

pub(super) fn parse_vorbis_comment_block(buf: &[u8], meta: &mut ParsedMetadata) {
    if buf.len() < 8 {
        return;
    }
    let vendor_len = u32::from_le_bytes([buf[0], buf[1], buf[2], buf[3]]) as usize;
    let mut pos = match 4_usize.checked_add(vendor_len) {
        Some(p) if p + 4 <= buf.len() => p,
        _ => return,
    };
    let count = u32::from_le_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as usize;
    pos += 4;

    for _ in 0..count.min(4096) {
        if pos + 4 > buf.len() {
            break;
        }
        let item_len =
            u32::from_le_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as usize;
        pos += 4;
        if pos + item_len > buf.len() {
            break;
        }
        if let Ok(comment) = std::str::from_utf8(&buf[pos..pos + item_len])
            && let Some((key, val)) = comment.split_once('=')
        {
            apply_tag_pair(key.trim(), val.trim(), meta);
        }
        pos += item_len;
    }
}

fn apply_tag_pair(key: &str, val: &str, meta: &mut ParsedMetadata) {
    if val.is_empty() {
        return;
    }
    match key.to_ascii_uppercase().as_str() {
        "TITLE" => {
            if meta.title.is_none() {
                meta.title = Some(val.to_string());
            }
        }
        "ARTIST" => {
            push_unique_artist(&mut meta.artists, val);
        }
        "ALBUM" => {
            if meta.album.is_none() {
                meta.album = Some(val.to_string());
            }
        }
        "ALBUMARTIST" | "ALBUM ARTIST" => {
            if meta.album_artist.is_none() {
                meta.album_artist = Some(val.to_string());
            }
        }
        "TRACKNUMBER" => {
            if meta.track_number.is_none() {
                meta.track_number = parse_leading_u32(val);
            }
        }
        "DISCNUMBER" => {
            if meta.disc_number.is_none() {
                meta.disc_number = parse_leading_u32(val);
            }
        }
        "DATE" | "YEAR" => {
            if meta.year.is_none() {
                meta.year = parse_year(val);
            }
        }
        _ => {}
    }
}

pub(super) fn parse_wav_list_info(buf: &[u8], meta: &mut ParsedMetadata) {
    let mut pos = 0;
    while pos + 8 <= buf.len() {
        let id = &buf[pos..pos + 4];
        let size =
            u32::from_le_bytes([buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]]) as usize;
        pos += 8;
        if pos + size > buf.len() {
            break;
        }
        let text = decode_ascii_or_utf8_trimmed(&buf[pos..pos + size]);
        if !text.is_empty() {
            match id {
                b"INAM" if meta.title.is_none() => meta.title = Some(text),
                b"IART" => push_unique_artist(&mut meta.artists, &text),
                b"IPRD" if meta.album.is_none() => meta.album = Some(text),
                b"ICRD" if meta.year.is_none() => meta.year = parse_year(&text),
                b"ITRK" if meta.track_number.is_none() => {
                    meta.track_number = parse_leading_u32(&text)
                }
                _ => {}
            }
        }
        pos += size + (size % 2);
    }
}

pub(super) fn parse_id3v2_bytes(buf: &[u8], meta: &mut ParsedMetadata) -> Option<()> {
    if buf.len() < 10 || &buf[0..3] != b"ID3" {
        return None;
    }
    let version = buf[3];
    let flags = buf[5];
    let tag_size = synchsafe_u32(&buf[6..10]) as usize;
    let body_end = (10 + tag_size).min(buf.len());
    let body_raw = &buf[10..body_end];

    let decoded_unsync;
    let body = if (flags & 0x80) != 0 && version < 4 {
        decoded_unsync = undo_id3_unsync(body_raw);
        &decoded_unsync[..]
    } else {
        body_raw
    };

    let mut pos = 0;
    if (flags & 0x40) != 0 && version >= 3 && body.len() >= 4 {
        let ext_size = if version == 4 {
            synchsafe_u32(&body[0..4]) as usize
        } else {
            4 + u32::from_be_bytes([body[0], body[1], body[2], body[3]]) as usize
        };
        pos = ext_size.min(body.len());
    }

    if version == 2 {
        while pos + 6 <= body.len() {
            let id = &body[pos..pos + 3];
            if id == [0, 0, 0] {
                break;
            }
            let size =
                u32::from_be_bytes([0, body[pos + 3], body[pos + 4], body[pos + 5]]) as usize;
            pos += 6;
            if pos + size > body.len() {
                break;
            }
            let payload = &body[pos..pos + size];
            if let Ok(id_str) = std::str::from_utf8(id) {
                apply_id3_frame(id_str, payload, meta);
            }
            pos += size;
        }
        return Some(());
    }

    while pos + 10 <= body.len() {
        let id = &body[pos..pos + 4];
        if id == [0, 0, 0, 0] {
            break;
        }
        let size = if version == 4 {
            synchsafe_u32(&body[pos + 4..pos + 8]) as usize
        } else {
            u32::from_be_bytes([body[pos + 4], body[pos + 5], body[pos + 6], body[pos + 7]])
                as usize
        };
        let frame_flags = u16::from_be_bytes([body[pos + 8], body[pos + 9]]);
        pos += 10;
        if pos + size > body.len() {
            break;
        }
        let payload = &body[pos..pos + size];
        let effective_unsync;
        let payload_slice = if version == 4 && (frame_flags & 0x0002) != 0 {
            effective_unsync = undo_id3_unsync(payload);
            &effective_unsync[..]
        } else {
            payload
        };
        if let Ok(id_str) = std::str::from_utf8(id) {
            apply_id3_frame(id_str, payload_slice, meta);
        }
        pos += size;
    }

    Some(())
}

fn apply_id3_frame(id: &str, payload: &[u8], meta: &mut ParsedMetadata) {
    if payload.is_empty() {
        return;
    }
    let values = decode_id3_text_values(payload);
    let joined = values
        .iter()
        .map(String::as_str)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let first = values.first().map(String::as_str).unwrap_or("").trim();
    match id {
        "TIT2" | "TT2" => {
            if meta.title.is_none() && !joined.trim().is_empty() {
                meta.title = Some(joined.trim().to_string());
            }
        }
        "TPE1" | "TP1" => {
            for val in &values {
                for part in val.split('/') {
                    let clean = part.trim();
                    if !clean.is_empty() {
                        push_unique_artist(&mut meta.artists, clean);
                    }
                }
            }
        }
        "TALB" | "TAL" => {
            if meta.album.is_none() && !joined.trim().is_empty() {
                meta.album = Some(joined.trim().to_string());
            }
        }
        "TPE2" | "TP2" => {
            if meta.album_artist.is_none() && !joined.trim().is_empty() {
                meta.album_artist = Some(joined.trim().to_string());
            }
        }
        "TRCK" | "TRK" => {
            if meta.track_number.is_none() {
                meta.track_number = parse_leading_u32(first);
            }
        }
        "TPOS" | "TPA" => {
            if meta.disc_number.is_none() {
                meta.disc_number = parse_leading_u32(first);
            }
        }
        "TYER" | "TDRC" | "TYE" => {
            if meta.year.is_none() {
                meta.year = parse_year(first);
            }
        }
        _ => {}
    }
}

fn decode_id3_text_values(payload: &[u8]) -> Vec<String> {
    if payload.is_empty() {
        return Vec::new();
    }
    let encoding = payload[0];
    let data = &payload[1..];
    let decoded = match encoding {
        0 => decode_latin1_or_utf8(data),
        1 => decode_utf16_bom(data),
        2 => decode_utf16_units(data, false),
        3 => String::from_utf8_lossy(data).into_owned(),
        _ => decode_latin1_or_utf8(data),
    };
    decoded
        .split('\0')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect()
}

fn decode_latin1_or_utf8(data: &[u8]) -> String {
    if let Ok(utf8) = std::str::from_utf8(data) {
        return utf8.to_string();
    }
    data.iter().map(|&b| b as char).collect()
}

fn decode_utf16_bom(data: &[u8]) -> String {
    if data.len() >= 2 && data[0] == 0xFF && data[1] == 0xFE {
        decode_utf16_units(&data[2..], true)
    } else if data.len() >= 2 && data[0] == 0xFE && data[1] == 0xFF {
        decode_utf16_units(&data[2..], false)
    } else {
        decode_utf16_units(data, true)
    }
}

fn decode_utf16_units(data: &[u8], little_endian: bool) -> String {
    let units: Vec<u16> = data
        .chunks_exact(2)
        .map(|pair| {
            if little_endian {
                u16::from_le_bytes([pair[0], pair[1]])
            } else {
                u16::from_be_bytes([pair[0], pair[1]])
            }
        })
        .collect();
    String::from_utf16_lossy(&units)
}

fn undo_id3_unsync(raw: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(raw.len());
    let mut i = 0;
    while i < raw.len() {
        out.push(raw[i]);
        if raw[i] == 0xFF && i + 1 < raw.len() && raw[i + 1] == 0x00 {
            i += 2;
        } else {
            i += 1;
        }
    }
    out
}

pub(super) fn parse_id3v1_bytes(tail: &[u8; 128], meta: &mut ParsedMetadata) {
    let title = decode_ascii_or_utf8_trimmed(&tail[3..33]);
    if meta.title.is_none() && !title.is_empty() {
        meta.title = Some(title);
    }
    let artist = decode_ascii_or_utf8_trimmed(&tail[33..63]);
    if meta.artists.is_empty() && !artist.is_empty() {
        push_unique_artist(&mut meta.artists, &artist);
    }
    let album = decode_ascii_or_utf8_trimmed(&tail[63..93]);
    if meta.album.is_none() && !album.is_empty() {
        meta.album = Some(album);
    }
    let year = decode_ascii_or_utf8_trimmed(&tail[93..97]);
    if meta.year.is_none() {
        meta.year = parse_year(&year);
    }
    if meta.track_number.is_none() && tail[125] == 0 && tail[126] != 0 {
        meta.track_number = Some(u32::from(tail[126]));
    }
}

pub(super) fn synchsafe_u32(bytes: &[u8]) -> u32 {
    if bytes.len() < 4 {
        return 0;
    }
    (u32::from(bytes[0] & 0x7F) << 21)
        | (u32::from(bytes[1] & 0x7F) << 14)
        | (u32::from(bytes[2] & 0x7F) << 7)
        | u32::from(bytes[3] & 0x7F)
}

fn decode_ascii_or_utf8_trimmed(bytes: &[u8]) -> String {
    let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
    decode_latin1_or_utf8(&bytes[..end]).trim().to_string()
}

pub(super) fn push_unique_artist(list: &mut Vec<String>, candidate: &str) {
    let trimmed = candidate.trim();
    if trimmed.is_empty() {
        return;
    }
    if !list
        .iter()
        .any(|existing| existing.eq_ignore_ascii_case(trimmed))
    {
        list.push(trimmed.to_string());
    }
}

fn parse_leading_u32(raw: &str) -> Option<u32> {
    let part = raw.split('/').next()?.trim();
    let digits: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        None
    } else {
        digits.parse().ok()
    }
}

pub(super) fn parse_year(raw: &str) -> Option<u32> {
    let digits: String = raw
        .trim()
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take(4)
        .collect();
    if digits.len() == 4 {
        digits.parse().ok()
    } else {
        None
    }
}
