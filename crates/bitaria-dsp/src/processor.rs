use std::sync::{Arc, Mutex};

use bitaria_protocol::{DspConfig, DspSignalSummary, PeqBand, PeqFilterType, ReplayGainInfo};

use crate::biquad::{BiquadCoeffs, StereoBiquad};
use crate::bs2b::Bs2bCrossfeed;
use crate::spectrum::{AudioSpectrumFrame, SpectrumTap};

const Q31_SCALE: f64 = 2_147_483_648.0;
const INV_Q31_SCALE: f64 = 1.0 / Q31_SCALE;
const LIMITER_KNEE: f64 = 0.944_060_876_285_923_4;

pub struct DspProcessor {
    config: DspConfig,
    track_replay_gain: Option<ReplayGainInfo>,
    sample_rate_hz: u32,
    target_bits: u16,
    active: bool,
    gain_linear: f64,
    left_gain: f64,
    right_gain: f64,
    biquads: Vec<StereoBiquad>,
    bass_shelf: StereoBiquad,
    treble_shelf: StereoBiquad,
    apply_bass: bool,
    apply_treble: bool,
    stereo_width: f64,
    mono_downmix: bool,
    crossfeed: Bs2bCrossfeed,
    rng_state: u64,
    spectrum: SpectrumTap,
}

impl DspProcessor {
    pub fn new(config: DspConfig) -> Self {
        let sanitized = config.sanitized();
        let mut proc = Self {
            active: sanitized.is_effectively_active(),
            crossfeed: Bs2bCrossfeed::new(sanitized.crossfeed_mode, 48_000),
            spectrum: SpectrumTap::new(),
            config: sanitized,
            track_replay_gain: None,
            sample_rate_hz: 48_000,
            target_bits: 24,
            gain_linear: 1.0,
            left_gain: 1.0,
            right_gain: 1.0,
            biquads: Vec::new(),
            bass_shelf: StereoBiquad::new(BiquadCoeffs::identity()),
            treble_shelf: StereoBiquad::new(BiquadCoeffs::identity()),
            apply_bass: false,
            apply_treble: false,
            stereo_width: 1.0,
            mono_downmix: false,
            rng_state: 0x9E37_79B9_7F4A_7C15,
        };
        proc.rebuild_params(true);
        proc
    }

    pub fn config(&self) -> &DspConfig {
        &self.config
    }

    pub fn spectrum_handle(&self) -> Arc<Mutex<AudioSpectrumFrame>> {
        self.spectrum.shared_handle()
    }

    pub fn signal_summary(&self) -> DspSignalSummary {
        self.config
            .signal_summary_for(self.track_replay_gain.as_ref())
    }

    pub fn set_track_replay_gain(&mut self, info: Option<ReplayGainInfo>) {
        self.track_replay_gain = info;
        self.rebuild_params(false);
    }

    pub fn prepare(&mut self, sample_rate_hz: u32, target_bits: u16) {
        let rate = sample_rate_hz.max(8_000);
        let bits = target_bits.clamp(16, 32);
        let rate_changed = self.sample_rate_hz != rate;
        self.sample_rate_hz = rate;
        self.target_bits = bits;
        self.rebuild_params(rate_changed);
    }

    pub fn update_config(&mut self, next: DspConfig) {
        let sanitized = next.sanitized();
        let topology_changed = sanitized.enabled != self.config.enabled
            || sanitized.peq_bands.len() != self.config.peq_bands.len()
            || sanitized.crossfeed_mode != self.config.crossfeed_mode;
        self.config = sanitized;
        self.rebuild_params(topology_changed);
    }

    pub fn reset_state(&mut self) {
        for bq in &mut self.biquads {
            bq.reset();
        }
        self.bass_shelf.reset();
        self.treble_shelf.reset();
        self.crossfeed.reset();
        self.spectrum.reset();
    }

    pub fn process_interleaved_i32(&mut self, samples: &mut [i32]) {
        if samples.len() < 2 {
            return;
        }
        if !self.active {
            self.spectrum
                .observe_interleaved_i32(samples, self.sample_rate_hz);
            return;
        }
        let apply_peq = self.config.peq_enabled && !self.biquads.is_empty();
        let apply_limiter = self.config.limiter_enabled;
        let dither_lsb = if self.config.dither_enabled && self.target_bits < 32 {
            Some(1.0 / (1_u64 << (self.target_bits - 1)) as f64)
        } else {
            None
        };
        let quant_shift = if self.target_bits <= 16 {
            16
        } else if self.target_bits <= 24 {
            8
        } else {
            0
        };

        for frame in samples.chunks_exact_mut(2) {
            let mut l = f64::from(frame[0]) * INV_Q31_SCALE * self.gain_linear;
            let mut r = f64::from(frame[1]) * INV_Q31_SCALE * self.gain_linear;

            if apply_peq {
                for bq in &mut self.biquads {
                    (l, r) = bq.process_frame(l, r);
                }
            }

            if self.apply_bass {
                (l, r) = self.bass_shelf.process_frame(l, r);
            }
            if self.apply_treble {
                (l, r) = self.treble_shelf.process_frame(l, r);
            }

            if self.mono_downmix {
                let m = 0.5 * (l + r);
                l = m;
                r = m;
            } else if (self.stereo_width - 1.0).abs() > 1e-4 {
                let mid = 0.5 * (l + r);
                let side = 0.5 * (l - r) * self.stereo_width;
                l = mid + side;
                r = mid - side;
            }

            (l, r) = self.crossfeed.process_frame(l, r);
            l *= self.left_gain;
            r *= self.right_gain;

            if apply_limiter {
                l = soft_limit(l);
                r = soft_limit(r);
            }

            if let Some(lsb) = dither_lsb {
                l += self.next_tpdf() * lsb;
                r += self.next_tpdf() * lsb;
            }

            frame[0] = quantize_q31(l, quant_shift);
            frame[1] = quantize_q31(r, quant_shift);
        }
        self.spectrum
            .observe_interleaved_i32(samples, self.sample_rate_hz);
    }

    fn rebuild_params(&mut self, reset_delay_lines: bool) {
        self.active = self
            .config
            .is_effectively_active_for(self.track_replay_gain.as_ref());
        let rg_db = self
            .config
            .effective_replay_gain_db(self.track_replay_gain.as_ref());
        let total_db = self.config.preamp_db + self.config.headroom_db + rg_db;
        self.gain_linear = 10.0_f64.powf(total_db / 20.0);

        let bal = self.config.balance.clamp(-1.0, 1.0);
        self.left_gain = if bal > 0.0 { 1.0 - bal } else { 1.0 };
        self.right_gain = if bal < 0.0 { 1.0 + bal } else { 1.0 };

        let band_count = self.config.peq_bands.len();
        if self.biquads.len() != band_count || reset_delay_lines {
            self.biquads = self
                .config
                .peq_bands
                .iter()
                .map(|band| StereoBiquad::new(BiquadCoeffs::from_band(band, self.sample_rate_hz)))
                .collect();
        } else {
            for (bq, band) in self.biquads.iter_mut().zip(&self.config.peq_bands) {
                bq.update_coeffs(BiquadCoeffs::from_band(band, self.sample_rate_hz));
            }
        }

        self.apply_bass = self.config.bass_boost_db.abs() > 1e-4;
        self.apply_treble = self.config.treble_boost_db.abs() > 1e-4;
        let bass_band = PeqBand {
            enabled: self.apply_bass,
            filter_type: PeqFilterType::LowShelf,
            freq_hz: 100.0,
            gain_db: self.config.bass_boost_db,
            q: 0.707,
        };
        let treble_band = PeqBand {
            enabled: self.apply_treble,
            filter_type: PeqFilterType::HighShelf,
            freq_hz: 8_000.0,
            gain_db: self.config.treble_boost_db,
            q: 0.707,
        };
        self.bass_shelf
            .update_coeffs(BiquadCoeffs::from_band(&bass_band, self.sample_rate_hz));
        self.treble_shelf
            .update_coeffs(BiquadCoeffs::from_band(&treble_band, self.sample_rate_hz));
        if reset_delay_lines {
            self.bass_shelf.reset();
            self.treble_shelf.reset();
        }
        self.stereo_width = self.config.stereo_width.clamp(0.0, 2.0);
        self.mono_downmix = self.config.mono_downmix;

        self.crossfeed
            .configure(self.config.crossfeed_mode, self.sample_rate_hz);
        if reset_delay_lines {
            self.crossfeed.reset();
        }
    }

    #[inline]
    fn next_uniform(&mut self) -> f64 {
        let mut x = self.rng_state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.rng_state = x;
        let bits = x.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 11;
        (bits as f64) * (1.0 / ((1_u64 << 53) as f64))
    }

    #[inline]
    fn next_tpdf(&mut self) -> f64 {
        self.next_uniform() - self.next_uniform()
    }
}

pub fn compute_frequency_response_db(config: &DspConfig, freq_hz: f64, sample_rate_hz: u32) -> f64 {
    if !config.enabled {
        return 0.0;
    }
    let mut total_db = config.preamp_db + config.headroom_db;
    if config.peq_enabled {
        for band in &config.peq_bands {
            if band.enabled {
                let coeffs = BiquadCoeffs::from_band(band, sample_rate_hz);
                total_db += coeffs.magnitude_db(freq_hz, sample_rate_hz);
            }
        }
    }
    total_db
}

#[inline]
fn soft_limit(sample: f64) -> f64 {
    let abs = sample.abs();
    if abs <= LIMITER_KNEE {
        return sample;
    }
    let headroom = 1.0 - LIMITER_KNEE;
    let excess = (abs - LIMITER_KNEE) / headroom;
    sample.signum() * (LIMITER_KNEE + headroom * excess.tanh())
}

#[inline]
fn quantize_q31(sample: f64, quant_shift: u32) -> i32 {
    let clamped = sample.clamp(-1.0, 1.0 - INV_Q31_SCALE);
    if quant_shift == 0 {
        return (clamped * Q31_SCALE)
            .round()
            .clamp(f64::from(i32::MIN), f64::from(i32::MAX)) as i32;
    }
    let step = (1_u64 << quant_shift) as f64;
    let scaled = (clamped * Q31_SCALE / step).round() * step;
    scaled.clamp(f64::from(i32::MIN), f64::from(i32::MAX)) as i32
}
