use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use bitaria_decoder::DecoderError;
use bitaria_ncm::{NcmPackageSpec, NcmTrackMetadata, pack_ncm_container};
use bitaria_output::{AudioOutputSink, OutputError};
use bitaria_protocol::{
    AudioQualityTier, AuthoritativeStreamFormat, HeaderPair, HostOperatingState, OutputRouteKind,
    PlayableItem, PlaybackPhase, ResolvedAudioStream, SampleBitDepth, SignalPathSnapshot,
    SourceOriginTag, TrackSummary,
};
use bitaria_session::{PlaybackSessionController, SessionError, SessionEvent, SessionMediaSource};

static FIXTURE_SEQ: AtomicU64 = AtomicU64::new(1);

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(tag: &str) -> Self {
        let id = FIXTURE_SEQ.fetch_add(1, Ordering::Relaxed);
        let dir_name = format!("bitaria-session-preload-{tag}-{}-{id}", std::process::id());
        let path = std::env::temp_dir().join(dir_name);
        fs::create_dir_all(&path).expect("failed creating temp directory");
        Self { path }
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

struct SinkState {
    generation: u64,
    current_format: Option<AuthoritativeStreamFormat>,
    configured_formats: Vec<(u64, AuthoritativeStreamFormat)>,
    samples_by_generation: HashMap<u64, Vec<i32>>,
    gated_generation: Option<(u64, usize)>,
}

struct TestSinkHandle {
    state: Arc<(Mutex<SinkState>, Condvar)>,
}

impl TestSinkHandle {
    fn new_pair() -> (Box<dyn AudioOutputSink>, Self) {
        let shared = Arc::new((
            Mutex::new(SinkState {
                generation: 0,
                current_format: None,
                configured_formats: Vec::new(),
                samples_by_generation: HashMap::new(),
                gated_generation: None,
            }),
            Condvar::new(),
        ));
        (
            Box::new(TestSink {
                state: Arc::clone(&shared),
            }),
            Self { state: shared },
        )
    }

    fn gate_generation(&self, generation: u64, max_frames: usize) {
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink poisoned");
        guard.gated_generation = Some((generation, max_frames));
        cvar.notify_all();
    }

    fn clear_gate(&self) {
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink poisoned");
        guard.gated_generation = None;
        cvar.notify_all();
    }

    fn wait_for_frames(&self, generation: u64, min_frames: usize, timeout: Duration) {
        let (lock, cvar) = &*self.state;
        let deadline = Instant::now() + timeout;
        let mut guard = lock.lock().expect("sink poisoned");
        loop {
            let frames = guard
                .samples_by_generation
                .get(&generation)
                .map_or(0, |v| v.len() / 2);
            if frames >= min_frames {
                return;
            }
            let now = Instant::now();
            assert!(now < deadline, "timed out waiting for frames");
            let (next_guard, _) = cvar
                .wait_timeout(guard, deadline - now)
                .expect("condvar poisoned");
            guard = next_guard;
        }
    }

    fn configured_formats(&self) -> Vec<(u64, AuthoritativeStreamFormat)> {
        let (lock, _) = &*self.state;
        lock.lock()
            .expect("sink poisoned")
            .configured_formats
            .clone()
    }

    fn samples(&self, generation: u64) -> Vec<i32> {
        let (lock, _) = &*self.state;
        lock.lock()
            .expect("sink poisoned")
            .samples_by_generation
            .get(&generation)
            .cloned()
            .unwrap_or_default()
    }
}

struct TestSink {
    state: Arc<(Mutex<SinkState>, Condvar)>,
}

impl TestSink {
    fn make_snapshot(guard: &SinkState) -> SignalPathSnapshot {
        SignalPathSnapshot {
            requested_quality: None,
            source_origin: SourceOriginTag::OfficialOriginal,
            authoritative_format: guard.current_format.clone(),
            hardware_sample_rate_hz: guard.current_format.as_ref().map(|f| f.sample_rate_hz),
            output_route: OutputRouteKind::ExternalHostBitPerfect,
            host_state: HostOperatingState::SilentBypassBitPerfect,
            external_host_connected: true,
            stream_generation: guard.generation,
            ..Default::default()
        }
    }
}

impl AudioOutputSink for TestSink {
    fn configure_stream(
        &mut self,
        format: &AuthoritativeStreamFormat,
    ) -> Result<SignalPathSnapshot, OutputError> {
        format.validate()?;
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink poisoned");
        guard.generation += 1;
        guard.current_format = Some(format.clone());
        let generation = guard.generation;
        guard.configured_formats.push((generation, format.clone()));
        guard.samples_by_generation.entry(generation).or_default();
        cvar.notify_all();
        Ok(Self::make_snapshot(&guard))
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink poisoned");
        if guard.current_format.is_none() {
            return Err(OutputError::StreamNotConfigured);
        }
        let generation = guard.generation;
        let written_len = guard
            .samples_by_generation
            .get(&generation)
            .map_or(0, Vec::len);
        let allowed = match guard.gated_generation {
            Some((gated_gen, max_frames)) if gated_gen == generation => {
                let cap = max_frames * 2;
                if written_len >= cap {
                    return Ok(0);
                }
                (cap - written_len).min(samples.len()) & !1
            }
            _ => samples.len() & !1,
        };
        if allowed == 0 {
            return Ok(0);
        }
        guard
            .samples_by_generation
            .entry(generation)
            .or_default()
            .extend_from_slice(&samples[..allowed]);
        cvar.notify_all();
        Ok(allowed)
    }

    fn pause(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        let (lock, _) = &*self.state;
        let guard = lock.lock().expect("sink poisoned");
        Ok(Self::make_snapshot(&guard))
    }

    fn resume(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        let (lock, _) = &*self.state;
        let guard = lock.lock().expect("sink poisoned");
        Ok(Self::make_snapshot(&guard))
    }

    fn flush(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink poisoned");
        guard.generation += 1;
        let generation = guard.generation;
        guard.samples_by_generation.entry(generation).or_default();
        cvar.notify_all();
        Ok(Self::make_snapshot(&guard))
    }

    fn refresh_signal_path(&mut self) -> SignalPathSnapshot {
        let (lock, _) = &*self.state;
        let guard = lock.lock().expect("sink poisoned");
        Self::make_snapshot(&guard)
    }
}

fn encode_44k1_16bit_flac(
    dir: &TempDirGuard,
    name: &str,
    stereo_frames: usize,
) -> (PathBuf, Vec<i32>) {
    let raw_path = dir.file(&format!("{name}.s16le"));
    let flac_path = dir.file(&format!("{name}.flac"));

    let mut source_i16 = Vec::with_capacity(stereo_frames * 2);
    for idx in 0..stereo_frames {
        let l = (((idx as i64 * 53 + 100) % 50_000) - 25_000) as i16;
        let r = -l;
        source_i16.push(l);
        source_i16.push(r);
    }

    let mut raw_bytes = Vec::with_capacity(source_i16.len() * 2);
    for &s in &source_i16 {
        raw_bytes.extend_from_slice(&s.to_le_bytes());
    }
    fs::write(&raw_path, &raw_bytes).expect("failed writing raw s16le");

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
            "44100",
            "-ac",
            "2",
            "-i",
        ])
        .arg(&raw_path)
        .args(["-c:a", "flac", "-sample_fmt", "s16"])
        .arg(&flac_path)
        .status()
        .expect("failed running ffmpeg");
    assert!(status.success());
    let _ = fs::remove_file(&raw_path);

    let expected = source_i16.into_iter().map(|s| i32::from(s) << 16).collect();
    (flac_path, expected)
}

fn encode_96k_24bit_ncm(
    dir: &TempDirGuard,
    name: &str,
    stereo_frames: usize,
) -> (PathBuf, Vec<i32>) {
    let raw_path = dir.file(&format!("{name}.s32le"));
    let flac_path = dir.file(&format!("{name}.tmp.flac"));
    let ncm_path = dir.file(&format!("{name}.ncm"));

    let mut source_i32 = Vec::with_capacity(stereo_frames * 2);
    for idx in 0..stereo_frames {
        let l = ((((idx as i64 * 179) % 12_000_000) - 6_000_000) as i32) << 8;
        let r = ((((idx as i64 * 97 + 777) % 12_000_000) - 6_000_000) as i32) << 8;
        source_i32.push(l & !0xFF);
        source_i32.push(r & !0xFF);
    }

    let mut raw_bytes = Vec::with_capacity(source_i32.len() * 4);
    for &s in &source_i32 {
        raw_bytes.extend_from_slice(&s.to_le_bytes());
    }
    fs::write(&raw_path, &raw_bytes).expect("failed writing raw s32le");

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
            "96000",
            "-ac",
            "2",
            "-i",
        ])
        .arg(&raw_path)
        .args([
            "-c:a",
            "flac",
            "-sample_fmt",
            "s32",
            "-bits_per_raw_sample",
            "24",
        ])
        .arg(&flac_path)
        .status()
        .expect("failed running ffmpeg");
    assert!(status.success());

    let flac_bytes = fs::read(&flac_path).expect("failed reading flac");
    let _ = fs::remove_file(&raw_path);
    let _ = fs::remove_file(&flac_path);

    let meta = NcmTrackMetadata {
        music_id: Some("88896".to_string()),
        music_name: "Gapless Next 96k".to_string(),
        artists: vec!["BitAria".to_string()],
        album: "Preload".to_string(),
        album_pic_url: None,
        format: Some("flac".to_string()),
        duration_ms: Some(((stereo_frames as u64) * 1_000) / 96_000),
        bitrate_bps: None,
    };
    let ncm_bytes = pack_ncm_container(&NcmPackageSpec {
        rc4_key: b"preload-gapless-ncm-key-2496",
        metadata: Some(&meta),
        cover_art: None,
        cover_frame_padding: 0,
        audio_bytes: &flac_bytes,
    })
    .expect("failed packing NCM");

    fs::write(&ncm_path, &ncm_bytes).expect("failed writing NCM");
    (ncm_path, source_i32)
}

fn make_track_item(id: &str, title: &str, duration_ms: Option<u64>) -> PlayableItem {
    PlayableItem::ProviderTrack {
        track: TrackSummary {
            id: id.to_string(),
            provider_id: "netease".to_string(),
            title: title.to_string(),
            artists: vec!["BitAria".to_string()],
            artist_ids: Vec::new(),
            album: "Suite".to_string(),
            album_id: None,
            cover_url: None,
            duration_ms,
            is_cloud: false,
            is_podcast: false,
            requires_vip: false,
        },
    }
}

#[test]
fn gapless_preload_transitions_across_same_and_heterogeneous_sample_rates_and_emits_15s_window() {
    let dir = TempDirGuard::new("gapless");
    let (track1_path, expected_1) = encode_44k1_16bit_flac(&dir, "t1_16sec", 44_100 * 16);
    let (track2_path, expected_2) = encode_44k1_16bit_flac(&dir, "t2_same_44k", 8_820);
    let (track3_ncm_path, expected_3) = encode_96k_24bit_ncm(&dir, "t3_hetero_96k", 19_200);

    let (sink, sink_handle) = TestSinkHandle::new_pair();
    let controller = PlaybackSessionController::new(sink).expect("failed creating controller");
    let events_rx = controller.subscribe();

    sink_handle.gate_generation(1, 4_410);
    let item_1 = make_track_item("1", "Track 1 (16s)", Some(16_000));
    let source_1 = SessionMediaSource::local_file(&track1_path)
        .with_requested_quality(Some(AudioQualityTier::Lossless));

    controller
        .load_and_play(item_1.clone(), source_1, Some(500))
        .expect("failed starting track 1 at 500ms");

    let item_2 = make_track_item("2", "Track 2 (44.1k)", Some(200));
    let source_2 = SessionMediaSource::local_file(&track2_path)
        .with_requested_quality(Some(AudioQualityTier::Lossless))
        .with_origin_tag(SourceOriginTag::FreeTrialPreview {
            start_ms: 0,
            end_ms: 200,
        });
    controller
        .preload_next(item_2.clone(), source_2)
        .expect("failed staging preload for track 2");

    sink_handle.wait_for_frames(1, 4_410, Duration::from_secs(5));

    sink_handle.gate_generation(2, 4_410);

    let mut preload_window_events = Vec::new();
    let mut transitions = Vec::new();
    let deadline = Instant::now() + Duration::from_secs(8);
    while Instant::now() < deadline {
        match events_rx.recv_timeout(Duration::from_millis(50)) {
            Ok(SessionEvent::PreloadWindowReached { remaining_ms }) => {
                preload_window_events.push(remaining_ms);
            }
            Ok(SessionEvent::TrackTransitioned {
                item,
                format,
                signal_path,
            }) => {
                transitions.push((item, format, signal_path));
                if transitions.len() == 2 {
                    break;
                }
            }
            Ok(_) => {}
            Err(_) => {
                if !preload_window_events.is_empty() {
                    sink_handle.gate_generation(2, 4_410);
                }
            }
        }
        if !preload_window_events.is_empty() && transitions.len() < 2 {
            sink_handle.gate_generation(2, 4_410);
        }
    }

    assert!(
        !preload_window_events.is_empty(),
        "expected PreloadWindowReached once remaining_ms <= 15_000"
    );
    assert!(preload_window_events[0] <= 15_000);
    assert_eq!(
        transitions.len(),
        2,
        "expected gapless transition to track 2"
    );
    assert_eq!(transitions[1].0, item_2);
    assert_eq!(transitions[1].1.sample_rate_hz, 44_100);
    assert_eq!(
        transitions[1].2.source_origin,
        SourceOriginTag::FreeTrialPreview {
            start_ms: 0,
            end_ms: 200,
        }
    );

    sink_handle.wait_for_frames(2, 4_410, Duration::from_secs(5));

    let item_3 = make_track_item("3", "Track 3 (96k NCM)", Some(200));
    let source_3 = SessionMediaSource::local_file(&track3_ncm_path)
        .with_requested_quality(Some(AudioQualityTier::Hires))
        .with_origin_tag(SourceOriginTag::UnblockedThirdPartyReplacement);
    controller
        .preload_next(item_3.clone(), source_3)
        .expect("failed preloading heterogeneous 96k NCM track 3");

    std::thread::sleep(Duration::from_millis(120));
    sink_handle.clear_gate();

    let mut ended = false;
    let end_deadline = Instant::now() + Duration::from_secs(8);
    while Instant::now() < end_deadline {
        if let Ok(ev) = events_rx.recv_timeout(Duration::from_millis(100)) {
            match ev {
                SessionEvent::TrackTransitioned {
                    item,
                    format,
                    signal_path,
                } => {
                    transitions.push((item, format, signal_path));
                }
                SessionEvent::TrackEnded => {
                    ended = true;
                    break;
                }
                _ => {}
            }
        }
    }

    assert!(ended, "expected TrackEnded after track 3 completed");
    assert_eq!(transitions.len(), 3);
    assert_eq!(transitions[2].0, item_3);
    assert_eq!(transitions[2].1.sample_rate_hz, 96_000);
    assert_eq!(transitions[2].1.valid_bits, 24);
    assert_eq!(transitions[2].1.bit_depth, SampleBitDepth::Pcm24);
    assert_eq!(
        transitions[2].2.requested_quality,
        Some(AudioQualityTier::Hires)
    );
    assert_eq!(
        transitions[2].2.source_origin,
        SourceOriginTag::UnblockedThirdPartyReplacement
    );
    assert_eq!(transitions[2].2.stream_generation, 3);

    let start_frame_1 = (44_100 * 500) / 1_000;
    assert_eq!(
        sink_handle.samples(1).as_slice(),
        &expected_1[start_frame_1 * 2..]
    );
    assert_eq!(sink_handle.samples(2), expected_2);
    assert_eq!(sink_handle.samples(3), expected_3);

    let configured = sink_handle.configured_formats();
    assert_eq!(configured.len(), 3);
    assert_eq!(configured[0].0, 1);
    assert_eq!(configured[0].1.sample_rate_hz, 44_100);
    assert_eq!(configured[1].0, 2);
    assert_eq!(configured[1].1.sample_rate_hz, 44_100);
    assert_eq!(configured[2].0, 3);
    assert_eq!(configured[2].1.sample_rate_hz, 96_000);

    sink_handle.gate_generation(4, 2_205);
    controller
        .load_and_play(
            make_track_item("4", "Short Before Stop", Some(200)),
            SessionMediaSource::local_file(&track2_path),
            None,
        )
        .expect("failed loading track 4");
    controller
        .preload_next(
            make_track_item("5", "Cancelled Preload", Some(200)),
            SessionMediaSource::local_file(&track3_ncm_path),
        )
        .expect("failed preloading track 5");
    std::thread::sleep(Duration::from_millis(80));
    controller
        .stop()
        .expect("stop while preloaded next is ready must clean up cleanly");
    assert_eq!(controller.snapshot().phase, PlaybackPhase::Stopped);
}

#[test]
fn reports_http_403_forbidden_with_exact_position_on_startup_and_mid_stream_seek() {
    let dir = TempDirGuard::new("http-403");
    let (flac_path, _) = encode_44k1_16bit_flac(&dir, "remote_track", 44_100);
    let flac_bytes = Arc::new(fs::read(&flac_path).expect("failed reading flac"));

    let forbidden_listener = TcpListener::bind("127.0.0.1:0").expect("failed binding 403 server");
    let forbidden_addr = forbidden_listener
        .local_addr()
        .expect("failed reading addr");
    let server_403 = thread::spawn(move || {
        if let Ok((mut stream, _)) = forbidden_listener.accept() {
            let mut req = [0_u8; 2048];
            let read_n = stream.read(&mut req).unwrap_or(0);
            let req_text = String::from_utf8_lossy(&req[..read_n]);
            assert!(
                req_text
                    .to_ascii_lowercase()
                    .contains("x-bitaria-token: expired-1"),
                "expected custom header on HTTP stream request, got: {req_text}"
            );
            let resp = concat!(
                "HTTP/1.1 403 Forbidden\r\n",
                "Content-Type: text/plain\r\n",
                "Content-Length: 9\r\n",
                "Connection: close\r\n\r\n",
                "Forbidden"
            );
            let _ = stream.write_all(resp.as_bytes());
            let _ = stream.flush();
        }
    });

    let (sink, sink_handle) = TestSinkHandle::new_pair();
    let controller = PlaybackSessionController::new(sink).expect("failed creating controller");
    let events_rx = controller.subscribe();

    let missing_bin_err = controller.load_and_play(
        make_track_item("0", "Missing Bin", None),
        SessionMediaSource::local_file(&flac_path)
            .with_ffmpeg_bin(dir.file("nonexistent-ffmpeg-bin")),
        Some(321),
    );
    assert!(matches!(
        missing_bin_err,
        Err(SessionError::Decoder(DecoderError::FfmpegNotFound(_)))
    ));

    let expired_stream = ResolvedAudioStream {
        url: format!("http://{forbidden_addr}/expired.flac"),
        headers: vec![HeaderPair {
            name: "X-BitAria-Token".to_string(),
            value: "expired-1".to_string(),
        }],
        container_hint: Some("flac".to_string()),
        declared_bitrate_bps: None,
        size_bytes: None,
        expires_at_unix_ms: None,
        origin_tag: SourceOriginTag::OfficialOriginal,
    };

    let start_res = controller.load_and_play(
        make_track_item("403-start", "Expired Direct URL", Some(1_000)),
        SessionMediaSource::remote_stream(expired_stream, Some(AudioQualityTier::Lossless)),
        Some(12_345),
    );
    assert!(
        matches!(&start_res, Err(err) if err.is_http_forbidden()),
        "expected HTTP 403 error on load_and_play, got {start_res:?}"
    );
    server_403.join().expect("403 server panicked");

    let snap_403 = controller.snapshot();
    assert!(matches!(snap_403.phase, PlaybackPhase::Failed { .. }));
    assert_eq!(snap_403.position_ms, 12_345);

    let mut saw_startup_403_event = false;
    while let Ok(ev) = events_rx.try_recv() {
        if let SessionEvent::StreamFailed {
            is_http_forbidden: true,
            position_ms: 12_345,
            ..
        } = ev
        {
            saw_startup_403_event = true;
        }
    }
    assert!(
        saw_startup_403_event,
        "expected StreamFailed with is_http_forbidden=true and position_ms=12_345"
    );

    let expiring_listener =
        TcpListener::bind("127.0.0.1:0").expect("failed binding expiring server");
    let expiring_addr = expiring_listener.local_addr().expect("failed reading addr");
    let served_count = Arc::new(AtomicU64::new(0));
    let worker_count = Arc::clone(&served_count);
    let worker_flac = Arc::clone(&flac_bytes);

    let expiring_server = thread::spawn(move || {
        while let Ok((mut stream, _)) = expiring_listener.accept() {
            let mut req = [0_u8; 2048];
            let n = stream.read(&mut req).unwrap_or(0);
            if n == 0 {
                continue;
            }
            let seq = worker_count.fetch_add(1, Ordering::SeqCst);
            if seq == 0 {
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: audio/flac\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    worker_flac.len()
                );
                let _ = stream.write_all(hdr.as_bytes());
                let _ = stream.write_all(&worker_flac);
                let _ = stream.flush();
            } else {
                let resp = concat!(
                    "HTTP/1.1 403 Forbidden\r\n",
                    "Content-Type: text/plain\r\n",
                    "Content-Length: 9\r\n",
                    "Connection: close\r\n\r\n",
                    "Forbidden"
                );
                let _ = stream.write_all(resp.as_bytes());
                let _ = stream.flush();
                break;
            }
        }
    });

    sink_handle.gate_generation(1, 8_820);
    let expiring_stream = ResolvedAudioStream {
        url: format!("http://{expiring_addr}/expiring.flac"),
        headers: Vec::new(),
        container_hint: Some("flac".to_string()),
        declared_bitrate_bps: None,
        size_bytes: Some(flac_bytes.len() as u64),
        expires_at_unix_ms: None,
        origin_tag: SourceOriginTag::OfficialOriginal,
    };

    controller
        .load_and_play(
            make_track_item("403-seek", "Expiring Mid-Stream", Some(1_000)),
            SessionMediaSource::remote_stream(expiring_stream, Some(AudioQualityTier::Lossless)),
            None,
        )
        .expect("first HTTP 200 load should succeed");

    sink_handle.wait_for_frames(1, 8_820, Duration::from_secs(5));
    let pos_before_seek = controller.snapshot().position_ms;
    assert!(
        (180..=220).contains(&pos_before_seek),
        "expected ~200ms after 8820 frames, got {pos_before_seek}ms"
    );

    let seek_res = controller.seek(650);
    assert!(
        matches!(&seek_res, Err(err) if err.is_http_forbidden()),
        "expected HTTP 403 when seeking on expired URL, got {seek_res:?}"
    );
    expiring_server.join().expect("expiring server panicked");

    let snap_after_seek_403 = controller.snapshot();
    assert!(matches!(
        snap_after_seek_403.phase,
        PlaybackPhase::Failed { .. }
    ));
    assert_eq!(snap_after_seek_403.position_ms, 650);

    let mut saw_seek_403_event = false;
    while let Ok(ev) = events_rx.try_recv() {
        if let SessionEvent::StreamFailed {
            is_http_forbidden: true,
            position_ms: 650,
            ..
        } = ev
        {
            saw_seek_403_event = true;
        }
    }
    assert!(
        saw_seek_403_event,
        "expected StreamFailed with is_http_forbidden=true and position_ms=650"
    );
}
