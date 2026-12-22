use std::fs;
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use bitaria_ncm::{
    NcmError, NcmLoopbackServer, NcmPackageSpec, NcmStreamReader, NcmTrackMetadata, has_ncm_magic,
    is_ncm_path, pack_ncm_container,
};

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(prefix: &str) -> Self {
        let unique = format!(
            "{}-{}-{}",
            prefix,
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("clock after epoch")
                .as_nanos()
        );
        let path = std::env::temp_dir().join(unique);
        fs::create_dir_all(&path).expect("create temp dir");
        Self { path }
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn build_deterministic_24bit_stereo_samples(frames: usize) -> Vec<i32> {
    let mut samples = Vec::with_capacity(frames * 2);
    for frame in 0..frames {
        let left_raw = ((frame as u32).wrapping_mul(2654435761) >> 8) & 0x00FF_FFFF;
        let right_raw =
            (((frame as u32) ^ 0x5A5A_5A5A).wrapping_mul(2246822519) >> 8) & 0x00FF_FFFF;
        let left_i32 = (left_raw << 8) as i32;
        let right_i32 = (right_raw << 8) as i32;
        samples.push(left_i32);
        samples.push(right_i32);
    }
    samples
}

fn encode_24bit_96khz_flac(samples_i32_aligned: &[i32]) -> Vec<u8> {
    let mut s24le_bytes = Vec::with_capacity(samples_i32_aligned.len() * 3);
    for &sample in samples_i32_aligned {
        let le = sample.to_le_bytes();
        s24le_bytes.push(le[1]);
        s24le_bytes.push(le[2]);
        s24le_bytes.push(le[3]);
    }

    let mut child = Command::new("ffmpeg")
        .args([
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "s24le",
            "-ar",
            "96000",
            "-ac",
            "2",
            "-i",
            "pipe:0",
            "-c:a",
            "flac",
            "-f",
            "flac",
            "pipe:1",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn ffmpeg encoder");

    let mut stdin = child.stdin.take().expect("ffmpeg stdin");
    let writer = std::thread::spawn(move || {
        stdin
            .write_all(&s24le_bytes)
            .expect("feed s24le pcm into ffmpeg");
    });

    let output = child.wait_with_output().expect("wait ffmpeg encoder");
    writer.join().expect("join pcm writer");
    assert!(
        output.status.success(),
        "ffmpeg flac encode failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert_eq!(&output.stdout[..4], b"fLaC");
    output.stdout
}

struct RawHttpResponse {
    status_code: u16,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl RawHttpResponse {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

fn send_raw_http_request(
    addr: std::net::SocketAddr,
    method: &str,
    path: &str,
    extra_headers: &[(&str, &str)],
) -> RawHttpResponse {
    let mut stream = TcpStream::connect(addr).expect("connect loopback server");
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .expect("set read timeout");

    let mut req = format!("{method} {path} HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n");
    for (k, v) in extra_headers {
        req.push_str(&format!("{k}: {v}\r\n"));
    }
    req.push_str("\r\n");

    stream.write_all(req.as_bytes()).expect("write request");

    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).expect("read response");

    let split_at = raw
        .windows(4)
        .position(|w| w == b"\r\n\r\n")
        .expect("http header separator");
    let head_str = std::str::from_utf8(&raw[..split_at]).expect("utf8 headers");
    let body = raw[split_at + 4..].to_vec();

    let mut lines = head_str.split("\r\n");
    let status_line = lines.next().expect("status line");
    let status_code: u16 = status_line
        .split_whitespace()
        .nth(1)
        .expect("status code token")
        .parse()
        .expect("parse status code");

    let mut headers = Vec::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.push((k.trim().to_string(), v.trim().to_string()));
        }
    }

    RawHttpResponse {
        status_code,
        headers,
        body,
    }
}

fn split_url_path(url: &str) -> &str {
    let without_scheme = url.strip_prefix("http://").expect("http scheme");
    let slash_idx = without_scheme.find('/').expect("path slash");
    &without_scheme[slash_idx..]
}

#[test]
fn invalid_magic_is_rejected() {
    let bad = Arc::<[u8]>::from(b"NOT_NCM_HEADER_DATA".as_slice());
    let err = NcmStreamReader::from_bytes(bad).expect_err("must reject invalid magic");
    assert!(matches!(err, NcmError::InvalidMagic));
}

#[test]
fn stream_reader_decrypts_full_and_random_seeks_bit_exactly() {
    let samples = build_deterministic_24bit_stereo_samples(96_000);
    let flac_bytes = encode_24bit_96khz_flac(&samples);

    let expected_meta = NcmTrackMetadata {
        music_id: Some("1987654321".to_string()),
        music_name: " Glass Horizon ".to_string(),
        artists: vec!["BitAria Ensemble".to_string(), "Lumen Quartet".to_string()],
        album: "Zero Resampling Sessions".to_string(),
        album_pic_url: Some("https://p1.music.126.net/cover.jpg".to_string()),
        format: Some("mp3".to_string()),
        duration_ms: Some(1_000),
        bitrate_bps: Some(4_608_000),
    };
    let cover_bytes = b"\x89PNG\r\n\x1a\ndeterministic-cover-payload";
    let rc4_key = b"bitaria-stateless-rc4-key-2026-k04";

    let ncm_bytes = pack_ncm_container(&NcmPackageSpec {
        rc4_key,
        metadata: Some(&expected_meta),
        cover_art: Some(cover_bytes),
        cover_frame_padding: 29,
        audio_bytes: &flac_bytes,
    })
    .expect("pack standard ncm container");

    let mut mem_reader =
        NcmStreamReader::from_bytes(Arc::from(ncm_bytes.as_slice())).expect("open memory ncm");
    assert_eq!(mem_reader.metadata(), Some(&expected_meta));
    assert_eq!(mem_reader.cover_art(), Some(cover_bytes.as_slice()));
    assert_eq!(mem_reader.audio_len(), flac_bytes.len() as u64);
    assert_eq!(mem_reader.container_format(), "flac");

    let mut full_decrypted = Vec::new();
    mem_reader
        .read_to_end(&mut full_decrypted)
        .expect("read full stream");
    assert_eq!(full_decrypted, flac_bytes);

    let temp = TempDirGuard::new("bitaria-ncm-reader");
    let ncm_path = temp.path.join("sample.ncm");
    fs::write(&ncm_path, &ncm_bytes).expect("write encrypted ncm");

    let mut file_reader = NcmStreamReader::open(&ncm_path).expect("open file ncm");
    assert_eq!(file_reader.container_format(), "flac");

    let total = flac_bytes.len();
    let checkpoints = [
        (SeekFrom::Start(0), 64usize),
        (SeekFrom::Start(253), 521usize),
        (SeekFrom::Current(-137), 333usize),
        (SeekFrom::Start((total / 2) as u64), 4099usize),
        (SeekFrom::End(-777), 777usize),
        (SeekFrom::Start(1), 1024usize),
    ];

    let mut cursor = 0usize;
    for (seek_op, read_len) in checkpoints {
        let new_pos = file_reader.seek(seek_op).expect("random seek") as usize;
        match seek_op {
            SeekFrom::Start(p) => assert_eq!(new_pos, p as usize),
            SeekFrom::Current(d) => assert_eq!(new_pos, (cursor as i64 + d) as usize),
            SeekFrom::End(d) => assert_eq!(new_pos, (total as i64 + d) as usize),
        }
        let actual_len = read_len.min(total - new_pos);
        let mut buf = vec![0u8; actual_len];
        file_reader.read_exact(&mut buf).expect("read after seek");
        assert_eq!(&buf[..], &flac_bytes[new_pos..new_pos + actual_len]);
        cursor = new_pos + actual_len;
    }
}

#[test]
fn loopback_range_server_revocation_and_ffmpeg_sample_accurate_seek() {
    let samples = build_deterministic_24bit_stereo_samples(96_000);
    assert_eq!(samples.len(), 192_000);
    let flac_bytes = encode_24bit_96khz_flac(&samples);
    let total_len = flac_bytes.len();

    let meta = NcmTrackMetadata {
        music_id: Some("42".to_string()),
        music_name: "Loopback Seek Suite".to_string(),
        artists: vec!["BitAria".to_string()],
        album: "ADR-0005".to_string(),
        album_pic_url: None,
        format: Some("flac".to_string()),
        duration_ms: Some(1_000),
        bitrate_bps: Some(2_304_000),
    };
    let ncm_bytes = pack_ncm_container(&NcmPackageSpec {
        rc4_key: b"loopback-range-test-rc4-key-96khz-24bit",
        metadata: Some(&meta),
        cover_art: None,
        cover_frame_padding: 0,
        audio_bytes: &flac_bytes,
    })
    .expect("pack ncm");

    let temp = TempDirGuard::new("bitaria-ncm-loopback");
    let ncm_path = temp.path.join("track.ncm");
    fs::write(&ncm_path, &ncm_bytes).expect("write encrypted ncm file");

    let server = NcmLoopbackServer::new().expect("start loopback server");
    let addr = server.local_addr();

    let lease = server.register_file(&ncm_path).expect("register ncm file");
    assert_eq!(lease.metadata(), Some(&meta));
    assert_eq!(lease.token().len(), 64);
    assert!(lease.token().chars().all(|c| c.is_ascii_hexdigit()));
    assert!(lease.url().starts_with(&format!("http://{addr}/ncm/")));
    assert!(lease.url().ends_with(".flac"));

    let path = split_url_path(lease.url()).to_string();

    let head_resp = send_raw_http_request(addr, "HEAD", &path, &[]);
    assert_eq!(head_resp.status_code, 200);
    assert_eq!(head_resp.header("accept-ranges"), Some("bytes"));
    assert_eq!(
        head_resp.header("content-length"),
        Some(total_len.to_string().as_str())
    );
    assert!(head_resp.body.is_empty());

    let head_range = send_raw_http_request(addr, "HEAD", &path, &[("Range", "bytes=100-355")]);
    assert_eq!(head_range.status_code, 206);
    assert_eq!(head_range.header("content-length"), Some("256"));
    assert_eq!(
        head_range.header("content-range"),
        Some(format!("bytes 100-355/{total_len}").as_str())
    );
    assert!(head_range.body.is_empty());

    let full_get = send_raw_http_request(addr, "GET", &path, &[]);
    assert_eq!(full_get.status_code, 200);
    assert_eq!(full_get.body, flac_bytes);

    let ranges = [
        (0usize, 511usize),
        (255usize, 1029usize),
        (total_len / 3, total_len / 3 + 2048),
        (total_len - 300, total_len - 1),
    ];
    for (start, end) in ranges {
        let hdr = format!("bytes={start}-{end}");
        let resp = send_raw_http_request(addr, "GET", &path, &[("Range", &hdr)]);
        assert_eq!(resp.status_code, 206);
        assert_eq!(resp.header("accept-ranges"), Some("bytes"));
        assert_eq!(
            resp.header("content-range"),
            Some(format!("bytes {start}-{end}/{total_len}").as_str())
        );
        assert_eq!(
            resp.header("content-length"),
            Some((end - start + 1).to_string().as_str())
        );
        assert_eq!(&resp.body[..], &flac_bytes[start..=end]);
    }

    let tail_start = total_len - 513;
    let open_range = send_raw_http_request(
        addr,
        "GET",
        &path,
        &[("Range", &format!("bytes={tail_start}-"))],
    );
    assert_eq!(open_range.status_code, 206);
    assert_eq!(
        open_range.header("content-range"),
        Some(format!("bytes {tail_start}-{}/{total_len}", total_len - 1).as_str())
    );
    assert_eq!(&open_range.body[..], &flac_bytes[tail_start..]);

    let oob_resp = send_raw_http_request(
        addr,
        "GET",
        &path,
        &[("Range", &format!("bytes={total_len}-"))],
    );
    assert_eq!(oob_resp.status_code, 416);

    let clamped_end_resp = send_raw_http_request(
        addr,
        "GET",
        &path,
        &[("Range", &format!("bytes=0-{total_len}"))],
    );
    assert_eq!(clamped_end_resp.status_code, 206);
    assert_eq!(
        clamped_end_resp.header("content-range"),
        Some(format!("bytes 0-{}/{total_len}", total_len - 1).as_str())
    );
    assert_eq!(clamped_end_resp.body, flac_bytes);

    let utf8_range_resp = send_raw_http_request(addr, "HEAD", &path, &[("Range", "字节=0-10")]);
    assert_eq!(utf8_range_resp.status_code, 200);

    let unknown_resp = send_raw_http_request(
        addr,
        "GET",
        "/ncm/0000000000000000000000000000000000000000000000000000000000000000.flac",
        &[],
    );
    assert_eq!(unknown_resp.status_code, 404);

    let ff_out = Command::new("ffmpeg")
        .args([
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-ss",
            "0.5",
            "-i",
            lease.url(),
            "-c:a",
            "pcm_s32le",
            "-f",
            "s32le",
            "pipe:1",
        ])
        .output()
        .expect("run ffmpeg seek over loopback range url");
    assert!(
        ff_out.status.success(),
        "ffmpeg seek failed: {}",
        String::from_utf8_lossy(&ff_out.stderr)
    );
    assert_eq!(ff_out.stdout.len(), 96_000 * 4);

    let decoded_samples: Vec<i32> = ff_out
        .stdout
        .chunks_exact(4)
        .map(|chunk| i32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
        .collect();
    assert_eq!(decoded_samples.len(), 96_000);
    assert_eq!(&decoded_samples[..], &samples[96_000..192_000]);

    lease.revoke();
    let revoked_resp = send_raw_http_request(addr, "GET", &path, &[]);
    assert_eq!(revoked_resp.status_code, 404);

    let dropped_path = {
        let mem_lease = server
            .register_bytes(Arc::from(ncm_bytes.as_slice()))
            .expect("register memory bytes");
        let p = split_url_path(mem_lease.url()).to_string();
        let active_resp = send_raw_http_request(addr, "HEAD", &p, &[]);
        assert_eq!(active_resp.status_code, 200);
        p
    };
    let after_drop_resp = send_raw_http_request(addr, "GET", &dropped_path, &[]);
    assert_eq!(after_drop_resp.status_code, 404);

    drop(server);
    assert!(TcpStream::connect_timeout(&addr, Duration::from_millis(200)).is_err());
}

#[test]
fn metadata_variants_format_sniffing_and_helpers_work() {
    assert!(is_ncm_path("C:/Music/Track01.NCM"));
    assert!(!is_ncm_path("/tmp/track.flac"));

    let raw_netease_json = r#"{
        "musicId": 135792468,
        "musicName": "Numeric ID Song",
        "artist": [["First Artist", 11], ["Second Artist", 22]],
        "album": "Studio Master",
        "format": "flac",
        "duration": 215000,
        "bitrate": 3200000
    }"#;
    let parsed = NcmTrackMetadata::from_ncm_json(raw_netease_json).expect("parse numeric id json");
    assert_eq!(parsed.music_id.as_deref(), Some("135792468"));
    assert_eq!(parsed.artists, vec!["First Artist", "Second Artist"]);
    let summary = parsed.to_track_summary("fallback", "netease", true);
    assert_eq!(summary.id, "135792468");
    assert_eq!(summary.provider_id, "netease");
    assert!(summary.is_cloud);
    assert_eq!(summary.title, "Numeric ID Song");

    for (header_bytes, expected_ext) in [
        (b"ID3\x04\x00\x00\x00\x00\x00\x10payload".as_slice(), "mp3"),
        (b"OggS\x00\x02\x00\x00\x00\x00payload".as_slice(), "ogg"),
        (b"RIFF\x24\x00\x00\x00WAVEfmt ".as_slice(), "wav"),
    ] {
        let packed = pack_ncm_container(&NcmPackageSpec {
            rc4_key: b"format-sniff-key",
            metadata: None,
            cover_art: None,
            cover_frame_padding: 0,
            audio_bytes: header_bytes,
        })
        .expect("pack minimal ncm");
        assert!(has_ncm_magic(&packed));

        let mut reader =
            NcmStreamReader::from_bytes(Arc::from(packed.as_slice())).expect("open minimal ncm");
        assert!(reader.metadata().is_none());
        assert!(reader.cover_art().is_none());
        assert_eq!(reader.container_format(), expected_ext);

        let mut out = Vec::new();
        reader.read_to_end(&mut out).expect("decrypt payload");
        assert_eq!(out, header_bytes);
    }
}
