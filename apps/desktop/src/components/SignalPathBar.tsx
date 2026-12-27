import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  History,
  Minus,
  Search,
  Settings,
  Square,
  User,
  X,
} from "lucide-react";
import { bitariaApi } from "../api";
import { BitAriaLogo } from "../ui/BitAriaLogo";
import type {
  AuthSessionStatus,
  ListenTogetherUser,
  NavView,
  PlayableItem,
  PlaybackPhase,
  SignalPathSnapshot,
} from "../types";
import { useI18n } from "../i18n";
import { usePluginManager } from "../plugins/registry";
import { ThemeToggleSwitch } from "../skins/ThemeToggleSwitch";

const HISTORY_KEY = "bitaria.search.history";
const HOT_SUGGESTIONS = ["周杰伦", "YOASOBI", "HOYO-MiX", "n-buna", "林俊杰", "Hi-Res 试音"];

function loadSearchHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveSearchHistory(keyword: string): string[] {
  const clean = keyword.trim();
  if (clean === "") return loadSearchHistory();
  const next = [clean, ...loadSearchHistory().filter((k) => k !== clean)].slice(0, 6);
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    return next;
  }
  return next;
}

interface SignalPathBarProps {
  phase: PlaybackPhase;
  currentItem: PlayableItem | null;
  signalPath: SignalPathSnapshot;
  statusMessage: string | null;
  onDismissStatus: () => void;
  auth: AuthSessionStatus | null;
  activeView: NavView;
  nowPlayingOpen: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  searchKeywords: string;
  onGoBack: () => void;
  onGoForward: () => void;
  onSelectView: (view: Exclude<NavView, "playlist_detail">) => void;
  onSearchKeywordsChange: (keywords: string) => void;
  onSearchSubmit: (overrideKeywords?: string) => void;
  onOpenSettings: () => void;
  onOpenMyProfile?: () => void;
  listenTogetherActive?: boolean;
  listenTogetherUsers?: ListenTogetherUser[];
  onOpenListenTogether?: () => void;
}

export function SignalPathBar({
  statusMessage,
  onDismissStatus,
  auth,
  activeView,
  nowPlayingOpen,
  canGoBack,
  canGoForward,
  searchKeywords,
  onGoBack,
  onGoForward,
  onSelectView,
  onSearchKeywordsChange,
  onSearchSubmit,
  onOpenSettings,
  onOpenMyProfile,
  listenTogetherActive,
  listenTogetherUsers,
  onOpenListenTogether,
}: SignalPathBarProps) {
  const { t } = useI18n();
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const [isMaximized, setIsMaximized] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [history, setHistory] = useState<string[]>(loadSearchHistory);
  const [guessList, setGuessList] = useState<string[]>(HOT_SUGGESTIONS);
  const [liveSuggests, setLiveSuggests] = useState<Array<{ label: string; kind: string; query: string }>>([]);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (
      bitariaApi.providerInvokeExtension("netease", "catalog.search_hot", {}) as Promise<{
        items?: Array<{ keyword?: string }>;
      }>
    )
      .then((res) => {
        if (cancelled || !Array.isArray(res?.items) || res.items.length === 0) return;
        const words = res.items
          .map((item) => item?.keyword?.trim() ?? "")
          .filter((w) => w.length > 0)
          .slice(0, 12);
        if (words.length > 0) setGuessList(words);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const q = searchKeywords.trim();
    if (!suggestOpen || q.length < 1) {
      setLiveSuggests([]);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (
        bitariaApi.providerInvokeExtension("netease", "catalog.search_suggest", {
          keyword: q,
        }) as Promise<{
          songs?: Array<{ title?: string; artists?: string[] }>;
          artists?: Array<{ name?: string }>;
          albums?: Array<{ name?: string }>;
        }>
      )
        .then((res) => {
          if (cancelled || !res) return;
          const next: Array<{ label: string; kind: string; query: string }> = [];
          for (const s of (res.songs ?? []).slice(0, 4)) {
            const title = s?.title?.trim();
            if (!title) continue;
            const artist = s.artists?.[0]?.trim();
            next.push({
              label: artist ? `${title} - ${artist}` : title,
              kind: "单曲",
              query: artist ? `${title} ${artist}` : title,
            });
          }
          for (const a of (res.artists ?? []).slice(0, 2)) {
            const name = a?.name?.trim();
            if (name) next.push({ label: name, kind: "歌手", query: name });
          }
          for (const al of (res.albums ?? []).slice(0, 2)) {
            const name = al?.name?.trim();
            if (name) next.push({ label: name, kind: "专辑", query: name });
          }
          setLiveSuggests(next);
        })
        .catch(() => {
          if (!cancelled) setLiveSuggests([]);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchKeywords, suggestOpen]);

  useEffect(() => {
    if (!auth?.logged_in) return;
    let cancelled = false;
    void bitariaApi
      .dailyRecommend()
      .then((list) => {
        if (cancelled || list.length === 0) return;
        const picks: string[] = [];
        const seen = new Set<string>();
        for (const t of list) {
          const title = t.title.split(/[（(]/)[0].trim();
          if (title && !seen.has(title)) {
            seen.add(title);
            picks.push(title);
          }
          const artist = t.artists[0]?.trim();
          if (artist && !seen.has(artist)) {
            seen.add(artist);
            picks.push(artist);
          }
          if (picks.length >= 12) break;
        }
        if (picks.length > 0) setGuessList(picks);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [auth?.logged_in]);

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
        setSuggestOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!suggestOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (searchBoxRef.current !== null && !searchBoxRef.current.contains(e.target as Node)) {
        setSuggestOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [suggestOpen]);

  const isHomeActive =
    !nowPlayingOpen &&
    (activeView === "home" || activeView === "daily" || activeView === "roaming" || activeView === "fm");
  const isDiscoverActive =
    !nowPlayingOpen &&
    (activeView === "recommend" || activeView === "toplists" || activeView === "podcast");
  const isPlaylistsActive =
    !nowPlayingOpen &&
    (activeView === "playlists" || activeView === "playlist_detail" || activeView === "recent");
  const isDownloadsActive =
    !nowPlayingOpen && (activeView === "downloads" || activeView === "local" || activeView === "cloud");

  const navItems: Array<{
    id: Exclude<NavView, "playlist_detail">;
    label: string;
    active: boolean;
  }> = [
    { id: "home", label: t.nav.home, active: isHomeActive },
    { id: "recommend", label: t.nav.discover, active: isDiscoverActive },
    { id: "playlists", label: t.nav.playlists, active: isPlaylistsActive },
    { id: "downloads", label: t.nav.downloads, active: isDownloadsActive },
  ];

  const activeNavId = navItems.find((item) => item.active)?.id ?? null;
  const navBtnRefs = useRef<Partial<Record<Exclude<NavView, "playlist_detail">, HTMLButtonElement | null>>>({});
  const [navPill, setNavPill] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  useLayoutEffect(() => {
    const syncNavPill = () => {
      if (nowPlayingOpen || activeNavId === null) {
        setNavPill((prev) => (prev.width === 0 ? prev : { ...prev, width: 0 }));
        return;
      }
      const btn = navBtnRefs.current[activeNavId];
      if (!btn) return;
      const nextLeft = btn.offsetLeft;
      const nextWidth = btn.offsetWidth;
      setNavPill((prev) =>
        prev.left === nextLeft && prev.width === nextWidth && prev.ready
          ? prev
          : { left: nextLeft, width: nextWidth, ready: true },
      );
    };
    syncNavPill();
    window.addEventListener("resize", syncNavPill);
    return () => window.removeEventListener("resize", syncNavPill);
  }, [activeNavId, nowPlayingOpen, t.nav.home, t.nav.discover, t.nav.playlists, t.nav.downloads]);

  const trimmed = searchKeywords.trim();
  const filteredHot =
    trimmed === ""
      ? guessList
      : guessList.filter((s) => s.toLowerCase().includes(trimmed.toLowerCase()));

  function commitSearch(keyword: string) {
    const target = keyword.trim();
    if (target === "") return;
    setHistory(saveSearchHistory(target));
    onSearchKeywordsChange(target);
    setSuggestOpen(false);
    onSearchSubmit(target);
  }

  const vipIconUrl = auth?.logged_in === true ? (auth.vip_icon_url ?? null) : null;
  const vipDynamicIconUrl = auth?.logged_in === true ? (auth.vip_dynamic_icon_url ?? null) : null;
  const vipLabel = auth?.logged_in === true ? (auth.vip_label ?? null) : null;
  const [playVipIntro, setPlayVipIntro] = useState<boolean>(false);

  useEffect(() => {
    if (!vipDynamicIconUrl) {
      setPlayVipIntro(false);
      return undefined;
    }
    setPlayVipIntro(true);
    const timer = window.setTimeout(() => setPlayVipIntro(false), 2800);
    return () => window.clearTimeout(timer);
  }, [auth?.user_id, vipIconUrl, vipDynamicIconUrl]);

  const activeVipIconUrl = playVipIntro && vipDynamicIconUrl ? vipDynamicIconUrl : vipIconUrl;
  const hasVip =
    auth?.logged_in === true &&
    (activeVipIconUrl !== null ||
      (vipLabel !== null && vipLabel.length > 0) ||
      (auth.vip_type !== null && auth.vip_type > 0));
  const isMacOs =
    typeof navigator !== "undefined" && /Mac|Darwin/i.test(navigator.platform || navigator.userAgent);

  return (
    <header
      data-tauri-drag-region
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest("input, textarea") === null) {
          e.preventDefault();
        }
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button, input, a") === null) {
          void bitariaApi.windowToggleMaximize().then(setIsMaximized).catch(() => {});
        }
      }}
      className={
        "relative z-50 flex h-14 shrink-0 select-none items-center justify-between gap-3 " +
        `${isMacOs ? "pl-20 pr-3" : "pl-5 pr-2"} ` +
        "transition-colors duration-300 [transition-timing-function:var(--ba-ease-s)] " +
        (nowPlayingOpen
          ? `${isLight ? "" : "preserve-light-text "}border-b border-transparent bg-transparent`
          : "border-b border-[var(--ba-border-subtle)] bg-[var(--ba-bg-base)]/95 backdrop-blur-xl")
      }
    >
      <div data-tauri-drag-region className="flex min-w-0 items-center gap-4">
        <button
          type="button"
          onClick={() => onSelectView("home")}
          className={`flex shrink-0 items-center gap-2 text-left transition-opacity duration-300 ${
            nowPlayingOpen ? "pointer-events-none opacity-0" : "opacity-100"
          }`}
        >
          <BitAriaLogo className="h-5 w-5 shrink-0" />
          <span className="hidden text-sm font-semibold tracking-wide text-[var(--ba-text-primary)] lg:inline">
            BitAria
          </span>
        </button>

        {!nowPlayingOpen && (
          <>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                disabled={!canGoBack}
                onClick={onGoBack}
                title="返回上一页"
                className={
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors " +
                  (canGoBack
                    ? isLight
                      ? "text-zinc-700 hover:bg-black/[0.08] hover:text-zinc-950"
                      : "text-zinc-300 hover:bg-white/[0.10] hover:text-white"
                    : isLight
                      ? "cursor-default text-zinc-400/50"
                      : "cursor-default text-zinc-600/60")
                }
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!canGoForward}
                onClick={onGoForward}
                title="前进到下一页"
                className={
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors " +
                  (canGoForward
                    ? isLight
                      ? "text-zinc-700 hover:bg-black/[0.08] hover:text-zinc-950"
                      : "text-zinc-300 hover:bg-white/[0.10] hover:text-white"
                    : isLight
                      ? "cursor-default text-zinc-400/50"
                      : "cursor-default text-zinc-600/60")
                }
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <nav className="relative flex items-center gap-1">
              {navPill.width > 0 && (
                <span
                  aria-hidden="true"
                  style={{
                    transform: `translate3d(${navPill.left}px, 0, 0)`,
                    width: `${navPill.width}px`,
                  }}
                  className={
                    "pointer-events-none absolute inset-y-0 left-0 rounded-full " +
                    (isLight ? "bg-black/[0.09]" : "bg-white/14") +
                    (navPill.ready
                      ? " transition-[transform,width] duration-300 " +
                        "[transition-timing-function:cubic-bezier(0.22,1,0.36,1)]"
                      : "")
                  }
                />
              )}
              {navItems.map((item) => (
                <button
                  key={item.id}
                  ref={(el) => {
                    navBtnRefs.current[item.id] = el;
                  }}
                  type="button"
                  onClick={() => onSelectView(item.id)}
                  className={
                    "ba-btn relative z-10 whitespace-nowrap rounded-full px-2.5 py-1.5 " +
                    "text-xs font-medium lg:px-3.5 " +
                    (item.active
                      ? isLight
                        ? "text-zinc-950"
                        : "text-white"
                      : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100")
                  }
                >
                  {item.label}
                </button>
              ))}
            </nav>
          </>
        )}
      </div>

      <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center justify-center gap-3 px-2">
        {!nowPlayingOpen && (
          <div ref={searchBoxRef} className="relative w-full max-w-md">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                commitSearch(searchKeywords);
              }}
              className={
                "flex w-full items-center gap-2 rounded-full bg-white/[0.06] px-3.5 py-1.5 " +
                "ring-1 ring-white/[0.08] transition-all duration-300 " +
                "[transition-timing-function:var(--ba-ease-s)] " +
                "focus-within:bg-white/[0.1] focus-within:ring-white/25"
              }
            >
            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchKeywords}
              onFocus={() => setSuggestOpen(true)}
              onChange={(e) => {
                onSearchKeywordsChange(e.target.value);
                setSuggestOpen(true);
              }}
              placeholder="搜索音乐、歌手、专辑或歌单 (Ctrl+K)"
              className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none"
            />
            {searchKeywords !== "" && (
              <button
                type="button"
                onClick={() => onSearchKeywordsChange("")}
                className="shrink-0 text-zinc-500 hover:text-zinc-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </form>

          {suggestOpen && (
            <div
              className={
                "absolute left-1/2 top-full z-50 mt-2 w-[360px] max-w-[90vw] -translate-x-1/2 " +
                "rounded-2xl border border-white/12 bg-zinc-950/96 p-3.5 text-xs " +
                "text-zinc-200 shadow-[0_10px_28px_rgba(15,23,42,0.14)] backdrop-blur-2xl"
              }
            >
              {trimmed !== "" && (
                <button
                  type="button"
                  onClick={() => commitSearch(trimmed)}
                  className={
                    "mb-2 flex w-full items-center gap-2 rounded-xl bg-white/[0.08] " +
                    "px-3 py-2 text-left text-white hover:bg-white/[0.14]"
                  }
                >
                  <Search className="h-3.5 w-3.5 text-sky-400" />
                  <span className="truncate">回车搜索 “{trimmed}” 全部单曲、歌手、专辑与歌单</span>
                </button>
              )}

              {trimmed !== "" && liveSuggests.length > 0 && (
                <div className="mb-2.5 space-y-0.5">
                  {liveSuggests.map((item) => (
                    <button
                      key={`${item.kind}:${item.label}`}
                      type="button"
                      onClick={() => commitSearch(item.query)}
                      className={
                        "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 " +
                        "text-left text-zinc-200 hover:bg-white/[0.08] hover:text-white"
                      }
                    >
                      <span className="truncate">{item.label}</span>
                      <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-zinc-400">
                        {item.kind}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {history.length > 0 && (
                <div className="mb-3">
                  <div className="mb-1.5 flex items-center justify-between px-1 text-[10px] text-zinc-500">
                    <span className="flex items-center gap-1.5">
                      <History className="h-3 w-3" />
                      <span>搜索历史</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        window.localStorage.removeItem(HISTORY_KEY);
                        setHistory([]);
                      }}
                      className="text-zinc-500 hover:text-rose-400"
                    >
                      清空
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {history.map((kw) => (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => commitSearch(kw)}
                        className={
                          "rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] " +
                          "text-zinc-300 hover:bg-white/[0.14] hover:text-white"
                        }
                      >
                        {kw}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1.5 px-1 text-[10px] text-zinc-500">猜你喜欢</div>
                <div className="flex flex-wrap gap-1.5">
                  {filteredHot.map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => commitSearch(kw)}
                      className={
                        "max-w-[160px] truncate rounded-full bg-white/[0.06] px-2.5 py-1 " +
                        "text-[11px] text-zinc-300 hover:bg-white/[0.14] hover:text-white"
                      }
                    >
                      {kw}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          </div>
        )}

        {!nowPlayingOpen && statusMessage !== null && (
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
        <ThemeToggleSwitch />

        <button
          type="button"
          onClick={auth?.logged_in && onOpenMyProfile ? onOpenMyProfile : onOpenSettings}
          title={auth?.logged_in ? "查看个人主页" : "登录账号"}
          className={
            "flex cursor-pointer items-center gap-2 rounded-full bg-white/[0.06] px-2.5 py-1 " +
            "text-xs text-zinc-200 transition hover:bg-white/[0.12]"
          }
        >
          {auth?.logged_in && auth.avatar_url ? (
            <img src={auth.avatar_url} alt="" className="h-5 w-5 rounded-full object-cover" />
          ) : (
            <User className="h-3.5 w-3.5 text-zinc-400" />
          )}
          <span className="hidden max-w-24 truncate lg:inline">
            {auth?.logged_in ? (auth.nickname ?? `UID ${auth.user_id}`) : "登录"}
          </span>
          {hasVip &&
            (activeVipIconUrl ? (
              <img
                src={activeVipIconUrl}
                alt={vipLabel ?? "VIP"}
                title={vipLabel ?? "VIP"}
                referrerPolicy="no-referrer"
                className="h-4 w-auto shrink-0 object-contain"
              />
            ) : (
              <span
                title={vipLabel ?? "VIP"}
                className={
                  "inline-flex shrink-0 items-center rounded-full border border-white/15 " +
                  "bg-[#201f24] px-2 py-0.5 text-[9px] font-semibold tracking-wider text-zinc-200"
                }
              >
                {vipLabel ?? "VIP"}
              </span>
            ))}
        </button>

        {listenTogetherActive && onOpenListenTogether && (
          <button
            type="button"
            onClick={onOpenListenTogether}
            title="正在一起听 · 点击管理房间"
            className={
              "flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-emerald-400/25 " +
              "bg-emerald-500/12 px-2.5 text-[11px] font-medium text-emerald-300 " +
              "transition-colors hover:bg-emerald-500/20"
            }
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            {listenTogetherUsers && listenTogetherUsers.length > 0 && (
              <span className="flex -space-x-1.5">
                {listenTogetherUsers.slice(0, 2).map((u) =>
                  u.avatar_url ? (
                    <img
                      key={u.user_id}
                      src={u.avatar_url}
                      alt={u.nickname}
                      className="h-4 w-4 rounded-full object-cover ring-1 ring-black/60"
                    />
                  ) : null,
                )}
              </span>
            )}
            <span>一起听 · {Math.max(1, listenTogetherUsers?.length ?? 1)}人</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          title="设置与界面插件"
          className={
            "flex h-7 w-7 items-center justify-center rounded-md transition-colors " +
            (activeView === "settings" && !nowPlayingOpen
              ? isLight
                ? "text-[var(--ba-accent)] hover:bg-black/[0.08]"
                : "text-[var(--ba-accent)] hover:bg-white/[0.10]"
              : isLight
                ? "text-zinc-600 hover:bg-black/[0.08] hover:text-zinc-950"
                : "text-zinc-400 hover:bg-white/[0.10] hover:text-white")
          }
        >
          <Settings className="h-4 w-4" />
        </button>

        {!isMacOs && (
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
        )}
      </div>
    </header>
  );
}
