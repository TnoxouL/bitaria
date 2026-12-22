import type {
  AudioQualityTier,
  LocalTrackEntry,
  PlayableItem,
  SampleBitDepth,
  TrackQualityOption,
} from "../types.ts";

export function formatSampleRate(hz: number | null | undefined): string {
  if (hz === null || hz === undefined || !Number.isFinite(hz) || hz <= 0) {
    return "--";
  }
  if (hz < 1000) {
    return `${Math.round(hz)} Hz`;
  }
  const khz = hz / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

export function formatBitDepth(bits: number | SampleBitDepth | null | undefined): string {
  if (bits === null || bits === undefined) {
    return "--";
  }
  if (typeof bits === "string") {
    if (bits === "pcm16") {
      return "16-bit";
    }
    if (bits === "pcm24") {
      return "24-bit";
    }
    if (bits === "pcm32") {
      return "32-bit";
    }
    return "--";
  }
  if (!Number.isFinite(bits) || bits <= 0) {
    return "--";
  }
  return `${Math.round(bits)}-bit`;
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return "--:--";
  }
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return "--";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${mb.toFixed(1)} MB`;
  }
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatBitrate(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps) || bps <= 0) {
    return "--";
  }
  return `${Math.round(bps / 1000)} kbps`;
}

export function localTrackToPlayableItem(track: LocalTrackEntry): PlayableItem {
  const title = track.title.trim();
  return {
    source_type: "local_file",
    path: track.path,
    title: title !== "" ? title : null,
  };
}

const QUALITY_BASE_LABELS: Record<AudioQualityTier, string> = {
  standard: "标准",
  higher: "较高",
  exhigh: "极高 (HQ)",
  lossless: "无损 (SQ)",
  hires: "Hi-Res 无损",
  jyeffect: "高清臻音",
  sky: "沉浸环绕声",
  vivid: "臻音全景声",
  dolby: "杜比全景声",
  jymaster: "超清母带",
};

const QUALITY_BIT_DEPTH_HINT: Partial<Record<AudioQualityTier, string>> = {
  lossless: "16-bit",
  hires: "24-bit",
  jyeffect: "24-bit",
  jymaster: "24-bit",
};

export function formatQualityOptionLabel(opt: TrackQualityOption): string {
  const originTag = opt.is_ai_remaster
    ? "[AI]"
    : opt.tier === "lossless" || opt.tier === "hires" || opt.tier === "jymaster"
      ? "[原生]"
      : "";
  const title =
    originTag !== "" ? `${QUALITY_BASE_LABELS[opt.tier]} ${originTag}` : QUALITY_BASE_LABELS[opt.tier];
  const parts: string[] = [title];
  const bitHint = QUALITY_BIT_DEPTH_HINT[opt.tier];
  if (opt.sample_rate_hz !== null && opt.sample_rate_hz > 0) {
    const rateText = formatSampleRate(opt.sample_rate_hz);
    parts.push(bitHint !== undefined ? `${rateText} / ${bitHint}` : rateText);
  } else if (bitHint !== undefined) {
    parts.push(bitHint);
  }
  if (bitHint === undefined && opt.bitrate_bps !== null && opt.bitrate_bps > 0 && !opt.is_ai_remaster) {
    parts.push(formatBitrate(opt.bitrate_bps));
  }
  if (opt.size_bytes !== null && opt.size_bytes > 0) {
    parts.push(formatFileSize(opt.size_bytes));
  }
  return parts.join(" · ");
}

const LOSSY_CODEC_NAMES = new Set([
  "mp3",
  "mp2",
  "aac",
  "vorbis",
  "ogg",
  "opus",
  "wmav1",
  "wmav2",
  "wmapro",
  "ac3",
  "eac3",
]);

export function isLossyCodec(codecName: string | null | undefined): boolean {
  if (codecName === null || codecName === undefined) {
    return false;
  }
  const normalized = codecName.trim().toLowerCase();
  if (normalized === "") {
    return false;
  }
  if (LOSSY_CODEC_NAMES.has(normalized)) {
    return true;
  }
  return (
    normalized.startsWith("mp3") ||
    normalized.startsWith("aac") ||
    normalized.startsWith("opus") ||
    normalized.startsWith("vorbis")
  );
}

export function formatStreamPrecisionSummary(
  sampleRateHz: number | null | undefined,
  validBits: number | SampleBitDepth | null | undefined,
  codecName: string | null | undefined,
): string {
  const rateText = formatSampleRate(sampleRateHz);
  if (isLossyCodec(codecName)) {
    const tag = codecName !== null && codecName !== undefined ? codecName.trim().toUpperCase() : "有损";
    return `${rateText} · ${tag} 有损`;
  }
  return `${rateText} · ${formatBitDepth(validBits)}`;
}

export function formatStreamBitDepthDetail(
  validBits: number | SampleBitDepth | null | undefined,
  bitDepth: SampleBitDepth | null | undefined,
  codecName: string | null | undefined,
): string {
  if (isLossyCodec(codecName)) {
    return "有损编码 (32-bit float 解码)";
  }
  const base = formatBitDepth(validBits);
  return bitDepth !== null && bitDepth !== undefined ? `${base} (${bitDepth})` : base;
}
