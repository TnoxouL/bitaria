import { useState } from "react";
import type {
  AudioQualityTier,
  LyricBundle,
  PlayableItem,
  PlaybackProgressSnapshot,
  PlaybackSettings,
  QueueSnapshot,
  TrackQualityOption,
} from "../types";

const TIER_LABELS: Record<AudioQualityTier, string> = {
  standard: "标准",
  higher: "较高",
  exhigh: "极高 (HQ)",
  lossless: "无损 (SQ)",
  hires: "高解析度无损 (Hi-Res)",
  jyeffect: "高清臻音 (Spatial)",
  sky: "沉浸环绕声 (Surround)",
  vivid: "臻音全景声 (Vivid)",
  dolby: "杜比全景声 (Dolby)",
  jymaster: "超清母带 (Master)",
};

const FALLBACK_TIERS: AudioQualityTier[] = [
  "standard",
  "higher",
  "exhigh",
  "lossless",
  "hires",
  "jyeffect",
  "sky",
  "vivid",
  "dolby",
  "jymaster",
];

const FALLBACK_AI_TIERS = new Set<AudioQualityTier>([
  "jyeffect",
  "sky",
  "vivid",
  "dolby",
  "jymaster",
]);

const TIER_BIT_DEPTH_HINT: Partial<Record<AudioQualityTier, string>> = {
  lossless: "16-bit",
  hires: "24-bit",
  jyeffect: "24-bit",
  jymaster: "24-bit",
};

function formatQualityOptionLabel(opt: TrackQualityOption): string {
  const originTag = opt.is_ai_remaster
    ? "[AI]"
    : opt.tier === "lossless" || opt.tier === "hires" || opt.tier === "jymaster"
      ? "[原生]"
      : "";
  const title = originTag !== "" ? `${TIER_LABELS[opt.tier]} ${originTag}` : TIER_LABELS[opt.tier];
  const parts: string[] = [title];
  const bitHint = TIER_BIT_DEPTH_HINT[opt.tier];
  if (opt.sample_rate_hz !== null && opt.sample_rate_hz > 0) {
    const khz = opt.sample_rate_hz / 1000;
    const rateText = Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
    parts.push(bitHint !== undefined ? `${rateText} / ${bitHint}` : rateText);
  } else if (bitHint !== undefined) {
    parts.push(bitHint);
  }
  if (bitHint === undefined && opt.bitrate_bps !== null && opt.bitrate_bps > 0 && !opt.is_ai_remaster) {
    parts.push(`${Math.round(opt.bitrate_bps / 1000)} kbps`);
  }
  if (opt.size_bytes !== null && opt.size_bytes > 0) {
    parts.push(`${(opt.size_bytes / (1024 * 1024)).toFixed(1)} MB`);
  }
  return parts.join(" · ");
}

interface TransportBarProps {
  progress: PlaybackProgressSnapshot;
  queue: QueueSnapshot;
  settings: PlaybackSettings;
  lyric: LyricBundle | null;
  availableQualities: TrackQualityOption[] | null;
  showAiQualities: boolean;
  onShowAiQualitiesChange: (enabled: boolean) => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (targetMs: number) => void;
  onQualityChange: (tier: AudioQualityTier) => void;
  onAllowUnblockChange: (enabled: boolean) => void;
  onPlayQueueIndex: (index: number) => void;
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function itemLabel(item: PlayableItem | null): string {
  if (item === null) {
    return "未加载曲目";
  }
  if (item.source_type === "local_file") {
    return item.title ?? item.path;
  }
  const artists = item.track.artists.join(" / ");
  return artists !== "" ? `${item.track.title} — ${artists}` : item.track.title;
}

interface ParsedLrcLine {
  timeMs: number;
  text: string;
}

function parseLrcLines(raw: string): ParsedLrcLine[] {
  const out: ParsedLrcLine[] = [];
  const lineRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)/;
  for (const line of raw.split(/\r?\n/)) {
    const match = lineRegex.exec(line);
    if (match === null) {
      continue;
    }
    const min = Number.parseInt(match[1], 10);
    const sec = Number.parseInt(match[2], 10);
    const fracRaw = match[3] ?? "0";
    const fracMs = Number.parseInt(fracRaw.padEnd(3, "0").slice(0, 3), 10);
    const text = match[4].trim();
    if (text !== "") {
      out.push({ timeMs: (min * 60 + sec) * 1000 + fracMs, text });
    }
  }
  return out.sort((a, b) => a.timeMs - b.timeMs);
}

function findActiveLyricIndex(lines: ParsedLrcLine[], positionMs: number): number {
  let idx = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].timeMs <= positionMs) {
      idx = i;
    } else {
      break;
    }
  }
  return idx;
}

export function TransportBar({
  progress,
  queue,
  settings,
  lyric,
  availableQualities,
  showAiQualities,
  onShowAiQualitiesChange,
  onPause,
  onResume,
  onStop,
  onPrev,
  onNext,
  onSeek,
  onQualityChange,
  onAllowUnblockChange,
  onPlayQueueIndex,
}: TransportBarProps) {
  const [draggingMs, setDraggingMs] = useState<number | null>(null);
  const durationMs = progress.duration_ms ?? 0;
  const displayPosMs = draggingMs ?? progress.position_ms;
  const isPlaying = progress.phase.state === "playing";
  const isPaused = progress.phase.state === "paused";

  const parsedLines = lyric !== null ? parseLrcLines(lyric.original_lrc) : [];
  const activeIdx = findActiveLyricIndex(parsedLines, progress.position_ms);
  const activeLine = activeIdx >= 0 ? parsedLines[activeIdx].text : null;
  const nextLine =
    activeIdx >= 0 && activeIdx + 1 < parsedLines.length ? parsedLines[activeIdx + 1].text : null;

  const visibleQualities =
    availableQualities !== null
      ? availableQualities.filter((opt) => showAiQualities || !opt.is_ai_remaster)
      : null;
  const visibleFallbackTiers = FALLBACK_TIERS.filter(
    (tier) => showAiQualities || !FALLBACK_AI_TIERS.has(tier),
  );
  const selectedTier =
    visibleQualities !== null && visibleQualities.length > 0
      ? visibleQualities.some((q) => q.tier === settings.quality_tier)
        ? settings.quality_tier
        : visibleQualities[visibleQualities.length - 1].tier
      : visibleFallbackTiers.includes(settings.quality_tier)
        ? settings.quality_tier
        : visibleFallbackTiers[visibleFallbackTiers.length - 1];

  return (
    <footer className="border-t border-zinc-800 bg-zinc-900/95 px-4 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium text-zinc-100">
            {itemLabel(progress.current_item)}
          </div>
          {activeLine !== null && (
            <div className="mt-0.5 truncate text-sky-300">
              {activeLine}
              {nextLine !== null && <span className="ml-3 text-zinc-500">{nextLine}</span>}
              {lyric?.word_by_word_yrc !== null && lyric?.word_by_word_yrc !== undefined && (
                <span className="ml-2 rounded bg-sky-950 px-1 text-[10px] text-sky-300">
                  YRC
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onPrev}
            className="rounded border border-zinc-700 px-2 py-1 hover:bg-zinc-800"
          >
            上一首
          </button>
          {isPlaying ? (
            <button
              type="button"
              onClick={onPause}
              className="rounded bg-amber-700 px-3 py-1 font-medium text-white hover:bg-amber-600"
            >
              暂停
            </button>
          ) : (
            <button
              type="button"
              disabled={!isPaused}
              onClick={onResume}
              className={
                "rounded bg-emerald-700 px-3 py-1 font-medium text-white " +
                "hover:bg-emerald-600 disabled:opacity-40"
              }
            >
              继续
            </button>
          )}
          <button
            type="button"
            onClick={onStop}
            className="rounded border border-zinc-700 px-2 py-1 hover:bg-zinc-800"
          >
            停止
          </button>
          <button
            type="button"
            onClick={onNext}
            className="rounded border border-zinc-700 px-2 py-1 hover:bg-zinc-800"
          >
            下一首
          </button>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedTier}
            onChange={(e) => onQualityChange(e.target.value as AudioQualityTier)}
            className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1"
          >
            {visibleQualities !== null && visibleQualities.length > 0
              ? visibleQualities.map((opt) => (
                  <option key={opt.tier} value={opt.tier}>
                    {formatQualityOptionLabel(opt)}
                  </option>
                ))
              : visibleFallbackTiers.map((tier) => (
                  <option key={tier} value={tier}>
                    {TIER_LABELS[tier]} (默认偏好)
                  </option>
                ))}
          </select>

          <label className="flex items-center gap-1 text-zinc-300">
            <input
              type="checkbox"
              checked={showAiQualities}
              onChange={(e) => onShowAiQualitiesChange(e.target.checked)}
            />
            <span>显示 AI 音质</span>
          </label>

          <label className="flex items-center gap-1 text-zinc-300">
            <input
              type="checkbox"
              checked={settings.allow_unblock}
              onChange={(e) => onAllowUnblockChange(e.target.checked)}
            />
            <span>允许灰歌替换</span>
          </label>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <span className="w-10 font-mono text-zinc-400">{formatMs(displayPosMs)}</span>
        <input
          type="range"
          min={0}
          max={Math.max(durationMs, 1)}
          value={Math.min(displayPosMs, Math.max(durationMs, 1))}
          disabled={durationMs <= 0}
          onChange={(e) => setDraggingMs(Number(e.target.value))}
          onMouseUp={() => {
            if (draggingMs !== null) {
              const target = draggingMs;
              setDraggingMs(null);
              onSeek(target);
            }
          }}
          onKeyUp={() => {
            if (draggingMs !== null) {
              const target = draggingMs;
              setDraggingMs(null);
              onSeek(target);
            }
          }}
          className="flex-1 accent-sky-500"
        />
        <span className="w-10 text-right font-mono text-zinc-400">{formatMs(durationMs)}</span>
      </div>

      {queue.items.length > 0 && (
        <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
          <span className="shrink-0 text-zinc-500">队列 ({queue.items.length}):</span>
          {queue.items.slice(0, 12).map((item, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onPlayQueueIndex(idx)}
              className={`max-w-44 shrink-0 truncate rounded px-2 py-0.5 ${
                queue.current_index === idx
                  ? "bg-sky-800 text-white"
                  : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
              }`}
            >
              {idx + 1}. {itemLabel(item)}
            </button>
          ))}
        </div>
      )}
    </footer>
  );
}
