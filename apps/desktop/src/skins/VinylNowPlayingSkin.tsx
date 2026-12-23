import { useEffect, useRef, useState } from "react";
import {
  Copy,
  Disc3,
  HeartPulse,
  ListMusic,
  ListOrdered,
  ListPlus,
  MessageSquare,
  Minimize2,
  Repeat,
  Repeat1,
  Shuffle,
  SlidersHorizontal,
  Subtitles,
  Users,
} from "lucide-react";
import { bitariaApi, subscribeDesktopLyricsState } from "../api";
import type { SlotComponentProps } from "../plugins/sdk";
import { usePluginManager } from "../plugins/registry";
import type { PlayMode } from "../types";
import { ArtistTextLink } from "../components/ArtistTextLink";
import {
  LyricDualTogglePill,
  MorphPlayPauseButton,
  TactileLikeButton,
  TactileSkipButton,
} from "../ui/PlaybackMotionControls";
import { TonearmSvg } from "../ui/TonearmSvg";
import { AmllLyricsView } from "./AmllLyricsView";
import { QualityPopover, SignalPathPopover } from "./AudioPopovers";
import { LiquidGlassCanvas } from "./LiquidGlassCanvas";
import { SmoothScrubBar } from "./SmoothScrubBar";

const MODE_ORDER: PlayMode[] = ["sequential", "repeat_all", "repeat_one", "shuffle"];

function nextPlayMode(mode: PlayMode): PlayMode {
  return MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
}

const LYRIC_PREFS_KEY = "bitaria:lyric-prefs:v1";

interface LyricDisplayPrefs {
  centered: boolean;
  scale: "compact" | "standard" | "large" | "xlarge";
  weight: "normal" | "semibold" | "bold";
  spacing: "tight" | "normal" | "relaxed";
  blur: boolean;
  glow: boolean;
}

function loadLyricPrefs(): LyricDisplayPrefs {
  try {
    const raw = window.localStorage.getItem(LYRIC_PREFS_KEY);
    if (!raw) {
      return {
        centered: false,
        scale: "standard",
        weight: "semibold",
        spacing: "normal",
        blur: true,
        glow: true,
      };
    }
    const parsed = JSON.parse(raw) as Partial<LyricDisplayPrefs>;
    return {
      centered: Boolean(parsed.centered),
      scale:
        parsed.scale === "compact" || parsed.scale === "large" || parsed.scale === "xlarge"
          ? parsed.scale
          : "standard",
      weight:
        parsed.weight === "normal" || parsed.weight === "bold" ? parsed.weight : "semibold",
      spacing:
        parsed.spacing === "tight" || parsed.spacing === "relaxed" ? parsed.spacing : "normal",
      blur: parsed.blur !== false,
      glow: parsed.glow !== false,
    };
  } catch {
    return {
      centered: false,
      scale: "standard",
      weight: "semibold",
      spacing: "normal",
      blur: true,
      glow: true,
    };
  }
}

export function VinylNowPlayingSkin({ ctx }: SlotComponentProps) {
  const [showTranslation, setShowTranslation] = useState(true);
  const [showRomanization, setShowRomanization] = useState(false);
  const [copyMode, setCopyMode] = useState(false);
  const [desktopLyricsVisible, setDesktopLyricsVisible] = useState(false);
  const [lyricPrefs, setLyricPrefs] = useState<LyricDisplayPrefs>(() => loadLyricPrefs());
  const [lyricMenuOpen, setLyricMenuOpen] = useState(false);
  const lyricMenuRef = useRef<HTMLDivElement | null>(null);
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";

  function updateLyricPrefs(patch: Partial<LyricDisplayPrefs>) {
    setLyricPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(LYRIC_PREFS_KEY, JSON.stringify(next));
      } catch {
        return next;
      }
      return next;
    });
  }

  useEffect(() => {
    if (!lyricMenuOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (lyricMenuRef.current !== null && !lyricMenuRef.current.contains(e.target as Node)) {
        setLyricMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [lyricMenuOpen]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void bitariaApi
      .getDesktopLyricsState()
      .then((st) => setDesktopLyricsVisible(st.visible))
      .catch(() => {});
    void subscribeDesktopLyricsState((st) => setDesktopLyricsVisible(st.visible)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten !== null) unlisten();
    };
  }, []);

  const { progress, settings, lyric, availableQualities, localTrackMap, likedIds, actions } = ctx;
  const item = progress.current_item;
  const ghostIconTone = isLight
    ? "text-zinc-600 hover:bg-black/[0.06] hover:text-zinc-950"
    : "text-stone-300 hover:bg-white/[0.10] hover:text-white";
  const providerTrack = item?.source_type === "provider_track" ? item.track : null;
  const localEntry = item?.source_type === "local_file" ? localTrackMap.get(item.path) ?? null : null;

  const title =
    providerTrack?.title ??
    localEntry?.title ??
    (item?.source_type === "local_file"
      ? (item.title ?? item.path.split(/[\\/]/).pop() ?? "本地曲目")
      : "未在播放");
  const localArtist = localEntry && localEntry.artists.length > 0 ? localEntry.artists.join(" / ") : null;
  const artist = providerTrack?.artists.join(" / ") ?? localArtist ?? "BitAria";
  const album = providerTrack?.album ?? localEntry?.album ?? "高解析音频直通";
  const coverUrl = providerTrack?.cover_url ?? null;
  const durationMs = progress.duration_ms ?? providerTrack?.duration_ms ?? localEntry?.duration_ms ?? 0;
  const isPlaying = progress.phase.state === "playing";
  const isLiked = providerTrack !== null && likedIds.has(providerTrack.id);

  const trackKey =
    item === null
      ? "empty"
      : item.source_type === "provider_track"
        ? `p:${item.track.id}`
        : `l:${item.path}`;
  const [discAnim, setDiscAnim] = useState<"idle" | "retract" | "emerge">("idle");
  const prevTrackRef = useRef<string>(trackKey);
  useEffect(() => {
    if (prevTrackRef.current === trackKey) return undefined;
    prevTrackRef.current = trackKey;
    setDiscAnim("retract");
    const t1 = window.setTimeout(() => setDiscAnim("emerge"), 280);
    const t2 = window.setTimeout(() => setDiscAnim("idle"), 820);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [trackKey]);
  const discSlideCls =
    discAnim === "retract" ? "ba-vinyl-retract" : discAnim === "emerge" ? "ba-vinyl-emerge" : "";

  return (
    <div
      className={
        `${isLight ? "bg-[#f6f5f0] text-zinc-900" : "preserve-light-text bg-[#0e0d0c] text-stone-100"} ` +
        "fixed inset-0 z-40 flex flex-col overflow-hidden pt-14"
      }
    >
      {isLight ? (
        <div className="pointer-events-none absolute inset-0">
          <LiquidGlassCanvas imageUrl={coverUrl} cornerRadius={0} light />
          <div className="absolute inset-0 bg-white/45 backdrop-blur-[2px]" />
        </div>
      ) : (
        <>
          {coverUrl && (
            <div
              className="pointer-events-none absolute inset-0 scale-110 bg-cover bg-center opacity-22 blur-[95px]"
              style={{ backgroundImage: `url(${coverUrl})` }}
            />
          )}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 26% 48%, rgba(251,191,36,0.12) 0%, " +
                "rgba(15,14,13,0.88) 54%, rgba(9,9,8,0.97) 100%)",
            }}
          />
        </>
      )}

      <div
        className={
          "absolute right-8 top-[100px] z-30 flex items-center gap-1.5 " +
          "opacity-30 transition-opacity duration-300 hover:opacity-100 focus-within:opacity-100"
        }
      >
        <div ref={lyricMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setLyricMenuOpen((v) => !v)}
            className={`ba-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ${
              lyricMenuOpen
                ? isLight
                  ? "bg-black/[0.09] text-zinc-950"
                  : "bg-white/15 text-white"
                : ghostIconTone
            }`}
            title="歌词样式设置"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
          {lyricMenuOpen && (
            <div
              className={
                `ba-popover-down absolute right-0 top-full z-50 mt-2 w-64 space-y-3 ` +
                `rounded-2xl p-4 text-xs shadow-2xl backdrop-blur-xl ` +
                (isLight
                  ? "border border-black/10 bg-white/95 text-zinc-800 shadow-black/15"
                  : "border border-white/12 bg-zinc-900/95 text-zinc-100 shadow-black/70")
              }
            >
              <div>
                <div className={`mb-1.5 text-[11px] font-medium ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
                  排版对齐
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: false, label: "左对齐" },
                      { id: true, label: "居中" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={String(opt.id)}
                      type="button"
                      onClick={() => updateLyricPrefs({ centered: opt.id })}
                      className={`ba-btn cursor-pointer rounded-full py-1 text-[11px] font-medium ${
                        lyricPrefs.centered === opt.id
                          ? isLight
                            ? "bg-zinc-900 text-white"
                            : "bg-amber-200/25 text-amber-100"
                          : isLight
                            ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.10]"
                            : "bg-white/[0.07] text-zinc-300 hover:bg-white/14"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className={`mb-1.5 text-[11px] font-medium ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
                  歌词字号
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: "compact", label: "紧凑" },
                      { id: "standard", label: "标准" },
                      { id: "large", label: "大字" },
                      { id: "xlarge", label: "超大" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateLyricPrefs({ scale: opt.id })}
                      className={`ba-btn cursor-pointer rounded-full py-1 text-[11px] font-medium ${
                        lyricPrefs.scale === opt.id
                          ? isLight
                            ? "bg-zinc-900 text-white"
                            : "bg-amber-200/25 text-amber-100"
                          : isLight
                            ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.10]"
                            : "bg-white/[0.07] text-zinc-300 hover:bg-white/14"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className={`mb-1.5 text-[11px] font-medium ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
                  字体字重
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "normal", label: "常规" },
                      { id: "semibold", label: "半粗" },
                      { id: "bold", label: "粗体" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateLyricPrefs({ weight: opt.id })}
                      className={`ba-btn cursor-pointer rounded-full py-1 text-[11px] font-medium ${
                        lyricPrefs.weight === opt.id
                          ? isLight
                            ? "bg-zinc-900 text-white"
                            : "bg-amber-200/25 text-amber-100"
                          : isLight
                            ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.10]"
                            : "bg-white/[0.07] text-zinc-300 hover:bg-white/14"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className={`mb-1.5 text-[11px] font-medium ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
                  歌词行距
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "tight", label: "紧凑" },
                      { id: "normal", label: "适中" },
                      { id: "relaxed", label: "宽松" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateLyricPrefs({ spacing: opt.id })}
                      className={`ba-btn cursor-pointer rounded-full py-1 text-[11px] font-medium ${
                        lyricPrefs.spacing === opt.id
                          ? isLight
                            ? "bg-zinc-900 text-white"
                            : "bg-amber-200/25 text-amber-100"
                          : isLight
                            ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.10]"
                            : "bg-white/[0.07] text-zinc-300 hover:bg-white/14"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-black/[0.06] pt-2.5">
                <div className="flex items-center justify-between">
                  <span className={`text-[11px] ${isLight ? "text-zinc-700" : "text-zinc-300"}`}>
                    非当前行景深模糊
                  </span>
                  <button
                    type="button"
                    onClick={() => updateLyricPrefs({ blur: !lyricPrefs.blur })}
                    className={`ba-btn cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                      lyricPrefs.blur
                        ? isLight
                          ? "bg-zinc-900 text-white"
                          : "bg-amber-200/25 text-amber-100"
                        : isLight
                          ? "bg-black/[0.06] text-zinc-500"
                          : "bg-white/[0.08] text-zinc-400"
                    }`}
                  >
                    {lyricPrefs.blur ? "开启" : "关闭"}
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className={`text-[11px] ${isLight ? "text-zinc-700" : "text-zinc-300"}`}>
                    逐字高亮光晕
                  </span>
                  <button
                    type="button"
                    onClick={() => updateLyricPrefs({ glow: !lyricPrefs.glow })}
                    className={`ba-btn cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                      lyricPrefs.glow
                        ? isLight
                          ? "bg-zinc-900 text-white"
                          : "bg-amber-200/25 text-amber-100"
                        : isLight
                          ? "bg-black/[0.06] text-zinc-500"
                          : "bg-white/[0.08] text-zinc-400"
                    }`}
                  >
                    {lyricPrefs.glow ? "开启" : "关闭"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCopyMode((v) => !v)}
          className={`ba-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ${
            copyMode
              ? isLight
                ? "bg-zinc-900 text-white"
                : "bg-amber-200/20 text-amber-200"
              : ghostIconTone
          }`}
          title={copyMode ? "退出划词复制模式" : "切换自由划词复制模式"}
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
        <LyricDualTogglePill
          showTranslation={showTranslation}
          showRomanization={showRomanization}
          onToggleTranslation={() => setShowTranslation((v) => !v)}
          onToggleRomanization={() => setShowRomanization((v) => !v)}
          isLight={isLight}
          accent="amber"
        />
        <button
          type="button"
          onClick={() =>
            void bitariaApi
              .toggleDesktopLyrics()
              .then((st) => setDesktopLyricsVisible(st.visible))
              .catch(() => {})
          }
          className={`ba-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ${
            desktopLyricsVisible
              ? isLight
                ? "bg-sky-500/15 text-sky-600"
                : "bg-sky-500/25 text-sky-300"
              : ghostIconTone
          }`}
          title="切换桌面悬浮歌词 (Ctrl+Shift+L)"
        >
          <Subtitles className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={actions.closeNowPlaying}
          className={`ba-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ${ghostIconTone}`}
          title="缩小返回主窗口"
        >
          <Minimize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <main
        className={
          "relative z-10 mx-auto grid min-h-0 w-full max-w-6xl flex-1 " +
          "grid-cols-12 items-center gap-12 px-10 py-6"
        }
      >
        <section className="group/stage col-span-6 flex flex-col items-start">
          <div className="relative flex items-center pt-6">
            <TonearmSvg
              playing={isPlaying && discAnim === "idle"}
              light={isLight}
              className="absolute -top-7 left-[342px] z-20"
            />

            <div className="relative flex items-center">
              <div className={`absolute left-[45%] z-0 ${discSlideCls}`}>
                <div
                  className={
                    "vinyl-spin flex h-[284px] w-[284px] items-center justify-center " +
                    "rounded-full bg-[radial-gradient(circle,#22201d_0%,#0c0b0a_42%,#1a1816_58%,#0a0908_100%)] " +
                    "shadow-2xl ring-1 ring-white/10 " +
                    (isPlaying && discAnim === "idle" ? "" : "[animation-play-state:paused]")
                  }
                >
                  <div
                    className={
                      "flex h-24 w-24 items-center justify-center overflow-hidden " +
                      "rounded-full bg-amber-300/20 ring-1 ring-amber-200/35"
                    }
                  >
                    {coverUrl ? (
                      <img src={coverUrl} alt="" className="h-full w-full object-cover opacity-80" />
                    ) : (
                      <Disc3 className="h-8 w-8 text-amber-200/70" />
                    )}
                    <div className="absolute h-3.5 w-3.5 rounded-full bg-stone-950 ring-2 ring-amber-100/80" />
                  </div>
                </div>
              </div>

              <div
                className={
                  "relative z-10 h-[304px] w-[304px] overflow-hidden rounded-xl " +
                "bg-stone-900 shadow-[0_32px_80px_rgba(0,0,0,0.8)] ring-1 ring-white/12"
              }
            >
              {coverUrl ? (
                <img src={coverUrl} alt={title} className="h-full w-full object-cover" />
              ) : (
                <div
                  className={
                    "flex h-full w-full items-center justify-center " +
                    "bg-gradient-to-br from-stone-800 to-stone-950"
                  }
                >
                  <Disc3 className="h-20 w-20 text-stone-600" />
                </div>
              )}
            </div>
            </div>
          </div>

          <div className="relative z-30 mt-7 w-full max-w-[440px]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  disabled={!providerTrack?.album_id}
                  onClick={() => {
                    if (providerTrack?.album_id) actions.openAlbum?.(providerTrack.album_id);
                  }}
                  className={`block max-w-full truncate text-left text-[11px] uppercase tracking-[0.22em] ${
                    isLight ? "text-amber-700/80" : "text-amber-300/80"
                  } ${providerTrack?.album_id ? "cursor-pointer hover:underline" : ""}`}
                >
                  {album}
                </button>
                <h1
                  className={`font-editorial mt-1 truncate text-2xl font-semibold tracking-tight ${
                    isLight ? "text-zinc-900" : "text-stone-50"
                  }`}
                >
                  {title}
                </h1>
                <div className={`mt-1 text-xs ${isLight ? "text-zinc-600" : "text-stone-400"}`}>
                  {providerTrack ? (
                    <ArtistTextLink
                      artists={providerTrack.artists}
                      artistIds={providerTrack.artist_ids}
                      onSelectArtist={actions.openArtist}
                    />
                  ) : (
                    <span className="block truncate">{artist}</span>
                  )}
                </div>
              </div>
              {providerTrack && (
                <div
                  className={
                    "mt-4 flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-300 " +
                    "group-hover/stage:opacity-100 focus-within:opacity-100"
                  }
                >
                  <TactileLikeButton
                    isLiked={isLiked}
                    onClick={() => actions.toggleLike(providerTrack)}
                    size="md"
                    isLight={isLight}
                  />
                  <button
                    type="button"
                    onClick={() => actions.openComments(providerTrack)}
                    className={
                      `ba-btn flex h-9 w-9 cursor-pointer items-center justify-center ` +
                      `rounded-full ${ghostIconTone}`
                    }
                    title="查看歌曲评论"
                  >
                    <MessageSquare className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="group/controls mt-5">
              <SmoothScrubBar
                positionMs={progress.position_ms}
                durationMs={durationMs}
                bufferedPct={
                  item?.source_type === "local_file"
                    ? 100
                    : durationMs > 0 && progress.buffered_ms != null
                      ? Math.min(100, (progress.buffered_ms / durationMs) * 100)
                      : 0
                }
                isLoading={progress.phase.state === "loading"}
                accent="amber"
                onSeek={actions.seek}
              />

              <div className="mt-5 flex items-center justify-between px-2">
                <button
                  type="button"
                  onClick={() => actions.cyclePlayMode(nextPlayMode(settings.play_mode))}
                  className={
                    `ba-btn flex h-10 w-10 cursor-pointer items-center justify-center rounded-full ` +
                    `${ghostIconTone} opacity-0 transition-opacity duration-300 ` +
                    `group-hover/controls:opacity-100 focus-visible:opacity-100`
                  }
                  title={
                    settings.play_mode === "shuffle"
                      ? "随机播放"
                      : settings.play_mode === "repeat_one"
                        ? "单曲循环"
                        : settings.play_mode === "repeat_all"
                          ? "列表循环"
                          : "顺序播放"
                  }
                >
                  {settings.play_mode === "shuffle" ? (
                    <Shuffle className="h-4 w-4" />
                  ) : settings.play_mode === "repeat_one" ? (
                    <Repeat1 className="h-4 w-4" />
                  ) : settings.play_mode === "repeat_all" ? (
                    <Repeat className="h-4 w-4" />
                  ) : (
                    <ListOrdered className="h-4 w-4" />
                  )}
                </button>

                <TactileSkipButton
                  direction="prev"
                  onClick={actions.prev}
                  size="lg"
                  isLight={isLight}
                  title="上一首"
                />

                <MorphPlayPauseButton
                  isPlaying={isPlaying}
                  onClick={actions.togglePlay}
                  size="lg"
                  variant="editorial"
                  isLight={isLight}
                />

                <TactileSkipButton
                  direction="next"
                  onClick={actions.next}
                  size="lg"
                  isLight={isLight}
                  title="下一首"
                />

                <button
                  type="button"
                  onClick={() => providerTrack && actions.startIntelligence(providerTrack)}
                  disabled={!providerTrack}
                  className={
                    `ba-btn flex h-10 w-10 cursor-pointer items-center justify-center rounded-full ` +
                    `${ghostIconTone} opacity-0 transition-opacity duration-300 ` +
                    `hover:text-rose-500 disabled:opacity-0 ` +
                    `group-hover/controls:opacity-100 group-hover/controls:disabled:opacity-30`
                  }
                  title="心动模式"
                >
                  <HeartPulse className="h-4 w-4" />
                </button>
              </div>

              <div
                className={
                  "mt-4 flex items-center justify-between gap-2 pt-2 transition-all duration-300 " +
                  "pointer-events-none translate-y-1 opacity-0 " +
                  "group-hover/controls:pointer-events-auto group-hover/controls:translate-y-0 " +
                  "group-hover/controls:opacity-100 focus-within:pointer-events-auto " +
                  "focus-within:translate-y-0 focus-within:opacity-100"
                }
              >
                <div className="flex items-center gap-1">
                  <SignalPathPopover
                    phase={progress.phase}
                    currentItem={item}
                    signalPath={progress.signal_path}
                    direction="up"
                    align="left"
                  />
                  <QualityPopover
                    currentTier={settings.quality_tier}
                    availableQualities={availableQualities}
                    showAiQualities={settings.show_ai_qualities}
                    onSelectTier={actions.setQuality}
                    onToggleAi={actions.setShowAiQualities}
                    direction="up"
                    align="left"
                  />
                </div>

                <div className="flex items-center gap-1">
                  {providerTrack && (
                    <button
                      type="button"
                      onClick={() => actions.addToPlaylist(providerTrack)}
                      className={
                        `ba-btn flex h-8 w-8 cursor-pointer items-center justify-center ` +
                        `rounded-full ${ghostIconTone}`
                      }
                      title="收藏到歌单"
                    >
                      <ListPlus className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={actions.openListenTogether}
                    className={
                      `ba-btn flex h-8 w-8 cursor-pointer items-center justify-center ` +
                      `rounded-full ${ghostIconTone}`
                    }
                    title="一起听"
                  >
                    <Users className="h-4 w-4" />
                  </button>
                  {actions.toggleQueueDrawer && (
                    <button
                      type="button"
                      onClick={actions.toggleQueueDrawer}
                      className={
                        `ba-btn flex h-8 w-8 cursor-pointer items-center justify-center ` +
                        `rounded-full ${ghostIconTone}`
                      }
                      title={`当前播放队列 (${ctx.queue.items.length})`}
                    >
                      <ListMusic className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="col-span-6 h-full min-h-0">
          <AmllLyricsView
            lyric={lyric}
            positionMs={progress.position_ms}
            showTranslation={showTranslation}
            showRomanization={showRomanization}
            copyMode={copyMode}
            centered={lyricPrefs.centered}
            lyricScale={lyricPrefs.scale}
            lyricWeight={lyricPrefs.weight}
            lyricSpacing={lyricPrefs.spacing}
            disableBlur={!lyricPrefs.blur}
            disableGlow={!lyricPrefs.glow}
            isLoading={progress.phase.state === "loading"}
            accentGlow="#fde68a"
            onSeek={actions.seek}
          />
        </section>
      </main>
    </div>
  );
}
