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
        DspPreset {
            id: "autoeq-hd650".to_string(),
            name: "Sennheiser HD 650 (AutoEQ)".to_string(),
            category: "经典耳机".to_string(),
            builtin: true,
            config: DspConfig {
                enabled: true,
                active_preset_id: Some("autoeq-hd650".to_string()),
                preamp_db: -5.5,
                headroom_db: -1.0,
                peq_enabled: true,
                peq_bands: vec![
                    band(PeqFilterType::LowShelf, 105.0, 5.2, 0.71),
                    band(PeqFilterType::Peaking, 210.0, -1.8, 1.15),
                    band(PeqFilterType::Peaking, 1_800.0, -1.2, 1.8),
                    band(PeqFilterType::Peaking, 3_400.0, -1.6, 2.4),
                    band(PeqFilterType::Peaking, 5_800.0, 2.4, 2.1),
                    band(PeqFilterType::HighShelf, 10_000.0, 1.5, 0.71),
                ],
                ..DspConfig::default()
            },
        },
        DspPreset {
            id: "autoeq-airpods-pro2".to_string(),
            name: "Apple AirPods Pro 2 (AutoEQ)".to_string(),
            category: "经典耳机".to_string(),
            builtin: true,
            config: DspConfig {
                enabled: true,
                active_preset_id: Some("autoeq-airpods-pro2".to_string()),
                preamp_db: -2.5,
                headroom_db: -1.0,
                peq_enabled: true,
                peq_bands: vec![
                    band(PeqFilterType::LowShelf, 90.0, -1.2, 0.71),
                    band(PeqFilterType::Peaking, 320.0, -1.4, 1.2),
                    band(PeqFilterType::Peaking, 1_450.0, 1.6, 1.8),
                    band(PeqFilterType::Peaking, 3_200.0, 2.1, 2.0),
                    band(PeqFilterType::Peaking, 6_400.0, -1.8, 2.5),
                    band(PeqFilterType::HighShelf, 11_000.0, 1.2, 0.71),
                ],
                ..DspConfig::default()
            },
        },
        DspPreset {
            id: "autoeq-xm5".to_string(),
            name: "Sony WH-1000XM5 (AutoEQ)".to_string(),
            category: "经典耳机".to_string(),
            builtin: true,
            config: DspConfig {
                enabled: true,
                active_preset_id: Some("autoeq-xm5".to_string()),
                preamp_db: -4.2,
                headroom_db: -1.0,
                peq_enabled: true,
                peq_bands: vec![
                    band(PeqFilterType::LowShelf, 105.0, -3.4, 0.71),
                    band(PeqFilterType::Peaking, 220.0, -3.2, 1.0),
                    band(PeqFilterType::Peaking, 1_300.0, 2.2, 1.4),
                    band(PeqFilterType::Peaking, 3_500.0, 3.8, 1.9),
                    band(PeqFilterType::Peaking, 6_500.0, -1.5, 2.2),
                    band(PeqFilterType::HighShelf, 10_000.0, 2.0, 0.71),
                ],
                ..DspConfig::default()
            },
        },
        DspPreset {
            id: "autoeq-dt990pro".to_string(),
            name: "Beyerdynamic DT 990 Pro (AutoEQ)".to_string(),
            category: "经典耳机".to_string(),
            builtin: true,
            config: DspConfig {
                enabled: true,
                active_preset_id: Some("autoeq-dt990pro".to_string()),
                preamp_db: -4.5,
                headroom_db: -1.0,
                peq_enabled: true,
                peq_bands: vec![
                    band(PeqFilterType::LowShelf, 105.0, 4.2, 0.71),
                    band(PeqFilterType::Peaking, 210.0, -2.5, 1.1),
                    band(PeqFilterType::Peaking, 4_200.0, 2.2, 2.2),
                    band(PeqFilterType::Peaking, 8_400.0, -6.2, 3.0),
                    band(PeqFilterType::HighShelf, 11_000.0, -2.0, 0.71),
                ],
                ..DspConfig::default()
            },
        },
    ]
}

fn band(filter_type: PeqFilterType, freq_hz: f64, gain_db: f64, q: f64) -> PeqBand {
    PeqBand {
        enabled: true,
        filter_type,
        freq_hz,
        gain_db,
        q,
    }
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
