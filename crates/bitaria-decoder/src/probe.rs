use std::collections::VecDeque;
use std::io::{self, BufRead, BufReader, Read};
use std::process::ChildStderr;
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

use crate::config::DecoderError;

const MAX_RECENT_STDERR_LINES: usize = 24;
const MAX_SKIPPED_HEADER_BYTES: u64 = 32 * 1024 * 1024;
const WAVE_FORMAT_PCM: u16 = 0x0001;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;
const KSDATAFORMAT_SUBTYPE_PCM_GUID_LE: [u8; 16] = [
    0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71,
];

#[derive(Debug, Clone, Default)]
pub(crate) struct StderrProbeSnapshot {
    pub codec_name: Option<String>,
    pub valid_bits: Option<u16>,
    pub duration_ms: Option<u64>,
    pub http_forbidden: bool,
    pub recent_lines: VecDeque<String>,
}

impl StderrProbeSnapshot {
    pub fn stderr_tail(&self) -> String {
        if self.recent_lines.is_empty() {
            return "no stderr output captured".to_string();
        }
        self.recent_lines
            .iter()
            .cloned()
            .collect::<Vec<_>>()
            .join(" | ")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct WavDataHeader {
    pub sample_rate_hz: u32,
    pub channels: u16,
    pub data_byte_limit: Option<u64>,
}

pub(crate) fn spawn_stderr_reader(
    stderr: ChildStderr,
) -> (
    Arc<Mutex<StderrProbeSnapshot>>,
    Receiver<()>,
    JoinHandle<()>,
) {
    let shared = Arc::new(Mutex::new(StderrProbeSnapshot::default()));
    let worker_shared = Arc::clone(&shared);
    let (ready_tx, ready_rx) = mpsc::sync_channel(1);

    let handle = thread::spawn(move || {
        let mut reader = BufReader::new(stderr);
        let mut line_bytes = Vec::with_capacity(256);
        let mut in_output_section = false;
        let mut ready_sent = false;

        loop {
            line_bytes.clear();
            let read_len = match read_line_or_cr(&mut reader, &mut line_bytes) {
                Ok(n) => n,
                Err(_) => break,
            };
            if read_len == 0 {
                break;
            }
            let text = String::from_utf8_lossy(&line_bytes);
            let trimmed = text.trim();
            if trimmed.is_empty() {
                continue;
            }

            if trimmed.starts_with("Output #") || trimmed.starts_with("Stream mapping:") {
                in_output_section = true;
            }

            if let Ok(mut guard) = worker_shared.lock() {
                if guard.recent_lines.len() >= MAX_RECENT_STDERR_LINES {
                    guard.recent_lines.pop_front();
                }
                guard.recent_lines.push_back(trimmed.to_string());

                if is_http_forbidden_line(trimmed) {
                    guard.http_forbidden = true;
                }

                if !in_output_section {
                    if guard.duration_ms.is_none()
                        && let Some(duration) = parse_duration_line(trimmed)
                    {
                        guard.duration_ms = Some(duration);
                    }
                    if guard.codec_name.is_none()
                        && let Some((codec, bits)) = parse_input_audio_line(trimmed)
                    {
                        guard.codec_name = Some(codec);
                        guard.valid_bits = Some(bits);
                    }
                }
            }

            if in_output_section && !ready_sent {
                let _ = ready_tx.try_send(());
                ready_sent = true;
            }
        }

        if !ready_sent {
            let _ = ready_tx.try_send(());
        }
    });

    (shared, ready_rx, handle)
}

fn is_http_forbidden_line(line: &str) -> bool {
    let lower = line.to_ascii_lowercase();
    lower.contains("403 forbidden")
        || lower.contains("server returned 403")
        || lower.contains("http error 403")
        || lower.contains("404 not found")
        || lower.contains("410 gone")
        || lower.contains("error reading http response: end of file")
        || lower.contains("error opening input: end of file")
        || lower.contains("connection reset by peer")
}

fn read_line_or_cr<R: BufRead>(reader: &mut R, out: &mut Vec<u8>) -> io::Result<usize> {
    let mut total = 0usize;
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(total);
        }
        if let Some(pos) = available.iter().position(|&b| b == b'\n' || b == b'\r') {
            out.extend_from_slice(&available[..=pos]);
            let consumed = pos + 1;
            reader.consume(consumed);
            total += consumed;
            return Ok(total);
        }
        let len = available.len();
        out.extend_from_slice(available);
        reader.consume(len);
        total += len;
    }
}

pub(crate) fn parse_duration_line(line: &str) -> Option<u64> {
    let idx = line.find("Duration:")?;
    let rest = line[idx + "Duration:".len()..].trim_start();
    let token = rest.split(',').next()?.trim();
    if token.eq_ignore_ascii_case("N/A") {
        return None;
    }
    let mut parts = token.split(':');
    let hours: u64 = parts.next()?.trim().parse().ok()?;
    let minutes: u64 = parts.next()?.trim().parse().ok()?;
    let sec_part = parts.next()?.trim();
    if parts.next().is_some() {
        return None;
    }

    let (whole_secs_str, frac_str) = match sec_part.split_once('.') {
        Some((s, f)) => (s, f),
        None => (sec_part, ""),
    };
    let seconds: u64 = whole_secs_str.parse().ok()?;
    let millis = parse_fractional_millis(frac_str)?;
    let total_secs = hours
        .checked_mul(3600)?
        .checked_add(minutes.checked_mul(60)?)?
        .checked_add(seconds)?;
    total_secs.checked_mul(1000)?.checked_add(millis)
}

fn parse_fractional_millis(frac: &str) -> Option<u64> {
    if frac.is_empty() {
        return Some(0);
    }
    if !frac.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let mut digits = [0_u64; 4];
    for (idx, b) in frac.bytes().take(4).enumerate() {
        digits[idx] = u64::from(b - b'0');
    }
    let mut millis = digits[0] * 100 + digits[1] * 10 + digits[2];
    if digits[3] >= 5 {
        millis += 1;
    }
    Some(millis)
}

pub(crate) fn parse_input_audio_line(line: &str) -> Option<(String, u16)> {
    if !line.contains("Stream #") {
        return None;
    }
    let idx = line.find("Audio:")?;
    let after_audio = line[idx + "Audio:".len()..].trim_start();
    if after_audio.is_empty() {
        return None;
    }

    let first_segment = after_audio.split(',').next()?.trim();
    let codec_raw = first_segment
        .split(|c: char| c.is_whitespace() || c == '(')
        .next()?
        .trim();
    if codec_raw.is_empty() {
        return None;
    }
    let codec_name = codec_raw.to_ascii_lowercase();
    let valid_bits = detect_valid_bits(after_audio, &codec_name);
    Some((codec_name, valid_bits))
}

fn detect_valid_bits(audio_desc: &str, codec_name: &str) -> u16 {
    if let Some(explicit_bits) = parse_parenthesized_bit_width(audio_desc)
        && (1..=32).contains(&explicit_bits)
    {
        return explicit_bits;
    }

    for segment in audio_desc.split(',').skip(1) {
        let fmt_token = segment
            .trim()
            .split(|c: char| c.is_whitespace() || c == '(')
            .next()
            .unwrap_or("");
        match fmt_token {
            "s16" | "s16p" | "u16" | "u16p" => return 16,
            "s24" | "s24p" => return 24,
            "s32" | "s32p" | "flt" | "fltp" | "dbl" | "dblp" => return 32,
            _ => {}
        }
    }

    match codec_name {
        "pcm_s16le" | "pcm_s16be" | "pcm_s16le_planar" | "pcm_s16be_planar" => 16,
        "pcm_s24le" | "pcm_s24be" | "pcm_s24daud" => 24,
        _ => 32,
    }
}

fn parse_parenthesized_bit_width(text: &str) -> Option<u16> {
    let mut rest = text;
    while let Some(open_idx) = rest.find('(') {
        let inside_start = &rest[open_idx + 1..];
        let close_idx = inside_start.find(')')?;
        let inside = inside_start[..close_idx].trim();
        if let Some(num_str) = inside
            .strip_suffix("bit")
            .or_else(|| inside.strip_suffix("bits"))
            && let Ok(bits) = num_str.trim().parse::<u16>()
        {
            return Some(bits);
        }
        rest = &inside_start[close_idx + 1..];
    }
    None
}

pub(crate) fn probe_wav_data_header<R: Read>(
    reader: &mut R,
) -> Result<WavDataHeader, DecoderError> {
    let mut riff_header = [0_u8; 12];
    reader.read_exact(&mut riff_header).map_err(|err| {
        DecoderError::HeaderProbeFailed(format!("failed to read RIFF header: {err}"))
    })?;

    if &riff_header[0..4] != b"RIFF" || &riff_header[8..12] != b"WAVE" {
        return Err(DecoderError::HeaderProbeFailed(
            "stdout stream did not start with a RIFF/WAVE header".to_string(),
        ));
    }
    let riff_size = u32::from_le_bytes([
        riff_header[4],
        riff_header[5],
        riff_header[6],
        riff_header[7],
    ]);

    let mut fmt_parsed: Option<(u16, u32)> = None;
    let mut skipped_bytes = 0_u64;

    loop {
        let mut chunk_header = [0_u8; 8];
        reader.read_exact(&mut chunk_header).map_err(|err| {
            DecoderError::HeaderProbeFailed(format!("unexpected EOF before WAV data chunk: {err}"))
        })?;
        let chunk_id = [
            chunk_header[0],
            chunk_header[1],
            chunk_header[2],
            chunk_header[3],
        ];
        let chunk_size = u32::from_le_bytes([
            chunk_header[4],
            chunk_header[5],
            chunk_header[6],
            chunk_header[7],
        ]);
        let pad_byte = u64::from(chunk_size & 1);

        if &chunk_id == b"fmt " {
            if !(16..=4096).contains(&chunk_size) {
                return Err(DecoderError::HeaderProbeFailed(format!(
                    "invalid WAV fmt chunk size: {chunk_size}"
                )));
            }
            let mut fmt_buf = vec![0_u8; chunk_size as usize];
            reader.read_exact(&mut fmt_buf).map_err(|err| {
                DecoderError::HeaderProbeFailed(format!("failed to read WAV fmt chunk: {err}"))
            })?;
            if pad_byte == 1 {
                skip_exact(reader, 1)?;
            }

            let format_tag = u16::from_le_bytes([fmt_buf[0], fmt_buf[1]]);
            let channels = u16::from_le_bytes([fmt_buf[2], fmt_buf[3]]);
            let sample_rate_hz =
                u32::from_le_bytes([fmt_buf[4], fmt_buf[5], fmt_buf[6], fmt_buf[7]]);
            let bits_per_sample = u16::from_le_bytes([fmt_buf[14], fmt_buf[15]]);

            if format_tag != WAVE_FORMAT_PCM && format_tag != WAVE_FORMAT_EXTENSIBLE {
                return Err(DecoderError::HeaderProbeFailed(format!(
                    "unsupported WAV format tag: {format_tag:#06x}"
                )));
            }
            if format_tag == WAVE_FORMAT_EXTENSIBLE {
                if fmt_buf.len() < 40 {
                    return Err(DecoderError::HeaderProbeFailed(format!(
                        "truncated WAVEFORMATEXTENSIBLE fmt chunk: {}",
                        fmt_buf.len()
                    )));
                }
                if fmt_buf[24..40] != KSDATAFORMAT_SUBTYPE_PCM_GUID_LE {
                    return Err(DecoderError::HeaderProbeFailed(
                        "WAVEFORMATEXTENSIBLE SubFormat is not integer PCM".to_string(),
                    ));
                }
            }
            if bits_per_sample != 32 {
                return Err(DecoderError::HeaderProbeFailed(format!(
                    "expected 32-bit PCM pipe container, got {bits_per_sample}-bit"
                )));
            }
            if channels == 0 || sample_rate_hz == 0 {
                return Err(DecoderError::HeaderProbeFailed(format!(
                    "invalid WAV fmt parameters: channels={channels}, sample_rate={sample_rate_hz}"
                )));
            }

            fmt_parsed = Some((channels, sample_rate_hz));
            continue;
        }

        if &chunk_id == b"data" {
            let (channels, sample_rate_hz) = fmt_parsed.ok_or_else(|| {
                DecoderError::HeaderProbeFailed(
                    "encountered WAV data chunk before fmt chunk".to_string(),
                )
            })?;
            let data_byte_limit = if chunk_size == u32::MAX || riff_size == u32::MAX {
                None
            } else {
                Some(u64::from(chunk_size))
            };
            return Ok(WavDataHeader {
                sample_rate_hz,
                channels,
                data_byte_limit,
            });
        }

        let to_skip = u64::from(chunk_size) + pad_byte;
        skipped_bytes = skipped_bytes.saturating_add(to_skip);
        if skipped_bytes > MAX_SKIPPED_HEADER_BYTES {
            return Err(DecoderError::HeaderProbeFailed(
                "exceeded maximum WAV metadata size before data chunk".to_string(),
            ));
        }
        skip_exact(reader, to_skip)?;
    }
}

fn skip_exact<R: Read>(reader: &mut R, byte_count: u64) -> Result<(), DecoderError> {
    let copied = io::copy(&mut reader.take(byte_count), &mut io::sink()).map_err(|err| {
        DecoderError::HeaderProbeFailed(format!("failed to skip WAV metadata chunk: {err}"))
    })?;
    if copied != byte_count {
        return Err(DecoderError::HeaderProbeFailed(
            "unexpected EOF while skipping WAV metadata chunk".to_string(),
        ));
    }
    Ok(())
}
