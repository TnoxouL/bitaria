use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use bitaria_core::{
    AudioQualityTier, BitAriaCore, CoreConfig, CoreEvent, MemoryCredentialVault, PlayableItem,
    ProviderLaunchConfig, SearchCategory, SourceOriginTag,
};
use bitaria_ncm::{NcmPackageSpec, NcmTrackMetadata, pack_ncm_container};
use bitaria_output::{AudioOutputSink, OutputError};
use bitaria_protocol::{
    AuthoritativeStreamFormat, HostOperatingState, OutputRouteKind, PlaybackPhase,
    SignalPathSnapshot,
};

static TMP_SEQ: AtomicU64 = AtomicU64::new(1);

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(label: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "bitaria_core_e2e_{label}_{}_{}_{}",
            std::process::id(),
            nanos,
            seq
        ));
        fs::create_dir_all(&dir).expect("create temp e2e dir");
        Self { path: dir }
    }

    fn file(&self, name: &str) -> PathBuf {
        self.path.join(name)
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn generate_flac_fixture(path: &Path, sample_rate_hz: u32, duration_sec: &str, freq_hz: u32) {
    let status = Command::new("ffmpeg")
        .stdin(Stdio::null())
        .args([
            "-nostdin",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            &format!(
                "sine=frequency={freq_hz}:sample_rate={sample_rate_hz}:duration={duration_sec}"
            ),
            "-ac",
            "2",
            "-sample_fmt",
            "s16",
            "-c:a",
            "flac",
        ])
        .arg(path)
        .status()
        .expect("spawn ffmpeg to generate flac fixture");
    assert!(status.success(), "ffmpeg fixture generation failed");
}

fn build_real_go_sidecar(out_path: &Path) -> bool {
    let candidates = [
        std::env::var_os("BITARIA_OFFICIAL_PLUGINS_DIR")
            .map(|p| PathBuf::from(p).join("providers/netease")),
        Some(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../../../bitaria-official-plugins/providers/netease"),
        ),
    ];
    let Some(sidecar_dir) = candidates.into_iter().flatten().find(|p| p.is_dir()) else {
        eprintln!("skipping real sidecar e2e: bitaria-official-plugins repo not present");
        return false;
    };
    let status = Command::new("go")
        .args(["build", "-o"])
        .arg(out_path)
        .arg("./cmd/bitaria-ncm-bridge")
        .current_dir(&sidecar_dir)
        .status()
        .expect("invoke go build for real bitaria-ncm-bridge");
    assert!(status.success(), "go build bitaria-ncm-bridge failed");
    true
}

#[derive(Default)]
struct RecordingSinkState {
    configured_rates: Vec<u32>,
    total_samples: usize,
    flushes: usize,
    pauses: usize,
    generation: u64,
}

struct RecordingSink {
    state: Arc<Mutex<RecordingSinkState>>,
    current_format: Option<AuthoritativeStreamFormat>,
}

impl RecordingSink {
    fn new(state: Arc<Mutex<RecordingSinkState>>) -> Self {
        Self {
            state,
            current_format: None,
        }
    }

    fn snapshot_now(&self) -> SignalPathSnapshot {
        let guard = self.state.lock().unwrap();
        let hw_rate = self.current_format.as_ref().map(|f| f.sample_rate_hz);
        SignalPathSnapshot {
            requested_quality: None,
            source_origin: SourceOriginTag::OfficialOriginal,
            authoritative_format: self.current_format.clone(),
            hardware_sample_rate_hz: hw_rate,
            output_route: OutputRouteKind::ExternalHostBitPerfect,
            host_state: HostOperatingState::SilentBypassBitPerfect,
            external_host_connected: true,
            stream_generation: guard.generation,
            ..Default::default()
        }
    }
}

impl AudioOutputSink for RecordingSink {
    fn configure_stream(
        &mut self,
        format: &AuthoritativeStreamFormat,
    ) -> Result<SignalPathSnapshot, OutputError> {
        format.validate()?;
        self.current_format = Some(format.clone());
        {
            let mut guard = self.state.lock().unwrap();
            guard.generation += 1;
            guard.configured_rates.push(format.sample_rate_hz);
        }
        Ok(self.snapshot_now())
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        let mut guard = self.state.lock().unwrap();
        guard.total_samples += samples.len();
        Ok(samples.len())
    }

    fn pause(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        self.state.lock().unwrap().pauses += 1;
        Ok(self.snapshot_now())
    }

    fn resume(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        Ok(self.snapshot_now())
    }

    fn flush(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        {
            let mut guard = self.state.lock().unwrap();
            guard.flushes += 1;
            guard.generation += 1;
        }
        Ok(self.snapshot_now())
    }

    fn refresh_signal_path(&mut self) -> SignalPathSnapshot {
        self.snapshot_now()
    }
}

struct MockUpstreamServer {
    addr: SocketAddr,
    shutdown: Arc<AtomicBool>,
    resolve_calls: Arc<AtomicU32>,
    handle: Option<JoinHandleWrapper>,
}

struct JoinHandleWrapper(thread::JoinHandle<()>);

impl MockUpstreamServer {
    fn start(flac_bytes: Arc<Vec<u8>>) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock upstream server");
        listener.set_nonblocking(true).expect("set nonblocking");
        let addr = listener.local_addr().expect("mock upstream local addr");
        let shutdown = Arc::new(AtomicBool::new(false));
        let resolve_calls = Arc::new(AtomicU32::new(0));

        let srv_shutdown = Arc::clone(&shutdown);
        let srv_calls = Arc::clone(&resolve_calls);
        let srv_flac = Arc::clone(&flac_bytes);

        let handle = thread::spawn(move || {
            while !srv_shutdown.load(Ordering::Acquire) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let calls = Arc::clone(&srv_calls);
                        let flac = Arc::clone(&srv_flac);
                        thread::spawn(move || {
                            handle_mock_http(stream, addr, &calls, &flac);
                        });
                    }
                    Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(10));
                    }
                    Err(_) => break,
                }
            }
        });

        Self {
            addr,
            shutdown,
            resolve_calls,
            handle: Some(JoinHandleWrapper(handle)),
        }
    }

    fn base_url(&self) -> String {
        format!("http://{}", self.addr)
    }

    fn resolve_count(&self) -> u32 {
        self.resolve_calls.load(Ordering::Acquire)
    }
}

impl Drop for MockUpstreamServer {
    fn drop(&mut self) {
        self.shutdown.store(true, Ordering::Release);
        if let Some(JoinHandleWrapper(handle)) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

fn read_http_request(stream: &mut TcpStream) -> Option<String> {
    let mut raw = Vec::with_capacity(4096);
    let mut chunk = [0_u8; 2048];
    let mut header_end: Option<usize> = None;
    let mut content_len: usize = 0;

    loop {
        if let Some(end_idx) = header_end
            && raw.len() >= end_idx + content_len
        {
            break;
        }
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                raw.extend_from_slice(&chunk[..n]);
                if header_end.is_none()
                    && let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n")
                {
                    let end = pos + 4;
                    header_end = Some(end);
                    let hdr_str = String::from_utf8_lossy(&raw[..pos]);
                    for line in hdr_str.lines() {
                        if let Some((k, v)) = line.split_once(':')
                            && k.trim().eq_ignore_ascii_case("content-length")
                            && let Ok(len) = v.trim().parse::<usize>()
                        {
                            content_len = len;
                        }
                    }
                }
            }
            Err(_) => break,
        }
    }
    if raw.is_empty() {
        None
    } else {
        Some(String::from_utf8_lossy(&raw).into_owned())
    }
}

fn handle_mock_http(
    mut stream: TcpStream,
    addr: SocketAddr,
    resolve_calls: &AtomicU32,
    flac_bytes: &[u8],
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let Some(req_text) = read_http_request(&mut stream) else {
        return;
    };
    let first_line = req_text.lines().next().unwrap_or("");
    let path = first_line.split_whitespace().nth(1).unwrap_or("/");
    let clean_path = path.split('?').next().unwrap_or(path);

    if clean_path == "/audio/expired.flac" {
        let resp = "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        let _ = stream.write_all(resp.as_bytes());
        return;
    }

    if clean_path == "/audio/fresh.flac" {
        let hdr = format!(
            concat!(
                "HTTP/1.1 200 OK\r\n",
                "Content-Type: audio/flac\r\n",
                "Accept-Ranges: bytes\r\n",
                "Content-Length: {}\r\n",
                "Connection: close\r\n\r\n"
            ),
            flac_bytes.len()
        );
        let _ = stream.write_all(hdr.as_bytes());
        let _ = stream.write_all(flac_bytes);
        return;
    }

    let body = match clean_path {
        "/weapi/nuser/account/get" => concat!(
            r#"{"code":200,"profile":{"userId":42001,"#,
            r#""nickname":"HiResListener","avatarUrl":"","vipType":11}}"#
        )
        .to_string(),
        "/weapi/cloudsearch/get/web" => concat!(
            r#"{"code":200,"result":{"songCount":1,"songs":[{"id":9001,"#,
            r#""name":"Online HiRes Piece","ar":[{"name":"Composer"}],"#,
            r#""al":{"name":"Master Album","picUrl":""},"dt":1200}]}}"#
        )
        .to_string(),
        "/weapi/song/enhance/player/url/v1" => {
            let call_num = resolve_calls.fetch_add(1, Ordering::AcqRel) + 1;
            let audio_path = if call_num == 1 {
                "/audio/expired.flac"
            } else {
                "/audio/fresh.flac"
            };
            format!(
                concat!(
                    r#"{{"code":200,"data":[{{"id":9001,"url":"http://{}{}", "#,
                    r#""br":1411200,"size":{},"expi":1200,"type":"flac","#,
                    r#""encodeType":"flac","freeTrialInfo":null}}]}}"#
                ),
                addr,
                audio_path,
                flac_bytes.len()
            )
        }
        _ => r#"{"code":404,"message":"not mocked"}"#.to_string(),
    };

    let resp = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    );
    let _ = stream.write_all(resp.as_bytes());
}

#[test]
fn real_go_sidecar_403_auto_recovery_and_mixed_queue_with_local_flac_and_ncm() {
    let dir = TempDirGuard::new("full_chain");
    let sidecar_bin = dir.file("bitaria-ncm-bridge");
    if !build_real_go_sidecar(&sidecar_bin) {
        return;
    }

    let online_flac_path = dir.file("online_48k.flac");
    generate_flac_fixture(&online_flac_path, 48_000, "0.6", 440);
    let online_flac_bytes = Arc::new(fs::read(&online_flac_path).expect("read online flac"));

    let local_flac_path = dir.file("local_44k1.flac");
    generate_flac_fixture(&local_flac_path, 44_100, "0.4", 660);

    let local_96k_flac = dir.file("local_96k.flac");
    generate_flac_fixture(&local_96k_flac, 96_000, "0.4", 880);
    let ncm_payload = fs::read(&local_96k_flac).expect("read 96k flac");
    let ncm_meta = NcmTrackMetadata {
        music_id: Some("777".to_string()),
        music_name: "Encrypted HiRes".to_string(),
        artists: vec!["Studio".to_string()],
        album: "Vault".to_string(),
        album_pic_url: None,
        format: Some("flac".to_string()),
        bitrate_bps: Some(2_304_000),
        duration_ms: Some(400),
    };
    let ncm_bytes = pack_ncm_container(&NcmPackageSpec {
        rc4_key: b"bitaria_e2e_test_key",
        metadata: Some(&ncm_meta),
        cover_art: None,
        cover_frame_padding: 0,
        audio_bytes: &ncm_payload,
    })
    .expect("pack ncm fixture");
    let local_ncm_path = dir.file("local_96k.ncm");
    fs::write(&local_ncm_path, ncm_bytes).expect("write ncm fixture");

    let upstream = MockUpstreamServer::start(Arc::clone(&online_flac_bytes));

    let sink_state = Arc::new(Mutex::new(RecordingSinkState::default()));
    let launch =
        ProviderLaunchConfig::new(&sidecar_bin).args(["--upstream-base-url", &upstream.base_url()]);
    let vault = Arc::new(MemoryCredentialVault::new());
    let config = CoreConfig::default()
        .with_provider_launch(launch)
        .with_vault(vault)
        .with_provider_timeout(Duration::from_secs(3))
        .with_quality_tier(AudioQualityTier::Hires);

    assert!(!config.settings.allow_unblock);

    let core = BitAriaCore::with_sink(
        config,
        Box::new(RecordingSink::new(Arc::clone(&sink_state))),
    )
    .expect("create BitAriaCore with real Go sidecar");
    let events_rx = core.subscribe_events();

    let hs = core.handshake().expect("real sidecar handshake");
    assert_eq!(hs.provider_id, "netease");

    core.import_cookies("MUSIC_U=e2e_cookie_token")
        .expect("import session cookie");
    let auth = core.auth_status().expect("auth status via real sidecar");
    assert!(auth.logged_in);
    assert_eq!(auth.user_id, Some(42001));

    let search = core
        .search("Online", SearchCategory::Track, 10, 0)
        .expect("search via real sidecar");
    assert_eq!(search.tracks.len(), 1);
    let online_track = search.tracks[0].clone();

    let queue = vec![
        PlayableItem::ProviderTrack {
            track: online_track,
        },
        PlayableItem::LocalFile {
            path: local_flac_path.to_string_lossy().into_owned(),
            title: Some("Local 44.1k".to_string()),
        },
        PlayableItem::LocalFile {
            path: local_ncm_path.to_string_lossy().into_owned(),
            title: Some("Local 96k NCM".to_string()),
        },
    ];

    let _ = core.replace_queue_and_play(queue, 0);

    let mut saw_recovered = false;
    let mut saw_rates_done = false;
    let deadline = Instant::now() + Duration::from_secs(12);
    while Instant::now() < deadline {
        if let Ok(evt) = events_rx.recv_timeout(Duration::from_millis(100))
            && matches!(evt, CoreEvent::StreamRecovered { .. })
        {
            saw_recovered = true;
        }
        let rates = sink_state.lock().unwrap().configured_rates.clone();
        if rates.contains(&48_000) && rates.contains(&44_100) && rates.contains(&96_000) {
            saw_rates_done = true;
            break;
        }
    }

    assert!(saw_recovered, "expected automatic HTTP 403 recovery event");
    assert!(
        upstream.resolve_count() >= 2,
        "expected sidecar stream re-resolution on HTTP 403"
    );
    assert!(
        saw_rates_done,
        "expected mixed queue to play 48k online -> 44.1k local -> 96k .ncm, got {:?}",
        sink_state.lock().unwrap().configured_rates
    );

    let final_snap = core.progress_snapshot();
    assert!(matches!(
        final_snap.phase,
        PlaybackPhase::Playing | PlaybackPhase::Stopped | PlaybackPhase::Idle
    ));

    core.shutdown();
}
