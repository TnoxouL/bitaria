use bitaria_protocol::{CrossfeedMode, DspConfig, DspPreset, PeqBand, PeqFilterType};

pub fn builtin_dsp_presets() -> Vec<DspPreset> {
    vec![
        DspPreset {
            id: "flat".to_string(),
            name: "原声平直 (Flat)".to_string(),
            category: "标准".to_string(),
            builtin: true,
            config: DspConfig {
                enabled: true,
                active_preset_id: Some("flat".to_string()),
                preamp_db: 0.0,
                headroom_db: 0.0,
                balance: 0.0,
                limiter_enabled: true,
                dither_enabled: true,
                peq_enabled: true,
                peq_bands: make_10band([0.0; 10]),
                crossfeed_mode: CrossfeedMode::Off,
                ..DspConfig::default()
            },
        },
        DspPreset {
            id: "harman-2019".to_string(),
            name: "哈曼曲线微调 (Harman)".to_string(),
            category: "耳机调音".to_string(),
            builtin: true,
            config: DspConfig {
                enabled: true,
                active_preset_id: Some("harman-2019".to_string()),
                preamp_db: -2.0,
                headroom_db: -3.0,
                balance: 0.0,
                limiter_enabled: true,
                dither_enabled: true,
                peq_enabled: true,
                peq_bands: make_10band([2.5, 3.2, 1.5, -0.5, 0.0, 0.5, 1.8, 2.2, 0.5, -0.5]),
                crossfeed_mode: CrossfeedMode::Off,
                ..DspConfig::default()
            },
        },
        DspPreset {
            id: "vocal-clarity".to_string(),
            name: "清澈人声 (Vocal)".to_string(),
            category: "风格".to_string(),
            builtin: true,
            config: DspConfig {
                enabled: true,
                active_preset_id: Some("vocal-clarity".to_string()),
                preamp_db: -1.5,
                headroom_db: -2.0,
                balance: 0.0,
                limiter_enabled: true,
                dither_enabled: true,
                peq_enabled: true,
                peq_bands: make_10band([-1.0, -0.5, 0.0, 1.2, 2.4, 2.8, 2.2, 1.0, 0.5, 0.0]),
                crossfeed_mode: CrossfeedMode::Off,
                ..DspConfig::default()
            },
        },
        DspPreset {
            id: "bass-punch".to_string(),
            name: "低频弹性增强 (Sub-Bass)".to_string(),
            category: "风格".to_string(),
            builtin: true,
            config: DspConfig {
                enabled: true,
                active_preset_id: Some("bass-punch".to_string()),
                preamp_db: -3.5,
                headroom_db: -3.0,
                balance: 0.0,
                limiter_enabled: true,
                dither_enabled: true,
                peq_enabled: true,
                peq_bands: make_10band([4.5, 4.0, 2.2, 0.5, -0.5, 0.0, 0.5, 1.0, 0.8, 0.5]),
                crossfeed_mode: CrossfeedMode::Off,
                ..DspConfig::default()
            },
        },
        DspPreset {
            id: "headphone-soundstage".to_string(),
            name: "久听自然声场 (BS2B)".to_string(),
            category: "耳机调音".to_string(),
            builtin: true,
            config: DspConfig {
                enabled: true,
                active_preset_id: Some("headphone-soundstage".to_string()),
                preamp_db: 0.0,
                headroom_db: -2.0,
                balance: 0.0,
                limiter_enabled: true,
                dither_enabled: true,
                peq_enabled: false,
                peq_bands: make_10band([0.0; 10]),
                crossfeed_mode: CrossfeedMode::ChuMoy,
                ..DspConfig::default()
            },
        },
        DspPreset {
            id: "classical-air".to_string(),
            name: "古典厅堂空气感 (Classical)".to_string(),
            category: "风格".to_string(),
            builtin: true,
            config: DspConfig {
                enabled: true,
                active_preset_id: Some("classical-air".to_string()),
                preamp_db: -1.5,
                headroom_db: -2.0,
                balance: 0.0,
                limiter_enabled: true,
                dither_enabled: true,
                peq_enabled: true,
                peq_bands: make_10band([1.2, 0.8, 0.2, 0.0, 0.0, 0.4, 0.8, 1.5, 2.2, 2.6]),
                crossfeed_mode: CrossfeedMode::Default,
                ..DspConfig::default()
            },
        },
    ]
}

fn make_10band(gains: [f64; 10]) -> Vec<PeqBand> {
    const FREQS: [f64; 10] = [
        31.0, 62.0, 125.0, 250.0, 500.0, 1_000.0, 2_000.0, 4_000.0, 8_000.0, 16_000.0,
    ];
    FREQS
        .into_iter()
        .zip(gains)
        .map(|(freq_hz, gain_db)| PeqBand {
            enabled: true,
            filter_type: PeqFilterType::Peaking,
            freq_hz,
            gain_db,
            q: 1.41,
        })
        .collect()
}
