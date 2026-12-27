import { useEffect, useRef, useState } from "react";
import {
  AudioWaveform,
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
import { extractCoverVinylPalette, type CoverVinylPalette } from "../plugins/monet";
import type { SlotComponentProps } from "../plugins/sdk";
import { usePluginManager } from "../plugins/registry";
import type { PlayMode } from "../types";
import { useLyricSettings } from "../utils/lyricSettingsStore";
import { useProviderCapabilities } from "../utils/useProviderCapabilities";
import { ArtistTextLink } from "../components/ArtistTextLink";
import {
  LyricDualTogglePill,
  MorphPlayPauseButton,
  TactileLikeButton,
  TactileSkipButton,
} from "../ui/PlaybackMotionControls";
import { TonearmSvg } from "../ui/TonearmSvg";
import { VinylDisc } from "../ui/VinylDisc";
import { LyricQuickPopover } from "../ui/LyricQuickPopover";
import { AmllLyricsView } from "./AmllLyricsView";
import { QualityPopover, SignalPathPopover } from "./AudioPopovers";
import { AudioSpectrumCanvas, useVisualizerMode } from "../ui/dsp/AudioSpectrumCanvas";
import { DspQuickPopover } from "../ui/dsp/DspQuickPopover";
import { LiquidGlassCanvas } from "./LiquidGlassCanvas";
import { SmoothScrubBar } from "./SmoothScrubBar";
import { useTrackOnlineCount } from "../hooks/useTrackChorus";

const MODE_ORDER: PlayMode[] = ["sequential", "repeat_all", "repeat_one", "shuffle"];

function nextPlayMode(mode: PlayMode): PlayMode {
  return MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
}

export function VinylNowPlayingSkin({ ctx }: SlotComponentProps) {
  const [showTranslation, setShowTranslation] = useState(true);
  const [showRomanization, setShowRomanization] = useState(false);
  const [copyMode, setCopyMode] = useState(false);
  const [desktopLyricsVisible, setDesktopLyricsVisible] = useState(false);
  const [lyricMenuOpen, setLyricMenuOpen] = useState(false);
  const lyricMenuRef = useRef<HTMLDivElement | null>(null);
  const { activeTheme } = usePluginManager();
  const onlineCountText = useTrackOnlineCount();
  const { anyCapability } = useProviderCapabilities();
  const isLight = activeTheme.colorScheme === "light";
  const lyricSettings = useLyricSettings();
  const [fluidPalette, setFluidPalette] = useState<CoverVinylPalette | null>(null);
  const [vizMode, cycleVizMode] = useVisualizerMode();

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
  useEffect(() => {
    if (lyricSettings.bgStyle !== "fluidMesh") return undefined;
    let alive = true;
    void extractCoverVinylPalette(coverUrl).then((p) => {
      if (alive) setFluidPalette(p);
    });
    return () => {
      alive = false;
    };
  }, [coverUrl, lyricSettings.bgStyle]);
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
    if (trackKey === "empty") return undefined;
    if (prevTrackRef.current === "empty") {
      prevTrackRef.current = trackKey;
      return undefined;
    }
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
      {lyricSettings.bgStyle === "minimal" ? null : lyricSettings.bgStyle === "fluidMesh" ? (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div
            className="vinyl-spin absolute -left-[20%] -top-[25%] h-[150%] w-[150%] blur-[110px]"
            style={{
              animationDuration: "34s",
              animationPlayState: isPlaying ? "running" : "paused",
              opacity: isLight ? 0.36 : 0.42,
              background:
                `radial-gradient(circle at 28% 32%, ${fluidPalette?.primary ?? "#f472b6"} 0%, transparent 46%), ` +
                `radial-gradient(circle at 74% 36%, ${fluidPalette?.accent ?? "#38bdf8"} 0%, transparent 48%), ` +
                `radial-gradient(circle at 52% 76%, ${fluidPalette?.secondary ?? "#fbbf24"} 0%, transparent 50%)`,
            }}
          />
          <div
            className={`absolute inset-0 ${isLight ? "bg-white/55" : "bg-black/48"}`}
          />
        </div>
      ) : isLight ? (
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
          "transition-opacity duration-300 hover:opacity-100 " +
          (lyricMenuOpen ? "opacity-100" : "opacity-30")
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
            title="沉浸外观与歌词设置"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
          {lyricMenuOpen && <LyricQuickPopover isLight={isLight} />}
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
              progressRatio={durationMs > 0 ? progress.position_ms / durationMs : 0}
              light={isLight}
              className="absolute -top-[24px] left-[329px] z-20"
            />

            <div className="relative flex items-center">
              <div className={`absolute left-[45%] z-0 ${discSlideCls}`}>
                <VinylDisc
                  coverUrl={coverUrl}
                  title={title}
                  spinning={isPlaying && discAnim === "idle"}
                  sizeClassName="h-[284px] w-[284px]"
                  labelPct="36%"
                  light={isLight}
                />
              </div>

              <div
                className={
                  "relative z-10 h-[304px] w-[304px] overflow-hidden rounded-xl bg-stone-900 " +
                  (isLight
                    ? "shadow-[0_14px_32px_rgba(0,0,0,0.16)] ring-1 ring-black/8"
                    : "shadow-[0_20px_48px_rgba(0,0,0,0.48)] ring-1 ring-white/12")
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
                <div
                  className={
                    `mt-1 flex items-center gap-2.5 text-xs ` +
                    (isLight ? "text-zinc-600" : "text-stone-400")
                  }
                >
                  <div className="min-w-0 truncate">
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
                  {onlineCountText && (
                    <span
                      className={
                        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 " +
                        "text-[11px] tabular-nums " +
                        (isLight
                          ? "bg-emerald-500/10 text-emerald-700"
                          : "bg-emerald-400/10 text-emerald-300/90")
                      }
                      title="当前同曲实时在听人数"
                    >
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                      <span>{onlineCountText}</span>
                    </span>
                  )}
                </div>
              </div>
              {providerTrack && (
                <div
                  className={
                    "mt-4 flex shrink-0 items-center gap-1 opacity-0 transition-opacity duration-300 " +
                    "group-hover/stage:opacity-100"
                  }
                >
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
                  onClick={() =>
                    actions.advancePlayMode
                      ? actions.advancePlayMode()
                      : actions.cyclePlayMode(nextPlayMode(settings.play_mode))
                  }
                  className={
                    "ba-btn flex h-10 w-10 cursor-pointer items-center justify-center rounded-full " +
                    (ctx.heartbeatActive
                      ? "bg-rose-500/20 text-rose-400 ring-1 ring-rose-500/40 " +
                        "shadow-[0_0_14px_rgba(244,63,94,0.35)]"
                      : ghostIconTone)
                  }
                  title={
                    ctx.heartbeatActive
                      ? "心动模式（下一首进入心动歌单 · 点击切回顺序播放）"
                      : settings.play_mode === "shuffle" && ctx.heartbeatAvailable
                        ? "随机播放（点击切换心动模式）"
                        : settings.play_mode === "shuffle"
                          ? "随机播放"
                          : settings.play_mode === "repeat_one"
                            ? "单曲循环"
                            : settings.play_mode === "repeat_all"
                              ? "列表循环"
                              : "顺序播放"
                  }
                >
                  {ctx.heartbeatActive ? (
                    <HeartPulse className="h-4 w-4" />
                  ) : settings.play_mode === "shuffle" ? (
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

                {providerTrack ? (
                  <TactileLikeButton
                    isLiked={isLiked}
                    onClick={() => actions.toggleLike(providerTrack)}
                    size="md"
                    isLight={isLight}
                  />
                ) : (
                  <div className="h-10 w-10" />
                )}
              </div>

              <div
                className={
                  "mt-4 flex items-center justify-between gap-2 pt-2 transition-all duration-300 " +
                  "pointer-events-none translate-y-1 opacity-0 " +
                  "group-hover/controls:pointer-events-auto group-hover/controls:translate-y-0 " +
                  "group-hover/controls:opacity-100 focus-within:pointer-events-auto " +
                  "focus-within:translate-y-0 focus-within:opacity-100 " +
                  "has-[[data-ba-popover-open=true]]:pointer-events-auto " +
                  "has-[[data-ba-popover-open=true]]:translate-y-0 " +
                  "has-[[data-ba-popover-open=true]]:opacity-100"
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
                    authoritativeFormat={progress.signal_path.authoritative_format}
                    availableQualities={availableQualities}
                    showAiQualities={settings.show_ai_qualities}
                    onSelectTier={actions.setQuality}
                    onToggleAi={actions.setShowAiQualities}
                    direction="up"
                    align="left"
                  />
                  <DspQuickPopover direction="up" align="left" />
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={cycleVizMode}
                    className={
                      `ba-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ` +
                      (vizMode === "off" ? ghostIconTone : "ba-accent-soft")
                    }
                    title={
                      vizMode === "bars"
                        ? "实时频谱：纤细律动条（点击切换居中镜像）"
                        : vizMode === "mirror"
                          ? "实时频谱：居中镜像条（点击切换流体丝带）"
                          : vizMode === "wave"
                            ? "实时频谱：双层流体丝带（点击关闭）"
                            : "实时频谱已关闭（点击开启）"
                    }
                  >
                    <AudioWaveform className="h-4 w-4" />
                  </button>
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
                  {anyCapability.listen_together && (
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
                  )}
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
            isPlaying={isPlaying}
            showTranslation={showTranslation}
            showRomanization={showRomanization}
            copyMode={copyMode}
            isLoading={progress.phase.state === "loading"}
            accentGlow="#fde68a"
            onSeek={actions.seek}
          />
        </section>
      </main>

      {vizMode !== "off" && (
        <div className="pointer-events-none absolute inset-x-6 bottom-0 z-10 h-14 opacity-80">
          <AudioSpectrumCanvas
            isPlaying={isPlaying}
            mode={vizMode}
            tintHex={isLight ? undefined : "#fde68a"}
          />
        </div>
      )}
    </div>
  );
}
