use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use bitaria_ncm::NcmStreamReader;

use super::tags::{
    parse_id3v1_bytes, parse_id3v2_bytes, parse_vorbis_comment_block, parse_wav_list_info,
    synchsafe_u32,
};
use super::{MAX_MP3_SYNC_SCAN_BYTES, MAX_TAG_PAYLOAD_BYTES, ParsedMetadata, read_up_to};

pub(super) fn parse_ncm_file(path: &Path) -> Result<ParsedMetadata, String> {
    let mut reader = NcmStreamReader::open(path).map_err(|e| e.to_string())?;
    let mut out = ParsedMetadata::default();

    if let Some(meta) = reader.metadata() {
        if !meta.music_name.trim().is_empty() {
            out.title = Some(meta.music_name.trim().to_string());
        }
        out.artists = meta
            .artists
            .iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        if !meta.album.trim().is_empty() {
            out.album = Some(meta.album.trim().to_string());
        }
        out.duration_ms = meta.duration_ms;
    }

    let container = reader.container_format().to_ascii_lowercase();
    let audio_len = reader.audio_len();
    let stream_meta = match container.as_str() {
        "flac" => parse_flac_reader(&mut reader),
        "mp3" => parse_mp3_reader(&mut reader, audio_len),
        _ => None,
    };

    if let Some(inner) = stream_meta {
        if out.title.is_none() {
            out.title = inner.title;
        }
        if out.artists.is_empty() {
            out.artists = inner.artists;
        }
        if out.album.is_none() {
            out.album = inner.album;
        }
        if out.album_artist.is_none() {
            out.album_artist = inner.album_artist;
        }
        if out.track_number.is_none() {
            out.track_number = inner.track_number;
        }
        if out.disc_number.is_none() {
            out.disc_number = inner.disc_number;
        }
        if out.year.is_none() {
            out.year = inner.year;
        }
        if inner.duration_ms.is_some() {
            out.duration_ms = inner.duration_ms;
        }
        out.sample_rate_hz = inner.sample_rate_hz;
        out.bit_depth = inner.bit_depth;
        out.channels = inner.channels;
    }

    Ok(out)
}

pub(super) fn parse_flac_reader<R: Read + Seek>(reader: &mut R) -> Option<ParsedMetadata> {
    reader.seek(SeekFrom::Start(0)).ok()?;
    let mut probe = [0u8; 10];
    reader.read_exact(&mut probe).ok()?;
    let start_offset = if &probe[0..3] == b"ID3" {
        let size = synchsafe_u32(&probe[6..10]) as u64;
        10 + size
    } else {
        0
    };
    reader.seek(SeekFrom::Start(start_offset)).ok()?;

    let mut magic = [0u8; 4];
    reader.read_exact(&mut magic).ok()?;
    if &magic != b"fLaC" {
        return None;
    }

    let mut meta = ParsedMetadata::default();
    loop {
        let mut hdr = [0u8; 4];
        if reader.read_exact(&mut hdr).is_err() {
            break;
        }
        let is_last = (hdr[0] & 0x80) != 0;
        let block_type = hdr[0] & 0x7f;
        let block_len = u32::from_be_bytes([0, hdr[1], hdr[2], hdr[3]]) as usize;

        if block_type == 0 && block_len >= 34 && block_len <= MAX_TAG_PAYLOAD_BYTES {
            let mut buf = vec![0u8; block_len];
            if reader.read_exact(&mut buf).is_ok() && buf.len() >= 18 {
                let packed = u64::from_be_bytes(buf[10..18].try_into().ok()?);
                let sample_rate = ((packed >> 44) & 0xFFFFF) as u32;
                let channels = (((packed >> 41) & 0x7) + 1) as u16;
                let bit_depth = (((packed >> 36) & 0x1F) + 1) as u16;
                let total_samples = packed & 0x000F_FFFF_FFFF;
                if sample_rate > 0 {
                    meta.sample_rate_hz = Some(sample_rate);
                    if total_samples > 0 {
                        meta.duration_ms =
                            Some(total_samples.saturating_mul(1000) / u64::from(sample_rate));
                    }
                }
                meta.channels = Some(channels);
                meta.bit_depth = Some(bit_depth);
            }
        } else if block_type == 4 && block_len <= MAX_TAG_PAYLOAD_BYTES {
            let mut buf = vec![0u8; block_len];
            if reader.read_exact(&mut buf).is_ok() {
                parse_vorbis_comment_block(&buf, &mut meta);
            }
        } else if reader.seek(SeekFrom::Current(block_len as i64)).is_err() {
            break;
        }

        if is_last {
            break;
        }
    }

    Some(meta)
}

pub(super) fn parse_wav_reader<R: Read + Seek>(
    reader: &mut R,
    file_len: u64,
) -> Option<ParsedMetadata> {
    reader.seek(SeekFrom::Start(0)).ok()?;
    let mut riff = [0u8; 12];
    reader.read_exact(&mut riff).ok()?;
    if &riff[0..4] != b"RIFF" || &riff[8..12] != b"WAVE" {
        return None;
    }

    let mut meta = ParsedMetadata::default();
    let mut byte_rate: Option<u32> = None;
    let mut data_bytes: Option<u64> = None;
    let mut pos: u64 = 12;

    while pos + 8 <= file_len {
        reader.seek(SeekFrom::Start(pos)).ok()?;
        let mut hdr = [0u8; 8];
        if reader.read_exact(&mut hdr).is_err() {
            break;
        }
        let chunk_id = &hdr[0..4];
        let chunk_size = u32::from_le_bytes([hdr[4], hdr[5], hdr[6], hdr[7]]) as u64;
        let payload_start = pos + 8;

        if chunk_id == b"fmt " && chunk_size >= 16 && chunk_size <= 1024 {
            let mut fmt_buf = vec![0u8; chunk_size as usize];
            if reader.read_exact(&mut fmt_buf).is_ok() {
                let audio_format = u16::from_le_bytes([fmt_buf[0], fmt_buf[1]]);
                let channels = u16::from_le_bytes([fmt_buf[2], fmt_buf[3]]);
                let sample_rate =
                    u32::from_le_bytes([fmt_buf[4], fmt_buf[5], fmt_buf[6], fmt_buf[7]]);
                let br = u32::from_le_bytes([fmt_buf[8], fmt_buf[9], fmt_buf[10], fmt_buf[11]]);
                let bits = u16::from_le_bytes([fmt_buf[14], fmt_buf[15]]);
                let valid_bits = if audio_format == 0xFFFE && fmt_buf.len() >= 20 {
                    let vb = u16::from_le_bytes([fmt_buf[18], fmt_buf[19]]);
                    if vb > 0 { vb } else { bits }
                } else {
                    bits
                };
                if channels > 0 {
                    meta.channels = Some(channels);
                }
                if sample_rate > 0 {
                    meta.sample_rate_hz = Some(sample_rate);
                }
                if valid_bits > 0 {
                    meta.bit_depth = Some(valid_bits);
                }
                if br > 0 {
                    byte_rate = Some(br);
                }
            }
        } else if chunk_id == b"data" {
            data_bytes = Some(chunk_size);
        } else if chunk_id == b"LIST"
            && chunk_size >= 4
            && chunk_size <= MAX_TAG_PAYLOAD_BYTES as u64
        {
            let mut list_buf = vec![0u8; chunk_size as usize];
            if reader.read_exact(&mut list_buf).is_ok() && list_buf.starts_with(b"INFO") {
                parse_wav_list_info(&list_buf[4..], &mut meta);
            }
        } else if (chunk_id == b"id3 " || chunk_id == b"ID3 ")
            && chunk_size >= 10
            && chunk_size <= MAX_TAG_PAYLOAD_BYTES as u64
        {
            let mut id3_buf = vec![0u8; chunk_size as usize];
            if reader.read_exact(&mut id3_buf).is_ok() {
                let _ = parse_id3v2_bytes(&id3_buf, &mut meta);
            }
        }

        let padded = chunk_size + (chunk_size % 2);
        pos = payload_start.saturating_add(padded);
    }

    if let (Some(bytes), Some(br)) = (data_bytes, byte_rate)
        && br > 0
    {
        meta.duration_ms = Some(bytes.saturating_mul(1000) / u64::from(br));
    } else if let (Some(bytes), Some(sr), Some(ch), Some(bd)) = (
        data_bytes,
        meta.sample_rate_hz,
        meta.channels,
        meta.bit_depth,
    ) {
        let bps = u64::from(sr) * u64::from(ch) * u64::from(bd.div_ceil(8));
        if bps > 0 {
            meta.duration_ms = Some(bytes.saturating_mul(1000) / bps);
        }
    }

    Some(meta)
}

pub(super) fn parse_mp3_reader<R: Read + Seek>(
    reader: &mut R,
    stream_len: u64,
) -> Option<ParsedMetadata> {
    reader.seek(SeekFrom::Start(0)).ok()?;
    let mut hdr = [0u8; 10];
    let mut audio_start: u64 = 0;
    let mut meta = ParsedMetadata::default();

    if reader.read_exact(&mut hdr).is_ok() && &hdr[0..3] == b"ID3" {
        let tag_payload_len = synchsafe_u32(&hdr[6..10]) as usize;
        let footer_len = if hdr[3] == 4 && (hdr[5] & 0x10) != 0 {
            10
        } else {
            0
        };
        let total_tag_bytes = 10_usize
            .saturating_add(tag_payload_len)
            .saturating_add(footer_len);
        audio_start = total_tag_bytes as u64;
        if tag_payload_len <= MAX_TAG_PAYLOAD_BYTES {
            let mut full_tag = vec![0u8; 10 + tag_payload_len];
            full_tag[..10].copy_from_slice(&hdr);
            if reader.read_exact(&mut full_tag[10..]).is_ok() {
                parse_id3v2_bytes(&full_tag, &mut meta);
            }
        }
    }

    let mut has_id3v1 = false;
    if stream_len >= 128 && reader.seek(SeekFrom::Start(stream_len - 128)).is_ok() {
        let mut tail = [0u8; 128];
        if reader.read_exact(&mut tail).is_ok() && &tail[0..3] == b"TAG" {
            has_id3v1 = true;
            parse_id3v1_bytes(&tail, &mut meta);
        }
    }

    let audio_end = if has_id3v1 {
        stream_len.saturating_sub(128)
    } else {
        stream_len
    };
    let audio_bytes = audio_end.saturating_sub(audio_start);

    if reader.seek(SeekFrom::Start(audio_start)).is_ok() {
        let scan_len = (audio_bytes.min(MAX_MP3_SYNC_SCAN_BYTES as u64)) as usize;
        let mut scan_buf = vec![0u8; scan_len];
        let n = read_up_to(reader, &mut scan_buf);
        parse_mpeg_audio_headers(&scan_buf[..n], audio_bytes, &mut meta);
    }

    Some(meta)
}

#[derive(Clone, Copy)]
struct MpegFrameInfo {
    version_id: u8,
    sample_rate_hz: u32,
    bitrate_bps: u32,
    channels: u16,
    samples_per_frame: u32,
    frame_size: usize,
    side_info_len: usize,
}

fn parse_mpeg_header_bytes(hdr: &[u8]) -> Option<MpegFrameInfo> {
    if hdr.len() < 4 || hdr[0] != 0xFF || (hdr[1] & 0xE0) != 0xE0 {
        return None;
    }
    let version_id = (hdr[1] >> 3) & 0x03;
    let layer = (hdr[1] >> 1) & 0x03;
    if version_id == 1 || layer == 0 {
        return None;
    }
    let bitrate_idx = ((hdr[2] >> 4) & 0x0F) as usize;
    let sr_idx = ((hdr[2] >> 2) & 0x03) as usize;
    let padding = u32::from((hdr[2] >> 1) & 0x01);
    let channel_mode = (hdr[3] >> 6) & 0x03;
    if bitrate_idx == 0 || bitrate_idx == 15 || sr_idx == 3 {
        return None;
    }

    let sample_rate_hz = match version_id {
        3 => [44_100, 48_000, 32_000][sr_idx],
        2 => [22_050, 24_000, 16_000][sr_idx],
        0 => [11_025, 12_000, 8_000][sr_idx],
        _ => return None,
    };

    let kbps = match (version_id, layer) {
        (3, 3) => [
            0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448,
        ][bitrate_idx],
        (3, 2) => [
            0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384,
        ][bitrate_idx],
        (3, 1) => [
            0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
        ][bitrate_idx],
        (_, 3) => [
            0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256,
        ][bitrate_idx],
        (_, _) => [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160][bitrate_idx],
    };
    if kbps == 0 {
        return None;
    }
    let bitrate_bps = kbps * 1000;

    let samples_per_frame = match (version_id, layer) {
        (_, 3) => 384,
        (3, _) => 1152,
        (_, 2) => 1152,
        (_, 1) => 576,
        _ => return None,
    };

    let frame_size = if layer == 3 {
        ((12 * bitrate_bps / sample_rate_hz) + padding) * 4
    } else {
        (samples_per_frame / 8) * bitrate_bps / sample_rate_hz + padding
    } as usize;

    if frame_size < 4 {
        return None;
    }

    let channels = if channel_mode == 3 { 1 } else { 2 };
    let side_info_len = match (version_id, channel_mode) {
        (3, 3) => 17,
        (3, _) => 32,
        (_, 3) => 9,
        (_, _) => 17,
    };

    Some(MpegFrameInfo {
        version_id,
        sample_rate_hz,
        bitrate_bps,
        channels,
        samples_per_frame,
        frame_size,
        side_info_len,
    })
}

fn parse_mpeg_audio_headers(buf: &[u8], audio_bytes: u64, meta: &mut ParsedMetadata) {
    let mut i = 0;
    while i + 4 <= buf.len() {
        if let Some(info) = parse_mpeg_header_bytes(&buf[i..]) {
            let next_ok = if i + info.frame_size + 4 <= buf.len() {
                parse_mpeg_header_bytes(&buf[i + info.frame_size..])
                    .is_some_and(|n| n.sample_rate_hz == info.sample_rate_hz)
            } else {
                true
            };
            if next_ok {
                meta.sample_rate_hz = Some(info.sample_rate_hz);
                meta.channels = Some(info.channels);

                let frame_slice = &buf[i..(i + info.frame_size).min(buf.len())];
                let mut total_frames: Option<u64> = None;

                let xing_offset = 4 + info.side_info_len;
                if xing_offset + 12 <= frame_slice.len() {
                    let tag = &frame_slice[xing_offset..xing_offset + 4];
                    if tag == b"Xing" || tag == b"Info" {
                        let xing_flags = u32::from_be_bytes([
                            frame_slice[xing_offset + 4],
                            frame_slice[xing_offset + 5],
                            frame_slice[xing_offset + 6],
                            frame_slice[xing_offset + 7],
                        ]);
                        if (xing_flags & 0x01) != 0 {
                            total_frames = Some(u64::from(u32::from_be_bytes([
                                frame_slice[xing_offset + 8],
                                frame_slice[xing_offset + 9],
                                frame_slice[xing_offset + 10],
                                frame_slice[xing_offset + 11],
                            ])));
                        }
                    }
                }

                if total_frames.is_none() && frame_slice.len() >= 4 + 32 + 18 {
                    let vbri_off = 4 + 32;
                    if &frame_slice[vbri_off..vbri_off + 4] == b"VBRI" {
                        total_frames = Some(u64::from(u32::from_be_bytes([
                            frame_slice[vbri_off + 14],
                            frame_slice[vbri_off + 15],
                            frame_slice[vbri_off + 16],
                            frame_slice[vbri_off + 17],
                        ])));
                    }
                }

                if let Some(frames) = total_frames
                    && frames > 0
                {
                    let total_samples = frames.saturating_mul(u64::from(info.samples_per_frame));
                    meta.duration_ms =
                        Some(total_samples.saturating_mul(1000) / u64::from(info.sample_rate_hz));
                } else if meta.duration_ms.is_none() && info.bitrate_bps > 0 && audio_bytes > 0 {
                    let _ = info.version_id;
                    meta.duration_ms = Some(
                        audio_bytes.saturating_mul(8).saturating_mul(1000)
                            / u64::from(info.bitrate_bps),
                    );
                }
                return;
            }
        }
        i += 1;
    }
}
