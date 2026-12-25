import { useCallback, useEffect, useRef, useState, type UIEvent } from "react";
import {
  ArrowDownCircle,
  Calendar,
  Check,
  Disc3,
  Heart,
  HeartPulse,
  ListPlus,
  MessageSquare,
  Play,
  Radar,
  Radio,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { bitariaApi } from "../api";
import { ArtistTextLink } from "../components/ArtistTextLink";
import { RoamingModeBar } from "../components/RoamingModeBar";
import { TrackContextMenu, type TrackContextMenuState } from "../components/TrackContextMenu";
import { ListSearchInput } from "../ui/ListSearchInput";
import type {
  AuthSessionStatus,
  PlayableItem,
  PlaylistSummary,
  TrackSummary,
} from "../types";
import { formatDurationMs } from "../utils/format";
import { loadOfflinePlaylistTracks, saveOfflinePlaylistTracks } from "../utils/offlineCache";
import { useProviderCapabilities } from "../utils/useProviderCapabilities";

export type HomeDeckKey = "liked" | "roaming" | "daily" | "radar";

const sessionDeckCache = new Map<string, TrackSummary[]>();
let sessionDailyCover: string | null = null;
let sessionActiveDeck: HomeDeckKey = "liked";

export function appendTracksToHomeCache(cacheKey: string, nextTracks: TrackSummary[]): void {
  const existing = sessionDeckCache.get(cacheKey);
  if (!existing) return;
  const seen = new Set(existing.map((t) => t.id));
  const merged = [...existing];
  for (const t of nextTracks) {
    if (!seen.has(t.id)) {
      seen.add(t.id);
      merged.push(t);
    }
  }
  sessionDeckCache.set(cacheKey, merged);
}

interface HomeGalleryViewProps {
  auth: AuthSessionStatus | null;
  playlists: PlaylistSummary[];
  likedIds: Set<string>;
  downloadedKeys?: Set<string>;
  roamingAppendSeq: number;
  onToggleLike: (track: TrackSummary) => void;
  onDownloadTrack?: (track: TrackSummary) => void;
  onAddToPlaylist: (track: TrackSummary) => void;
  onOpenComments: (track: TrackSummary) => void;
  onOpenArtist?: (artistId: string) => void;
  onOpenAlbum?: (albumId: string) => void;
  onEnqueueItem: (item: PlayableItem) => void;
  onStartHeartbeat: (track?: TrackSummary) => void;
  onPlayTracks: (
    tracks: TrackSummary[],
    startIndex: number,
    roamingMeta?: { mode: string; subMode: string | null; cacheKey: string },
    playOptions?: { playAll?: boolean; isLikedContext?: boolean },
  ) => void;
  onNotice: (msg: string) => void;
}

export function HomeGalleryView({
  auth,
  playlists,
  likedIds,
  downloadedKeys,
  roamingAppendSeq,
  onToggleLike,
  onDownloadTrack,
  onAddToPlaylist,
  onOpenComments,
  onOpenArtist,
  onOpenAlbum,
  onEnqueueItem,
  onStartHeartbeat,
  onPlayTracks,
  onNotice,
}: HomeGalleryViewProps) {
  const [activeDeck, setActiveDeckState] = useState<HomeDeckKey>(sessionActiveDeck);
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [visibleCount, setVisibleCount] = useState(30);
  const [loading, setLoading] = useState(false);
  const [roamingMode, setRoamingMode] = useState("DEFAULT");
  const [roamingSubMode, setRoamingSubMode] = useState<string | null>(null);
  const [roamingLabel, setRoamingLabel] = useState("默认漫游");
  const [dailyCover, setDailyCover] = useState<string | null>(sessionDailyCover);
  const { primaryProvider, anyCapability, syncSeq: providerSyncSeq } = useProviderCapabilities();
  const prevPrimaryIdRef = useRef<string | null>(null);
  const [contextMenu, setContextMenu] = useState<TrackContextMenuState | null>(null);
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;

  const primaryProviderId = primaryProvider?.provider_id ?? null;
  const hasHeartbeatProvider = anyCapability.heartbeat_mode;

  useEffect(() => {
    if (prevPrimaryIdRef.current !== primaryProviderId) {
      prevPrimaryIdRef.current = primaryProviderId;
      sessionDeckCache.clear();
      sessionDailyCover = null;
      setDailyCover(null);
    }
  }, [primaryProviderId]);

  const likedPlaylist = playlists[0] ?? null;
  const likedPlaylistId = likedPlaylist?.id ?? null;
  const todayNum = new Date().getDate();
  const isLoggedIn = auth?.logged_in === true || Boolean(primaryProvider?.has_cookie);

  function setActiveDeck(next: HomeDeckKey) {
    sessionActiveDeck = next;
    setActiveDeckState(next);
  }

  const getCacheKey = useCallback(
    (deck: HomeDeckKey, rMode: string, rSub: string | null): string => {
      const pid = primaryProviderId ?? "local";
      if (deck === "liked") return `${pid}:liked:${likedPlaylistId ?? ""}`;
      if (deck === "roaming") return `${pid}:roaming:${rMode}:${rSub ?? ""}`;
      return `${pid}:${deck}`;
    },
    [likedPlaylistId, primaryProviderId],
  );

  const loadDeck = useCallback(
    async (deck: HomeDeckKey, rMode: string, rSub: string | null, forceRefresh: boolean) => {
      if (primaryProviderId === null || !isLoggedIn) {
        setTracks([]);
        return;
      }
      if (deck === "liked" && likedPlaylistId === null) {
        setTracks([]);
        return;
      }
      const cacheKey = getCacheKey(deck, rMode, rSub);
      if (!forceRefresh && sessionDeckCache.has(cacheKey)) {
        const cached = sessionDeckCache.get(cacheKey) ?? [];
        setTracks(cached);
        setVisibleCount((prev) => Math.max(30, Math.min(prev, cached.length || 30)));
        return;
      }
      setLoading(true);
      setVisibleCount(30);
      try {
        let fetched: TrackSummary[] = [];
        if (deck === "liked" && likedPlaylistId !== null) {
          const detail = await bitariaApi.playlistDetail(likedPlaylistId);
          fetched = detail.tracks;
          if (fetched.length > 0) saveOfflinePlaylistTracks(likedPlaylistId, fetched);
        } else if (deck === "roaming") {
          fetched = await bitariaApi.personalFmMode(rMode, rSub, 12);
        } else if (deck === "daily") {
          fetched = await bitariaApi.dailyRecommend();
          if (fetched[0]?.cover_url) {
            sessionDailyCover = fetched[0].cover_url;
            setDailyCover(fetched[0].cover_url);
          }
        } else {
          fetched = await bitariaApi.personalFmMode("EXPLORE", null, 12);
        }
        sessionDeckCache.set(cacheKey, fetched);
        setTracks(fetched);
        if (forceRefresh && (deck === "roaming" || deck === "radar") && fetched.length > 0) {
          const modeForMeta = deck === "radar" ? "EXPLORE" : rMode;
          const subForMeta = deck === "radar" ? null : rSub;
          onPlayTracks(fetched, 0, { mode: modeForMeta, subMode: subForMeta, cacheKey });
        }
      } catch (err: unknown) {
        if (deck === "liked" && likedPlaylistId !== null) {
          const offline = loadOfflinePlaylistTracks(likedPlaylistId);
          if (offline.length > 0) {
            sessionDeckCache.set(cacheKey, offline);
            setTracks(offline);
            noticeRef.current(`当前离线，已加载本地缓存歌单 (${offline.length} 首)`);
            return;
          }
        }
        noticeRef.current(`加载首页内容失败: ${String(err)}`);
      } finally {
        setLoading(false);
      }
    },
    [isLoggedIn, primaryProviderId, likedPlaylistId, getCacheKey, onPlayTracks],
  );

  const [listQuery, setListQuery] = useState<string>("");

  useEffect(() => {
    setListQuery("");
    void loadDeck(activeDeck, roamingMode, roamingSubMode, false);
  }, [activeDeck, roamingMode, roamingSubMode, providerSyncSeq, loadDeck]);

  useEffect(() => {
    if (roamingAppendSeq === 0) return;
    const key = getCacheKey(activeDeck, roamingMode, roamingSubMode);
    const cached = sessionDeckCache.get(key);
    if (cached) {
      setTracks([...cached]);
    }
  }, [roamingAppendSeq, activeDeck, roamingMode, roamingSubMode, getCacheKey]);

  const normalizedQuery = listQuery.trim().toLowerCase();
  const filteredEntries = normalizedQuery
    ? tracks
        .map((track, origIdx) => ({ track, origIdx }))
        .filter(({ track }) => {
          const hay = `${track.title} ${track.artists.join(" ")} ${track.album}`.toLowerCase();
          return hay.includes(normalizedQuery);
        })
    : tracks.map((track, origIdx) => ({ track, origIdx }));
  const visibleEntries = normalizedQuery ? filteredEntries : filteredEntries.slice(0, visibleCount);
  const hasMore = !normalizedQuery && visibleCount < tracks.length;

  function handleScrollContainer(e: UIEvent<HTMLDivElement>) {
    if (!hasMore) return;
    const el = e.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 280) {
      setVisibleCount((prev) => Math.min(tracks.length, prev + 30));
    }
  }

  function handlePlayDeck(startIndex: number, playAll = false) {
    if (tracks.length === 0) return;
    if (activeDeck === "roaming" || activeDeck === "radar") {
      const modeForMeta = activeDeck === "radar" ? "EXPLORE" : roamingMode;
      const subForMeta = activeDeck === "radar" ? null : roamingSubMode;
      const cacheKey = getCacheKey(activeDeck, roamingMode, roamingSubMode);
      onPlayTracks(tracks, startIndex, { mode: modeForMeta, subMode: subForMeta, cacheKey }, { playAll });
      return;
    }
    onPlayTracks(tracks, startIndex, undefined, {
      playAll,
      isLikedContext: activeDeck === "liked",
    });
  }

  async function handleTrashRoaming(track: TrackSummary) {
    try {
      await bitariaApi.fmTrash(track.id);
      const key = getCacheKey(activeDeck, roamingMode, roamingSubMode);
      setTracks((prev) => {
        const next = prev.filter((item) => item.id !== track.id);
        sessionDeckCache.set(key, next);
        return next;
      });
      noticeRef.current(`已将「${track.title}」移出漫游推荐`);
    } catch (err: unknown) {
      noticeRef.current(`不喜欢操作失败: ${String(err)}`);
    }
  }

  const deckHeading =
    activeDeck === "liked"
      ? "我喜欢的音乐"
      : activeDeck === "roaming"
        ? `私人漫游 · ${roamingLabel}`
        : activeDeck === "daily"
          ? "每日推荐歌曲"
          : "私人雷达 · 宝藏发现";

  return (
    <div onScroll={handleScrollContainer} className="min-h-0 flex-1 overflow-y-auto px-8 py-7">
      <div className="mx-auto max-w-5xl space-y-8">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500">
              HOME · FOR YOU
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              {isLoggedIn ? `欢迎回来，${auth?.nickname ?? "聆听者"}` : "开始你的无损聆听"}
            </h1>
          </div>
          {hasHeartbeatProvider && (
            <button
              type="button"
              onClick={() => onStartHeartbeat()}
              className={
                "preserve-light-text flex cursor-pointer items-center gap-2 rounded-full " +
                "bg-gradient-to-r from-rose-500 to-pink-500 px-4 py-2 text-xs font-semibold " +
                "text-white shadow-lg shadow-rose-500/20 transition hover:brightness-110"
              }
            >
              <HeartPulse className="h-3.5 w-3.5" />
              <span>开启心动模式</span>
            </button>
          )}
        </div>

        <section className="grid grid-cols-2 gap-5 lg:grid-cols-4">
          <div
            onClick={() => setActiveDeck("liked")}
            className={
              "squircle-card preserve-light-text group aspect-square cursor-pointer overflow-hidden " +
              "bg-gradient-to-br from-rose-500/80 via-fuchsia-700/75 to-indigo-950 p-5 " +
              "shadow-xl transition duration-300 hover:-translate-y-1 " +
              (activeDeck === "liked" ? "ring-2 ring-rose-300/75" : "")
            }
          >
            {likedPlaylist?.cover_url && (
              <img
                src={likedPlaylist.cover_url}
                alt=""
                className={
                  "pointer-events-none absolute inset-0 h-full w-full object-cover " +
                  "opacity-35 transition duration-500 group-hover:scale-105"
                }
              />
            )}
            <div
              className={
                "pointer-events-none absolute inset-0 bg-gradient-to-t " +
                "from-black/80 via-black/25 to-transparent"
              }
            />
            <div className="relative z-10 flex h-full flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 backdrop-blur-md">
                  <Heart className="h-4 w-4 text-rose-200" fill="currentColor" />
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onStartHeartbeat();
                  }}
                  className={
                    "rounded-full bg-black/45 px-2.5 py-1 text-[10px] font-medium " +
                    "text-rose-200 backdrop-blur-md hover:bg-rose-500 hover:text-white"
                  }
                >
                  心动播放
                </button>
              </div>
              <div>
                <div className="text-lg font-bold text-white">我喜欢的音乐</div>
                <div className="mt-0.5 text-xs text-white/75">
                  {likedPlaylist !== null ? `${likedPlaylist.track_count} 首红心收藏` : "登录后同步红心歌单"}
                </div>
              </div>
            </div>
          </div>

          <div
            onClick={() => setActiveDeck("roaming")}
            className={
              "squircle-card preserve-light-text group aspect-square cursor-pointer overflow-hidden " +
              "bg-gradient-to-br from-sky-500/80 via-blue-700/80 to-slate-950 p-5 " +
              "shadow-xl transition duration-300 hover:-translate-y-1 " +
              (activeDeck === "roaming" ? "ring-2 ring-sky-300/75" : "")
            }
          >
            <div
              className={
                "pointer-events-none absolute -right-8 -top-8 h-36 w-36 " +
                "rounded-full bg-sky-300/25 blur-2xl"
              }
            />
            <div className="relative z-10 flex h-full flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 backdrop-blur-md">
                  <Radio className="h-4 w-4 text-sky-100" />
                </span>
                <span className="rounded-full bg-black/35 px-2.5 py-1 text-[10px] text-sky-100 backdrop-blur-md">
                  无限续播
                </span>
              </div>
              <div>
                <div className="text-lg font-bold text-white">私人漫游</div>
                <div className="mt-0.5 text-xs text-white/75">默认 / 熟悉 / 探索 / 情绪场景</div>
              </div>
            </div>
          </div>

          <div
            onClick={() => setActiveDeck("daily")}
            className={
              "squircle-card preserve-light-text group aspect-square cursor-pointer overflow-hidden " +
              "bg-gradient-to-br from-amber-500/85 via-orange-600/80 to-stone-950 p-5 " +
              "shadow-xl transition duration-300 hover:-translate-y-1 " +
              (activeDeck === "daily" ? "ring-2 ring-amber-300/75" : "")
            }
          >
            {dailyCover && (
              <img
                src={dailyCover}
                alt=""
                className={
                  "pointer-events-none absolute inset-0 h-full w-full object-cover " +
                  "opacity-35 transition duration-500 group-hover:scale-105"
                }
              />
            )}
            <div
              className={
                "pointer-events-none absolute inset-0 bg-gradient-to-t " +
                "from-black/80 via-black/25 to-transparent"
              }
            />
            <div className="relative z-10 flex h-full flex-col justify-between">
              <span
                className={
                  "flex h-9 w-fit items-center gap-1.5 rounded-full bg-white/15 px-3 " +
                  "text-xs font-bold text-amber-100 backdrop-blur-md"
                }
              >
                <Calendar className="h-3.5 w-3.5" />
                <span>{todayNum} 日</span>
              </span>
              <div>
                <div className="text-lg font-bold text-white">每日推荐</div>
                <div className="mt-0.5 text-xs text-white/75">根据你的口味每日 06:00 更新</div>
              </div>
            </div>
          </div>

          <div
            onClick={() => setActiveDeck("radar")}
            className={
              "squircle-card preserve-light-text group aspect-square cursor-pointer overflow-hidden " +
              "bg-gradient-to-br from-emerald-500/80 via-teal-700/80 to-zinc-950 p-5 " +
              "shadow-xl transition duration-300 hover:-translate-y-1 " +
              (activeDeck === "radar" ? "ring-2 ring-emerald-300/75" : "")
            }
          >
            <div
              className={
                "pointer-events-none absolute -bottom-8 -right-8 h-40 w-40 " +
                "rounded-full bg-emerald-300/20 blur-2xl"
              }
            />
            <div className="relative z-10 flex h-full flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 backdrop-blur-md">
                  <Radar className="h-4 w-4 text-emerald-100" />
                </span>
                <span className="rounded-full bg-black/35 px-2.5 py-1 text-[10px] text-emerald-200 backdrop-blur-md">
                  自动衍生
                </span>
              </div>
              <div>
                <div className="text-lg font-bold text-white">私人雷达</div>
                <div className="mt-0.5 text-xs text-white/75">挖掘你还没听过的好声音</div>
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">{deckHeading}</h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                {loading
                  ? "正在加载曲目..."
                  : activeDeck === "roaming" || activeDeck === "radar"
                    ? `当前已缓存 ${tracks.length} 首 · 播至末尾自动衍生续播`
                    : `共 ${tracks.length} 首曲目 · 点击上方卡片原地切换`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {tracks.length > 0 && (
                <ListSearchInput
                  value={listQuery}
                  onChange={setListQuery}
                  placeholder="在当前列表搜索..."
                  matchedCount={filteredEntries.length}
                  totalCount={tracks.length}
                />
              )}
              {isLoggedIn && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadDeck(activeDeck, roamingMode, roamingSubMode, true)}
                  className={
                    "flex items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 py-1.5 text-xs " +
                    "text-zinc-200 transition hover:bg-white/[0.14] disabled:opacity-50"
                  }
                  title="刷新当前列表（漫游/雷达将重新起播新批次）"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                  <span>刷新</span>
                </button>
              )}
              {tracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => handlePlayDeck(0, true)}
                  className={
                    "flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs " +
                    "font-semibold text-zinc-950 transition hover:bg-zinc-200"
                  }
                >
                  <Play className="h-3.5 w-3.5" fill="currentColor" />
                  <span>播放全部 ({tracks.length})</span>
                </button>
              )}
            </div>
          </div>

          {activeDeck === "roaming" && (
            <RoamingModeBar
              mode={roamingMode}
              subMode={roamingSubMode}
              loading={loading}
              onSelectMode={(mode, sub, label) => {
                setRoamingMode(mode);
                setRoamingSubMode(sub);
                setRoamingLabel(label);
              }}
            />
          )}

          {!isLoggedIn ? (
            <div
              className={
                "rounded-2xl border border-white/[0.07] bg-white/[0.03] " +
                "px-8 py-12 text-center text-xs text-zinc-500"
              }
            >
              点击右上角登录后，首页将自动加载你的红心歌单、私人漫游、每日推荐与私人雷达
            </div>
          ) : tracks.length === 0 && !loading ? (
            <div
              className={
                "rounded-2xl border border-white/[0.07] bg-white/[0.03] " +
                "px-8 py-12 text-center text-xs text-zinc-500"
              }
            >
              当前栏目暂无可展示曲目
            </div>
          ) : (
            <div
              className={
                "divide-y divide-white/[0.04] rounded-2xl border " +
                "border-white/[0.07] bg-white/[0.02] px-2 py-1"
              }
            >
              <div
                className={
                  "grid grid-cols-[36px_minmax(0,1fr)_minmax(0,0.58fr)_84px] " +
                  "items-center gap-3 px-3 py-2 text-[11px] text-zinc-500"
                }
              >
                <span className="text-center">#</span>
                <span>标题</span>
                <span className="hidden sm:block">专辑</span>
                <span className="text-right">喜欢 / 时长</span>
              </div>
              {visibleEntries.length === 0 && normalizedQuery ? (
                <div className="px-4 py-10 text-center text-xs text-zinc-500">
                  未找到包含「{listQuery.trim()}」的曲目
                </div>
              ) : (
                visibleEntries.map(({ track: t, origIdx }, idx) => {
                  const liked = likedIds.has(t.id);
                  return (
                    <div
                      key={`${t.id}-${origIdx}`}
                      onDoubleClick={() => handlePlayDeck(origIdx)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          track: t,
                          onPlay: () => handlePlayDeck(origIdx),
                        });
                      }}
                      className={
                        "group grid cursor-pointer grid-cols-[36px_minmax(0,1fr)_minmax(0,0.58fr)_84px] " +
                        "items-center gap-3 rounded-xl px-3 py-2 text-xs transition " +
                        "hover:bg-white/[0.08]"
                      }
                    >
                      <button
                        type="button"
                        onClick={() => handlePlayDeck(origIdx)}
                        className="flex h-7 w-7 items-center justify-center rounded-full"
                        title="播放"
                      >
                        <span className="font-mono text-[11px] text-zinc-500 group-hover:hidden">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <Play className="hidden h-3.5 w-3.5 text-white group-hover:block" fill="currentColor" />
                      </button>

                    <div className="flex min-w-0 items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                          {t.cover_url ? (
                            <img src={t.cover_url} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <Disc3 className="h-4 w-4 text-zinc-600" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-white">{t.title}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-400">
                            {downloadedKeys?.has(t.title.trim().toLowerCase()) && (
                              <span
                                title="已下载到本地"
                                className={
                                  "inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center " +
                                  "rounded-full bg-sky-500 text-white"
                                }
                              >
                                <Check className="h-2.5 w-2.5" strokeWidth={3} />
                              </span>
                            )}
                            <ArtistTextLink
                              artists={t.artists}
                              artistIds={t.artist_ids}
                              className="hover:text-white"
                              onSelectArtist={onOpenArtist}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="hidden shrink-0 items-center gap-1 group-hover:flex">
                        {!downloadedKeys?.has(t.title.trim().toLowerCase()) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDownloadTrack?.(t);
                            }}
                            className={
                              "flex h-7 w-7 items-center justify-center rounded-full " +
                              "text-zinc-400 hover:bg-white/[0.12] hover:text-white"
                            }
                            title="下载到本地"
                          >
                            <ArrowDownCircle className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddToPlaylist(t);
                          }}
                          className={
                            "flex h-7 w-7 items-center justify-center rounded-full " +
                            "text-zinc-400 hover:bg-white/[0.12] hover:text-white"
                          }
                          title="收藏到歌单"
                        >
                          <ListPlus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenComments(t);
                          }}
                          className={
                            "flex h-7 w-7 items-center justify-center rounded-full " +
                            "text-zinc-400 hover:bg-white/[0.12] hover:text-white"
                          }
                          title="查看评论"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                        </button>
                        {activeDeck === "roaming" && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleTrashRoaming(t);
                            }}
                            className={
                              "flex h-7 w-7 items-center justify-center rounded-full " +
                              "text-rose-400 hover:bg-rose-500/20"
                            }
                            title="不喜欢"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="hidden min-w-0 truncate text-xs text-zinc-400 sm:block">
                      {t.album_id ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenAlbum?.(t.album_id as string);
                          }}
                          className="max-w-full truncate hover:text-white hover:underline"
                        >
                          {t.album}
                        </button>
                      ) : (
                        <span className="truncate">{t.album}</span>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleLike(t);
                        }}
                        className={`p-1 ${liked ? "text-rose-400" : "text-zinc-600 hover:text-zinc-200"}`}
                        title={liked ? "取消喜欢" : "红心喜欢"}
                      >
                        <Heart className="h-3.5 w-3.5" fill={liked ? "currentColor" : "none"} />
                      </button>
                      <span className="w-11 text-right font-mono text-[11px] tabular-nums text-zinc-500">
                        {formatDurationMs(t.duration_ms)}
                      </span>
                    </div>
                  </div>
                );
              }))}
              {hasMore && (
                <div className="py-4 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => Math.min(tracks.length, prev + 40))}
                    className="rounded-full bg-white/[0.06] px-4 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.12]"
                  >
                    已显示 {visibleEntries.length} / {tracks.length} 首 · 向下滚动或点击加载更多
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <TrackContextMenu
        menu={contextMenu}
        liked={contextMenu !== null && likedIds.has(contextMenu.track.id)}
        onClose={() => setContextMenu(null)}
        onToggleLike={onToggleLike}
        onEnqueue={(t) => onEnqueueItem({ source_type: "provider_track", track: t })}
        onAddToPlaylist={onAddToPlaylist}
        onOpenComments={onOpenComments}
        onStartHeartbeat={(t) => onStartHeartbeat(t)}
        onNotice={onNotice}
      />
    </div>
  );
}
