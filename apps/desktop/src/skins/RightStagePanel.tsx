import { useEffect, useRef, useState } from "react";
import {
  Disc3,
  HeartPulse,
  ListMusic,
  ListOrdered,
  Maximize2,
  MessageSquare,
  Repeat,
  Repeat1,
  Shuffle,
  Subtitles,
  Users,
} from "lucide-react";
import type { BitAriaPluginContextValue } from "../plugins/sdk";
import { usePluginManager } from "../plugins/registry";
import type { PlayMode } from "../types";
import { useProviderCapabilities } from "../utils/useProviderCapabilities";
import { ArtistTextLink } from "../components/ArtistTextLink";
import { TrackInsightPopover } from "../components/TrackInsightPopover";
import {
  LyricDualTogglePill,
  MorphPlayPauseButton,
  TactileLikeButton,
  TactileSkipButton,
} from "../ui/PlaybackMotionControls";
import { AmllLyricsView } from "./AmllLyricsView";
import { QualityPopover, SignalPathPopover } from "./AudioPopovers";
import { DspQuickPopover } from "../ui/dsp/DspQuickPopover";
import { LiquidGlassCanvas } from "./LiquidGlassCanvas";
import { SmoothScrubBar } from "./SmoothScrubBar";
import { useTrackOnlineCount } from "../hooks/useTrackChorus";

const MODE_ORDER: PlayMode[] = ["sequential", "repeat_all", "repeat_one", "shuffle"];

function nextPlayMode(mode: PlayMode): PlayMode {
  const idx = MODE_ORDER.indexOf(mode);
  return MODE_ORDER[(idx + 1) % MODE_ORDER.length];
}

function playModeTitle(mode: PlayMode): string {
  if (mode === "repeat_one") return "单曲循环";
  if (mode === "repeat_all") return "列表循环";
  if (mode === "shuffle") return "随机播放";
  return "顺序播放";
}

interface RightStagePanelProps {
  ctx: BitAriaPluginContextValue;
  drawerOpen: boolean;
  desktopLyricsVisible: boolean;
  onToggleQueueDrawer: () => void;
  onToggleDesktopLyrics: () => void;
}

export function RightStagePanel({
  ctx,
  drawerOpen,
  desktopLyricsVisible,
  onToggleQueueDrawer,
  onToggleDesktopLyrics,
}: RightStagePanelProps) {
  const [showTranslation, setShowTranslation] = useState(true);
  const [showRomanization, setShowRomanization] = useState(false);
  const titleWrapRef = useRef<HTMLDivElement | null>(null);
  const titleMeasureRef = useRef<HTMLSpanElement | null>(null);
  const [titleOverflowPx, setTitleOverflowPx] = useState(0);
  const { activeTheme } = usePluginManager();
  const { anyCapability } = useProviderCapabilities();
  const isLight = activeTheme.colorScheme === "light";
  const { progress, queue, settings, lyric, availableQualities, localTrackMap, likedIds, actions } = ctx;
  const item = progress.current_item;
  const ghostIconTone = isLight
    ? "text-zinc-600 hover:bg-black/[0.06] hover:text-zinc-950"
    : "text-zinc-400 hover:bg-white/[0.10] hover:text-white";
  const providerTrack = item?.source_type === "provider_track" ? item.track : null;
  const localEntry = item?.source_type === "local_file" ? localTrackMap.get(item.path) ?? null : null;

  const title =
    providerTrack?.title ??
    localEntry?.title ??
    (item?.source_type === "local_file"
      ? (item.title ?? item.path.split(/[\\/]/).pop() ?? "本地曲目")
      : "准备聆听");
  const localArtist = localEntry && localEntry.artists.length > 0 ? localEntry.artists.join(" / ") : null;
  const artist = providerTrack?.artists.join(" / ") ?? localArtist ?? "点击左侧任意曲目或漫游开始播放";
  const coverUrl = providerTrack?.cover_url ?? null;
  const durationMs = progress.duration_ms ?? providerTrack?.duration_ms ?? localEntry?.duration_ms ?? 0;
  const isPlaying = progress.phase.state === "playing";
  const isLiked = providerTrack !== null && likedIds.has(providerTrack.id);
  const onlineCountText = useTrackOnlineCount();

  useEffect(() => {
    const check = () => {
      const wrap = titleWrapRef.current;
      const inner = titleMeasureRef.current;
      if (!wrap || !inner) {
        setTitleOverflowPx(0);
        return;
      }
      const diff = inner.scrollWidth - wrap.clientWidth;
      setTitleOverflowPx(diff > 4 ? Math.ceil(diff) : 0);
    };
    check();
    const ro = new ResizeObserver(check);
    if (titleWrapRef.current) ro.observe(titleWrapRef.current);
    return () => ro.disconnect();
  }, [title]);

  return (
    <aside
      className={
        "relative flex w-[268px] shrink-0 flex-col rounded-[24px] " +
        "bg-[var(--ba-bg-elevated)] p-4 shadow-2xl transition-[width] duration-300 " +
        "[transition-timing-function:var(--ba-ease-s)] md:w-[320px] md:p-5 lg:w-[348px] xl:w-[380px]"
      }
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[24px]">
        <LiquidGlassCanvas imageUrl={coverUrl} cornerRadius={24} light={isLight} />
      </div>

      <div className="group/stage relative z-10 flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button
            type="button"
            onClick={actions.openNowPlaying}
            className={
              "group relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl " +
              "bg-zinc-900 shadow-xl ring-1 ring-white/12"
            }
            title="展开黑胶沉浸播放页"
          >
            {coverUrl ? (
              <img
                src={coverUrl}
                alt={title}
                className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Disc3 className="h-7 w-7 text-zinc-600" />
              </div>
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div ref={titleWrapRef} className="w-full overflow-hidden">
              <button
                type="button"
                onClick={actions.openNowPlaying}
                className={
                  "block w-full cursor-pointer whitespace-nowrap text-left text-[15px] " +
                  "font-semibold text-white hover:underline"
                }
              >
                <span
                  ref={titleMeasureRef}
                  style={
                    titleOverflowPx > 0
                      ? ({
                          "--ba-marquee-shift": `-${titleOverflowPx + 16}px`,
                          animationDuration: `${Math.max(6, Math.round((titleOverflowPx + 40) / 22))}s`,
                        } as React.CSSProperties)
                      : undefined
                  }
                  className={titleOverflowPx > 0 ? "ba-title-marquee inline-block" : "inline-block"}
                >
                  {title}
                </span>
              </button>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-400">
              <div className="min-w-0 flex-1 truncate">
                {providerTrack ? (
                  <ArtistTextLink
                    artists={providerTrack.artists}
                    artistIds={providerTrack.artist_ids}
                    className="hover:text-white"
                    onSelectArtist={actions.openArtist}
                  />
                ) : (
                  <span className="block truncate">{artist}</span>
                )}
              </div>
              {onlineCountText && (
                <span
                  className={
                    "inline-flex shrink-0 items-center gap-1 text-[10.5px] tabular-nums " +
                    (isLight ? "text-emerald-700/80" : "text-emerald-300/80")
                  }
                  title="当前同曲实时在听人数"
                >
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  <span>{onlineCountText}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div
          className={
            "pointer-events-none absolute right-0 top-1/2 z-20 flex -translate-y-1/2 items-center gap-1 " +
            "rounded-full px-1.5 py-1 opacity-0 backdrop-blur-md transition-opacity duration-200 " +
            "group-hover/stage:pointer-events-auto group-hover/stage:opacity-100 " +
            "focus-within:pointer-events-auto focus-within:opacity-100 " +
            (isLight
              ? "bg-white/85 shadow-sm ring-1 ring-black/[0.06]"
              : "bg-zinc-900/85 ring-1 ring-white/10")
          }
        >
          <LyricDualTogglePill
            showTranslation={showTranslation}
            showRomanization={showRomanization}
            onToggleTranslation={() => setShowTranslation((v) => !v)}
            onToggleRomanization={() => setShowRomanization((v) => !v)}
            isLight={isLight}
          />
          <button
            type="button"
            onClick={onToggleDesktopLyrics}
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
            onClick={actions.openNowPlaying}
            className={`ba-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ${ghostIconTone}`}
            title="放大进入沉浸播放页"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="relative z-10 mt-3 min-h-0 flex-1 border-t border-white/[0.06]">
        <AmllLyricsView
          lyric={lyric}
          positionMs={progress.position_ms}
          isPlaying={isPlaying}
          showTranslation={showTranslation}
          showRomanization={showRomanization}
          isLoading={progress.phase.state === "loading"}
          compact
          onSeek={actions.seek}
        />
      </div>

      <div className="relative z-30 shrink-0 space-y-2 pt-2">
        <div className="group/toolbar relative pt-1">
          <div
            className={
              "absolute bottom-full inset-x-0 flex items-center justify-between gap-2 pb-1.5 " +
              "transition-all duration-200 pointer-events-none translate-y-1 opacity-0 " +
              "group-hover/toolbar:pointer-events-auto group-hover/toolbar:translate-y-0 " +
              "group-hover/toolbar:opacity-100 focus-within:pointer-events-auto " +
              "focus-within:translate-y-0 focus-within:opacity-100 " +
              "has-[[data-ba-popover-open=true]]:pointer-events-auto " +
              "has-[[data-ba-popover-open=true]]:translate-y-0 " +
              "has-[[data-ba-popover-open=true]]:opacity-100"
            }
          >
            <div
              className={
                "flex w-full items-center justify-between gap-2 rounded-full px-2 py-1 backdrop-blur-md " +
                (isLight
                  ? "bg-white/85 shadow-sm ring-1 ring-black/[0.06]"
                  : "bg-zinc-900/85 ring-1 ring-white/10")
              }
            >
          <div className="flex items-center gap-0.5">
            {providerTrack && <TrackInsightPopover track={providerTrack} />}
            {providerTrack && anyCapability.comments && (
              <button
                type="button"
                onClick={() => actions.openComments(providerTrack)}
                className={
                  `ba-btn flex h-7 w-7 cursor-pointer items-center justify-center ` +
                  `rounded-full ${ghostIconTone}`
                }
                title="查看歌曲评论"
              >
                <MessageSquare className="h-3.5 w-3.5" />
              </button>
            )}
            {anyCapability.listen_together && (
              <button
                type="button"
                onClick={actions.openListenTogether}
                className={
                  `ba-btn flex h-7 w-7 cursor-pointer items-center justify-center ` +
                  `rounded-full ${ghostIconTone}`
                }
                title="一起听"
              >
                <Users className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleQueueDrawer}
              className={
                `ba-btn flex h-7 w-7 cursor-pointer items-center justify-center rounded-full ` +
                (drawerOpen
                  ? isLight
                    ? "bg-black/[0.08] text-zinc-950"
                    : "bg-white/15 text-white"
                  : ghostIconTone)
              }
              title={`当前播放队列 (${queue.items.length})`}
            >
              <ListMusic className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-1">
            <SignalPathPopover
              phase={progress.phase}
              currentItem={item}
              signalPath={progress.signal_path}
              direction="up"
              align="right"
            />
            <QualityPopover
              currentTier={settings.quality_tier}
              authoritativeFormat={progress.signal_path.authoritative_format}
              availableQualities={availableQualities}
              showAiQualities={settings.show_ai_qualities}
              onSelectTier={actions.setQuality}
              onToggleAi={actions.setShowAiQualities}
              direction="up"
              align="right"
            />
            <DspQuickPopover direction="up" align="right" />
          </div>
          </div>
        </div>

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
          accent="theme"
          onSeek={actions.seek}
        />
        </div>

        <div className="flex items-center justify-between px-1 pb-0.5">
          <button
            type="button"
            onClick={() =>
              actions.advancePlayMode
                ? actions.advancePlayMode()
                : actions.cyclePlayMode(nextPlayMode(settings.play_mode))
            }
            className={
              "ba-btn flex h-9 w-9 cursor-pointer items-center justify-center rounded-full " +
              (ctx.heartbeatActive
                ? "bg-rose-500/20 text-rose-500 ring-1 ring-rose-500/40 " +
                  "shadow-[0_0_12px_rgba(244,63,94,0.35)]"
                : ghostIconTone)
            }
            title={
              ctx.heartbeatActive
                ? "心动模式（下一首进入心动歌单 · 点击切回顺序播放）"
                : settings.play_mode === "shuffle" && ctx.heartbeatAvailable
                  ? "随机播放（点击切换心动模式）"
                  : playModeTitle(settings.play_mode)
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
            size="md"
            isLight={isLight}
            title="上一首 (Alt+←)"
          />

          <MorphPlayPauseButton
            isPlaying={isPlaying}
            onClick={actions.togglePlay}
            size="md"
            variant="panel"
            isLight={isLight}
            title="播放 / 暂停 (Space)"
          />

          <TactileSkipButton
            direction="next"
            onClick={actions.next}
            size="md"
            isLight={isLight}
            title="下一首 (Alt+→)"
          />

          {providerTrack ? (
            <TactileLikeButton
              isLiked={isLiked}
              onClick={() => actions.toggleLike(providerTrack)}
              size="sm"
              isLight={isLight}
            />
          ) : (
            <div className="h-9 w-9" />
          )}
        </div>
      </div>
    </aside>
  );
}
