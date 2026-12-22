import type { LocalTrackEntry, PlayableItem, SampleBitDepth } from "../types.ts";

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
