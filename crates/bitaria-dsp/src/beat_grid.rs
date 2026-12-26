use std::f64::consts::PI;

use serde::{Deserialize, Serialize};

use crate::percival::{
    BPM_MAX, BPM_MIN, OSS_FRAME_SIZE, OSS_HOP_SEC, STFT_HOP, STFT_SIZE, TARGET_SR,
    aggregate_percival_bpm, apply_fir_lowpass, extract_percival_window_lags, fft_radix2,
};

const LOG_BANDS: usize = 48;
const INV_Q31_SCALE: f64 = 1.0 / 2_147_483_648.0;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum BeatGridStatus {
    #[default]
    Pending,
    Partial,
    Complete,
    Failed,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum TempoKind {
    #[default]
    Fixed,
    Variable,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct BeatGridSnapshot {
    pub track_key: String,
    pub status: BeatGridStatus,
    pub tempo_kind: TempoKind,
    pub bpm: f32,
    pub bpm_min: f32,
    pub bpm_max: f32,
    pub analyzed_duration_ms: u32,
    pub beat_times_ms: Vec<u32>,
}

impl Default for BeatGridSnapshot {
    fn default() -> Self {
        Self {
            track_key: String::new(),
            status: BeatGridStatus::Pending,
            tempo_kind: TempoKind::Fixed,
            bpm: 120.0,
            bpm_min: 120.0,
            bpm_max: 120.0,
            analyzed_duration_ms: 0,
            beat_times_ms: Vec::new(),
        }
    }
}

pub struct BeatGridAnalyzer {
    ring_mono: [f64; STFT_SIZE],
    write_pos: usize,
    filled: usize,
    hop_accum: usize,
    prev_log_spec: [f64; LOG_BANDS],
    band_ranges: [(usize, usize); LOG_BANDS],
    has_prev_spec: bool,
    hamming: [f64; STFT_SIZE],
    flux_raw: Vec<f32>,
    resample_phase: f64,
    prev_in_sample: f64,
    has_in_sample: bool,
    total_target_samples: u64,
}

impl Default for BeatGridAnalyzer {
    fn default() -> Self {
        Self::new()
    }
}

impl BeatGridAnalyzer {
    pub fn new() -> Self {
        let mut hamming = [0.0_f64; STFT_SIZE];
        let denom = (STFT_SIZE - 1) as f64;
        for (i, w) in hamming.iter_mut().enumerate() {
            *w = 0.54 - 0.46 * (2.0 * PI * (i as f64) / denom).cos();
        }
        let mut band_ranges = [(1usize, 2usize); LOG_BANDS];
        let bin_hz = TARGET_SR / (STFT_SIZE as f64);
        let half = STFT_SIZE / 2;
        let min_hz = 40.0_f64;
        let max_hz = 10_000.0_f64;
        let ratio = max_hz / min_hz;
        for (b, slot) in band_ranges.iter_mut().enumerate() {
            let f0 = min_hz * ratio.powf((b as f64) / (LOG_BANDS as f64));
            let f1 = min_hz * ratio.powf(((b + 1) as f64) / (LOG_BANDS as f64));
            let i0 = ((f0 / bin_hz).floor() as usize).clamp(1, half - 1);
            let i1 = ((f1 / bin_hz).ceil() as usize).clamp(i0 + 1, half);
            *slot = (i0, i1);
        }
        Self {
            ring_mono: [0.0; STFT_SIZE],
            write_pos: 0,
            filled: 0,
            hop_accum: 0,
            prev_log_spec: [0.0; LOG_BANDS],
            band_ranges,
            has_prev_spec: false,
            hamming,
            flux_raw: Vec::with_capacity(65_536),
            resample_phase: 0.0,
            prev_in_sample: 0.0,
            has_in_sample: false,
            total_target_samples: 0,
        }
    }

    pub fn analyzed_duration_ms(&self) -> u32 {
        ((self.total_target_samples as f64) * 1000.0 / TARGET_SR) as u32
    }

    pub fn push_interleaved_i32(&mut self, samples: &[i32], sample_rate_hz: u32) {
        if samples.len() < 2 {
            return;
        }
        let sr = sample_rate_hz.max(8_000) as f64;
        if (sr - TARGET_SR).abs() < 1.0 {
            for frame in samples.chunks_exact(2) {
                let l = f64::from(frame[0]) * INV_Q31_SCALE;
                let r = f64::from(frame[1]) * INV_Q31_SCALE;
                self.push_target_sample(0.5 * (l + r));
            }
            return;
        }

        let step = sr / TARGET_SR;
        for frame in samples.chunks_exact(2) {
            let l = f64::from(frame[0]) * INV_Q31_SCALE;
            let r = f64::from(frame[1]) * INV_Q31_SCALE;
            let curr = 0.5 * (l + r);
            if !self.has_in_sample {
                self.prev_in_sample = curr;
                self.has_in_sample = true;
                self.push_target_sample(curr);
                self.resample_phase = step;
                continue;
            }
            while self.resample_phase <= 1.0 {
                let t = self.resample_phase.clamp(0.0, 1.0);
                let interp = self.prev_in_sample + (curr - self.prev_in_sample) * t;
                self.push_target_sample(interp);
                self.resample_phase += step;
            }
            self.resample_phase -= 1.0;
            self.prev_in_sample = curr;
        }
    }

    fn push_target_sample(&mut self, sample: f64) {
        self.ring_mono[self.write_pos] = sample;
        self.write_pos = (self.write_pos + 1) & (STFT_SIZE - 1);
        if self.filled < STFT_SIZE {
            self.filled += 1;
        }
        self.total_target_samples += 1;
        self.hop_accum += 1;
        if self.filled >= STFT_SIZE && self.hop_accum >= STFT_HOP {
            self.hop_accum = 0;
            self.push_stft_hop();
        }
    }

    fn push_stft_hop(&mut self) {
        let mut re = [0.0_f64; STFT_SIZE];
        let mut im = [0.0_f64; STFT_SIZE];
        for i in 0..STFT_SIZE {
            let idx = (self.write_pos + i) & (STFT_SIZE - 1);
            re[i] = self.ring_mono[idx] * self.hamming[i];
        }
        fft_radix2(&mut re, &mut im, false);

        let inv_n = 1.0 / (STFT_SIZE as f64);
        let half = STFT_SIZE / 2;
        let mut mag = [0.0_f64; STFT_SIZE / 2];
        for k in 0..half {
            mag[k] = (re[k] * re[k] + im[k] * im[k]).sqrt() * inv_n;
        }
        let mut flux = 0.0_f64;
        for (b, &(i0, i1)) in self.band_ranges.iter().enumerate() {
            let mut sum_sq = 0.0_f64;
            for &m in &mag[i0..i1] {
                sum_sq += m * m;
            }
            let rms = (sum_sq / ((i1 - i0) as f64)).sqrt();
            let log_mag = (1.0 + 1000.0 * rms).ln();
            if self.has_prev_spec {
                let diff = log_mag - self.prev_log_spec[b];
                if diff > 0.0 {
                    flux += diff;
                }
            }
            self.prev_log_spec[b] = log_mag;
        }
        self.has_prev_spec = true;
        self.flux_raw.push(flux as f32);
    }

    pub fn solve(
        &self,
        track_key: &str,
        is_complete: bool,
        target_duration_ms: Option<u32>,
    ) -> BeatGridSnapshot {
        let analyzed_ms = self.analyzed_duration_ms();
        let status = if is_complete {
            BeatGridStatus::Complete
        } else {
            BeatGridStatus::Partial
        };
        if self.flux_raw.len() < 700 {
            return BeatGridSnapshot {
                track_key: track_key.to_string(),
                status: if is_complete {
                    BeatGridStatus::Complete
                } else {
                    BeatGridStatus::Pending
                },
                analyzed_duration_ms: analyzed_ms,
                ..BeatGridSnapshot::default()
            };
        }

        let oss = apply_fir_lowpass(&self.flux_raw);
        let (window_lags, local_tempos) = extract_percival_window_lags(&oss);
        let Some(percival_bpm) = aggregate_percival_bpm(&window_lags) else {
            return BeatGridSnapshot {
                track_key: track_key.to_string(),
                status,
                analyzed_duration_ms: analyzed_ms,
                ..BeatGridSnapshot::default()
            };
        };

        let novelty = normalize_oss_for_grid(&oss);
        let octave_bpm = resolve_musical_octave(&novelty, OSS_HOP_SEC, percival_bpm);
        let (global_bpm, global_phase, _) = fit_fixed_beat_grid(&novelty, OSS_HOP_SEC, octave_bpm);

        let mut min_bpm = global_bpm;
        let mut max_bpm = global_bpm;
        let adjusted_locals = align_local_tempos_to_octave(&local_tempos, global_bpm);
        if !adjusted_locals.is_empty() {
            min_bpm = adjusted_locals
                .iter()
                .map(|&(_, b)| b)
                .fold(f64::INFINITY, f64::min);
            max_bpm = adjusted_locals
                .iter()
                .map(|&(_, b)| b)
                .fold(f64::NEG_INFINITY, f64::max);
        }

        let global_grid_holds = global_fixed_grid_holds_across_sections(
            &novelty,
            OSS_HOP_SEC,
            global_bpm,
            global_phase,
        );
        let section_shift = detect_long_section_tempo_shift(&oss, global_bpm);
        let has_ramp = has_monotonic_tempo_ramp(&adjusted_locals);

        let tempo_kind = if !global_grid_holds && (section_shift || has_ramp) {
            TempoKind::Variable
        } else {
            TempoKind::Fixed
        };

        let total_ms = target_duration_ms
            .unwrap_or(analyzed_ms)
            .max(analyzed_ms)
            .max(if is_complete { analyzed_ms } else { 360_000 });

        let (final_bpm, beat_times_ms) = match tempo_kind {
            TempoKind::Fixed => {
                let beats = build_fixed_beats_ms(global_bpm, global_phase, total_ms);
                (global_bpm, beats)
            }
            TempoKind::Variable => {
                let mut beats =
                    solve_variable_dp_beats(&novelty, OSS_HOP_SEC, &adjusted_locals, global_bpm);
                if !is_complete && !beats.is_empty() {
                    let last_bpm = adjusted_locals
                        .last()
                        .map(|&(_, b)| b)
                        .unwrap_or(global_bpm);
                    let period_ms = (60_000.0 / last_bpm).max(250.0);
                    let mut cur = *beats.last().unwrap() as f64 + period_ms;
                    while cur <= total_ms as f64 {
                        beats.push(cur.round() as u32);
                        cur += period_ms;
                    }
                }
                (global_bpm, beats)
            }
        };

        BeatGridSnapshot {
            track_key: track_key.to_string(),
            status,
            tempo_kind,
            bpm: final_bpm as f32,
            bpm_min: min_bpm as f32,
            bpm_max: max_bpm as f32,
            analyzed_duration_ms: analyzed_ms,
            beat_times_ms,
        }
    }
}

fn normalize_oss_for_grid(oss: &[f64]) -> Vec<f64> {
    let n = oss.len();
    let half_win = ((0.35 / OSS_HOP_SEC).round() as usize).clamp(32, 160);
    let mut prefix = vec![0.0_f64; n + 1];
    for i in 0..n {
        prefix[i + 1] = prefix[i] + oss[i];
    }

    let mut out = vec![0.0_f64; n];
    for i in 0..n {
        let lo = i.saturating_sub(half_win);
        let hi = (i + half_win + 1).min(n);
        let mean = (prefix[hi] - prefix[lo]) / ((hi - lo) as f64);
        out[i] = (oss[i] - mean * 1.15).max(0.0);
    }

    let mut nonzero: Vec<f64> = out.iter().copied().filter(|&v| v > 1e-6).collect();
    if nonzero.is_empty() {
        return out;
    }
    nonzero.sort_by(|a, b| a.total_cmp(b));
    let scale = nonzero[((nonzero.len() - 1) * 95) / 100].max(1e-5);
    for v in &mut out {
        *v = (*v / scale).clamp(0.0, 1.5);
    }
    out
}

fn resolve_musical_octave(novelty: &[f64], hop_sec: f64, seed_bpm: f64) -> f64 {
    let mut best_bpm = seed_bpm.clamp(BPM_MIN, BPM_MAX);
    let mut best_score = f64::NEG_INFINITY;

    let (_, _, base_coh) = search_fixed_grid_range(
        novelty,
        hop_sec,
        (seed_bpm - 0.8).max(BPM_MIN),
        (seed_bpm + 0.8).min(BPM_MAX),
        0.1,
    );

    for &mult in &[0.5_f64, 1.0, 2.0] {
        let cand = seed_bpm * mult;
        if !(62.0..=192.0).contains(&cand) {
            continue;
        }
        let (fit_bpm, fit_phase, coh) = search_fixed_grid_range(
            novelty,
            hop_sec,
            (cand - 0.8).max(BPM_MIN),
            (cand + 0.8).min(BPM_MAX),
            0.1,
        );
        let half_ratio = measure_half_beat_ratio(novelty, hop_sec, fit_bpm, fit_phase);
        let log_dist = (fit_bpm / 120.0).log2();
        let prior = (-0.5 * (log_dist / 0.55).powi(2)).exp();
        let symmetry_factor = if mult > 1.5 {
            if coh >= base_coh * 0.72 { 1.15 } else { 0.65 }
        } else if mult < 0.75 {
            if half_ratio < 0.35 { 1.15 } else { 0.65 }
        } else {
            1.0
        };
        let penalty_if_double_hidden = if half_ratio > 0.72 && fit_bpm * 2.0 <= 188.0 {
            0.58
        } else if half_ratio > 0.62 && fit_bpm < 92.0 && fit_bpm * 2.0 <= 185.0 {
            0.70
        } else {
            1.0
        };
        let score = coh * prior * symmetry_factor * penalty_if_double_hidden;
        if score > best_score {
            best_score = score;
            best_bpm = fit_bpm;
        }
    }
    best_bpm
}

fn measure_half_beat_ratio(novelty: &[f64], hop_sec: f64, bpm: f64, phase_sec: f64) -> f64 {
    let period_sec = 60.0 / bpm.clamp(BPM_MIN, BPM_MAX);
    let mut on_sum = 0.0_f64;
    let mut on_cnt = 0usize;
    let mut half_sum = 0.0_f64;
    let mut half_cnt = 0usize;
    for (i, &val) in novelty.iter().enumerate() {
        let t = (i as f64) * hop_sec;
        let frac = ((t - phase_sec) / period_sec).rem_euclid(1.0);
        if frac < 0.12 || frac > 0.88 {
            on_sum += val;
            on_cnt += 1;
        } else if (frac - 0.5).abs() < 0.12 {
            half_sum += val;
            half_cnt += 1;
        }
    }
    let on_mean = on_sum / (on_cnt.max(1) as f64);
    if on_mean < 1e-6 {
        return 0.0;
    }
    let half_mean = half_sum / (half_cnt.max(1) as f64);
    half_mean / on_mean
}

fn fit_fixed_beat_grid(novelty: &[f64], hop_sec: f64, seed_bpm: f64) -> (f64, f64, f64) {
    let (coarse_bpm, _, _) = search_fixed_grid_range(
        novelty,
        hop_sec,
        (seed_bpm - 2.0).max(BPM_MIN),
        (seed_bpm + 2.0).min(BPM_MAX),
        0.1,
    );
    search_fixed_grid_range(
        novelty,
        hop_sec,
        (coarse_bpm - 0.25).max(BPM_MIN),
        (coarse_bpm + 0.25).min(BPM_MAX),
        0.01,
    )
}

fn search_fixed_grid_range(
    novelty: &[f64],
    hop_sec: f64,
    lo_bpm: f64,
    hi_bpm: f64,
    step_bpm: f64,
) -> (f64, f64, f64) {
    let phase_bins = 64usize;
    let mut best_score = -1.0_f64;
    let mut best_coherence = 1.0_f64;
    let mut best_bpm = 0.5 * (lo_bpm + hi_bpm);
    let mut best_phase_sec = 0.0_f64;

    let steps = ((hi_bpm - lo_bpm) / step_bpm).round().max(1.0) as usize;
    let stride = if novelty.len() > 24_000 { 2 } else { 1 };

    for s in 0..=steps {
        let cand_bpm = lo_bpm + (s as f64) * step_bpm;
        let period_sec = 60.0 / cand_bpm;
        let mut hist = [0.0_f64; 64];
        let mut total_energy = 0.0_f64;
        let mut i = 0usize;
        while i < novelty.len() {
            let val = novelty[i];
            if val > 0.02 {
                let t = (i as f64) * hop_sec;
                let frac = (t / period_sec).rem_euclid(1.0);
                let bin = ((frac * (phase_bins as f64)) as usize).min(phase_bins - 1);
                hist[bin] += val;
                total_energy += val;
            }
            i += stride;
        }
        let mean_bin = (total_energy / (phase_bins as f64)).max(1e-6);
        for b in 0..phase_bins {
            let left = hist[(b + phase_bins - 1) % phase_bins];
            let mid = hist[b];
            let right = hist[(b + 1) % phase_bins];
            let score = left * 0.25 + mid * 0.5 + right * 0.25;
            if score > best_score {
                best_score = score;
                best_coherence = score / mean_bin;
                best_bpm = cand_bpm;
                best_phase_sec = ((b as f64 + 0.5) / (phase_bins as f64)) * period_sec;
            }
        }
    }

    (best_bpm, best_phase_sec, best_coherence)
}

fn align_local_tempos_to_octave(locals: &[(usize, f64)], ref_bpm: f64) -> Vec<(usize, f64)> {
    locals
        .iter()
        .map(|&(pos, mut b)| {
            if b < 78.0 && b * 2.0 <= BPM_MAX {
                b *= 2.0;
            } else if b > 188.0 && b * 0.5 >= BPM_MIN {
                b *= 0.5;
            }
            if (b * 2.0 - ref_bpm).abs() < (b - ref_bpm).abs() && b * 2.0 <= 188.0 {
                b *= 2.0;
            } else if (b * 0.5 - ref_bpm).abs() < (b - ref_bpm).abs() && b * 0.5 >= 75.0 {
                b *= 0.5;
            }
            (pos, b)
        })
        .collect()
}

fn is_tempo_consistent(bpm: f64, reference: f64, tol: f64) -> bool {
    (bpm - reference).abs() <= tol
        || (bpm * 2.0 - reference).abs() <= tol * 1.5
        || (bpm * 0.5 - reference).abs() <= tol * 1.5
}

fn global_fixed_grid_holds_across_sections(
    novelty: &[f64],
    hop_sec: f64,
    bpm: f64,
    phase_sec: f64,
) -> bool {
    let n = novelty.len();
    let period_sec = 60.0 / bpm.clamp(BPM_MIN, BPM_MAX);
    let min_sec_frames = ((8.0 / hop_sec).round() as usize).max(1_200);
    if n < min_sec_frames * 2 {
        return true;
    }
    let sections = if n >= min_sec_frames * 3 { 3 } else { 2 };
    let chunk_len = n / sections;
    let mut evaluated = 0usize;
    let mut matched = 0usize;

    for s in 0..sections {
        let lo = s * chunk_len;
        let hi = if s + 1 == sections { n } else { lo + chunk_len };
        let mut on_sum = 0.0;
        let mut on_cnt = 0usize;
        let mut all_sum = 0.0;
        let mut all_cnt = 0usize;
        for (idx, &val) in novelty[lo..hi].iter().enumerate() {
            let t = ((lo + idx) as f64) * hop_sec;
            let frac = ((t - phase_sec) / period_sec).rem_euclid(1.0);
            if frac < 0.14 || frac > 0.86 {
                on_sum += val;
                on_cnt += 1;
            }
            all_sum += val;
            all_cnt += 1;
        }
        let all_mean = all_sum / (all_cnt.max(1) as f64);
        if all_mean < 0.015 {
            continue;
        }
        evaluated += 1;
        let on_mean = on_sum / (on_cnt.max(1) as f64);
        if on_mean / all_mean >= 1.22 {
            matched += 1;
        }
    }

    if evaluated < 2 {
        return true;
    }
    matched == evaluated
}

fn detect_long_section_tempo_shift(oss: &[f64], global_bpm: f64) -> bool {
    let n = oss.len();
    let min_sec_frames = ((10.0 / OSS_HOP_SEC).round() as usize).max(OSS_FRAME_SIZE);
    if n < min_sec_frames * 2 {
        return false;
    }
    let sections = if n >= min_sec_frames * 3 { 3 } else { 2 };
    let chunk_len = n / sections;
    let mut section_bpms = Vec::with_capacity(sections);
    for s in 0..sections {
        let lo = s * chunk_len;
        let hi = if s + 1 == sections { n } else { lo + chunk_len };
        let (lags, _) = extract_percival_window_lags(&oss[lo..hi]);
        if let Some(bpm) = aggregate_percival_bpm(&lags) {
            section_bpms.push(bpm);
        }
    }
    if section_bpms.len() < 2 {
        return false;
    }
    let mut distinct_far = false;
    for i in 0..section_bpms.len() {
        for j in (i + 1)..section_bpms.len() {
            if !is_tempo_consistent(section_bpms[i], section_bpms[j], 3.8) {
                distinct_far = true;
            }
        }
    }
    let any_off_global = section_bpms
        .iter()
        .any(|&b| !is_tempo_consistent(b, global_bpm, 3.8));
    distinct_far && any_off_global
}

fn has_monotonic_tempo_ramp(local_tempos: &[(usize, f64)]) -> bool {
    if local_tempos.len() < 6 {
        return false;
    }
    let n = local_tempos.len() as f64;
    let mean_x = (n - 1.0) * 0.5;
    let mean_y = local_tempos.iter().map(|&(_, b)| b).sum::<f64>() / n;
    let mut num = 0.0;
    let mut den_x = 0.0;
    let mut den_y = 0.0;
    for (i, &(_, b)) in local_tempos.iter().enumerate() {
        let dx = (i as f64) - mean_x;
        let dy = b - mean_y;
        num += dx * dy;
        den_x += dx * dx;
        den_y += dy * dy;
    }
    if den_x < 1e-6 || den_y < 1e-6 {
        return false;
    }
    let corr = (num / (den_x * den_y).sqrt()).abs();
    let span = (local_tempos[local_tempos.len() - 1].1 - local_tempos[0].1).abs();
    corr > 0.72 && span > 10.0
}

fn build_fixed_beats_ms(bpm: f64, phase_sec: f64, total_ms: u32) -> Vec<u32> {
    let period_sec = 60.0 / bpm.clamp(BPM_MIN, BPM_MAX);
    let mut t = phase_sec.rem_euclid(period_sec);
    let max_sec = (total_ms as f64) / 1000.0 + period_sec;
    let mut beats = Vec::with_capacity(((max_sec / period_sec) as usize) + 4);
    while t <= max_sec {
        beats.push((t * 1000.0).round() as u32);
        t += period_sec;
    }
    beats
}

fn solve_variable_dp_beats(
    novelty: &[f64],
    hop_sec: f64,
    local_tempos: &[(usize, f64)],
    fallback_bpm: f64,
) -> Vec<u32> {
    let decimate = 4usize;
    let ds_hop = hop_sec * (decimate as f64);
    let ds_len = novelty.len() / decimate;
    if ds_len < 32 {
        return Vec::new();
    }
    let mut ds_nov = vec![0.0_f64; ds_len];
    for (i, slot) in ds_nov.iter_mut().enumerate() {
        let base = i * decimate;
        let mut mx = 0.0_f64;
        for k in 0..decimate {
            mx = mx.max(novelty[base + k]);
        }
        *slot = mx;
    }

    let mut local_period = vec![(60.0 / fallback_bpm) / ds_hop; ds_len];
    if !local_tempos.is_empty() {
        for (i, slot) in local_period.iter_mut().enumerate() {
            let bpm = interpolate_local_bpm(i * decimate, local_tempos);
            *slot = ((60.0 / bpm) / ds_hop).clamp(16.0, 120.0);
        }
    }

    let mut dp = vec![0.0_f64; ds_len];
    let mut backlink = vec![usize::MAX; ds_len];
    let tightness = 14.0_f64;

    for t in 0..ds_len {
        let p = local_period[t];
        let min_tau = (p * 0.55).floor().max(12.0) as usize;
        let max_tau = (p * 1.85).ceil().min(160.0) as usize;
        let mut best_prev = 0.0_f64;
        let mut best_idx = usize::MAX;

        if t >= min_tau {
            let hi = max_tau.min(t);
            for tau in min_tau..=hi {
                let ratio = (tau as f64) / p;
                let penalty = tightness * ratio.ln().powi(2);
                let cand = dp[t - tau] - penalty;
                if cand > best_prev {
                    best_prev = cand;
                    best_idx = t - tau;
                }
            }
        }
        dp[t] = ds_nov[t] + best_prev;
        backlink[t] = best_idx;
    }

    let tail_span = (local_period[ds_len - 1] * 2.0).round() as usize;
    let tail_start = ds_len.saturating_sub(tail_span.max(30));
    let mut cur = tail_start;
    let mut best_end = f64::NEG_INFINITY;
    for (i, &val) in dp.iter().enumerate().skip(tail_start) {
        if val > best_end {
            best_end = val;
            cur = i;
        }
    }

    let mut frames = Vec::new();
    while cur < ds_len && cur != usize::MAX {
        frames.push(cur);
        cur = backlink[cur];
    }
    frames.reverse();
    frames
        .into_iter()
        .map(|f| ((f as f64) * ds_hop * 1000.0).round() as u32)
        .collect()
}

fn interpolate_local_bpm(frame: usize, anchors: &[(usize, f64)]) -> f64 {
    if anchors.len() == 1 || frame <= anchors[0].0 {
        return anchors[0].1;
    }
    let last = anchors[anchors.len() - 1];
    if frame >= last.0 {
        return last.1;
    }
    for w in anchors.windows(2) {
        let (x0, y0) = w[0];
        let (x1, y1) = w[1];
        if frame >= x0 && frame <= x1 {
            let span = (x1 - x0).max(1) as f64;
            let frac = ((frame - x0) as f64) / span;
            return y0 + (y1 - y0) * frac;
        }
    }
    last.1
}

#[cfg(test)]
mod tests {
    use super::*;

    fn synth_track(
        sr: u32,
        bpm_fn: impl Fn(f64) -> f64,
        mute_fn: impl Fn(f64) -> bool,
        duration_sec: f64,
    ) -> Vec<i32> {
        let total = (duration_sec * (sr as f64)) as usize;
        let mut out = Vec::with_capacity(total * 2);
        let mut beat_phase = 0.0_f64;
        let mut kick_env = 0.0_f64;
        let mut kick_time = 1.0_f64;
        let mut snare_env = 0.0_f64;
        let mut beat_idx = 0usize;
        let mut noise_state = 0x1234_5678_u32;
        let dt = 1.0 / (sr as f64);

        for i in 0..total {
            let t = (i as f64) * dt;
            let bpm = bpm_fn(t);
            let prev_floor = beat_phase.floor();
            beat_phase += dt * (bpm / 60.0);
            if (beat_phase.floor() > prev_floor || i == 0) && !mute_fn(t) {
                kick_env = 1.0;
                kick_time = 0.0;
                if beat_idx % 2 == 1 {
                    snare_env = 0.55;
                }
                beat_idx += 1;
            }
            noise_state = noise_state
                .wrapping_mul(1_664_525)
                .wrapping_add(1_013_904_223);
            let white = ((noise_state >> 9) as f64 / ((1u32 << 23) as f64)) * 2.0 - 1.0;
            let freq = 140.0 * (-kick_time * 28.0).exp() + 52.0;
            let kick = (2.0 * PI * freq * kick_time).sin() * kick_env * 0.65;
            let snare = white * snare_env * 0.35;
            let s = (kick + snare).clamp(-0.98, 0.98);
            kick_env *= (-dt * 18.0).exp();
            snare_env *= (-dt * 34.0).exp();
            kick_time += dt;
            let q = (s * 2_147_483_647.0) as i32;
            out.push(q);
            out.push(q);
        }
        out
    }

    #[test]
    fn fixed_tempo_with_silent_break_predicts_beats_continuously() {
        let sr = 44_100;
        let pcm = synth_track(sr, |_| 124.0, |t| (10.0..14.0).contains(&t), 24.0);
        let mut analyzer = BeatGridAnalyzer::new();
        for chunk in pcm.chunks(2_048) {
            analyzer.push_interleaved_i32(chunk, sr);
        }
        let grid = analyzer.solve("test:fixed", true, Some(24_000));
        assert_eq!(grid.status, BeatGridStatus::Complete);
        assert_eq!(grid.tempo_kind, TempoKind::Fixed);
        assert!((grid.bpm - 124.0).abs() <= 0.3, "got bpm={}", grid.bpm);
        let beats_in_break = grid
            .beat_times_ms
            .iter()
            .filter(|&&ms| (10_000..=14_000).contains(&ms))
            .count();
        assert!(
            beats_in_break >= 7,
            "expected continuous beats during silent break, got {beats_in_break}"
        );
    }

    #[test]
    fn partial_30s_preview_matches_full_grid_bpm() {
        let sr = 44_100;
        let pcm = synth_track(sr, |_| 128.0, |_| false, 35.0);
        let mut analyzer = BeatGridAnalyzer::new();
        let split = (28.0 * (sr as f64)) as usize * 2;
        for chunk in pcm[..split].chunks(2_048) {
            analyzer.push_interleaved_i32(chunk, sr);
        }
        let partial = analyzer.solve("test:partial", false, Some(240_000));
        assert_eq!(partial.status, BeatGridStatus::Partial);
        assert!(
            (partial.bpm - 128.0).abs() <= 0.3,
            "partial bpm={}",
            partial.bpm
        );
        assert!(partial.beat_times_ms.last().copied().unwrap_or(0) >= 240_000);
    }

    #[test]
    fn resamples_48khz_and_96khz_accurately() {
        for &sr in &[48_000_u32, 96_000_u32] {
            let pcm = synth_track(sr, |_| 136.0, |_| false, 20.0);
            let mut analyzer = BeatGridAnalyzer::new();
            for chunk in pcm.chunks(4_096) {
                analyzer.push_interleaved_i32(chunk, sr);
            }
            let grid = analyzer.solve("test:hires", true, Some(20_000));
            assert_eq!(grid.tempo_kind, TempoKind::Fixed);
            assert!(
                (grid.bpm - 136.0).abs() <= 0.4,
                "sr={sr} expected 136.0 got {}",
                grid.bpm
            );
        }
    }

    #[test]
    fn common_tempos_avoid_octave_errors() {
        for &target in &[92.0_f64, 118.0, 140.0, 172.0] {
            let sr = 44_100;
            let pcm = synth_track(sr, |_| target, |_| false, 24.0);
            let mut analyzer = BeatGridAnalyzer::new();
            for chunk in pcm.chunks(2_048) {
                analyzer.push_interleaved_i32(chunk, sr);
            }
            let grid = analyzer.solve("test:octave", true, Some(24_000));
            assert_eq!(grid.tempo_kind, TempoKind::Fixed);
            assert!(
                (f64::from(grid.bpm) - target).abs() <= 0.5,
                "target={target} got {}",
                grid.bpm
            );
        }
    }

    #[test]
    fn abrupt_tempo_change_is_detected_as_variable_and_tracked_by_dp() {
        let sr = 44_100;
        let pcm = synth_track(
            sr,
            |t| if t < 15.0 { 100.0 } else { 142.0 },
            |_| false,
            30.0,
        );
        let mut analyzer = BeatGridAnalyzer::new();
        for chunk in pcm.chunks(2_048) {
            analyzer.push_interleaved_i32(chunk, sr);
        }
        let grid = analyzer.solve("test:var", true, Some(30_000));
        assert_eq!(grid.tempo_kind, TempoKind::Variable);
        assert!(grid.beat_times_ms.len() >= 45);
    }
}
