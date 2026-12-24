use std::f64::consts::PI;

use crate::biquad::{BiquadCoeffs, StereoBiquad};

pub const REPLAY_GAIN_REFERENCE_LUFS: f64 = -18.0;
const INV_Q31_SCALE: f64 = 1.0 / 2_147_483_648.0;
const ABSOLUTE_GATE_LUFS: f64 = -70.0;

#[derive(Debug, Clone)]
pub struct LoudnessAnalysis {
    pub integrated_lufs: f64,
    pub gain_db: f64,
    pub sample_peak: f64,
    pub block_energies: Vec<f64>,
}

pub struct EbuR128Meter {
    stage1: StereoBiquad,
    stage2: StereoBiquad,
    step_frames: usize,
    step_count: usize,
    step_sum_sq: f64,
    window_steps: [f64; 4],
    window_pos: usize,
    completed_steps: usize,
    block_energies: Vec<f64>,
    sample_peak: f64,
}

impl EbuR128Meter {
    pub fn new(sample_rate_hz: u32) -> Self {
        let fs = f64::from(sample_rate_hz.max(8_000));
        let stage1 = StereoBiquad::new(k_weight_stage1(fs));
        let stage2 = StereoBiquad::new(k_weight_stage2(fs));
        let step_frames = ((fs * 0.1).round() as usize).max(1);
        Self {
            stage1,
            stage2,
            step_frames,
            step_count: 0,
            step_sum_sq: 0.0,
            window_steps: [0.0; 4],
            window_pos: 0,
            completed_steps: 0,
            block_energies: Vec::new(),
            sample_peak: 0.0,
        }
    }

    pub fn feed_interleaved_i32(&mut self, samples: &[i32]) {
        for frame in samples.chunks_exact(2) {
            let l = f64::from(frame[0]) * INV_Q31_SCALE;
            let r = f64::from(frame[1]) * INV_Q31_SCALE;
            let peak = l.abs().max(r.abs());
            if peak > self.sample_peak {
                self.sample_peak = peak;
            }
            let (s1_l, s1_r) = self.stage1.process_frame(l, r);
            let (w_l, w_r) = self.stage2.process_frame(s1_l, s1_r);
            self.step_sum_sq += w_l * w_l + w_r * w_r;
            self.step_count += 1;

            if self.step_count >= self.step_frames {
                let mean_step = self.step_sum_sq / (self.step_count as f64);
                self.window_steps[self.window_pos] = mean_step;
                self.window_pos = (self.window_pos + 1) % 4;
                self.completed_steps += 1;
                if self.completed_steps >= 4 {
                    let block_energy = self.window_steps.iter().sum::<f64>() * 0.25;
                    self.block_energies.push(block_energy);
                }
                self.step_sum_sq = 0.0;
                self.step_count = 0;
            }
        }
    }

    pub fn finalize(mut self) -> LoudnessAnalysis {
        if self.block_energies.is_empty() && self.step_count > 0 {
            self.block_energies
                .push(self.step_sum_sq / (self.step_count as f64));
        }
        let integrated_lufs = compute_integrated_lufs(&self.block_energies);
        let gain_db = (REPLAY_GAIN_REFERENCE_LUFS - integrated_lufs).clamp(-24.0, 24.0);
        LoudnessAnalysis {
            integrated_lufs,
            gain_db,
            sample_peak: self.sample_peak,
            block_energies: self.block_energies,
        }
    }
}

pub fn compute_integrated_lufs(block_energies: &[f64]) -> f64 {
    let abs_threshold = 10.0_f64.powf((ABSOLUTE_GATE_LUFS + 0.691) / 10.0);
    let mut sum_abs = 0.0;
    let mut count_abs = 0usize;
    for &z in block_energies {
        if z > abs_threshold {
            sum_abs += z;
            count_abs += 1;
        }
    }
    if count_abs == 0 {
        return ABSOLUTE_GATE_LUFS;
    }
    let mean_abs = sum_abs / (count_abs as f64);
    let rel_threshold_lufs = -0.691 + 10.0 * mean_abs.log10() - 10.0;
    let rel_threshold = 10.0_f64.powf((rel_threshold_lufs + 0.691) / 10.0);

    let mut sum_rel = 0.0;
    let mut count_rel = 0usize;
    for &z in block_energies {
        if z > rel_threshold {
            sum_rel += z;
            count_rel += 1;
        }
    }
    if count_rel == 0 {
        return -0.691 + 10.0 * mean_abs.log10();
    }
    let mean_rel = sum_rel / (count_rel as f64);
    -0.691 + 10.0 * mean_rel.max(1e-24).log10()
}

pub fn compute_album_replay_gain(analyses: &[&LoudnessAnalysis]) -> (f64, f64) {
    let mut all_blocks = Vec::new();
    let mut max_peak = 0.0_f64;
    for item in analyses {
        all_blocks.extend_from_slice(&item.block_energies);
        if item.sample_peak > max_peak {
            max_peak = item.sample_peak;
        }
    }
    let album_lufs = compute_integrated_lufs(&all_blocks);
    let album_gain_db = (REPLAY_GAIN_REFERENCE_LUFS - album_lufs).clamp(-24.0, 24.0);
    (album_gain_db, max_peak)
}

fn k_weight_stage1(fs: f64) -> BiquadCoeffs {
    let db = 3.999_843_853_973_347;
    let f0 = 1_681.974_450_955_533;
    let q = 0.707_175_236_955_419_6;
    let k = (PI * f0 / fs).tan();
    let vh = 10.0_f64.powf(db / 20.0);
    let vb = vh.powf(0.499_666_774_154_541_6);
    let a0 = 1.0 + k / q + k * k;
    BiquadCoeffs {
        b0: (vh + vb * k / q + k * k) / a0,
        b1: 2.0 * (k * k - vh) / a0,
        b2: (vh - vb * k / q + k * k) / a0,
        a1: 2.0 * (k * k - 1.0) / a0,
        a2: (1.0 - k / q + k * k) / a0,
    }
}

fn k_weight_stage2(fs: f64) -> BiquadCoeffs {
    let f0 = 38.135_470_876_024_44;
    let q = 0.500_327_037_323_877_3;
    let k = (PI * f0 / fs).tan();
    let a0 = 1.0 + k / q + k * k;
    BiquadCoeffs {
        b0: 1.0 / a0,
        b1: -2.0 / a0,
        b2: 1.0 / a0,
        a1: 2.0 * (k * k - 1.0) / a0,
        a2: (1.0 - k / q + k * k) / a0,
    }
}
