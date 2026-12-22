import { useState } from "react";
import {
  Disc3,
  Heart,
  Languages,
  ListMusic,
  Maximize2,
  MessageSquare,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Subtitles,
  Users,
} from "lucide-react";
import type { BitAriaPluginContextValue } from "../plugins/sdk";
import { usePluginManager } from "../plugins/registry";
import type { PlayMode } from "../types";
import { formatDurationMs } from "../utils/format";
import { AmllLyricsView } from "./AmllLyricsView";
import { QualityPopover, SignalPathPopover } from "./AudioPopovers";
import { LiquidGlassCanvas } from "./LiquidGlassCanvas";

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
  drawerTab: "queue" | "comments" | "together";
  desktopLyricsVisible: boolean;
  onToggleDrawerTab: (tab: "queue" | "comments" | "together") => void;
  onToggleDesktopLyrics: () => void;
}

export function RightStagePanel({
  ctx,
  drawerOpen,
  drawerTab,
  desktopLyricsVisible,
  onToggleDrawerTab,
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
        "relative hidden w-[348px] shrink-0 flex-col rounded-[24px] " +
        "bg-[var(--ba-bg-elevated)] p-5 shadow-2xl min-[900px]:flex xl:w-[380px]"
      }
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[24px]">
        <LiquidGlassCanvas imageUrl={coverUrl} cornerRadius={24} light={isLight} />
      </div>

      <div className="relative z-10 flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <button
            type="button"
            onClick={actions.openNowPlaying}
            className={
              "group relative h-[76px] w-[76px] shrink-0 overflow-hidden rounded-2xl " +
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
                <Disc3 className="h-8 w-8 text-zinc-600" />
              </div>
            )}
          </button>

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={actions.openNowPlaying}
              className="block w-full truncate text-left text-base font-semibold text-white hover:underline"
            >
              {title}
            </button>
            <div className="mt-0.5 truncate text-xs text-zinc-400">{artist}</div>
            <div className="mt-2.5 flex items-center gap-1.5">
              {providerTrack && (
                <>
                  <button
                    type="button"
                    onClick={() => actions.toggleLike(providerTrack)}
                    className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                      isLiked
                        ? "bg-rose-500/20 text-rose-400"
                        : "bg-white/[0.06] text-zinc-400 hover:text-white"
                    }`}
                    title={isLiked ? "取消红心" : "红心喜欢"}
                  >
                    <Heart className="h-3.5 w-3.5" fill={isLiked ? "currentColor" : "none"} />
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.startIntelligence(providerTrack)}
                    className={
                      "flex h-7 w-7 items-center justify-center rounded-full " +
                      "bg-white/[0.06] text-zinc-400 transition hover:text-rose-300"
                    }
                    title="开启心动模式"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setShowTranslation((v) => !v)}
                className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                  showTranslation
                    ? "bg-white/14 text-white"
                    : "bg-white/[0.06] text-zinc-500 hover:text-white"
                }`}
                title="切换双语译文"
              >
                <Languages className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onToggleDesktopLyrics}
                className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                  desktopLyricsVisible
                    ? "bg-sky-500/25 text-sky-300"
                    : "bg-white/[0.06] text-zinc-400 hover:text-white"
                }`}
                title="切换桌面悬浮歌词 (Ctrl+Shift+L)"
              >
                <Subtitles className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={actions.openNowPlaying}
          className={
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.08] " +
            "text-zinc-200 transition hover:bg-white/[0.18]"
          }
          title="放大进入沉浸播放页"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="relative z-10 my-3 min-h-0 flex-1 border-y border-white/[0.06]">
        <AmllLyricsView
          lyric={lyric}
          positionMs={progress.position_ms}
          showTranslation={showTranslation}
          compact
          onSeek={actions.seek}
        />
      </div>

      <div className="relative z-30 shrink-0 space-y-3 pt-1">
        <div className="flex items-center justify-between gap-2">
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
            align="right"
          />
        </div>

        <div className="flex items-center gap-2.5">
          <span className="w-9 text-[10px] tabular-nums text-zinc-500">
            {formatDurationMs(progress.position_ms)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(1, durationMs)}
            value={Math.min(progress.position_ms, Math.max(1, durationMs))}
            disabled={durationMs <= 0}
            onChange={(e) => actions.seek(Number(e.target.value))}
            className="range-slider h-1 flex-1 rounded-full bg-white/15"
          />
          <span className="w-9 text-right text-[10px] tabular-nums text-zinc-500">
            {formatDurationMs(durationMs)}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => actions.cyclePlayMode(nextPlayMode(settings.play_mode))}
            className={
              "flex h-8 w-8 items-center justify-center rounded-full " +
              "text-zinc-400 hover:bg-white/8 hover:text-white"
            }
            title={playModeTitle(settings.play_mode)}
          >
            {settings.play_mode === "shuffle" ? (
              <Shuffle className="h-4 w-4" />
            ) : settings.play_mode === "repeat_one" ? (
              <Repeat1 className="h-4 w-4" />
            ) : (
              <Repeat className="h-4 w-4" />
            )}
          </button>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={actions.prev}
              className="text-zinc-300 transition hover:text-white"
              title="上一首 (Alt+←)"
            >
              <SkipBack className="h-4 w-4" fill="currentColor" />
            </button>
            <button
              type="button"
              onClick={actions.togglePlay}
              className={
                "flex h-10 w-10 items-center justify-center rounded-full " +
                "bg-white text-zinc-950 shadow-lg transition hover:scale-105"
              }
              title="播放 / 暂停 (Space)"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" fill="currentColor" />
              ) : (
                <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
              )}
            </button>
            <button
              type="button"
              onClick={actions.next}
              className="text-zinc-300 transition hover:text-white"
              title="下一首 (Alt+→)"
            >
              <SkipForward className="h-4 w-4" fill="currentColor" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleDrawerTab("queue")}
              className={`flex h-8 items-center gap-1 rounded-full px-2 text-[11px] transition ${
                drawerOpen && drawerTab === "queue"
                  ? "bg-white/15 text-white"
                  : "text-zinc-400 hover:bg-white/8 hover:text-white"
              }`}
              title="播放队列"
            >
              <ListMusic className="h-3.5 w-3.5" />
              <span className="tabular-nums">{queue.items.length}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleDrawerTab("comments")}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                drawerOpen && drawerTab === "comments"
                  ? "bg-white/15 text-white"
                  : "text-zinc-400 hover:bg-white/8 hover:text-white"
              }`}
              title="评论区"
            >
              <MessageSquare className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onToggleDrawerTab("together")}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                drawerOpen && drawerTab === "together"
                  ? "bg-sky-500/25 text-sky-300"
                  : "text-zinc-400 hover:bg-white/8 hover:text-white"
              }`}
              title="一起听"
            >
              <Users className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
