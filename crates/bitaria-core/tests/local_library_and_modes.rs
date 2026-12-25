use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use bitaria_core::config::resolve_desktop_config_dir_from_env;
use bitaria_core::queue::{
    build_shuffle_order, resolve_auto_next_index, resolve_manual_next_index,
    resolve_manual_prev_index,
};
use bitaria_core::{
    AudioQualityTier, BitAriaCore, CoreConfig, CoreError, CoreEvent, MediaKeyAction,
    MemoryCredentialVault, PlayMode, PlayableItem, PlaybackPhase, PlaybackSettings,
    ProviderLaunchConfig,
};
use bitaria_ncm::{NcmPackageSpec, NcmTrackMetadata, pack_ncm_container};
use bitaria_output::{AudioOutputSink, OutputError};
use bitaria_protocol::{
    AuthoritativeStreamFormat, HostOperatingState, OutputRouteKind, SignalPathSnapshot,
    SourceOriginTag,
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
            "bitaria_m1_test_{label}_{}_{}_{}",
            std::process::id(),
            nanos,
            seq
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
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

#[derive(Default)]
struct RecordingSinkState {
    configured_formats: Vec<AuthoritativeStreamFormat>,
    pauses: usize,
    resumes: usize,
    flushes: usize,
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
            guard.configured_formats.push(format.clone());
        }
        Ok(self.snapshot_now())
    }

    fn write_samples(&mut self, samples: &[i32]) -> Result<usize, OutputError> {
        Ok(samples.len())
    }

    fn pause(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        self.state.lock().unwrap().pauses += 1;
        Ok(self.snapshot_now())
    }

    fn resume(&mut self) -> Result<SignalPathSnapshot, OutputError> {
        self.state.lock().unwrap().resumes += 1;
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

fn isolated_core_config() -> CoreConfig {
    CoreConfig::default()
        .with_provider_launch(ProviderLaunchConfig::new("nonexistent-sidecar-unused"))
        .with_vault(Arc::new(MemoryCredentialVault::new()))
}

fn run_ffmpeg(args: &[&str], out_path: &Path) {
    let status = Command::new("ffmpeg")
        .stdin(Stdio::null())
        .args(["-nostdin", "-y", "-hide_banner", "-loglevel", "error"])
        .args(args)
        .arg(out_path)
        .status()
        .expect("spawn ffmpeg");
    assert!(status.success(), "ffmpeg failed for {}", out_path.display());
}

fn generate_sine_flac(
    path: &Path,
    sample_rate_hz: u32,
    duration_sec: &str,
    freq_hz: u32,
    sample_fmt: &str,
    metadata: &[(&str, &str)],
) {
    let src =
        format!("sine=frequency={freq_hz}:sample_rate={sample_rate_hz}:duration={duration_sec}");
    let mut args = vec![
        "-f",
        "lavfi",
        "-i",
        &src,
        "-ac",
        "2",
        "-sample_fmt",
        sample_fmt,
        "-c:a",
        "flac",
    ];
    let mut pairs = Vec::new();
    for (k, v) in metadata {
        pairs.push(format!("{k}={v}"));
    }
    for pair in &pairs {
        args.push("-metadata");
        args.push(pair);
    }
    run_ffmpeg(&args, path);
}

#[test]
fn play_mode_navigator_covers_sequential_repeat_and_shuffle() {
    assert_eq!(
        resolve_auto_next_index(PlayMode::Sequential, 3, Some(0), &[]),
        Some(1)
    );
    assert_eq!(
        resolve_auto_next_index(PlayMode::Sequential, 3, Some(2), &[]),
        None
    );
    assert!(matches!(
        resolve_manual_next_index(PlayMode::Sequential, 3, Some(2), &[]),
        Err(CoreError::QueueIndexOutOfBounds { index: 3, len: 3 })
    ));
    assert_eq!(
        resolve_manual_prev_index(PlayMode::Sequential, 3, Some(0), &[]).unwrap(),
        0
    );

    assert_eq!(
        resolve_auto_next_index(PlayMode::RepeatAll, 3, Some(2), &[]),
        Some(0)
    );
    assert_eq!(
        resolve_manual_next_index(PlayMode::RepeatAll, 3, Some(2), &[]).unwrap(),
        0
    );
    assert_eq!(
        resolve_manual_prev_index(PlayMode::RepeatAll, 3, Some(0), &[]).unwrap(),
        2
    );

    assert_eq!(
        resolve_auto_next_index(PlayMode::RepeatOne, 3, Some(1), &[]),
        Some(1)
    );
    assert_eq!(
        resolve_manual_next_index(PlayMode::RepeatOne, 3, Some(2), &[]).unwrap(),
        0
    );
    assert_eq!(
        resolve_manual_prev_index(PlayMode::RepeatOne, 3, Some(0), &[]).unwrap(),
        2
    );

    let order = build_shuffle_order(5, Some(2));
    assert_eq!(order.len(), 5);
    assert_eq!(order[0], 2);
    let mut sorted = order.clone();
    sorted.sort_unstable();
    assert_eq!(sorted, vec![0, 1, 2, 3, 4]);

    let last = order[4];
    assert_eq!(
        resolve_auto_next_index(PlayMode::Shuffle, 5, Some(last), &order),
        Some(order[0])
    );
    assert_eq!(
        resolve_manual_next_index(PlayMode::Shuffle, 5, Some(last), &order).unwrap(),
        order[0]
    );
    assert_eq!(
        resolve_manual_prev_index(PlayMode::Shuffle, 5, Some(order[0]), &order).unwrap(),
        last
    );
}

#[test]
fn core_repeat_one_repeat_all_shuffle_and_media_keys_behave_accurately() {
    let dir = TempDirGuard::new("modes_playback");
    let track_a = dir.file("a.flac");
    let track_b = dir.file("b.flac");
    generate_sine_flac(&track_a, 44_100, "0.25", 440, "s16", &[]);
    generate_sine_flac(&track_b, 48_000, "0.25", 660, "s16", &[]);

    let item_a = PlayableItem::LocalFile {
        path: track_a.to_string_lossy().into_owned(),
        title: Some("Track A".to_string()),
    };
    let item_b = PlayableItem::LocalFile {
        path: track_b.to_string_lossy().into_owned(),
        title: Some("Track B".to_string()),
    };

    let sink_state = Arc::new(Mutex::new(RecordingSinkState::default()));
    let core = BitAriaCore::with_sink(
        isolated_core_config(),
        Box::new(RecordingSink::new(Arc::clone(&sink_state))),
    )
    .expect("create core");
    let rx = core.subscribe_events();

    core.set_play_mode(PlayMode::RepeatOne);
    core.replace_queue_and_play(vec![item_a.clone(), item_b.clone()], 0)
        .expect("start repeat_one");

    let mut repeat_a_changes = 0usize;
    let deadline = Instant::now() + Duration::from_secs(6);
    while Instant::now() < deadline && repeat_a_changes < 3 {
        if let Ok(CoreEvent::TrackChanged {
            queue_index, item, ..
        }) = rx.recv_timeout(Duration::from_millis(100))
            && queue_index == Some(0)
            && item == item_a
        {
            repeat_a_changes += 1;
        }
    }
    assert!(
        repeat_a_changes >= 3,
        "expected RepeatOne to self-loop TrackChanged >= 3 times, got {repeat_a_changes}"
    );

    core.stop().expect("stop repeat_one loop before manual navigation");
    let next_snap = core.next_track().expect("manual next in RepeatOne");
    assert_eq!(next_snap.queue_index, Some(1));
    let prev_snap = core.prev_track().expect("manual prev in RepeatOne");
    assert_eq!(prev_snap.queue_index, Some(0));
    let wrap_prev = core.prev_track().expect("manual prev wrap in RepeatOne");
    assert_eq!(wrap_prev.queue_index, Some(1));

    core.set_play_mode(PlayMode::RepeatAll);
    let mut saw_wrap_to_zero = false;
    let deadline2 = Instant::now() + Duration::from_secs(5);
    while Instant::now() < deadline2 {
        if let Ok(CoreEvent::TrackChanged { queue_index, .. }) =
            rx.recv_timeout(Duration::from_millis(100))
            && queue_index == Some(0)
        {
            saw_wrap_to_zero = true;
            break;
        }
    }
    assert!(
        saw_wrap_to_zero,
        "expected RepeatAll to wrap from index 1 to 0"
    );

    core.handle_media_key(MediaKeyAction::Stop)
        .expect("stop via media key");
    assert_eq!(core.progress_snapshot().phase, PlaybackPhase::Stopped);

    core.handle_media_key(MediaKeyAction::PlayPause)
        .expect("resume/start from Stopped via media key");
    assert_eq!(core.progress_snapshot().phase, PlaybackPhase::Playing);

    core.handle_media_key(MediaKeyAction::PlayPause)
        .expect("pause via media key");
    assert_eq!(core.progress_snapshot().phase, PlaybackPhase::Paused);

    core.handle_media_key(MediaKeyAction::PlayPause)
        .expect("resume from Paused via media key");
    assert_eq!(core.progress_snapshot().phase, PlaybackPhase::Playing);

    core.handle_media_key(MediaKeyAction::NextTrack)
        .expect("next via media key");
    core.handle_media_key(MediaKeyAction::PrevTrack)
        .expect("prev via media key");

    core.set_play_mode(PlayMode::Shuffle);
    core.enqueue(item_a.clone());
    assert_eq!(core.queue_snapshot().play_mode, PlayMode::Shuffle);
    assert_eq!(core.queue_snapshot().items.len(), 3);
    core.play_index(2).expect("relocate in shuffle");
    core.next_track().expect("next in shuffle");

    core.set_play_mode(PlayMode::Sequential);
    core.replace_queue_and_play(vec![item_a.clone()], 0)
        .expect("start single sequential track");
    core.set_play_mode(PlayMode::RepeatOne);
    let mut saw_switched_repeat = 0usize;
    let deadline3 = Instant::now() + Duration::from_secs(4);
    while Instant::now() < deadline3 && saw_switched_repeat < 2 {
        if let Ok(CoreEvent::TrackChanged {
            queue_index: Some(0),
            ..
        }) = rx.recv_timeout(Duration::from_millis(100))
        {
            saw_switched_repeat += 1;
        }
    }
    assert!(
        saw_switched_repeat >= 2,
        "switching to RepeatOne within 15s window should continue looping, got {saw_switched_repeat}"
    );

    core.shutdown();
}

#[test]
fn preferences_atomic_roundtrip_corruption_backup_and_nonfailing_writes() {
    let win_dir = resolve_desktop_config_dir_from_env(
        true,
        Some(OsString::from(r"C:\Users\Tester\AppData\Roaming")),
        None,
        None,
        None,
    );
    assert_eq!(
        win_dir,
        PathBuf::from(r"C:\Users\Tester\AppData\Roaming").join("BitAria")
    );

    let linux_xdg = resolve_desktop_config_dir_from_env(
        false,
        None,
        None,
        Some(OsString::from("/tmp/xdg_cfg")),
        Some(OsString::from("/home/tester")),
    );
    assert_eq!(linux_xdg, PathBuf::from("/tmp/xdg_cfg/bitaria"));

    let dir = TempDirGuard::new("prefs");
    let pref_path = dir.file("preferences.json");
    let cache_path = dir.file("local_library.json");

    {
        let cfg = isolated_core_config()
            .with_preferences_path(&pref_path)
            .with_local_library_cache_path(&cache_path);
        let core = BitAriaCore::with_sink(
            cfg,
            Box::new(RecordingSink::new(Arc::new(Mutex::new(
                RecordingSinkState::default(),
            )))),
        )
        .expect("create core 1");

        core.set_quality_tier(AudioQualityTier::Jymaster);
        core.set_allow_unblock(true);
        core.set_scrobble_enabled(true);
        core.set_play_mode(PlayMode::RepeatAll);
        core.set_show_ai_qualities(true);
        core.set_close_to_tray(false);
        core.set_global_media_keys_enabled(false);
        core.shutdown();
    }

    assert!(pref_path.is_file());
    {
        let cfg = isolated_core_config()
            .with_preferences_path(&pref_path)
            .with_local_library_cache_path(&cache_path);
        let core = BitAriaCore::with_sink(
            cfg,
            Box::new(RecordingSink::new(Arc::new(Mutex::new(
                RecordingSinkState::default(),
            )))),
        )
        .expect("create core 2");
        let loaded = core.playback_settings();
        assert_eq!(loaded.quality_tier, AudioQualityTier::Jymaster);
        assert!(loaded.allow_unblock);
        assert!(loaded.scrobble_enabled);
        assert_eq!(loaded.play_mode, PlayMode::RepeatAll);
        assert!(loaded.show_ai_qualities);
        assert!(!loaded.close_to_tray);
        assert!(!loaded.global_media_keys_enabled);
        core.shutdown();
    }

    fs::write(&pref_path, b"{ broken json !!!").expect("write corrupt prefs");
    {
        let cfg = isolated_core_config()
            .with_preferences_path(&pref_path)
            .with_local_library_cache_path(&cache_path);
        let core = BitAriaCore::with_sink(
            cfg,
            Box::new(RecordingSink::new(Arc::new(Mutex::new(
                RecordingSinkState::default(),
            )))),
        )
        .expect("create core with corrupt prefs must not fail");
        let rx = core.subscribe_events();
        assert_eq!(core.playback_settings(), PlaybackSettings::default());
        let evt = rx
            .recv_timeout(Duration::from_secs(1))
            .expect("receive startup CoreError warning");
        assert!(matches!(evt, CoreEvent::CoreError { .. }));
        let bak_path = dir.file("preferences.json.bak");
        assert!(bak_path.is_file());
        assert_eq!(fs::read(&bak_path).unwrap(), b"{ broken json !!!");
        core.shutdown();
    }

    let blocker_file = dir.file("not_a_dir");
    fs::write(&blocker_file, b"file").expect("create blocker file");
    let unwritable_pref = blocker_file.join("preferences.json");
    let cfg = isolated_core_config().with_preferences_path(&unwritable_pref);
    let core = BitAriaCore::with_sink(
        cfg,
        Box::new(RecordingSink::new(Arc::new(Mutex::new(
            RecordingSinkState::default(),
        )))),
    )
    .expect("create core");
    let rx = core.subscribe_events();
    let updated = core.set_close_to_tray(false);
    assert!(!updated.close_to_tray);
    let mut saw_error = false;
    let mut saw_settings_changed = false;
    for _ in 0..4 {
        if let Ok(evt) = rx.recv_timeout(Duration::from_millis(300)) {
            match evt {
                CoreEvent::CoreError { .. } => saw_error = true,
                CoreEvent::SettingsChanged { settings } if !settings.close_to_tray => {
                    saw_settings_changed = true;
                }
                _ => {}
            }
        }
    }
    assert!(
        saw_error,
        "expected CoreError when preferences persist fails"
    );
    assert!(
        saw_settings_changed,
        "expected SettingsChanged even if persist fails"
    );
    core.shutdown();
}

#[test]
fn local_library_scans_real_audio_formats_handles_cycles_and_aggregates_albums() {
    let dir = TempDirGuard::new("local_lib");
    let music_root = dir.file("music");
    let album_dir = music_root.join("MasterAlbum");
    let nested_dir = album_dir.join("Disc2");
    fs::create_dir_all(&nested_dir).expect("create music dirs");

    let flac_path = album_dir.join("01_hi_res.flac");
    generate_sine_flac(
        &flac_path,
        96_000,
        "0.5",
        440,
        "s32",
        &[
            ("title", "Opening Movement"),
            ("artist", "Alice"),
            ("album", "Goldberg Sessions"),
            ("album_artist", "Alice & Co"),
            ("track", "1/3"),
            ("disc", "1/2"),
            ("date", "2024-06-15"),
        ],
    );

    let wav_path = album_dir.join("02_pcm.wav");
    run_ffmpeg(
        &[
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=520:sample_rate=44100:duration=0.4",
            "-ac",
            "2",
            "-c:a",
            "pcm_s16le",
            "-metadata",
            "title=Aria Two",
            "-metadata",
            "artist=Alice",
            "-metadata",
            "album=Goldberg Sessions",
            "-metadata",
            "track=2",
        ],
        &wav_path,
    );

    let mp3_path = nested_dir.join("03_mp3.mp3");
    run_ffmpeg(
        &[
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=660:sample_rate=48000:duration=0.5",
            "-ac",
            "2",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "192k",
            "-metadata",
            "title=Finale MP3",
            "-metadata",
            "artist=Bob",
            "-metadata",
            "album=Goldberg Sessions",
            "-metadata",
            "album_artist=Alice & Co",
            "-metadata",
            "track=1",
            "-metadata",
            "disc=2",
            "-metadata",
            "date=2024",
        ],
        &mp3_path,
    );

    let m4a_aac_path = music_root.join("04_aac.m4a");
    run_ffmpeg(
        &[
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=330:sample_rate=44100:duration=0.5",
            "-ac",
            "2",
            "-c:a",
            "aac",
            "-metadata",
            "title=AAC Piece",
            "-metadata",
            "artist=Carol",
            "-metadata",
            "album=Digital Singles",
            "-metadata",
            "track=1",
        ],
        &m4a_aac_path,
    );

    let m4a_alac_path = music_root.join("05_alac.m4a");
    run_ffmpeg(
        &[
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=550:sample_rate=48000:duration=0.5",
            "-ac",
            "2",
            "-c:a",
            "alac",
            "-metadata",
            "title=ALAC Lossless",
            "-metadata",
            "artist=Carol",
            "-metadata",
            "album=Digital Singles",
            "-metadata",
            "track=2",
        ],
        &m4a_alac_path,
    );

    let ogg_path = music_root.join("06_vorbis.ogg");
    run_ffmpeg(
        &[
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=770:sample_rate=48000:duration=0.5",
            "-ac",
            "2",
            "-c:a",
            "libvorbis",
            "-metadata",
            "title=Ogg Prelude",
            "-metadata",
            "artist=Dave",
            "-metadata",
            "album=Forest Echoes",
            "-metadata",
            "track=1",
            "-metadata",
            "date=2023",
        ],
        &ogg_path,
    );

    let ncm_inner = dir.file("ncm_src.flac");
    generate_sine_flac(
        &ncm_inner,
        96_000,
        "0.4",
        880,
        "s16",
        &[("track", "3"), ("disc", "1")],
    );
    let ncm_payload = fs::read(&ncm_inner).expect("read inner flac");
    let ncm_meta = NcmTrackMetadata {
        music_id: Some("555".to_string()),
        music_name: "Encrypted Master".to_string(),
        artists: vec!["Alice".to_string()],
        album: "Goldberg Sessions".to_string(),
        album_pic_url: None,
        format: Some("flac".to_string()),
        duration_ms: Some(400),
        bitrate_bps: Some(2_304_000),
    };
    let ncm_bytes = pack_ncm_container(&NcmPackageSpec {
        rc4_key: b"bitaria_local_lib_key",
        metadata: Some(&ncm_meta),
        cover_art: None,
        cover_frame_padding: 0,
        audio_bytes: &ncm_payload,
    })
    .expect("pack ncm");
    let ncm_path = album_dir.join("07_encrypted.ncm");
    fs::write(&ncm_path, ncm_bytes).expect("write ncm");

    let corrupt_ncm_path = music_root.join("broken.ncm");
    fs::write(&corrupt_ncm_path, b"NOT_AN_NCM_FILE").expect("write broken ncm");

    let fallback_ape = album_dir.join("Bonus Track.ape");
    fs::write(&fallback_ape, b"DUMMY_APE").expect("write fallback ape");

    #[cfg(unix)]
    {
        let loop_link = nested_dir.join("loop_to_root");
        std::os::unix::fs::symlink(&music_root, &loop_link).expect("create symlink loop");
    }

    let pref_path = dir.file("preferences.json");
    let cache_path = dir.file("local_library.json");
    let dl_dir = dir.file("downloads");
    let mut cfg = isolated_core_config()
        .with_preferences_path(&pref_path)
        .with_local_library_cache_path(&cache_path);
    cfg.settings.download_dir = dl_dir.to_string_lossy().into_owned();
    let core = BitAriaCore::with_sink(
        cfg,
        Box::new(RecordingSink::new(Arc::new(Mutex::new(
            RecordingSinkState::default(),
        )))),
    )
    .expect("create core");

    let missing_folder = dir.file("missing_drive");
    core.add_local_folder(missing_folder.to_str().unwrap())
        .expect("add missing folder should not abort");
    let snap = core
        .add_local_folder(music_root.to_str().unwrap())
        .expect("add real music folder");

    assert_eq!(snap.folders.len(), 3);
    assert_eq!(
        snap.tracks.len(),
        8,
        "expected 8 valid tracks, got {:?}, skipped {:?}",
        snap.tracks.iter().map(|t| &t.path).collect::<Vec<_>>(),
        snap.skipped_files
    );
    assert!(
        snap.skipped_files.len() >= 2,
        "expected missing dir and broken ncm in skipped_files: {:?}",
        snap.skipped_files
    );

    let find_track = |name: &str| {
        snap.tracks
            .iter()
            .find(|t| t.path.ends_with(name))
            .unwrap_or_else(|| panic!("missing track {name}"))
    };

    let t_flac = find_track("01_hi_res.flac");
    assert_eq!(t_flac.title, "Opening Movement");
    assert_eq!(t_flac.artists, vec!["Alice".to_string()]);
    assert_eq!(t_flac.album, "Goldberg Sessions");
    assert_eq!(t_flac.album_artist.as_deref(), Some("Alice & Co"));
    assert_eq!(t_flac.track_number, Some(1));
    assert_eq!(t_flac.disc_number, Some(1));
    assert_eq!(t_flac.year, Some(2024));
    assert_eq!(t_flac.sample_rate_hz, Some(96_000));
    assert_eq!(t_flac.bit_depth, Some(24));
    assert_eq!(t_flac.channels, Some(2));
    assert!(t_flac.duration_ms.is_some_and(|d| (400..=650).contains(&d)));

    let t_wav = find_track("02_pcm.wav");
    assert_eq!(t_wav.title, "Aria Two");
    assert_eq!(t_wav.sample_rate_hz, Some(44_100));
    assert_eq!(t_wav.bit_depth, Some(16));
    assert_eq!(t_wav.channels, Some(2));
    assert!(t_wav.duration_ms.is_some_and(|d| (300..=550).contains(&d)));

    let t_mp3 = find_track("03_mp3.mp3");
    assert_eq!(t_mp3.title, "Finale MP3");
    assert_eq!(t_mp3.artists, vec!["Bob".to_string()]);
    assert_eq!(t_mp3.disc_number, Some(2));
    assert_eq!(t_mp3.sample_rate_hz, Some(48_000));
    assert_eq!(t_mp3.channels, Some(2));
    assert!(t_mp3.duration_ms.is_some_and(|d| (400..=700).contains(&d)));

    let t_aac = find_track("04_aac.m4a");
    assert_eq!(t_aac.title, "AAC Piece");
    assert_eq!(t_aac.album, "Digital Singles");
    assert_eq!(t_aac.sample_rate_hz, Some(44_100));
    assert_eq!(t_aac.channels, Some(2));
    assert!(t_aac.duration_ms.is_some_and(|d| (400..=700).contains(&d)));

    let t_alac = find_track("05_alac.m4a");
    assert_eq!(t_alac.title, "ALAC Lossless");
    assert_eq!(t_alac.sample_rate_hz, Some(48_000));
    assert_eq!(t_alac.bit_depth, Some(16));
    assert_eq!(t_alac.channels, Some(2));

    let t_ogg = find_track("06_vorbis.ogg");
    assert_eq!(t_ogg.title, "Ogg Prelude");
    assert_eq!(t_ogg.artists, vec!["Dave".to_string()]);
    assert_eq!(t_ogg.year, Some(2023));
    assert_eq!(t_ogg.sample_rate_hz, Some(48_000));
    assert_eq!(t_ogg.channels, Some(2));
    assert!(t_ogg.duration_ms.is_some_and(|d| (350..=650).contains(&d)));

    let t_ncm = find_track("07_encrypted.ncm");
    assert_eq!(t_ncm.title, "Encrypted Master");
    assert_eq!(t_ncm.format, "ncm");
    assert_eq!(t_ncm.sample_rate_hz, Some(96_000));
    assert_eq!(t_ncm.bit_depth, Some(16));
    assert_eq!(t_ncm.channels, Some(2));
    assert_eq!(t_ncm.track_number, Some(3));

    let t_ape = find_track("Bonus Track.ape");
    assert_eq!(t_ape.title, "Bonus Track");
    assert_eq!(t_ape.album, "MasterAlbum");

    let digital_album = snap
        .albums
        .iter()
        .find(|a| a.title == "Digital Singles")
        .expect("Digital Singles album group");
    assert_eq!(digital_album.track_count, 2);
    assert_eq!(digital_album.tracks[0].title, "AAC Piece");
    assert_eq!(digital_album.tracks[1].title, "ALAC Lossless");

    assert!(snap.artists.iter().any(|a| a.name == "Alice"));
    assert!(snap.artists.iter().any(|a| a.name == "Carol"));

    core.shutdown();

    let cfg2 = isolated_core_config()
        .with_preferences_path(&pref_path)
        .with_local_library_cache_path(&cache_path);
    let core2 = BitAriaCore::with_sink(
        cfg2,
        Box::new(RecordingSink::new(Arc::new(Mutex::new(
            RecordingSinkState::default(),
        )))),
    )
    .expect("reload core from cache");
    assert_eq!(core2.get_local_library().tracks.len(), 8);

    let after_remove = core2
        .remove_local_folder(music_root.to_str().unwrap())
        .expect("remove music root");
    assert_eq!(after_remove.folders.len(), 2);
    assert!(after_remove.tracks.is_empty());
    core2.shutdown();
}
