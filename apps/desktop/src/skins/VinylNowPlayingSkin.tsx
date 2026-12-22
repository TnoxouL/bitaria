import { useState } from "react";
import {
  Copy,
  Disc3,
  Heart,
  HeartPulse,
  Languages,
  ListPlus,
  MessageSquare,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Users,
} from "lucide-react";
import type { SlotComponentProps } from "../plugins/sdk";
import { usePluginManager } from "../plugins/registry";
import type { PlayMode } from "../types";
import { AmllLyricsView } from "./AmllLyricsView";
import { QualityPopover, SignalPathPopover } from "./AudioPopovers";
import { LiquidGlassCanvas } from "./LiquidGlassCanvas";
import { SmoothScrubBar } from "./SmoothScrubBar";

const MODE_ORDER: PlayMode[] = ["sequential", "repeat_all", "repeat_one", "shuffle"];

function nextPlayMode(mode: PlayMode): PlayMode {
  return MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
}

export function VinylNowPlayingSkin({ ctx }: SlotComponentProps) {
  const [showTranslation, setShowTranslation] = useState(true);
  const [showRomanization, setShowRomanization] = useState(false);
  const [copyMode, setCopyMode] = useState(false);
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";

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
  const album = providerTrack?.album ?? localEntry?.album ?? "高解析音频直通";
  const coverUrl = providerTrack?.cover_url ?? null;
  const durationMs = progress.duration_ms ?? providerTrack?.duration_ms ?? localEntry?.duration_ms ?? 0;
  const isPlaying = progress.phase.state === "playing";
  const isLiked = providerTrack !== null && likedIds.has(providerTrack.id);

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

      <div className="absolute right-8 top-[100px] z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setCopyMode((v) => !v)}
          className={`ba-btn flex h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] ${
            copyMode
              ? isLight
                ? "bg-zinc-900 text-white"
                : "bg-amber-200/20 text-amber-200"
              : isLight
                ? "bg-zinc-900/[0.07] text-zinc-700 hover:bg-zinc-900/14"
                : "bg-white/[0.06] text-stone-400 hover:text-stone-100"
          }`}
          title="切换自由划词复制模式"
        >
          <Copy className="h-3.5 w-3.5" />
          <span>{copyMode ? "完成" : "选词"}</span>
        </button>
        <button
          type="button"
          onClick={() => setShowTranslation((v) => !v)}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition ${
            showTranslation
              ? isLight
                ? "bg-zinc-900 text-white"
                : "bg-amber-200/20 text-amber-200"
              : isLight
                ? "bg-zinc-900/[0.07] text-zinc-600 hover:bg-zinc-900/14"
                : "bg-white/[0.06] text-stone-400 hover:text-stone-100"
          }`}
          title="切换双语译文"
        >
          <Languages className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setShowRomanization((v) => !v)}
          className={`flex h-8 cursor-pointer items-center rounded-full px-2.5 text-[11px] transition ${
            showRomanization
              ? isLight
                ? "bg-zinc-900 text-white"
                : "bg-amber-200/20 text-amber-200"
              : isLight
                ? "bg-zinc-900/[0.07] text-zinc-600 hover:bg-zinc-900/14"
                : "bg-white/[0.06] text-stone-400 hover:text-stone-100"
          }`}
        >
          音译
        </button>
        <button
          type="button"
          onClick={actions.closeNowPlaying}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition ${
            isLight
              ? "bg-zinc-900/[0.09] text-zinc-800 hover:bg-zinc-900/18"
              : "bg-white/[0.1] text-stone-100 hover:bg-white/[0.2]"
          }`}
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
        <section className="col-span-6 flex flex-col items-start">
          <div className="relative flex items-center pt-6">
            <svg
              width="126"
              height="164"
              viewBox="0 0 126 164"
              fill="none"
              aria-hidden="true"
              style={{ transformOrigin: "26px 24px" }}
              className={
                "pointer-events-none absolute -top-5 left-[292px] z-20 drop-shadow-[0_10px_18px_rgba(0,0,0,0.65)] " +
                "transition-transform duration-700 [transition-timing-function:var(--ba-ease-s)] " +
                (isPlaying ? "rotate-[6deg]" : "-rotate-[22deg]")
              }
            >
              <circle cx="26" cy="24" r="18" fill="#272420" stroke="#a8a29e" strokeOpacity="0.45" strokeWidth="2" />
              <circle cx="26" cy="24" r="9" fill="#d6d3d1" />
              <circle cx="26" cy="24" r="3.5" fill="#1c1917" />
              <path
                d="M28 38 L52 104 L42 134"
                stroke="#e7e5e4"
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M28 38 L52 104 L42 134"
                stroke="#78716c"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect
                x="30"
                y="126"
                width="16"
                height="24"
                rx="4"
                transform="rotate(20 38 138)"
                fill="#292524"
                stroke="#fcd34d"
                strokeOpacity="0.65"
                strokeWidth="1.4"
              />
              <circle cx="35" cy="146" r="2" fill="#fde68a" />
            </svg>

            <div
              className={
                "vinyl-spin absolute left-[45%] flex h-[284px] w-[284px] items-center justify-center " +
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
                <button
                  type="button"
                  disabled={!providerTrack?.artist_ids?.[0]}
                  onClick={() => {
                    const aid = providerTrack?.artist_ids?.[0];
                    if (aid) actions.openArtist?.(aid);
                  }}
                  className={`mt-1 block max-w-full truncate text-left text-xs ${
                    isLight ? "text-zinc-600" : "text-stone-400"
                  } ${providerTrack?.artist_ids?.[0] ? "cursor-pointer hover:underline" : ""}`}
                >
                  {artist}
                </button>
              </div>
              {providerTrack && (
                <div className="mt-4 flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => actions.toggleLike(providerTrack)}
                    className={`ba-btn flex h-9 w-9 items-center justify-center rounded-full ${
                      isLiked
                        ? "bg-rose-500/20 text-rose-400"
                        : "bg-white/[0.06] text-stone-300 hover:bg-white/12 hover:text-white"
                    }`}
                    title={isLiked ? "取消红心" : "红心喜欢"}
                  >
                    <Heart className="h-4 w-4" fill={isLiked ? "currentColor" : "none"} />
                  </button>
                  <button
                    type="button"
                    onClick={() => actions.openComments(providerTrack)}
                    className={
                      "ba-btn flex h-9 w-9 items-center justify-center rounded-full " +
                      "bg-white/[0.06] text-stone-300 hover:bg-white/12 hover:text-white"
                    }
                    title="查看歌曲评论"
                  >
                    <MessageSquare className="h-4 w-4" />
                  </button>
                </div>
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
                accent="amber"
                onSeek={actions.seek}
              />
            </div>

            <div className="mt-5 flex items-center justify-between px-2">
              <button
                type="button"
                onClick={() => actions.cyclePlayMode(nextPlayMode(settings.play_mode))}
                className={
                  "ba-btn flex h-10 w-10 items-center justify-center rounded-full " +
                  "text-stone-400 hover:bg-white/8 hover:text-stone-100"
                }
                title="切换播放模式"
              >
                {settings.play_mode === "shuffle" ? (
                  <Shuffle className="h-4 w-4" />
                ) : settings.play_mode === "repeat_one" ? (
                  <Repeat1 className="h-4 w-4" />
                ) : (
                  <Repeat className="h-4 w-4" />
                )}
              </button>

              <button
                type="button"
                onClick={actions.prev}
                className={
                  "ba-btn flex h-10 w-10 items-center justify-center rounded-full " +
                  "text-stone-300 hover:bg-white/8 hover:text-stone-50"
                }
                title="上一首"
              >
                <SkipBack className="h-5 w-5" fill="currentColor" />
              </button>

              <button
                type="button"
                onClick={actions.togglePlay}
                className={
                  "ba-btn flex h-14 w-14 cursor-pointer items-center justify-center rounded-full shadow-xl " +
                  (isLight
                    ? "bg-zinc-900 text-white hover:bg-zinc-800"
                    : "bg-amber-200 text-stone-950 hover:bg-amber-100")
                }
                title={isPlaying ? "暂停" : "播放"}
              >
                {isPlaying ? (
                  <Pause className="h-6 w-6" fill="currentColor" />
                ) : (
                  <Play className="ml-0.5 h-6 w-6" fill="currentColor" />
                )}
              </button>

              <button
                type="button"
                onClick={actions.next}
                className={
                  "ba-btn flex h-10 w-10 items-center justify-center rounded-full " +
                  "text-stone-300 hover:bg-white/8 hover:text-stone-50"
                }
                title="下一首"
              >
                <SkipForward className="h-5 w-5" fill="currentColor" />
              </button>

              <button
                type="button"
                onClick={() => providerTrack && actions.startIntelligence(providerTrack)}
                disabled={!providerTrack}
                className={
                  "ba-btn flex h-10 w-10 items-center justify-center rounded-full " +
                  "text-stone-400 hover:bg-white/8 hover:text-rose-300 disabled:opacity-30"
                }
                title="以当前曲目开启心动模式"
              >
                <HeartPulse className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 flex items-center justify-between gap-2 border-t border-white/[0.08] pt-3.5">
              <div className="flex items-center gap-2">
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

              <div className="flex items-center gap-1.5">
                {providerTrack && (
                  <button
                    type="button"
                    onClick={() => actions.addToPlaylist(providerTrack)}
                    className={
                      "ba-btn flex h-8 w-8 items-center justify-center rounded-full " +
                      "bg-white/[0.06] text-stone-300 hover:bg-white/12 hover:text-white"
                    }
                    title="收藏到歌单"
                  >
                    <ListPlus className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={actions.openListenTogether}
                  className={
                    "ba-btn flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full " +
                    "bg-white/[0.06] px-3 text-xs text-stone-300 hover:bg-white/12 hover:text-white"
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

        <section className="col-span-6 h-full min-h-0">
          <AmllLyricsView
            lyric={lyric}
            positionMs={progress.position_ms}
            showTranslation={showTranslation}
            showRomanization={showRomanization}
            copyMode={copyMode}
            isLoading={progress.phase.state === "loading"}
            accentGlow="#fde68a"
            onSeek={actions.seek}
          />
        </section>
      </main>
    </div>
  );
}
