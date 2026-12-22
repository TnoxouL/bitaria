import { useState } from "react";
import {
  ChevronDown,
  Disc3,
  Heart,
  Languages,
  ListPlus,
  MessageSquare,
  Minus,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Users,
  X,
} from "lucide-react";
import { bitariaApi } from "../api";
import type { SlotComponentProps } from "../plugins/sdk";
import { formatDurationMs } from "../utils/format";
import { AmllLyricsView } from "./AmllLyricsView";
import { QualityPopover, SignalPathPopover } from "./AudioPopovers";

export function VinylNowPlayingSkin({ ctx }: SlotComponentProps) {
  const [showTranslation, setShowTranslation] = useState(true);
  const [showRomanization, setShowRomanization] = useState(false);

  const { progress, settings, lyric, availableQualities, localTrackMap, likedIds, actions } = ctx;
  const item = progress.current_item;
  const providerTrack = item?.source_type === "provider_track" ? item.track : null;
  const localEntry = item?.source_type === "local_file" ? localTrackMap.get(item.path) ?? null : null;

  const title =
    providerTrack?.title ??
    localEntry?.title ??
    (item?.source_type === "local_file" ? (item.title ?? item.path.split(/[\\/]/).pop() ?? "本地曲目") : "未在播放");
  const localArtist = localEntry && localEntry.artists.length > 0 ? localEntry.artists.join(" / ") : null;
  const artist = providerTrack?.artists.join(" / ") ?? localArtist ?? "BitAria";
  const album = providerTrack?.album ?? localEntry?.album ?? "高解析音频直通";
  const coverUrl = providerTrack?.cover_url ?? null;
  const durationMs = progress.duration_ms ?? providerTrack?.duration_ms ?? localEntry?.duration_ms ?? 0;
  const isPlaying = progress.phase.state === "playing";
  const isLiked = providerTrack !== null && likedIds.has(providerTrack.id);

  return (
    <div className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[#0e0d0c] text-stone-100">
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

      <header
        data-tauri-drag-region
        onMouseDown={(e) => {
          if (e.button === 0 && (e.target as HTMLElement).closest("button, input, a") === null) {
            void bitariaApi.windowStartDragging("main");
          }
        }}
        className="relative z-20 flex h-14 shrink-0 select-none items-center justify-between px-7"
      >
        <button
          type="button"
          onClick={actions.closeNowPlaying}
          className={
            "flex items-center gap-2 rounded-full bg-white/[0.06] px-3.5 py-1.5 text-xs " +
            "tracking-wider text-stone-300 transition hover:bg-white/[0.12] hover:text-amber-100"
          }
        >
          <ChevronDown className="h-4 w-4" />
          <span>收起黑胶播放页</span>
        </button>

        <div className="flex items-center gap-2.5">
          <SignalPathPopover
            phase={progress.phase}
            currentItem={item}
            signalPath={progress.signal_path}
            direction="down"
          />
          <QualityPopover
            currentTier={settings.quality_tier}
            availableQualities={availableQualities}
            showAiQualities={settings.show_ai_qualities}
            onSelectTier={actions.setQuality}
            onToggleAi={actions.setShowAiQualities}
            direction="down"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowTranslation((v) => !v)}
            className={`rounded-full px-2.5 py-1 text-xs transition ${
              showTranslation ? "bg-amber-200/18 text-amber-200" : "text-stone-400 hover:text-stone-200"
            }`}
            title="切换双语译文"
          >
            <Languages className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowRomanization((v) => !v)}
            className={`rounded-full px-2.5 py-1 text-[11px] transition ${
              showRomanization ? "bg-amber-200/18 text-amber-200" : "text-stone-400 hover:text-stone-200"
            }`}
          >
            音译
          </button>
          <div className="ml-2 flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => void bitariaApi.windowMinimize()}
              className="flex h-7 w-8 items-center justify-center rounded text-stone-400 hover:bg-white/10"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void bitariaApi.windowToggleMaximize()}
              className="flex h-7 w-8 items-center justify-center rounded text-stone-400 hover:bg-white/10"
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => void bitariaApi.windowClose()}
              className="flex h-7 w-8 items-center justify-center rounded text-stone-400 hover:bg-rose-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main
        className={
          "relative z-10 mx-auto grid min-h-0 w-full max-w-6xl flex-1 " +
          "grid-cols-12 items-center gap-12 px-10 pb-8"
        }
      >
        <section className="col-span-6 flex flex-col items-start">
          <div className="relative flex items-center">
            <div
              className={
                "vinyl-spin absolute left-[45%] flex h-[288px] w-[288px] items-center justify-center " +
                "rounded-full bg-[radial-gradient(circle,#22201d_0%,#0c0b0a_42%,#1a1816_58%,#0a0908_100%)] " +
                "shadow-2xl ring-1 ring-white/10 " +
                (isPlaying ? "" : "[animation-play-state:paused]")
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

            <div
              className={
                "relative z-10 h-[310px] w-[310px] overflow-hidden rounded-xl " +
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

          <div className="mt-8 w-full max-w-[430px]">
            <div className="truncate text-[11px] uppercase tracking-[0.22em] text-amber-300/80">{album}</div>
            <h1 className="font-editorial mt-1.5 truncate text-3xl font-semibold tracking-tight text-stone-50">
              {title}
            </h1>
            <p className="mt-1 truncate text-sm text-stone-400">{artist}</p>

            <div className="mt-6 flex items-center gap-3">
              <span className="w-10 text-[11px] tabular-nums text-stone-500">
                {formatDurationMs(progress.position_ms)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, durationMs)}
                value={Math.min(progress.position_ms, Math.max(1, durationMs))}
                disabled={durationMs <= 0}
                onChange={(e) => actions.seek(Number(e.target.value))}
                className="range-slider h-1 flex-1 rounded-full bg-stone-800"
              />
              <span className="w-10 text-right text-[11px] tabular-nums text-stone-500">
                {formatDurationMs(durationMs)}
              </span>
            </div>

            <div className="mt-5 flex items-center justify-between">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={actions.prev}
                  className="text-stone-400 transition hover:text-stone-100"
                  title="上一首"
                >
                  <SkipBack className="h-5 w-5" fill="currentColor" />
                </button>
                <button
                  type="button"
                  onClick={actions.togglePlay}
                  className={
                    "flex h-12 w-12 items-center justify-center rounded-full " +
                    "bg-amber-200 text-stone-950 shadow-lg transition hover:bg-amber-100"
                  }
                  title={isPlaying ? "暂停" : "播放"}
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
                  className="text-stone-400 transition hover:text-stone-100"
                  title="下一首"
                >
                  <SkipForward className="h-5 w-5" fill="currentColor" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                {providerTrack && (
                  <>
                    <button
                      type="button"
                      onClick={() => actions.toggleLike(providerTrack)}
                      className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
                        isLiked
                          ? "bg-rose-500/20 text-rose-400"
                          : "bg-white/[0.06] text-stone-400 hover:text-stone-100"
                      }`}
                      title={isLiked ? "取消红心" : "红心喜欢"}
                    >
                      <Heart className="h-4 w-4" fill={isLiked ? "currentColor" : "none"} />
                    </button>
                    <button
                      type="button"
                      onClick={() => actions.startIntelligence(providerTrack)}
                      className={
                        "flex h-9 w-9 items-center justify-center rounded-full " +
                        "bg-white/[0.06] text-stone-400 transition hover:text-rose-300"
                      }
                      title="以当前曲目开启心动模式"
                    >
                      <Sparkles className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => actions.addToPlaylist(providerTrack)}
                      className={
                        "flex h-9 w-9 items-center justify-center rounded-full " +
                        "bg-white/[0.06] text-stone-400 transition hover:text-stone-100"
                      }
                      title="收藏到歌单"
                    >
                      <ListPlus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => actions.openComments(providerTrack)}
                      className={
                        "flex h-9 w-9 items-center justify-center rounded-full " +
                        "bg-white/[0.06] text-stone-400 transition hover:text-stone-100"
                      }
                      title="查看评论"
                    >
                      <MessageSquare className="h-4 w-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={actions.openListenTogether}
                  className={
                    "flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full " +
                    "bg-white/[0.06] px-3 text-xs text-stone-300 transition hover:bg-white/[0.12]"
                  }
                  title="一起听"
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>一起听</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="no-scrollbar col-span-6 h-full min-h-0 overflow-y-auto pr-2">
          <AmllLyricsView
            lyric={lyric}
            positionMs={progress.position_ms}
            showTranslation={showTranslation}
            showRomanization={showRomanization}
            accentGlow="#fde68a"
            onSeek={actions.seek}
          />
        </section>
      </main>
    </div>
  );
}
