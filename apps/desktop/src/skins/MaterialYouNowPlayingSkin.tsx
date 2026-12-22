import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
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
  X,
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

function OptionGrid<T extends string>({
  label,
  value,
  options,
  cols,
  activeBg,
  activeColor,
  idleCls,
  onSelect,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  cols: string;
  activeBg: string;
  activeColor: string;
  idleCls: string;
  onSelect: (v: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] opacity-65">{label}</div>
      <div className={`grid gap-1.5 ${cols}`}>
        {options.map(([val, lbl]) => (
          <button
            key={val}
            type="button"
            onClick={() => onSelect(val)}
            style={value === val ? { backgroundColor: activeBg, color: activeColor } : undefined}
            className={`rounded-xl py-1.5 text-[11px] font-medium transition ${
              value === val ? "" : idleCls
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MaterialYouNowPlayingSkin({ ctx }: SlotComponentProps) {
  const mgr = usePluginManager();
  const [showTranslation, setShowTranslation] = useState(true);
  const [copyMode, setCopyMode] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const prefsRef = useRef<HTMLDivElement | null>(null);
  const prefsBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!prefsOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        prefsRef.current !== null &&
        !prefsRef.current.contains(target) &&
        prefsBtnRef.current !== null &&
        !prefsBtnRef.current.contains(target)
      ) {
        setPrefsOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [prefsOpen]);

  const cfg = mgr.pluginSettings[PLUGIN_ID] ?? {};
  const layoutStyle = (cfg.layoutStyle as "split" | "floating" | "vinylCenter" | "lyricsFocus") ?? "split";
  const coverStyle = (cfg.coverStyle as "vinyl" | "squircle" | "elevated") ?? "vinyl";
  const backgroundStyle =
    (cfg.backgroundStyle as "monetGradient" | "liquidGlass" | "solidTonal") ?? "monetGradient";
  const lyricAlign = (cfg.lyricAlign as "left" | "center") ?? "left";
  const lyricScale = (cfg.lyricScale as "compact" | "standard" | "large") ?? "standard";
  const dynamicMonetColor = cfg.dynamicMonetColor !== false;
  const vinylSpin = cfg.vinylSpin !== false;
  const lyricBlur = cfg.lyricBlur !== false;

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
    ? `radial-gradient(circle at 22% 28%, hsl(${hue} 78% 87%) 0%, hsl(${hue} 44% 94%) 54%, hsl(${hue} 34% 97%) 100%)`
    : `radial-gradient(circle at 22% 28%, hsl(${hue} 52% 22%) 0%, hsl(${hue} 32% 10%) 56%, hsl(${hue} 26% 6%) 100%)`;
  const solidBg = isLight ? `hsl(${hue} 34% 95%)` : `hsl(${hue} 26% 8%)`;

  const pillCls = isLight
    ? "bg-zinc-900/[0.07] text-zinc-800 hover:bg-zinc-900/[0.14]"
    : "bg-white/[0.09] text-zinc-100 hover:bg-white/[0.17]";
  const optIdleCls = isLight
    ? "bg-zinc-900/[0.06] text-zinc-700 hover:bg-zinc-900/[0.12]"
    : "bg-white/[0.08] text-zinc-300 hover:bg-white/[0.14]";

  const useVinylDisc = coverStyle === "vinyl" || layoutStyle === "vinylCenter";

  const renderVinylDisc = (sizePx: number) => {
    const coverPct = "64%";
    return (
      <div
        className="relative flex shrink-0 items-center justify-center pt-5"
        style={{ width: sizePx, height: sizePx + 20 }}
      >
        <svg
          width="96"
          height="132"
          viewBox="0 0 110 150"
          fill="none"
          aria-hidden="true"
          style={{ transformOrigin: "26px 20px" }}
          className={
            "pointer-events-none absolute -top-2 left-1/2 z-20 -translate-x-4 " +
            "drop-shadow-[0_8px_16px_rgba(0,0,0,0.45)] transition-transform duration-700 " +
            "[transition-timing-function:var(--ba-ease-s)] " +
            (isPlaying && vinylSpin ? "rotate-[8deg]" : "-rotate-[22deg]")
          }
        >
          <circle
            cx="26"
            cy="20"
            r="14"
            fill={isLight ? "#f4f4f5" : "#272420"}
            stroke={isLight ? "#a1a1aa" : "#a8a29e"}
            strokeOpacity="0.65"
            strokeWidth="2"
          />
          <circle cx="26" cy="20" r="6" fill={isLight ? "#52525b" : "#e7e5e4"} />
          <path
            d="M28 32 L50 96 L74 118"
            stroke={isLight ? "#e4e4e7" : "#f4f4f5"}
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M28 32 L50 96 L74 118"
            stroke="#71717a"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="64"
            y="108"
            width="14"
            height="22"
            rx="4"
            transform="rotate(-44 71 119)"
            fill={isLight ? "#3f3f46" : "#f4f4f5"}
          />
        </svg>

        <div
          className={
            "relative flex aspect-square shrink-0 items-center justify-center rounded-full p-3 " +
            "shadow-[0_24px_64px_rgba(0,0,0,0.42)] ring-1 " +
            (isLight ? "bg-black/10 ring-black/10" : "bg-white/[0.06] ring-white/10")
          }
          style={{ width: sizePx, height: sizePx }}
        >
          <div
            className={
              "relative flex h-full w-full items-center justify-center rounded-full shadow-inner " +
              (vinylSpin ? "vinyl-spin " : "") +
              (isPlaying && vinylSpin ? "" : "[animation-play-state:paused]")
            }
            style={{
              background:
                "repeating-radial-gradient(circle at center, #18181b 0px, #18181b 2px, #242429 3px, #121215 5px)",
            }}
          >
            <div
              className="pointer-events-none absolute inset-0 rounded-full opacity-35"
              style={{
                background:
                  "conic-gradient(from 40deg, transparent 0deg, rgba(255,255,255,0.28) 38deg, " +
                  "transparent 90deg, transparent 180deg, rgba(255,255,255,0.22) 220deg, transparent 275deg)",
              }}
            />
            <div
              className="relative overflow-hidden rounded-full ring-4 ring-black/75"
              style={{ width: coverPct, height: coverPct }}
            >
              {coverUrl ? (
                <img src={coverUrl} alt={title} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-zinc-900">
                  <Disc3 className="h-14 w-14 text-zinc-500" />
                </div>
              )}
              <div
                className={
                  "pointer-events-none absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 " +
                  "-translate-y-1/2 rounded-full border-2 border-zinc-400/60 bg-zinc-950/90"
                }
              />
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderArtwork = (sizePx: number) => {
    if (useVinylDisc) {
      return renderVinylDisc(sizePx);
    }
    return (
      <div
        className={
          "relative shrink-0 aspect-square overflow-hidden transition-all duration-500 " +
          "[transition-timing-function:var(--ba-ease-s)] " +
          (coverStyle === "elevated"
            ? "squircle-card shadow-[0_32px_84px_rgba(0,0,0,0.42)]"
            : "squircle-card shadow-2xl")
        }
        style={{ width: sizePx, height: sizePx }}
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
  };

  const renderTrackHeader = (alignCenter: boolean) => (
    <div className={`shrink-0 ${alignCenter ? "text-center" : "text-left"}`}>
      <h1 className="truncate text-2xl font-bold tracking-tight md:text-3xl">{title}</h1>
      <div
        className={
          `mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs opacity-75 ` +
          `${alignCenter ? "justify-center" : "justify-start"}`
        }
      >
        <span className="inline-flex max-w-[260px] items-center gap-1 truncate">
          <span className="opacity-65">专辑:</span>
          <button
            type="button"
            disabled={!providerTrack?.album_id}
            onClick={() => providerTrack?.album_id && actions.openAlbum?.(providerTrack.album_id)}
            className="truncate font-medium hover:underline disabled:no-underline"
            style={{ color: accentColor }}
          >
            {album}
          </button>
        </span>
        <span className="inline-flex max-w-[260px] items-center gap-1 truncate">
          <span className="opacity-65">歌手:</span>
          {providerTrack ? (
            <ArtistTextLink
              artists={providerTrack.artists}
              artistIds={providerTrack.artist_ids}
              onSelectArtist={actions.openArtist}
            />
          ) : (
            <span className="truncate">{artist}</span>
          )}
        </span>
      </div>
    </div>
  );

  const renderBottomBar = () => (
    <footer
      className={
        "relative z-20 shrink-0 w-full px-6 pb-4 pt-2 lg:px-10 " +
        (isLight ? "bg-white/40" : "bg-black/25") +
        " backdrop-blur-xl"
      }
    >
      <div className="mb-2.5 w-full">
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

      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{title}</div>
            <div className="truncate text-xs opacity-70">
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
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => actions.toggleLike(providerTrack)}
                className={`ba-btn flex h-8 w-8 items-center justify-center rounded-full ${
                  isLiked ? "bg-rose-500/20 text-rose-500" : pillCls
                }`}
                title={isLiked ? "取消红心" : "红心喜欢"}
              >
                <Heart className="h-4 w-4" fill={isLiked ? "currentColor" : "none"} />
              </button>
              <button
                type="button"
                onClick={() => actions.openComments(providerTrack)}
                className={`ba-btn flex h-8 w-8 items-center justify-center rounded-full ${pillCls}`}
                title="查看歌曲评论"
              >
                <MessageSquare className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => actions.cyclePlayMode(nextPlayMode(settings.play_mode))}
            className={`ba-btn flex h-9 w-9 items-center justify-center rounded-full ${pillCls}`}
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
            className={`ba-btn flex h-9 w-9 items-center justify-center rounded-full ${pillCls}`}
            title="上一首"
          >
            <SkipBack className="h-4 w-4" fill="currentColor" />
          </button>
          <button
            type="button"
            onClick={actions.togglePlay}
            style={{ backgroundColor: containerBg, color: accentColor }}
            className={
              "flex h-11 w-14 items-center justify-center shadow-lg transition-all duration-400 " +
              "[transition-timing-function:var(--ba-ease-s)] hover:brightness-110 active:scale-95 " +
              (isPlaying ? "rounded-[15px]" : "rounded-full")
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
            className={`ba-btn flex h-9 w-9 items-center justify-center rounded-full ${pillCls}`}
            title="下一首"
          >
            <SkipForward className="h-4 w-4" fill="currentColor" />
          </button>
          <button
            type="button"
            disabled={!providerTrack}
            onClick={() => providerTrack && actions.startIntelligence(providerTrack)}
            className={`ba-btn flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-30 ${pillCls}`}
            title="心动模式"
          >
            <HeartPulse className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-w-0 items-center justify-end gap-1.5">
          <SignalPathPopover
            phase={progress.phase}
            currentItem={item}
            signalPath={progress.signal_path}
            direction="up"
            align="right"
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
          {providerTrack && (
            <button
              type="button"
              onClick={() => actions.addToPlaylist(providerTrack)}
              className={`ba-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${pillCls}`}
              title="收藏到歌单"
            >
              <ListPlus className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={actions.openListenTogether}
            className={`ba-btn flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs ${pillCls}`}
            title="一起听"
          >
            <Users className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">一起听</span>
          </button>
        </div>
      </div>
    </footer>
  );

  const renderLyrics = (centered: boolean, compact = false) => (
    <AmllLyricsView
      lyric={lyric}
      positionMs={progress.position_ms}
      showTranslation={showTranslation}
      copyMode={copyMode}
      isLoading={progress.phase.state === "loading"}
      centered={centered}
      compact={compact}
      disableBlur={!lyricBlur}
      lyricScale={lyricScale}
      accentGlow={accentColor}
      onSeek={actions.seek}
    />
  );

  return (
    <div
      className={
        `${isLight ? "text-zinc-900" : "preserve-light-text text-zinc-100"} ` +
        "fixed inset-0 z-40 flex flex-col overflow-hidden pt-14"
      }
      style={{ backgroundColor: solidBg }}
    >
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-500"
        style={{
          background: bgGradient,
          opacity: backgroundStyle === "monetGradient" ? 1 : 0,
        }}
      />
      {backgroundStyle === "liquidGlass" && (
        <div className="pointer-events-none absolute inset-0">
          <LiquidGlassCanvas imageUrl={coverUrl} cornerRadius={0} light={isLight} />
        </div>
      )}

      <div className="relative z-30 flex shrink-0 items-center justify-between px-6 pt-1 lg:px-10">
        <button
          type="button"
          onClick={actions.closeNowPlaying}
          className={`ba-btn flex h-8 w-8 items-center justify-center rounded-full ${pillCls}`}
          title="收起沉浸播放页"
        >
          <ChevronDown className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2">
          <button
            ref={prefsBtnRef}
            type="button"
            onClick={() => setPrefsOpen((v) => !v)}
            style={prefsOpen ? { backgroundColor: containerBg, color: accentColor } : undefined}
            className={`ba-btn flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium ${
              prefsOpen ? "" : pillCls
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>莫奈外观</span>
          </button>
          <button
            type="button"
            onClick={() => setCopyMode((v) => !v)}
            style={copyMode ? { backgroundColor: containerBg, color: accentColor } : undefined}
            className={`ba-btn flex h-8 items-center gap-1 rounded-full px-2.5 text-xs ${copyMode ? "" : pillCls}`}
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{copyMode ? "完成" : "选词"}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowTranslation((v) => !v)}
            style={showTranslation ? { backgroundColor: containerBg, color: accentColor } : undefined}
            className={`ba-btn flex h-8 w-8 items-center justify-center rounded-full ${
              showTranslation ? "" : pillCls
            }`}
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
      </div>

      {prefsOpen && (
        <div ref={prefsRef} className="fixed right-6 top-[102px] z-50 w-[340px] lg:right-10">
          <div
            className={
              "squircle-card max-h-[calc(100vh-148px)] space-y-4 overflow-y-auto p-4 text-xs shadow-2xl " +
              "backdrop-blur-2xl " +
              (isLight ? "bg-white/95 text-zinc-900" : "bg-zinc-950/95 text-zinc-100")
            }
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className="h-3 w-3 rounded-full ring-2 ring-current/20"
                  style={{ backgroundColor: accentColor }}
                />
                <span className="font-semibold">Material You 实时外观定制</span>
              </div>
              <button
                type="button"
                onClick={() => setPrefsOpen(false)}
                className={`flex h-6 w-6 items-center justify-center rounded-full ${pillCls}`}
                title="关闭面板"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span>封面莫奈动态取色 (色相 {hue}°)</span>
                <CustomToggle
                  checked={dynamicMonetColor}
                  onChange={(v) => mgr.updatePluginSetting(PLUGIN_ID, "dynamicMonetColor", v)}
                />
              </div>
              <div className="flex items-center justify-between">
                <span>黑胶唱片旋转与唱臂联动</span>
                <CustomToggle
                  checked={vinylSpin}
                  onChange={(v) => mgr.updatePluginSetting(PLUGIN_ID, "vinylSpin", v)}
                />
              </div>
              <div className="flex items-center justify-between">
                <span>非当前行歌词景深模糊</span>
                <CustomToggle
                  checked={lyricBlur}
                  onChange={(v) => mgr.updatePluginSetting(PLUGIN_ID, "lyricBlur", v)}
                />
              </div>
            </div>

            <OptionGrid
              label="播放页布局模式"
              value={layoutStyle}
              cols="grid-cols-2"
              activeBg={containerBg}
              activeColor={accentColor}
              idleCls={optIdleCls}
              onSelect={(v) => mgr.updatePluginSetting(PLUGIN_ID, "layoutStyle", v)}
              options={[
                ["split", "固定全屏双栏"],
                ["floating", "悬浮莫奈卡片"],
                ["vinylCenter", "居中黑胶莫奈"],
                ["lyricsFocus", "纯歌词专注"],
              ]}
            />

            <OptionGrid
              label="专辑封面样式"
              value={coverStyle}
              cols="grid-cols-3"
              activeBg={containerBg}
              activeColor={accentColor}
              idleCls={optIdleCls}
              onSelect={(v) => mgr.updatePluginSetting(PLUGIN_ID, "coverStyle", v)}
              options={[
                ["vinyl", "旋转黑胶"],
                ["squircle", "渐变圆角"],
                ["elevated", "悬浮阴影"],
              ]}
            />

            <OptionGrid
              label="播放页背景质感"
              value={backgroundStyle}
              cols="grid-cols-3"
              activeBg={containerBg}
              activeColor={accentColor}
              idleCls={optIdleCls}
              onSelect={(v) => mgr.updatePluginSetting(PLUGIN_ID, "backgroundStyle", v)}
              options={[
                ["monetGradient", "莫奈渐变"],
                ["liquidGlass", "流体玻璃"],
                ["solidTonal", "纯净单色"],
              ]}
            />

            <div className="grid grid-cols-2 gap-3">
              <OptionGrid
                label="歌词对齐"
                value={lyricAlign}
                cols="grid-cols-2"
                activeBg={containerBg}
                activeColor={accentColor}
                idleCls={optIdleCls}
                onSelect={(v) => mgr.updatePluginSetting(PLUGIN_ID, "lyricAlign", v)}
                options={[
                  ["left", "左对齐"],
                  ["center", "居中"],
                ]}
              />
              <OptionGrid
                label="歌词字号"
                value={lyricScale}
                cols="grid-cols-3"
                activeBg={containerBg}
                activeColor={accentColor}
                idleCls={optIdleCls}
                onSelect={(v) => mgr.updatePluginSetting(PLUGIN_ID, "lyricScale", v)}
                options={[
                  ["compact", "小"],
                  ["standard", "中"],
                  ["large", "大"],
                ]}
              />
            </div>
          </div>
        </div>
      )}

      {layoutStyle === "lyricsFocus" ? (
        <main className="relative z-10 flex min-h-0 w-full flex-1 flex-col px-8 pb-3 pt-2 lg:px-16">
          <div className="mb-3">{renderTrackHeader(true)}</div>
          <div className="min-h-0 flex-1">{renderLyrics(true)}</div>
        </main>
      ) : layoutStyle === "vinylCenter" ? (
        <main className="relative z-10 flex min-h-0 w-full flex-1 flex-col items-center gap-3 px-8 pb-2 pt-2 lg:px-16">
          {renderVinylDisc(240)}
          {renderTrackHeader(true)}
          <div className="min-h-0 w-full max-w-4xl flex-1">{renderLyrics(true, true)}</div>
        </main>
      ) : layoutStyle === "floating" ? (
        <main className="relative z-10 flex min-h-0 w-full flex-1 items-center justify-center px-6 py-3 lg:px-12">
          <div
            className={
              "squircle-card grid h-full w-full grid-cols-12 items-center gap-8 px-8 py-6 " +
              (isLight ? "bg-white/70" : "bg-black/34") +
              " shadow-2xl backdrop-blur-2xl lg:gap-12 lg:px-12"
            }
          >
            <section className="col-span-5 flex items-center justify-center">
              {renderArtwork(300)}
            </section>
            <section className="col-span-7 flex h-full min-h-0 flex-col">
              <div className="mb-4">{renderTrackHeader(lyricAlign === "center")}</div>
              <div className="min-h-0 flex-1">{renderLyrics(lyricAlign === "center")}</div>
            </section>
          </div>
        </main>
      ) : (
        <main
          className={
            "relative z-10 grid min-h-0 w-full flex-1 grid-cols-12 items-center " +
            "gap-8 px-8 py-3 lg:gap-14 lg:px-16"
          }
        >
          <section className="col-span-5 flex items-center justify-center">
            {renderArtwork(320)}
          </section>
          <section className="col-span-7 flex h-full min-h-0 flex-col">
            <div className="mb-4">{renderTrackHeader(lyricAlign === "center")}</div>
            <div className="min-h-0 flex-1">{renderLyrics(lyricAlign === "center")}</div>
          </section>
        </main>
      )}

      {renderBottomBar()}
    </div>
  );
}
