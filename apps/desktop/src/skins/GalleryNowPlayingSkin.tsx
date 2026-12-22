import { useState } from "react";
import {
  ChevronDown,
  Disc3,
  Heart,
  Languages,
  Minus,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Users,
  X,
} from "lucide-react";
import { bitariaApi } from "../api";
import type { SlotComponentProps } from "../plugins/sdk";
import { formatDurationMs } from "../utils/format";
import { AmllLyricsView } from "./AmllLyricsView";
import { QualityPopover, SignalPathPopover } from "./AudioPopovers";

export function GalleryNowPlayingSkin({ ctx }: SlotComponentProps) {
  const [showTranslation, setShowTranslation] = useState(true);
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
  const coverUrl = providerTrack?.cover_url ?? null;
  const durationMs = progress.duration_ms ?? providerTrack?.duration_ms ?? localEntry?.duration_ms ?? 0;
  const isPlaying = progress.phase.state === "playing";
  const isLiked = providerTrack !== null && likedIds.has(providerTrack.id);

  return (
    <div className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[#07080c] text-white">
      {coverUrl && (
        <div
          className="ambient-blob-a pointer-events-none absolute -inset-12 bg-cover bg-center opacity-40 blur-[110px]"
          style={{ backgroundImage: `url(${coverUrl})` }}
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-black/55" />

      <header
        data-tauri-drag-region
        onMouseDown={(e) => {
          if (e.button === 0 && (e.target as HTMLElement).closest("button, input, a") === null) {
            void bitariaApi.windowStartDragging("main");
          }
        }}
        className="relative z-20 flex h-14 shrink-0 select-none items-center justify-between px-8"
      >
        <button
          type="button"
          onClick={actions.closeNowPlaying}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20"
        >
          <ChevronDown className="h-4 w-4" />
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
            className={`rounded-full p-2 ${showTranslation ? "bg-white/20 text-white" : "text-white/50"}`}
          >
            <Languages className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void bitariaApi.windowMinimize()}
            className="flex h-7 w-8 items-center justify-center rounded text-white/60 hover:bg-white/10"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void bitariaApi.windowToggleMaximize()}
            className="flex h-7 w-8 items-center justify-center rounded text-white/60 hover:bg-white/10"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => void bitariaApi.windowClose()}
            className="flex h-7 w-8 items-center justify-center rounded text-white/60 hover:bg-rose-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <main
        className={
          "relative z-10 mx-auto grid min-h-0 w-full max-w-6xl flex-1 " +
          "grid-cols-12 items-center gap-14 px-12 pb-8"
        }
      >
        <section className="col-span-5 flex flex-col items-center">
          <div
            className={
              "aspect-square w-full max-w-[360px] overflow-hidden rounded-[28px] " +
              "bg-zinc-900 shadow-[0_38px_90px_rgba(0,0,0,0.65)] ring-1 ring-white/15"
            }
          >
            {coverUrl ? (
              <img src={coverUrl} alt={title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Disc3 className="h-20 w-20 text-zinc-600" />
              </div>
            )}
          </div>
          <div className="mt-7 w-full max-w-[360px]">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="truncate text-2xl font-bold tracking-tight">{title}</h1>
                <p className="mt-0.5 truncate text-sm text-white/65">{artist}</p>
              </div>
              {providerTrack && (
                <button
                  type="button"
                  onClick={() => actions.toggleLike(providerTrack)}
                  className={isLiked ? "text-rose-400" : "text-white/55 hover:text-white"}
                >
                  <Heart className="h-5 w-5" fill={isLiked ? "currentColor" : "none"} />
                </button>
              )}
            </div>

            <div className="mt-5 flex items-center gap-3">
              <span className="w-10 text-[11px] tabular-nums text-white/55">
                {formatDurationMs(progress.position_ms)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, durationMs)}
                value={Math.min(progress.position_ms, Math.max(1, durationMs))}
                disabled={durationMs <= 0}
                onChange={(e) => actions.seek(Number(e.target.value))}
                className="range-slider h-1 flex-1 rounded-full bg-white/20"
              />
              <span className="w-10 text-right text-[11px] tabular-nums text-white/55">
                {formatDurationMs(durationMs)}
              </span>
            </div>

            <div className="mt-5 flex items-center justify-center gap-7">
              <button type="button" onClick={actions.prev} className="text-white/75 hover:text-white">
                <SkipBack className="h-5 w-5" fill="currentColor" />
              </button>
              <button
                type="button"
                onClick={actions.togglePlay}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-zinc-950 shadow-xl"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5" fill="currentColor" />
                ) : (
                  <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
                )}
              </button>
              <button type="button" onClick={actions.next} className="text-white/75 hover:text-white">
                <SkipForward className="h-5 w-5" fill="currentColor" />
              </button>
              <button type="button" onClick={actions.openListenTogether} className="text-white/60 hover:text-white">
                <Users className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>

        <section className="no-scrollbar col-span-7 h-full min-h-0 overflow-y-auto pr-2">
          <AmllLyricsView
            lyric={lyric}
            positionMs={progress.position_ms}
            showTranslation={showTranslation}
            accentGlow="#38bdf8"
            onSeek={actions.seek}
          />
        </section>
      </main>
    </div>
  );
}
