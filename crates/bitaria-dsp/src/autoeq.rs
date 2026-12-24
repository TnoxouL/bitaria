use bitaria_protocol::{AutoEqHeadphoneEntry, AutoEqImportResult, PeqBand, PeqFilterType};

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

pub fn parse_autoeq_index(markdown: &str) -> Vec<AutoEqHeadphoneEntry> {
    let mut out = Vec::new();
    for line in markdown.lines() {
        let trimmed = line.trim();
        let Some(rest) = trimmed.strip_prefix("- [") else {
            continue;
        };
        let Some((name, after_name)) = rest.split_once("](") else {
            continue;
        };
        let Some((raw_path, after_path)) = after_name.split_once(')') else {
            continue;
        };
        let rel_path = raw_path.trim_start_matches("./").trim().to_string();
        if name.trim().is_empty() || rel_path.is_empty() {
            continue;
        }
        let source = after_path
            .trim()
            .strip_prefix("by ")
            .unwrap_or(after_path.trim())
            .trim()
            .to_string();
        out.push(AutoEqHeadphoneEntry {
            name: name.trim().to_string(),
            source,
            rel_path,
        });
    }
    out
}

pub fn search_autoeq_entries(
    entries: &[AutoEqHeadphoneEntry],
    query: &str,
    limit: usize,
) -> Vec<AutoEqHeadphoneEntry> {
    let tokens: Vec<String> = query
        .split_whitespace()
        .map(|s| s.to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    if tokens.is_empty() {
        return entries
            .iter()
            .filter(|e| {
                let s = e.source.to_ascii_lowercase();
                s.contains("oratory1990") || s.contains("crinacle")
            })
            .take(limit)
            .cloned()
            .collect();
    }

    let mut scored: Vec<(i32, &AutoEqHeadphoneEntry)> = Vec::new();
    for entry in entries {
        let name_l = entry.name.to_ascii_lowercase();
        let src_l = entry.source.to_ascii_lowercase();
        let combined = format!("{name_l} {src_l}");
        if !tokens.iter().all(|t| combined.contains(t.as_str())) {
            continue;
        }
        let mut score = 0;
        if name_l == query.trim().to_ascii_lowercase() {
            score += 100;
        } else if name_l.starts_with(tokens[0].as_str()) {
            score += 40;
        }
        if src_l.contains("oratory1990") {
            score += 25;
        } else if src_l.contains("crinacle") {
            score += 18;
        } else if src_l.contains("rtings") {
            score += 10;
        }
        scored.push((score, entry));
    }

    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.name.cmp(&b.1.name)));
    scored
        .into_iter()
        .take(limit)
        .map(|(_, e)| e.clone())
        .collect()
}

pub fn build_autoeq_profile_url(base_url: &str, rel_path: &str) -> Result<String, String> {
    let clean_rel = rel_path.trim().trim_start_matches("./").trim_matches('/');
    if clean_rel.is_empty() || clean_rel.contains("..") {
        return Err("无效的 AutoEQ 路径".to_string());
    }
    let folder = clean_rel
        .rsplit('/')
        .next()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "无法解析 AutoEQ 型号目录".to_string())?;
    let base = base_url.trim_end_matches('/');
    Ok(format!(
        "{base}/results/{clean_rel}/{folder}%20ParametricEQ.txt"
    ))
}
