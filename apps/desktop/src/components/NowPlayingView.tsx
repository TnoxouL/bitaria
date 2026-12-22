import { useEffect, useMemo, useRef, useState } from "react";
import type {
  AudioQualityTier,
  LocalTrackEntry,
  LyricBundle,
  PlayableItem,
  PlaybackProgressSnapshot,
  PlaybackSettings,
  TrackQualityOption,
  TrackSummary,
} from "../types";
import { formatQualityOptionLabel, formatStreamPrecisionSummary } from "../utils/format";
import { findActiveLyricCursor, parseLyricBundle } from "../utils/lyrics";
import { ChevronDownIcon, CommentIcon, DiscIcon, HeartIcon, PlusIcon } from "./Icons";

interface NowPlayingViewProps {
  open: boolean;
  progress: PlaybackProgressSnapshot;
  settings: PlaybackSettings;
  lyric: LyricBundle | null;
  availableQualities: TrackQualityOption[] | null;
  localTrackMap: Map<string, LocalTrackEntry>;
  likedIds: Set<string>;
  onClose: () => void;
  onSeek: (targetMs: number) => void;
  onQualityChange: (tier: AudioQualityTier) => void;
  onToggleLike: (track: TrackSummary) => void;
  onOpenComments: (track: TrackSummary) => void;
  onAddToPlaylist: (track: TrackSummary) => void;
  onStartIntelligence: (track: TrackSummary) => void;
  onOpenListenTogether: () => void;
}

const TIER_NAMES: Record<AudioQualityTier, string> = {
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

function itemIdentityKey(item: PlayableItem | null): string {
  if (item === null) {
    return "none";
  }
  return item.source_type === "local_file" ? `local:${item.path}` : `track:${item.track.id}`;
}

export function NowPlayingView({
  open,
  progress,
  settings,
  lyric,
  availableQualities,
  localTrackMap,
  likedIds,
  onClose,
  onSeek,
  onQualityChange,
  onToggleLike,
  onOpenComments,
  onAddToPlaylist,
  onStartIntelligence,
  onOpenListenTogether,
}: NowPlayingViewProps) {
  const [showTranslation, setShowTranslation] = useState<boolean>(true);
  const [showRomanization, setShowRomanization] = useState<boolean>(false);
  const [manualScrollPaused, setManualScrollPaused] = useState<boolean>(false);
  const lineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const resumeTimerRef = useRef<number | null>(null);

  const timeline = useMemo(() => parseLyricBundle(lyric), [lyric]);
  const cursor = useMemo(
    () => findActiveLyricCursor(timeline, progress.position_ms),
    [timeline, progress.position_ms],
  );

  const hasTranslation = useMemo(
    () => timeline.lines.some((line) => line.translation !== null && line.translation !== ""),
    [timeline],
  );
  const hasRomanization = useMemo(
    () => timeline.lines.some((line) => line.romanization !== null && line.romanization !== ""),
    [timeline],
  );

  const itemKey = itemIdentityKey(progress.current_item);
  useEffect(() => {
    setManualScrollPaused(false);
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, [itemKey]);

  useEffect(() => {
    if (!open || manualScrollPaused || cursor.lineIndex < 0) {
      return;
    }
    const targetEl = lineRefs.current[cursor.lineIndex];
    if (targetEl !== null && targetEl !== undefined) {
      targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [open, manualScrollPaused, cursor.lineIndex]);

  useEffect(() => {
    return () => {
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
    };
  }, []);

  function handleUserScrollInteraction() {
    setManualScrollPaused(true);
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
    }
    resumeTimerRef.current = window.setTimeout(() => {
      setManualScrollPaused(false);
      resumeTimerRef.current = null;
    }, 6000);
  }

  function handleRecenter() {
    setManualScrollPaused(false);
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    if (cursor.lineIndex >= 0) {
      lineRefs.current[cursor.lineIndex]?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  if (!open) {
    return null;
  }

  const item = progress.current_item;
  const providerTrack = item?.source_type === "provider_track" ? item.track : null;
  const localEntry = item?.source_type === "local_file" ? localTrackMap.get(item.path) : undefined;

  const title =
    providerTrack?.title ??
    localEntry?.title ??
    (item?.source_type === "local_file"
      ? (item.title ?? item.path.split(/[\\/]/).pop() ?? item.path)
      : "未加载曲目");

  const artistsText =
    providerTrack !== null
      ? providerTrack.artists.join(" / ") || "未知艺人"
      : localEntry !== undefined
        ? localEntry.artists.join(" / ") || "未知艺人"
        : "本地文件";

  const albumText =
    providerTrack !== null
      ? providerTrack.album || "未知专辑"
      : localEntry !== undefined
        ? localEntry.album || "未知专辑"
        : item?.source_type === "local_file"
          ? item.path
          : "";

  const coverUrl = providerTrack?.cover_url ?? null;
  const authFmt = progress.signal_path.authoritative_format;
  const effectiveRate = authFmt?.sample_rate_hz ?? localEntry?.sample_rate_hz ?? null;
  const effectiveBits =
    authFmt !== null ? authFmt.valid_bits : (localEntry?.bit_depth ?? null);
  const effectiveCodec = authFmt?.codec_name ?? localEntry?.format ?? null;

  const visibleQualities =
    availableQualities !== null
      ? availableQualities.filter((q) => settings.show_ai_qualities || !q.is_ai_remaster)
      : null;
  const visibleFallback = FALLBACK_TIERS.filter(
    (t) => settings.show_ai_qualities || !AI_TIERS.has(t),
  );
  const selectedTier =
    visibleQualities !== null && visibleQualities.length > 0
      ? visibleQualities.some((q) => q.tier === settings.quality_tier)
        ? settings.quality_tier
        : visibleQualities[visibleQualities.length - 1].tier
      : visibleFallback.includes(settings.quality_tier)
        ? settings.quality_tier
        : visibleFallback[visibleFallback.length - 1];

  const isLiked = providerTrack !== null && likedIds.has(providerTrack.id);

  return (
    <div className="fixed inset-x-0 bottom-[88px] top-0 z-30 flex flex-col overflow-hidden bg-[#09090b]">
      {coverUrl !== null ? (
        <div
          className="pointer-events-none absolute inset-0 scale-110 bg-cover bg-center opacity-25 blur-3xl"
          style={{ backgroundImage: `url(${coverUrl})` }}
        />
      ) : (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at 25% 35%, rgba(14,165,233,0.16), transparent 55%)",
          }}
        />
      )}
      <div
        className={
          "pointer-events-none absolute inset-0 bg-gradient-to-b from-zinc-950/75 " +
          "via-zinc-950/80 to-zinc-950/95"
        }
      />

      <div
        className={
          "relative z-10 flex h-14 shrink-0 items-center justify-between " +
          "border-b border-white/8 px-6"
        }
      >
        <button
          type="button"
          onClick={onClose}
          className={
            "flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 " +
            "px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-white/10"
          }
        >
          <ChevronDownIcon size={15} />
          <span>收起播放页</span>
        </button>

        <div className="flex items-center gap-2 text-xs">
          {effectiveCodec !== null && (
            <span
              className={
                "rounded border border-white/10 bg-white/5 px-2 py-0.5 " +
                "font-mono uppercase text-zinc-200"
              }
            >
              {effectiveCodec}
            </span>
          )}
          {effectiveRate !== null && (
            <span
              className={
                "rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 " +
                "tabular-nums font-mono text-sky-300"
              }
            >
              {formatStreamPrecisionSummary(effectiveRate, effectiveBits, effectiveCodec)}
            </span>
          )}
          <span
            className={`rounded border px-2 py-0.5 text-[11px] ${
              progress.signal_path.output_route.kind === "external_host_bit_perfect"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-white/10 bg-white/5 text-zinc-300"
            }`}
          >
            {progress.signal_path.output_route.kind === "external_host_bit_perfect"
              ? "Bit-Perfect 直通"
              : progress.signal_path.output_route.kind === "external_host_rate_adapted"
                ? "宿主采样率适配"
                : "共享混音输出"}
          </span>
        </div>
      </div>

      <div
        className={
          "relative z-10 grid min-h-0 flex-1 gap-8 overflow-hidden px-8 py-6 " +
          "lg:grid-cols-[minmax(280px,400px)_1fr]"
        }
      >
        <div className="flex flex-col items-center justify-center overflow-y-auto lg:items-start">
          <div className="w-full max-w-[340px]">
            {coverUrl !== null ? (
              <img
                src={coverUrl}
                alt={title}
                className={
                  "aspect-square w-full rounded-2xl object-cover shadow-2xl " +
                  "shadow-black/80 ring-1 ring-white/15"
                }
              />
            ) : (
              <div
                className={
                  "flex aspect-square w-full flex-col items-center justify-center rounded-2xl " +
                  "border border-white/10 bg-zinc-900/80 text-zinc-600 shadow-2xl"
                }
              >
                <DiscIcon size={96} className="text-sky-500/50" />
                <span className="mt-3 font-mono text-xs uppercase tracking-widest text-zinc-500">
                  {effectiveCodec ?? "BITARIA AUDIO"}
                </span>
              </div>
            )}

            <div className="mt-5">
              <h1 className="truncate text-xl font-bold text-zinc-50" title={title}>
                {title}
              </h1>
              <div className="mt-1 truncate text-sm text-zinc-300">{artistsText}</div>
              {albumText !== "" && (
                <div className="mt-0.5 truncate text-xs text-zinc-500">{albumText}</div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {providerTrack !== null && (
                <>
                  <button
                    type="button"
                    onClick={() => onToggleLike(providerTrack)}
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition ${
                      isLiked
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                        : "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"
                    }`}
                  >
                    <HeartIcon size={14} filled={isLiked} />
                    <span>{isLiked ? "已喜欢" : "喜欢"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddToPlaylist(providerTrack)}
                    className={
                      "flex items-center gap-1.5 rounded-lg border border-white/10 " +
                      "bg-white/5 px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/10"
                    }
                  >
                    <PlusIcon size={14} />
                    <span>收藏到歌单</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenComments(providerTrack)}
                    className={
                      "flex items-center gap-1.5 rounded-lg border border-white/10 " +
                      "bg-white/5 px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/10"
                    }
                  >
                    <CommentIcon size={14} />
                    <span>评论</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartIntelligence(providerTrack)}
                    className={
                      "flex items-center gap-1.5 rounded-lg border border-rose-500/30 " +
                      "bg-rose-500/15 px-3 py-1.5 text-xs text-rose-200 transition hover:bg-rose-500/25"
                    }
                  >
                    <span>♥ 心动模式</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenListenTogether}
                    className={
                      "flex items-center gap-1.5 rounded-lg border border-sky-500/30 " +
                      "bg-sky-500/15 px-3 py-1.5 text-xs text-sky-200 transition hover:bg-sky-500/25"
                    }
                  >
                    <span>一起听</span>
                  </button>
                </>
              )}
            </div>

            {providerTrack !== null && (
              <div className="mt-4">
                <div className="mb-1 text-[10px] uppercase tracking-wider text-zinc-500">
                  实时音质档位切换
                </div>
                <select
                  value={selectedTier}
                  onChange={(e) => onQualityChange(e.target.value as AudioQualityTier)}
                  className={
                    "w-full rounded-lg border border-white/10 bg-zinc-900/90 px-3 py-2 " +
                    "text-xs text-zinc-100 outline-none focus:border-sky-500/50"
                  }
                >
                  {visibleQualities !== null && visibleQualities.length > 0
                    ? visibleQualities.map((opt) => (
                        <option key={opt.tier} value={opt.tier}>
                          {formatQualityOptionLabel(opt)}
                        </option>
                      ))
                    : visibleFallback.map((tier) => (
                        <option key={tier} value={tier}>
                          {TIER_NAMES[tier]}
                        </option>
                      ))}
                </select>
              </div>
            )}
          </div>
        </div>

        <div className="relative flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/8 bg-black/25">
          <div className="flex shrink-0 items-center justify-between border-b border-white/8 px-5 py-3 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-zinc-200">同步歌词</span>
              {timeline.lines.length > 0 && (
                <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                  {timeline.mode === "yrc" ? "YRC 逐字" : "LRC 逐行"}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {hasTranslation && (
                <button
                  type="button"
                  onClick={() => setShowTranslation((v) => !v)}
                  className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                    showTranslation
                      ? "border-sky-500/40 bg-sky-500/20 text-sky-200"
                      : "border-white/10 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  译文
                </button>
              )}
              {hasRomanization && (
                <button
                  type="button"
                  onClick={() => setShowRomanization((v) => !v)}
                  className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                    showRomanization
                      ? "border-sky-500/40 bg-sky-500/20 text-sky-200"
                      : "border-white/10 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  音译
                </button>
              )}
            </div>
          </div>

          <div
            onWheel={handleUserScrollInteraction}
            onTouchStart={handleUserScrollInteraction}
            className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-24"
          >
            {timeline.lines.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-zinc-500">
                {item === null
                  ? "未加载曲目"
                  : item.source_type === "local_file"
                    ? "本地音频文件暂无内嵌同步歌词"
                    : "暂无同步歌词或正在加载..."}
              </div>
            ) : (
              timeline.lines.map((line, idx) => {
                const isActive = cursor.lineIndex === idx;
                const isPast = cursor.lineIndex > idx;
                return (
                  <button
                    key={`${line.startMs}-${idx}`}
                    ref={(el) => {
                      lineRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => onSeek(line.startMs)}
                    className={`block w-full rounded-xl px-3 py-2 text-left transition ${
                      isActive ? "bg-white/5" : "hover:bg-white/5"
                    }`}
                  >
                    <div
                      className={`text-lg leading-relaxed transition-all duration-200 md:text-xl ${
                        isActive
                          ? "font-semibold text-white"
                          : isPast
                            ? "text-zinc-400"
                            : "text-zinc-500"
                      }`}
                    >
                      {timeline.mode === "yrc" && line.words.length > 0 ? (
                        <span>
                          {line.words.map((word, wIdx) => {
                            const wordDone = isActive && wIdx < cursor.wordIndex;
                            const wordCurrent = isActive && wIdx === cursor.wordIndex;
                            const pct = wordCurrent ? Math.round(cursor.wordProgress * 100) : 0;
                            if (wordDone) {
                              return (
                                <span key={wIdx} className="text-sky-300">
                                  {word.text}
                                </span>
                              );
                            }
                            if (wordCurrent) {
                              return (
                                <span
                                  key={wIdx}
                                  className="bg-clip-text text-transparent"
                                  style={{
                                    backgroundImage:
                                      `linear-gradient(90deg, #7dd3fc ${pct}%, ` +
                                      `rgba(244,244,245,0.45) ${pct}%)`,
                                  }}
                                >
                                  {word.text}
                                </span>
                              );
                            }
                            return (
                              <span
                                key={wIdx}
                                className={isActive ? "text-zinc-300/70" : undefined}
                              >
                                {word.text}
                              </span>
                            );
                          })}
                        </span>
                      ) : (
                        <span>{line.text}</span>
                      )}
                    </div>

                    {showTranslation && line.translation !== null && (
                      <div
                        className={`mt-1 text-sm ${
                          isActive ? "text-sky-200/90" : "text-zinc-500"
                        }`}
                      >
                        {line.translation}
                      </div>
                    )}

                    {showRomanization && line.romanization !== null && (
                      <div className="mt-0.5 font-mono text-xs text-zinc-500">
                        {line.romanization}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {manualScrollPaused && timeline.lines.length > 0 && (
            <button
              type="button"
              onClick={handleRecenter}
              className={
                "absolute bottom-4 right-5 rounded-full border border-sky-500/40 " +
                "bg-zinc-900/95 px-3.5 py-1.5 text-xs font-medium text-sky-300 " +
                "shadow-lg transition hover:bg-sky-500/20"
              }
            >
              回到当前歌词
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
