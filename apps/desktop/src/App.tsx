import { useCallback, useEffect, useMemo, useState } from "react";
import { bitariaApi, subscribeCoreEvents } from "./api";
import { type CommentTarget } from "./components/CommentsPanel";
import { CloseIcon } from "./components/Icons";
import { LibraryPanel, type LibraryNavigationRequest } from "./components/LibraryPanel";
import { LocalLibraryView } from "./components/LocalLibraryView";
import { PlaylistModal, type PlaylistModalState } from "./components/PlaylistModal";
import { SettingsView } from "./components/SettingsView";
import type { NavView } from "./components/Sidebar";
import { SignalPathBar } from "./components/SignalPathBar";
import { TransportBar } from "./components/TransportBar";
import { BitAriaPluginProvider, PluginSlot } from "./plugins/registry";
import type { BitAriaPluginContextValue } from "./plugins/sdk";
import { BUILTIN_SLOT_PLUGINS, DEFAULT_SLOT_IDS } from "./skins";
import { DownloadsView } from "./skins/DownloadsView";
import { HomeGalleryView } from "./skins/HomeGalleryView";
import { PlaylistsGalleryView } from "./skins/PlaylistsGalleryView";
import { RightOverlayDrawer } from "./skins/RightOverlayDrawer";
import { RightStagePanel } from "./skins/RightStagePanel";
import { VinylNowPlayingSkin } from "./skins/VinylNowPlayingSkin";
import type {
  AudioQualityTier,
  AuthSessionStatus,
  LocalLibrarySnapshot,
  LocalTrackEntry,
  LyricBundle,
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

export function App() {
  const [progress, setProgress] = useState<PlaybackProgressSnapshot>(EMPTY_PROGRESS);
  const [queue, setQueue] = useState<QueueSnapshot>({
    items: [],
    current_index: null,
    play_mode: "sequential",
  });
  const [settings, setSettings] = useState<PlaybackSettings>(DEFAULT_SETTINGS);
  const [auth, setAuth] = useState<AuthSessionStatus | null>(null);
  const [userPlaylists, setUserPlaylists] = useState<PlaylistSummary[]>([]);
  const [localLibrary, setLocalLibrary] = useState<LocalLibrarySnapshot>(EMPTY_LOCAL_LIBRARY);
  const [localBusy, setLocalBusy] = useState<boolean>(false);
  const [lyric, setLyric] = useState<LyricBundle | null>(null);
  const [availableQualities, setAvailableQualities] = useState<TrackQualityOption[] | null>(null);
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [activeView, setActiveView] = useState<NavView>("home");
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [navRequest, setNavRequest] = useState<LibraryNavigationRequest>({
    view: "daily",
    seq: 1,
  });
  const [playlistRefreshSeq, setPlaylistRefreshSeq] = useState<number>(0);

  const [searchKeywords, setSearchKeywords] = useState<string>("");

  const [nowPlayingOpen, setNowPlayingOpen] = useState<boolean>(false);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerTab, setDrawerTab] = useState<"queue" | "comments" | "together">("queue");
  const [desktopLyricsVisible, setDesktopLyricsVisible] = useState<boolean>(false);
  const [desktopLyricsLocked, setDesktopLyricsLocked] = useState<boolean>(false);
  const [commentTarget, setCommentTarget] = useState<CommentTarget | null>(null);
  const [modal, setModal] = useState<PlaylistModalState>(null);

  const localTrackMap = useMemo(() => {
    const map = new Map<string, LocalTrackEntry>();
    for (const track of localLibrary.tracks) {
      map.set(track.path, track);
    }
    return map;
  }, [localLibrary.tracks]);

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
      setUserPlaylists([]);
      return;
    }
    const uid = status.user_id !== null ? String(status.user_id) : null;
    void bitariaApi
      .userPlaylists(uid, 100, 0)
      .then(setUserPlaylists)
      .catch(() => {});
  }, []);

  const loadLyricForItem = useCallback((item: PlayableItem | null) => {
    if (item === null) {
      setLyric(null);
      setAvailableQualities(null);
      return;
    }
    if (item.source_type === "provider_track") {
      setCommentTarget({
        resourceType: item.track.is_podcast ? "podcast" : "track",
        resourceId: item.track.id,
        title: item.track.title,
      });
      void bitariaApi
        .getTrackQualities(item.track.id)
        .then((opts) => setAvailableQualities(opts.length > 0 ? opts : null))
        .catch(() => setAvailableQualities(null));
    } else {
      setAvailableQualities(null);
    }
    const local = item.source_type === "local_file" ? localTrackMap.get(item.path) : undefined;
    void resolveItemLyrics(item, local, (id, isCloud) => bitariaApi.getLyric(id, isCloud))
      .then(setLyric)
      .catch(() => setLyric(null));
  }, [localTrackMap]);

  useEffect(() => {
    void bitariaApi
      .getInitialState()
      .then((init) => {
        setProgress(init.progress);
        setQueue(init.queue);
        setSettings(init.settings);
        if (init.progress.current_item !== null) {
          loadLyricForItem(init.progress.current_item);
        }
      })
      .catch((err: unknown) => setStatusMessage(`初始化失败: ${String(err)}`));

    void bitariaApi
      .authStatus()
      .then((status) => {
        setAuth(status);
        refreshLikedIds(status);
        refreshUserPlaylists(status);
      })
      .catch(() => setAuth(null));

    void bitariaApi
      .getDesktopLyricsState()
      .then((st) => {
        setDesktopLyricsVisible(st.visible);
        setDesktopLyricsLocked(st.locked);
      })
      .catch(() => {});

    void bitariaApi
      .getLocalLibrary()
      .then(setLocalLibrary)
      .catch(() => {});

    let unlisten: (() => void) | null = null;
    void subscribeCoreEvents((evt) => {
      if (evt.event === "progress") {
        setProgress(evt.snapshot);
      } else if (evt.event === "track_changed") {
        setQueue((prev) => ({ ...prev, current_index: evt.queue_index }));
        loadLyricForItem(evt.item);
      } else if (evt.event === "stream_recovered") {
        setStatusMessage(`直链过期已自动无感续播 (${Math.round(evt.position_ms / 1000)}s)`);
      } else if (evt.event === "auth_changed") {
        setAuth(evt.status);
        refreshLikedIds(evt.status);
        refreshUserPlaylists(evt.status);
      } else if (evt.event === "settings_changed") {
        setSettings(evt.settings);
        setQueue((prev) => ({ ...prev, play_mode: evt.settings.play_mode }));
      } else if (evt.event === "core_error") {
        setStatusMessage(evt.message);
      }
    }).then((fn) => {
      unlisten = fn;
    });

    return () => {
      if (unlisten !== null) {
        unlisten();
      }
    };
  }, [loadLyricForItem, refreshLikedIds, refreshUserPlaylists]);

  const handleAuthUpdated = useCallback(
    (next: AuthSessionStatus) => {
      setAuth(next);
      refreshLikedIds(next);
      refreshUserPlaylists(next);
    },
    [refreshLikedIds, refreshUserPlaylists],
  );

  const runTransport = useCallback(
    (action: Promise<PlaybackProgressSnapshot>, label: string) => {
      void action
        .then(setProgress)
        .catch((err: unknown) => setStatusMessage(`${label}失败: ${String(err)}`));
    },
    [],
  );

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (e.code === "Space" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        if (progress.phase.state === "playing") void bitariaApi.pausePlayback().then(setProgress).catch(() => {});
        else if (progress.phase.state === "paused") void bitariaApi.resumePlayback().then(setProgress).catch(() => {});
      } else if (e.altKey && e.code === "ArrowRight") {
        e.preventDefault();
        void bitariaApi.nextTrack().then(setProgress).catch(() => {});
      } else if (e.altKey && e.code === "ArrowLeft") {
        e.preventDefault();
        void bitariaApi.prevTrack().then(setProgress).catch(() => {});
      } else if (e.ctrlKey && e.shiftKey && e.code === "KeyL") {
        e.preventDefault();
        void bitariaApi.toggleDesktopLyrics().then((st) => {
          setDesktopLyricsVisible(st.visible);
          setDesktopLyricsLocked(st.locked);
        }).catch(() => {});
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [progress.phase.state]);

  function handleSelectView(view: Exclude<NavView, "playlist_detail">) {
    setActiveView(view);
    setActivePlaylistId(null);
    setNowPlayingOpen(false);
    if (
      view !== "home" &&
      view !== "playlists" &&
      view !== "local" &&
      view !== "downloads" &&
      view !== "settings"
    ) {
      setNavRequest((prev) => ({ view, seq: prev.seq + 1 }));
    }
  }

  function handleSelectPlaylist(playlist: PlaylistSummary) {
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
          if (nextLike) {
            next.add(track.id);
          } else {
            next.delete(track.id);
          }
          return next;
        });
        setStatusMessage(nextLike ? `已红心喜欢: ${track.title}` : `已取消喜欢: ${track.title}`);
      })
      .catch((err: unknown) => setStatusMessage(`喜欢操作失败: ${String(err)}`));
  }

  function handleOpenComments(target: CommentTarget) {
    setCommentTarget(target);
    setDrawerTab("comments");
    setDrawerOpen(true);
  }

  function handleToggleDrawerTab(tab: "queue" | "comments" | "together") {
    if (drawerOpen && drawerTab === tab) {
      setDrawerOpen(false);
    } else {
      setDrawerTab(tab);
      setDrawerOpen(true);
    }
  }

  async function handleStartIntelligenceFromTrack(track?: TrackSummary) {
    const likedPlaylist = userPlaylists[0];
    if (likedPlaylist === undefined) {
      setStatusMessage("请先登录账号后再开启心动模式");
      return;
    }
    const cur = progress.current_item;
    let seedId = track?.id ?? (cur?.source_type === "provider_track" ? cur.track.id : "");
    if (seedId === "") {
      try {
        const detail = await bitariaApi.playlistDetail(likedPlaylist.id);
        seedId = detail.tracks[0]?.id ?? "";
      } catch (err: unknown) {
        setStatusMessage(`读取红心种子失败: ${String(err)}`);
        return;
      }
    }
    if (seedId === "") {
      setStatusMessage("红心歌单为空，无法开启心动模式");
      return;
    }
    try {
      const list = await bitariaApi.intelligenceList(seedId, likedPlaylist.id, seedId, 1);
      if (list.length === 0) {
        setStatusMessage("心动模式未返回推荐曲目");
        return;
      }
      handlePlayTracks(list, 0);
      setStatusMessage(`已开启心动模式，已替换播放队列 (${list.length} 首)`);
    } catch (err: unknown) {
      setStatusMessage(`开启心动模式失败: ${String(err)}`);
    }
  }

  function handlePlayTracks(tracks: TrackSummary[], startIndex: number) {
    const items: PlayableItem[] = tracks.map((track) => ({
      source_type: "provider_track",
      track,
    }));
    setQueue((prev) => ({ ...prev, items, current_index: startIndex }));
    setStatusMessage(null);
    void bitariaApi
      .replaceQueueAndPlay(items, startIndex)
      .then((snap) => {
        setProgress(snap);
        loadLyricForItem(items[startIndex] ?? null);
      })
      .catch((err: unknown) => setStatusMessage(`起播失败: ${String(err)}`));
  }

  function handlePlayLocalTracks(tracks: LocalTrackEntry[], startIndex: number) {
    const items: PlayableItem[] = tracks.map(localTrackToPlayableItem);
    setQueue((prev) => ({ ...prev, items, current_index: startIndex }));
    setStatusMessage(null);
    void bitariaApi
      .replaceQueueAndPlay(items, startIndex)
      .then((snap) => {
        setProgress(snap);
        setLyric(null);
        setAvailableQualities(null);
      })
      .catch((err: unknown) => setStatusMessage(`本地播放失败: ${String(err)}`));
  }

  function handlePlayLocalFilePath(path: string) {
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
      .then((nextQueue) => {
        setQueue(nextQueue);
        setStatusMessage(`已追加到播放队列 (共 ${nextQueue.items.length} 首)`);
      })
      .catch((err: unknown) => setStatusMessage(`入队失败: ${String(err)}`));
  }

  function handleQualityChange(tier: AudioQualityTier) {
    void bitariaApi
      .setQualityTier(tier)
      .then((next) => {
        setSettings(next);
        setStatusMessage(`音质档位已实时切换为 ${tier}`);
      })
      .catch((err: unknown) => setStatusMessage(`切换音质失败: ${String(err)}`));
  }

  function handleShowAiQualitiesChange(enabled: boolean) {
    const aiTiers = new Set<AudioQualityTier>(["jyeffect", "sky", "vivid", "dolby", "jymaster"]);
    void bitariaApi
      .setShowAiQualities(enabled)
      .then(async (next) => {
        if (!enabled && aiTiers.has(next.quality_tier)) {
          const reset = await bitariaApi.setQualityTier("hires");
          setSettings(reset);
          setStatusMessage("已隐藏 AI 音质并自动切回最高非 AI 原生无损 (Hi-Res / SQ)");
          return;
        }
        setSettings(next);
        setStatusMessage(
          enabled
            ? "已显示 AI 增强音质（高清臻音 / 沉浸环绕声 / 全景声 / 杜比 / 母带）"
            : "已隐藏 AI 增强音质，默认优先最高非 AI 原生音质",
        );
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

  const handleAllowUnblockChange = (enabled: boolean) =>
    updateToggle(bitariaApi.setAllowUnblock(enabled), "已开启灰歌替换（命中将显著标注）", "已关闭灰歌替换", "切换灰歌替换", enabled);
  const handleScrobbleChange = (enabled: boolean) =>
    updateToggle(bitariaApi.setScrobbleEnabled(enabled), "已开启听歌打卡", "已关闭听歌打卡", "更新打卡设置", enabled);
  const handleCloseToTrayChange = (enabled: boolean) =>
    updateToggle(bitariaApi.setCloseToTray(enabled), "关闭窗口时将最小化到系统托盘", "关闭窗口时将直接退出", "更新托盘设置", enabled);
  const handleGlobalMediaKeysChange = (enabled: boolean) =>
    updateToggle(bitariaApi.setGlobalMediaKeysEnabled(enabled), "已启用全局媒体快捷键", "已禁用全局媒体快捷键", "更新快捷键设置", enabled);

  function handleCyclePlayMode(nextMode: PlayMode) {
    void bitariaApi
      .setPlayMode(nextMode)
      .then((next) => {
        setSettings(next);
        setQueue((prev) => ({ ...prev, play_mode: next.play_mode }));
      })
      .catch((err: unknown) => setStatusMessage(`切换播放模式失败: ${String(err)}`));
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
    progress,
    queue,
    settings,
    lyric,
    availableQualities,
    localTrackMap,
    likedIds,
    nowPlayingOpen,
    actions: {
      togglePlay: () => {
        if (progress.phase.state === "playing") {
          runTransport(bitariaApi.pausePlayback(), "暂停播放");
        } else if (progress.phase.state === "paused") {
          runTransport(bitariaApi.resumePlayback(), "恢复播放");
        } else if (queue.items.length > 0) {
          runTransport(bitariaApi.playQueueIndex(queue.current_index ?? 0), "开始播放");
        }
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
      toggleLike: handleToggleLike,
      openComments: (track) =>
        handleOpenComments({
          resourceType: track.is_podcast ? "podcast" : "track",
          resourceId: track.id,
          title: track.title,
        }),
      addToPlaylist: (track) => setModal({ mode: "add_track", tracks: [track] }),
      startIntelligence: handleStartIntelligenceFromTrack,
      openListenTogether: () => {
        setDrawerTab("together");
        setDrawerOpen(true);
      },
      openNowPlaying: () => setNowPlayingOpen(true),
      closeNowPlaying: () => setNowPlayingOpen(false),
    },
  };

  const isDiscoverSection = activeView === "recommend" || activeView === "toplists" || activeView === "podcast";
  const discoverTabs: Array<{ id: Exclude<NavView, "playlist_detail">; label: string }> = [
    { id: "recommend", label: "推荐歌单" },
    { id: "toplists", label: "官方排行榜" },
    { id: "podcast", label: "播客电台" },
  ];

  return (
    <BitAriaPluginProvider
      value={pluginContextValue}
      builtinSlotPlugins={BUILTIN_SLOT_PLUGINS}
      defaultSlotIds={DEFAULT_SLOT_IDS}
    >
      <div className="flex h-screen flex-col overflow-hidden bg-[var(--ba-bg-base)] text-[var(--ba-text-primary)]">
        <SignalPathBar
          phase={progress.phase}
          currentItem={progress.current_item}
          signalPath={progress.signal_path}
          statusMessage={statusMessage}
          onDismissStatus={() => setStatusMessage(null)}
          auth={auth}
          activeView={activeView}
          nowPlayingOpen={nowPlayingOpen}
          searchKeywords={searchKeywords}
          onSelectView={handleSelectView}
          onSearchKeywordsChange={setSearchKeywords}
          onSearchSubmit={handleTopSearchSubmit}
          onOpenSettings={() => handleSelectView("settings")}
        />

        <div className="relative flex min-h-0 flex-1 gap-3 overflow-hidden p-3">
          <div
            className="squircle-card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--ba-bg-elevated)]"
          >
            {isDiscoverSection && (
              <div
                className={
                  "flex shrink-0 items-center justify-between gap-2 " +
                  "border-b border-[var(--ba-border-subtle)] px-8 py-2.5"
                }
              >
                <div className="flex items-center gap-1.5">
                  {discoverTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleSelectView(tab.id)}
                      className={`rounded-full px-3.5 py-1 text-xs transition ${
                        activeView === tab.id
                          ? "bg-white/14 font-medium text-white"
                          : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                {statusMessage !== null && (
                  <div className="flex max-w-sm items-center gap-1.5 text-[11px] text-amber-300 2xl:hidden">
                    <span className="truncate">{statusMessage}</span>
                    <button type="button" onClick={() => setStatusMessage(null)} className="shrink-0">
                      <CloseIcon size={12} />
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeView === "home" ? (
              <HomeGalleryView
                auth={auth}
                playlists={userPlaylists}
                likedIds={likedIds}
                onToggleLike={handleToggleLike}
                onAddToPlaylist={(track) => setModal({ mode: "add_track", tracks: [track] })}
                onOpenComments={(track) =>
                  handleOpenComments({
                    resourceType: track.is_podcast ? "podcast" : "track",
                    resourceId: track.id,
                    title: track.title,
                  })
                }
                onEnqueueItem={handleEnqueueItem}
                onStartHeartbeat={() => void handleStartIntelligenceFromTrack()}
                onPlayTracks={handlePlayTracks}
                onNotice={setStatusMessage}
              />
            ) : activeView === "playlists" ? (
              <PlaylistsGalleryView
                auth={auth}
                playlists={userPlaylists}
                onSelectPlaylist={handleSelectPlaylist}
                onOpenRecent={() => handleSelectView("recent")}
                onCreatePlaylist={() => setModal({ mode: "create" })}
                onEditPlaylist={(playlist) => setModal({ mode: "edit", playlist })}
                onDeletePlaylist={(playlist) => setModal({ mode: "delete", playlist })}
              />
            ) : activeView === "downloads" ? (
              <DownloadsView
                onOpenCloud={() => handleSelectView("cloud")}
                onOpenLocal={() => handleSelectView("local")}
              />
            ) : activeView === "local" ? (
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
            ) : activeView === "settings" ? (
              <SettingsView
                settings={settings}
                auth={auth}
                localBusy={localBusy}
                onQualityChange={handleQualityChange}
                onShowAiQualitiesChange={handleShowAiQualitiesChange}
                onAllowUnblockChange={handleAllowUnblockChange}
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
                likedIds={likedIds}
                onToggleLike={handleToggleLike}
                onOpenComments={handleOpenComments}
                onPlayTracks={handlePlayTracks}
                onEnqueueItem={handleEnqueueItem}
                onAddToPlaylist={(track) => setModal({ mode: "add_track", tracks: [track] })}
                onEditPlaylist={(playlist) => setModal({ mode: "edit", playlist })}
                onDeletePlaylist={(playlist) => setModal({ mode: "delete", playlist })}
                onPlaylistMutated={() => refreshUserPlaylists(auth)}
                onNotice={setStatusMessage}
              />
            )}
          </div>

          <RightStagePanel
            ctx={pluginContextValue}
            drawerOpen={drawerOpen}
            drawerTab={drawerTab}
            desktopLyricsVisible={desktopLyricsVisible}
            onToggleDrawerTab={handleToggleDrawerTab}
            onToggleDesktopLyrics={() =>
              void bitariaApi
                .toggleDesktopLyrics()
                .then((st) => {
                  setDesktopLyricsVisible(st.visible);
                  setDesktopLyricsLocked(st.locked);
                })
                .catch((err: unknown) => setStatusMessage(`切换桌面歌词失败: ${String(err)}`))
            }
          />
        </div>

        {nowPlayingOpen && (
          <PluginSlot
            slot="nowPlaying"
            fallback={<VinylNowPlayingSkin ctx={pluginContextValue} />}
          />
        )}

        <RightOverlayDrawer
          open={drawerOpen}
          tab={drawerTab}
          auth={auth}
          progress={progress}
          queue={queue}
          playMode={settings.play_mode}
          localTrackMap={localTrackMap}
          commentTarget={commentTarget}
          onSelectTab={setDrawerTab}
          onClose={() => setDrawerOpen(false)}
          onPlayQueueIndex={(idx) => runTransport(bitariaApi.playQueueIndex(idx), "播放队列曲目")}
          onStop={() => runTransport(bitariaApi.stopPlayback(), "停止播放")}
          onNotice={setStatusMessage}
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
            if (activePlaylistId === id) {
              setPlaylistRefreshSeq((s) => s + 1);
            }
          }}
          onDeleted={(id) => {
            refreshUserPlaylists(auth);
            if (activePlaylistId === id) {
              handleSelectView("daily");
            }
          }}
          onTracksAdded={(playlistId) => {
            refreshUserPlaylists(auth);
            if (activePlaylistId === playlistId) {
              setPlaylistRefreshSeq((s) => s + 1);
            }
          }}
          onNotice={setStatusMessage}
        />

        <div className="min-[900px]:hidden">
          <TransportBar
            progress={progress}
            queue={queue}
            settings={settings}
            lyric={lyric}
            availableQualities={availableQualities}
            localTrackMap={localTrackMap}
            likedIds={likedIds}
            nowPlayingOpen={nowPlayingOpen}
            drawerOpen={drawerOpen}
            drawerTab={drawerTab}
            desktopLyricsVisible={desktopLyricsVisible}
            desktopLyricsLocked={desktopLyricsLocked}
            onToggleDesktopLyrics={() =>
              void bitariaApi.toggleDesktopLyrics().then((st) => {
                setDesktopLyricsVisible(st.visible);
                setDesktopLyricsLocked(st.locked);
              }).catch(() => {})
            }
            onUnlockDesktopLyrics={() =>
              void bitariaApi.setDesktopLyricsLocked(false).then((st) => {
                setDesktopLyricsVisible(st.visible);
                setDesktopLyricsLocked(st.locked);
              }).catch(() => {})
            }
            onToggleNowPlaying={() => setNowPlayingOpen((o) => !o)}
            onToggleDrawerTab={handleToggleDrawerTab}
            onToggleLike={handleToggleLike}
            onCyclePlayMode={handleCyclePlayMode}
            onPause={() => runTransport(bitariaApi.pausePlayback(), "暂停播放")}
            onResume={() => runTransport(bitariaApi.resumePlayback(), "恢复播放")}
            onStop={() => runTransport(bitariaApi.stopPlayback(), "停止播放")}
            onPrev={() => runTransport(bitariaApi.prevTrack(), "切换上一首")}
            onNext={() => runTransport(bitariaApi.nextTrack(), "切换下一首")}
            onSeek={(ms) => runTransport(bitariaApi.seekPlayback(ms), "跳转进度")}
            onQualityChange={handleQualityChange}
            onPlayQueueIndex={(idx) => runTransport(bitariaApi.playQueueIndex(idx), "播放队列曲目")}
          />
        </div>
      </div>
    </BitAriaPluginProvider>
  );
}
