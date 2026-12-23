use bitaria_protocol::{AutoEqImportResult, PeqBand, PeqFilterType};

pub fn parse_autoeq_text(input: &str) -> Result<AutoEqImportResult, String> {
    let mut preamp_db = 0.0;
    let mut bands = Vec::new();
    let mut skipped_lines = 0usize;

    for raw_line in input.lines() {
        let line = raw_line.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        if let Some(rest) = strip_prefix_ci(line, "preamp:") {
            if let Some(val) = parse_first_f64(rest) {
                preamp_db = val.clamp(-24.0, 12.0);
            } else {
                skipped_lines += 1;
            }
            continue;
        }
        if let Some(rest) = strip_prefix_ci(line, "filter") {
            let after_colon = match rest.split_once(':') {
                Some((_, rhs)) => rhs.trim(),
                None => {
                    skipped_lines += 1;
                    continue;
                }
            };
            if let Some(band) = parse_filter_rhs(after_colon) {
                bands.push(band.sanitized());
            } else {
                skipped_lines += 1;
            }
            continue;
        }
        skipped_lines += 1;
    }

    if bands.is_empty() {
        return Err("未解析到有效的 EqualizerAPO / AutoEQ 滤波器行".to_string());
    }

    Ok(AutoEqImportResult {
        preamp_db,
        bands,
        skipped_lines,
    })
}

fn parse_filter_rhs(rhs: &str) -> Option<PeqBand> {
    let tokens: Vec<&str> = rhs.split_whitespace().collect();
    if tokens.len() < 4 {
        return None;
    }
    let enabled = match tokens[0].to_ascii_uppercase().as_str() {
        "ON" => true,
        "OFF" => false,
        _ => return None,
    };
    let filter_type = match tokens[1].to_ascii_uppercase().as_str() {
        "PK" | "PEQ" => PeqFilterType::Peaking,
        "LSC" | "LS" => PeqFilterType::LowShelf,
        "HSC" | "HS" => PeqFilterType::HighShelf,
        "LP" | "LPQ" => PeqFilterType::LowPass,
        "HP" | "HPQ" => PeqFilterType::HighPass,
        _ => return None,
    };

    let mut freq_hz: Option<f64> = None;
    let mut gain_db: f64 = 0.0;
    let mut q: f64 = 1.41;

    let mut idx = 2;
    while idx < tokens.len() {
        match tokens[idx].to_ascii_uppercase().as_str() {
            "FC" => {
                if let Some(val) = tokens.get(idx + 1).and_then(|s| s.parse::<f64>().ok()) {
                    freq_hz = Some(val);
                    idx += 2;
                    continue;
                }
            }
            "GAIN" => {
                if let Some(val) = tokens.get(idx + 1).and_then(|s| s.parse::<f64>().ok()) {
                    gain_db = val;
                    idx += 2;
                    continue;
                }
            }
            "Q" => {
                if let Some(val) = tokens.get(idx + 1).and_then(|s| s.parse::<f64>().ok()) {
                    q = val;
                    idx += 2;
                    continue;
                }
            }
            _ => {}
        }
        idx += 1;
    }

    Some(PeqBand {
        enabled,
        filter_type,
        freq_hz: freq_hz?,
        gain_db,
        q,
    })
}

fn strip_prefix_ci<'a>(s: &'a str, prefix: &str) -> Option<&'a str> {
    if s.len() < prefix.len() {
        return None;
    }
    let head = s.get(..prefix.len())?;
    if head.eq_ignore_ascii_case(prefix) {
        Some(&s[prefix.len()..])
    } else {
        None
    }
}

fn parse_first_f64(s: &str) -> Option<f64> {
    s.split_whitespace().next()?.parse::<f64>().ok()
}
