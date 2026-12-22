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
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { ArtistTextLink } from "../components/ArtistTextLink";
import { CustomToggle } from "../components/UiControls";
import { usePluginManager } from "../plugins/registry";
import type { SlotComponentProps } from "../plugins/sdk";
import type { PlayMode } from "../types";
import { AmllLyricsView } from "./AmllLyricsView";
import { QualityPopover, SignalPathPopover } from "./AudioPopovers";
import { LiquidGlassCanvas } from "./LiquidGlassCanvas";
import { SmoothScrubBar } from "./SmoothScrubBar";

const PLUGIN_ID = "official.material-you-nowplaying";
const MODE_ORDER: PlayMode[] = ["sequential", "repeat_all", "repeat_one", "shuffle"];

function nextPlayMode(mode: PlayMode): PlayMode {
  return MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length];
}

export function MaterialYouNowPlayingSkin({ ctx }: SlotComponentProps) {
  const mgr = usePluginManager();
  const [showTranslation, setShowTranslation] = useState(true);
  const [copyMode, setCopyMode] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);

  const cfg = mgr.pluginSettings[PLUGIN_ID] ?? {};
  const layoutStyle = (cfg.layoutStyle as "floating" | "split" | "vinylCenter" | "lyricsFocus") ?? "floating";
  const coverStyle = (cfg.coverStyle as "squircle" | "elevated" | "vinyl") ?? "squircle";
  const backgroundStyle =
    (cfg.backgroundStyle as "monetGradient" | "liquidGlass" | "solidTonal") ?? "monetGradient";
  const lyricAlign = (cfg.lyricAlign as "left" | "center") ?? "left";
  const dynamicMonetColor = cfg.dynamicMonetColor !== false;

  const isLight = mgr.activeTheme.colorScheme === "light";
  const hue = mgr.monetPalette?.hue ?? 210;
  const accentColor = isLight
    ? (mgr.monetPalette?.accentLight ?? "#0284c7")
    : (mgr.monetPalette?.accentDark ?? "#7dd3fc");
  const containerBg = isLight
    ? (mgr.monetPalette?.containerLight ?? "hsl(210 65% 88%)")
    : (mgr.monetPalette?.containerDark ?? "hsl(210 42% 24%)");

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
  const artist =
    providerTrack?.artists.join(" / ") ??
    (localEntry && localEntry.artists.length > 0 ? localEntry.artists.join(" / ") : "BitAria");
  const album = providerTrack?.album ?? localEntry?.album ?? "Material You 莫奈沉浸舞台";
  const coverUrl = providerTrack?.cover_url ?? null;
  const durationMs = progress.duration_ms ?? providerTrack?.duration_ms ?? localEntry?.duration_ms ?? 0;
  const isPlaying = progress.phase.state === "playing";
  const isLiked = providerTrack !== null && likedIds.has(providerTrack.id);

  const bgGradient = isLight
    ? `radial-gradient(circle at 22% 25%, hsl(${hue} 78% 86%) 0%, hsl(${hue} 44% 94%) 54%, hsl(${hue} 34% 97%) 100%)`
    : `radial-gradient(circle at 22% 25%, hsl(${hue} 52% 22%) 0%, hsl(${hue} 32% 10%) 56%, hsl(${hue} 26% 6%) 100%)`;
  const solidBg = isLight ? `hsl(${hue} 36% 94%)` : `hsl(${hue} 26% 8%)`;

  const pillCls = isLight
    ? "bg-zinc-900/[0.08] text-zinc-800 hover:bg-zinc-900/15"
    : "bg-white/[0.09] text-zinc-100 hover:bg-white/[0.17]";

  const renderCover = (sizeCls: string) => (
    <div
      className={
        `relative overflow-hidden ${sizeCls} transition-all duration-500 ` +
        `[transition-timing-function:var(--ba-ease-s)] ` +
        (coverStyle === "vinyl" || layoutStyle === "vinylCenter"
          ? `vinyl-spin rounded-full shadow-2xl ring-4 ring-black/25 ${
              isPlaying ? "" : "[animation-play-state:paused]"
            }`
          : coverStyle === "elevated"
            ? "squircle-card shadow-[0_36px_90px_rgba(0,0,0,0.42)]"
            : "squircle-card shadow-2xl")
      }
    >
      {coverUrl ? (
        <img src={coverUrl} alt={title} className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-zinc-900/40">
          <Disc3 className="h-16 w-16 opacity-50" />
        </div>
      )}
    </div>
  );

  const renderControls = (maxW: string) => (
    <div className={`w-full ${maxW}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            disabled={!providerTrack?.album_id}
            onClick={() => providerTrack?.album_id && actions.openAlbum?.(providerTrack.album_id)}
            className="block max-w-full truncate text-left text-xs font-semibold opacity-85 hover:underline"
            style={{ color: accentColor }}
          >
            {album}
          </button>
          <h1 className="mt-1 truncate text-2xl font-bold tracking-tight">{title}</h1>
          <div className="mt-1 text-xs opacity-75">
            {providerTrack ? (
              <ArtistTextLink
                artists={providerTrack.artists}
                artistIds={providerTrack.artist_ids}
                onSelectArtist={actions.openArtist}
              />
            ) : (
              <span>{artist}</span>
            )}
          </div>
        </div>
        {providerTrack && (
          <div className="mt-3 flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => actions.toggleLike(providerTrack)}
              className={`ba-btn flex h-9 w-9 items-center justify-center rounded-full ${
                isLiked ? "bg-rose-500/20 text-rose-500" : pillCls
              }`}
              title={isLiked ? "取消红心" : "红心喜欢"}
            >
              <Heart className="h-4 w-4" fill={isLiked ? "currentColor" : "none"} />
            </button>
            <button
              type="button"
              onClick={() => actions.openComments(providerTrack)}
              className={`ba-btn flex h-9 w-9 items-center justify-center rounded-full ${pillCls}`}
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
          accent="theme"
          onSeek={actions.seek}
        />
      </div>

      <div className="mt-5 flex items-center justify-between px-1">
        <button
          type="button"
          onClick={() => actions.cyclePlayMode(nextPlayMode(settings.play_mode))}
          className={`ba-btn flex h-10 w-10 items-center justify-center rounded-full ${pillCls}`}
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
          className={`ba-btn flex h-10 w-10 items-center justify-center rounded-full ${pillCls}`}
        >
          <SkipBack className="h-5 w-5" fill="currentColor" />
        </button>
        <button
          type="button"
          onClick={actions.togglePlay}
          style={{ backgroundColor: containerBg, color: accentColor }}
          className={
            "flex h-14 w-16 items-center justify-center shadow-xl transition-all duration-400 " +
            "[transition-timing-function:var(--ba-ease-s)] hover:brightness-110 active:scale-95 " +
            (isPlaying ? "rounded-[18px]" : "rounded-full")
          }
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
          className={`ba-btn flex h-10 w-10 items-center justify-center rounded-full ${pillCls}`}
        >
          <SkipForward className="h-5 w-5" fill="currentColor" />
        </button>
        <button
          type="button"
          disabled={!providerTrack}
          onClick={() => providerTrack && actions.startIntelligence(providerTrack)}
          className={`ba-btn flex h-10 w-10 items-center justify-center rounded-full disabled:opacity-30 ${pillCls}`}
          title="心动模式"
        >
          <HeartPulse className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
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
              className={`ba-btn flex h-8 w-8 items-center justify-center rounded-full ${pillCls}`}
              title="收藏到歌单"
            >
              <ListPlus className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={actions.openListenTogether}
            className={`ba-btn flex h-8 items-center gap-1.5 rounded-full px-3 text-xs ${pillCls}`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>一起听</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      className={
        `${isLight ? "text-zinc-900" : "preserve-light-text text-zinc-100"} ` +
        "fixed inset-0 z-40 flex flex-col overflow-hidden pt-14 transition-colors duration-700"
      }
      style={{ background: backgroundStyle === "solidTonal" ? solidBg : bgGradient }}
    >
      {backgroundStyle === "liquidGlass" && (
        <div className="pointer-events-none absolute inset-0">
          <LiquidGlassCanvas imageUrl={coverUrl} cornerRadius={0} light={isLight} />
        </div>
      )}

      <div className="absolute right-8 top-[100px] z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPrefsOpen((v) => !v)}
          className={`ba-btn flex h-8 items-center gap-1 rounded-full px-3 text-xs ${pillCls}`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>莫奈外观</span>
        </button>
        <button
          type="button"
          onClick={() => setCopyMode((v) => !v)}
          className={`ba-btn flex h-8 items-center gap-1 rounded-full px-2.5 text-xs ${pillCls}`}
        >
          <Copy className="h-3.5 w-3.5" />
          <span>{copyMode ? "完成" : "选词"}</span>
        </button>
        <button
          type="button"
          onClick={() => setShowTranslation((v) => !v)}
          className={`ba-btn flex h-8 w-8 items-center justify-center rounded-full ${pillCls}`}
          title="切换双语译文"
        >
          <Languages className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={actions.closeNowPlaying}
          className={`ba-btn flex h-8 w-8 items-center justify-center rounded-full ${pillCls}`}
          title="缩小返回主窗口"
        >
          <Minimize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {prefsOpen && (
        <div
          className={
            "squircle-card absolute right-8 top-[142px] z-40 w-80 space-y-3.5 " +
            "bg-zinc-950/95 p-4 text-xs shadow-2xl backdrop-blur-2xl"
          }
        >
          <div className="font-semibold text-zinc-100">Material You 实时外观定制</div>
          <div className="flex items-center justify-between text-zinc-300">
            <span>封面莫奈动态取色 (主色相 {hue}°)</span>
            <CustomToggle
              checked={dynamicMonetColor}
              onChange={(v) => mgr.updatePluginSetting(PLUGIN_ID, "dynamicMonetColor", v)}
            />
          </div>
          <div className="space-y-1.5">
            <div className="text-[11px] text-zinc-400">播放页布局模式</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ["floating", "悬浮莫奈卡片"],
                  ["split", "固定全屏双栏"],
                  ["vinylCenter", "居中黑胶莫奈"],
                  ["lyricsFocus", "纯歌词专注"],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => mgr.updatePluginSetting(PLUGIN_ID, "layoutStyle", val)}
                  className={`rounded-xl py-1.5 text-[11px] font-medium transition ${
                    layoutStyle === val ? "bg-sky-600 text-white" : "bg-white/[0.08] text-zinc-300"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="text-[11px] text-zinc-400">封面与背景质感</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ["monetGradient", "莫奈渐变"],
                  ["liquidGlass", "流体玻璃"],
                  ["solidTonal", "纯净单色"],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => mgr.updatePluginSetting(PLUGIN_ID, "backgroundStyle", val)}
                  className={`rounded-xl py-1.5 text-[11px] font-medium transition ${
                    backgroundStyle === val ? "bg-sky-600 text-white" : "bg-white/[0.08] text-zinc-300"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {layoutStyle === "lyricsFocus" ? (
        <main className="relative z-10 mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col px-10 pb-8 pt-6">
          <div className="min-h-0 flex-1">
            <AmllLyricsView
              lyric={lyric}
              positionMs={progress.position_ms}
              showTranslation={showTranslation}
              copyMode={copyMode}
              isLoading={progress.phase.state === "loading"}
              centered
              accentGlow={accentColor}
              onSeek={actions.seek}
            />
          </div>
          <div className="mt-4 flex justify-center">{renderControls("max-w-xl")}</div>
        </main>
      ) : layoutStyle === "vinylCenter" ? (
        <main
          className={
            "relative z-10 mx-auto flex min-h-0 w-full max-w-3xl flex-1 " +
            "flex-col items-center justify-center gap-6 px-8 py-6"
          }
        >
          {renderCover("h-[230px] w-[230px]")}
          <div className="h-40 w-full">
            <AmllLyricsView
              lyric={lyric}
              positionMs={progress.position_ms}
              showTranslation={showTranslation}
              copyMode={copyMode}
              isLoading={progress.phase.state === "loading"}
              centered
              compact
              accentGlow={accentColor}
              onSeek={actions.seek}
            />
          </div>
          {renderControls("max-w-lg")}
        </main>
      ) : layoutStyle === "floating" ? (
        <main
          className={
            "relative z-10 mx-auto flex min-h-0 w-full max-w-5xl flex-1 " +
            "items-center justify-center px-8 py-6"
          }
        >
          <div
            className={
              "squircle-card grid h-[84%] w-full grid-cols-12 items-center gap-10 " +
              (isLight ? "bg-white/72" : "bg-black/38") +
              " p-10 shadow-2xl backdrop-blur-2xl"
            }
          >
            <section className="col-span-5 flex flex-col items-center">
              {renderCover("h-[256px] w-[256px]")}
              <div className="mt-6 w-full">{renderControls("max-w-sm")}</div>
            </section>
            <section className="col-span-7 h-full min-h-0">
              <AmllLyricsView
                lyric={lyric}
                positionMs={progress.position_ms}
                showTranslation={showTranslation}
                copyMode={copyMode}
                isLoading={progress.phase.state === "loading"}
                centered={lyricAlign === "center"}
                accentGlow={accentColor}
                onSeek={actions.seek}
              />
            </section>
          </div>
        </main>
      ) : (
        <main
          className={
            "relative z-10 mx-auto grid min-h-0 w-full max-w-6xl flex-1 " +
            "grid-cols-12 items-center gap-12 px-10 py-6"
          }
        >
          <section className="col-span-5 flex flex-col items-start">
            {renderCover("h-[310px] w-[310px]")}
            <div className="mt-7 w-full">{renderControls("max-w-[420px]")}</div>
          </section>
          <section className="col-span-7 h-full min-h-0">
            <AmllLyricsView
              lyric={lyric}
              positionMs={progress.position_ms}
              showTranslation={showTranslation}
              copyMode={copyMode}
              isLoading={progress.phase.state === "loading"}
              centered={lyricAlign === "center"}
              accentGlow={accentColor}
              onSeek={actions.seek}
            />
          </section>
        </main>
      )}
    </div>
  );
}
