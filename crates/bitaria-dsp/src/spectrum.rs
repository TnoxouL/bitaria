use std::f64::consts::PI;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

use crate::rhythm::{RhythmSnapshot, RhythmTracker};

pub const SPECTRUM_BANDS: usize = 96;
const FFT_SIZE: usize = 2048;
const INV_Q31_SCALE: f64 = 1.0 / 2_147_483_648.0;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AudioSpectrumFrame {
    pub bands: Vec<f32>,
    pub peak_left: f32,
    pub peak_right: f32,
    pub active: bool,
    #[serde(default)]
    pub rhythm: RhythmSnapshot,
}

impl Default for AudioSpectrumFrame {
    fn default() -> Self {
        Self {
            bands: vec![0.0; SPECTRUM_BANDS],
            peak_left: 0.0,
            peak_right: 0.0,
            active: false,
            rhythm: RhythmSnapshot::default(),
        }
    }
}

pub struct SpectrumTap {
    ring: [f64; FFT_SIZE],
    write_pos: usize,
    filled: usize,
    smoothed: [f32; SPECTRUM_BANDS],
    rhythm: RhythmTracker,
    shared: Arc<Mutex<AudioSpectrumFrame>>,
}

impl Default for SpectrumTap {
    fn default() -> Self {
        Self::new()
    }
}

impl SpectrumTap {
    pub fn new() -> Self {
        Self {
            ring: [0.0; FFT_SIZE],
            write_pos: 0,
            filled: 0,
            smoothed: [0.0; SPECTRUM_BANDS],
            rhythm: RhythmTracker::new(),
            shared: Arc::new(Mutex::new(AudioSpectrumFrame::default())),
        }
    }

    pub fn shared_handle(&self) -> Arc<Mutex<AudioSpectrumFrame>> {
        Arc::clone(&self.shared)
    }

    pub fn reset(&mut self) {
        self.ring = [0.0; FFT_SIZE];
        self.write_pos = 0;
        self.filled = 0;
        self.smoothed = [0.0; SPECTRUM_BANDS];
        self.rhythm.reset();
        if let Ok(mut guard) = self.shared.try_lock() {
            *guard = AudioSpectrumFrame::default();
        }
    }

    pub fn observe_interleaved_i32(&mut self, samples: &[i32], sample_rate_hz: u32) {
        if samples.len() < 2 {
            return;
        }
        self.rhythm.observe_interleaved_i32(samples, sample_rate_hz);
        let mut peak_l: f64 = 0.0;
        let mut peak_r: f64 = 0.0;
        for frame in samples.chunks_exact(2) {
            let l = f64::from(frame[0]) * INV_Q31_SCALE;
            let r = f64::from(frame[1]) * INV_Q31_SCALE;
            let al = l.abs();
            let ar = r.abs();
            if al > peak_l {
                peak_l = al;
            }
            if ar > peak_r {
                peak_r = ar;
            }
            self.ring[self.write_pos] = 0.5 * (l + r);
            self.write_pos = (self.write_pos + 1) & (FFT_SIZE - 1);
            if self.filled < FFT_SIZE {
                self.filled += 1;
            }
        }
        if self.filled < FFT_SIZE {
            return;
        }

        let mut re = [0.0_f64; FFT_SIZE];
        let mut im = [0.0_f64; FFT_SIZE];
        let inv_n = 1.0 / ((FFT_SIZE - 1) as f64);
        for i in 0..FFT_SIZE {
            let idx = (self.write_pos + i) & (FFT_SIZE - 1);
            let win = 0.5 * (1.0 - (2.0 * PI * (i as f64) * inv_n).cos());
            re[i] = self.ring[idx] * win;
        }
        fft_radix2(&mut re, &mut im);

        let sr = sample_rate_hz.max(8_000) as f64;
        let nyquist = sr * 0.5;
        let bin_hz = sr / (FFT_SIZE as f64);
        let min_hz = 28.0_f64.min(nyquist * 0.5);
        let max_hz = 16_000.0_f64.min(nyquist * 0.95).max(min_hz * 2.0);
        let half = FFT_SIZE / 2;

        let mut mags = [0.0_f64; FFT_SIZE / 2];
        let norm_scale = 2.0 / (FFT_SIZE as f64);
        for k in 0..half {
            mags[k] = (re[k] * re[k] + im[k] * im[k]).sqrt() * norm_scale;
        }

        let min_bark = hz_to_bark(min_hz);
        let max_bark = hz_to_bark(max_hz);
        let log_ratio = max_hz / min_hz;
        let mut raw_bands = [0.0_f32; SPECTRUM_BANDS];

        for b in 0..SPECTRUM_BANDS {
            let t0 = (b as f64) / (SPECTRUM_BANDS as f64);
            let t1 = ((b + 1) as f64) / (SPECTRUM_BANDS as f64);
            let f0 = blend_perceptual_hz(t0, min_hz, log_ratio, min_bark, max_bark);
            let f1 = blend_perceptual_hz(t1, min_hz, log_ratio, min_bark, max_bark);
            let fc = (f0 * f1).sqrt();

            let pos0 = (f0 / bin_hz).clamp(1.0, (half - 2) as f64);
            let pos1 = (f1 / bin_hz).clamp(pos0, (half - 1) as f64);
            let i0 = pos0.floor() as usize;
            let i1 = pos1.ceil() as usize;

            let rms = if i1 <= i0 + 1 {
                sample_mag_linear(&mags, (fc / bin_hz).clamp(1.0, (half - 1) as f64))
            } else {
                let mut sum_sq = 0.0_f64;
                let mut count = 0.0_f64;
                for k in i0..i1.min(half) {
                    sum_sq += mags[k] * mags[k];
                    count += 1.0;
                }
                (sum_sq / count.max(1.0)).sqrt()
            };

            let octaves_from_ref = (fc / 1000.0).log2();
            let pink_tilt_db = octaves_from_ref * 3.4;
            let db = 20.0 * (rms + 1e-7).log10() + pink_tilt_db;
            let linear = ((db + 64.0) / 56.0).clamp(0.0, 1.0);
            raw_bands[b] = linear.powf(1.18) as f32;
        }

        for b in 0..SPECTRUM_BANDS {
            let left = if b > 0 { raw_bands[b - 1] } else { raw_bands[b] };
            let mid = raw_bands[b];
            let right = if b + 1 < SPECTRUM_BANDS {
                raw_bands[b + 1]
            } else {
                raw_bands[b]
            };
            let spatial = left * 0.2 + mid * 0.6 + right * 0.2;
            let prev = self.smoothed[b];
            self.smoothed[b] = if spatial > prev {
                prev * 0.25 + spatial * 0.75
            } else {
                prev * 0.72 + spatial * 0.28
            };
        }

        if let Ok(mut guard) = self.shared.try_lock() {
            guard.bands.copy_from_slice(&self.smoothed);
            guard.peak_left = peak_l.clamp(0.0, 1.0) as f32;
            guard.peak_right = peak_r.clamp(0.0, 1.0) as f32;
            guard.active = true;
            guard.rhythm = self.rhythm.snapshot();
        }
    }
}

fn hz_to_bark(hz: f64) -> f64 {
    13.0 * (0.00076 * hz).atan() + 3.5 * ((hz / 7500.0).powi(2)).atan()
}

fn bark_to_hz(bark: f64) -> f64 {
    let mut lo = 20.0_f64;
    let mut hi = 22_000.0_f64;
    for _ in 0..18 {
        let mid = 0.5 * (lo + hi);
        if hz_to_bark(mid) < bark {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    0.5 * (lo + hi)
}

fn blend_perceptual_hz(t: f64, min_hz: f64, log_ratio: f64, min_bark: f64, max_bark: f64) -> f64 {
    let log_hz = min_hz * log_ratio.powf(t);
    let bark_hz = bark_to_hz(min_bark + (max_bark - min_bark) * t);
    0.55 * log_hz + 0.45 * bark_hz
}

fn sample_mag_linear(mags: &[f64], pos: f64) -> f64 {
    let lo = (pos.floor() as usize).min(mags.len().saturating_sub(1));
    let hi = (lo + 1).min(mags.len().saturating_sub(1));
    let frac = (pos - (lo as f64)).clamp(0.0, 1.0);
    mags[lo] * (1.0 - frac) + mags[hi] * frac
}

fn fft_radix2(re: &mut [f64; FFT_SIZE], im: &mut [f64; FFT_SIZE]) {
    let mut j = 0usize;
    for i in 1..FFT_SIZE {
        let mut bit = FFT_SIZE >> 1;
        while j & bit != 0 {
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
    while len <= FFT_SIZE {
        let half = len >> 1;
        let ang = -2.0 * PI / (len as f64);
        let wlen_re = ang.cos();
        let wlen_im = ang.sin();
        let mut i = 0usize;
        while i < FFT_SIZE {
            let mut w_re = 1.0_f64;
            let mut w_im = 0.0_f64;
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
                w_im = w_re * wlen_im + w_im * wlen_re;
                w_re = next_re;
            }
            i += len;
        }
        len <<= 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silence_produces_zero_spectrum() {
        let mut tap = SpectrumTap::new();
        let silent = vec![0_i32; FFT_SIZE * 2];
        tap.observe_interleaved_i32(&silent, 48_000);
        let frame = tap.shared_handle().lock().expect("lock").clone();
        assert!(frame.active);
        assert_eq!(frame.bands.len(), SPECTRUM_BANDS);
        assert!(frame.bands.iter().all(|&v| v < 0.01));
        assert_eq!(frame.peak_left, 0.0);
        assert_eq!(frame.peak_right, 0.0);
    }

    #[test]
    fn sine_wave_peaks_in_expected_frequency_band() {
        let mut tap = SpectrumTap::new();
        let rate = 48_000_u32;
        let mut buf = Vec::with_capacity(FFT_SIZE * 2);
        for n in 0..FFT_SIZE {
            let sample = ((2.0 * PI * 1000.0 * (n as f64) / (rate as f64)).sin()
                * 1_600_000_000.0) as i32;
            buf.push(sample);
            buf.push(sample);
        }
        tap.observe_interleaved_i32(&buf, rate);
        let frame = tap.shared_handle().lock().expect("lock").clone();
        let max_idx = frame
            .bands
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .map(|(i, _)| i)
            .expect("band");
        assert!(frame.bands[max_idx] > 0.4);
        assert!((42..=58).contains(&max_idx), "unexpected peak band {max_idx}");
    }
}
