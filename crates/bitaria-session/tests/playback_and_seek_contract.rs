use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use bitaria_ncm::{NcmPackageSpec, NcmTrackMetadata, pack_ncm_container};
use bitaria_output::{AudioOutputSink, OutputError};
use bitaria_protocol::{
    AudioQualityTier, AuthoritativeStreamFormat, HostOperatingState, OutputRouteKind, PlayableItem,
    PlaybackPhase, SampleBitDepth, SignalPathSnapshot, SourceOriginTag, TrackSummary,
};
use bitaria_session::{PlaybackSessionController, SessionEvent, SessionMediaSource};

static FIXTURE_SEQ: AtomicU64 = AtomicU64::new(1);

struct TempDirGuard {
    path: PathBuf,
}

impl TempDirGuard {
    fn new(tag: &str) -> Self {
        let id = FIXTURE_SEQ.fetch_add(1, Ordering::Relaxed);
        let dir_name = format!("bitaria-session-test-{tag}-{}-{id}", std::process::id());
        let path = std::env::temp_dir().join(dir_name);
        fs::create_dir_all(&path).expect("failed creating temp fixture directory");
        Self { path }
    }

    fn file(&self, name: &str) -> PathBuf {
        self.path.join(name)
    }

    fn list_file_names(&self) -> Vec<String> {
        let mut names = Vec::new();
        if let Ok(entries) = fs::read_dir(&self.path) {
            for entry in entries.flatten() {
                names.push(entry.file_name().to_string_lossy().into_owned());
            }
        }
        names.sort();
        names
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum SinkCall {
    Configure {
        format: AuthoritativeStreamFormat,
        generation: u64,
    },
    Pause {
        generation: u64,
    },
    Resume {
        generation: u64,
    },
    Flush {
        generation: u64,
    },
}

struct SinkSharedState {
    generation: u64,
    paused: bool,
    current_format: Option<AuthoritativeStreamFormat>,
    calls: Vec<SinkCall>,
    samples_by_generation: HashMap<u64, Vec<i32>>,
    frame_gate_limit: Option<usize>,
    refresh_count: usize,
    simulated_host_rate_hz: Option<u32>,
}

struct RecordingSinkHandle {
    state: Arc<(Mutex<SinkSharedState>, Condvar)>,
}

impl RecordingSinkHandle {
    fn new_pair() -> (Box<dyn AudioOutputSink>, Self) {
        let shared = Arc::new((
            Mutex::new(SinkSharedState {
                generation: 0,
                paused: false,
                current_format: None,
                calls: Vec::new(),
                samples_by_generation: HashMap::new(),
                frame_gate_limit: None,
                refresh_count: 0,
                simulated_host_rate_hz: None,
            }),
            Condvar::new(),
        ));
        let sink = RecordingSink {
            state: Arc::clone(&shared),
        };
        let handle = Self { state: shared };
        (Box::new(sink), handle)
    }

    fn set_frame_gate(&self, max_frames_in_current_gen: Option<usize>) {
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink state poisoned");
        guard.frame_gate_limit = max_frames_in_current_gen;
        cvar.notify_all();
    }

    fn set_simulated_host_rate(&self, rate_hz: Option<u32>) {
        let (lock, _) = &*self.state;
        let mut guard = lock.lock().expect("sink state poisoned");
        guard.simulated_host_rate_hz = rate_hz;
    }

    fn wait_for_frames_in_generation(&self, generation: u64, min_frames: usize, timeout: Duration) {
        let (lock, cvar) = &*self.state;
        let deadline = Instant::now() + timeout;
        let mut guard = lock.lock().expect("sink state poisoned");
        loop {
            let frames = guard
                .samples_by_generation
                .get(&generation)
                .map_or(0, |v| v.len() / 2);
            if frames >= min_frames {
                return;
            }
            let now = Instant::now();
            assert!(
                now < deadline,
                "timed out waiting for {min_frames} frames in generation {generation}, got {frames}"
            );
            let (next_guard, _) = cvar
                .wait_timeout(guard, deadline - now)
                .expect("condvar wait poisoned");
            guard = next_guard;
        }
    }

    fn calls(&self) -> Vec<SinkCall> {
        let (lock, _) = &*self.state;
        lock.lock().expect("sink state poisoned").calls.clone()
    }

    fn generation_samples(&self, generation: u64) -> Vec<i32> {
        let (lock, _) = &*self.state;
        lock.lock()
            .expect("sink state poisoned")
            .samples_by_generation
            .get(&generation)
            .cloned()
            .unwrap_or_default()
    }

    fn current_generation(&self) -> u64 {
        let (lock, _) = &*self.state;
        lock.lock().expect("sink state poisoned").generation
    }

    fn refresh_count(&self) -> usize {
        let (lock, _) = &*self.state;
        lock.lock().expect("sink state poisoned").refresh_count
    }
}

struct RecordingSink {
    state: Arc<(Mutex<SinkSharedState>, Condvar)>,
}

impl RecordingSink {
    fn snapshot_from_guard(guard: &SinkSharedState) -> SignalPathSnapshot {
        let hw_rate = guard
            .simulated_host_rate_hz
            .or_else(|| guard.current_format.as_ref().map(|f| f.sample_rate_hz));
        SignalPathSnapshot {
            requested_quality: None,
            source_origin: SourceOriginTag::OfficialOriginal,
            authoritative_format: guard.current_format.clone(),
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
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink state poisoned");
        guard.generation += 1;
        guard.paused = false;
        guard.current_format = Some(format.clone());
        let generation = guard.generation;
        guard.calls.push(SinkCall::Configure {
            format: format.clone(),
            generation,
        });
        guard.samples_by_generation.entry(generation).or_default();
        cvar.notify_all();
        Ok(Self::snapshot_from_guard(&guard))
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink state poisoned");
        if guard.current_format.is_none() {
            return Err(OutputError::StreamNotConfigured);
        }
        let generation = guard.generation;
        let existing_samples = guard
            .samples_by_generation
            .get(&generation)
            .map_or(0, Vec::len);
        let allowed_samples = match guard.frame_gate_limit {
            Some(max_frames) => {
                let cap = max_frames * 2;
                if existing_samples >= cap {
                    return Ok(0);
                }
                (cap - existing_samples).min(samples.len()) & !1
            }
            None => samples.len() & !1,
        };
        if allowed_samples == 0 {
            return Ok(0);
        }
        guard
            .samples_by_generation
            .entry(generation)
            .or_default()
            .extend_from_slice(&samples[..allowed_samples]);
        cvar.notify_all();
        Ok(allowed_samples)
    }

    fn pause(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink state poisoned");
        guard.paused = true;
        let generation = guard.generation;
        guard.calls.push(SinkCall::Pause { generation });
        cvar.notify_all();
        Ok(Self::snapshot_from_guard(&guard))
    }

    fn resume(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink state poisoned");
        if guard.current_format.is_none() {
            return Err(OutputError::StreamNotConfigured);
        }
        guard.paused = false;
        let generation = guard.generation;
        guard.calls.push(SinkCall::Resume { generation });
        cvar.notify_all();
        Ok(Self::snapshot_from_guard(&guard))
    }

    fn flush(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        let (lock, cvar) = &*self.state;
        let mut guard = lock.lock().expect("sink state poisoned");
        guard.generation += 1;
        let generation = guard.generation;
        guard.calls.push(SinkCall::Flush { generation });
        guard.samples_by_generation.entry(generation).or_default();
        cvar.notify_all();
        Ok(Self::snapshot_from_guard(&guard))
    }

    fn refresh_signal_path(&mut self) -> SignalPathSnapshot {
        let (lock, _) = &*self.state;
        let mut guard = lock.lock().expect("sink state poisoned");
        guard.refresh_count += 1;
        Self::snapshot_from_guard(&guard)
    }
}

fn build_44k1_16bit_flac(
    dir: &TempDirGuard,
    name: &str,
    stereo_frames: usize,
) -> (PathBuf, Vec<i32>) {
    let raw_path = dir.file(&format!("{name}.s16le"));
    let flac_path = dir.file(&format!("{name}.flac"));

    let mut source_i16 = Vec::with_capacity(stereo_frames * 2);
    for frame_idx in 0..stereo_frames {
        let left = (((frame_idx as i64 * 73) % 60_000) - 30_000) as i16;
        let right = (((frame_idx as i64 * 41 + 9_999) % 60_000) - 30_000) as i16;
        source_i16.push(left);
        source_i16.push(right);
    }

    let mut raw_bytes = Vec::with_capacity(source_i16.len() * 2);
    for &sample in &source_i16 {
        raw_bytes.extend_from_slice(&sample.to_le_bytes());
    }
    fs::write(&raw_path, &raw_bytes).expect("failed writing raw s16le fixture");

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
        .expect("failed running ffmpeg s16le->flac");
    assert!(status.success(), "ffmpeg s16le->flac failed");
    let _ = fs::remove_file(&raw_path);

    let expected_i32 = source_i16.into_iter().map(|s| i32::from(s) << 16).collect();
    (flac_path, expected_i32)
}

fn build_96k_24bit_ncm(
    dir: &TempDirGuard,
    file_name: &str,
    stereo_frames: usize,
) -> (PathBuf, Vec<i32>) {
    let raw_path = dir.file(&format!("{file_name}.s32le"));
    let temp_flac_path = dir.file(&format!("{file_name}.plain.flac"));
    let ncm_path = dir.file(file_name);

    let mut source_i32 = Vec::with_capacity(stereo_frames * 2);
    for frame_idx in 0..stereo_frames {
        let base_l = (((frame_idx as i64 * 193) % 16_000_000) - 8_000_000) as i32;
        let base_r = (((frame_idx as i64 * 131 + 3_333) % 16_000_000) - 8_000_000) as i32;
        source_i32.push((base_l << 8) & !0xFF);
        source_i32.push((base_r << 8) & !0xFF);
    }

    let mut raw_bytes = Vec::with_capacity(source_i32.len() * 4);
    for &sample in &source_i32 {
        raw_bytes.extend_from_slice(&sample.to_le_bytes());
    }
    fs::write(&raw_path, &raw_bytes).expect("failed writing raw s32le fixture");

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
        .arg(&temp_flac_path)
        .status()
        .expect("failed running ffmpeg s32le->flac");
    assert!(status.success(), "ffmpeg s32le->flac failed");

    let flac_bytes = fs::read(&temp_flac_path).expect("failed reading temp flac");
    let _ = fs::remove_file(&raw_path);
    let _ = fs::remove_file(&temp_flac_path);

    let duration_ms = ((stereo_frames as u64) * 1_000) / 96_000;
    let metadata = NcmTrackMetadata {
        music_id: Some("96024".to_string()),
        music_name: "HiRes Test Track".to_string(),
        artists: vec!["BitAria Lab".to_string()],
        album: "Contract Suite".to_string(),
        album_pic_url: None,
        format: Some("flac".to_string()),
        duration_ms: Some(duration_ms),
        bitrate_bps: Some(2_304_000),
    };
    let ncm_bytes = pack_ncm_container(&NcmPackageSpec {
        rc4_key: b"bitaria-session-ncm-rc4-secret-key",
        metadata: Some(&metadata),
        cover_art: None,
        cover_frame_padding: 0,
        audio_bytes: &flac_bytes,
    })
    .expect("failed packing NCM container");

    fs::write(&ncm_path, &ncm_bytes).expect("failed writing NCM file");
    (ncm_path, source_i32)
}

fn wait_for_track_ended(
    rx: &std::sync::mpsc::Receiver<SessionEvent>,
    timeout: Duration,
) -> Vec<SessionEvent> {
    let deadline = Instant::now() + timeout;
    let mut events = Vec::new();
    loop {
        let now = Instant::now();
        assert!(now < deadline, "timed out waiting for TrackEnded event");
        match rx.recv_timeout(deadline - now) {
            Ok(ev) => {
                let ended = matches!(ev, SessionEvent::TrackEnded);
                events.push(ev);
                if ended {
                    return events;
                }
            }
            Err(_) => panic!("event channel closed or timed out before TrackEnded"),
        }
    }
}

fn make_local_item(path: &Path, title: &str) -> PlayableItem {
    PlayableItem::LocalFile {
        path: path.to_string_lossy().into_owned(),
        title: Some(title.to_string()),
    }
}

fn make_provider_item(id: &str, title: &str, duration_ms: Option<u64>) -> PlayableItem {
    PlayableItem::ProviderTrack {
        track: TrackSummary {
            id: id.to_string(),
            provider_id: "netease".to_string(),
            title: title.to_string(),
            artists: vec!["Artist".to_string()],
            artist_ids: Vec::new(),
            album: "Album".to_string(),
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
fn switches_rates_bit_exactly_and_preserves_rate_across_pause_resume_and_200ms_ticks() {
    let dir = TempDirGuard::new("rates-pause-resume");
    let (flac_44k_path, expected_44k) = build_44k1_16bit_flac(&dir, "cd_track", 8_820);
    let (ncm_96k_path, expected_96k) = build_96k_24bit_ncm(&dir, "hires_track.ncm", 28_800);
    let (magic_ncm_path, expected_magic_ncm) = build_96k_24bit_ncm(&dir, "magic_no_ext.bin", 9_600);
    let initial_files = dir.list_file_names();

    let (sink, sink_handle) = RecordingSinkHandle::new_pair();
    let controller = PlaybackSessionController::new(sink).expect("failed creating controller");
    let events_rx = controller.subscribe();

    controller
        .set_queue_context(Some(0), 3)
        .expect("failed setting queue context");

    let item_1 = make_local_item(&flac_44k_path, "CD 44.1k");
    let source_1 = SessionMediaSource::local_file(&flac_44k_path)
        .with_requested_quality(Some(AudioQualityTier::Lossless));
    controller
        .load_and_play(item_1.clone(), source_1, None)
        .expect("failed loading 44.1k FLAC");

    let _ = wait_for_track_ended(&events_rx, Duration::from_secs(5));
    assert_eq!(sink_handle.generation_samples(1), expected_44k);

    sink_handle.set_frame_gate(Some(9_600));
    controller
        .set_queue_context(Some(1), 3)
        .expect("failed updating queue context");

    let item_2 = make_provider_item("96024", "HiRes NCM", Some(300));
    let source_2 = SessionMediaSource::local_file(&ncm_96k_path)
        .with_requested_quality(Some(AudioQualityTier::Hires))
        .with_origin_tag(SourceOriginTag::UnblockedThirdPartyReplacement);
    controller
        .load_and_play(item_2.clone(), source_2, None)
        .expect("failed loading 96k NCM");

    sink_handle.wait_for_frames_in_generation(2, 9_600, Duration::from_secs(5));
    let pos_deadline = Instant::now() + Duration::from_millis(500);
    let playing_snap = loop {
        let snap = controller.snapshot();
        if snap.position_ms >= 100 || Instant::now() >= pos_deadline {
            break snap;
        }
        std::thread::sleep(Duration::from_millis(5));
    };
    assert_eq!(playing_snap.phase, PlaybackPhase::Playing);
    assert_eq!(playing_snap.current_item, Some(item_2));
    assert_eq!(playing_snap.queue_index, Some(1));
    assert_eq!(playing_snap.queue_len, 3);
    assert_eq!(playing_snap.position_ms, 100);
    assert_eq!(
        playing_snap.signal_path.requested_quality,
        Some(AudioQualityTier::Hires)
    );
    assert_eq!(
        playing_snap.signal_path.source_origin,
        SourceOriginTag::UnblockedThirdPartyReplacement
    );
    assert_eq!(playing_snap.signal_path.stream_generation, 2);
    let fmt_96k = playing_snap
        .signal_path
        .authoritative_format
        .expect("expected authoritative format");
    assert_eq!(fmt_96k.sample_rate_hz, 96_000);
    assert_eq!(fmt_96k.valid_bits, 24);
    assert_eq!(fmt_96k.bit_depth, SampleBitDepth::Pcm24);

    sink_handle.set_simulated_host_rate(Some(48_000));
    std::thread::sleep(Duration::from_millis(240));
    assert!(
        sink_handle.refresh_count() >= 2,
        "200ms tick should refresh signal path while active"
    );
    assert_eq!(
        controller.snapshot().signal_path.hardware_sample_rate_hz,
        Some(48_000)
    );
    sink_handle.set_simulated_host_rate(None);

    controller.pause().expect("pause failed");
    let paused_snap = controller.snapshot();
    assert_eq!(paused_snap.phase, PlaybackPhase::Paused);
    assert_eq!(paused_snap.position_ms, 100);
    assert_eq!(paused_snap.signal_path.stream_generation, 2);
    assert_eq!(
        paused_snap.signal_path.hardware_sample_rate_hz,
        Some(96_000)
    );

    sink_handle.set_frame_gate(None);
    std::thread::sleep(Duration::from_millis(40));
    assert_eq!(
        sink_handle.generation_samples(2).len(),
        9_600 * 2,
        "no samples must be pumped while paused"
    );

    controller.resume().expect("resume failed");
    let _ = wait_for_track_ended(&events_rx, Duration::from_secs(5));
    assert_eq!(sink_handle.generation_samples(2), expected_96k);

    let item_3 = make_local_item(&magic_ncm_path, "Magic NCM");
    controller
        .load_and_play(item_3, SessionMediaSource::from_path(&magic_ncm_path), None)
        .expect("failed loading magic-sniffed NCM without .ncm extension");
    let _ = wait_for_track_ended(&events_rx, Duration::from_secs(5));
    assert_eq!(sink_handle.generation_samples(3), expected_magic_ncm);

    assert_eq!(
        dir.list_file_names(),
        initial_files,
        "NCM playback must never write temporary decrypted files to disk"
    );

    let calls = sink_handle.calls();
    let expected_calls_prefix = 5;
    assert!(calls.len() >= expected_calls_prefix);
    assert_configure_call(&calls[0], 1, 44_100, 16);
    assert_configure_call(&calls[1], 2, 96_000, 24);
    assert_eq!(calls[2], SinkCall::Pause { generation: 2 });
    assert_eq!(calls[3], SinkCall::Resume { generation: 2 });
    assert_configure_call(&calls[4], 3, 96_000, 24);
}

fn assert_configure_call(
    call: &SinkCall,
    expected_gen: u64,
    expected_rate_hz: u32,
    expected_bits: u16,
) {
    match call {
        SinkCall::Configure { format, generation } => {
            assert_eq!(*generation, expected_gen);
            assert_eq!(format.sample_rate_hz, expected_rate_hz);
            assert_eq!(format.valid_bits, expected_bits);
        }
        other => panic!("expected SinkCall::Configure, got {other:?}"),
    }
}

#[test]
fn seek_flushes_generation_immediately_and_decodes_exact_remaining_frames_for_flac_and_ncm() {
    let dir = TempDirGuard::new("seek-flush");
    let (flac_path, expected_flac) = build_44k1_16bit_flac(&dir, "seek_flac", 44_100);
    let (ncm_path, expected_ncm) = build_96k_24bit_ncm(&dir, "seek_hires.ncm", 96_000);

    let (sink, sink_handle) = RecordingSinkHandle::new_pair();
    let controller = PlaybackSessionController::new(sink).expect("failed creating controller");
    let events_rx = controller.subscribe();

    sink_handle.set_frame_gate(Some(4_410));
    controller
        .load_and_play(
            make_local_item(&flac_path, "Seek FLAC"),
            SessionMediaSource::local_file(&flac_path),
            None,
        )
        .expect("failed loading FLAC");
    sink_handle.wait_for_frames_in_generation(1, 4_410, Duration::from_secs(5));
    let deadline = Instant::now() + Duration::from_millis(500);
    while controller.snapshot().position_ms != 100 && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(controller.snapshot().position_ms, 100);

    sink_handle.set_frame_gate(None);
    controller.seek(400).expect("mid-playback seek failed");
    assert_eq!(sink_handle.current_generation(), 2);

    let _ = wait_for_track_ended(&events_rx, Duration::from_secs(5));
    let seek_frame_44k = (44_100 * 400) / 1_000;
    let gen2_samples = sink_handle.generation_samples(2);
    assert_eq!(gen2_samples.len(), (44_100 - seek_frame_44k) * 2);
    assert_eq!(
        gen2_samples.as_slice(),
        &expected_flac[seek_frame_44k * 2..]
    );
    assert_eq!(controller.snapshot().position_ms, 1_000);

    sink_handle.set_frame_gate(Some(9_600));
    controller
        .load_and_play(
            make_local_item(&ncm_path, "Seek NCM"),
            SessionMediaSource::local_file(&ncm_path),
            None,
        )
        .expect("failed loading NCM");
    sink_handle.wait_for_frames_in_generation(3, 9_600, Duration::from_secs(5));

    controller.pause().expect("pause before seek failed");
    controller
        .seek(625)
        .expect("seek while paused on NCM loopback failed");

    let paused_after_seek = controller.snapshot();
    assert_eq!(paused_after_seek.phase, PlaybackPhase::Paused);
    assert_eq!(paused_after_seek.position_ms, 625);
    assert_eq!(paused_after_seek.signal_path.stream_generation, 4);

    sink_handle.set_frame_gate(None);
    std::thread::sleep(Duration::from_millis(40));
    assert!(
        sink_handle.generation_samples(4).is_empty(),
        "seeking while paused must hold sink in paused state without pumping samples"
    );

    controller
        .resume()
        .expect("resume after paused NCM seek failed");
    let _ = wait_for_track_ended(&events_rx, Duration::from_secs(5));

    let seek_frame_96k = (96_000 * 625) / 1_000;
    let gen4_samples = sink_handle.generation_samples(4);
    assert_eq!(gen4_samples.len(), (96_000 - seek_frame_96k) * 2);
    assert_eq!(gen4_samples.as_slice(), &expected_ncm[seek_frame_96k * 2..]);
    assert_eq!(controller.snapshot().position_ms, 1_000);

    controller.stop().expect("stop failed");
    let stopped_snap = controller.snapshot();
    assert_eq!(stopped_snap.phase, PlaybackPhase::Stopped);
    assert_eq!(stopped_snap.current_item, None);
    assert_eq!(stopped_snap.position_ms, 0);

    let calls = sink_handle.calls();
    let tail = &calls[calls.len() - 2..];
    assert_eq!(tail[0], SinkCall::Flush { generation: 5 });
    assert_eq!(tail[1], SinkCall::Pause { generation: 5 });
}
