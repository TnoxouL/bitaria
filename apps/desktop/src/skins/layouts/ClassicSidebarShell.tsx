import { useState, type FormEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Disc3,
  Download,
  Heart,
  HeartPulse,
  Home,
  ListMusic,
  Maximize2,
  MessageSquare,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Square,
  Subtitles,
  X,
} from "lucide-react";
import { usePluginManager } from "../../plugins/registry";
import type { SlotComponentProps } from "../../plugins/sdk";
import type { NavView } from "../../types";
import { QualityPopover, SignalPathPopover } from "../AudioPopovers";
import { SmoothScrubBar } from "../SmoothScrubBar";
import { ThemeToggleSwitch } from "../ThemeToggleSwitch";

export function ClassicSidebarShell({ ctx, shell }: SlotComponentProps) {
  const { pluginSettings, activeTheme } = usePluginManager();
  const initialCompact = Boolean(pluginSettings["official.layout-classic-sidebar"]?.sidebarCompact);
  const [collapsed, setCollapsed] = useState(initialCompact);

  if (!shell) return null;

  const isLight = activeTheme.colorScheme === "light";
  const currentItem = ctx.progress.current_item;
  const currentTrack = currentItem?.source_type === "provider_track" ? currentItem.track : null;
  const title =
    currentItem?.source_type === "provider_track"
      ? currentItem.track.title
      : currentItem?.source_type === "local_file"
        ? currentItem.title ?? currentItem.path.split(/[\\/]/).pop() ?? "本地音轨"
        : "未在播放";
  const artist =
    currentItem?.source_type === "provider_track"
      ? currentItem.track.artists.join(" / ")
      : currentItem?.source_type === "local_file"
        ? "本地无损文件"
        : "从曲库选择一首开始聆听";
  const coverUrl = currentTrack?.cover_url ?? null;
  const isPlaying = ctx.progress.phase.state === "playing";
  const isLoading = ctx.progress.phase.state === "loading";
  const isLiked = currentTrack ? ctx.likedIds.has(currentTrack.id) : false;
  const durationMs = ctx.progress.duration_ms ?? currentTrack?.duration_ms ?? 0;
  const bufferedPct =
    durationMs > 0 && ctx.progress.buffered_ms
      ? Math.min(100, (ctx.progress.buffered_ms / durationMs) * 100)
      : 0;

  const navItems: Array<{ id: Exclude<NavView, "playlist_detail">; label: string; icon: typeof Home }> = [
    { id: "home", label: "首页", icon: Home },
    { id: "recommend", label: "发现", icon: Compass },
    { id: "playlists", label: "歌单", icon: Disc3 },
    { id: "downloads", label: "本地与下载", icon: Download },
  ];

  const isNavActive = (id: Exclude<NavView, "playlist_detail">) => {
    if (id === "recommend") {
      return shell.navView === "recommend" || shell.navView === "toplists" || shell.navView === "podcast";
    }
    if (id === "downloads") {
      return shell.navView === "downloads" || shell.navView === "local" || shell.navView === "cloud";
    }
    return shell.navView === id;
  };

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    shell.onSearchSubmit(shell.searchQuery);
  };

  const handleCycleMode = () => {
    if (ctx.actions.advancePlayMode) {
      ctx.actions.advancePlayMode();
      return;
    }
    const order = ["sequential", "repeat_all", "repeat_one", "shuffle"] as const;
    const idx = order.indexOf(ctx.settings.play_mode);
    ctx.actions.cyclePlayMode(order[(idx + 1) % order.length]);
  };

  const modeLabel = ctx.heartbeatActive
    ? "心动模式"
    : ctx.settings.play_mode === "shuffle"
      ? "随机播放"
      : ctx.settings.play_mode === "repeat_one"
        ? "单曲循环"
        : ctx.settings.play_mode === "repeat_all"
          ? "列表循环"
          : "顺序播放";

  const surfaceCls = isLight
    ? "bg-white/85 border-zinc-200/80 text-zinc-900"
    : "bg-[var(--ba-bg-elevated)] border-white/[0.08] text-zinc-100";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--ba-bg-base)] text-[var(--ba-text-primary)]">
      <header
        onMouseDown={(e) => {
          const target = e.target as HTMLElement;
          if (!target.closest("button, input, a")) {
            shell.onStartWindowDrag();
          }
        }}
        className={`flex h-12 shrink-0 select-none items-center justify-between gap-3 border-b px-3 ${surfaceCls}`}
      >
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 pl-1">
            <img src="/bitaria-logo.svg" alt="BitAria" className="h-5 w-5" />
            <span className="text-sm font-semibold tracking-tight">BitAria</span>
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? "展开侧栏" : "收起侧栏"}
            className="ba-btn flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={!shell.canGoBack}
              onClick={shell.onGoBack}
              title="返回"
              className={
                "flex h-7 w-7 items-center justify-center rounded-md transition-colors " +
                (shell.canGoBack
                  ? "text-zinc-300 hover:bg-white/10 hover:text-white"
                  : "cursor-default text-zinc-600/60")
              }
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!shell.canGoForward}
              onClick={shell.onGoForward}
              title="前进"
              className={
                "flex h-7 w-7 items-center justify-center rounded-md transition-colors " +
                (shell.canGoForward
                  ? "text-zinc-300 hover:bg-white/10 hover:text-white"
                  : "cursor-default text-zinc-600/60")
              }
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSearch} className="relative flex w-full max-w-md items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={shell.searchQuery}
            onChange={(e) => shell.onSearchChange(e.target.value)}
            placeholder="搜索音乐、歌手、专辑或歌单 (Ctrl+K)"
            className={
              "h-8 w-full rounded-full border pl-9 pr-3 text-xs outline-none transition " +
              (isLight
                ? "border-zinc-300/80 bg-zinc-100/80 text-zinc-900 placeholder:text-zinc-500"
                : "border-white/10 bg-white/[0.06] text-zinc-100 placeholder:text-zinc-500")
            }
          />
        </form>

        <div className="flex items-center gap-2">
          <ThemeToggleSwitch />
          {shell.authStatus?.logged_in && (
            <button
              type="button"
              onClick={shell.onOpenSettings}
              className={
                "flex items-center gap-2 rounded-full border border-white/10 " +
                "bg-white/[0.05] py-0.5 pl-1 pr-2.5 text-xs"
              }
            >
              {shell.authStatus.avatar_url ? (
                <img
                  src={shell.authStatus.avatar_url}
                  alt={shell.authStatus.nickname ?? "User"}
                  className="h-5 w-5 rounded-full object-cover"
                />
              ) : (
                <div className="h-5 w-5 rounded-full bg-[var(--ba-accent)]" />
              )}
              <span className="max-w-[96px] truncate font-medium">
                {shell.authStatus.nickname ?? "已登录"}
              </span>
              {shell.authStatus.vip_icon_url ? (
                <img src={shell.authStatus.vip_icon_url} alt="VIP" className="h-4 w-auto object-contain" />
              ) : shell.authStatus.vip_label ? (
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold">
                  {shell.authStatus.vip_label}
                </span>
              ) : null}
            </button>
          )}
          <button
            type="button"
            onClick={shell.onOpenSettings}
            title="设置"
            className={
              "flex h-7 w-7 items-center justify-center rounded-md transition-colors " +
              (shell.navView === "settings"
                ? "text-[var(--ba-accent)] hover:bg-white/10"
                : "text-zinc-400 hover:bg-white/10 hover:text-white")
            }
          >
            <Settings className="h-4 w-4" />
          </button>
          <div className="ml-1 flex items-center gap-0.5">
            <button
              type="button"
              onClick={shell.onMinimizeWindow}
              className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={shell.onToggleMaximizeWindow}
              className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10"
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={shell.onCloseWindow}
              className={
                "flex h-7 w-7 items-center justify-center rounded-md " +
                "text-zinc-400 hover:bg-rose-500/80 hover:text-white"
              }
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          className={`flex shrink-0 flex-col border-r transition-all duration-200 ${
            collapsed ? "w-16" : "w-56"
          } ${surfaceCls}`}
        >
          <nav className="flex flex-col gap-1 p-2.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => shell.onSelectView(item.id)}
                  title={item.label}
                  className={`ba-btn flex items-center gap-3 rounded-xl px-3 py-2 text-xs font-medium ${
                    active
                      ? "bg-[var(--ba-accent)] text-[var(--ba-accent-contrast)]"
                      : isLight
                        ? "text-zinc-700 hover:bg-zinc-200/70"
                        : "text-zinc-300 hover:bg-white/[0.07]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              );
            })}
          </nav>

          {!collapsed && shell.playlists.length > 0 && (
            <div className="flex min-h-0 flex-1 flex-col border-t border-white/[0.06] px-2.5 pt-2.5">
              <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                我的歌单 ({shell.playlists.length})
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pb-3">
                {shell.playlists.slice(0, 24).map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => shell.onOpenPlaylist(pl)}
                    className={
                      "flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs " +
                      (isLight
                        ? "text-zinc-700 hover:bg-zinc-200/60"
                        : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100")
                    }
                  >
                    {pl.cover_url ? (
                      <img src={pl.cover_url} alt={pl.title} className="h-5 w-5 shrink-0 rounded object-cover" />
                    ) : (
                      <Disc3 className="h-4 w-4 shrink-0 opacity-60" />
                    )}
                    <span className="truncate">{pl.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--ba-bg-base)]">
          {shell.mainContent}
        </main>
      </div>

      <footer
        className={`flex h-[76px] shrink-0 items-center justify-between gap-4 border-t px-4 ${surfaceCls}`}
      >
        <div className="flex w-[28%] min-w-[200px] items-center gap-3">
          <button
            type="button"
            onClick={ctx.actions.openNowPlaying}
            title="展开沉浸播放页"
            className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-white/10"
          >
            {coverUrl ? (
              <img src={coverUrl} alt={title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-white/5">
                <Disc3 className="h-5 w-5 text-zinc-500" />
              </div>
            )}
            <div
              className={
                "absolute inset-0 flex items-center justify-center bg-black/50 " +
                "opacity-0 transition group-hover:opacity-100"
              }
            >
              <Maximize2 className="h-4 w-4 text-white" />
            </div>
          </button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold">{title}</div>
            <div className="truncate text-[11px] text-zinc-400">{artist}</div>
          </div>
          {currentTrack && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => ctx.actions.toggleLike(currentTrack)}
                title={isLiked ? "取消喜欢" : "喜欢"}
                className="ba-btn flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10"
              >
                <Heart
                  className={`h-4 w-4 ${isLiked ? "fill-rose-500 text-rose-500" : "text-zinc-400"}`}
                />
              </button>
              <button
                type="button"
                onClick={shell.onOpenComments}
                title="评论区"
                className="ba-btn flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10"
              >
                <MessageSquare className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        <div className="flex w-[44%] max-w-xl flex-col items-center gap-1">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleCycleMode}
              title={modeLabel}
              className={`ba-btn flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 ${
                ctx.heartbeatActive ? "text-rose-400" : "text-zinc-400"
              }`}
            >
              {ctx.heartbeatActive ? (
                <HeartPulse className="h-4 w-4" />
              ) : ctx.settings.play_mode === "shuffle" ? (
                <Shuffle className="h-3.5 w-3.5" />
              ) : ctx.settings.play_mode === "repeat_one" ? (
                <Repeat1 className="h-3.5 w-3.5" />
              ) : (
                <Repeat className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={ctx.actions.prev}
              className="ba-btn flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10"
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={ctx.actions.togglePlay}
              style={{
                backgroundColor: "var(--ba-accent)",
                color: "var(--ba-accent-contrast)",
              }}
              className="ba-btn flex h-9 w-9 items-center justify-center rounded-full shadow-md"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" />
              )}
            </button>
            <button
              type="button"
              onClick={ctx.actions.next}
              className="ba-btn flex h-8 w-8 items-center justify-center rounded-full text-zinc-300 hover:bg-white/10"
            >
              <SkipForward className="h-4 w-4" />
            </button>
          </div>
          <div className="w-full">
            <SmoothScrubBar
              positionMs={ctx.progress.position_ms}
              durationMs={durationMs}
              bufferedPct={bufferedPct}
              isLoading={isLoading}
              onSeek={ctx.actions.seek}
            />
          </div>
        </div>

        <div className="flex w-[28%] items-center justify-end gap-1.5">
          <SignalPathPopover
            phase={ctx.progress.phase}
            currentItem={ctx.progress.current_item}
            signalPath={ctx.progress.signal_path}
            direction="up"
            align="right"
          />
          <QualityPopover
            currentTier={ctx.settings.quality_tier}
            authoritativeFormat={ctx.progress.signal_path.authoritative_format}
            availableQualities={ctx.availableQualities}
            showAiQualities={ctx.settings.show_ai_qualities}
            onSelectTier={ctx.actions.setQuality}
            onToggleAi={ctx.actions.setShowAiQualities}
            direction="up"
            align="right"
          />
          <button
            type="button"
            onClick={shell.onOpenDsp}
            title="64-bit DSP 均衡器"
            className={
              "ba-btn flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] " +
              "font-medium text-zinc-300 hover:bg-white/10"
            }
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>DSP</span>
          </button>
          <button
            type="button"
            onClick={shell.onToggleDesktopLyrics}
            title="桌面歌词"
            className={`ba-btn flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white/10 ${
              shell.desktopLyricsVisible ? "text-[var(--ba-accent)]" : "text-zinc-400"
            }`}
          >
            <Subtitles className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={shell.onOpenQueue}
            title="播放队列"
            className="ba-btn flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10"
          >
            <ListMusic className="h-4 w-4" />
          </button>
        </div>
      </footer>
    </div>
  );
}
