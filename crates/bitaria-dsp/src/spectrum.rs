use std::f64::consts::PI;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

pub const SPECTRUM_BANDS: usize = 32;
const FFT_SIZE: usize = 256;
const INV_Q31_SCALE: f64 = 1.0 / 2_147_483_648.0;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AudioSpectrumFrame {
    pub bands: Vec<f32>,
    pub peak_left: f32,
    pub peak_right: f32,
    pub active: bool,
}

impl Default for AudioSpectrumFrame {
    fn default() -> Self {
        Self {
            bands: vec![0.0; SPECTRUM_BANDS],
            peak_left: 0.0,
            peak_right: 0.0,
            active: false,
        }
    }
}

pub struct SpectrumTap {
    ring: [f64; FFT_SIZE],
    write_pos: usize,
    filled: usize,
    smoothed: [f32; SPECTRUM_BANDS],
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
        if let Ok(mut guard) = self.shared.try_lock() {
            *guard = AudioSpectrumFrame::default();
        }
    }

    pub fn observe_interleaved_i32(&mut self, samples: &[i32], sample_rate_hz: u32) {
        if samples.len() < 2 {
            return;
        }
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
        for i in 0..FFT_SIZE {
            let idx = (self.write_pos + i) & (FFT_SIZE - 1);
            let win = 0.5 * (1.0 - (2.0 * PI * (i as f64) / ((FFT_SIZE - 1) as f64)).cos());
            re[i] = self.ring[idx] * win;
        }
        fft_radix2(&mut re, &mut im);

        let nyquist = (sample_rate_hz.max(8_000) as f64) * 0.5;
        let bin_hz = (sample_rate_hz.max(8_000) as f64) / (FFT_SIZE as f64);
        let min_hz = 40.0_f64.min(nyquist * 0.5);
        let max_hz = 16_000.0_f64.min(nyquist * 0.95).max(min_hz * 2.0);
        let ratio = max_hz / min_hz;
        let half = FFT_SIZE / 2;

        for b in 0..SPECTRUM_BANDS {
            let t0 = (b as f64) / (SPECTRUM_BANDS as f64);
            let t1 = ((b + 1) as f64) / (SPECTRUM_BANDS as f64);
            let f0 = min_hz * ratio.powf(t0);
            let f1 = min_hz * ratio.powf(t1);
            let i0 = ((f0 / bin_hz).floor() as usize).clamp(1, half - 1);
            let i1 = ((f1 / bin_hz).ceil() as usize).clamp(i0 + 1, half);
            let mut sum_sq = 0.0_f64;
            let count = (i1 - i0).max(1) as f64;
            for k in i0..i1 {
                let mag = (re[k] * re[k] + im[k] * im[k]).sqrt() / (half as f64);
                sum_sq += mag * mag;
            }
            let rms = (sum_sq / count).sqrt();
            let db = 20.0 * (rms + 1e-6).log10();
            let norm = ((db + 64.0) / 56.0).clamp(0.0, 1.0) as f32;
            let prev = self.smoothed[b];
            self.smoothed[b] = if norm > prev {
                prev * 0.35 + norm * 0.65
            } else {
                prev * 0.72 + norm * 0.28
            };
        }

        if let Ok(mut guard) = self.shared.try_lock() {
            guard.bands.copy_from_slice(&self.smoothed);
            guard.peak_left = peak_l.clamp(0.0, 1.0) as f32;
            guard.peak_right = peak_r.clamp(0.0, 1.0) as f32;
            guard.active = true;
        }
    }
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
        let silent = vec![0_i32; 1024];
        tap.observe_interleaved_i32(&silent, 48_000);
        let frame = tap.shared_handle().lock().expect("lock").clone();
        assert!(frame.active);
        assert!(frame.bands.iter().all(|&v| v < 0.01));
        assert_eq!(frame.peak_left, 0.0);
        assert_eq!(frame.peak_right, 0.0);
    }

    #[test]
    fn sine_wave_peaks_in_expected_frequency_band() {
        let mut tap = SpectrumTap::new();
        let rate = 48_000_u32;
        let mut buf = Vec::with_capacity(1024);
        for n in 0..512 {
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
        assert!((14..=19).contains(&max_idx), "unexpected peak band {max_idx}");
    }
}
