use std::f64::consts::PI;

pub(crate) const TARGET_SR: f64 = 44_100.0;
pub(crate) const STFT_SIZE: usize = 1024;
pub(crate) const STFT_HOP: usize = 128;
pub(crate) const OSS_SR: f64 = TARGET_SR / (STFT_HOP as f64);
pub(crate) const OSS_HOP_SEC: f64 = (STFT_HOP as f64) / TARGET_SR;
pub(crate) const OSS_FRAME_SIZE: usize = 2048;
pub(crate) const OSS_FRAME_HOP: usize = 128;
pub(crate) const ACF_FFT_SIZE: usize = 4096;
pub(crate) const BPM_MIN: f64 = 50.0;
pub(crate) const BPM_MAX: f64 = 210.0;
pub(crate) const ACCUM_LEN: usize = 414;

const FIR_LP_7HZ: [f64; 15] = [
    0.00933978, 0.01521148, 0.03163891, 0.05607187, 0.08390299, 0.10948195, 0.12742038, 0.13386527,
    0.12742038, 0.10948195, 0.08390299, 0.05607187, 0.03163891, 0.01521148, 0.00933978,
];

pub(crate) fn apply_fir_lowpass(raw: &[f32]) -> Vec<f64> {
    let n = raw.len();
    let half = FIR_LP_7HZ.len() / 2;
    let mut out = vec![0.0_f64; n];
    for (i, slot) in out.iter_mut().enumerate() {
        let mut acc = 0.0_f64;
        for (k, &coef) in FIR_LP_7HZ.iter().enumerate() {
            let src = i + k;
            if src >= half && src - half < n {
                acc += f64::from(raw[src - half]) * coef;
            }
        }
        *slot = acc.max(0.0);
    }
    out
}

pub(crate) fn extract_percival_window_lags(oss: &[f64]) -> (Vec<usize>, Vec<(usize, f64)>) {
    let n = oss.len();
    let mut lags = Vec::new();
    let mut locals = Vec::new();
    let lag_min = (OSS_SR * 60.0 / BPM_MAX).floor() as usize;
    let lag_max = ((OSS_SR * 60.0 / BPM_MIN).ceil() as usize).min(ACCUM_LEN - 1);

    if n < OSS_FRAME_SIZE {
        if let Some(lag) = percival_window_best_lag(oss, lag_min, lag_max) {
            lags.push(lag);
            locals.push((n / 2, OSS_SR * 60.0 / (lag as f64)));
        }
        return (lags, locals);
    }

    let mut start = 0usize;
    while start + OSS_FRAME_SIZE <= n {
        let win = &oss[start..start + OSS_FRAME_SIZE];
        if let Some(lag) = percival_window_best_lag(win, lag_min, lag_max) {
            lags.push(lag);
            locals.push((start + OSS_FRAME_SIZE / 2, OSS_SR * 60.0 / (lag as f64)));
        }
        start += OSS_FRAME_HOP;
    }
    (lags, locals)
}

fn percival_window_best_lag(win: &[f64], lag_min: usize, lag_max: usize) -> Option<usize> {
    let energy: f64 = win.iter().sum();
    if energy / (win.len().max(1) as f64) < 1e-4 {
        return None;
    }
    let acf = generalized_autocorrelation(win);
    let enhanced = enhance_harmonics(&acf);
    let max_idx = lag_max.min(enhanced.len().saturating_sub(2));
    let peaks = detect_top_peaks(&enhanced, lag_min, max_idx, 10);
    if peaks.is_empty() {
        return None;
    }
    evaluate_pulse_trains(win, &peaks)
}

fn generalized_autocorrelation(win: &[f64]) -> Vec<f64> {
    let n = win.len().min(OSS_FRAME_SIZE);
    let mut re = vec![0.0_f64; ACF_FFT_SIZE];
    let mut im = vec![0.0_f64; ACF_FFT_SIZE];
    re[..n].copy_from_slice(&win[..n]);
    fft_radix2(&mut re, &mut im, false);
    for k in 0..ACF_FFT_SIZE {
        let mag = (re[k] * re[k] + im[k] * im[k]).sqrt();
        re[k] = mag;
        im[k] = 0.0;
    }
    fft_radix2(&mut re, &mut im, true);
    let norm = re[0].abs().max(1e-12);
    let mut out = vec![0.0_f64; n];
    for i in 0..n {
        out[i] = re[i] / norm;
    }
    out
}

fn enhance_harmonics(acf: &[f64]) -> Vec<f64> {
    let mut out = acf.to_vec();
    let limit = acf.len() / 4;
    for i in 0..limit {
        out[i] += acf[2 * i] + acf[4 * i];
    }
    out
}

fn detect_top_peaks(
    signal: &[f64],
    min_pos: usize,
    max_pos: usize,
    max_peaks: usize,
) -> Vec<usize> {
    if max_pos <= min_pos + 1 || max_pos >= signal.len() {
        return Vec::new();
    }
    let mut candidates: Vec<(usize, f64)> = Vec::new();
    for i in (min_pos.max(1))..max_pos {
        let y = signal[i];
        if y > signal[i - 1] && y >= signal[i + 1] && y > 0.0 {
            candidates.push((i, y));
        }
    }
    if candidates.is_empty() {
        let mut best_i = min_pos;
        let mut best_v = f64::NEG_INFINITY;
        for (i, &v) in signal.iter().enumerate().take(max_pos + 1).skip(min_pos) {
            if v > best_v {
                best_v = v;
                best_i = i;
            }
        }
        if best_v > 0.0 {
            return vec![best_i];
        }
        return Vec::new();
    }
    candidates.sort_by(|a, b| b.1.total_cmp(&a.1));
    candidates.truncate(max_peaks);
    candidates.into_iter().map(|(i, _)| i).collect()
}

fn evaluate_pulse_trains(oss_win: &[f64], candidate_lags: &[usize]) -> Option<usize> {
    let win_len = oss_win.len();
    let mut tempo_scores = Vec::with_capacity(candidate_lags.len());
    let mut onset_scores = Vec::with_capacity(candidate_lags.len());

    for &lag in candidate_lags {
        if lag == 0 {
            tempo_scores.push(0.0);
            onset_scores.push(0.0);
            continue;
        }
        let mut bp_mags = vec![0.0_f64; lag];
        let mut max_mag = 0.0_f64;
        let mut sum_mag = 0.0_f64;
        for (phase, slot) in bp_mags.iter_mut().enumerate() {
            let mut score = 0.0_f64;
            for b in 0..4usize {
                let i1 = phase + b * lag;
                if i1 < win_len {
                    score += oss_win[i1];
                }
                let i2 = phase + b * lag * 2;
                if i2 < win_len {
                    score += 0.5 * oss_win[i2];
                }
                let i3 = phase + (b * lag * 3) / 2;
                if i3 < win_len {
                    score += 0.5 * oss_win[i3];
                }
            }
            *slot = score;
            sum_mag += score;
            if score > max_mag {
                max_mag = score;
            }
        }
        let mean = sum_mag / (lag as f64);
        let var = bp_mags
            .iter()
            .map(|&v| {
                let d = v - mean;
                d * d
            })
            .sum::<f64>()
            / (lag as f64);
        tempo_scores.push(max_mag);
        onset_scores.push(var);
    }

    let sum_tempo = tempo_scores.iter().sum::<f64>().max(1e-12);
    let sum_onset = onset_scores.iter().sum::<f64>().max(1e-12);
    let mut best_idx = 0usize;
    let mut best_combo = f64::NEG_INFINITY;
    for i in 0..candidate_lags.len() {
        let combo = tempo_scores[i] / sum_tempo + onset_scores[i] / sum_onset;
        if combo > best_combo {
            best_combo = combo;
            best_idx = i;
        }
    }
    candidate_lags.get(best_idx).copied()
}

pub(crate) fn aggregate_percival_bpm(lags: &[usize]) -> Option<f64> {
    if lags.is_empty() {
        return None;
    }
    let gaussian_std = 10.0_f64;
    let term1 = 1.0 / (gaussian_std * (2.0 * PI).sqrt());
    let term2 = -2.0 * gaussian_std * gaussian_std;

    let mut accum = [0.0_f64; ACCUM_LEN];
    for &lag in lags {
        if lag >= ACCUM_LEN {
            continue;
        }
        let lag_f = lag as f64;
        for (j, slot) in accum.iter_mut().enumerate() {
            let d = (j as f64) - lag_f;
            *slot += term1 * ((d * d) / term2).exp();
        }
    }

    let lag_min = (OSS_SR * 60.0 / BPM_MAX).floor() as usize;
    let lag_max = ((OSS_SR * 60.0 / BPM_MIN).ceil() as usize).min(ACCUM_LEN - 1);
    let mut selected_lag = lag_min;
    let mut best_val = f64::NEG_INFINITY;
    for (j, &val) in accum.iter().enumerate().take(lag_max + 1).skip(lag_min) {
        if val > best_val {
            best_val = val;
            selected_lag = j;
        }
    }
    if best_val <= 0.0 || selected_lag == 0 {
        return None;
    }

    let bpm = OSS_SR * 60.0 / (selected_lag as f64);
    let mult = percival_octave_svm(&accum, selected_lag, bpm);
    Some((bpm * mult).clamp(BPM_MIN, BPM_MAX))
}

fn percival_octave_svm(accum: &[f64; ACCUM_LEN], selected_lag: usize, bpm: f64) -> f64 {
    let tolerance = 10.0_f64;
    let total = energy_in_range(accum, 0.0, (ACCUM_LEN - 1) as f64, 1.0).max(1e-12);
    let energy_under = energy_in_range(accum, 0.0, (selected_lag as f64) - tolerance, 1.0 / total);
    let half = 0.5 * (selected_lag as f64);
    let str05 = energy_in_range(accum, half - tolerance, half + tolerance, 1.0 / total);

    let mins = [0.0321812_f64, 1.68126e-83, 50.1745];
    let maxs = [0.863237_f64, 0.449184, 208.807];
    let raw = [energy_under, str05, bpm];
    let mut f = [0.0_f64; 3];
    for i in 0..3 {
        f[i] = (raw[i] - mins[i]) / (maxs[i] - mins[i]);
    }

    let w51 = [-1.955100, 0.434800, -4.644200, 3.289600];
    let w52 = [-3.040800, 2.759100, -6.536700, 3.081000];
    let w12 = [-3.462400, 3.439700, -9.489700, 1.629700];

    let s51 = w51[3] + f[0] * w51[0] + f[1] * w51[1] + f[2] * w51[2];
    let s52 = w52[3] + f[0] * w52[0] + f[1] * w52[1] + f[2] * w52[2];
    let s12 = w12[3] + f[0] * w12[0] + f[1] * w12[1] + f[2] * w12[2];

    let mut mult = 1.0;
    if s52 > 0.0 && s12 > 0.0 {
        mult = 2.0;
    }
    if s51 <= 0.0 && s52 <= 0.0 {
        mult = 0.5;
    }
    mult
}

fn energy_in_range(arr: &[f64], low: f64, high: f64, scale: f64) -> f64 {
    if arr.is_empty() {
        return 0.0;
    }
    let lo = (low.round() as isize).clamp(0, (arr.len() - 1) as isize) as usize;
    let hi = (high.round() as isize).clamp(0, (arr.len() - 1) as isize) as usize;
    if lo > hi {
        return 0.0;
    }
    let sum: f64 = arr[lo..=hi].iter().sum();
    scale * sum
}

pub(crate) fn fft_radix2(re: &mut [f64], im: &mut [f64], inverse: bool) {
    let n = re.len();
    debug_assert_eq!(n, im.len());
    debug_assert!(n.is_power_of_two());

    let mut j = 0usize;
    for i in 1..n {
        let mut bit = n >> 1;
        while (j & bit) != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }

    let sign = if inverse { 2.0 * PI } else { -2.0 * PI };
    let mut len = 2usize;
    while len <= n {
        let ang = sign / (len as f64);
        let wlen_re = ang.cos();
        let wlen_im = ang.sin();
        let half = len / 2;
        let mut i = 0usize;
        while i < n {
            let mut w_re = 1.0;
            let mut w_im = 0.0;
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
                let next_im = w_re * wlen_im + w_im * wlen_re;
                w_re = next_re;
                w_im = next_im;
            }
            i += len;
        }
        len <<= 1;
    }

    if inverse {
        let inv_n = 1.0 / (n as f64);
        for i in 0..n {
            re[i] *= inv_n;
            im[i] *= inv_n;
        }
    }
}
