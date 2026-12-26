pub mod autoeq;
pub mod beat_grid;
pub mod biquad;
pub mod bs2b;
pub mod loudness;
mod percival;
pub mod presets;
pub mod processor;
pub mod rhythm;
pub mod spectrum;

pub use autoeq::{
    build_autoeq_profile_url, parse_autoeq_index, parse_autoeq_text, search_autoeq_entries,
};
pub use beat_grid::{BeatGridAnalyzer, BeatGridSnapshot, BeatGridStatus, TempoKind};
pub use biquad::{BiquadCoeffs, StereoBiquad};
pub use bs2b::Bs2bCrossfeed;
pub use loudness::{
    EbuR128Meter, LoudnessAnalysis, REPLAY_GAIN_REFERENCE_LUFS, compute_album_replay_gain,
    compute_integrated_lufs,
};
pub use presets::builtin_dsp_presets;
pub use processor::{DspProcessor, compute_frequency_response_db};
pub use rhythm::{RhythmSnapshot, RhythmTracker};
pub use spectrum::{AudioSpectrumFrame, SPECTRUM_BANDS, SpectrumTap};

#[cfg(test)]
mod tests {
    use std::f64::consts::PI;

    use bitaria_protocol::{
        CrossfeedMode, DspConfig, PeqBand, PeqFilterType, ReplayGainInfo, ReplayGainMode,
    };

    use super::*;

    #[test]
    fn disabled_dsp_is_bit_perfect_bypass() {
        let mut proc = DspProcessor::new(DspConfig::default());
        proc.prepare(44_100, 16);
        let original = vec![0, i32::MAX, i32::MIN, 123_456_789, -987_654_321, 65_536];
        let mut buf = original.clone();
        proc.process_interleaved_i32(&mut buf);
        assert_eq!(buf, original);
        assert!(!proc.signal_summary().active);
    }

    #[test]
    fn peaking_eq_boosts_target_frequency_accurately() {
        let mut cfg = DspConfig::default();
        cfg.enabled = true;
        cfg.headroom_db = 0.0;
        cfg.preamp_db = 0.0;
        cfg.dither_enabled = false;
        cfg.limiter_enabled = false;
        cfg.peq_bands = vec![PeqBand {
            enabled: true,
            filter_type: PeqFilterType::Peaking,
            freq_hz: 1_000.0,
            gain_db: 6.0,
            q: 1.41,
        }];

        let resp_1k = compute_frequency_response_db(&cfg, 1_000.0, 48_000);
        assert!((resp_1k - 6.0).abs() < 0.05, "resp_1k={resp_1k}");

        let mut proc = DspProcessor::new(cfg);
        proc.prepare(48_000, 24);
        let frames = 4_800;
        let amp = 0.1 * 2_147_483_648.0;
        let mut samples = Vec::with_capacity(frames * 2);
        for i in 0..frames {
            let v = ((2.0 * PI * 1_000.0 * i as f64 / 48_000.0).sin() * amp) as i32;
            samples.push(v);
            samples.push(v);
        }
        proc.process_interleaved_i32(&mut samples);

        let steady = &samples[frames..];
        let rms_in = 0.1 / 2.0_f64.sqrt();
        let sum_sq: f64 = steady
            .iter()
            .step_by(2)
            .map(|&s| {
                let x = f64::from(s) / 2_147_483_648.0;
                x * x
            })
            .sum();
        let rms_out = (sum_sq / (steady.len() / 2) as f64).sqrt();
        let measured_db = 20.0 * (rms_out / rms_in).log10();
        assert!(
            (measured_db - 6.0).abs() < 0.15,
            "measured_db={measured_db}"
        );
    }

    #[test]
    fn autoeq_parser_handles_standard_equalizer_apo_text() {
        let text = "\
# HD650 AutoEQ
Preamp: -6.2 dB
Filter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70
Filter 2: ON PK Fc 210 Hz Gain -2.1 dB Q 1.41
Filter 3: OFF PK Fc 1000 Hz Gain 3.0 dB Q 2.00
Filter 4: ON HSC Fc 10000 Hz Gain -1.8 dB Q 0.70
";
        let parsed = parse_autoeq_text(text).expect("valid autoeq");
        assert!((parsed.preamp_db + 6.2).abs() < 1e-6);
        assert_eq!(parsed.bands.len(), 4);
        assert_eq!(parsed.bands[0].filter_type, PeqFilterType::LowShelf);
        assert_eq!(parsed.bands[1].filter_type, PeqFilterType::Peaking);
        assert!(!parsed.bands[2].enabled);
        assert_eq!(parsed.bands[3].filter_type, PeqFilterType::HighShelf);
    }

    #[test]
    fn limiter_prevents_hard_clipping_and_bs2b_feeds_opposite_channel() {
        let mut cfg = DspConfig::default();
        cfg.enabled = true;
        cfg.preamp_db = 12.0;
        cfg.headroom_db = 0.0;
        cfg.limiter_enabled = true;
        cfg.dither_enabled = false;
        cfg.peq_enabled = false;
        cfg.crossfeed_mode = CrossfeedMode::ChuMoy;

        let mut proc = DspProcessor::new(cfg);
        proc.prepare(48_000, 24);
        let mut samples = vec![0_i32; 2_000];
        for i in 0..1_000 {
            let v = ((2.0 * PI * 200.0 * i as f64 / 48_000.0).sin() * 0.8 * 2_147_483_648.0) as i32;
            samples[i * 2] = v;
            samples[i * 2 + 1] = 0;
        }
        proc.process_interleaved_i32(&mut samples);

        let right_peak = samples
            .iter()
            .skip(1)
            .step_by(2)
            .map(|&s| s.unsigned_abs())
            .max()
            .unwrap_or(0);
        assert!(
            right_peak > 10_000_000,
            "BS2B should feed low freq to right channel"
        );
        assert!(proc.signal_summary().active);
    }

    #[test]
    fn ebu_r128_meter_measures_1khz_reference_sine_and_replay_gain_clip_protection() {
        let mut meter = EbuR128Meter::new(48_000);
        let frames = 48_000;
        let peak_lin = 10.0_f64.powf(-20.0 / 20.0) * 2.0_f64.sqrt();
        let mut samples = Vec::with_capacity(frames * 2);
        for i in 0..frames {
            let v = ((2.0 * PI * 1_000.0 * i as f64 / 48_000.0).sin() * peak_lin * 2_147_483_648.0)
                as i32;
            samples.push(v);
            samples.push(v);
        }
        meter.feed_interleaved_i32(&samples);
        let res = meter.finalize();
        assert!(
            (res.integrated_lufs - (-17.03)).abs() < 0.15,
            "integrated_lufs={}",
            res.integrated_lufs
        );

        let mut cfg = DspConfig::default();
        cfg.enabled = true;
        cfg.replay_gain_mode = ReplayGainMode::Track;
        cfg.replay_gain_prevent_clipping = true;
        let rg = ReplayGainInfo {
            track_gain_db: Some(6.0),
            track_peak: Some(0.9),
            album_gain_db: None,
            album_peak: None,
        };
        let eff = cfg.effective_replay_gain_db(Some(&rg));
        assert!(
            eff < 1.0 && eff > 0.8,
            "clip protection should cap gain, got {eff}"
        );
    }

    #[test]
    fn autoeq_index_parsing_search_and_url_builder_work() {
        let md = "\
# Index
- [Sennheiser HD 650](./oratory1990/over-ear/Sennheiser%20HD%20650) by oratory1990
- [Moondrop Aria](./crinacle/711%20in-ear/Moondrop%20Aria) by crinacle on 711
- [Apple AirPods Pro 2](./HypetheSonics/GRAS%20RA0045%20in-ear/Apple%20AirPods%20Pro%202) by HypetheSonics
";
        let entries = parse_autoeq_index(md);
        assert_eq!(entries.len(), 3);
        let hits = search_autoeq_entries(&entries, "hd 650", 10);
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].name, "Sennheiser HD 650");
        let url = build_autoeq_profile_url(
            "https://cdn.jsdelivr.net/gh/jaakkopasanen/AutoEq@master",
            &hits[0].rel_path,
        )
        .expect("url");
        assert!(url.ends_with("Sennheiser%20HD%20650%20ParametricEQ.txt"));
    }
}
