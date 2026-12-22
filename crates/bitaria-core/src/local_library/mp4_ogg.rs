use std::io::{Read, Seek, SeekFrom};

use super::tags::{parse_vorbis_comment_block, parse_year, push_unique_artist};
use super::{MAX_OGG_TAIL_SCAN_BYTES, MAX_TAG_PAYLOAD_BYTES, ParsedMetadata, read_up_to};

pub(super) fn parse_mp4_or_aac_reader<R: Read + Seek>(
    reader: &mut R,
    file_len: u64,
    ext: &str,
) -> Option<ParsedMetadata> {
    reader.seek(SeekFrom::Start(0)).ok()?;
    let mut head = [0u8; 8];
    reader.read_exact(&mut head).ok()?;
    if ext == "aac" && head[0] == 0xFF && (head[1] & 0xF0) == 0xF0 {
        return parse_adts_aac(&head);
    }

    let mut pos: u64 = 0;
    while pos + 8 <= file_len {
        let Some((box_type, payload_start, box_end)) = read_mp4_box_header(reader, pos, file_len)
        else {
            break;
        };
        if &box_type == b"moov" {
            let moov_len = box_end.saturating_sub(payload_start);
            if moov_len <= MAX_TAG_PAYLOAD_BYTES as u64 {
                let mut moov_buf = vec![0u8; moov_len as usize];
                reader.seek(SeekFrom::Start(payload_start)).ok()?;
                reader.read_exact(&mut moov_buf).ok()?;
                let mut meta = ParsedMetadata::default();
                parse_moov_bytes(&moov_buf, &mut meta);
                return Some(meta);
            }
            return None;
        }
        if box_end <= pos {
            break;
        }
        pos = box_end;
    }
    None
}

fn parse_adts_aac(hdr: &[u8]) -> Option<ParsedMetadata> {
    if hdr.len() < 4 || hdr[0] != 0xFF || (hdr[1] & 0xF0) != 0xF0 {
        return None;
    }
    let sr_idx = ((hdr[2] >> 2) & 0x0F) as usize;
    let rates = [
        96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025,
        8_000, 7_350,
    ];
    let sample_rate_hz = *rates.get(sr_idx)?;
    let channel_cfg = (((hdr[2] & 0x01) << 2) | ((hdr[3] >> 6) & 0x03)) as u16;
    let channels = match channel_cfg {
        1..=6 => channel_cfg,
        7 => 8,
        _ => 2,
    };
    Some(ParsedMetadata {
        sample_rate_hz: Some(sample_rate_hz),
        channels: Some(channels),
        ..Default::default()
    })
}

fn read_mp4_box_header<R: Read + Seek>(
    reader: &mut R,
    pos: u64,
    limit: u64,
) -> Option<([u8; 4], u64, u64)> {
    if pos + 8 > limit {
        return None;
    }
    reader.seek(SeekFrom::Start(pos)).ok()?;
    let mut hdr = [0u8; 8];
    reader.read_exact(&mut hdr).ok()?;
    let size32 = u32::from_be_bytes([hdr[0], hdr[1], hdr[2], hdr[3]]) as u64;
    let box_type = [hdr[4], hdr[5], hdr[6], hdr[7]];
    if size32 == 1 {
        if pos + 16 > limit {
            return None;
        }
        let mut ext = [0u8; 8];
        reader.read_exact(&mut ext).ok()?;
        let size64 = u64::from_be_bytes(ext);
        if size64 < 16 {
            return None;
        }
        Some((box_type, pos + 16, pos.saturating_add(size64).min(limit)))
    } else if size32 == 0 {
        Some((box_type, pos + 8, limit))
    } else if size32 < 8 {
        None
    } else {
        Some((box_type, pos + 8, pos.saturating_add(size32).min(limit)))
    }
}

fn iter_mp4_slice(buf: &[u8]) -> Vec<([u8; 4], &[u8])> {
    let mut out = Vec::new();
    let mut pos = 0;
    while pos + 8 <= buf.len() {
        let size32 =
            u32::from_be_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as usize;
        let box_type = [buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]];
        let (payload_start, box_end) = if size32 == 1 {
            if pos + 16 > buf.len() {
                break;
            }
            let size64 = u64::from_be_bytes(buf[pos + 8..pos + 16].try_into().unwrap_or([0; 8]));
            let end = pos.saturating_add(usize::try_from(size64).unwrap_or(buf.len()));
            if end < pos + 16 {
                break;
            }
            (pos + 16, end.min(buf.len()))
        } else if size32 == 0 {
            (pos + 8, buf.len())
        } else if size32 < 8 {
            break;
        } else {
            (pos + 8, pos.saturating_add(size32).min(buf.len()))
        };
        if payload_start <= box_end {
            out.push((box_type, &buf[payload_start..box_end]));
        }
        if box_end <= pos {
            break;
        }
        pos = box_end;
    }
    out
}

fn parse_moov_bytes(moov: &[u8], meta: &mut ParsedMetadata) {
    for (box_type, payload) in iter_mp4_slice(moov) {
        match &box_type {
            b"mvhd" => parse_mvhd_box(payload, meta),
            b"udta" => {
                for (sub_type, sub_payload) in iter_mp4_slice(payload) {
                    if &sub_type == b"meta" && sub_payload.len() >= 4 {
                        for (meta_type, meta_payload) in iter_mp4_slice(&sub_payload[4..]) {
                            if &meta_type == b"ilst" {
                                parse_ilst_box(meta_payload, meta);
                            }
                        }
                    }
                }
            }
            b"meta" if payload.len() >= 4 => {
                for (meta_type, meta_payload) in iter_mp4_slice(&payload[4..]) {
                    if &meta_type == b"ilst" {
                        parse_ilst_box(meta_payload, meta);
                    }
                }
            }
            b"trak" => parse_trak_box(payload, meta),
            _ => {}
        }
    }
}

fn parse_mvhd_box(payload: &[u8], meta: &mut ParsedMetadata) {
    if payload.len() < 4 {
        return;
    }
    let version = payload[0];
    if version == 0 && payload.len() >= 20 {
        let timescale = u32::from_be_bytes([payload[12], payload[13], payload[14], payload[15]]);
        let duration = u32::from_be_bytes([payload[16], payload[17], payload[18], payload[19]]);
        if timescale > 0 && duration > 0 {
            meta.duration_ms =
                Some(u64::from(duration).saturating_mul(1000) / u64::from(timescale));
        }
    } else if version == 1 && payload.len() >= 32 {
        let timescale = u32::from_be_bytes([payload[20], payload[21], payload[22], payload[23]]);
        let duration = u64::from_be_bytes(payload[24..32].try_into().unwrap_or([0; 8]));
        if timescale > 0 && duration > 0 {
            meta.duration_ms = Some(duration.saturating_mul(1000) / u64::from(timescale));
        }
    }
}

fn parse_ilst_box(ilst: &[u8], meta: &mut ParsedMetadata) {
    for (item_type, item_payload) in iter_mp4_slice(ilst) {
        for (sub_type, sub_payload) in iter_mp4_slice(item_payload) {
            if &sub_type != b"data" || sub_payload.len() < 8 {
                continue;
            }
            let data_type = u32::from_be_bytes([
                sub_payload[0],
                sub_payload[1],
                sub_payload[2],
                sub_payload[3],
            ]);
            let value_bytes = &sub_payload[8..];
            match &item_type {
                b"\xa9nam" if data_type == 1 => {
                    if let Ok(s) = std::str::from_utf8(value_bytes)
                        && !s.trim().is_empty()
                        && meta.title.is_none()
                    {
                        meta.title = Some(s.trim().to_string());
                    }
                }
                b"\xa9ART" if data_type == 1 => {
                    if let Ok(s) = std::str::from_utf8(value_bytes) {
                        for part in s.split([';', '/']) {
                            let clean = part.trim();
                            if !clean.is_empty() {
                                push_unique_artist(&mut meta.artists, clean);
                            }
                        }
                    }
                }
                b"\xa9alb" if data_type == 1 => {
                    if let Ok(s) = std::str::from_utf8(value_bytes)
                        && !s.trim().is_empty()
                        && meta.album.is_none()
                    {
                        meta.album = Some(s.trim().to_string());
                    }
                }
                b"aART" if data_type == 1 => {
                    if let Ok(s) = std::str::from_utf8(value_bytes)
                        && !s.trim().is_empty()
                        && meta.album_artist.is_none()
                    {
                        meta.album_artist = Some(s.trim().to_string());
                    }
                }
                b"\xa9day" if data_type == 1 => {
                    if let Ok(s) = std::str::from_utf8(value_bytes)
                        && meta.year.is_none()
                    {
                        meta.year = parse_year(s);
                    }
                }
                b"trkn" if value_bytes.len() >= 4 => {
                    let num = u16::from_be_bytes([value_bytes[2], value_bytes[3]]);
                    if num > 0 && meta.track_number.is_none() {
                        meta.track_number = Some(u32::from(num));
                    }
                }
                b"disk" if value_bytes.len() >= 4 => {
                    let num = u16::from_be_bytes([value_bytes[2], value_bytes[3]]);
                    if num > 0 && meta.disc_number.is_none() {
                        meta.disc_number = Some(u32::from(num));
                    }
                }
                _ => {}
            }
        }
    }
}

fn parse_trak_box(trak: &[u8], meta: &mut ParsedMetadata) {
    for (trak_child, trak_payload) in iter_mp4_slice(trak) {
        if &trak_child != b"mdia" {
            continue;
        }
        for (mdia_child, mdia_payload) in iter_mp4_slice(trak_payload) {
            if &mdia_child == b"mdhd" && meta.duration_ms.is_none() {
                parse_mvhd_box(mdia_payload, meta);
            } else if &mdia_child == b"minf" {
                for (minf_child, minf_payload) in iter_mp4_slice(mdia_payload) {
                    if &minf_child != b"stbl" {
                        continue;
                    }
                    for (stbl_child, stbl_payload) in iter_mp4_slice(minf_payload) {
                        if &stbl_child == b"stsd" {
                            parse_stsd_box(stbl_payload, meta);
                        }
                    }
                }
            }
        }
    }
}

fn parse_stsd_box(stsd: &[u8], meta: &mut ParsedMetadata) {
    if stsd.len() < 8 {
        return;
    }
    let entry_count = u32::from_be_bytes([stsd[4], stsd[5], stsd[6], stsd[7]]);
    if entry_count == 0 {
        return;
    }
    for (entry_type, entry_payload) in iter_mp4_slice(&stsd[8..]) {
        if (&entry_type != b"mp4a" && &entry_type != b"alac") || entry_payload.len() < 28 {
            continue;
        }
        let channels = u16::from_be_bytes([entry_payload[16], entry_payload[17]]);
        let sample_size = u16::from_be_bytes([entry_payload[18], entry_payload[19]]);
        let sr_fixed = u32::from_be_bytes([
            entry_payload[24],
            entry_payload[25],
            entry_payload[26],
            entry_payload[27],
        ]);
        let sample_rate = sr_fixed >> 16;

        if channels > 0 && meta.channels.is_none() {
            meta.channels = Some(channels);
        }
        if sample_rate > 0 && meta.sample_rate_hz.is_none() {
            meta.sample_rate_hz = Some(sample_rate);
        }
        if &entry_type == b"alac" {
            if sample_size > 0 && meta.bit_depth.is_none() {
                meta.bit_depth = Some(sample_size);
            }
            for (sub_type, sub_payload) in iter_mp4_slice(&entry_payload[28..]) {
                if &sub_type == b"alac" && sub_payload.len() >= 28 {
                    let cfg = &sub_payload[4..];
                    let alac_bits = u16::from(cfg[5]);
                    let alac_ch = u16::from(cfg[9]);
                    let alac_sr = u32::from_be_bytes([cfg[20], cfg[21], cfg[22], cfg[23]]);
                    if alac_bits > 0 {
                        meta.bit_depth = Some(alac_bits);
                    }
                    if alac_ch > 0 {
                        meta.channels = Some(alac_ch);
                    }
                    if alac_sr > 0 {
                        meta.sample_rate_hz = Some(alac_sr);
                    }
                }
            }
        }
    }
}

pub(super) fn parse_ogg_reader<R: Read + Seek>(
    reader: &mut R,
    file_len: u64,
) -> Option<ParsedMetadata> {
    reader.seek(SeekFrom::Start(0)).ok()?;
    let mut meta = ParsedMetadata::default();
    let mut codec_is_opus = false;
    let mut pre_skip: u64 = 0;

    let mut pages_read = 0;
    let mut comment_packet = Vec::new();
    let mut collecting_comment = false;

    while pages_read < 16 {
        let Some((granule, segments)) = read_ogg_page_packets(reader) else {
            break;
        };
        let _ = granule;
        pages_read += 1;

        for (seg_bytes, continued_next) in segments {
            if pages_read == 1 && !collecting_comment {
                if seg_bytes.starts_with(b"\x01vorbis") && seg_bytes.len() >= 16 {
                    meta.channels = Some(u16::from(seg_bytes[11]));
                    let sr = u32::from_le_bytes([
                        seg_bytes[12],
                        seg_bytes[13],
                        seg_bytes[14],
                        seg_bytes[15],
                    ]);
                    if sr > 0 {
                        meta.sample_rate_hz = Some(sr);
                    }
                    continue;
                }
                if seg_bytes.starts_with(b"OpusHead") && seg_bytes.len() >= 16 {
                    codec_is_opus = true;
                    meta.channels = Some(u16::from(seg_bytes[9]));
                    pre_skip = u64::from(u16::from_le_bytes([seg_bytes[10], seg_bytes[11]]));
                    meta.sample_rate_hz = Some(48_000);
                    continue;
                }
            }

            if !collecting_comment
                && (seg_bytes.starts_with(b"\x03vorbis") || seg_bytes.starts_with(b"OpusTags"))
            {
                collecting_comment = true;
            }

            if collecting_comment {
                if comment_packet.len() + seg_bytes.len() <= MAX_TAG_PAYLOAD_BYTES {
                    comment_packet.extend_from_slice(&seg_bytes);
                }
                if !continued_next {
                    if let Some(rest) = comment_packet.strip_prefix(b"\x03vorbis") {
                        parse_vorbis_comment_block(rest, &mut meta);
                    } else if let Some(rest) = comment_packet.strip_prefix(b"OpusTags") {
                        parse_vorbis_comment_block(rest, &mut meta);
                    }
                    pages_read = 16;
                    break;
                }
            }
        }
    }

    if let Some(last_granule) = read_last_ogg_granule(reader, file_len)
        && let Some(sr) = meta.sample_rate_hz
        && sr > 0
    {
        let samples = if codec_is_opus {
            last_granule.saturating_sub(pre_skip)
        } else {
            last_granule
        };
        meta.duration_ms = Some(samples.saturating_mul(1000) / u64::from(sr));
    }

    Some(meta)
}

fn read_ogg_page_packets<R: Read>(reader: &mut R) -> Option<(u64, Vec<(Vec<u8>, bool)>)> {
    let mut hdr = [0u8; 27];
    reader.read_exact(&mut hdr).ok()?;
    if &hdr[0..4] != b"OggS" {
        return None;
    }
    let granule = u64::from_le_bytes(hdr[6..14].try_into().ok()?);
    let page_segments = hdr[26] as usize;
    let mut lacing = vec![0u8; page_segments];
    reader.read_exact(&mut lacing).ok()?;

    let mut packets = Vec::new();
    let mut cur = Vec::new();
    for seg_len in lacing {
        let len = seg_len as usize;
        if len > 0 {
            let start = cur.len();
            cur.resize(start + len, 0);
            reader.read_exact(&mut cur[start..]).ok()?;
        }
        if seg_len < 255 {
            packets.push((std::mem::take(&mut cur), false));
        }
    }
    if !cur.is_empty() {
        packets.push((cur, true));
    }
    Some((granule, packets))
}

fn read_last_ogg_granule<R: Read + Seek>(reader: &mut R, file_len: u64) -> Option<u64> {
    let tail_len = file_len.min(MAX_OGG_TAIL_SCAN_BYTES as u64) as usize;
    if tail_len < 27 {
        return None;
    }
    reader
        .seek(SeekFrom::Start(file_len - tail_len as u64))
        .ok()?;
    let mut buf = vec![0u8; tail_len];
    let n = read_up_to(reader, &mut buf);
    let slice = &buf[..n];

    let mut pos = slice.len().saturating_sub(27);
    loop {
        if slice[pos..].starts_with(b"OggS") && pos + 14 <= slice.len() {
            let granule = u64::from_le_bytes(slice[pos + 6..pos + 14].try_into().ok()?);
            if granule != u64::MAX && granule > 0 {
                return Some(granule);
            }
        }
        if pos == 0 {
            break;
        }
        pos -= 1;
    }
    None
}
