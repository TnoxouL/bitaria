import { useState } from "react";
import {
  Disc3,
  Heart,
  HeartPulse,
  Languages,
  ListMusic,
  ListOrdered,
  Maximize2,
  MessageSquare,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Subtitles,
  Users,
} from "lucide-react";
import type { BitAriaPluginContextValue } from "../plugins/sdk";
import { usePluginManager } from "../plugins/registry";
import type { PlayMode } from "../types";
import { ArtistTextLink } from "../components/ArtistTextLink";
import { AmllLyricsView } from "./AmllLyricsView";
import { QualityPopover, SignalPathPopover } from "./AudioPopovers";
import { LiquidGlassCanvas } from "./LiquidGlassCanvas";
import { SmoothScrubBar } from "./SmoothScrubBar";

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
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const { progress, queue, settings, lyric, availableQualities, localTrackMap, likedIds, actions } = ctx;
  const item = progress.current_item;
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

      <div className="relative z-10 flex items-center justify-between gap-3">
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
            <button
              type="button"
              onClick={actions.openNowPlaying}
              className={
                "block w-full cursor-pointer truncate text-left text-[15px] " +
                "font-semibold text-white hover:underline"
              }
            >
              {title}
            </button>
            <div className="mt-0.5 text-xs text-zinc-400">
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
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setShowTranslation((v) => !v)}
            className={`ba-btn flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] ${
              showTranslation
                ? "bg-white/14 text-white"
                : "bg-white/[0.06] text-zinc-400 hover:text-white"
            }`}
            title="切换双语译文"
          >
            <Languages className="h-3.5 w-3.5" />
            <span>译</span>
          </button>
          <button
            type="button"
            onClick={onToggleDesktopLyrics}
            className={`ba-btn flex h-8 w-8 items-center justify-center rounded-full ${
              desktopLyricsVisible
                ? "bg-sky-500/25 text-sky-300"
                : "bg-white/[0.06] text-zinc-400 hover:text-white"
            }`}
            title="切换桌面悬浮歌词 (Ctrl+Shift+L)"
          >
            <Subtitles className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={actions.openNowPlaying}
            className={
              "ba-btn flex h-8 w-8 items-center justify-center rounded-full " +
              "bg-white/[0.08] text-zinc-200 hover:bg-white/[0.16]"
            }
            title="放大进入沉浸播放页"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="relative z-10 my-3 min-h-0 flex-1 border-y border-white/[0.06]">
        <AmllLyricsView
          lyric={lyric}
          positionMs={progress.position_ms}
          showTranslation={showTranslation}
          isLoading={progress.phase.state === "loading"}
          compact
          onSeek={actions.seek}
        />
      </div>

      <div className="relative z-30 shrink-0 space-y-3 pt-0.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {providerTrack && (
              <>
                <button
                  type="button"
                  onClick={() => actions.toggleLike(providerTrack)}
                  className={`ba-btn flex h-7 w-7 items-center justify-center rounded-full ${
                    isLiked
                      ? "bg-rose-500/20 text-rose-400"
                      : "bg-white/[0.05] text-zinc-400 hover:bg-white/10 hover:text-white"
                  }`}
                  title={isLiked ? "取消红心" : "红心喜欢"}
                >
                  <Heart className="h-3.5 w-3.5" fill={isLiked ? "currentColor" : "none"} />
                </button>
                <button
                  type="button"
                  onClick={() => actions.openComments(providerTrack)}
                  className={
                    "ba-btn flex h-7 w-7 items-center justify-center rounded-full " +
                    "bg-white/[0.05] text-zinc-400 hover:bg-white/10 hover:text-white"
                  }
                  title="查看歌曲评论"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
          <QualityPopover
            currentTier={settings.quality_tier}
            availableQualities={availableQualities}
            showAiQualities={settings.show_ai_qualities}
            onSelectTier={actions.setQuality}
            onToggleAi={actions.setShowAiQualities}
            direction="up"
            align="right"
          />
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

        <div className="flex items-center justify-between px-1">
          <button
            type="button"
            onClick={() => actions.cyclePlayMode(nextPlayMode(settings.play_mode))}
            className={
              "ba-btn flex h-9 w-9 items-center justify-center rounded-full " +
              "text-zinc-400 hover:bg-white/8 hover:text-white"
            }
            title={playModeTitle(settings.play_mode)}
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

          <button
            type="button"
            onClick={actions.prev}
            className={
              "ba-btn flex h-9 w-9 items-center justify-center rounded-full " +
              "text-zinc-200 hover:bg-white/8 hover:text-white"
            }
            title="上一首 (Alt+←)"
          >
            <SkipBack className="h-5 w-5" fill="currentColor" />
          </button>

          <button
            type="button"
            onClick={actions.togglePlay}
            className={
              "ba-btn flex h-12 w-12 items-center justify-center rounded-full " +
              "bg-white text-zinc-950 shadow-lg hover:scale-105"
            }
            title="播放 / 暂停 (Space)"
          >
            {isPlaying ? (
              <Pause className="h-5 w-5" fill="currentColor" />
            ) : (
              <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
            )}
          </button>

          <button
            type="button"
            onClick={actions.next}
            className={
              "ba-btn flex h-9 w-9 items-center justify-center rounded-full " +
              "text-zinc-200 hover:bg-white/8 hover:text-white"
            }
            title="下一首 (Alt+→)"
          >
            <SkipForward className="h-5 w-5" fill="currentColor" />
          </button>

          <button
            type="button"
            onClick={onToggleQueueDrawer}
            className={`ba-btn flex h-9 items-center gap-1 rounded-full px-2 text-[11px] ${
              drawerOpen
                ? "bg-white/15 text-white"
                : "text-zinc-400 hover:bg-white/8 hover:text-white"
            }`}
            title="当前播放队列"
          >
            <ListMusic className="h-4 w-4" />
            <span className="tabular-nums">{queue.items.length}</span>
          </button>
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5">
          <SignalPathPopover
            phase={progress.phase}
            currentItem={item}
            signalPath={progress.signal_path}
            direction="up"
            align="left"
          />
          <div className="flex items-center gap-1.5">
            {providerTrack && (
              <button
                type="button"
                onClick={() => actions.startIntelligence(providerTrack)}
                className={
                  "ba-btn flex h-7 items-center gap-1 rounded-full bg-white/[0.05] " +
                  "px-2.5 text-[11px] text-zinc-300 hover:bg-white/12 hover:text-rose-300"
                }
                title="开启心动模式"
              >
                <HeartPulse className="h-3.5 w-3.5" />
                <span>心动</span>
              </button>
            )}
            <button
              type="button"
              onClick={actions.openListenTogether}
              className={
                "ba-btn flex h-7 items-center gap-1 rounded-full bg-white/[0.05] " +
                "px-2.5 text-[11px] text-zinc-300 hover:bg-white/12 hover:text-white"
              }
              title="在左侧打开一起听"
            >
              <Users className="h-3.5 w-3.5" />
              <span>一起听</span>
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
