use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use bitaria_decoder::{DecodeSourceConfig, FfmpegDecodeSession};
use bitaria_dsp::{BeatGridAnalyzer, BeatGridSnapshot, BeatGridStatus};
use bitaria_protocol::PlayableItem;
use bitaria_session::{SessionMediaSource, SessionSourceKind};

const PARTIAL_TRIGGER_MS: u32 = 28_000;
const MAX_ANALYZE_MS: u32 = 12 * 60 * 1000;
const MAX_ANALYSIS_ATTEMPTS: usize = 3;

#[derive(Clone)]
struct AnalysisRequest {
    item: PlayableItem,
    source: SessionMediaSource,
    duration_ms: Option<u32>,
}

pub(crate) struct BeatGridService {
    generation: Arc<AtomicU64>,
    current: Arc<Mutex<BeatGridSnapshot>>,
    last_request: Arc<Mutex<Option<AnalysisRequest>>>,
    cache_dir: Option<PathBuf>,
}

impl BeatGridService {
    pub(crate) fn new(audio_cache_dir: Option<&Path>) -> Self {
        let cache_dir = audio_cache_dir.map(|d| d.join("beatgrid"));
        Self {
            generation: Arc::new(AtomicU64::new(0)),
            current: Arc::new(Mutex::new(BeatGridSnapshot::default())),
            last_request: Arc::new(Mutex::new(None)),
            cache_dir,
        }
    }

    pub(crate) fn current_snapshot(&self) -> BeatGridSnapshot {
        self.current
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .clone()
    }

    pub(crate) fn start_analysis(
        &self,
        item: &PlayableItem,
        source: &SessionMediaSource,
        duration_ms: Option<u32>,
    ) {
        if let Ok(mut req) = self.last_request.lock() {
            *req = Some(AnalysisRequest {
                item: item.clone(),
                source: source.clone(),
                duration_ms,
            });
        }
        self.launch_analysis(item, source, duration_ms);
    }

    pub(crate) fn retry_current(&self) {
        let req = self
            .last_request
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .clone();
        if let Some(req) = req {
            self.launch_analysis(&req.item, &req.source, req.duration_ms);
        }
    }

    fn launch_analysis(
        &self,
        item: &PlayableItem,
        source: &SessionMediaSource,
        duration_ms: Option<u32>,
    ) {
        let track_key = playable_track_key(item);
        let my_gen = self.generation.fetch_add(1, Ordering::SeqCst) + 1;

        if let Some(cached) = self.read_disk_cache(&track_key) {
            if let Ok(mut guard) = self.current.lock() {
                *guard = cached;
            }
            return;
        }

        if let Ok(mut guard) = self.current.lock() {
            *guard = BeatGridSnapshot {
                track_key: track_key.clone(),
                status: BeatGridStatus::Pending,
                ..BeatGridSnapshot::default()
            };
        }

        let Some(decode_cfg) = build_decode_config(source) else {
            mark_failed(&self.current, &self.generation, my_gen, &track_key);
            return;
        };

        let gen_ref = Arc::clone(&self.generation);
        let current_ref = Arc::clone(&self.current);
        let cache_dir = self.cache_dir.clone();

        if thread::Builder::new()
            .name("bitaria-beatgrid".to_string())
            .spawn(move || {
                run_with_retries(
                    my_gen,
                    gen_ref,
                    current_ref,
                    cache_dir,
                    track_key,
                    decode_cfg,
                    duration_ms,
                );
            })
            .is_err()
        {
            mark_failed(
                &self.current,
                &self.generation,
                my_gen,
                &playable_track_key(item),
            );
        }
    }

    fn read_disk_cache(&self, track_key: &str) -> Option<BeatGridSnapshot> {
        let dir = self.cache_dir.as_ref()?;
        let path = dir.join(format!("v5_{:016x}.json", fnv1a64(track_key.as_bytes())));
        let raw = fs::read_to_string(path).ok()?;
        let parsed: BeatGridSnapshot = serde_json::from_str(&raw).ok()?;
        if parsed.track_key == track_key
            && parsed.status == BeatGridStatus::Complete
            && !parsed.beat_times_ms.is_empty()
        {
            Some(parsed)
        } else {
            None
        }
    }
}

fn run_with_retries(
    my_gen: u64,
    gen_ref: Arc<AtomicU64>,
    current_ref: Arc<Mutex<BeatGridSnapshot>>,
    cache_dir: Option<PathBuf>,
    track_key: String,
    decode_cfg: DecodeSourceConfig,
    duration_ms: Option<u32>,
) {
    for attempt in 0..MAX_ANALYSIS_ATTEMPTS {
        if gen_ref.load(Ordering::SeqCst) != my_gen {
            return;
        }
        if attempt > 0 {
            let delay_ms = 1_500_u64 * (attempt as u64);
            let mut waited = 0_u64;
            while waited < delay_ms {
                if gen_ref.load(Ordering::SeqCst) != my_gen {
                    return;
                }
                thread::sleep(Duration::from_millis(150));
                waited += 150;
            }
        }
        if run_progressive_analysis(
            my_gen,
            &gen_ref,
            &current_ref,
            cache_dir.as_deref(),
            &track_key,
            decode_cfg.clone(),
            duration_ms,
        ) {
            return;
        }
    }
    mark_failed(&current_ref, &gen_ref, my_gen, &track_key);
}

fn run_progressive_analysis(
    my_gen: u64,
    gen_ref: &Arc<AtomicU64>,
    current_ref: &Arc<Mutex<BeatGridSnapshot>>,
    cache_dir: Option<&Path>,
    track_key: &str,
    decode_cfg: DecodeSourceConfig,
    duration_ms: Option<u32>,
) -> bool {
    let Ok(mut decoder) = FfmpegDecodeSession::spawn(decode_cfg) else {
        return false;
    };
    let sample_rate_hz = decoder.format().sample_rate_hz.max(8_000);
    let channels = decoder.output_channels().max(1) as usize;
    let mut analyzer = BeatGridAnalyzer::new();
    let mut buf = vec![0i32; 8_192];
    let mut stereo_buf = Vec::with_capacity(8_192);
    let mut partial_emitted = false;

    loop {
        if gen_ref.load(Ordering::SeqCst) != my_gen {
            return true;
        }
        let n = match decoder.read_samples(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(_) => break,
        };
        if channels == 2 {
            analyzer.push_interleaved_i32(&buf[..n], sample_rate_hz);
        } else if channels == 1 {
            stereo_buf.clear();
            for &s in &buf[..n] {
                stereo_buf.push(s);
                stereo_buf.push(s);
            }
            analyzer.push_interleaved_i32(&stereo_buf, sample_rate_hz);
        } else {
            stereo_buf.clear();
            for frame in buf[..n].chunks_exact(channels) {
                stereo_buf.push(frame[0]);
                stereo_buf.push(frame[1]);
            }
            analyzer.push_interleaved_i32(&stereo_buf, sample_rate_hz);
        }

        let analyzed_ms = analyzer.analyzed_duration_ms();
        if !partial_emitted && analyzed_ms >= PARTIAL_TRIGGER_MS {
            partial_emitted = true;
            let partial = analyzer.solve(track_key, false, duration_ms);
            if gen_ref.load(Ordering::SeqCst) != my_gen {
                return true;
            }
            if !partial.beat_times_ms.is_empty()
                && let Ok(mut guard) = current_ref.lock()
            {
                *guard = partial;
            }
        }
        if analyzed_ms >= MAX_ANALYZE_MS {
            break;
        }
    }

    if gen_ref.load(Ordering::SeqCst) != my_gen {
        return true;
    }
    let complete = analyzer.solve(track_key, true, duration_ms);
    if !complete.beat_times_ms.is_empty() {
        write_disk_cache(cache_dir, &complete);
        if let Ok(mut guard) = current_ref.lock() {
            *guard = complete;
        }
        return true;
    }
    false
}

fn mark_failed(
    current_ref: &Arc<Mutex<BeatGridSnapshot>>,
    gen_ref: &Arc<AtomicU64>,
    my_gen: u64,
    track_key: &str,
) {
    if gen_ref.load(Ordering::SeqCst) != my_gen {
        return;
    }
    if let Ok(mut guard) = current_ref.lock() {
        *guard = BeatGridSnapshot {
            track_key: track_key.to_string(),
            status: BeatGridStatus::Failed,
            ..BeatGridSnapshot::default()
        };
    }
}

fn build_decode_config(source: &SessionMediaSource) -> Option<DecodeSourceConfig> {
    let mut cfg = match &source.kind {
        SessionSourceKind::LocalPath(path) => {
            if path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("ncm"))
            {
                return None;
            }
            DecodeSourceConfig::from_path(path)
        }
        SessionSourceKind::ResolvedStream(stream) => {
            let mut c = DecodeSourceConfig::new(&stream.url);
            c.headers = stream.headers.clone();
            c
        }
    };
    if let Some(ref bin) = source.ffmpeg_bin {
        cfg = cfg.with_ffmpeg_bin(bin.clone());
    }
    Some(cfg)
}

fn playable_track_key(item: &PlayableItem) -> String {
    match item {
        PlayableItem::ProviderTrack { track, .. } => format!("track:{}", track.id),
        PlayableItem::LocalFile { path, .. } => format!("local:{path}"),
    }
}

fn write_disk_cache(cache_dir: Option<&Path>, snap: &BeatGridSnapshot) {
    let Some(dir) = cache_dir else {
        return;
    };
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let final_path = dir.join(format!(
        "v5_{:016x}.json",
        fnv1a64(snap.track_key.as_bytes())
    ));
    let tmp_path = dir.join(format!(
        "v5_{:016x}.tmp",
        fnv1a64(snap.track_key.as_bytes())
    ));
    if let Ok(json) = serde_json::to_string(snap)
        && fs::write(&tmp_path, json).is_ok()
    {
        let _ = fs::rename(&tmp_path, &final_path);
    }
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash
}
