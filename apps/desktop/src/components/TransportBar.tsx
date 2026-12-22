import { useMemo, useState } from "react";
import type {
  AudioQualityTier,
  LocalTrackEntry,
  LyricBundle,
  PlayMode,
  PlayableItem,
  PlaybackProgressSnapshot,
  PlaybackSettings,
  QueueSnapshot,
  TrackQualityOption,
  TrackSummary,
} from "../types";
import { formatDurationMs, formatQualityOptionLabel } from "../utils/format";
import { findActiveLyricCursor, parseLyricBundle } from "../utils/lyrics";
import {
  ChevronDownIcon,
  CommentIcon,
  DiscIcon,
  ExpandIcon,
  HeartIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  RepeatAllIcon,
  RepeatOneIcon,
  SequentialIcon,
  ShuffleIcon,
  StopIcon,
} from "./Icons";

const TIER_LABELS: Record<AudioQualityTier, string> = {
  standard: "标准",
  higher: "较高",
  exhigh: "极高 (HQ)",
  lossless: "无损 (SQ)",
  hires: "Hi-Res 无损",
  jyeffect: "高清臻音 [AI]",
  sky: "沉浸环绕声 [AI]",
  vivid: "臻音全景声 [AI]",
  dolby: "杜比全景声 [AI]",
  jymaster: "超清母带 [AI]",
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

const AI_TIERS = new Set<AudioQualityTier>(["jyeffect", "sky", "vivid", "dolby", "jymaster"]);

const PLAY_MODE_ORDER: PlayMode[] = ["sequential", "repeat_all", "repeat_one", "shuffle"];

function playModeMeta(mode: PlayMode): { label: string; Icon: typeof SequentialIcon } {
  switch (mode) {
    case "sequential":
      return { label: "顺序播放", Icon: SequentialIcon };
    case "repeat_all":
      return { label: "列表循环", Icon: RepeatAllIcon };
    case "repeat_one":
      return { label: "单曲循环", Icon: RepeatOneIcon };
    case "shuffle":
      return { label: "随机播放", Icon: ShuffleIcon };
  }
}

function resolveDisplayInfo(
  item: PlayableItem | null,
  localTrackMap: Map<string, LocalTrackEntry>,
): {
  title: string;
  artist: string;
  coverUrl: string | null;
  providerTrack: TrackSummary | null;
} {
  if (item === null) {
    return {
      title: "未加载曲目",
      artist: "从曲库或本地音乐选择一首曲目开始聆听",
      coverUrl: null,
      providerTrack: null,
    };
  }
  if (item.source_type === "local_file") {
    const local = localTrackMap.get(item.path);
    if (local !== undefined) {
      return {
        title: local.title,
        artist: `${local.artists.join(" / ") || "未知艺人"} · ${local.format.toUpperCase()}`,
        coverUrl: null,
        providerTrack: null,
      };
    }
    const fileName = item.title ?? item.path.split(/[\\/]/).pop() ?? item.path;
    return {
      title: fileName,
      artist: "本地音频文件",
      coverUrl: null,
      providerTrack: null,
    };
  }
  return {
    title: item.track.title,
    artist: item.track.artists.join(" / ") || "未知艺人",
    coverUrl: item.track.cover_url,
    providerTrack: item.track,
  };
}

interface TransportBarProps {
  progress: PlaybackProgressSnapshot;
  queue: QueueSnapshot;
  settings: PlaybackSettings;
  lyric: LyricBundle | null;
  availableQualities: TrackQualityOption[] | null;
  localTrackMap: Map<string, LocalTrackEntry>;
  likedIds: Set<string>;
  nowPlayingOpen: boolean;
  drawerOpen: boolean;
  drawerTab: "queue" | "comments" | "together";
  desktopLyricsVisible: boolean;
  desktopLyricsLocked: boolean;
  onToggleDesktopLyrics: () => void;
  onUnlockDesktopLyrics: () => void;
  onToggleNowPlaying: () => void;
  onToggleDrawerTab: (tab: "queue" | "comments" | "together") => void;
  onToggleLike: (track: TrackSummary) => void;
  onCyclePlayMode: (nextMode: PlayMode) => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (targetMs: number) => void;
  onQualityChange: (tier: AudioQualityTier) => void;
  onPlayQueueIndex: (index: number) => void;
}

export function TransportBar({
  progress,
  queue,
  settings,
  lyric,
  availableQualities,
  localTrackMap,
  likedIds,
  nowPlayingOpen,
  drawerOpen,
  drawerTab,
  desktopLyricsVisible,
  desktopLyricsLocked,
  onToggleDesktopLyrics,
  onUnlockDesktopLyrics,
  onToggleNowPlaying,
  onToggleDrawerTab,
  onToggleLike,
  onCyclePlayMode,
  onPause,
  onResume,
  onStop,
  onPrev,
  onNext,
  onSeek,
  onQualityChange,
  onPlayQueueIndex,
}: TransportBarProps) {
  const [draggingMs, setDraggingMs] = useState<number | null>(null);
  const durationMs = progress.duration_ms ?? 0;
  const displayPosMs = draggingMs ?? progress.position_ms;
  const isPlaying = progress.phase.state === "playing";
  const isPaused = progress.phase.state === "paused";
  const canStartFromQueue = !isPlaying && !isPaused && queue.items.length > 0;

  const timeline = useMemo(() => parseLyricBundle(lyric), [lyric]);
  const activeCursor = useMemo(
    () => findActiveLyricCursor(timeline, progress.position_ms),
    [timeline, progress.position_ms],
  );
  const activeLyricText =
    activeCursor.lineIndex >= 0 ? timeline.lines[activeCursor.lineIndex].text : null;

  const display = resolveDisplayInfo(progress.current_item, localTrackMap);
  const isLiked = display.providerTrack !== null && likedIds.has(display.providerTrack.id);

  const visibleQualities =
    availableQualities !== null
      ? availableQualities.filter((opt) => settings.show_ai_qualities || !opt.is_ai_remaster)
      : null;
  const visibleFallbackTiers = FALLBACK_TIERS.filter(
    (tier) => settings.show_ai_qualities || !AI_TIERS.has(tier),
  );
  const selectedTier =
    visibleQualities !== null && visibleQualities.length > 0
      ? visibleQualities.some((q) => q.tier === settings.quality_tier)
        ? settings.quality_tier
        : visibleQualities[visibleQualities.length - 1].tier
      : visibleFallbackTiers.includes(settings.quality_tier)
        ? settings.quality_tier
        : visibleFallbackTiers[visibleFallbackTiers.length - 1];

  const currentModeIdx = PLAY_MODE_ORDER.indexOf(settings.play_mode);
  const nextPlayMode = PLAY_MODE_ORDER[(currentModeIdx + 1) % PLAY_MODE_ORDER.length];
  const { label: modeLabel, Icon: ModeIcon } = playModeMeta(settings.play_mode);

  const progressRatio = durationMs > 0 ? Math.min(100, (displayPosMs / durationMs) * 100) : 0;

  function commitSeek() {
    if (draggingMs !== null) {
      const target = draggingMs;
      setDraggingMs(null);
      onSeek(target);
    }
  }

  return (
    <footer
      className={
        "relative z-40 grid h-[88px] shrink-0 items-center gap-4 border-t " +
        "border-white/8 bg-[#0b0b0f]/95 px-4 backdrop-blur-md " +
        "grid-cols-[minmax(200px,1fr)_minmax(320px,1.4fr)_minmax(220px,1fr)]"
      }
    >
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onToggleNowPlaying}
          title={nowPlayingOpen ? "收起播放页" : "展开沉浸播放页"}
          className={
            "group relative h-12 w-12 shrink-0 overflow-hidden rounded-lg " +
            "border border-white/10 bg-zinc-900"
          }
        >
          {display.coverUrl !== null ? (
            <img src={display.coverUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-500">
              <DiscIcon size={22} />
            </div>
          )}
          <div
            className={
              "absolute inset-0 flex items-center justify-center bg-black/50 " +
              "opacity-0 transition group-hover:opacity-100"
            }
          >
            {nowPlayingOpen ? (
              <ChevronDownIcon size={16} className="text-white" />
            ) : (
              <ExpandIcon size={14} className="text-white" />
            )}
          </div>
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleNowPlaying}
              className="truncate text-left text-xs font-semibold text-zinc-100 hover:text-sky-300"
            >
              {display.title}
            </button>
            {display.providerTrack !== null && (
              <button
                type="button"
                title={isLiked ? "取消喜欢" : "红心喜欢"}
                onClick={() => {
                  if (display.providerTrack !== null) {
                    onToggleLike(display.providerTrack);
                  }
                }}
                className={`shrink-0 p-0.5 transition ${
                  isLiked ? "text-rose-500" : "text-zinc-500 hover:text-rose-400"
                }`}
              >
                <HeartIcon size={13} filled={isLiked} />
              </button>
            )}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-zinc-400">{display.artist}</div>
          {activeLyricText !== null && (
            <div className="mt-0.5 truncate text-[11px] text-sky-400/90">{activeLyricText}</div>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col items-center justify-center gap-1.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            title={`播放模式: ${modeLabel} (点击切换)`}
            onClick={() => onCyclePlayMode(nextPlayMode)}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
              settings.play_mode === "sequential"
                ? "text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
                : "bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
            }`}
          >
            <ModeIcon size={15} />
          </button>

          <button
            type="button"
            title="上一首"
            onClick={onPrev}
            className={
              "flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 " +
              "transition hover:bg-white/8 hover:text-white"
            }
          >
            <PrevIcon size={16} />
          </button>

          {isPlaying ? (
            <button
              type="button"
              title="暂停"
              onClick={onPause}
              className={
                "flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 " +
                "text-zinc-950 shadow transition hover:scale-105 hover:bg-white"
              }
            >
              <PauseIcon size={16} />
            </button>
          ) : (
            <button
              type="button"
              title="播放 / 恢复"
              disabled={!isPaused && !canStartFromQueue}
              onClick={() => {
                if (isPaused) {
                  onResume();
                } else if (canStartFromQueue) {
                  onPlayQueueIndex(queue.current_index ?? 0);
                }
              }}
              className={
                "flex h-9 w-9 items-center justify-center rounded-full bg-sky-500 " +
                "text-zinc-950 shadow transition hover:scale-105 hover:bg-sky-400 disabled:opacity-35"
              }
            >
              <PlayIcon size={16} />
            </button>
          )}

          <button
            type="button"
            title="下一首"
            onClick={onNext}
            className={
              "flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 " +
              "transition hover:bg-white/8 hover:text-white"
            }
          >
            <NextIcon size={16} />
          </button>

          <button
            type="button"
            title="停止播放"
            onClick={onStop}
            className={
              "flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 " +
              "transition hover:bg-white/8 hover:text-zinc-100"
            }
          >
            <StopIcon size={14} />
          </button>
        </div>

        <div className="flex w-full max-w-xl items-center gap-2.5 text-[11px]">
          <span className="w-10 text-right tabular-nums font-mono text-zinc-400">
            {formatDurationMs(displayPosMs)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(durationMs, 1)}
            value={Math.min(displayPosMs, Math.max(durationMs, 1))}
            disabled={durationMs <= 0}
            onChange={(e) => setDraggingMs(Number(e.target.value))}
            onPointerUp={commitSeek}
            onKeyUp={commitSeek}
            style={{
              background:
                `linear-gradient(90deg, #38bdf8 ${progressRatio}%, ` +
                `rgba(255,255,255,0.14) ${progressRatio}%)`,
            }}
            className="range-slider h-1 flex-1 rounded-full"
          />
          <span className="w-10 tabular-nums font-mono text-zinc-500">
            {formatDurationMs(durationMs)}
          </span>
        </div>
      </div>

      <div className="flex min-w-0 items-center justify-end gap-2">
        <select
          value={selectedTier}
          onChange={(e) => onQualityChange(e.target.value as AudioQualityTier)}
          title="切换音质档位"
          className={
            "max-w-40 truncate rounded-lg border border-white/10 bg-[#111114] " +
            "px-2.5 py-1.5 text-[11px] text-zinc-200 outline-none focus:border-sky-500/50"
          }
        >
          {visibleQualities !== null && visibleQualities.length > 0
            ? visibleQualities.map((opt) => (
                <option key={opt.tier} value={opt.tier}>
                  {formatQualityOptionLabel(opt)}
                </option>
              ))
            : visibleFallbackTiers.map((tier) => (
                <option key={tier} value={tier}>
                  {TIER_LABELS[tier]}
                </option>
              ))}
        </select>

        <button
          type="button"
          title="播放队列"
          onClick={() => onToggleDrawerTab("queue")}
          className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] transition ${
            drawerOpen && drawerTab === "queue"
              ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
              : "border-white/10 bg-[#111114] text-zinc-300 hover:bg-zinc-900"
          }`}
        >
          <QueueIcon size={14} />
          <span className="tabular-nums font-mono">{queue.items.length}</span>
        </button>

        <button
          type="button"
          title="评论区"
          onClick={() => onToggleDrawerTab("comments")}
          className={`flex items-center justify-center rounded-lg border p-1.5 transition ${
            drawerOpen && drawerTab === "comments"
              ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
              : "border-white/10 bg-[#111114] text-zinc-300 hover:bg-zinc-900"
          }`}
        >
          <CommentIcon size={15} />
        </button>

        <button
          type="button"
          title="桌面悬浮歌词 (Ctrl+Shift+L)"
          onClick={onToggleDesktopLyrics}
          className={`flex items-center justify-center rounded-lg border px-2 py-1.5 text-[11px] transition ${
            desktopLyricsVisible
              ? "border-sky-500/40 bg-sky-500/15 font-medium text-sky-300"
              : "border-white/10 bg-[#111114] text-zinc-300 hover:bg-zinc-900"
          }`}
        >
          词
        </button>

        {desktopLyricsVisible && desktopLyricsLocked && (
          <button
            type="button"
            title="解除悬浮歌词鼠标穿透锁定"
            onClick={onUnlockDesktopLyrics}
            className={
              "rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-1.5 " +
              "text-[11px] text-amber-300 hover:bg-amber-500/25"
            }
          >
            解锁词
          </button>
        )}

        <button
          type="button"
          title="一起听"
          onClick={() => onToggleDrawerTab("together")}
          className={`flex items-center justify-center rounded-lg border px-2 py-1.5 text-[11px] transition ${
            drawerOpen && drawerTab === "together"
              ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
              : "border-white/10 bg-[#111114] text-zinc-300 hover:bg-zinc-900"
          }`}
        >
          一起听
        </button>

        <button
          type="button"
          title={nowPlayingOpen ? "收起播放页" : "打开沉浸播放页"}
          onClick={onToggleNowPlaying}
          className={`flex items-center justify-center rounded-lg border p-1.5 transition ${
            nowPlayingOpen
              ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
              : "border-white/10 bg-[#111114] text-zinc-300 hover:bg-zinc-900"
          }`}
        >
          {nowPlayingOpen ? <ChevronDownIcon size={15} /> : <ExpandIcon size={15} />}
        </button>
      </div>
    </footer>
  );
}
