import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Disc3,
  Minus,
  Pencil,
  Plus,
  Search,
  Settings,
  Square,
  Trash2,
  User,
  X,
} from "lucide-react";
import { bitariaApi } from "../api";
import type {
  AuthSessionStatus,
  PlayableItem,
  PlaybackPhase,
  PlaylistSummary,
  SearchCategory,
  SignalPathSnapshot,
} from "../types";
import { SignalPathPopover } from "../skins/AudioPopovers";
import type { NavView } from "./Sidebar";

interface SignalPathBarProps {
  phase: PlaybackPhase;
  currentItem: PlayableItem | null;
  signalPath: SignalPathSnapshot;
  statusMessage: string | null;
  onDismissStatus: () => void;
  auth: AuthSessionStatus | null;
  activeView: NavView;
  activePlaylistId: string | null;
  playlists: PlaylistSummary[];
  searchKeywords: string;
  searchCategory: SearchCategory;
  onSelectView: (view: Exclude<NavView, "playlist_detail">) => void;
  onSelectPlaylist: (playlist: PlaylistSummary) => void;
  onCreatePlaylist: () => void;
  onEditPlaylist: (playlist: PlaylistSummary) => void;
  onDeletePlaylist: (playlist: PlaylistSummary) => void;
  onSearchKeywordsChange: (keywords: string) => void;
  onSearchCategoryChange: (category: SearchCategory) => void;
  onSearchSubmit: () => void;
  onOpenSettings: () => void;
}

export function SignalPathBar({
  phase,
  currentItem,
  signalPath,
  statusMessage,
  onDismissStatus,
  auth,
  activeView,
  activePlaylistId,
  playlists,
  searchKeywords,
  searchCategory,
  onSelectView,
  onSelectPlaylist,
  onCreatePlaylist,
  onEditPlaylist,
  onDeletePlaylist,
  onSearchKeywordsChange,
  onSearchCategoryChange,
  onSearchSubmit,
  onOpenSettings,
}: SignalPathBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void bitariaApi
      .windowIsMaximized()
      .then(setIsMaximized)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!playlistMenuOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current !== null && !menuRef.current.contains(e.target as Node)) {
        setPlaylistMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [playlistMenuOpen]);

  const userId = auth?.logged_in ? auth.user_id : null;
  const isDiscoverActive =
    activeView === "daily" ||
    activeView === "recommend" ||
    activeView === "toplists" ||
    activeView === "search" ||
    activeView === "recent" ||
    activeView === "cloud";
  const isRoamingActive = activeView === "roaming" || activeView === "fm" || activeView === "podcast";

  return (
    <header
      data-tauri-drag-region
      onMouseDown={(e) => {
        if (e.button === 0 && (e.target as HTMLElement).closest("button, input, select, a") === null) {
          void bitariaApi.windowStartDragging("main");
        }
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button, input, select, a") === null) {
          void bitariaApi.windowToggleMaximize().then(setIsMaximized).catch(() => {});
        }
      }}
      className={
        "relative z-30 flex h-14 shrink-0 select-none items-center justify-between gap-3 " +
        "border-b border-[var(--ba-border-subtle)] bg-[var(--ba-bg-base)]/95 pl-5 pr-2 backdrop-blur-xl"
      }
    >
      <div className="flex min-w-0 items-center gap-5">
        <div className="flex shrink-0 items-center gap-2">
          <Disc3 className="h-4 w-4 text-[var(--ba-accent)]" />
          <span className="text-sm font-semibold tracking-wide text-[var(--ba-text-primary)]">BitAria</span>
        </div>

        <nav className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSelectView("daily")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              isDiscoverActive
                ? "bg-white/12 text-white"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            }`}
          >
            发现
          </button>
          <button
            type="button"
            onClick={() => onSelectView("roaming")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              isRoamingActive
                ? "bg-white/12 text-white"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            }`}
          >
            漫游
          </button>

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setPlaylistMenuOpen((v) => !v)}
              className={`flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                activeView === "playlist_detail" || playlistMenuOpen
                  ? "bg-white/12 text-white"
                  : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              }`}
            >
              <span>歌单</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>

            {playlistMenuOpen && (
              <div
                className={
                  "absolute left-0 top-full z-50 mt-2 w-72 rounded-2xl border border-white/12 " +
                  "bg-zinc-950/95 p-3 text-zinc-100 shadow-2xl shadow-black/80 backdrop-blur-2xl"
                }
              >
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-xs font-semibold">我的歌单 ({playlists.length})</span>
                  {auth?.logged_in && (
                    <button
                      type="button"
                      onClick={() => {
                        setPlaylistMenuOpen(false);
                        onCreatePlaylist();
                      }}
                      className={
                        "flex items-center gap-1 rounded-full bg-white/10 " +
                        "px-2 py-0.5 text-[11px] hover:bg-white/18"
                      }
                    >
                      <Plus className="h-3 w-3" />
                      <span>新建</span>
                    </button>
                  )}
                </div>
                <div className="max-h-72 space-y-0.5 overflow-y-auto">
                  {playlists.length === 0 ? (
                    <div className="px-2 py-4 text-center text-xs text-zinc-500">
                      {auth?.logged_in ? "暂无歌单" : "请先在设置中登录账号"}
                    </div>
                  ) : (
                    playlists.map((pl) => {
                      const isOwned = userId !== null && pl.creator_id === userId;
                      const selected = activeView === "playlist_detail" && activePlaylistId === pl.id;
                      return (
                        <div
                          key={pl.id}
                          className={`group flex items-center justify-between rounded-xl px-2.5 py-2 text-xs ${
                            selected ? "bg-white/12 text-white" : "text-zinc-300 hover:bg-white/[0.06]"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setPlaylistMenuOpen(false);
                              onSelectPlaylist(pl);
                            }}
                            className="min-w-0 flex-1 truncate text-left"
                          >
                            {pl.title}
                          </button>
                          {isOwned && (
                            <div className="ml-2 hidden items-center gap-1 group-hover:flex">
                              <button
                                type="button"
                                onClick={() => {
                                  setPlaylistMenuOpen(false);
                                  onEditPlaylist(pl);
                                }}
                                className="p-1 text-zinc-400 hover:text-white"
                                title="编辑歌单"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setPlaylistMenuOpen(false);
                                  onDeletePlaylist(pl);
                                }}
                                className="p-1 text-zinc-400 hover:text-rose-400"
                                title="删除歌单"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onSelectView("local")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              activeView === "local"
                ? "bg-white/12 text-white"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            }`}
          >
            本地
          </button>
        </nav>
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-center gap-3 px-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit();
          }}
          className={
            "flex w-full max-w-md items-center overflow-hidden rounded-full " +
            "bg-white/[0.05] px-3 py-1.5 ring-1 ring-white/8 focus-within:ring-white/25"
          }
        >
          <select
            value={searchCategory}
            onChange={(e) => onSearchCategoryChange(e.target.value as SearchCategory)}
            className="shrink-0 whitespace-nowrap bg-transparent pr-2 text-xs text-zinc-300 outline-none"
          >
            <option value="track" className="bg-zinc-900">
              单曲
            </option>
            <option value="playlist" className="bg-zinc-900">
              歌单
            </option>
            <option value="album" className="bg-zinc-900">
              专辑
            </option>
            <option value="artist" className="bg-zinc-900">
              歌手
            </option>
            <option value="podcast" className="bg-zinc-900">
              播客
            </option>
          </select>
          <Search className="ml-1 h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchKeywords}
            onChange={(e) => onSearchKeywordsChange(e.target.value)}
            placeholder="搜索歌曲、艺人、专辑... (Ctrl+K)"
            className="min-w-0 flex-1 bg-transparent px-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none"
          />
        </form>

        {statusMessage !== null && (
          <div
            className={
              "hidden max-w-xs items-center gap-1.5 rounded-full bg-amber-500/15 " +
              "px-3 py-1 text-[11px] text-amber-200 2xl:flex"
            }
          >
            <span className="truncate">{statusMessage}</span>
            <button type="button" onClick={onDismissStatus} className="shrink-0 text-amber-300">
              <X className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <div className="min-[900px]:hidden">
          <SignalPathPopover
            phase={phase}
            currentItem={currentItem}
            signalPath={signalPath}
            direction="down"
          />
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          className={
            "flex items-center gap-2 rounded-full bg-white/[0.06] px-2.5 py-1 " +
            "text-xs text-zinc-200 transition hover:bg-white/[0.12]"
          }
        >
          {auth?.logged_in && auth.avatar_url ? (
            <img src={auth.avatar_url} alt="" className="h-5 w-5 rounded-full object-cover" />
          ) : (
            <User className="h-3.5 w-3.5 text-zinc-400" />
          )}
          <span className="max-w-24 truncate">
            {auth?.logged_in ? (auth.nickname ?? `UID ${auth.user_id}`) : "登录"}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="设置与界面插件"
          className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
            activeView === "settings"
              ? "bg-white/15 text-white"
              : "text-zinc-400 hover:bg-white/10 hover:text-white"
          }`}
        >
          <Settings className="h-4 w-4" />
        </button>

        <div className="ml-1 flex items-center gap-0.5 pl-1">
          <button
            type="button"
            title="最小化"
            onClick={() => void bitariaApi.windowMinimize()}
            className="flex h-7 w-8 items-center justify-center rounded text-zinc-400 hover:bg-white/10"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={isMaximized ? "还原窗口" : "最大化"}
            onClick={() => void bitariaApi.windowToggleMaximize().then(setIsMaximized).catch(() => {})}
            className="flex h-7 w-8 items-center justify-center rounded text-zinc-400 hover:bg-white/10"
          >
            <Square className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="关闭"
            onClick={() => void bitariaApi.windowClose()}
            className="flex h-7 w-8 items-center justify-center rounded text-zinc-400 hover:bg-rose-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
