import { useState } from "react";
import {
  Disc3,
  Heart,
  Languages,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Users,
} from "lucide-react";
import type { SlotComponentProps } from "../plugins/sdk";
import { AmllLyricsView } from "./AmllLyricsView";
import { QualityPopover, SignalPathPopover } from "./AudioPopovers";
import { DspQuickPopover } from "../ui/dsp/DspQuickPopover";
import { SmoothScrubBar } from "./SmoothScrubBar";

export function GalleryNowPlayingSkin({ ctx }: SlotComponentProps) {
  const [showTranslation, setShowTranslation] = useState(true);
  const { progress, settings, lyric, availableQualities, localTrackMap, likedIds, actions } = ctx;
  const item = progress.current_item;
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
  const coverUrl = providerTrack?.cover_url ?? null;
  const durationMs = progress.duration_ms ?? providerTrack?.duration_ms ?? localEntry?.duration_ms ?? 0;
  const isPlaying = progress.phase.state === "playing";
  const isLiked = providerTrack !== null && likedIds.has(providerTrack.id);

  return (
    <div className="preserve-light-text fixed inset-0 z-40 flex flex-col overflow-hidden bg-[#07080c] pt-14 text-white">
      {coverUrl && (
        <div
          className="ambient-blob-a pointer-events-none absolute -inset-12 bg-cover bg-center opacity-40 blur-[110px]"
          style={{ backgroundImage: `url(${coverUrl})` }}
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-black/55" />

      <div className="absolute right-8 top-[88px] z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setShowTranslation((v) => !v)}
          className={`flex h-8 w-8 items-center justify-center rounded-full ${
            showTranslation ? "bg-white/20 text-white" : "bg-white/8 text-white/60"
          }`}
          title="切换双语译文"
        >
          <Languages className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={actions.closeNowPlaying}
          className={
            "flex h-8 w-8 items-center justify-center rounded-full bg-white/12 " +
            "text-white transition hover:bg-white/22"
          }
          title="缩小返回主窗口"
        >
          <Minimize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <main
        className={
          "relative z-10 mx-auto grid min-h-0 w-full max-w-6xl flex-1 " +
          "grid-cols-12 items-center gap-14 px-12 py-6"
        }
      >
        <section className="col-span-5 flex flex-col items-center">
          <div
            className={
              "aspect-square w-full max-w-[350px] overflow-hidden rounded-[28px] " +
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
          <div className="relative z-30 mt-6 w-full max-w-[350px]">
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

            <div className="mt-5">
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
                accent="white"
                onSeek={actions.seek}
              />
            </div>

            <div className="mt-4 flex items-center justify-center gap-7">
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
              <button
                type="button"
                onClick={() => actions.openListenTogether("double")}
                className="text-white/60 hover:text-white"
              >
                <Users className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex items-center justify-center gap-2.5">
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
                align="right"
              />
              <DspQuickPopover direction="up" align="right" />
            </div>
          </div>
        </section>

        <section className="col-span-7 h-full min-h-0">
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
