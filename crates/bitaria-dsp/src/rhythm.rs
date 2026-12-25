use std::f64::consts::PI;

use serde::{Deserialize, Serialize};

const RHYTHM_FFT_SIZE: usize = 1024;
const SUPERFLUX_BANDS: usize = 48;
const SUPERFLUX_HISTORY: usize = 3;
const ODF_HISTORY_LEN: usize = 320;
const PARTICLE_COUNT: usize = 96;
const BPM_MIN: f64 = 65.0;
const BPM_MAX: f64 = 185.0;
const INV_Q31_SCALE: f64 = 1.0 / 2_147_483_648.0;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RhythmSnapshot {
    pub beat_phase: f32,
    pub bpm: f32,
    pub beat_pulse: f32,
    pub beat_confidence: f32,
    pub tempo_changing: bool,
    pub vocal_level: f32,
    pub energy: f32,
    pub frame_seq: u64,
}

impl Default for RhythmSnapshot {
    fn default() -> Self {
        Self {
            beat_phase: 0.0,
            bpm: 120.0,
            beat_pulse: 0.0,
            beat_confidence: 0.0,
            tempo_changing: false,
            vocal_level: 0.0,
            energy: 0.0,
            frame_seq: 0,
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct BeatParticle {
    phase: f64,
    bpm: f64,
    transition: bool,
    hit_this_cycle: bool,
    miss_checked: bool,
    weight: f64,
}

struct XorShift64 {
    state: u64,
}

impl XorShift64 {
    fn new(seed: u64) -> Self {
        Self {
            state: if seed == 0 { 0x9E37_79B9_7F4A_7C15 } else { seed },
        }
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.state = x;
        x
    }

    fn next_f64(&mut self) -> f64 {
        let bits = self.next_u64() >> 11;
        (bits as f64) * (1.0 / ((1u64 << 53) as f64))
    }

    fn next_normal(&mut self) -> f64 {
        let u1 = self.next_f64().clamp(1e-9, 1.0 - 1e-9);
        let u2 = self.next_f64();
        (-2.0 * u1.ln()).sqrt() * (2.0 * PI * u2).cos()
    }
}

pub struct RhythmTracker {
    ring_mid: [f64; RHYTHM_FFT_SIZE],
    ring_side: [f64; RHYTHM_FFT_SIZE],
    write_pos: usize,
    filled: usize,
    hop_accum: usize,
    band_history: [[f64; SUPERFLUX_BANDS]; SUPERFLUX_HISTORY],
    history_pos: usize,
    history_ready: bool,
    flux_mean: f64,
    flux_var: f64,
    prev_onset: f64,
    onset_cooldown_sec: f64,
    elapsed_sec: f64,
    last_onset_sec: f64,
    recent_ioi_bpms: [f64; 4],
    recent_ioi_len: usize,
    ioi_bpm_hint: f64,
    odf_ring: [f64; ODF_HISTORY_LEN],
    odf_pos: usize,
    odf_filled: usize,
    odf_hop_count: usize,
    vocal_fast: f64,
    vocal_slow: f64,
    vocal_smooth: f64,
    energy_smooth: f64,
    beat_pulse: f64,
    particles: [BeatParticle; PARTICLE_COUNT],
    rng: XorShift64,
    snapshot: RhythmSnapshot,
}

impl Default for RhythmTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl RhythmTracker {
    pub fn new() -> Self {
        let mut rng = XorShift64::new(0xB17A_41A0_0001_0007);
        let particles = init_particles(&mut rng);
        Self {
            ring_mid: [0.0; RHYTHM_FFT_SIZE],
            ring_side: [0.0; RHYTHM_FFT_SIZE],
            write_pos: 0,
            filled: 0,
            hop_accum: 0,
            band_history: [[0.0; SUPERFLUX_BANDS]; SUPERFLUX_HISTORY],
            history_pos: 0,
            history_ready: false,
            flux_mean: 0.08,
            flux_var: 0.02,
            prev_onset: 0.0,
            onset_cooldown_sec: 0.0,
            elapsed_sec: 0.0,
            last_onset_sec: -10.0,
            recent_ioi_bpms: [120.0; 4],
            recent_ioi_len: 0,
            ioi_bpm_hint: 120.0,
            odf_ring: [0.0; ODF_HISTORY_LEN],
            odf_pos: 0,
            odf_filled: 0,
            odf_hop_count: 0,
            vocal_fast: 0.0,
            vocal_slow: 0.0,
            vocal_smooth: 0.0,
            energy_smooth: 0.0,
            beat_pulse: 0.0,
            particles,
            rng,
            snapshot: RhythmSnapshot::default(),
        }
    }

    pub fn reset(&mut self) {
        self.ring_mid = [0.0; RHYTHM_FFT_SIZE];
        self.ring_side = [0.0; RHYTHM_FFT_SIZE];
        self.write_pos = 0;
        self.filled = 0;
        self.hop_accum = 0;
        self.band_history = [[0.0; SUPERFLUX_BANDS]; SUPERFLUX_HISTORY];
        self.history_pos = 0;
        self.history_ready = false;
        self.flux_mean = 0.08;
        self.flux_var = 0.02;
        self.prev_onset = 0.0;
        self.onset_cooldown_sec = 0.0;
        self.elapsed_sec = 0.0;
        self.last_onset_sec = -10.0;
        self.recent_ioi_bpms = [120.0; 4];
        self.recent_ioi_len = 0;
        self.ioi_bpm_hint = 120.0;
        self.odf_ring = [0.0; ODF_HISTORY_LEN];
        self.odf_pos = 0;
        self.odf_filled = 0;
        self.odf_hop_count = 0;
        self.vocal_fast = 0.0;
        self.vocal_slow = 0.0;
        self.vocal_smooth = 0.0;
        self.energy_smooth = 0.0;
        self.beat_pulse = 0.0;
        self.rng = XorShift64::new(0xB17A_41A0_0001_0007);
        self.particles = init_particles(&mut self.rng);
        self.snapshot = RhythmSnapshot::default();
    }

    pub fn snapshot(&self) -> RhythmSnapshot {
        self.snapshot.clone()
    }

    pub fn observe_interleaved_i32(&mut self, samples: &[i32], sample_rate_hz: u32) {
        if samples.len() < 2 {
            return;
        }
        let sr = sample_rate_hz.max(8_000) as usize;
        let hop_frames = ((sr * 116) / 10_000).clamp(256, 2_048);

        for frame in samples.chunks_exact(2) {
            let l = f64::from(frame[0]) * INV_Q31_SCALE;
            let r = f64::from(frame[1]) * INV_Q31_SCALE;
            self.ring_mid[self.write_pos] = 0.5 * (l + r);
            self.ring_side[self.write_pos] = 0.5 * (l - r);
            self.write_pos = (self.write_pos + 1) & (RHYTHM_FFT_SIZE - 1);
            if self.filled < RHYTHM_FFT_SIZE {
                self.filled += 1;
            }
            self.hop_accum += 1;
            if self.filled >= RHYTHM_FFT_SIZE && self.hop_accum >= hop_frames {
                let dt_sec = (self.hop_accum as f64) / (sr as f64);
                self.hop_accum = 0;
                self.analyze_hop(sr as f64, dt_sec);
            }
        }
    }

    fn analyze_hop(&mut self, sample_rate_hz: f64, dt_sec: f64) {
        let mut mid_re = [0.0_f64; RHYTHM_FFT_SIZE];
        let mut mid_im = [0.0_f64; RHYTHM_FFT_SIZE];
        let mut side_re = [0.0_f64; RHYTHM_FFT_SIZE];
        let mut side_im = [0.0_f64; RHYTHM_FFT_SIZE];

        let inv_n = 1.0 / ((RHYTHM_FFT_SIZE - 1) as f64);
        let mut rms_sq = 0.0_f64;
        for i in 0..RHYTHM_FFT_SIZE {
            let idx = (self.write_pos + i) & (RHYTHM_FFT_SIZE - 1);
            let m = self.ring_mid[idx];
            let s = self.ring_side[idx];
            rms_sq += m * m + s * s;
            let win = 0.5 * (1.0 - (2.0 * PI * (i as f64) * inv_n).cos());
            mid_re[i] = m * win;
            side_re[i] = s * win;
        }
        let rms = (rms_sq / (RHYTHM_FFT_SIZE as f64)).sqrt();
        let energy_now = (rms * 3.8).clamp(0.0, 1.0);
        self.energy_smooth = self.energy_smooth * 0.82 + energy_now * 0.18;

        fft_radix2(&mut mid_re, &mut mid_im);
        fft_radix2(&mut side_re, &mut side_im);

        let half = RHYTHM_FFT_SIZE / 2;
        let norm = 2.0 / (RHYTHM_FFT_SIZE as f64);
        let bin_hz = sample_rate_hz / (RHYTHM_FFT_SIZE as f64);

        let mut mid_mag = [0.0_f64; RHYTHM_FFT_SIZE / 2];
        let mut side_mag = [0.0_f64; RHYTHM_FFT_SIZE / 2];
        for k in 0..half {
            mid_mag[k] = (mid_re[k] * mid_re[k] + mid_im[k] * mid_im[k]).sqrt() * norm;
            side_mag[k] = (side_re[k] * side_re[k] + side_im[k] * side_im[k]).sqrt() * norm;
        }

        let mut curr_bands = [0.0_f64; SUPERFLUX_BANDS];
        let min_hz = 40.0_f64;
        let max_hz = 8_000.0_f64.min(sample_rate_hz * 0.48);
        let log_ratio = (max_hz / min_hz).max(2.0);
        for b in 0..SUPERFLUX_BANDS {
            let f0 = min_hz * log_ratio.powf((b as f64) / (SUPERFLUX_BANDS as f64));
            let f1 = min_hz * log_ratio.powf(((b + 1) as f64) / (SUPERFLUX_BANDS as f64));
            let i0 = ((f0 / bin_hz).floor() as usize).clamp(1, half - 1);
            let i1 = ((f1 / bin_hz).ceil() as usize).clamp(i0 + 1, half);
            let mut sum_sq = 0.0;
            for k in i0..i1 {
                sum_sq += mid_mag[k] * mid_mag[k];
            }
            let mag = (sum_sq / ((i1 - i0) as f64)).sqrt();
            curr_bands[b] = (1.0 + 18.0 * mag).ln();
        }

        let mut weighted_flux = 0.0_f64;
        if self.history_ready {
            for b in 0..SUPERFLUX_BANDS {
                let mut prev_max = 0.0_f64;
                for h in 0..SUPERFLUX_HISTORY {
                    if self.band_history[h][b] > prev_max {
                        prev_max = self.band_history[h][b];
                    }
                }
                let diff = (curr_bands[b] - prev_max).max(0.0);
                let band_weight = if b < 12 {
                    1.55
                } else if b < 24 {
                    1.05
                } else {
                    0.65
                };
                weighted_flux += diff * band_weight;
            }
            weighted_flux /= SUPERFLUX_BANDS as f64;
        }

        self.band_history[self.history_pos] = curr_bands;
        self.history_pos = (self.history_pos + 1) % SUPERFLUX_HISTORY;
        if self.history_pos == 0 {
            self.history_ready = true;
        }

        let alpha_mean = 0.04;
        let delta = weighted_flux - self.flux_mean;
        self.flux_mean = (self.flux_mean + alpha_mean * delta).max(0.004);
        self.flux_var = (self.flux_var * 0.95 + delta * delta * 0.05).max(1e-5);
        let flux_std = self.flux_var.sqrt();
        let onset_raw = ((weighted_flux - self.flux_mean) / (flux_std + 0.015)).max(0.0);
        let onset_strength = (onset_raw / 3.0).clamp(0.0, 1.0);

        self.elapsed_sec += dt_sec;
        self.odf_ring[self.odf_pos] = onset_strength;
        self.odf_pos = (self.odf_pos + 1) % ODF_HISTORY_LEN;
        if self.odf_filled < ODF_HISTORY_LEN {
            self.odf_filled += 1;
        }
        self.odf_hop_count += 1;
        if self.odf_filled >= 120 && self.odf_hop_count % 8 == 0 && self.energy_smooth > 0.03 {
            if let Some(acf_bpm) = self.estimate_acf_bpm(dt_sec) {
                self.ioi_bpm_hint = self.ioi_bpm_hint * 0.55 + acf_bpm * 0.45;
            }
        }

        self.onset_cooldown_sec = (self.onset_cooldown_sec - dt_sec).max(0.0);
        let is_onset_peak = onset_strength > 0.24
            && onset_strength >= self.prev_onset * 0.85
            && self.onset_cooldown_sec <= 0.0
            && self.energy_smooth > 0.03;
        if is_onset_peak {
            let ioi = self.elapsed_sec - self.last_onset_sec;
            if (0.28..=1.15).contains(&ioi) {
                let mut cand = 60.0 / ioi;
                while cand < 68.0 {
                    cand *= 2.0;
                }
                while cand > 180.0 {
                    cand *= 0.5;
                }
                for k in (1..4).rev() {
                    self.recent_ioi_bpms[k] = self.recent_ioi_bpms[k - 1];
                }
                self.recent_ioi_bpms[0] = cand;
                if self.recent_ioi_len < 4 {
                    self.recent_ioi_len += 1;
                }
                if self.recent_ioi_len >= 2 {
                    let mut tmp = self.recent_ioi_bpms[..self.recent_ioi_len].to_vec();
                    tmp.sort_by(|a, b| a.total_cmp(b));
                    let med = tmp[tmp.len() / 2];
                    let spread = (tmp[tmp.len() - 1] - tmp[0]).abs();
                    let blend = if spread < 14.0 { 0.48 } else { 0.22 };
                    self.ioi_bpm_hint = self.ioi_bpm_hint * (1.0 - blend) + med * blend;
                }
            }
            self.last_onset_sec = self.elapsed_sec;
            self.onset_cooldown_sec = 0.16;
            self.beat_pulse = self.beat_pulse.max((onset_strength * 1.15).clamp(0.35, 1.0));
        } else {
            self.beat_pulse = (self.beat_pulse - dt_sec * 4.5).max(0.0);
        }
        self.prev_onset = onset_strength;

        let vocal_now = self.compute_vocal_level(&mid_mag, &side_mag, bin_hz, half);
        self.vocal_smooth = self.vocal_smooth * 0.65 + vocal_now * 0.35;

        self.step_particle_filter(dt_sec, onset_strength, is_onset_peak);
    }

    fn estimate_acf_bpm(&self, dt_sec: f64) -> Option<f64> {
        let n = self.odf_filled.min(ODF_HISTORY_LEN);
        let min_lag = ((60.0 / 178.0) / dt_sec).round().max(18.0) as usize;
        let max_lag = ((60.0 / 68.0) / dt_sec).round().min((n / 2) as f64) as usize;
        if max_lag <= min_lag + 2 {
            return None;
        }
        let mut ordered = [0.0_f64; ODF_HISTORY_LEN];
        for i in 0..n {
            let idx = (self.odf_pos + ODF_HISTORY_LEN - n + i) % ODF_HISTORY_LEN;
            ordered[i] = self.odf_ring[idx];
        }

        let mut raw_acf = [0.0_f64; ODF_HISTORY_LEN];
        for lag in min_lag..=max_lag {
            let mut sum = 0.0;
            let mut w_sum = 0.0;
            for i in max_lag..n {
                let age = (n - 1 - i) as f64;
                let decay = (-age / 80.0).exp();
                sum += decay * ordered[i] * ordered[i - lag];
                w_sum += decay;
            }
            raw_acf[lag] = sum / w_sum.max(1.0);
        }

        let mut scores = [0.0_f64; ODF_HISTORY_LEN];
        let mut best_score = 0.0_f64;
        let mut best_lag = min_lag;
        for lag in min_lag..=max_lag {
            let half_lag = lag / 2;
            let is_subharmonic =
                half_lag >= min_lag && raw_acf[half_lag] >= raw_acf[lag] * 0.70;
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
        if best_score < 0.004 {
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
        Some((60.0 / (refined_lag * dt_sec)).clamp(BPM_MIN, BPM_MAX))
    }

    fn compute_vocal_level(
        &mut self,
        mid_mag: &[f64],
        side_mag: &[f64],
        bin_hz: f64,
        half: usize,
    ) -> f64 {
        let low_e = band_energy(mid_mag, bin_hz, 40.0, 230.0, half);
        let mid_e = band_energy(mid_mag, bin_hz, 300.0, 2_800.0, half);
        let side_e = band_energy(side_mag, bin_hz, 300.0, 2_800.0, half);
        let high_e = band_energy(mid_mag, bin_hz, 4_000.0, 11_000.0, half);

        let mid_rms = mid_e.sqrt();
        self.vocal_fast = self.vocal_fast * 0.55 + mid_rms * 0.45;
        self.vocal_slow = self.vocal_slow * 0.94 + mid_rms * 0.06;
        let syllabic_mod = ((self.vocal_fast - self.vocal_slow).abs() / (self.vocal_slow + 0.02))
            .clamp(0.0, 1.5);

        if mid_rms < 0.006 {
            return 0.0;
        }

        let center_ratio = mid_e / (mid_e + side_e + 1e-10);
        let center_score = ((center_ratio - 0.52) / 0.40).clamp(0.0, 1.0);
        let prominence = mid_e / (mid_e + 0.5 * low_e + 0.7 * high_e + 1e-10);
        let prominence_score = ((prominence - 0.16) / 0.58).clamp(0.0, 1.0);
        let level_score = ((mid_rms - 0.006) / 0.055).clamp(0.0, 1.0);
        let mod_boost = (0.60 + 0.40 * (syllabic_mod / 0.40).clamp(0.0, 1.0)).clamp(0.60, 1.0);

        (center_score * prominence_score * level_score * mod_boost).clamp(0.0, 1.0)
    }

    fn step_particle_filter(&mut self, dt_sec: f64, _onset_strength: f64, is_onset_peak: bool) {
        let active_audio = self.energy_smooth > 0.025;
        let mut trigger_miss = [false; PARTICLE_COUNT];
        let mut any_miss = false;
        let mean_bpm_before: f64 = self.particles.iter().map(|p| p.weight * p.bpm).sum();
        let tempo_drift = (self.ioi_bpm_hint - mean_bpm_before).abs();
        let force_transition = tempo_drift > 9.0;
        if active_audio {
            for (idx, p) in self.particles.iter_mut().enumerate() {
                let u = self.rng.next_f64();
                if force_transition && idx % 3 == 0 {
                    p.transition = true;
                } else if p.transition {
                    if u < 0.08 {
                        p.transition = false;
                    }
                } else if u < 0.022 {
                    p.transition = true;
                }

                let sigma_bpm = if p.transition { 1.35 } else { 0.08 };
                let pull = if p.transition {
                    (self.ioi_bpm_hint - p.bpm) * 0.08
                } else {
                    0.0
                };
                p.bpm = (p.bpm + pull + self.rng.next_normal() * sigma_bpm * (dt_sec / 0.0116).sqrt())
                    .clamp(BPM_MIN, BPM_MAX);
                let prev_phase = p.phase;
                let next_phase = (prev_phase + dt_sec * (p.bpm / 60.0)).rem_euclid(1.0);
                if prev_phase < 0.82 && next_phase >= 0.82 {
                    p.hit_this_cycle = false;
                    p.miss_checked = false;
                }
                if prev_phase < 0.18 && next_phase >= 0.18 && !p.miss_checked {
                    p.miss_checked = true;
                    if !p.hit_this_cycle {
                        trigger_miss[idx] = true;
                        any_miss = true;
                    }
                }
                p.phase = next_phase;
            }
        }

        if active_audio && (is_onset_peak || any_miss) {
            let mut sum_w = 0.0;
            for (idx, p) in self.particles.iter_mut().enumerate() {
                let mut likelihood = 1.0;
                if is_onset_peak {
                    let d_main = p.phase.min(1.0 - p.phase);
                    if d_main < 0.16 {
                        p.hit_this_cycle = true;
                    }
                    let like_main = (-0.5 * (d_main / 0.075).powi(2)).exp();
                    let d_half = (p.phase - 0.5).abs();
                    let like_half = 0.08 * (-0.5 * (d_half / 0.075).powi(2)).exp();
                    let hint_like = (-0.5 * ((p.bpm - self.ioi_bpm_hint) / 6.0).powi(2)).exp();
                    likelihood *= 0.02 + (like_main + like_half) * (0.12 + 0.88 * hint_like);
                }
                if trigger_miss[idx] {
                    likelihood *= 0.32;
                }
                p.weight *= likelihood;
                sum_w += p.weight;
            }
            if sum_w > 1e-12 {
                let inv = 1.0 / sum_w;
                for p in &mut self.particles {
                    p.weight *= inv;
                }
            } else {
                let uniform = 1.0 / (PARTICLE_COUNT as f64);
                for p in &mut self.particles {
                    p.weight = uniform;
                }
            }

            let sum_sq: f64 = self.particles.iter().map(|p| p.weight * p.weight).sum();
            let n_eff = if sum_sq > 0.0 { 1.0 / sum_sq } else { 0.0 };
            if n_eff < (PARTICLE_COUNT as f64) * 0.48 {
                self.systematic_resample();
            }
        }

        let mut sin_sum = 0.0;
        let mut cos_sum = 0.0;
        let mut bpm_sum = 0.0;
        let mut trans_w = 0.0;
        for p in &self.particles {
            let ang = p.phase * 2.0 * PI;
            sin_sum += p.weight * ang.sin();
            cos_sum += p.weight * ang.cos();
            bpm_sum += p.weight * p.bpm;
            if p.transition {
                trans_w += p.weight;
            }
        }
        let mean_ang = sin_sum.atan2(cos_sum);
        let beat_phase = if mean_ang < 0.0 {
            mean_ang / (2.0 * PI) + 1.0
        } else {
            mean_ang / (2.0 * PI)
        };
        let confidence = (sin_sum * sin_sum + cos_sum * cos_sum).sqrt().clamp(0.0, 1.0);

        self.snapshot = RhythmSnapshot {
            beat_phase: beat_phase as f32,
            bpm: bpm_sum.clamp(BPM_MIN, BPM_MAX) as f32,
            beat_pulse: self.beat_pulse.clamp(0.0, 1.0) as f32,
            beat_confidence: confidence as f32,
            tempo_changing: trans_w > 0.45,
            vocal_level: self.vocal_smooth.clamp(0.0, 1.0) as f32,
            energy: self.energy_smooth.clamp(0.0, 1.0) as f32,
            frame_seq: self.snapshot.frame_seq.wrapping_add(1),
        };
    }

    fn systematic_resample(&mut self) {
        let mut next = self.particles;
        let step = 1.0 / (PARTICLE_COUNT as f64);
        let start = self.rng.next_f64() * step;
        let mut cdf = self.particles[0].weight;
        let mut i = 0usize;
        let keep_count = PARTICLE_COUNT - 8;

        for m in 0..keep_count {
            let u = start + (m as f64) * step;
            while u > cdf && i + 1 < PARTICLE_COUNT {
                i += 1;
                cdf += self.particles[i].weight;
            }
            let mut p = self.particles[i];
            p.weight = step;
            next[m] = p;
        }

        for m in keep_count..PARTICLE_COUNT {
            let use_hint = m % 2 == 0;
            let bpm = if use_hint {
                (self.ioi_bpm_hint + self.rng.next_normal() * 5.0).clamp(BPM_MIN, BPM_MAX)
            } else {
                72.0 + self.rng.next_f64() * 104.0
            };
            let phase = if use_hint {
                (self.rng.next_normal() * 0.04).rem_euclid(1.0)
            } else {
                self.rng.next_f64()
            };
            next[m] = BeatParticle {
                phase,
                bpm,
                transition: true,
                hit_this_cycle: false,
                miss_checked: false,
                weight: step,
            };
        }

        self.particles = next;
    }
}

fn init_particles(rng: &mut XorShift64) -> [BeatParticle; PARTICLE_COUNT] {
    let w = 1.0 / (PARTICLE_COUNT as f64);
    let mut arr = [BeatParticle {
        phase: 0.0,
        bpm: 120.0,
        transition: false,
        hit_this_cycle: false,
        miss_checked: false,
        weight: w,
    }; PARTICLE_COUNT];
    for (idx, p) in arr.iter_mut().enumerate() {
        let frac = (idx as f64) / (PARTICLE_COUNT as f64);
        p.bpm = 72.0 + frac * 104.0;
        p.phase = rng.next_f64();
        p.transition = idx % 4 == 0;
        p.weight = w;
    }
    arr
}

fn band_energy(mag: &[f64], bin_hz: f64, lo_hz: f64, hi_hz: f64, half: usize) -> f64 {
    let i0 = ((lo_hz / bin_hz).floor() as usize).clamp(1, half - 1);
    let i1 = ((hi_hz / bin_hz).ceil() as usize).clamp(i0 + 1, half);
    let mut sum = 0.0;
    for &m in &mag[i0..i1] {
        sum += m * m;
    }
    sum
}

fn fft_radix2(re: &mut [f64; RHYTHM_FFT_SIZE], im: &mut [f64; RHYTHM_FFT_SIZE]) {
    let n = RHYTHM_FFT_SIZE;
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

    fn synth_kick_track(sr: u32, bpm_fn: impl Fn(f64) -> f64, duration_sec: f64) -> Vec<i32> {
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
            if beat_phase.floor() > prev_floor || i == 0 {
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
    fn steady_120_bpm_converges_accurately() {
        let sr = 44_100;
        let pcm = synth_kick_track(sr, |_| 120.0, 6.0);
        let mut tracker = RhythmTracker::new();
        for chunk in pcm.chunks(1_024) {
            tracker.observe_interleaved_i32(chunk, sr);
        }
        let snap = tracker.snapshot();
        assert!(
            (snap.bpm - 120.0).abs() <= 5.0,
            "expected ~120 BPM, got {}",
            snap.bpm
        );
        assert!(
            snap.beat_confidence > 0.55,
            "expected high confidence, got {}",
            snap.beat_confidence
        );
    }

    #[test]
    fn abrupt_tempo_change_100_to_140_bpm_adapts() {
        let sr = 44_100;
        let pcm = synth_kick_track(sr, |t| if t < 5.0 { 100.0 } else { 140.0 }, 11.0);
        let mut tracker = RhythmTracker::new();
        let split_sample = (5.0 * (sr as f64)) as usize * 2;
        for chunk in pcm[..split_sample].chunks(1_024) {
            tracker.observe_interleaved_i32(chunk, sr);
        }
        let first_bpm = tracker.snapshot().bpm;
        for chunk in pcm[split_sample..].chunks(1_024) {
            tracker.observe_interleaved_i32(chunk, sr);
        }
        let second_bpm = tracker.snapshot().bpm;
        assert!(
            (first_bpm - 100.0).abs() <= 8.0,
            "expected first section ~100 BPM, got {first_bpm}"
        );
        assert!(
            (second_bpm - 140.0).abs() <= 10.0,
            "expected second section ~140 BPM, got {second_bpm}"
        );
    }

    #[test]
    fn gradual_accelerando_tracks_rising_tempo() {
        let sr = 44_100;
        let pcm = synth_kick_track(sr, |t| 92.0 + (t / 10.0).clamp(0.0, 1.0) * 44.0, 10.0);
        let mut tracker = RhythmTracker::new();
        let early_idx = (3.0 * (sr as f64)) as usize * 2;
        for chunk in pcm[..early_idx].chunks(1_024) {
            tracker.observe_interleaved_i32(chunk, sr);
        }
        let early_bpm = tracker.snapshot().bpm;
        for chunk in pcm[early_idx..].chunks(1_024) {
            tracker.observe_interleaved_i32(chunk, sr);
        }
        let late_bpm = tracker.snapshot().bpm;
        assert!(
            late_bpm > early_bpm + 18.0,
            "expected rising BPM, got early={early_bpm} late={late_bpm}"
        );
    }

    #[test]
    fn mid_side_vocal_detector_separates_center_vocal_from_wide_accompaniment() {
        let sr = 44_100;
        let frames = sr as usize * 2;
        let mut center_vocal = Vec::with_capacity(frames * 2);
        let mut wide_accompaniment = Vec::with_capacity(frames * 2);
        for i in 0..frames {
            let t = (i as f64) / (sr as f64);
            let syll = 0.55 + 0.45 * (2.0 * PI * 4.5 * t).sin();
            let v = (2.0 * PI * 820.0 * t).sin() * syll * 0.25;
            let qv = (v * 2_147_483_647.0) as i32;
            center_vocal.push(qv);
            center_vocal.push(qv);

            let w = (2.0 * PI * 820.0 * t).sin() * 0.25;
            let qw = (w * 2_147_483_647.0) as i32;
            wide_accompaniment.push(qw);
            wide_accompaniment.push(-qw);
        }

        let mut t1 = RhythmTracker::new();
        for chunk in center_vocal.chunks(1_024) {
            t1.observe_interleaved_i32(chunk, sr);
        }
        let mut t2 = RhythmTracker::new();
        for chunk in wide_accompaniment.chunks(1_024) {
            t2.observe_interleaved_i32(chunk, sr);
        }
        assert!(
            t1.snapshot().vocal_level > 0.35 && t2.snapshot().vocal_level < 0.08,
            "expected center vocal >> wide accompaniment, got center={} wide={}",
            t1.snapshot().vocal_level,
            t2.snapshot().vocal_level
        );
    }
}
