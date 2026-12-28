import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { bitariaApi, subscribeCoreEvents, subscribeDesktopLyricsState } from "./api";
import { CommentsPanel, type CommentTarget } from "./components/CommentsPanel";
import { GlobalAudioDropOverlay } from "./ui/GlobalAudioDropOverlay";
import { GlobalContextMenu } from "./ui/GlobalContextMenu";
import { DspWorkbenchModal } from "./ui/dsp/DspWorkbenchView";
import { ToastStack, pushToast } from "./ui/ToastStack";
import { FirstRunPluginWizard } from "./ui/FirstRunPluginWizard";
import { ProviderCustomView } from "./plugins/ProviderCustomView";
import { useListenTogetherSession } from "./hooks/useListenTogetherSession";
import { ChorusProvider } from "./hooks/useTrackChorus";
import { LibraryPanel, type LibraryNavigationRequest } from "./components/LibraryPanel";
import { LocalLibraryView } from "./components/LocalLibraryView";
import { PlaylistModal, type PlaylistModalState } from "./components/PlaylistModal";
import { SettingsView } from "./components/SettingsView";
import { SignalPathBar } from "./components/SignalPathBar";
import { BitAriaPluginProvider, PluginSlot } from "./plugins/registry";
import type { BitAriaPluginContextValue, MainShellProps } from "./plugins/sdk";
import { BUILTIN_SLOT_PLUGINS, DEFAULT_SLOT_IDS } from "./skins";
import { BuiltinVinylSplitShell } from "./skins/BuiltinVinylSplitShell";
import { HomeGalleryView } from "./skins/HomeGalleryView";
import { PlaylistsGalleryView } from "./skins/PlaylistsGalleryView";
import { RightOverlayDrawer } from "./skins/RightOverlayDrawer";
import { RightStagePanel } from "./skins/RightStagePanel";
import { VinylNowPlayingSkin } from "./skins/VinylNowPlayingSkin";
import { openDspWorkbench } from "./utils/dspResponse";
import type {
  AudioQualityTier,
  AuthSessionStatus,
  LocalLibrarySnapshot,
  LocalTrackEntry,
  LyricBundle,
  NavView,
  PlayMode,
  PlayableItem,
  PlaybackProgressSnapshot,
  PlaybackSettings,
  PlaylistSummary,
  QueueSnapshot,
  TrackQualityOption,
  TrackSummary,
} from "./types";
import { DEFAULT_SETTINGS, EMPTY_LOCAL_LIBRARY, EMPTY_PROGRESS } from "./utils/defaults";
import { localTrackToPlayableItem } from "./utils/format";
import { resolveItemLyrics } from "./utils/lyricFallback";
import { extendRoamingQueue, fetchIntelligenceTracks, type RoamingSession } from "./utils/roamingExtend";
import { useAppPreferences } from "./utils/useAppPreferences";
import { useRouteMotionClass, usePresenceExit } from "./utils/useViewMotion";
import { useAppShortcuts } from "./utils/useAppShortcuts";
import {
  clearOfflineAuth,
  loadOfflineAuth,
  loadOfflinePlaylists,
  saveOfflineAuth,
  saveOfflinePlaylists,
} from "./utils/offlineCache";

export function App() {
  const [progress, setProgress] = useState<PlaybackProgressSnapshot>(EMPTY_PROGRESS);
  const [queue, setQueue] = useState<QueueSnapshot>({ items: [], current_index: null, play_mode: "sequential" });
  const [settings, setSettings] = useState<PlaybackSettings>(DEFAULT_SETTINGS);
  const [auth, setAuth] = useState<AuthSessionStatus | null>(() => loadOfflineAuth("primary"));
  const [userPlaylists, setUserPlaylists] = useState<PlaylistSummary[]>(() => loadOfflinePlaylists());
  const [localLibrary, setLocalLibrary] = useState<LocalLibrarySnapshot>(EMPTY_LOCAL_LIBRARY);
  const [localBusy, setLocalBusy] = useState<boolean>(false);
  const [lyric, setLyric] = useState<LyricBundle | null>(null);
  const [availableQualities, setAvailableQualities] = useState<TrackQualityOption[] | null>(null);
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const setStatusMessage = useCallback((msg: string | null) => pushToast(msg), []);

  const [activeView, setActiveView] = useState<NavView>("home");
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [navRequest, setNavRequest] = useState<LibraryNavigationRequest>({ view: "daily", seq: 1 });
  const [playlistRefreshSeq, setPlaylistRefreshSeq] = useState<number>(0);
  const [searchKeywords, setSearchKeywords] = useState<string>("");
  const [nowPlayingOpen, setNowPlayingOpen] = useState<boolean>(false);
  const [heartbeatActive, setHeartbeatActive] = useState<boolean>(false);
  const [playingLikedContext, setPlayingLikedContext] = useState<boolean>(false);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [desktopLyricsVisible, setDesktopLyricsVisible] = useState<boolean>(false);
  const [commentTarget, setCommentTarget] = useState<CommentTarget | null>(null);
  const [togetherTab, setTogetherTab] = useState<string>("double");
  const [modal, setModal] = useState<PlaylistModalState>(null);
  const [navHistory, setNavHistory] = useState<
    Array<{ view: NavView; playlistId: string | null; navSnapshot: LibraryNavigationRequest }>
  >([]);
  const [navForwardStack, setNavForwardStack] = useState<
    Array<{ view: NavView; playlistId: string | null; navSnapshot: LibraryNavigationRequest }>
  >([]);
  const [roamingAppendSeq, setRoamingAppendSeq] = useState<number>(0);
  const roamingSessionRef = useRef<RoamingSession | null>(null);
  const extendingRef = useRef<boolean>(false);
  const queueRef = useRef<QueueSnapshot>(queue);
  queueRef.current = queue;

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void bitariaApi
      .getDesktopLyricsState()
      .then((st) => setDesktopLyricsVisible(st.visible))
      .catch(() => {});
    void subscribeDesktopLyricsState((st) => setDesktopLyricsVisible(st.visible)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten !== null) unlisten();
    };
  }, []);

  useEffect(() => {
    if (activeView !== "downloads" && activeView !== "local") return;
    void bitariaApi
      .getLocalLibrary()
      .then((snap) => {
        setLocalLibrary(snap);
        if (snap.last_scan_unix_ms === null) {
          return bitariaApi.scanLocalLibrary().then(setLocalLibrary);
        }
        return undefined;
      })
      .catch(() => {});
  }, [activeView]);

  const downloadedKeys = useMemo(
    () => new Set(localLibrary.tracks.map((t) => t.title.trim().toLowerCase()).filter(Boolean)),
    [localLibrary.tracks],
  );

  const handleDownloadTrack = useCallback(
    (track: TrackSummary) => {
      setStatusMessage(`正在下载「${track.title}」...`);
      void bitariaApi
        .downloadTrack(track.id, track.title, track.artists.join(" / "), track.album, track.cover_url)
        .then((p) => {
          setStatusMessage(`已下载至 ${p}`);
          return bitariaApi.getLocalLibrary().then(setLocalLibrary);
        })
        .catch((err: unknown) => setStatusMessage(`下载失败: ${String(err)}`));
    },
    [setStatusMessage],
  );

  const localTrackMap = useMemo(() => {
    const map = new Map<string, LocalTrackEntry>();
    for (const track of localLibrary.tracks) {
      map.set(track.path, track);
    }
    return map;
  }, [localLibrary.tracks]);
  const localTrackMapRef = useRef(localTrackMap);
  localTrackMapRef.current = localTrackMap;

  const refreshLikedIds = useCallback((status: AuthSessionStatus | null) => {
    if (status === null || !status.logged_in) {
      setLikedIds(new Set());
      return;
    }
    const uid = status.user_id !== null ? String(status.user_id) : null;
    void bitariaApi
      .likedIds(uid)
      .then((ids) => setLikedIds(new Set(ids)))
      .catch(() => {});
  }, []);

  const refreshUserPlaylists = useCallback((status: AuthSessionStatus | null) => {
    if (status === null || !status.logged_in) {
      const offline = loadOfflinePlaylists();
      setUserPlaylists(offline);
      return;
    }
    const uid = status.user_id !== null ? String(status.user_id) : null;
    void bitariaApi
      .userPlaylists(uid, 100, 0)
      .then((list) => {
        setUserPlaylists(list);
        if (list.length > 0) saveOfflinePlaylists(list);
      })
      .catch(() => {
        const offline = loadOfflinePlaylists();
        if (offline.length > 0) setUserPlaylists(offline);
      });
  }, []);

  const lyricReqSeqRef = useRef(0);
  const loadedLyricKeyRef = useRef<string | null>(null);

  const itemIdentityKey = (item: PlayableItem | null): string | null =>
    item === null
      ? null
      : item.source_type === "provider_track"
        ? `p:${item.track.id}`
        : `l:${item.path}`;

  const applyProgress = useCallback((next: PlaybackProgressSnapshot) => {
    setProgress((prev) => {
      if (next.phase.state === "loading" && prev.current_item !== null) {
        const prevKey = itemIdentityKey(prev.current_item);
        const nextKey = itemIdentityKey(next.current_item);
        if (nextKey === null || nextKey === prevKey) {
          return {
            ...next,
            current_item: next.current_item ?? prev.current_item,
            position_ms: next.position_ms > 0 ? next.position_ms : prev.position_ms,
            duration_ms: next.duration_ms ?? prev.duration_ms,
          };
        }
      }
      return next;
    });
  }, []);

  const loadLyricForItem = useCallback((item: PlayableItem | null) => {
    const nextKey = itemIdentityKey(item);
    if (nextKey !== null && loadedLyricKeyRef.current === nextKey) {
      return;
    }
    loadedLyricKeyRef.current = nextKey;
    const reqSeq = ++lyricReqSeqRef.current;
    setLyric(null);
    if (item === null) {
      setAvailableQualities(null);
      return;
    }
    if (item.source_type === "provider_track") {
      const nextId = item.track.id;
      const nextType = item.track.is_podcast ? "podcast" : "track";
      setCommentTarget((prev) =>
        prev !== null && prev.resourceId === nextId && prev.resourceType === nextType
          ? prev
          : { resourceType: nextType, resourceId: nextId, title: item.track.title },
      );
      void bitariaApi
        .getTrackQualities(nextId)
        .then((opts) => setAvailableQualities(opts.length > 0 ? opts : null))
        .catch(() => setAvailableQualities(null));
    } else {
      setAvailableQualities(null);
    }
    const local = item.source_type === "local_file" ? localTrackMapRef.current.get(item.path) : undefined;
    void resolveItemLyrics(item, local, (id, isCloud) => bitariaApi.getLyric(id, isCloud))
      .then((bundle) => {
        if (lyricReqSeqRef.current === reqSeq) {
          setLyric(bundle);
        }
      })
      .catch(() => {
        if (lyricReqSeqRef.current === reqSeq) {
          setLyric(null);
        }
      });
  }, []);

  const maybeExtendRoaming = useCallback((currentIndex: number | null) => {
    const session = roamingSessionRef.current;
    if (session === null || currentIndex === null || extendingRef.current) return;
    const snap = queueRef.current;
    if (snap.items.length === 0 || currentIndex < snap.items.length - 2) return;
    extendingRef.current = true;
    void extendRoamingQueue(session, snap.items)
      .then((res) => {
        if (res.queue !== null) setQueue(res.queue);
        if (res.added.length > 0) setRoamingAppendSeq((s) => s + 1);
      })
      .catch(() => {})
      .finally(() => {
        extendingRef.current = false;
      });
  }, []);

  const applyAuthStatus = useCallback((next: AuthSessionStatus | null) => {
    setAuth((prev) => {
      if (next === null || !next.logged_in) {
        clearOfflineAuth("primary");
        return next;
      }
      const cached = prev?.logged_in && prev.user_id === next.user_id ? prev : loadOfflineAuth("primary");
      const sameUser = cached !== null && cached.logged_in && cached.user_id === next.user_id;
      const merged: AuthSessionStatus = sameUser
        ? {
            ...next,
            vip_icon_url: next.vip_icon_url ?? cached.vip_icon_url ?? null,
            vip_dynamic_icon_url: next.vip_dynamic_icon_url ?? cached.vip_dynamic_icon_url ?? null,
            vip_label: next.vip_label ?? cached.vip_label ?? null,
          }
        : next;
      saveOfflineAuth("primary", merged);
      return merged;
    });
  }, []);

  const refreshPrimaryAuth = useCallback(async () => {
    try {
      const providers = await bitariaApi.listAudioProviders();
      const enabled = providers.filter((p) => p.enabled);
      const primary = enabled.find((p) => p.is_primary) ?? enabled[0] ?? null;
      const status =
        primary !== null
          ? await bitariaApi.providerAuthStatus(primary.provider_id)
          : await bitariaApi.authStatus();
      applyAuthStatus(status);
      refreshLikedIds(status);
      refreshUserPlaylists(status);
    } catch {
      try {
        const status = await bitariaApi.authStatus();
        applyAuthStatus(status);
        refreshLikedIds(status);
        refreshUserPlaylists(status);
      } catch {
        applyAuthStatus(null);
      }
    }
  }, [applyAuthStatus, refreshLikedIds, refreshUserPlaylists]);

  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        void bitariaApi.trayMenuShowMain().catch(() => {});
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    void bitariaApi
      .getInitialState()
      .then((init) => {
        if (disposed) return;
        setProgress(init.progress);
        setQueue(init.queue);
        setSettings(init.settings);
        if (init.progress.current_item !== null) {
          loadLyricForItem(init.progress.current_item);
          if (init.settings.auto_play_on_startup && init.progress.phase.state === "paused") {
            void bitariaApi.resumePlayback().then(setProgress).catch(() => {});
          }
        }
      })
      .catch((err: unknown) => setStatusMessage(`初始化失败: ${String(err)}`));

    void refreshPrimaryAuth();

    void bitariaApi
      .getDesktopLyricsState()
      .then((st) => {
        if (disposed) return;
        setDesktopLyricsVisible(st.visible);
      })
      .catch(() => {});

    void bitariaApi
      .getLocalLibrary()
      .then((lib) => {
        if (!disposed) setLocalLibrary(lib);
      })
      .catch(() => {});

    let unlisten: (() => void) | null = null;
    void subscribeCoreEvents((evt) => {
      if (disposed) return;
      if (evt.event === "progress") {
        applyProgress(evt.snapshot);
      } else if (evt.event === "track_changed") {
        setQueue((prev) => ({ ...prev, current_index: evt.queue_index }));
        loadLyricForItem(evt.item);
        maybeExtendRoaming(evt.queue_index);
      } else if (evt.event === "stream_recovered") {
        setStatusMessage(`直链过期已自动无感续播 (${Math.round(evt.position_ms / 1000)}s)`);
      } else if (evt.event === "auth_changed") {
        applyAuthStatus(evt.status);
        refreshLikedIds(evt.status);
        refreshUserPlaylists(evt.status);
      } else if (evt.event === "settings_changed") {
        setSettings(evt.settings);
        setQueue((prev) => ({ ...prev, play_mode: evt.settings.play_mode }));
      } else if (evt.event === "core_error") {
        setStatusMessage(evt.message);
      }
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    return () => {
      disposed = true;
      if (unlisten !== null) {
        unlisten();
      }
    };
  }, [
    applyAuthStatus,
    applyProgress,
    loadLyricForItem,
    maybeExtendRoaming,
    refreshLikedIds,
    refreshPrimaryAuth,
    refreshUserPlaylists,
  ]);

  const handleAuthUpdated = useCallback(
    (next: AuthSessionStatus) => {
      applyAuthStatus(next);
      refreshLikedIds(next);
      refreshUserPlaylists(next);
    },
    [applyAuthStatus, refreshLikedIds, refreshUserPlaylists],
  );

  const runTransport = useCallback(
    (action: Promise<PlaybackProgressSnapshot>, label: string) => {
      void action
        .then(applyProgress)
        .catch((err: unknown) => setStatusMessage(`${label}失败: ${String(err)}`));
    },
    [applyProgress],
  );

  useAppPreferences(settings);

  useEffect(() => {
    const onProvidersChanged = () => {
      void refreshPrimaryAuth();
    };
    window.addEventListener("bitaria:providers-changed", onProvidersChanged);
    const unlistenSettingsPromise = listen("bitaria://open-settings", () => {
      setNowPlayingOpen(false);
      setActiveView("settings");
    });
    const unlistenLikedPromise = listen<{ track_id: string; liked: boolean }>(
      "bitaria://track-liked-changed",
      (ev) => {
        const { track_id, liked } = ev.payload;
        setLikedIds((prev) => {
          const next = new Set(prev);
          if (liked) next.add(track_id);
          else next.delete(track_id);
          return next;
        });
      },
    );
    return () => {
      window.removeEventListener("bitaria:providers-changed", onProvidersChanged);
      void unlistenSettingsPromise.then((fn) => fn());
      void unlistenLikedPromise.then((fn) => fn());
    };
  }, [refreshPrimaryAuth]);
  useAppShortcuts(progress.phase.state, setProgress, (visible) => {
    setDesktopLyricsVisible(visible);
  });

  function pushHistory(
    nextView: NavView,
    nextPlaylistId: string | null,
    nextNav?: Partial<LibraryNavigationRequest>,
  ) {
    const sameEntity =
      activeView === nextView &&
      activePlaylistId === nextPlaylistId &&
      (nextNav?.artistId ?? undefined) === navRequest.artistId &&
      (nextNav?.albumId ?? undefined) === navRequest.albumId &&
      (nextNav?.searchKeywords ?? undefined) === navRequest.searchKeywords &&
      (nextNav?.searchCategory ?? undefined) === navRequest.searchCategory;
    if (sameEntity) return;
    setNavHistory((prev) => [
      ...prev.slice(-29),
      { view: activeView, playlistId: activePlaylistId, navSnapshot: { ...navRequest } },
    ]);
    setNavForwardStack([]);
  }

  function handleGoBack() {
    if (nowPlayingOpen) {
      setNowPlayingOpen(false);
      return;
    }
    if (navHistory.length === 0) return;
    const prevEntry = navHistory[navHistory.length - 1];
    setNavHistory((prev) => prev.slice(0, -1));
    setNavForwardStack((prev) => [
      ...prev.slice(-29),
      { view: activeView, playlistId: activePlaylistId, navSnapshot: { ...navRequest } },
    ]);
    setActiveView(prevEntry.view);
    setActivePlaylistId(prevEntry.playlistId);
    const isLibView = (v: NavView) =>
      !["home", "playlists", "local", "downloads", "settings", "comments", "together"].includes(v);
    if (isLibView(prevEntry.view)) {
      setNavRequest((p) => ({ ...prevEntry.navSnapshot, seq: p.seq + 1 }));
    }
  }

  function handleGoForward() {
    if (nowPlayingOpen || navForwardStack.length === 0) return;
    const nextEntry = navForwardStack[navForwardStack.length - 1];
    setNavForwardStack((prev) => prev.slice(0, -1));
    setNavHistory((prev) => [
      ...prev.slice(-29),
      { view: activeView, playlistId: activePlaylistId, navSnapshot: { ...navRequest } },
    ]);
    setActiveView(nextEntry.view);
    setActivePlaylistId(nextEntry.playlistId);
    const isLibView = (v: NavView) =>
      !["home", "playlists", "local", "downloads", "settings", "comments", "together"].includes(v);
    if (isLibView(nextEntry.view)) {
      setNavRequest((p) => ({ ...nextEntry.navSnapshot, seq: p.seq + 1 }));
    }
  }

  function handleSelectView(view: Exclude<NavView, "playlist_detail">) {
    pushHistory(view, null);
    setActiveView(view);
    setActivePlaylistId(null);
    setNowPlayingOpen(false);
    if (!["home", "playlists", "local", "downloads", "settings", "comments", "together"].includes(view)) {
      setNavRequest((prev) => ({ view: view as LibraryNavigationRequest["view"], seq: prev.seq + 1 }));
    }
  }

  function handleSelectPlaylist(playlist: PlaylistSummary) {
    pushHistory("playlist_detail", playlist.id);
    setActiveView("playlist_detail");
    setActivePlaylistId(playlist.id);
    setNowPlayingOpen(false);
    setNavRequest((prev) => ({
      view: "playlist_detail",
      playlistId: playlist.id,
      seq: prev.seq + 1,
    }));
  }

  function handleTopSearchSubmit(overrideKeywords?: string) {
    const kw = (overrideKeywords ?? searchKeywords).trim();
    if (kw === "") {
      return;
    }
    const nextSearch: Partial<LibraryNavigationRequest> = {
      view: "search",
      searchKeywords: kw,
      searchCategory: "track",
    };
    pushHistory("search", null, nextSearch);
    setActiveView("search");
    setActivePlaylistId(null);
    setNowPlayingOpen(false);
    setNavRequest((prev) => ({
      view: "search",
      searchKeywords: kw,
      searchCategory: "track",
      seq: prev.seq + 1,
    }));
  }

  function handleToggleLike(track: TrackSummary) {
    const nextLike = !likedIds.has(track.id);
    void bitariaApi
      .trackLike(track.id, nextLike)
      .then(() => {
        setLikedIds((prev) => {
          const next = new Set(prev);
          if (nextLike) next.add(track.id);
          else next.delete(track.id);
          return next;
        });
        setStatusMessage(nextLike ? `已红心喜欢: ${track.title}` : `已取消喜欢: ${track.title}`);
      })
      .catch((err: unknown) => setStatusMessage(`喜欢操作失败: ${String(err)}`));
  }

  function handleOpenComments(target: CommentTarget) {
    setCommentTarget(target);
    setDrawerOpen(false);
    handleSelectView("comments");
  }

  function handleOpenEntity(entity: { artistId?: string; albumId?: string; playlistId?: string }) {
    const nextPlaylistId = entity.playlistId ?? null;
    pushHistory("playlist_detail", nextPlaylistId, {
      view: "playlist_detail",
      playlistId: entity.playlistId,
      artistId: entity.artistId,
      albumId: entity.albumId,
    });
    setActiveView("playlist_detail");
    setActivePlaylistId(nextPlaylistId);
    setNowPlayingOpen(false);
    setNavRequest((prev) => ({ view: "playlist_detail", ...entity, seq: prev.seq + 1 }));
  }

  function handleLibraryNavigate(next: Omit<LibraryNavigationRequest, "seq">) {
    const nextView: NavView = next.view;
    const nextPlaylistId = next.playlistId ?? null;
    pushHistory(nextView, nextPlaylistId, next);
    setActiveView(nextView);
    setActivePlaylistId(nextPlaylistId);
    setNowPlayingOpen(false);
    setNavRequest((prev) => ({ ...next, seq: prev.seq + 1 }));
  }

  async function handleOpenUserProfile(
    userId?: string,
    hint?: { nickname?: string; avatar_url?: string | null },
  ) {
    const selfId = auth?.user_id != null ? String(auth.user_id) : "";
    const targetId = userId?.trim() || selfId;
    if (!targetId) {
      handleSelectView("settings");
      return;
    }
    try {
      const profile = (await bitariaApi.providerInvokeExtension("netease", "catalog.user_profile", {
        user_id: targetId,
      })) as {
        user_id?: string;
        nickname?: string;
        avatar_url?: string | null;
        signature?: string;
        gender?: number;
        followed?: boolean;
        playlist_count?: number;
        followeds?: number;
      };
      const resolved = {
        user_id: profile?.user_id || targetId,
        nickname: profile?.nickname || hint?.nickname || auth?.nickname || `UID ${targetId}`,
        avatar_url: profile?.avatar_url ?? hint?.avatar_url ?? null,
        signature: profile?.signature ?? "",
        gender: profile?.gender ?? 0,
        followed: Boolean(profile?.followed),
        playlist_count: profile?.playlist_count ?? 0,
        followeds: profile?.followeds ?? 0,
      };
      handleLibraryNavigate({
        view: "search",
        searchKeywords: resolved.nickname,
        searchCategory: "user",
        searchUser: resolved,
      });
    } catch {
      const fallbackName =
        hint?.nickname || (targetId === selfId ? auth?.nickname : null) || `UID ${targetId}`;
      handleLibraryNavigate({
        view: "search",
        searchKeywords: fallbackName,
        searchCategory: "user",
        searchUser: {
          user_id: targetId,
          nickname: fallbackName,
          avatar_url: hint?.avatar_url ?? (targetId === selfId ? auth?.avatar_url ?? null : null),
          signature: "",
          gender: 0,
          followed: false,
          playlist_count: 0,
          followeds: 0,
        },
      });
    }
  }

  function handleOpenListenTogether(tab?: string) {
    setTogetherTab(typeof tab === "string" && tab ? tab : "double");
    setDrawerOpen(false);
    handleSelectView("together");
  }

  async function handleStartIntelligenceFromTrack(track?: TrackSummary) {
    if (heartbeatActive) {
      setHeartbeatActive(false);
      setStatusMessage("已退出心动模式");
      return;
    }
    const likedPlaylist = userPlaylists[0];
    if (likedPlaylist === undefined) {
      setStatusMessage("请先登录账号后再开启心动模式");
      return;
    }
    const cur = progress.current_item;
    const seedId = track?.id ?? (cur?.source_type === "provider_track" ? cur.track.id : "");
    try {
      const list = await fetchIntelligenceTracks(likedPlaylist.id, seedId);
      if (list.length === 0) {
        setStatusMessage("红心歌单为空或心动模式未返回曲目");
        return;
      }
      handlePlayTracks(list, 0);
      setHeartbeatActive(true);
      setStatusMessage(`已开启心动模式，已替换播放队列 (${list.length} 首)`);
    } catch (err: unknown) {
      setStatusMessage(`开启心动模式失败: ${String(err)}`);
    }
  }

  const handlePlayTracks = useCallback(
    (
      tracks: TrackSummary[],
      startIndex: number,
      roamingMeta?: RoamingSession,
      playOptions?: { playAll?: boolean; isLikedContext?: boolean },
    ) => {
      setHeartbeatActive(false);
      setPlayingLikedContext(Boolean(playOptions?.isLikedContext));
      roamingSessionRef.current = roamingMeta ?? null;
      const effectiveStart =
        playOptions?.playAll && settings.play_mode === "shuffle" && tracks.length > 1
          ? Math.floor(Math.random() * tracks.length)
          : startIndex;
      const items: PlayableItem[] = tracks.map((track) => ({
        source_type: "provider_track",
        track,
      }));
      setQueue((prev) => ({ ...prev, items, current_index: effectiveStart }));
      setStatusMessage(null);
      void bitariaApi
        .replaceQueueAndPlay(items, effectiveStart)
        .then((snap) => {
          setProgress(snap);
          loadLyricForItem(items[effectiveStart] ?? null);
          if (roamingMeta && effectiveStart >= items.length - 2) {
            maybeExtendRoaming(effectiveStart);
          }
        })
        .catch((err: unknown) => setStatusMessage(`起播失败: ${String(err)}`));
    },
    [loadLyricForItem, maybeExtendRoaming, settings.play_mode],
  );

  function handlePlayPlaylistDirect(playlist: PlaylistSummary) {
    void bitariaApi
      .playlistDetail(playlist.id)
      .then((detail) => {
        if (detail.tracks.length === 0) {
          setStatusMessage(`歌单「${playlist.title}」暂无可播放曲目`);
          return;
        }
        const isLikedContext =
          playlist.id === "bitaria:merged-liked" || playlist.id === userPlaylists[0]?.id;
        handlePlayTracks(detail.tracks, 0, undefined, { playAll: true, isLikedContext });
      })
      .catch((err: unknown) => setStatusMessage(`播放歌单失败: ${String(err)}`));
  }

  const cueRangeRef = useRef<{ path: string; title: string; endMs: number | null; advanced: boolean } | null>(null);

  useEffect(() => {
    const active = cueRangeRef.current;
    if (!active || active.endMs === null || active.advanced) return;
    const cur = progress.current_item;
    if (
      progress.phase.state === "playing" &&
      cur?.source_type === "local_file" &&
      cur.path === active.path &&
      progress.position_ms >= active.endMs
    ) {
      active.advanced = true;
      void bitariaApi.nextTrack().catch(() => {});
    }
  }, [progress]);

  function handlePlayLocalTracks(tracks: LocalTrackEntry[], startIndex: number) {
    roamingSessionRef.current = null;
    const chosen = tracks[startIndex];
    if (chosen && chosen.cue_start_ms !== undefined && chosen.cue_start_ms !== null) {
      cueRangeRef.current = {
        path: chosen.path,
        title: chosen.title,
        endMs: chosen.cue_end_ms ?? null,
        advanced: false,
      };
    } else {
      cueRangeRef.current = null;
    }
    const items: PlayableItem[] = tracks.map(localTrackToPlayableItem);
    setQueue((prev) => ({ ...prev, items, current_index: startIndex }));
    setStatusMessage(null);
    void bitariaApi
      .replaceQueueAndPlay(items, startIndex)
      .then((snap) => {
        setProgress(snap);
        loadLyricForItem(items[startIndex] ?? null);
        if (chosen && chosen.cue_start_ms && chosen.cue_start_ms > 0) {
          void bitariaApi.seekPlayback(chosen.cue_start_ms).catch(() => {});
        }
      })
      .catch((err: unknown) => setStatusMessage(`本地播放失败: ${String(err)}`));
  }

  function handlePlayLocalFilePath(path: string) {
    roamingSessionRef.current = null;
    setStatusMessage(null);
    const localItem: PlayableItem = { source_type: "local_file", path, title: null };
    void bitariaApi
      .playLocalFile(path)
      .then((snap) => {
        setProgress(snap);
        setQueue((prev) => ({ ...prev, items: [localItem], current_index: 0 }));
        loadLyricForItem(localItem);
      })
      .catch((err: unknown) => setStatusMessage(`本地播放失败: ${String(err)}`));
  }

  function handleEnqueueItem(item: PlayableItem) {
    void bitariaApi
      .enqueueItem(item)
      .then((q) => { setQueue(q); setStatusMessage(`已追加到播放队列 (共 ${q.items.length} 首)`); })
      .catch((err: unknown) => setStatusMessage(`入队失败: ${String(err)}`));
  }

  function handleQualityChange(tier: AudioQualityTier) {
    void bitariaApi
      .setQualityTier(tier)
      .then((next) => { setSettings(next); setStatusMessage(`音质档位已实时切换为 ${tier}`); })
      .catch((err: unknown) => setStatusMessage(`切换音质失败: ${String(err)}`));
  }

  function handleShowAiQualitiesChange(enabled: boolean) {
    const aiTiers = new Set<AudioQualityTier>(["jyeffect", "sky", "vivid", "dolby", "jymaster"]);
    void bitariaApi
      .setShowAiQualities(enabled)
      .then(async (next) => {
        if (!enabled && aiTiers.has(next.quality_tier)) {
          setSettings(await bitariaApi.setQualityTier("hires"));
          setStatusMessage("已隐藏 AI 音质并自动切回最高非 AI 原生无损");
          return;
        }
        setSettings(next);
        setStatusMessage(enabled ? "已显示 AI 增强音质" : "已隐藏 AI 增强音质");
      })
      .catch((err: unknown) => setStatusMessage(`更新 AI 音质设置失败: ${String(err)}`));
  }

  const updateToggle = (req: Promise<PlaybackSettings>, onM: string, offM: string, lbl: string, on: boolean) => {
    void req
      .then((next) => {
        setSettings(next);
        setStatusMessage(on ? onM : offM);
      })
      .catch((err: unknown) => setStatusMessage(`${lbl}失败: ${String(err)}`));
  };

  const handleScrobbleChange = (enabled: boolean) =>
    updateToggle(bitariaApi.setScrobbleEnabled(enabled), "已开启听歌打卡", "已关闭听歌打卡", "更新打卡设置", enabled);
  const handleCloseToTrayChange = (enabled: boolean) =>
    updateToggle(bitariaApi.setCloseToTray(enabled), "关闭窗口时将最小化到系统托盘", "关闭窗口时将直接退出", "更新托盘设置", enabled);
  const handleGlobalMediaKeysChange = (enabled: boolean) =>
    updateToggle(bitariaApi.setGlobalMediaKeysEnabled(enabled), "已启用全局媒体快捷键", "已禁用全局媒体快捷键", "更新快捷键设置", enabled);

  function handleCyclePlayMode(nextMode: PlayMode) {
    setHeartbeatActive(false);
    void bitariaApi
      .setPlayMode(nextMode)
      .then((next) => {
        setSettings(next);
        setQueue((prev) => ({ ...prev, play_mode: next.play_mode }));
      })
      .catch((err: unknown) => setStatusMessage(`切换播放模式失败: ${String(err)}`));
  }

  const heartbeatAvailable = playingLikedContext && userPlaylists.length > 0;

  function handleAdvancePlayMode() {
    if (heartbeatActive) {
      handleCyclePlayMode("sequential");
      setStatusMessage("已切回顺序播放");
      return;
    }
    const modeOrder: PlayMode[] = ["sequential", "repeat_all", "repeat_one", "shuffle"];
    if (settings.play_mode === "shuffle" && heartbeatAvailable) {
      const likedPlaylist = userPlaylists[0];
      const cur = progress.current_item;
      const seedId = cur?.source_type === "provider_track" ? cur.track.id : "";
      if (likedPlaylist !== undefined) {
        setHeartbeatActive(true);
        void bitariaApi
          .setPlayMode("sequential")
          .then((next) => {
            setSettings(next);
            setQueue((prev) => ({ ...prev, play_mode: next.play_mode }));
          })
          .catch(() => {});
        void fetchIntelligenceTracks(likedPlaylist.id, seedId)
          .then(async (list) => {
            const upcoming: PlayableItem[] = list
              .filter((t) => t.id !== seedId)
              .map((track) => ({ source_type: "provider_track", track }));
            if (upcoming.length === 0) {
              setHeartbeatActive(false);
              setStatusMessage("心动模式未返回可用推荐曲目");
              return;
            }
            const nextQueue = await bitariaApi.replaceUpcomingQueue(upcoming);
            setQueue(nextQueue);
            setStatusMessage(`心动模式已就绪，下一首起播心动歌单 (${upcoming.length} 首)`);
          })
          .catch((err: unknown) => {
            setHeartbeatActive(false);
            setStatusMessage(`开启心动模式失败: ${String(err)}`);
          });
        return;
      }
    }
    const idx = modeOrder.indexOf(settings.play_mode);
    handleCyclePlayMode(modeOrder[(idx + 1) % modeOrder.length]);
  }

  async function runLocalOp(
    work: () => Promise<LocalLibrarySnapshot>,
    okMsg: (s: LocalLibrarySnapshot) => string,
    errLabel: string,
  ) {
    setLocalBusy(true);
    try {
      const snap = await work();
      setLocalLibrary(snap);
      setSettings((prev) => ({ ...prev, local_folders: snap.folders }));
      setStatusMessage(okMsg(snap));
    } catch (err: unknown) {
      setStatusMessage(`${errLabel}失败: ${String(err)}`);
    } finally {
      setLocalBusy(false);
    }
  }

  const handleAddLocalFolder = (p: string) =>
    runLocalOp(() => bitariaApi.addLocalFolder(p), (s) => `已添加目录并扫描 (${s.tracks.length} 首)`, "添加目录");
  const handleRemoveLocalFolder = (p: string) =>
    runLocalOp(() => bitariaApi.removeLocalFolder(p), (s) => `已移除目录 (${s.tracks.length} 首)`, "移除目录");
  const handleScanLocalLibrary = () =>
    runLocalOp(() => bitariaApi.scanLocalLibrary(), (s) => `本地扫描完成 (${s.tracks.length} 首)`, "扫描");

  const pluginContextValue: BitAriaPluginContextValue = {
    progress, queue, settings, lyric, availableQualities, localTrackMap, likedIds, nowPlayingOpen,
    heartbeatActive, heartbeatAvailable,
    actions: {
      togglePlay: () => {
        if (progress.phase.state === "playing") runTransport(bitariaApi.pausePlayback(), "暂停播放");
        else if (progress.phase.state === "paused") runTransport(bitariaApi.resumePlayback(), "恢复播放");
        else if (queue.items.length > 0) runTransport(bitariaApi.playQueueIndex(queue.current_index ?? 0), "开始播放");
      },
      pause: () => runTransport(bitariaApi.pausePlayback(), "暂停播放"),
      resume: () => runTransport(bitariaApi.resumePlayback(), "恢复播放"),
      stop: () => runTransport(bitariaApi.stopPlayback(), "停止播放"),
      prev: () => runTransport(bitariaApi.prevTrack(), "切换上一首"),
      next: () => runTransport(bitariaApi.nextTrack(), "切换下一首"),
      seek: (ms) => runTransport(bitariaApi.seekPlayback(ms), "跳转进度"),
      setQuality: handleQualityChange,
      setShowAiQualities: handleShowAiQualitiesChange,
      cyclePlayMode: handleCyclePlayMode,
      advancePlayMode: handleAdvancePlayMode,
      toggleLike: handleToggleLike,
      openComments: (track) => handleOpenComments({
        resourceType: track.is_podcast ? "podcast" : "track", resourceId: track.id, title: track.title,
      }),
      addToPlaylist: (track) => setModal({ mode: "add_track", tracks: [track] }),
      startIntelligence: handleStartIntelligenceFromTrack,
      openListenTogether: handleOpenListenTogether,
      openArtist: (artistId) => handleOpenEntity({ artistId }),
      openAlbum: (albumId) => handleOpenEntity({ albumId }),
      openNowPlaying: () => setNowPlayingOpen(true),
      closeNowPlaying: () => setNowPlayingOpen(false),
      toggleQueueDrawer: () => setDrawerOpen((v) => !v),
    },
  };

  const isDiscoverSection = activeView === "recommend" || activeView === "toplists" || activeView === "podcast";
  const isDownloadsSection = activeView === "downloads" || activeView === "local" || activeView === "cloud";
  const subTabs: Array<{ id: Exclude<NavView, "playlist_detail">; label: string }> = isDiscoverSection
    ? [{ id: "recommend", label: "推荐歌单" }, { id: "toplists", label: "官方排行榜" }, { id: "podcast", label: "播客电台" }]
    : [{ id: "downloads", label: "本地与已下载" }, { id: "cloud", label: "我的音乐云盘" }];

  const routeMotionCls = useRouteMotionClass(activeView, navHistory.length);
  const { mounted: nowPlayingMounted, exiting: nowPlayingExiting } = usePresenceExit(
    nowPlayingOpen,
    210,
  );
  const routeKey = `${activeView}:${navRequest.seq}`;

  const listenTogetherSession = useListenTogetherSession({
    auth,
    progress,
    queue,
    onNotice: setStatusMessage,
  });

  const topBarNode = (
    <SignalPathBar
      phase={progress.phase}
      currentItem={progress.current_item}
      signalPath={progress.signal_path}
      statusMessage={null}
      onDismissStatus={() => {}}
      auth={auth}
      activeView={activeView}
      nowPlayingOpen={nowPlayingOpen}
      canGoBack={nowPlayingOpen || navHistory.length > 0}
      canGoForward={!nowPlayingOpen && navForwardStack.length > 0}
      searchKeywords={searchKeywords}
      onGoBack={handleGoBack}
      onGoForward={handleGoForward}
      onSelectView={handleSelectView}
      onSearchKeywordsChange={setSearchKeywords}
      onSearchSubmit={handleTopSearchSubmit}
      onOpenSettings={() => handleSelectView("settings")}
      onOpenMyProfile={() => void handleOpenUserProfile()}
      listenTogetherActive={listenTogetherSession.activeRoomId !== null}
      listenTogetherUsers={listenTogetherSession.users}
      onOpenListenTogether={handleOpenListenTogether}
    />
  );

  const mainContentNode = (
    <>
      {(isDiscoverSection || isDownloadsSection) && (
        <div
          className={
            "flex shrink-0 items-center justify-between gap-2 " +
            "border-b border-[var(--ba-border-subtle)] px-8 py-2.5"
          }
        >
          <div className="flex items-center gap-1.5">
            {subTabs.map((tab) => {
              const active =
                tab.id === "downloads"
                  ? activeView === "downloads" || activeView === "local"
                  : activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectView(tab.id)}
                  className={`ba-btn relative rounded-xl px-3.5 py-1.5 text-xs font-medium ${
                    active
                      ? "bg-white/14 text-white"
                      : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div key={routeKey} className={`flex min-h-0 min-w-0 flex-1 flex-col ${routeMotionCls}`}>
        {activeView === "home" ? (
          <HomeGalleryView
            auth={auth}
            playlists={userPlaylists}
            likedIds={likedIds}
            downloadedKeys={downloadedKeys}
            roamingAppendSeq={roamingAppendSeq}
            onToggleLike={handleToggleLike}
            onDownloadTrack={handleDownloadTrack}
            onAddToPlaylist={(track) => setModal({ mode: "add_track", tracks: [track] })}
            onOpenComments={(track) =>
              handleOpenComments({
                resourceType: track.is_podcast ? "podcast" : "track",
                resourceId: track.id,
                title: track.title,
              })
            }
            onOpenArtist={(artistId) => handleOpenEntity({ artistId })}
            onOpenAlbum={(albumId) => handleOpenEntity({ albumId })}
            onEnqueueItem={handleEnqueueItem}
            onStartHeartbeat={(track) => void handleStartIntelligenceFromTrack(track)}
            onPlayTracks={handlePlayTracks}
            onNotice={setStatusMessage}
          />
        ) : activeView === "playlists" ? (
          <PlaylistsGalleryView
            auth={auth}
            playlists={userPlaylists}
            onSelectPlaylist={handleSelectPlaylist}
            onPlayPlaylist={handlePlayPlaylistDirect}
            onOpenRecent={() => handleSelectView("recent")}
            onCreatePlaylist={() => setModal({ mode: "create" })}
            onEditPlaylist={(playlist) => setModal({ mode: "edit", playlist })}
            onDeletePlaylist={(playlist) => setModal({ mode: "delete", playlist })}
          />
        ) : activeView === "downloads" || activeView === "local" ? (
          <LocalLibraryView
            snapshot={localLibrary}
            busy={localBusy}
            onAddFolder={handleAddLocalFolder}
            onRemoveFolder={handleRemoveLocalFolder}
            onScanLibrary={handleScanLocalLibrary}
            onPlayLocalTracks={handlePlayLocalTracks}
            onPlayLocalFilePath={handlePlayLocalFilePath}
            onEnqueueItem={handleEnqueueItem}
            onNotice={setStatusMessage}
          />
        ) : activeView === "comments" ? (
          <div className="flex min-h-0 flex-1 flex-col px-6 py-4">
            <CommentsPanel
              target={commentTarget}
              onNotice={setStatusMessage}
              onOpenUserProfile={(uid, hint) => void handleOpenUserProfile(uid, hint)}
              onSearchMention={(nick) =>
                handleLibraryNavigate({
                  view: "search",
                  searchKeywords: nick,
                  searchCategory: "user",
                })
              }
            />
          </div>
        ) : activeView === "together" ? (
          <div className="flex min-h-0 flex-1 flex-col px-6 py-4">
            <ProviderCustomView
              providerId={
                progress.current_item?.source_type === "provider_track"
                  ? progress.current_item.track.provider_id || "netease"
                  : "netease"
              }
              entryKey="listenTogether"
              initialTab={togetherTab}
              emptyTitle="当前音源插件未提供「一起听 / 同听星轨」页面"
              emptyDescription="请安装或更新支持该自定义页面的音源插件包。"
              auth={auth}
              progress={progress}
              session={listenTogetherSession}
              onOpenUserProfile={(uid, hint) => void handleOpenUserProfile(uid, hint)}
              onNotice={setStatusMessage}
            />
          </div>
        ) : activeView === "settings" ? (
          <SettingsView
            settings={settings}
            auth={auth}
            localBusy={localBusy}
            onQualityChange={handleQualityChange}
            onShowAiQualitiesChange={handleShowAiQualitiesChange}
            onScrobbleChange={handleScrobbleChange}
            onCloseToTrayChange={handleCloseToTrayChange}
            onGlobalMediaKeysChange={handleGlobalMediaKeysChange}
            onAddLocalFolder={handleAddLocalFolder}
            onRemoveLocalFolder={handleRemoveLocalFolder}
            onScanLocalLibrary={handleScanLocalLibrary}
            onAuthUpdated={handleAuthUpdated}
            onNotice={setStatusMessage}
          />
        ) : (
          <LibraryPanel
            navRequest={navRequest}
            playlistRefreshSeq={playlistRefreshSeq}
            auth={auth}
            userPlaylists={userPlaylists}
            likedIds={likedIds}
            downloadedKeys={downloadedKeys}
            onToggleLike={handleToggleLike}
            onDownloadTrack={handleDownloadTrack}
            onOpenComments={handleOpenComments}
            onPlayTracks={handlePlayTracks}
            onEnqueueItem={handleEnqueueItem}
            onAddToPlaylist={(track) => setModal({ mode: "add_track", tracks: [track] })}
            onEditPlaylist={(playlist) => setModal({ mode: "edit", playlist })}
            onDeletePlaylist={(playlist) => setModal({ mode: "delete", playlist })}
            onPlaylistMutated={() => refreshUserPlaylists(auth)}
            onNavigate={handleLibraryNavigate}
            onNotice={setStatusMessage}
          />
        )}
      </div>
    </>
  );

  const handleToggleDesktopLyrics = () =>
    void bitariaApi
      .toggleDesktopLyrics()
      .then((st) => setDesktopLyricsVisible(st.visible))
      .catch((err: unknown) => setStatusMessage(`切换桌面歌词失败: ${String(err)}`));

  const rightStageNode = (
    <RightStagePanel
      ctx={pluginContextValue}
      drawerOpen={drawerOpen}
      desktopLyricsVisible={desktopLyricsVisible}
      onToggleQueueDrawer={() => setDrawerOpen((v) => !v)}
      onToggleDesktopLyrics={handleToggleDesktopLyrics}
    />
  );

  const mainShellProps: MainShellProps = {
    topBar: topBarNode,
    mainContent: mainContentNode,
    rightStage: rightStageNode,
    navView: activeView,
    onSelectView: handleSelectView,
    canGoBack: nowPlayingOpen || navHistory.length > 0,
    onGoBack: handleGoBack,
    canGoForward: !nowPlayingOpen && navForwardStack.length > 0,
    onGoForward: handleGoForward,
    playlists: userPlaylists,
    onOpenPlaylist: handleSelectPlaylist,
    searchQuery: searchKeywords,
    onSearchChange: setSearchKeywords,
    onSearchSubmit: handleTopSearchSubmit,
    authStatus: auth,
    onOpenSettings: () => handleSelectView("settings"),
    onOpenDsp: openDspWorkbench,
    onOpenQueue: () => setDrawerOpen((v) => !v),
    desktopLyricsVisible,
    onToggleDesktopLyrics: handleToggleDesktopLyrics,
    onOpenComments: () => {
      if (progress.current_item?.source_type === "provider_track") {
        const track = progress.current_item.track;
        handleOpenComments({
          resourceType: track.is_podcast ? "podcast" : "track",
          resourceId: track.id,
          title: track.title,
        });
      }
    },
    onStartWindowDrag: () => void bitariaApi.windowStartDragging(),
    windowMaximized: false,
    onMinimizeWindow: () => void bitariaApi.windowMinimize(),
    onToggleMaximizeWindow: () => void bitariaApi.windowToggleMaximize(),
    onCloseWindow: () => void bitariaApi.windowClose(),
  };

  return (
    <BitAriaPluginProvider
      value={pluginContextValue}
      builtinSlotPlugins={BUILTIN_SLOT_PLUGINS}
      defaultSlotIds={DEFAULT_SLOT_IDS}
    >
      <ChorusProvider currentItem={progress.current_item}>
      <div className="relative h-screen overflow-hidden bg-[var(--ba-bg-base)] text-[var(--ba-text-primary)]">
        <PluginSlot
          slot="mainShell"
          shell={mainShellProps}
          fallback={<BuiltinVinylSplitShell ctx={pluginContextValue} shell={mainShellProps} />}
        />

        {nowPlayingMounted && (
          <div
            className={`fixed inset-0 z-40 ${
              nowPlayingExiting ? "ba-nowplaying-exit" : "ba-nowplaying-enter"
            }`}
          >
            <PluginSlot slot="nowPlaying" fallback={<VinylNowPlayingSkin ctx={pluginContextValue} />} />
          </div>
        )}
        <RightOverlayDrawer
          open={drawerOpen}
          fullHeight={nowPlayingOpen}
          queue={queue}
          playMode={settings.play_mode}
          localTrackMap={localTrackMap}
          onClose={() => setDrawerOpen(false)}
          onPlayQueueIndex={(idx) => runTransport(bitariaApi.playQueueIndex(idx), "播放队列曲目")}
          onStop={() => runTransport(bitariaApi.stopPlayback(), "停止播放")}
        />

        <PlaylistModal
          modal={modal}
          auth={auth}
          playlists={userPlaylists}
          onClose={() => setModal(null)}
          onSwitchToCreate={() => setModal({ mode: "create" })}
          onCreated={(created) => {
            refreshUserPlaylists(auth);
            handleSelectPlaylist(created);
          }}
          onUpdated={(id) => {
            refreshUserPlaylists(auth);
            if (activePlaylistId === id) setPlaylistRefreshSeq((s) => s + 1);
          }}
          onDeleted={(id) => {
            refreshUserPlaylists(auth);
            if (activePlaylistId === id) handleSelectView("home");
          }}
          onTracksAdded={(playlistId) => {
            refreshUserPlaylists(auth);
            if (activePlaylistId === playlistId) setPlaylistRefreshSeq((s) => s + 1);
          }}
          onNotice={setStatusMessage}
        />
        <GlobalAudioDropOverlay onNotice={setStatusMessage} />
        <GlobalContextMenu />
        <DspWorkbenchModal onNotice={setStatusMessage} />
        <FirstRunPluginWizard onNotice={setStatusMessage} />
        <ToastStack />
      </div>
      </ChorusProvider>
    </BitAriaPluginProvider>
  );
}
