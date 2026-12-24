import type { CrossfeedMode, DspConfig, PeqBand, PeqFilterType, ReplayGainMode } from "../types";

export const DSP_CHANGED_EVENT = "bitaria:dsp-changed";
export const OPEN_DSP_WORKBENCH_EVENT = "bitaria:open-dsp-workbench";

export function notifyDspChanged(config: DspConfig) {
  window.dispatchEvent(new CustomEvent<DspConfig>(DSP_CHANGED_EVENT, { detail: config }));
}

export function openDspWorkbench() {
  window.dispatchEvent(new CustomEvent(OPEN_DSP_WORKBENCH_EVENT));
}

export const CROSSFEED_OPTIONS: { value: CrossfeedMode; label: string }[] = [
  { value: "off", label: "关闭（原始立体声）" },
  { value: "default", label: "BS2B 标准（700 Hz / 4.5 dB）" },
  { value: "chu_moy", label: "BS2B Chu Moy（700 Hz / 6.0 dB）" },
  { value: "jan_meier", label: "BS2B Jan Meier（650 Hz / 9.5 dB）" },
];

export const REPLAY_GAIN_MODE_OPTIONS: { value: ReplayGainMode; label: string }[] = [
  { value: "off", label: "关闭" },
  { value: "track", label: "单曲响度模式（Track）" },
  { value: "album", label: "专辑响度模式（Album）" },
];

export const FILTER_TYPE_OPTIONS: { value: PeqFilterType; label: string }[] = [
  { value: "peaking", label: "峰值 (PK)" },
  { value: "low_shelf", label: "低架 (LSC)" },
  { value: "high_shelf", label: "高架 (HSC)" },
  { value: "high_pass", label: "高通 (HP)" },
  { value: "low_pass", label: "低通 (LP)" },
];

export function formatFreqLabel(hz: number): string {
  if (hz >= 1000) {
    const k = hz / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return `${Math.round(hz)}`;
}

function bandMagnitudeDb(band: PeqBand, freqHz: number, sampleRateHz: number): number {
  if (!band.enabled) return 0;
  const fs = sampleRateHz;
  const f0 = Math.min(fs * 0.495, Math.max(10, band.freq_hz));
  const q = Math.min(20, Math.max(0.1, band.q));
  const gainDb = Math.min(24, Math.max(-24, band.gain_db));
  if (
    (band.filter_type === "peaking" ||
      band.filter_type === "low_shelf" ||
      band.filter_type === "high_shelf") &&
    Math.abs(gainDb) < 1e-6
  ) {
    return 0;
  }

  const w0 = (2 * Math.PI * f0) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);
  const a = Math.pow(10, gainDb / 40);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  if (band.filter_type === "peaking") {
    b0 = 1 + alpha * a;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * a;
    a0 = 1 + alpha / a;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / a;
  } else if (band.filter_type === "low_shelf") {
    const t = 2 * Math.sqrt(a) * alpha;
    b0 = a * (a + 1 - (a - 1) * cosW0 + t);
    b1 = 2 * a * (a - 1 - (a + 1) * cosW0);
    b2 = a * (a + 1 - (a - 1) * cosW0 - t);
    a0 = a + 1 + (a - 1) * cosW0 + t;
    a1 = -2 * (a - 1 + (a + 1) * cosW0);
    a2 = a + 1 + (a - 1) * cosW0 - t;
  } else if (band.filter_type === "high_shelf") {
    const t = 2 * Math.sqrt(a) * alpha;
    b0 = a * (a + 1 + (a - 1) * cosW0 + t);
    b1 = -2 * a * (a - 1 + (a + 1) * cosW0);
    b2 = a * (a + 1 + (a - 1) * cosW0 - t);
    a0 = a + 1 - (a - 1) * cosW0 + t;
    a1 = 2 * (a - 1 - (a + 1) * cosW0);
    a2 = a + 1 - (a - 1) * cosW0 - t;
  } else if (band.filter_type === "low_pass") {
    b0 = (1 - cosW0) * 0.5;
    b1 = 1 - cosW0;
    b2 = (1 - cosW0) * 0.5;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else {
    b0 = (1 + cosW0) * 0.5;
    b1 = -(1 + cosW0);
    b2 = (1 + cosW0) * 0.5;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  }

  if (Math.abs(a0) < 1e-12) return 0;
  b0 /= a0;
  b1 /= a0;
  b2 /= a0;
  a1 /= a0;
  a2 /= a0;

  const w = (2 * Math.PI * freqHz) / fs;
  const cw = Math.cos(w);
  const sw = Math.sin(w);
  const c2w = Math.cos(2 * w);
  const s2w = Math.sin(2 * w);

  const numRe = b0 + b1 * cw + b2 * c2w;
  const numIm = -(b1 * sw + b2 * s2w);
  const denRe = 1 + a1 * cw + a2 * c2w;
  const denIm = -(a1 * sw + a2 * s2w);

  const numSq = numRe * numRe + numIm * numIm;
  const denSq = Math.max(1e-24, denRe * denRe + denIm * denIm);
  return 10 * Math.log10(Math.max(1e-24, numSq / denSq));
}

export function computeTotalResponseDb(
  config: DspConfig,
  freqHz: number,
  sampleRateHz = 48000,
): number {
  let db = 0;
  if (config.peq_enabled) {
    for (const band of config.peq_bands) {
      db += bandMagnitudeDb(band, freqHz, sampleRateHz);
    }
  }
  if (Math.abs(config.bass_boost_db ?? 0) > 1e-4) {
    db += bandMagnitudeDb(
      {
        enabled: true,
        filter_type: "low_shelf",
        freq_hz: 100,
        gain_db: config.bass_boost_db,
        q: 0.707,
      },
      freqHz,
      sampleRateHz,
    );
  }
  if (Math.abs(config.treble_boost_db ?? 0) > 1e-4) {
    db += bandMagnitudeDb(
      {
        enabled: true,
        filter_type: "high_shelf",
        freq_hz: 8000,
        gain_db: config.treble_boost_db,
        q: 0.707,
      },
      freqHz,
      sampleRateHz,
    );
  }
  return db;
}

export function parseFreqInput(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase().replace(/hz$/i, "").trim();
  if (!cleaned) return null;
  const isK = cleaned.endsWith("k");
  const num = Number(isK ? cleaned.slice(0, -1) : cleaned);
  if (!Number.isFinite(num)) return null;
  const hz = isK ? num * 1000 : num;
  return Math.min(20000, Math.max(20, Math.round(hz)));
}

export function sortBandsTrackingIndex(
  bands: PeqBand[],
  trackedIdx: number,
): { bands: PeqBand[]; nextIdx: number } {
  const tagged = bands.map((band, idx) => ({ band, isTracked: idx === trackedIdx }));
  tagged.sort((a, b) => a.band.freq_hz - b.band.freq_hz);
  const nextIdx = Math.max(
    0,
    tagged.findIndex((item) => item.isTracked),
  );
  return {
    bands: tagged.map((item) => item.band),
    nextIdx,
  };
}

export function pickSmartInsertFreq(bands: PeqBand[]): number {
  if (bands.length === 0) return 1000;
  const sorted = [...bands].map((b) => Math.min(20000, Math.max(20, b.freq_hz))).sort((a, b) => a - b);
  const anchors = [20, ...sorted, 20000];
  let bestSpan = -1;
  let bestFreq = 1000;
  for (let i = 0; i < anchors.length - 1; i += 1) {
    const f1 = anchors[i];
    const f2 = anchors[i + 1];
    if (f2 <= f1 * 1.04) continue;
    const span = Math.log10(f2 / f1);
    if (span > bestSpan) {
      bestSpan = span;
      bestFreq = Math.round(Math.sqrt(f1 * f2));
    }
  }
  return Math.min(20000, Math.max(20, bestFreq));
}

export function exportConfigToAutoEqText(config: DspConfig): string {
  const lines = [`Preamp: ${config.preamp_db.toFixed(1)} dB`];
  const typeMap: Record<PeqFilterType, string> = {
    peaking: "PK",
    low_shelf: "LSC",
    high_shelf: "HSC",
    low_pass: "LP",
    high_pass: "HP",
  };
  config.peq_bands.forEach((b, idx) => {
    const state = b.enabled ? "ON" : "OFF";
    const ftype = typeMap[b.filter_type] ?? "PK";
    lines.push(
      `Filter ${idx + 1}: ${state} ${ftype} Fc ${Math.round(b.freq_hz)} Hz ` +
        `Gain ${b.gain_db.toFixed(1)} dB Q ${b.q.toFixed(2)}`,
    );
  });
  return lines.join("\n");
}

export function freqToX(freqHz: number, width: number, padX = 28): number {
  const minLog = Math.log10(20);
  const maxLog = Math.log10(20000);
  const clamped = Math.min(20000, Math.max(20, freqHz));
  const ratio = (Math.log10(clamped) - minLog) / (maxLog - minLog);
  return padX + ratio * (width - padX * 2);
}

export function dbToY(db: number, height: number, padY = 18): number {
  const clamped = Math.min(18, Math.max(-18, db));
  const ratio = (18 - clamped) / 36;
  return padY + ratio * (height - padY * 2);
}

export function xToFreq(x: number, width: number, padX = 28): number {
  const minLog = Math.log10(20);
  const maxLog = Math.log10(20000);
  const usable = Math.max(1, width - padX * 2);
  const ratio = Math.min(1, Math.max(0, (x - padX) / usable));
  return Math.round(Math.pow(10, minLog + ratio * (maxLog - minLog)));
}

export function yToDb(y: number, height: number, padY = 18): number {
  const usable = Math.max(1, height - padY * 2);
  const ratio = Math.min(1, Math.max(0, (y - padY) / usable));
  const raw = 18 - ratio * 36;
  return Math.round(raw * 2) / 2;
}

export function estimatePeakGainDb(config: DspConfig, sampleRateHz = 48000): number {
  if (!config.enabled) return 0;
  let maxPeq = 0;
  if (config.peq_enabled) {
    const minLog = Math.log10(20);
    const maxLog = Math.log10(20000);
    for (let i = 0; i <= 80; i++) {
      const f = Math.pow(10, minLog + (i / 80) * (maxLog - minLog));
      const db = computeTotalResponseDb(config, f, sampleRateHz);
      if (db > maxPeq) maxPeq = db;
    }
  }
  return maxPeq + config.preamp_db + config.headroom_db;
}

export function buildResponseSvgPaths(
  config: DspConfig,
  width: number,
  height: number,
  sampleRateHz = 48000,
  padX = 28,
  padY = 18,
): { linePath: string; areaPath: string; zeroY: number } {
  const steps = 120;
  const minLog = Math.log10(20);
  const maxLog = Math.log10(20000);
  const zeroY = dbToY(0, height, padY);
  const pts: [number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const logF = minLog + (i / steps) * (maxLog - minLog);
    const freq = Math.pow(10, logF);
    const db = computeTotalResponseDb(config, freq, sampleRateHz);
    pts.push([freqToX(freq, width, padX), dbToY(db, height, padY)]);
  }

  const linePath = pts
    .map(([x, y], idx) => `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");
  const firstX = pts[0][0].toFixed(1);
  const lastX = pts[pts.length - 1][0].toFixed(1);
  const areaPath = `${linePath} L${lastX},${zeroY.toFixed(1)} L${firstX},${zeroY.toFixed(1)} Z`;
  return { linePath, areaPath, zeroY };
}
