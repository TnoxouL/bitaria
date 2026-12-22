import { useCallback, useEffect, useState } from "react";
import { bitariaApi, subscribeCoreEvents } from "./api";
import { AuthPanel } from "./components/AuthPanel";
import { CommentsPanel, type CommentTarget } from "./components/CommentsPanel";
import { LibraryPanel } from "./components/LibraryPanel";
import { SignalPathBar } from "./components/SignalPathBar";
import { TransportBar } from "./components/TransportBar";
import type {
  AudioQualityTier,
  AuthSessionStatus,
  LyricBundle,
  PlayableItem,
  PlaybackProgressSnapshot,
  PlaybackSettings,
  QueueSnapshot,
  TrackQualityOption,
  TrackSummary,
} from "./types";

const EMPTY_PROGRESS: PlaybackProgressSnapshot = {
  phase: { state: "idle" },
  current_item: null,
  position_ms: 0,
  duration_ms: null,
  queue_index: null,
  queue_len: 0,
  signal_path: {
    requested_quality: null,
    source_origin: { kind: "official_original" },
    authoritative_format: null,
    hardware_sample_rate_hz: null,
    output_route: { kind: "windows_shared_fallback" },
    host_state: "offline_shared_fallback",
    external_host_connected: false,
    stream_generation: 0,
  },
};

const DEFAULT_SETTINGS: PlaybackSettings = {
  quality_tier: "hires",
  allow_unblock: false,
  scrobble_enabled: false,
};

export function App() {
  const [progress, setProgress] = useState<PlaybackProgressSnapshot>(EMPTY_PROGRESS);
  const [queue, setQueue] = useState<QueueSnapshot>({ items: [], current_index: null });
  const [settings, setSettings] = useState<PlaybackSettings>(DEFAULT_SETTINGS);
  const [auth, setAuth] = useState<AuthSessionStatus | null>(null);
  const [lyric, setLyric] = useState<LyricBundle | null>(null);
  const [availableQualities, setAvailableQualities] = useState<TrackQualityOption[] | null>(null);
  const [showAiQualities, setShowAiQualities] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("bitaria.show_ai_qualities") === "true";
    } catch {
      return false;
    }
  });
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const [asideTab, setAsideTab] = useState<"lyric" | "comments">("lyric");
  const [commentTarget, setCommentTarget] = useState<CommentTarget | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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

  const loadLyricForItem = useCallback((item: PlayableItem | null) => {
    if (item === null || item.source_type !== "provider_track") {
      setLyric(null);
      setAvailableQualities(null);
      return;
    }
    setCommentTarget({
      resourceType: item.track.is_podcast ? "podcast" : "track",
      resourceId: item.track.id,
      title: item.track.title,
    });
    void bitariaApi
      .getLyric(item.track.id, item.track.is_cloud)
      .then(setLyric)
      .catch(() => setLyric(null));
    void bitariaApi
      .getTrackQualities(item.track.id)
      .then((opts) => setAvailableQualities(opts.length > 0 ? opts : null))
      .catch(() => setAvailableQualities(null));
  }, []);

  useEffect(() => {
    void bitariaApi
      .getInitialState()
      .then((init) => {
        setProgress(init.progress);
        setQueue(init.queue);
        setSettings(init.settings);
      })
      .catch((err: unknown) => setStatusMessage(`初始化失败: ${String(err)}`));

    void bitariaApi
      .authStatus()
      .then((status) => {
        setAuth(status);
        refreshLikedIds(status);
      })
      .catch(() => setAuth(null));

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
  }, [loadLyricForItem, refreshLikedIds]);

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
    setAsideTab("comments");
  }

  function handlePlayTracks(tracks: TrackSummary[], startIndex: number) {
    const items: PlayableItem[] = tracks.map((track) => ({
      source_type: "provider_track",
      track,
    }));
    setQueue({ items, current_index: startIndex });
    setStatusMessage(null);
    void bitariaApi
      .replaceQueueAndPlay(items, startIndex)
      .then((snap) => {
        setProgress(snap);
        loadLyricForItem(items[startIndex] ?? null);
      })
      .catch((err: unknown) => setStatusMessage(`起播失败: ${String(err)}`));
  }

  function handlePlayLocalFile(path: string) {
    setStatusMessage(null);
    void bitariaApi
      .playLocalFile(path)
      .then((snap) => {
        setProgress(snap);
        setQueue({
          items: [{ source_type: "local_file", path, title: null }],
          current_index: 0,
        });
        setLyric(null);
        setAvailableQualities(null);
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

  function handleAllowUnblockChange(enabled: boolean) {
    void bitariaApi
      .setAllowUnblock(enabled)
      .then((next) => {
        setSettings(next);
        setStatusMessage(enabled ? "已开启可选灰歌替换（命中将显著标注）" : "已关闭灰歌替换");
      })
      .catch((err: unknown) => setStatusMessage(`切换灰歌替换失败: ${String(err)}`));
  }

  function handleShowAiQualitiesChange(enabled: boolean) {
    setShowAiQualities(enabled);
    try {
      window.localStorage.setItem("bitaria.show_ai_qualities", String(enabled));
    } catch {
      void 0;
    }
    setStatusMessage(
      enabled
        ? "已显示 AI 增强音质（高清臻音 / 沉浸环绕声 / 全景声 / 杜比）"
        : "已隐藏 AI 增强音质，仅显示纯净音质档位",
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <SignalPathBar
        phase={progress.phase}
        signalPath={progress.signal_path}
        statusMessage={statusMessage}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex w-80 shrink-0 flex-col overflow-hidden border-r border-zinc-800 bg-zinc-950">
          <AuthPanel
            auth={auth}
            onAuthUpdated={(next) => {
              setAuth(next);
              refreshLikedIds(next);
            }}
            onNotice={setStatusMessage}
          />
          <div className="flex gap-1 border-b border-zinc-800 px-3 py-1.5 text-xs">
            <button
              type="button"
              onClick={() => setAsideTab("lyric")}
              className={`rounded px-2 py-0.5 ${
                asideTab === "lyric"
                  ? "bg-sky-700 font-medium text-white"
                  : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800"
              }`}
            >
              歌词预览
            </button>
            <button
              type="button"
              onClick={() => setAsideTab("comments")}
              className={`rounded px-2 py-0.5 ${
                asideTab === "comments"
                  ? "bg-sky-700 font-medium text-white"
                  : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800"
              }`}
            >
              评论区
            </button>
          </div>
          <section className="flex min-h-0 flex-1 flex-col gap-1.5 p-3 text-xs text-zinc-400">
            {asideTab === "lyric" ? (
              lyric !== null && lyric.original_lrc.trim() !== "" ? (
                <pre
                  className={
                    "min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded " +
                    "bg-zinc-900 p-2 font-sans text-[11px] leading-relaxed text-zinc-300"
                  }
                >
                  {lyric.original_lrc}
                  {lyric.translated_lrc !== null ? `\n\n--- 翻译 ---\n${lyric.translated_lrc}` : ""}
                </pre>
              ) : (
                <div className="rounded bg-zinc-900/60 p-2 text-zinc-500">
                  播放网易云曲目时自动加载双语/逐字歌词
                </div>
              )
            ) : (
              <CommentsPanel target={commentTarget} onNotice={setStatusMessage} />
            )}
          </section>
        </aside>

        <LibraryPanel
          likedIds={likedIds}
          onToggleLike={handleToggleLike}
          onOpenComments={handleOpenComments}
          onPlayTracks={handlePlayTracks}
          onPlayLocalFile={handlePlayLocalFile}
          onEnqueueItem={handleEnqueueItem}
          onNotice={setStatusMessage}
        />
      </div>

      <TransportBar
        progress={progress}
        queue={queue}
        settings={settings}
        lyric={lyric}
        availableQualities={availableQualities}
        showAiQualities={showAiQualities}
        onShowAiQualitiesChange={handleShowAiQualitiesChange}
        onPause={() => void bitariaApi.pausePlayback().then(setProgress)}
        onResume={() => void bitariaApi.resumePlayback().then(setProgress)}
        onStop={() => void bitariaApi.stopPlayback().then(setProgress)}
        onPrev={() => void bitariaApi.prevTrack().then(setProgress)}
        onNext={() => void bitariaApi.nextTrack().then(setProgress)}
        onSeek={(ms) => void bitariaApi.seekPlayback(ms).then(setProgress)}
        onQualityChange={handleQualityChange}
        onAllowUnblockChange={handleAllowUnblockChange}
        onPlayQueueIndex={(idx) => void bitariaApi.playQueueIndex(idx).then(setProgress)}
      />
    </div>
  );
}
