use std::collections::HashMap;
use std::path::Path;

use bitaria_decoder::{DecodeSourceConfig, FfmpegDecodeSession};
use bitaria_dsp::{
    EbuR128Meter, LoudnessAnalysis, builtin_dsp_presets, compute_album_replay_gain,
    parse_autoeq_text,
};
use bitaria_protocol::{
    AutoEqImportResult, DspConfig, DspPreset, ReplayGainInfo, ReplayGainScanReport,
};

use crate::core::BitAriaCore;
use crate::error::CoreError;
use crate::local_library::{aggregate_albums, aggregate_artists, save_local_library_cache, tag_io};
use crate::playback_flow::current_unix_ms;
use crate::preferences::save_preferences;
use crate::queue::CoreEvent;

impl BitAriaCore {
    pub fn dsp_config(&self) -> DspConfig {
        self.inner
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .settings
            .dsp_config
            .sanitized()
    }

    pub fn set_dsp_config(&self, config: DspConfig) -> Result<DspConfig, CoreError> {
        let sanitized = config.sanitized();
        self.inner.session.set_dsp_config(sanitized.clone())?;
        let (settings_clone, pref_path) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            guard.settings.dsp_config = sanitized.clone();
            (guard.settings.clone(), guard.preferences_path.clone())
        };
        if let Some(path) = pref_path
            && let Err(err) = save_preferences(&path, &settings_clone)
        {
            self.inner.hub.publish(CoreEvent::CoreError {
                message: format!("save preferences failed: {err}"),
            });
        }
        self.inner.hub.publish(CoreEvent::SettingsChanged {
            settings: settings_clone,
        });
        Ok(sanitized)
    }

    pub fn dsp_presets(&self) -> Vec<DspPreset> {
        let mut all = builtin_dsp_presets();
        let custom = self
            .inner
            .state
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .settings
            .dsp_presets
            .clone();
        all.extend(custom);
        all
    }

    pub fn save_dsp_preset(&self, mut preset: DspPreset) -> Result<Vec<DspPreset>, CoreError> {
        let name = preset.name.trim().to_string();
        if name.is_empty() {
            return Err(CoreError::Storage("预设名称不能为空".to_string()));
        }
        preset.name = name;
        preset.builtin = false;
        preset.config = preset.config.sanitized();
        if preset.id.trim().is_empty() {
            preset.id = format!("custom-{}", current_unix_ms());
        }
        if preset.category.trim().is_empty() {
            preset.category = "自定义".to_string();
        }
        let (settings_clone, pref_path) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            if let Some(existing) = guard
                .settings
                .dsp_presets
                .iter_mut()
                .find(|p| p.id == preset.id)
            {
                *existing = preset;
            } else {
                guard.settings.dsp_presets.push(preset);
            }
            (guard.settings.clone(), guard.preferences_path.clone())
        };
        if let Some(path) = pref_path {
            let _ = save_preferences(&path, &settings_clone);
        }
        self.inner.hub.publish(CoreEvent::SettingsChanged {
            settings: settings_clone,
        });
        Ok(self.dsp_presets())
    }

    pub fn delete_dsp_preset(&self, id: &str) -> Result<Vec<DspPreset>, CoreError> {
        let (settings_clone, pref_path) = {
            let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            guard.settings.dsp_presets.retain(|p| p.id != id);
            (guard.settings.clone(), guard.preferences_path.clone())
        };
        if let Some(path) = pref_path {
            let _ = save_preferences(&path, &settings_clone);
        }
        self.inner.hub.publish(CoreEvent::SettingsChanged {
            settings: settings_clone,
        });
        Ok(self.dsp_presets())
    }

    pub fn parse_autoeq_text(&self, text: &str) -> Result<AutoEqImportResult, CoreError> {
        parse_autoeq_text(text).map_err(CoreError::Storage)
    }

    pub fn scan_local_replay_gain(
        &self,
        force_rescan: bool,
    ) -> Result<ReplayGainScanReport, CoreError> {
        let (tracks, ffmpeg_bin) = {
            let guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
            (guard.local_library.tracks.clone(), guard.ffmpeg_bin.clone())
        };

        let mut analyses: HashMap<String, LoudnessAnalysis> = HashMap::new();
        let mut album_groups: HashMap<String, Vec<String>> = HashMap::new();
        let mut scanned = 0usize;
        let mut skipped = 0usize;
        let mut failed = 0usize;

        for track in &tracks {
            let lower_fmt = track.format.to_ascii_lowercase();
            if lower_fmt == "ncm" {
                skipped += 1;
                continue;
            }
            if !force_rescan
                && track
                    .replay_gain
                    .as_ref()
                    .is_some_and(|rg| rg.track_gain_db.is_some())
            {
                skipped += 1;
                continue;
            }
            let path = Path::new(&track.path);
            if !path.is_file() {
                failed += 1;
                continue;
            }
            let mut cfg = DecodeSourceConfig::from_path(path);
            if let Some(ref bin) = ffmpeg_bin {
                cfg = cfg.with_ffmpeg_bin(bin.clone());
            }
            match analyze_file_loudness(cfg) {
                Ok(analysis) => {
                    scanned += 1;
                    let album_key = track.album.trim().to_ascii_lowercase();
                    album_groups
                        .entry(album_key)
                        .or_default()
                        .push(track.path.clone());
                    analyses.insert(track.path.clone(), analysis);
                }
                Err(_) => {
                    failed += 1;
                }
            }
        }

        let mut album_results: HashMap<String, (f64, f64)> = HashMap::new();
        for (album_key, paths) in &album_groups {
            let refs: Vec<&LoudnessAnalysis> =
                paths.iter().filter_map(|p| analyses.get(p)).collect();
            if !refs.is_empty() {
                album_results.insert(album_key.clone(), compute_album_replay_gain(&refs));
            }
        }

        let mut updated_map: HashMap<String, ReplayGainInfo> = HashMap::new();
        let mut written_tags = 0usize;
        for track in &tracks {
            let Some(analysis) = analyses.get(&track.path) else {
                continue;
            };
            let album_key = track.album.trim().to_ascii_lowercase();
            let (album_gain_db, album_peak) = album_results
                .get(&album_key)
                .copied()
                .map(|(g, p)| (Some(g), Some(p)))
                .unwrap_or((None, None));
            let info = ReplayGainInfo {
                track_gain_db: Some(analysis.gain_db),
                track_peak: Some(analysis.sample_peak),
                album_gain_db,
                album_peak,
            };
            if tag_io::write_replay_gain_tags(Path::new(&track.path), &info).is_ok() {
                written_tags += 1;
            }
            updated_map.insert(track.path.clone(), info);
        }

        if !updated_map.is_empty() {
            let (snapshot_clone, cache_path) = {
                let mut guard = self.inner.state.lock().unwrap_or_else(|p| p.into_inner());
                for track in &mut guard.local_library.tracks {
                    if let Some(info) = updated_map.get(&track.path) {
                        track.replay_gain = Some(info.clone());
                    }
                }
                guard.local_library.albums = aggregate_albums(&guard.local_library.tracks);
                guard.local_library.artists = aggregate_artists(&guard.local_library.tracks);
                (
                    guard.local_library.clone(),
                    guard.local_library_cache_path.clone(),
                )
            };
            if let Some(path) = cache_path {
                let _ = save_local_library_cache(&path, &snapshot_clone);
            }
        }

        Ok(ReplayGainScanReport {
            scanned,
            skipped,
            failed,
            written_tags,
        })
    }
}

fn analyze_file_loudness(cfg: DecodeSourceConfig) -> Result<LoudnessAnalysis, String> {
    let mut decoder = FfmpegDecodeSession::spawn(cfg).map_err(|e| e.to_string())?;
    let sample_rate_hz = decoder.format().sample_rate_hz;
    let mut meter = EbuR128Meter::new(sample_rate_hz);
    let mut buf = vec![0_i32; 8_192];
    loop {
        let n = decoder.read_samples(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        meter.feed_interleaved_i32(&buf[..n]);
    }
    Ok(meter.finalize())
}
