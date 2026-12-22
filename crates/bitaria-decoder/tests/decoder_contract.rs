use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;

use bitaria_decoder::{
    DecodeSourceConfig, DecoderError, FfmpegDecodeSession, HeaderPair, SampleBitDepth,
};

static NEXT_FIXTURE_ID: AtomicU64 = AtomicU64::new(1);

struct TempFixtureDir {
    path: PathBuf,
}

impl TempFixtureDir {
    fn new(label: &str) -> Self {
        let id = NEXT_FIXTURE_ID.fetch_add(1, Ordering::Relaxed);
        let dir_name = format!("bitaria-decoder-{label}-{}-{id}", std::process::id());
        let path = std::env::temp_dir().join(dir_name);
        fs::create_dir_all(&path).expect("failed to create temporary fixture directory");
        Self { path }
    }

    fn file(&self, name: &str) -> PathBuf {
        self.path.join(name)
    }
}

impl Drop for TempFixtureDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn encode_raw_s16le_to_flac(raw_path: &Path, flac_path: &Path, sample_rate_hz: u32, channels: u16) {
    let status = Command::new("ffmpeg")
        .args([
            "-y",
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "s16le",
            "-ar",
            &sample_rate_hz.to_string(),
            "-ac",
            &channels.to_string(),
            "-i",
        ])
        .arg(raw_path)
        .args(["-c:a", "flac", "-sample_fmt", "s16"])
        .arg(flac_path)
        .status()
        .expect("failed to invoke local ffmpeg fixture encoder");
    assert!(status.success(), "ffmpeg s16le->flac encoding failed");
}

fn encode_raw_s32le_24bit_to_flac(
    raw_path: &Path,
    flac_path: &Path,
    sample_rate_hz: u32,
    channels: u16,
) {
    let status = Command::new("ffmpeg")
        .args([
            "-y",
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "s32le",
            "-ar",
            &sample_rate_hz.to_string(),
            "-ac",
            &channels.to_string(),
            "-i",
        ])
        .arg(raw_path)
        .args([
            "-c:a",
            "flac",
            "-sample_fmt",
            "s32",
            "-bits_per_raw_sample",
            "24",
        ])
        .arg(flac_path)
        .status()
        .expect("failed to invoke local ffmpeg 24-bit flac encoder");
    assert!(
        status.success(),
        "ffmpeg s32le(24-bit)->flac encoding failed"
    );
}

fn drain_all_samples(session: &mut FfmpegDecodeSession, chunk_len: usize) -> Vec<i32> {
    let mut collected = Vec::new();
    let mut chunk = vec![0_i32; chunk_len];
    loop {
        let read_count = session
            .read_samples(&mut chunk)
            .expect("expected read_samples to succeed");
        if read_count == 0 {
            break;
        }
        assert_eq!(read_count % 2, 0, "read_samples must return stereo frames");
        collected.extend_from_slice(&chunk[..read_count]);
    }
    collected
}

#[test]
fn probes_and_decodes_16bit_44k1_flac_bit_exactly() {
    let dir = TempFixtureDir::new("flac16");
    let raw_path = dir.file("input.s16le");
    let flac_path = dir.file("input.flac");

    let base_pattern: [i16; 8] = [0, 1, -1, 12_345, -23_456, 32_767, -32_768, 16_384];
    let total_stereo_frames = 4_410usize;
    let mut source_i16 = Vec::with_capacity(total_stereo_frames * 2);
    for frame_idx in 0..total_stereo_frames {
        let left = base_pattern[frame_idx % base_pattern.len()];
        let right = base_pattern[(frame_idx + 3) % base_pattern.len()];
        source_i16.push(left);
        source_i16.push(right);
    }

    let mut raw_bytes = Vec::with_capacity(source_i16.len() * 2);
    for sample in &source_i16 {
        raw_bytes.extend_from_slice(&sample.to_le_bytes());
    }
    fs::write(&raw_path, &raw_bytes).expect("failed to write raw s16le fixture");

    encode_raw_s16le_to_flac(&raw_path, &flac_path, 44_100, 2);

    let mut session = FfmpegDecodeSession::spawn(DecodeSourceConfig::from_path(&flac_path))
        .expect("expected 16-bit FLAC decode session to spawn");

    let format = session.format().clone();
    assert_eq!(format.sample_rate_hz, 44_100);
    assert_eq!(format.valid_bits, 16);
    assert_eq!(format.bit_depth, SampleBitDepth::Pcm16);
    assert_eq!(format.channels, 2);
    assert_eq!(format.codec_name, "flac");
    assert_eq!(format.duration_ms, Some(100));
    assert_eq!(session.output_channels(), 2);

    let decoded = drain_all_samples(&mut session, 512);
    let expected: Vec<i32> = source_i16
        .iter()
        .map(|&sample| i32::from(sample) << 16)
        .collect();
    assert_eq!(decoded.len(), expected.len());
    assert_eq!(decoded, expected);
}

#[test]
fn probes_decodes_and_seeks_24bit_96khz_flac_bit_exactly() {
    let dir = TempFixtureDir::new("flac24");
    let raw_path = dir.file("input24.s32le");
    let flac_path = dir.file("input24.flac");

    let boundary_pattern: [i32; 8] = [
        0x0000_0000,
        0x1234_5600,
        -0x6543_2100,
        0x7FFF_FF00,
        i32::MIN,
        0x0000_0100,
        -0x0000_0100,
        0x55AA_3300,
    ];
    let total_stereo_frames = 96_000usize;
    let mut source_i32 = Vec::with_capacity(total_stereo_frames * 2);
    for frame_idx in 0..total_stereo_frames {
        let base_l = boundary_pattern[frame_idx % boundary_pattern.len()];
        let base_r = boundary_pattern[(frame_idx + 5) % boundary_pattern.len()];
        let tag = ((frame_idx as i32) & 0x7FFF) << 8;
        let left = if frame_idx.is_multiple_of(4) {
            base_l
        } else {
            base_l ^ tag
        };
        let right = if frame_idx.is_multiple_of(4) {
            base_r
        } else {
            base_r ^ tag
        };
        source_i32.push(left & !0xFF);
        source_i32.push(right & !0xFF);
    }

    let mut raw_bytes = Vec::with_capacity(source_i32.len() * 4);
    for sample in &source_i32 {
        raw_bytes.extend_from_slice(&sample.to_le_bytes());
    }
    fs::write(&raw_path, &raw_bytes).expect("failed to write raw s32le 24-bit fixture");

    encode_raw_s32le_24bit_to_flac(&raw_path, &flac_path, 96_000, 2);

    let mut full_session = FfmpegDecodeSession::spawn(DecodeSourceConfig::from_path(&flac_path))
        .expect("expected 24-bit FLAC decode session to spawn");

    let format = full_session.format().clone();
    assert_eq!(format.sample_rate_hz, 96_000);
    assert_eq!(format.valid_bits, 24);
    assert_eq!(format.bit_depth, SampleBitDepth::Pcm24);
    assert_eq!(format.channels, 2);
    assert_eq!(format.codec_name, "flac");
    assert_eq!(format.duration_ms, Some(1_000));

    let full_decoded = drain_all_samples(&mut full_session, 4_096);
    assert_eq!(full_decoded.len(), 192_000);
    assert_eq!(full_decoded, source_i32);

    let seek_cfg = DecodeSourceConfig::from_path(&flac_path).with_seek_position_ms(Some(500));
    let mut seek_session =
        FfmpegDecodeSession::spawn(seek_cfg).expect("expected seeked 24-bit FLAC session to spawn");
    let seek_decoded = drain_all_samples(&mut seek_session, 2_048);
    assert_eq!(seek_decoded.len(), 96_000);
    assert_eq!(&seek_decoded[..], &source_i32[96_000..]);
}

#[test]
fn maps_http_403_forbidden_and_forwards_custom_headers() {
    let listener = TcpListener::bind("127.0.0.1:0").expect("failed to bind local TCP listener");
    let addr = listener.local_addr().expect("failed to read listener addr");

    let server_thread = thread::spawn(move || {
        let (mut stream, _) = listener.accept().expect("expected ffmpeg HTTP connection");
        let mut req_buf = Vec::with_capacity(1024);
        let mut temp = [0_u8; 512];
        loop {
            let n = stream.read(&mut temp).expect("failed reading HTTP request");
            if n == 0 {
                break;
            }
            req_buf.extend_from_slice(&temp[..n]);
            if req_buf.windows(4).any(|w| w == b"\r\n\r\n") {
                break;
            }
        }
        let request_text = String::from_utf8_lossy(&req_buf).into_owned();
        let response = concat!(
            "HTTP/1.1 403 Forbidden\r\n",
            "Content-Type: text/plain\r\n",
            "Content-Length: 9\r\n",
            "Connection: close\r\n\r\n",
            "Forbidden"
        );
        let _ = stream.write_all(response.as_bytes());
        let _ = stream.flush();
        request_text
    });

    let config = DecodeSourceConfig::new(format!("http://{addr}/expired-stream.flac"))
        .with_headers(vec![
            HeaderPair {
                name: "Referer".to_string(),
                value: "https://music.163.com/".to_string(),
            },
            HeaderPair {
                name: "X-BitAria-Token".to_string(),
                value: "probe-token-42".to_string(),
            },
        ]);

    let err = match FfmpegDecodeSession::spawn(config) {
        Ok(_) => panic!("expected HTTP 403 stream to fail during spawn"),
        Err(err) => err,
    };
    assert_eq!(err, DecoderError::HttpForbidden);
    assert!(err.is_http_forbidden());

    let captured_request = server_thread.join().expect("HTTP server thread panicked");
    let lower_req = captured_request.to_ascii_lowercase();
    assert!(
        lower_req.contains("referer: https://music.163.com/"),
        "missing Referer header in request:\n{captured_request}"
    );
    assert!(
        lower_req.contains("x-bitaria-token: probe-token-42"),
        "missing custom header in request:\n{captured_request}"
    );
}

#[test]
fn duplicates_mono_24bit_flac_to_stereo_bit_exactly_with_odd_buffers() {
    let dir = TempFixtureDir::new("mono24");
    let raw_path = dir.file("mono24.s32le");
    let flac_path = dir.file("mono24.flac");

    let pattern: [i32; 6] = [
        0x1234_5600,
        -0x6543_2100,
        0x7FFF_FF00,
        i32::MIN,
        0x0000_0100,
        -0x0000_0100,
    ];
    let mono_frames = 4_800usize;
    let mut source_mono = Vec::with_capacity(mono_frames);
    for idx in 0..mono_frames {
        source_mono.push(pattern[idx % pattern.len()]);
    }

    let mut raw_bytes = Vec::with_capacity(source_mono.len() * 4);
    for sample in &source_mono {
        raw_bytes.extend_from_slice(&sample.to_le_bytes());
    }
    fs::write(&raw_path, &raw_bytes).expect("failed writing mono 24-bit raw fixture");

    encode_raw_s32le_24bit_to_flac(&raw_path, &flac_path, 48_000, 1);

    let mut session = FfmpegDecodeSession::spawn(DecodeSourceConfig::from_path(&flac_path))
        .expect("expected mono 24-bit FLAC session to spawn");

    let format = session.format().clone();
    assert_eq!(format.sample_rate_hz, 48_000);
    assert_eq!(format.valid_bits, 24);
    assert_eq!(format.bit_depth, SampleBitDepth::Pcm24);
    assert_eq!(format.channels, 1);
    assert_eq!(format.codec_name, "flac");
    assert_eq!(session.output_channels(), 2);

    let mut tiny_buf = [0_i32; 1];
    assert_eq!(
        session
            .read_samples(&mut tiny_buf)
            .expect("single-sample buffer should return 0 cleanly"),
        0
    );

    let mut decoded = Vec::with_capacity(mono_frames * 2);
    let mut odd_buf = [0_i32; 7];
    loop {
        let count = session
            .read_samples(&mut odd_buf)
            .expect("expected mono read_samples to succeed");
        if count == 0 {
            break;
        }
        assert_eq!(count % 2, 0);
        assert!(count <= 6);
        decoded.extend_from_slice(&odd_buf[..count]);
    }

    let mut expected_stereo = Vec::with_capacity(mono_frames * 2);
    for sample in source_mono {
        expected_stereo.push(sample);
        expected_stereo.push(sample);
    }
    assert_eq!(decoded.len(), expected_stereo.len());
    assert_eq!(decoded, expected_stereo);
}

#[test]
fn respawns_multichannel_flac_with_stereo_downmix() {
    let dir = TempFixtureDir::new("ch6");
    let raw_path = dir.file("ch6.s16le");
    let flac_path = dir.file("ch6.flac");

    let frames = 4_800usize;
    let channels = 6_u16;
    let mut raw_bytes = Vec::with_capacity(frames * usize::from(channels) * 2);
    for frame_idx in 0..frames {
        let val: i16 = if frame_idx % 20 < 10 { 12_000 } else { -12_000 };
        for ch in 0..channels {
            let sample = val.wrapping_sub(i16::try_from(ch * 500).unwrap_or(0));
            raw_bytes.extend_from_slice(&sample.to_le_bytes());
        }
    }
    fs::write(&raw_path, &raw_bytes).expect("failed writing 6ch raw fixture");

    encode_raw_s16le_to_flac(&raw_path, &flac_path, 48_000, channels);

    let mut session = FfmpegDecodeSession::spawn(DecodeSourceConfig::from_path(&flac_path))
        .expect("expected 6ch FLAC session to spawn with stereo downmix");

    let format = session.format().clone();
    assert_eq!(format.sample_rate_hz, 48_000);
    assert_eq!(format.valid_bits, 16);
    assert_eq!(format.bit_depth, SampleBitDepth::Pcm16);
    assert_eq!(format.channels, 6);
    assert_eq!(format.codec_name, "flac");
    assert_eq!(session.output_channels(), 2);

    let decoded = drain_all_samples(&mut session, 1_024);
    assert_eq!(decoded.len(), frames * 2);
    assert!(decoded.iter().any(|&s| s != 0));
}

#[test]
fn returns_ffmpeg_not_found_when_custom_binary_does_not_exist() {
    let dir = TempFixtureDir::new("missing-bin");
    let missing_bin = dir.file("definitely-nonexistent-ffmpeg-binary");
    let cfg = DecodeSourceConfig::new("dummy.flac").with_ffmpeg_bin(missing_bin);
    let res = FfmpegDecodeSession::spawn(cfg);
    assert!(matches!(res, Err(DecoderError::FfmpegNotFound(_))));
}

#[test]
fn streams_http_loopback_flac_to_clean_eof_and_reaps_on_early_drop() {
    let dir = TempFixtureDir::new("http-flac");
    let raw_path = dir.file("http.s16le");
    let flac_path = dir.file("http.flac");

    let stereo_frames = 8_820usize;
    let mut source_i16 = Vec::with_capacity(stereo_frames * 2);
    for idx in 0..stereo_frames {
        let left = ((idx as i32 * 37) % 30_000 - 15_000) as i16;
        let right = -left;
        source_i16.push(left);
        source_i16.push(right);
    }
    let mut raw_bytes = Vec::with_capacity(source_i16.len() * 2);
    for sample in &source_i16 {
        raw_bytes.extend_from_slice(&sample.to_le_bytes());
    }
    fs::write(&raw_path, &raw_bytes).expect("failed writing raw fixture");
    encode_raw_s16le_to_flac(&raw_path, &flac_path, 44_100, 2);
    let flac_bytes = fs::read(&flac_path).expect("failed reading encoded flac");

    let listener = TcpListener::bind("127.0.0.1:0").expect("failed binding HTTP listener");
    let addr = listener.local_addr().expect("failed reading addr");
    let payload = flac_bytes.clone();
    let server = thread::spawn(move || {
        let (mut stream, _) = listener.accept().expect("expected HTTP client");
        let mut req = [0_u8; 1024];
        let _ = stream.read(&mut req);
        let header = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: audio/flac\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            payload.len()
        );
        stream
            .write_all(header.as_bytes())
            .expect("failed writing HTTP 200 header");
        stream
            .write_all(&payload)
            .expect("failed writing FLAC body");
        let _ = stream.flush();
    });

    let mut session =
        FfmpegDecodeSession::spawn(DecodeSourceConfig::new(format!("http://{addr}/track.flac")))
            .expect("expected loopback HTTP session to spawn");
    let decoded = drain_all_samples(&mut session, 1_024);
    server.join().expect("HTTP server thread failed");

    let expected: Vec<i32> = source_i16.iter().map(|&s| i32::from(s) << 16).collect();
    assert_eq!(decoded, expected);

    let long_raw_path = dir.file("long.s32le");
    let long_flac_path = dir.file("long.flac");
    let long_frames = 96_000 * 12;
    let mut long_raw = Vec::with_capacity(long_frames * 8);
    let mut lfsr: u32 = 0xACE1_1234;
    for _ in 0..long_frames * 2 {
        lfsr ^= lfsr << 13;
        lfsr ^= lfsr >> 17;
        lfsr ^= lfsr << 5;
        let sample = ((lfsr as i32) & !0xFF).wrapping_shr(1) & !0xFF;
        long_raw.extend_from_slice(&sample.to_le_bytes());
    }
    fs::write(&long_raw_path, &long_raw).expect("failed writing long raw fixture");
    encode_raw_s32le_24bit_to_flac(&long_raw_path, &long_flac_path, 96_000, 2);
    let long_flac_bytes = fs::read(&long_flac_path).expect("failed reading long flac");
    let initial_burst = (6 * 1024 * 1024).min(long_flac_bytes.len() / 2);

    let slow_listener =
        TcpListener::bind("127.0.0.1:0").expect("failed binding slow HTTP listener");
    let slow_addr = slow_listener
        .local_addr()
        .expect("failed reading slow addr");
    let slow_server = thread::spawn(move || {
        let (mut stream, _) = slow_listener.accept().expect("expected slow HTTP client");
        let mut req = [0_u8; 1024];
        let _ = stream.read(&mut req);
        let header = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: audio/flac\r\nContent-Length: {}\r\n\r\n",
            long_flac_bytes.len()
        );
        let _ = stream.write_all(header.as_bytes());
        let _ = stream.write_all(&long_flac_bytes[..initial_burst]);
        let _ = stream.flush();
        for chunk in long_flac_bytes[initial_burst..].chunks(1024) {
            if stream.write_all(chunk).is_err() || stream.flush().is_err() {
                return;
            }
            thread::sleep(std::time::Duration::from_millis(25));
        }
    });

    let mut early_session = FfmpegDecodeSession::spawn(DecodeSourceConfig::new(format!(
        "http://{slow_addr}/live.flac"
    )))
    .expect("expected slow HTTP session to spawn");
    let mut first_chunk = [0_i32; 64];
    let n = early_session
        .read_samples(&mut first_chunk)
        .expect("expected initial chunk decode");
    assert!(n > 0 && n.is_multiple_of(2));

    let drop_start = std::time::Instant::now();
    drop(early_session);
    assert!(
        drop_start.elapsed() < std::time::Duration::from_secs(1),
        "dropping FfmpegDecodeSession must kill and reap ffmpeg promptly"
    );

    slow_server
        .join()
        .expect("slow server should exit once dropped session kills ffmpeg");
}
