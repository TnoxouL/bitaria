use std::f64::consts::PI;

use serde::{Deserialize, Serialize};

const GRID_FFT_SIZE: usize = 1024;
const GRID_BANDS: usize = 48;
const GRID_HISTORY: usize = 3;
const BPM_MIN: f64 = 66.0;
const BPM_MAX: f64 = 184.0;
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
    ring_mid: [f64; GRID_FFT_SIZE],
    write_pos: usize,
    filled: usize,
    hop_accum: usize,
    band_history: [[f64; GRID_BANDS]; GRID_HISTORY],
    history_pos: usize,
    history_ready: bool,
    odf: Vec<f32>,
    hop_sec: f64,
    total_samples: u64,
    sample_rate_hz: u32,
}

impl Default for BeatGridAnalyzer {
    fn default() -> Self {
        Self::new()
    }
}

impl BeatGridAnalyzer {
    pub fn new() -> Self {
        Self {
            ring_mid: [0.0; GRID_FFT_SIZE],
            write_pos: 0,
            filled: 0,
            hop_accum: 0,
            band_history: [[0.0; GRID_BANDS]; GRID_HISTORY],
            history_pos: 0,
            history_ready: false,
            odf: Vec::with_capacity(16_384),
            hop_sec: 512.0 / 44_100.0,
            total_samples: 0,
            sample_rate_hz: 44_100,
        }
    }

    pub fn analyzed_duration_ms(&self) -> u32 {
        if self.sample_rate_hz == 0 {
            return 0;
        }
        ((self.total_samples as f64) * 1000.0 / (self.sample_rate_hz as f64)) as u32
    }

    pub fn push_interleaved_i32(&mut self, samples: &[i32], sample_rate_hz: u32) {
        if samples.len() < 2 {
            return;
        }
        let sr = sample_rate_hz.max(8_000);
        self.sample_rate_hz = sr;
        let hop_frames = (((sr as usize) * 116) / 10_000).clamp(256, 2_048);
        self.hop_sec = (hop_frames as f64) / (sr as f64);

        for frame in samples.chunks_exact(2) {
            let l = f64::from(frame[0]) * INV_Q31_SCALE;
            let r = f64::from(frame[1]) * INV_Q31_SCALE;
            self.ring_mid[self.write_pos] = 0.5 * (l + r);
            self.write_pos = (self.write_pos + 1) & (GRID_FFT_SIZE - 1);
            if self.filled < GRID_FFT_SIZE {
                self.filled += 1;
            }
            self.total_samples += 1;
            self.hop_accum += 1;
            if self.filled >= GRID_FFT_SIZE && self.hop_accum >= hop_frames {
                self.hop_accum = 0;
                self.push_hop(sr as f64);
            }
        }
    }

    fn push_hop(&mut self, sr: f64) {
        let mut re = [0.0_f64; GRID_FFT_SIZE];
        let mut im = [0.0_f64; GRID_FFT_SIZE];
        let inv_n = 1.0 / ((GRID_FFT_SIZE - 1) as f64);
        for i in 0..GRID_FFT_SIZE {
            let idx = (self.write_pos + i) & (GRID_FFT_SIZE - 1);
            let win = 0.5 * (1.0 - (2.0 * PI * (i as f64) * inv_n).cos());
            re[i] = self.ring_mid[idx] * win;
        }
        fft_radix2(&mut re, &mut im);

        let half = GRID_FFT_SIZE / 2;
        let norm = 2.0 / (GRID_FFT_SIZE as f64);
        let bin_hz = sr / (GRID_FFT_SIZE as f64);
        let mut mag = [0.0_f64; GRID_FFT_SIZE / 2];
        for k in 0..half {
            mag[k] = (re[k] * re[k] + im[k] * im[k]).sqrt() * norm;
        }

        let mut curr = [0.0_f64; GRID_BANDS];
        let min_hz = 40.0_f64;
        let max_hz = 8_000.0_f64.min(sr * 0.48);
        let log_ratio = (max_hz / min_hz).max(2.0);
        for b in 0..GRID_BANDS {
            let f0 = min_hz * log_ratio.powf((b as f64) / (GRID_BANDS as f64));
            let f1 = min_hz * log_ratio.powf(((b + 1) as f64) / (GRID_BANDS as f64));
            let i0 = ((f0 / bin_hz).floor() as usize).clamp(1, half - 1);
            let i1 = ((f1 / bin_hz).ceil() as usize).clamp(i0 + 1, half);
            let mut sum_sq = 0.0;
            for &m in &mag[i0..i1] {
                sum_sq += m * m;
            }
            let rms = (sum_sq / ((i1 - i0) as f64)).sqrt();
            curr[b] = (1.0 + 20.0 * rms).ln();
        }

        let mut flux = 0.0_f64;
        if self.history_ready {
            for b in 0..GRID_BANDS {
                let mut prev_max = 0.0_f64;
                for h in 0..GRID_HISTORY {
                    if self.band_history[h][b] > prev_max {
                        prev_max = self.band_history[h][b];
                    }
                }
                let diff = (curr[b] - prev_max).max(0.0);
                let w = if b < 12 {
                    1.55
                } else if b < 24 {
                    1.05
                } else {
                    0.65
                };
                flux += diff * w;
            }
            flux /= GRID_BANDS as f64;
        }
        self.band_history[self.history_pos] = curr;
        self.history_pos = (self.history_pos + 1) % GRID_HISTORY;
        if self.history_pos == 0 {
            self.history_ready = true;
        }
        self.odf.push(flux as f32);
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
        if self.odf.len() < 180 {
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

        let novelty = normalize_odf(&self.odf, self.hop_sec);
        let window_frames = ((8.0 / self.hop_sec).round() as usize).clamp(300, 900);
        let step_frames = (window_frames / 2).max(160);

        let mut local_tempos: Vec<(usize, f64)> = Vec::new();
        let mut start = 0usize;
        while start + window_frames <= novelty.len() {
            let slice = &novelty[start..start + window_frames];
            if let Some(bpm) = estimate_window_bpm(slice, self.hop_sec) {
                local_tempos.push((start + window_frames / 2, bpm));
            }
            start += step_frames;
        }
        if local_tempos.is_empty() {
            if let Some(bpm) = estimate_window_bpm(&novelty, self.hop_sec) {
                local_tempos.push((novelty.len() / 2, bpm));
            }
        }
        if local_tempos.is_empty() {
            return BeatGridSnapshot {
                track_key: track_key.to_string(),
                status,
                analyzed_duration_ms: analyzed_ms,
                ..BeatGridSnapshot::default()
            };
        }

        let mode_bpm = find_dominant_bpm(&local_tempos);
        let mut sorted_bpms: Vec<f64> = local_tempos.iter().map(|&(_, b)| b).collect();
        sorted_bpms.sort_by(|a, b| a.total_cmp(b));
        let min_bpm = sorted_bpms[0];
        let max_bpm = sorted_bpms[sorted_bpms.len() - 1];

        let (global_bpm, global_phase, _) =
            fit_fixed_beat_grid_scored(&novelty, self.hop_sec, mode_bpm);
        let global_grid_holds =
            global_fixed_grid_holds_across_sections(&novelty, self.hop_sec, global_bpm, global_phase);
        let section_shift = detect_long_section_tempo_shift(&novelty, self.hop_sec, global_bpm);
        let has_monotonic_ramp = has_monotonic_tempo_ramp(&local_tempos);

        let tempo_kind = if !global_grid_holds && (section_shift || has_monotonic_ramp) {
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
                    solve_variable_dp_beats(&novelty, self.hop_sec, &local_tempos, mode_bpm);
                if !is_complete && !beats.is_empty() {
                    let last_bpm = local_tempos.last().map(|&(_, b)| b).unwrap_or(mode_bpm);
                    let period_ms = (60_000.0 / last_bpm).max(250.0);
                    let mut cur = *beats.last().unwrap() as f64 + period_ms;
                    while cur <= total_ms as f64 {
                        beats.push(cur.round() as u32);
                        cur += period_ms;
                    }
                }
                (mode_bpm, beats)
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

fn is_tempo_consistent(bpm: f64, reference: f64, tol: f64) -> bool {
    (bpm - reference).abs() <= tol
        || (bpm * 2.0 - reference).abs() <= tol * 1.5
        || (bpm * 0.5 - reference).abs() <= tol * 1.5
}

fn find_dominant_bpm(local_tempos: &[(usize, f64)]) -> f64 {
    let mut best_bpm = local_tempos[0].1;
    let mut best_weight = -1.0_f64;
    for &(_, cand) in local_tempos {
        let mut w = 0.0;
        let mut weighted_sum = 0.0;
        for &(_, other) in local_tempos {
            let diff = (other - cand).abs();
            if diff <= 3.0 {
                let k = (-0.5 * (diff / 1.5).powi(2)).exp();
                w += k;
                weighted_sum += k * other;
            } else if (other * 2.0 - cand).abs() <= 4.0 || (other * 0.5 - cand).abs() <= 4.0 {
                w += 0.45;
                weighted_sum += 0.45 * cand;
            }
        }
        if w > best_weight {
            best_weight = w;
            best_bpm = weighted_sum / w.max(1e-6);
        }
    }
    best_bpm.clamp(BPM_MIN, BPM_MAX)
}

fn global_fixed_grid_holds_across_sections(
    novelty: &[f64],
    hop_sec: f64,
    bpm: f64,
    phase_sec: f64,
) -> bool {
    let n = novelty.len();
    let period_sec = 60.0 / bpm.clamp(BPM_MIN, BPM_MAX);
    let min_sec_frames = ((8.0 / hop_sec).round() as usize).max(320);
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

fn detect_long_section_tempo_shift(novelty: &[f64], hop_sec: f64, global_bpm: f64) -> bool {
    let n = novelty.len();
    let min_sec_frames = ((10.0 / hop_sec).round() as usize).max(400);
    if n < min_sec_frames * 2 {
        return false;
    }
    let sections = if n >= min_sec_frames * 3 { 3 } else { 2 };
    let chunk_len = n / sections;
    let mut section_bpms = Vec::with_capacity(sections);
    for s in 0..sections {
        let lo = s * chunk_len;
        let hi = if s + 1 == sections { n } else { lo + chunk_len };
        if let Some(bpm) = estimate_window_bpm(&novelty[lo..hi], hop_sec) {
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
    if local_tempos.len() < 3 {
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

fn normalize_odf(odf: &[f32], hop_sec: f64) -> Vec<f64> {
    let n = odf.len();
    let half_win = ((0.35 / hop_sec).round() as usize).clamp(8, 60);
    let mut prefix = vec![0.0_f64; n + 1];
    for i in 0..n {
        prefix[i + 1] = prefix[i] + f64::from(odf[i]);
    }

    let mut out = vec![0.0_f64; n];
    for i in 0..n {
        let lo = i.saturating_sub(half_win);
        let hi = (i + half_win + 1).min(n);
        let mean = (prefix[hi] - prefix[lo]) / ((hi - lo) as f64);
        out[i] = (f64::from(odf[i]) - mean * 1.15).max(0.0);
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

fn estimate_window_bpm(novelty: &[f64], hop_sec: f64) -> Option<f64> {
    let n = novelty.len();
    let active_sum: f64 = novelty.iter().sum();
    if active_sum / (n.max(1) as f64) < 0.015 {
        return None;
    }
    let min_lag = ((60.0 / BPM_MAX) / hop_sec).round().max(16.0) as usize;
    let max_lag = ((60.0 / BPM_MIN) / hop_sec).round().min((n / 2) as f64) as usize;
    if max_lag <= min_lag + 2 {
        return None;
    }

    let mut raw_acf = vec![0.0_f64; max_lag + 1];
    let count = (n - max_lag).max(1) as f64;
    for lag in min_lag..=max_lag {
        let mut sum = 0.0;
        for i in max_lag..n {
            sum += novelty[i] * novelty[i - lag];
        }
        raw_acf[lag] = sum / count;
    }

    let mut scores = vec![0.0_f64; max_lag + 1];
    let mut best_score = 0.0_f64;
    let mut best_lag = min_lag;
    for lag in min_lag..=max_lag {
        let half_lag = lag / 2;
        let is_subharmonic = half_lag >= min_lag && raw_acf[half_lag] >= raw_acf[lag] * 0.58;
        let double_bonus = if lag * 2 <= max_lag {
            0.25 * raw_acf[lag * 2]
        } else {
            0.0
        };
        let base = raw_acf[lag] + double_bonus;
        let score = if is_subharmonic { base * 0.45 } else { base };
        scores[lag] = score;
        if score > best_score {
            best_score = score;
            best_lag = lag;
        }
    }
    if best_score < 0.005 {
        return None;
    }

    let refined_lag = if best_lag > min_lag && best_lag < max_lag {
        let y0 = scores[best_lag - 1];
        let y1 = scores[best_lag];
        let y2 = scores[best_lag + 1];
        let denom = y0 - 2.0 * y1 + y2;
        if denom.abs() > 1e-9 {
            (best_lag as f64) + (0.5 * (y0 - y2) / denom).clamp(-0.5, 0.5)
        } else {
            best_lag as f64
        }
    } else {
        best_lag as f64
    };
    Some((60.0 / (refined_lag * hop_sec)).clamp(BPM_MIN, BPM_MAX))
}

fn fit_fixed_beat_grid_scored(novelty: &[f64], hop_sec: f64, seed_bpm: f64) -> (f64, f64, f64) {
    let phase_bins = 64usize;
    let mut best_score = -1.0_f64;
    let mut best_coherence = 1.0_f64;
    let mut best_bpm = seed_bpm;
    let mut best_phase_sec = 0.0_f64;

    let lo_bpm = (seed_bpm - 3.5).max(BPM_MIN);
    let hi_bpm = (seed_bpm + 3.5).min(BPM_MAX);
    let steps = ((hi_bpm - lo_bpm) / 0.05).round().max(1.0) as usize;

    for s in 0..=steps {
        let cand_bpm = lo_bpm + (s as f64) * 0.05;
        let period_sec = 60.0 / cand_bpm;
        let mut hist = [0.0_f64; 64];
        let mut total_energy = 0.0_f64;
        for (i, &val) in novelty.iter().enumerate() {
            if val <= 0.02 {
                continue;
            }
            let t = (i as f64) * hop_sec;
            let frac = (t / period_sec).rem_euclid(1.0);
            let bin = ((frac * (phase_bins as f64)) as usize).min(phase_bins - 1);
            hist[bin] += val;
            total_energy += val;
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
    let n = novelty.len();
    let mut local_period = vec![(60.0 / fallback_bpm) / hop_sec; n];
    if !local_tempos.is_empty() {
        for i in 0..n {
            let bpm = interpolate_local_bpm(i, local_tempos);
            local_period[i] = ((60.0 / bpm) / hop_sec).clamp(16.0, 120.0);
        }
    }

    let mut dp = vec![0.0_f64; n];
    let mut backlink = vec![usize::MAX; n];
    let tightness = 14.0_f64;

    for t in 0..n {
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
        dp[t] = novelty[t] + best_prev;
        backlink[t] = best_idx;
    }

    let tail_span = (local_period[n - 1] * 2.0).round() as usize;
    let tail_start = n.saturating_sub(tail_span.max(30));
    let mut cur = tail_start;
    let mut best_end = f64::NEG_INFINITY;
    for i in tail_start..n {
        if dp[i] > best_end {
            best_end = dp[i];
            cur = i;
        }
    }

    let mut frames = Vec::new();
    while cur < n && cur != usize::MAX {
        frames.push(cur);
        cur = backlink[cur];
    }
    frames.reverse();
    frames
        .into_iter()
        .map(|f| ((f as f64) * hop_sec * 1000.0).round() as u32)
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

fn fft_radix2(re: &mut [f64; GRID_FFT_SIZE], im: &mut [f64; GRID_FFT_SIZE]) {
    let n = GRID_FFT_SIZE;
    let mut j = 0usize;
    for i in 1..n {
        let mut bit = n >> 1;
        while (j & bit) != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }

    let mut len = 2usize;
    while len <= n {
        let ang = -2.0 * PI / (len as f64);
        let wlen_re = ang.cos();
        let wlen_im = ang.sin();
        let half = len / 2;
        let mut i = 0usize;
        while i < n {
            let mut w_re = 1.0;
            let mut w_im = 0.0;
            for k in 0..half {
                let u_re = re[i + k];
                let u_im = im[i + k];
                let v_re = re[i + k + half] * w_re - im[i + k + half] * w_im;
                let v_im = re[i + k + half] * w_im + im[i + k + half] * w_re;
                re[i + k] = u_re + v_re;
                im[i + k] = u_im + v_im;
                re[i + k + half] = u_re - v_re;
                im[i + k + half] = u_im - v_im;
                let next_re = w_re * wlen_re - w_im * wlen_im;
                let next_im = w_re * wlen_im + w_im * wlen_re;
                w_re = next_re;
                w_im = next_im;
            }
            i += len;
        }
        len <<= 1;
    }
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
        let dt = 1.0 / (sr as f64);

        for i in 0..total {
            let t = (i as f64) * dt;
            let bpm = bpm_fn(t);
            let prev_floor = beat_phase.floor();
            beat_phase += dt * (bpm / 60.0);
            if (beat_phase.floor() > prev_floor || i == 0) && !mute_fn(t) {
                kick_env = 1.0;
                kick_time = 0.0;
            }
            let freq = 140.0 * (-kick_time * 28.0).exp() + 52.0;
            let s = (2.0 * PI * freq * kick_time).sin() * kick_env * 0.72;
            kick_env *= (-dt * 18.0).exp();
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
        assert!((grid.bpm - 124.0).abs() <= 0.4, "got bpm={}", grid.bpm);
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
        assert!((partial.bpm - 128.0).abs() <= 0.5, "partial bpm={}", partial.bpm);
        assert!(partial.beat_times_ms.last().copied().unwrap_or(0) >= 240_000);
    }

    #[test]
    fn abrupt_tempo_change_is_detected_as_variable_and_tracked_by_dp() {
        let sr = 44_100;
        let pcm = synth_track(
            sr,
            |t| if t < 14.0 { 100.0 } else { 142.0 },
            |_| false,
            28.0,
        );
        let mut analyzer = BeatGridAnalyzer::new();
        for chunk in pcm.chunks(2_048) {
            analyzer.push_interleaved_i32(chunk, sr);
        }
        let grid = analyzer.solve("test:var", true, Some(28_000));
        assert_eq!(grid.tempo_kind, TempoKind::Variable);
        let early_intervals: Vec<f64> = grid
            .beat_times_ms
            .windows(2)
            .filter(|w| w[0] >= 2_000 && w[1] <= 12_000)
            .map(|w| 60_000.0 / ((w[1] - w[0]) as f64))
            .collect();
        let late_intervals: Vec<f64> = grid
            .beat_times_ms
            .windows(2)
            .filter(|w| w[0] >= 18_000 && w[1] <= 26_000)
            .map(|w| 60_000.0 / ((w[1] - w[0]) as f64))
            .collect();
        let early_avg = early_intervals.iter().sum::<f64>() / (early_intervals.len().max(1) as f64);
        let late_avg = late_intervals.iter().sum::<f64>() / (late_intervals.len().max(1) as f64);
        assert!(
            (early_avg - 100.0).abs() <= 4.0 && (late_avg - 142.0).abs() <= 6.0,
            "expected ~100 -> ~142 BPM, got early={early_avg} late={late_avg}"
        );
    }

    #[test]
    fn fixed_tempo_with_halftime_bridge_stays_fixed() {
        let sr = 44_100;
        let pcm = synth_track(
            sr,
            |t| if (14.0..20.0).contains(&t) { 64.0 } else { 128.0 },
            |_| false,
            34.0,
        );
        let mut analyzer = BeatGridAnalyzer::new();
        for chunk in pcm.chunks(2_048) {
            analyzer.push_interleaved_i32(chunk, sr);
        }
        let grid = analyzer.solve("test:halftime_bridge", true, Some(34_000));
        assert_eq!(grid.tempo_kind, TempoKind::Fixed);
        assert!((grid.bpm - 128.0).abs() <= 0.6, "got bpm={}", grid.bpm);
    }

    #[test]
    fn fixed_tempo_with_rock_fills_and_subdivisions_stays_fixed() {
        let sr = 44_100;
        let pcm = synth_track(
            sr,
            |t| {
                if (12.0..18.0).contains(&t) {
                    138.0 * 1.5
                } else {
                    138.0
                }
            },
            |_| false,
            42.0,
        );
        let mut analyzer = BeatGridAnalyzer::new();
        for chunk in pcm.chunks(2_048) {
            analyzer.push_interleaved_i32(chunk, sr);
        }
        let grid = analyzer.solve("test:rock_fills", true, Some(42_000));
        assert_eq!(grid.tempo_kind, TempoKind::Fixed);
        assert!((grid.bpm - 138.0).abs() <= 0.6, "got bpm={}", grid.bpm);
    }

    #[test]
    fn gradual_accelerando_is_tracked_smoothly() {
        let sr = 44_100;
        let pcm = synth_track(
            sr,
            |t| 90.0 + (t / 24.0).clamp(0.0, 1.0) * 48.0,
            |_| false,
            24.0,
        );
        let mut analyzer = BeatGridAnalyzer::new();
        for chunk in pcm.chunks(2_048) {
            analyzer.push_interleaved_i32(chunk, sr);
        }
        let grid = analyzer.solve("test:accel", true, Some(24_000));
        assert_eq!(grid.tempo_kind, TempoKind::Variable);
        let early_bpm = 60_000.0
            / ((grid
                .beat_times_ms
                .windows(2)
                .find(|w| w[0] >= 2_500)
                .map(|w| w[1] - w[0])
                .unwrap_or(600)) as f64);
        let late_bpm = 60_000.0
            / ((grid
                .beat_times_ms
                .windows(2)
                .rfind(|w| w[1] <= 22_500)
                .map(|w| w[1] - w[0])
                .unwrap_or(600)) as f64);
        assert!(
            late_bpm > early_bpm + 25.0,
            "expected strong acceleration, got early={early_bpm} late={late_bpm}"
        );
    }
}
