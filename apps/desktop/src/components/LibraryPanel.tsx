import { useCallback, useEffect, useState } from "react";
import { bitariaApi } from "../api";
import type {
  AlbumDetail, AlbumSummary, ArtistSummary, AuthSessionStatus,
  NavView, PlayableItem, PlaylistSummary, SearchCategory, TrackSummary,
} from "../types";
import { formatDurationMs } from "../utils/format";
import { ArtistTextLink } from "./ArtistTextLink";
import { EntitySubscribeButton, PersonalHubDrawer, TrackBatchActionBar } from "./LibraryExtrasBar";
import { openContextMenu, type ContextMenuItem } from "../ui/GlobalContextMenu";
import { SearchUsersSection, type SearchUserItem } from "./SearchUsersSection";
import { formatProviderLabel, isSupplementTrack } from "../utils/providerBadges";
import { SearchCardGrid } from "../skins/SearchCardGrid";
import { CompositeSearchView } from "../ui/CompositeSearchView";
import { CloudUploadButton } from "../ui/CloudUploadButton";
import { ListSearchInput } from "../ui/ListSearchInput";
import { loadOfflinePlaylistDetail, saveOfflinePlaylistTracks } from "../utils/offlineCache";
import type { CommentTarget } from "./CommentsPanel";
import { RoamingModeBar } from "./RoamingModeBar";
import {
  ArrowDownCircle,
  Check,
  CheckSquare,
  Copy,
  Download,
  Heart,
  HeartPulse,
  Link2,
  ListChecks,
  ListPlus,
  MessageSquare,
  Play,
  Plus,
  Square,
  Trash2,
} from "lucide-react";
import {
  CommentIcon, DiscIcon, EditIcon, HeartIcon, MusicNoteIcon, PlayIcon, PlusIcon, RefreshIcon, TrashIcon,
} from "./Icons";

type LibView = Exclude<NavView, "home" | "playlists" | "local" | "downloads" | "settings" | "comments" | "together">;
export interface LibraryNavigationRequest {
  view: LibView;
  playlistId?: string;
  artistId?: string;
  albumId?: string;
  searchKeywords?: string;
  searchCategory?: SearchCategory | "composite" | "user";
  searchUser?: SearchUserItem;
  seq: number;
}

interface LibraryPanelProps {
  navRequest: LibraryNavigationRequest;
  playlistRefreshSeq: number;
  auth: AuthSessionStatus | null;
  userPlaylists?: PlaylistSummary[];
  likedIds: Set<string>;
  downloadedKeys?: Set<string>;
  onToggleLike: (track: TrackSummary) => void;
  onDownloadTrack?: (track: TrackSummary) => void;
  onOpenComments: (target: CommentTarget) => void;
  onPlayTracks: (
    tracks: TrackSummary[],
    startIndex: number,
    roamingMeta?: { mode: string; subMode: string | null; cacheKey: string },
    playOptions?: { playAll?: boolean; isLikedContext?: boolean },
  ) => void;
  onEnqueueItem: (item: PlayableItem) => void;
  onAddToPlaylist: (track: TrackSummary) => void;
  onEditPlaylist: (playlist: PlaylistSummary) => void;
  onDeletePlaylist: (playlist: PlaylistSummary) => void;
  onPlaylistMutated: () => void;
  onNavigate?: (next: Omit<LibraryNavigationRequest, "seq">) => void;
  onNotice: (msg: string) => void;
}

const CLS_PRIMARY_BTN =
  "flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200";
const CLS_SUBTLE_BTN =
  "flex items-center gap-1 rounded-full bg-white/[0.07] px-3.5 py-1.5 text-xs text-zinc-200 " +
  "transition hover:bg-white/[0.13]";
const CLS_DANGER_BTN =
  "flex items-center gap-1 rounded-full bg-rose-500/15 px-3.5 py-1.5 text-xs " +
  "text-rose-300 transition hover:bg-rose-500/25";
const CLS_DL_BADGE =
  "ba-accent-solid inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full";
const CLS_THUMB_EMPTY =
  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-zinc-500";
const CLS_INPUT =
  "min-w-0 flex-1 rounded-full bg-white/[0.06] px-4 py-1.5 text-zinc-100 outline-none " +
  "ring-1 ring-white/10 focus:ring-white/25";
const CLS_HEART_BTN =
  "flex items-center gap-1.5 rounded-full bg-gradient-to-r from-rose-500 to-pink-500 px-4 py-1.5 " +
  "text-xs font-semibold text-white shadow-lg shadow-rose-500/20 hover:brightness-110 disabled:opacity-40";
const CLS_CARD =
  "group flex flex-col rounded-2xl bg-white/[0.03] p-3 text-left transition duration-300 " +
  "hover:-translate-y-0.5 hover:bg-white/[0.07]";
const CLS_HOVER_ICON =
  "flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-white/[0.12] hover:text-white";

function formatPublishDate(ms: number | null): string {
  if (ms === null || ms <= 0) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function LibraryPanel(props: LibraryPanelProps) {
  const {
    navRequest, playlistRefreshSeq, auth, userPlaylists = [], likedIds, onToggleLike, onOpenComments,
    onPlayTracks, onEnqueueItem, onAddToPlaylist, onEditPlaylist, onDeletePlaylist,
    onPlaylistMutated, onNavigate, onNotice, downloadedKeys, onDownloadTrack,
  } = props;
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [activeArtist, setActiveArtist] = useState<ArtistSummary | null>(null);
  const [activeAlbum, setActiveAlbum] = useState<AlbumDetail | null>(null);
  const [activePlaylist, setActivePlaylist] = useState<PlaylistSummary | null>(null);
  const [playlistSubscribed, setPlaylistSubscribed] = useState<boolean>(false);
  const [activeTitle, setActiveTitle] = useState<string>("探索音乐");
  const [activeSubtitle, setActiveSubtitle] = useState<string>("");
  const [radioIdInput, setRadioIdInput] = useState<string>("");
  const [searchCat, setSearchCat] = useState<SearchCategory | "composite" | "user">("composite");
  const [localKeywords, setLocalKeywords] = useState<string>("");
  const [trackFilter, setTrackFilter] = useState<string>("");
  const [batchMode, setBatchMode] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [lastCheckedIdx, setLastCheckedIdx] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [roamingMode, setRoamingMode] = useState<string>("DEFAULT");
  const [roamingSubMode, setRoamingSubMode] = useState<string | null>(null);
  const [qqAuth, setQqAuth] = useState<AuthSessionStatus | null>(null);
  const [contextMode, setContextMode] = useState<"main" | "playlist" | "album" | "artist" | "podcast">(
    "main",
  );

  useEffect(() => {
    setBatchMode(false);
    setSelectedIds(new Set());
    setLastCheckedIdx(null);
  }, [navRequest.seq, activePlaylist?.id, activeAlbum?.summary.id, activeArtist?.id]);

  function reloadCloudTracks() {
    void bitariaApi
      .cloudTracks(80, 0)
      .then((p) => {
        setTracks(p.tracks);
        setActiveSubtitle(`云盘共 ${p.total} 首`);
      })
      .catch(() => {});
  }

  async function deleteCloudTracksByIds(ids: string[]) {
    if (ids.length === 0) return;
    try {
      await bitariaApi.providerInvokeExtension("netease", "catalog.cloud_delete", {
        track_ids: ids,
      });
      const idSet = new Set(ids);
      setTracks((prev) => prev.filter((t) => !idSet.has(t.id)));
      setSelectedIds(new Set());
      onNotice(`已从云盘删除 ${ids.length} 首歌曲`);
      reloadCloudTracks();
    } catch (err) {
      onNotice(`云盘删除失败：${String(err)}`);
    }
  }

  async function matchCloudTrackById(cloudTrack: TrackSummary, targetId: string) {
    try {
      await bitariaApi.providerInvokeExtension("netease", "catalog.cloud_match", {
        cloud_track_id: cloudTrack.id,
        target_track_id: targetId,
      });
      onNotice(`已为「${cloudTrack.title}」匹配官方歌曲信息`);
      reloadCloudTracks();
    } catch (err) {
      onNotice(`匹配失败：${String(err)}`);
    }
  }

  async function removeTracksFromOwnedPlaylist(ids: string[]) {
    if (activePlaylist === null || ids.length === 0) return;
    try {
      await bitariaApi.playlistTracksModify(activePlaylist.id, ids, false);
      const idSet = new Set(ids);
      setTracks((prev) => prev.filter((t) => !idSet.has(t.id)));
      setSelectedIds(new Set());
      onPlaylistMutated();
      onNotice(`已从歌单移除 ${ids.length} 首曲目`);
    } catch (err) {
      onNotice(`移除曲目失败：${String(err)}`);
    }
  }

  function handleTrackContextMenu(
    e: React.MouseEvent,
    track: TrackSummary,
    origIdx: number,
    isLiked: boolean,
  ) {
    e.preventDefault();
    const isCloudView = navRequest.view === "cloud" && contextMode === "main";
    const info = `${track.title} - ${track.artists.join(" / ") || "未知艺人"}`;
    const items: ContextMenuItem[] = [
      {
        label: "立即播放",
        icon: Play,
        onSelect: () =>
          onPlayTracks(tracks, origIdx, undefined, { isLikedContext: isLikedPlaylistContext }),
      },
      {
        label: "加入播放队列",
        icon: Plus,
        onSelect: () => onEnqueueItem({ source_type: "provider_track", track }),
      },
    ];
    if (!isCloudView) {
      items.push({
        label: isLiked ? "取消红心喜欢" : "红心喜欢",
        icon: Heart,
        onSelect: () => onToggleLike(track),
      });
      items.push({
        label: "收藏到歌单",
        icon: ListPlus,
        onSelect: () => onAddToPlaylist(track),
      });
      items.push({
        label: "查看歌曲评论",
        icon: MessageSquare,
        onSelect: () =>
          onOpenComments({ resourceType: "track", resourceId: track.id, title: track.title }),
      });
    }
    if (onDownloadTrack) {
      items.push({
        label: "下载到本地",
        icon: Download,
        onSelect: () => onDownloadTrack(track),
      });
    }
    if (isCloudView) {
      items.push({
        label: "匹配官方歌曲信息",
        icon: Link2,
        onSelect: () => {
          setBatchMode(true);
          setSelectedIds(new Set([track.id]));
          onNotice("已选中该云盘曲目，可在顶部点击「匹配信息」输入官方歌曲 ID");
        },
      });
    }
    items.push({
      label: "复制歌名与歌手",
      icon: Copy,
      onSelect: () =>
        void navigator.clipboard
          ?.writeText(info)
          .then(() => onNotice(`已复制：${info}`))
          .catch(() => {}),
    });
    if (isCloudView) {
      items.push({
        label: "从云盘删除",
        icon: Trash2,
        danger: true,
        onSelect: () => void deleteCloudTracksByIds([track.id]),
      });
    } else if (isOwnedPlaylist) {
      items.push({
        label: "从歌单移除",
        icon: Trash2,
        danger: true,
        onSelect: () => void removeTracksFromOwnedPlaylist([track.id]),
      });
    }
    openContextMenu({
      x: e.clientX,
      y: e.clientY,
      title: track.title,
      subtitle: track.artists.join(" / ") || (isCloudView ? "音乐云盘" : ""),
      items,
    });
  }

  useEffect(() => {
    const syncQqAuth = () => {
      void bitariaApi
        .providerAuthStatus("qqmusic")
        .then((st) => setQqAuth(st))
        .catch(() => setQqAuth(null));
    };
    syncQqAuth();
    window.addEventListener("bitaria:providers-changed", syncQqAuth);
    return () => window.removeEventListener("bitaria:providers-changed", syncQqAuth);
  }, []);

  const clearDetails = useCallback(() => {
    setAlbums([]); setActiveArtist(null); setActiveAlbum(null); setActivePlaylist(null);
  }, []);

  const applyView = useCallback(
    (nextTracks: TrackSummary[], nextPlaylists: PlaylistSummary[], title: string, subtitle: string) => {
      setTracks(nextTracks);
      setPlaylists(nextPlaylists);
      setActiveTitle(title);
      setActiveSubtitle(subtitle);
      setTrackFilter("");
    },
    [],
  );

  const runTask = useCallback(
    async (errPrefix: string, clear: boolean, work: () => Promise<void>) => {
      setLoading(true);
      if (clear) clearDetails();
      try {
        await work();
      } catch (err: unknown) {
        onNotice(`${errPrefix}: ${String(err)}`);
      } finally {
        setLoading(false);
      }
    },
    [clearDetails, onNotice],
  );

  const loadRoamingByMode = useCallback(
    (mode: string, subMode: string | null, modeLabel: string) => {
      setRoamingMode(mode);
      setRoamingSubMode(subMode);
      return runTask("切换漫游模式失败", false, async () => {
        const list = await bitariaApi.personalFmMode(mode, subMode, 10);
        applyView(list, [], `私人漫游 · ${modeLabel}`, `官方接口实时返回 ${list.length} 首连播`);
      });
    },
    [applyView, runTask],
  );

  const openPlaylistById = useCallback(
    (id: string, subscribedDefault: boolean) =>
      runTask("打开歌单失败", true, async () => {
        try {
          const detail = await bitariaApi.playlistDetail(id);
          setContextMode("playlist");
          setActivePlaylist(detail.summary);
          setPlaylistSubscribed(subscribedDefault);
          applyView(detail.tracks, [], detail.summary.title, `${detail.tracks.length} 首曲目`);
          if (detail.tracks.length > 0) saveOfflinePlaylistTracks(id, detail.tracks);
        } catch (err) {
          const offline = loadOfflinePlaylistDetail(id, userPlaylists);
          if (offline !== null) {
            setContextMode("playlist");
            setActivePlaylist(offline.summary);
            setPlaylistSubscribed(subscribedDefault);
            applyView(offline.tracks, [], offline.summary.title, `离线缓存 · ${offline.tracks.length} 首曲目`);
            onNotice(`当前离线，已加载本地缓存歌单「${offline.summary.title}」`);
            return;
          }
          throw err;
        }
      }),
    [applyView, onNotice, runTask, userPlaylists],
  );

  const openArtistDetail = useCallback(
    (artistId: string) =>
      runTask("加载歌手详情失败", true, async () => {
        const detail = await bitariaApi.artistDetail(artistId, 30);
        setContextMode("artist");
        setActiveArtist(detail.artist);
        setAlbums(detail.albums);
        applyView(
          detail.hot_tracks,
          [],
          detail.artist.name,
          `热门 ${detail.hot_tracks.length} 首 · 专辑 ${detail.albums.length} 张`,
        );
      }),
    [applyView, runTask],
  );

  const openAlbumDetail = useCallback(
    (albumId: string) =>
      runTask("加载专辑详情失败", true, async () => {
        const detail = await bitariaApi.albumDetail(albumId);
        setContextMode("album");
        setActiveAlbum(detail);
        const artistLine = detail.summary.artists.join(" / ") || "未知艺人";
        applyView(detail.tracks, [], detail.summary.title, `${artistLine} · ${detail.tracks.length} 首`);
      }),
    [applyView, runTask],
  );

  const executeSearch = useCallback(
    (kw: string, cat: SearchCategory) => {
      if (kw.trim() === "") return Promise.resolve();
      return runTask("搜索失败", true, async () => {
        setContextMode("main");
        const page = await bitariaApi.searchCatalog(kw.trim(), cat, 30, 0);
        applyView(page.tracks, page.playlists, `搜索 “${kw.trim()}”`, `共找到 ${page.total} 条结果`);
      });
    },
    [applyView, runTask],
  );

  useEffect(() => {
    const { view, playlistId, searchKeywords, searchCategory } = navRequest;
    if (view === "playlist_detail" && playlistId !== undefined) {
      const isAlreadySaved = userPlaylists.some((p) => p.id === playlistId);
      void openPlaylistById(playlistId, isAlreadySaved);
      return;
    }
    if (navRequest.artistId) { void openArtistDetail(navRequest.artistId); return; }
    if (navRequest.albumId) { void openAlbumDetail(navRequest.albumId); return; }
    if (view === "search") {
      setContextMode("main"); clearDetails();
      const targetCat: SearchCategory | "composite" | "user" = searchCategory ?? "composite";
      setSearchCat(targetCat);
      if (searchKeywords !== undefined && searchKeywords.trim() !== "") {
        setLocalKeywords(searchKeywords);
        if (targetCat !== "composite" && targetCat !== "user") void executeSearch(searchKeywords, targetCat);
        else applyView([], [], `搜索 “${searchKeywords.trim()}”`, targetCat === "user" ? "用户结果" : "综合结果");
      } else {
        setLocalKeywords(""); applyView([], [], "探索与搜索", "输入关键词搜索单曲、歌单、专辑、歌手或播客");
      }
      return;
    }

    let cancelled = false;
    async function loadNavView() {
      setLoading(true);
      setContextMode("main");
      clearDetails();
      try {
        const fmDefault = () => bitariaApi.personalFmMode("DEFAULT", null, 10);
        const simpleTrackViews = {
          daily: ["每日推荐歌曲", (l: TrackSummary[]) => `今日精选 ${l.length} 首`, bitariaApi.dailyRecommend],
          roaming: ["私人漫游 · 默认", (l: TrackSummary[]) => `官方漫游 ${l.length} 首连播`, fmDefault],
          fm: ["私人 FM", (l: TrackSummary[]) => `当前批次 ${l.length} 首`, bitariaApi.personalFm],
          recent: ["最近播放", (l: TrackSummary[]) => `最近 ${l.length} 首听歌记录`, () => bitariaApi.recentTracks(100)],
        } as const;
        if (view in simpleTrackViews) {
          const [title, subFn, fetchFn] = simpleTrackViews[view as keyof typeof simpleTrackViews];
          const list = await fetchFn();
          if (!cancelled) applyView(list, [], title, subFn(list));
        } else if (view === "recommend") {
          const list = await bitariaApi.recommendPlaylists();
          if (!cancelled) applyView([], list, "每日推荐歌单", `${list.length} 个推荐歌单`);
        } else if (view === "toplists") {
          const list = await bitariaApi.toplists();
          if (!cancelled) applyView([], list, "官方排行榜", `${list.length} 个榜单`);
        } else if (view === "cloud") {
          const page = await bitariaApi.cloudTracks(50, 0);
          if (!cancelled) applyView(page.tracks, [], "私人音乐云盘", `云盘共 ${page.total} 首`);
        } else if (view === "podcast") {
          const list = await bitariaApi.subscribedPodcasts(30, 0);
          if (!cancelled) applyView([], list, "播客与电台", `已订阅 ${list.length} 个电台`);
        }
      } catch (err: unknown) {
        if (!cancelled) onNotice(`加载内容失败: ${String(err)}`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadNavView();
    return () => { cancelled = true; };
  }, [
    navRequest, applyView, clearDetails, executeSearch, onNotice, openPlaylistById, openArtistDetail, openAlbumDetail,
  ]);

  useEffect(() => {
    if (playlistRefreshSeq > 0 && activePlaylist !== null) void openPlaylistById(activePlaylist.id, playlistSubscribed);
  }, [playlistRefreshSeq]);

  const navigateToArtist = useCallback(
    (artistId: string, fallbackName?: string) => {
      const isNumeric = /^\d+$/.test(artistId.trim());
      if (!isNumeric && fallbackName && onNavigate) {
        onNavigate({ view: "search", searchKeywords: fallbackName, searchCategory: "track" });
        return;
      }
      if (onNavigate) {
        onNavigate({ view: "playlist_detail", artistId });
      } else {
        void openArtistDetail(artistId);
      }
    },
    [onNavigate, openArtistDetail],
  );

  const navigateToAlbum = useCallback(
    (albumId: string, fallbackName?: string) => {
      const isNumeric = /^\d+$/.test(albumId.trim());
      if (!isNumeric && fallbackName && onNavigate) {
        onNavigate({ view: "search", searchKeywords: fallbackName, searchCategory: "track" });
        return;
      }
      if (onNavigate) {
        onNavigate({ view: "playlist_detail", albumId });
      } else {
        void openAlbumDetail(albumId);
      }
    },
    [onNavigate, openAlbumDetail],
  );

  const navigateToPlaylist = useCallback(
    (playlistId: string) => {
      if (onNavigate) {
        onNavigate({ view: "playlist_detail", playlistId });
      } else {
        void openPlaylistById(playlistId, false);
      }
    },
    [onNavigate, openPlaylistById],
  );

  async function openCard(pl: PlaylistSummary) {
    if (navRequest.view === "search" && searchCat === "artist" && contextMode === "main") {
      navigateToArtist(pl.id, pl.title);
      return;
    }
    if (navRequest.view === "search" && searchCat === "album" && contextMode === "main") {
      navigateToAlbum(pl.id, pl.title);
      return;
    }
    if (
      (navRequest.view === "podcast" || (navRequest.view === "search" && searchCat === "podcast")) &&
      contextMode === "main"
    ) {
      setLoading(true);
      clearDetails();
      try {
        const episodes = await bitariaApi.podcastEpisodes(pl.id, 50, 0);
        setContextMode("podcast");
        applyView(episodes, [], pl.title, `播客节目 · ${episodes.length} 期`);
      } catch (err: unknown) {
        onNotice(`加载播客节目失败: ${String(err)}`);
      } finally {
        setLoading(false);
      }
      return;
    }
    navigateToPlaylist(pl.id);
  }

  async function togglePlaylistSubscribe() {
    if (activePlaylist === null) return;
    const next = !playlistSubscribed;
    try {
      await bitariaApi.playlistSubscribe(activePlaylist.id, next);
      setPlaylistSubscribed(next);
      onPlaylistMutated();
      onNotice(next ? `已收藏歌单: ${activePlaylist.title}` : `已取消收藏: ${activePlaylist.title}`);
    } catch (err: unknown) {
      onNotice(`歌单收藏操作失败: ${String(err)}`);
    }
  }

  async function removeTrackFromOwnedPlaylist(track: TrackSummary) {
    if (activePlaylist === null) return;
    try {
      await bitariaApi.playlistTracksModify(activePlaylist.id, [track.id], false);
      onNotice(`已从歌单移除: ${track.title}`);
      onPlaylistMutated();
      await openPlaylistById(activePlaylist.id, playlistSubscribed);
    } catch (err: unknown) {
      onNotice(`移除曲目失败: ${String(err)}`);
    }
  }

  async function startIntelligenceMode(track: TrackSummary) {
    if (activePlaylist === null) return;
    setLoading(true);
    try {
      const list = await bitariaApi.intelligenceList(track.id, activePlaylist.id, track.id, 1);
      if (list.length === 0) {
        onNotice("心动模式未返回推荐曲目");
        return;
      }
      setTracks(list);
      setActiveTitle(`心动模式: ${track.title}`);
      setActiveSubtitle(`智能推荐 ${list.length} 首`);
      onPlayTracks(list, 0);
    } catch (err: unknown) {
      onNotice(`开启心动模式失败: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  function loadPodcastById() {
    if (radioIdInput.trim() === "") return;
    void runTask("加载播客失败", true, async () => {
      const episodes = await bitariaApi.podcastEpisodes(radioIdInput.trim(), 50, 0);
      setContextMode("podcast");
      applyView(episodes, [], `播客电台 ${radioIdInput.trim()}`, `${episodes.length} 期节目`);
    });
  }

  const isOwnedPlaylist =
    activePlaylist !== null && auth?.logged_in === true && auth.user_id !== null &&
    activePlaylist.creator_id === auth.user_id;

  const renderCoverBox = (url: string | null, alt: string, roundedFull = false, size = "h-32 w-32") => {
    const shape = roundedFull ? "rounded-full" : "rounded-xl";
    return url ? (
      <img src={url} alt={alt} className={`${size} shrink-0 ${shape} object-cover shadow-lg ring-1 ring-white/15`} />
    ) : (
      <div className={`flex ${size} shrink-0 items-center justify-center ${shape} bg-zinc-900 text-zinc-600`}>
        <MusicNoteIcon size={36} />
      </div>
    );
  };

  const renderCardThumb = (url: string | null, alt: string, isDisc: boolean) =>
    url ? (
      <img src={url} alt={alt} className="mb-2.5 aspect-square w-full rounded-lg object-cover" />
    ) : (
      <div className="mb-2.5 flex aspect-square w-full items-center justify-center rounded-lg bg-zinc-900">
        {isDisc ? <DiscIcon size={32} /> : <MusicNoteIcon size={32} />}
      </div>
    );

  const isLikedPlaylistContext =
    activePlaylist !== null &&
    (activePlaylist.id === "bitaria:merged-liked" ||
      activePlaylist.id === userPlaylists[0]?.id ||
      (isOwnedPlaylist &&
        (activePlaylist.title.includes("我喜欢") || activePlaylist.title.includes("喜欢的音乐"))));

  const renderPlayAllBtn = (label = "播放全部") =>
    tracks.length > 0 && (
      <button
        type="button"
        onClick={() =>
          onPlayTracks(tracks, 0, undefined, { playAll: true, isLikedContext: isLikedPlaylistContext })
        }
        className={CLS_PRIMARY_BTN}
      >
        <PlayIcon size={13} /><span>{label} ({tracks.length})</span>
      </button>
    );

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#09090b]">
      {navRequest.view === "search" && contextMode === "main" && (
        <div className="border-b border-white/8 px-8 pt-5">
          <div className="mx-auto max-w-5xl">
            <h1 className="truncate text-2xl font-bold tracking-tight text-white">
              {localKeywords.trim() !== "" ? localKeywords : "搜索音乐"}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-1">
              {(
                [
                  ["composite", "综合"], ["track", "单曲"], ["playlist", "歌单"],
                  ["album", "专辑"], ["artist", "歌手"], ["user", "用户"], ["podcast", "播客"],
                ] as Array<[SearchCategory | "composite" | "user", string]>
              ).map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    if (cat === "user") {
                      if (onNavigate) {
                        onNavigate({
                          view: "search",
                          searchKeywords: localKeywords,
                          searchCategory: "user",
                        });
                      } else {
                        setSearchCat("user");
                      }
                      return;
                    }
                    setSearchCat(cat);
                    if (cat !== "composite" && localKeywords.trim() !== "") {
                      void executeSearch(localKeywords, cat);
                    }
                  }}
                  className={`relative px-3.5 py-2 text-xs font-medium transition ${
                    searchCat === cat ? "text-white" : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {label}
                  {searchCat === cat && (
                    <span className="ba-accent-bar absolute inset-x-3 bottom-0 h-[2px] rounded-full" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {(navRequest.view === "roaming" || navRequest.view === "fm") && contextMode === "main" && (
        <RoamingModeBar
          mode={roamingMode}
          subMode={roamingSubMode}
          loading={loading}
          onSelectMode={(m, sub, label) => void loadRoamingByMode(m, sub, label)}
        />
      )}

      {navRequest.view === "podcast" && contextMode === "main" && (
        <div className="flex items-center gap-2 border-b border-white/8 bg-[#0c0c10] px-6 py-3 text-xs">
          <input
            type="text"
            value={radioIdInput}
            onChange={(e) => setRadioIdInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void loadPodcastById()}
            placeholder="可选：按电台 radio_id 直接加载播客节目..."
            className={CLS_INPUT}
          />
          <button
            type="button"
            disabled={loading || radioIdInput.trim() === ""}
            onClick={() => void loadPodcastById()}
            className="ba-accent-solid cursor-pointer rounded-lg px-3.5 py-1.5 font-medium disabled:opacity-40"
          >
            按 ID 加载
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-7">
        <div className="mx-auto max-w-5xl">
        {navRequest.view === "search" && contextMode === "main" && searchCat === "user" ? (
          <SearchUsersSection
            keywords={localKeywords}
            selectedUser={navRequest.searchUser ?? null}
            currentUserId={auth?.user_id != null ? String(auth.user_id) : null}
            onSelectUser={(user) =>
              onNavigate?.({
                view: "search",
                searchKeywords: localKeywords,
                searchCategory: "user",
                searchUser: user ?? undefined,
              })
            }
            onOpenPlaylist={(id) => navigateToPlaylist(id)}
            onPlayTracks={onPlayTracks}
            onNotice={onNotice}
          />
        ) : navRequest.view === "search" && contextMode === "main" && searchCat === "composite" ? (
          <CompositeSearchView
            keywords={localKeywords} likedIds={likedIds} downloadedKeys={downloadedKeys}
            onPlayTracks={onPlayTracks} onToggleLike={onToggleLike} onDownloadTrack={onDownloadTrack}
            onOpenArtist={(id) => navigateToArtist(id)} onOpenAlbum={(id) => navigateToAlbum(id)}
            onOpenPlaylist={(id) => navigateToPlaylist(id)}
            onSwitchTab={(cat) => { setSearchCat(cat); void executeSearch(localKeywords, cat); }}
          />
        ) : (
        <>
        {activePlaylist !== null ? (
          <div className="squircle-card mb-6 flex flex-wrap items-center gap-5 bg-white/[0.03] p-6">
            {renderCoverBox(activePlaylist.cover_url, activePlaylist.title)}
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                {isOwnedPlaylist ? "自建歌单" : "歌单"}
              </div>
              <h1 className="mt-1 truncate text-2xl font-bold tracking-tight text-white">{activePlaylist.title}</h1>
              <div className="mt-1 text-xs text-zinc-400">
                创建者: {activePlaylist.creator_name ?? "未知"} · {tracks.length} 首曲目
              </div>
              {activePlaylist.description && (
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-400">
                  {activePlaylist.description}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {renderPlayAllBtn()}
                {tracks.length > 0 &&
                  (activePlaylist.id === "bitaria:merged-liked" ||
                    activePlaylist.id === userPlaylists[0]?.id ||
                    (isOwnedPlaylist &&
                      (activePlaylist.title.includes("我喜欢") ||
                        activePlaylist.title.includes("喜欢的音乐")))) && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void startIntelligenceMode(tracks[0])}
                    className={`preserve-light-text ${CLS_HEART_BTN}`}
                  >
                    <HeartPulse className="h-3.5 w-3.5" />
                    <span>心动模式</span>
                  </button>
                )}
                {isOwnedPlaylist ? (
                  <>
                    <button type="button" onClick={() => onEditPlaylist(activePlaylist)} className={CLS_SUBTLE_BTN}>
                      <EditIcon size={13} />
                      <span>编辑歌单</span>
                    </button>
                    <button type="button" onClick={() => onDeletePlaylist(activePlaylist)} className={CLS_DANGER_BTN}>
                      <TrashIcon size={13} />
                      <span>删除歌单</span>
                    </button>
                  </>
                ) : (
                  <button type="button" onClick={() => void togglePlaylistSubscribe()} className={CLS_SUBTLE_BTN}>
                    {playlistSubscribed ? "取消收藏歌单" : "收藏歌单"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenComments({
                    resourceType: "playlist", resourceId: activePlaylist.id, title: activePlaylist.title,
                  })}
                  className={CLS_SUBTLE_BTN}
                >
                  <CommentIcon size={13} />
                  <span>歌单评论</span>
                </button>
              </div>
            </div>
          </div>
        ) : activeAlbum !== null ? (
          <div className="surface-card mb-5 flex flex-wrap items-center gap-5 rounded-2xl p-5">
            {renderCoverBox(activeAlbum.summary.cover_url, activeAlbum.summary.title)}
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">专辑详情</div>
              <h1 className="mt-1 truncate text-2xl font-bold tracking-tight text-white">
                {activeAlbum.summary.title}
              </h1>
              <div className="mt-1 text-xs text-zinc-400">
                <ArtistTextLink
                  artists={activeAlbum.summary.artists}
                  artistIds={tracks[0]?.artist_ids ?? []}
                  className="hover:text-sky-400"
                  onSelectArtist={(id) => navigateToArtist(id, activeAlbum.summary.artists[0])}
                />
                {activeAlbum.summary.publish_time_ms !== null &&
                  ` · 发行于 ${formatPublishDate(activeAlbum.summary.publish_time_ms)}`}
                {` · ${tracks.length} 首`}
              </div>
              {activeAlbum.description && (
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-400">{activeAlbum.description}</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {renderPlayAllBtn("播放整张专辑")}
                <EntitySubscribeButton kind="album" entityId={activeAlbum.summary.id} onNotice={onNotice} />
                <button
                  type="button"
                  onClick={() => onOpenComments({
                    resourceType: "album", resourceId: activeAlbum.summary.id, title: activeAlbum.summary.title,
                  })}
                  className={CLS_SUBTLE_BTN}
                >
                  <CommentIcon size={13} />
                  <span>专辑评论</span>
                </button>
              </div>
            </div>
          </div>
        ) : activeArtist !== null ? (
          <div className="surface-card mb-5 flex flex-wrap items-center gap-5 rounded-2xl p-5">
            {renderCoverBox(activeArtist.avatar_url, activeArtist.name, true, "h-24 w-24")}
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">歌手主页</div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">{activeArtist.name}</h1>
              <div className="mt-1 tabular-nums text-xs text-zinc-400">
                单曲 {activeArtist.music_count} · 专辑 {activeArtist.album_count}
              </div>
              {activeArtist.brief_desc && (
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-400">{activeArtist.brief_desc}</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {renderPlayAllBtn("播放热门歌曲")}
                <EntitySubscribeButton kind="artist" entityId={activeArtist.id} onNotice={onNotice} />
              </div>
            </div>
          </div>
        ) : (
          <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-zinc-500">
                {navRequest.view === "search" ? "SEARCH" : navRequest.view === "recent" ? "RECENT" : "DISCOVER"}
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">{loading ? "加载中..." : activeTitle}</h1>
              {activeSubtitle !== "" && <div className="mt-1 text-xs text-zinc-400">{activeSubtitle}</div>}
            </div>
            <div className="flex items-center gap-2">
              {(navRequest.view === "fm" || navRequest.view === "roaming") && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() =>
                    void (navRequest.view === "fm" ? bitariaApi.personalFm() : bitariaApi.personalRoaming())
                      .then((list) => { setTracks(list); setActiveSubtitle(`已换新推荐 ${list.length} 首`); })
                      .catch((err: unknown) => onNotice(`刷新推荐失败: ${String(err)}`))
                  }
                  className={CLS_SUBTLE_BTN}
                >
                  <RefreshIcon size={13} /><span>换一批</span>
                </button>
              )}
              {navRequest.view === "cloud" && (
                <CloudUploadButton onNotice={onNotice} onUploaded={() => void bitariaApi.cloudTracks(80, 0)
                  .then((p) => { setTracks(p.tracks); setActiveSubtitle(`云盘共 ${p.total} 首`); }).catch(() => {})} />
              )}
              {renderPlayAllBtn()}
            </div>
          </div>
        )}

        {navRequest.view === "recent" && contextMode === "main" && (
          <PersonalHubDrawer
            onPlayTracks={onPlayTracks}
            onOpenAlbum={(id) => navigateToAlbum(id)}
            onOpenArtist={(id) => navigateToArtist(id)}
            onNotice={onNotice}
          />
        )}

        {albums.length > 0 && (
          <div className="mb-6">
            <h2 className="mb-3 text-base font-semibold text-zinc-100">
              歌手专辑 ({albums.length})
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {albums.map((alb) => (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => navigateToAlbum(alb.id, alb.title)}
                  className={CLS_CARD}
                >
                  {renderCardThumb(alb.cover_url, alb.title, true)}
                  <div className="truncate text-xs font-medium text-zinc-100">{alb.title}</div>
                  <div className="mt-0.5 tabular-nums text-[11px] text-zinc-500">{alb.track_count} 首</div>
                </button>
              ))}
            </div>
          </div>
        )}

        <SearchCardGrid
          playlists={playlists}
          isArtistGrid={searchCat === "artist" && navRequest.view === "search"}
          onOpenCard={(pl) => void openCard(pl)}
        />

        {tracks.length > 0 && (() => {
          const normalizedFilter = trackFilter.trim().toLowerCase();
          const filteredEntries = normalizedFilter
            ? tracks
                .map((track, origIdx) => ({ track, origIdx }))
                .filter(({ track }) => {
                  const hay = `${track.title} ${track.artists.join(" ")} ${track.album}`.toLowerCase();
                  return hay.includes(normalizedFilter);
                })
            : tracks.map((track, origIdx) => ({ track, origIdx }));
          const isCloudView = navRequest.view === "cloud" && contextMode === "main";
          const selectedTracks = filteredEntries
            .filter(({ track }) => selectedIds.has(track.id))
            .map(({ track }) => track);
          const allSelected =
            filteredEntries.length > 0 &&
            filteredEntries.every(({ track }) => selectedIds.has(track.id));
          const toggleSelectAll = () => {
            if (allSelected) {
              setSelectedIds(new Set());
            } else {
              setSelectedIds(new Set(filteredEntries.map(({ track }) => track.id)));
            }
          };
          const toggleRowSelect = (trackId: string, rowIdx: number, shiftKey: boolean) => {
            setSelectedIds((prev) => {
              const next = new Set(prev);
              if (shiftKey && lastCheckedIdx !== null) {
                const lo = Math.min(lastCheckedIdx, rowIdx);
                const hi = Math.max(lastCheckedIdx, rowIdx);
                for (let k = lo; k <= hi; k += 1) {
                  const entry = filteredEntries[k];
                  if (entry) next.add(entry.track.id);
                }
              } else if (next.has(trackId)) {
                next.delete(trackId);
              } else {
                next.add(trackId);
              }
              return next;
            });
            setLastCheckedIdx(rowIdx);
          };
          return (
          <div className="surface-card divide-y divide-white/5 rounded-2xl p-2">
            {batchMode ? (
              <div className="p-2">
                <TrackBatchActionBar
                  totalCount={filteredEntries.length}
                  selectedTracks={selectedTracks}
                  isCloud={isCloudView}
                  isOwnedPlaylist={isOwnedPlaylist}
                  allSelected={allSelected}
                  onToggleSelectAll={toggleSelectAll}
                  onBatchEnqueue={() => {
                    for (const t of selectedTracks) {
                      onEnqueueItem({ source_type: "provider_track", track: t });
                    }
                    onNotice(`已将 ${selectedTracks.length} 首曲目加入播放队列`);
                  }}
                  onBatchDownload={
                    onDownloadTrack
                      ? () => {
                          for (const t of selectedTracks) onDownloadTrack(t);
                          onNotice(`已添加 ${selectedTracks.length} 首曲目到下载队列`);
                        }
                      : undefined
                  }
                  onBatchDeleteCloud={
                    isCloudView
                      ? () => deleteCloudTracksByIds(selectedTracks.map((t) => t.id))
                      : undefined
                  }
                  onBatchMatchCloud={isCloudView ? matchCloudTrackById : undefined}
                  onBatchRemovePlaylist={
                    isOwnedPlaylist
                      ? () => removeTracksFromOwnedPlaylist(selectedTracks.map((t) => t.id))
                      : undefined
                  }
                  onExit={() => {
                    setBatchMode(false);
                    setSelectedIds(new Set());
                    setLastCheckedIdx(null);
                  }}
                />
              </div>
            ) : (
              navRequest.view !== "search" && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-zinc-500">
                      {normalizedFilter
                        ? `筛选结果 ${filteredEntries.length} / ${tracks.length} 首`
                        : `共 ${tracks.length} 首曲目`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setBatchMode(true);
                        setSelectedIds(new Set());
                        setLastCheckedIdx(null);
                      }}
                      className={
                        "inline-flex cursor-pointer items-center gap-1 rounded-full " +
                        "bg-white/[0.06] px-2.5 py-1 text-[11px] text-zinc-300 " +
                        "transition hover:bg-white/[0.12] hover:text-white"
                      }
                    >
                      <ListChecks className="h-3.5 w-3.5" />
                      <span>批量管理</span>
                    </button>
                  </div>
                  <ListSearchInput
                    value={trackFilter}
                    onChange={setTrackFilter}
                    placeholder="在歌单内搜索歌曲、歌手或专辑..."
                    matchedCount={filteredEntries.length}
                    totalCount={tracks.length}
                  />
                </div>
              )
            )}
            <div
              className={
                "grid grid-cols-[36px_minmax(0,1fr)_minmax(0,0.58fr)_84px] " +
                "items-center gap-3 px-3 py-2 text-[11px] text-zinc-500"
              }
            >
              {batchMode ? (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="mx-auto flex h-6 w-6 cursor-pointer items-center justify-center"
                  title={allSelected ? "取消全选" : "全选"}
                >
                  {allSelected ? (
                    <CheckSquare className="h-4 w-4 text-[var(--ba-accent)]" />
                  ) : (
                    <Square className="h-4 w-4 text-zinc-500 hover:text-zinc-200" />
                  )}
                </button>
              ) : (
                <span className="text-center">#</span>
              )}
              <span>标题</span>
              <span className="hidden sm:block">专辑</span>
              <span className="text-right">喜欢 / 时长</span>
            </div>
            {filteredEntries.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-zinc-500">
                未找到包含「{trackFilter.trim()}」的曲目
              </div>
            ) : (
            filteredEntries.map(({ track, origIdx }, idx) => {
              const isLiked = likedIds.has(track.id);
              const isChecked = selectedIds.has(track.id);
              return (
                <div
                  key={`${track.id}-${origIdx}`}
                  onClick={(e) => {
                    if (batchMode) {
                      toggleRowSelect(track.id, idx, e.shiftKey);
                    }
                  }}
                  onDoubleClick={() => {
                    if (!batchMode) {
                      onPlayTracks(tracks, origIdx, undefined, { isLikedContext: isLikedPlaylistContext });
                    }
                  }}
                  onContextMenu={(e) => handleTrackContextMenu(e, track, origIdx, isLiked)}
                  className={
                    "group grid cursor-pointer grid-cols-[36px_minmax(0,1fr)_minmax(0,0.58fr)_84px] " +
                    "items-center gap-3 rounded-xl px-3 py-2 text-xs transition " +
                    (batchMode && isChecked
                      ? "bg-[var(--ba-accent)]/12"
                      : "hover:bg-white/[0.08]")
                  }
                >
                  {batchMode ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleRowSelect(track.id, idx, e.shiftKey);
                      }}
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full"
                    >
                      {isChecked ? (
                        <CheckSquare className="h-4 w-4 text-[var(--ba-accent)]" />
                      ) : (
                        <Square className="h-4 w-4 text-zinc-500 group-hover:text-zinc-200" />
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onPlayTracks(tracks, origIdx, undefined, { isLikedContext: isLikedPlaylistContext })
                      }
                      className="flex h-7 w-7 items-center justify-center rounded-full"
                    >
                      <span className="font-mono text-[11px] text-zinc-500 group-hover:hidden">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <PlayIcon size={12} className="hidden text-white group-hover:block" />
                    </button>
                  )}
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {track.cover_url ? (
                        <img src={track.cover_url} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                      ) : (
                        <div className={CLS_THUMB_EMPTY}>
                          <MusicNoteIcon size={14} />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 truncate text-sm font-medium text-zinc-100">
                          <span className="truncate">{track.title}</span>
                          {track.requires_vip && (() => {
                            const hasVip =
                              track.provider_id === "qqmusic"
                                ? qqAuth?.logged_in === true && (qqAuth.vip_type ?? 0) > 0
                                : auth?.logged_in === true && (auth.vip_type ?? 0) > 0;
                            if (hasVip) return null;
                            return (
                              <span
                                title="该曲目需要对应平台会员"
                                className={
                                  "shrink-0 rounded border border-amber-400/35 bg-amber-500/15 " +
                                  "px-1.5 py-0.5 text-[10px] font-medium text-amber-300"
                                }
                              >
                                VIP
                              </span>
                            );
                          })()}
                          {isSupplementTrack(track.provider_id) && (
                            <span
                              className={
                                "shrink-0 rounded border border-white/10 px-1 py-0.5 " +
                                "text-[10px] text-zinc-400"
                              }
                            >
                              {formatProviderLabel(track.provider_id)}
                            </span>
                          )}
                          {track.is_cloud && (
                            <span className="shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-400">
                              云盘
                            </span>
                          )}
                          {track.is_podcast && (
                            <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-400">
                              播客
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-400">
                          {downloadedKeys?.has(track.title.trim().toLowerCase()) && (
                            <span title="已下载到本地" className={CLS_DL_BADGE}>
                              <Check className="h-2.5 w-2.5" strokeWidth={3} />
                            </span>
                          )}
                          <ArtistTextLink
                            artists={track.artists}
                            artistIds={track.artist_ids}
                            className="hover:text-sky-400"
                            onSelectArtist={(id) => navigateToArtist(id, track.artists[0])}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="hidden shrink-0 items-center gap-1 group-hover:flex">
                      {!downloadedKeys?.has(track.title.trim().toLowerCase()) && (
                        <button
                          type="button"
                          title="下载到本地"
                          onClick={(e) => { e.stopPropagation(); onDownloadTrack?.(track); }}
                          className={CLS_HOVER_ICON}
                        >
                          <ArrowDownCircle className="h-4 w-4" />
                        </button>
                      )}
                      {activePlaylist !== null &&
                        (activePlaylist.id === "bitaria:merged-liked" ||
                          activePlaylist.id === userPlaylists[0]?.id) && (
                        <button
                          type="button"
                          title="心动模式"
                          onClick={(e) => { e.stopPropagation(); void startIntelligenceMode(track); }}
                          className={
                            "flex h-7 w-7 items-center justify-center rounded-full " +
                            "text-zinc-400 hover:bg-white/[0.12] hover:text-rose-400"
                          }
                        >
                          <HeartPulse className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        title="收藏到自建歌单"
                        onClick={(e) => { e.stopPropagation(); onAddToPlaylist(track); }}
                        className={CLS_HOVER_ICON}
                      >
                        <PlusIcon size={13} />
                      </button>
                      <button
                        type="button"
                        title="查看评论"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenComments({
                            resourceType: track.is_podcast ? "podcast" : "track",
                            resourceId: track.id,
                            title: track.title,
                          });
                        }}
                        className={CLS_HOVER_ICON}
                      >
                        <CommentIcon size={13} />
                      </button>
                      {isOwnedPlaylist && (
                        <button
                          type="button"
                          title="从歌单移除"
                          onClick={(e) => { e.stopPropagation(); void removeTrackFromOwnedPlaylist(track); }}
                          className={
                            "flex h-7 w-7 items-center justify-center rounded-full " +
                            "text-rose-400 hover:bg-rose-500/20"
                          }
                        >
                          <TrashIcon size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="hidden min-w-0 truncate text-xs text-zinc-400 sm:block">
                    {track.album_id !== null ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigateToAlbum(track.album_id as string, track.album);
                        }}
                        className="max-w-full truncate hover:text-sky-400 hover:underline"
                      >
                        {track.album || "未知专辑"}
                      </button>
                    ) : (
                      <span className="truncate">{track.album || "未知专辑"}</span>
                    )}
                  </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onToggleLike(track); }}
                        className={`p-1 transition ${isLiked ? "text-rose-500" : "text-zinc-600 hover:text-rose-400"}`}
                      >
                        <HeartIcon size={14} filled={isLiked} />
                      </button>
                      <span className="w-11 text-right font-mono text-[11px] text-zinc-500">
                        {formatDurationMs(track.duration_ms)}
                      </span>
                    </div>
                </div>
              );
            }))}
          </div>
          );
        })()}
        {!loading && tracks.length === 0 && playlists.length === 0 && albums.length === 0 && (
          <div className="surface-card flex flex-col items-center justify-center rounded-xl p-12 text-xs text-zinc-500">
            <MusicNoteIcon size={28} className="mb-2 text-zinc-600" />
            <span>暂无内容，请在顶部搜索或切换上方发现与漫游频道</span>
          </div>
        )}
        </>
        )}
        </div>
      </div>
    </main>
  );
}
