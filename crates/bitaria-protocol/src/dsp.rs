use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PeqFilterType {
    Peaking,
    LowShelf,
    HighShelf,
    LowPass,
    HighPass,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PeqBand {
    pub enabled: bool,
    pub filter_type: PeqFilterType,
    pub freq_hz: f64,
    pub gain_db: f64,
    pub q: f64,
}

impl PeqBand {
    pub fn sanitized(&self) -> Self {
        Self {
            enabled: self.enabled,
            filter_type: self.filter_type,
            freq_hz: sanitize_f64(self.freq_hz, 1_000.0, 20.0, 22_000.0),
            gain_db: sanitize_f64(self.gain_db, 0.0, -24.0, 24.0),
            q: sanitize_f64(self.q, 1.41, 0.1, 20.0),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum CrossfeedMode {
    #[default]
    Off,
    Default,
    ChuMoy,
    JanMeier,
}

impl CrossfeedMode {
    pub fn label(self) -> &'static str {
        match self {
            Self::Off => "关闭",
            Self::Default => "BS2B 标准 (700 Hz)",
            Self::ChuMoy => "BS2B Chu Moy",
            Self::JanMeier => "BS2B Jan Meier",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct DspConfig {
    pub enabled: bool,
    pub active_preset_id: Option<String>,
    pub preamp_db: f64,
    pub headroom_db: f64,
    pub balance: f64,
    pub limiter_enabled: bool,
    pub dither_enabled: bool,
    pub peq_enabled: bool,
    pub peq_bands: Vec<PeqBand>,
    pub crossfeed_mode: CrossfeedMode,
}

impl Default for DspConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            active_preset_id: Some("flat".to_string()),
            preamp_db: 0.0,
            headroom_db: -3.0,
            balance: 0.0,
            limiter_enabled: true,
            dither_enabled: true,
            peq_enabled: true,
            peq_bands: default_10band_peq(),
            crossfeed_mode: CrossfeedMode::Off,
        }
    }
}

impl DspConfig {
    pub fn sanitized(&self) -> Self {
        let peq_bands = if self.peq_bands.is_empty() {
            default_10band_peq()
        } else {
            self.peq_bands
                .iter()
                .take(32)
                .map(PeqBand::sanitized)
                .collect()
        };
        Self {
            enabled: self.enabled,
            active_preset_id: self.active_preset_id.clone(),
            preamp_db: sanitize_f64(self.preamp_db, 0.0, -24.0, 12.0),
            headroom_db: sanitize_f64(self.headroom_db, -3.0, -12.0, 0.0),
            balance: sanitize_f64(self.balance, 0.0, -1.0, 1.0),
            limiter_enabled: self.limiter_enabled,
            dither_enabled: self.dither_enabled,
            peq_enabled: self.peq_enabled,
            peq_bands,
            crossfeed_mode: self.crossfeed_mode,
        }
    }

    pub fn is_effectively_active(&self) -> bool {
        if !self.enabled {
            return false;
        }
        let has_gain = self.preamp_db.abs() > 1e-4 || self.headroom_db.abs() > 1e-4;
        let has_balance = self.balance.abs() > 1e-4;
        let has_peq = self.peq_enabled
            && self.peq_bands.iter().any(|b| {
                b.enabled
                    && (matches!(
                        b.filter_type,
                        PeqFilterType::LowPass | PeqFilterType::HighPass
                    ) || b.gain_db.abs() > 1e-4)
            });
        let has_crossfeed = self.crossfeed_mode != CrossfeedMode::Off;
        has_gain || has_balance || has_peq || has_crossfeed
    }

    pub fn signal_summary(&self) -> DspSignalSummary {
        if !self.is_effectively_active() {
            return DspSignalSummary::default();
        }
        let mut nodes = Vec::new();
        let total_gain = self.preamp_db + self.headroom_db;
        if total_gain.abs() > 1e-4 {
            nodes.push(format!("增益/余量 {:+.1} dB", total_gain));
        }
        if self.peq_enabled {
            let active_count = self
                .peq_bands
                .iter()
                .filter(|b| {
                    b.enabled
                        && (matches!(
                            b.filter_type,
                            PeqFilterType::LowPass | PeqFilterType::HighPass
                        ) || b.gain_db.abs() > 1e-4)
                })
                .count();
            if active_count > 0 {
                nodes.push(format!("64-bit PEQ ({active_count} 段)"));
            }
        }
        if self.crossfeed_mode != CrossfeedMode::Off {
            nodes.push(self.crossfeed_mode.label().to_string());
        }
        if self.balance.abs() > 1e-4 {
            let pct = (self.balance.abs() * 100.0).round() as i32;
            let side = if self.balance < 0.0 { "L" } else { "R" };
            nodes.push(format!("声道平衡 {side}{pct}%"));
        }
        if self.limiter_enabled {
            nodes.push("防削波限幅".to_string());
        }
        if self.dither_enabled {
            nodes.push("TPDF 抖动".to_string());
        }
        DspSignalSummary {
            active: true,
            internal_precision_bits: 64,
            active_nodes: nodes,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct DspSignalSummary {
    pub active: bool,
    pub internal_precision_bits: u8,
    pub active_nodes: Vec<String>,
}

impl Default for DspSignalSummary {
    fn default() -> Self {
        Self {
            active: false,
            internal_precision_bits: 64,
            active_nodes: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DspPreset {
    pub id: String,
    pub name: String,
    pub category: String,
    pub builtin: bool,
    pub config: DspConfig,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AutoEqImportResult {
    pub preamp_db: f64,
    pub bands: Vec<PeqBand>,
    pub skipped_lines: usize,
}

pub fn default_10band_peq() -> Vec<PeqBand> {
    const FREQS: [f64; 10] = [
        31.0, 62.0, 125.0, 250.0, 500.0, 1_000.0, 2_000.0, 4_000.0, 8_000.0, 16_000.0,
    ];
    FREQS
        .into_iter()
        .map(|freq_hz| PeqBand {
            enabled: true,
            filter_type: PeqFilterType::Peaking,
            freq_hz,
            gain_db: 0.0,
            q: 1.41,
        })
        .collect()
}

fn sanitize_f64(value: f64, fallback: f64, min: f64, max: f64) -> f64 {
    if value.is_finite() {
        value.clamp(min, max)
    } else {
        fallback
    }
}
