import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Check,
  ChevronRight,
  Heart,
  ListMusic,
  Monitor,
  Music2,
  Pause,
  Play,
  Power,
  Repeat,
  Repeat1,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  Subtitles,
} from "lucide-react";
import { bitariaApi, subscribeCoreEvents } from "../api";
import type { PlayMode, PlayableItem, PlaybackProgressSnapshot } from "../types";

const MODE_ORDER: PlayMode[] = ["sequential", "repeat_all", "repeat_one", "shuffle"];

function modeLabel(mode: PlayMode): string {
  switch (mode) {
    case "sequential":
      return "顺序播放";
    case "repeat_all":
      return "列表循环";
    case "repeat_one":
      return "单曲循环";
    case "shuffle":
      return "随机播放";
  }
}

function ModeIcon({ mode }: { mode: PlayMode }) {
  switch (mode) {
    case "sequential":
      return <ListMusic className="h-4 w-4 text-zinc-400" />;
    case "repeat_all":
      return <Repeat className="h-4 w-4 text-zinc-400" />;
    case "repeat_one":
      return <Repeat1 className="h-4 w-4 text-zinc-400" />;
    case "shuffle":
      return <Shuffle className="h-4 w-4 text-zinc-400" />;
  }
}

function formatTrackLabel(item: PlayableItem | null): string {
  if (!item) return "BitAria · 暂无播放";
  if (item.source_type === "provider_track") {
    const artist = item.track.artists.join(" / ");
    return artist ? `${item.track.title} - ${artist}` : item.track.title;
  }
  return item.title?.trim() || item.path.split(/[\\/]/).pop() || "本地曲目";
}

export function TrayMenuWindow() {
  const [progress, setProgress] = useState<PlaybackProgressSnapshot | null>(null);
  const [playMode, setPlayMode] = useState<PlayMode>("sequential");
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [lyricsVisible, setLyricsVisible] = useState(false);

  const syncAll = useCallback(() => {
    void bitariaApi
      .getInitialState()
      .then((init) => {
        setProgress(init.progress);
        setPlayMode(init.settings.play_mode);
      })
      .catch(() => {});
    void bitariaApi
      .authStatus()
      .then((status) => {
        if (status.logged_in) {
          const uid = status.user_id !== null ? String(status.user_id) : null;
          return bitariaApi.likedIds(uid).then((ids) => setLikedIds(new Set(ids)));
        }
        return undefined;
      })
      .catch(() => {});
    void bitariaApi
      .getDesktopLyricsState()
      .then((st) => setLyricsVisible(st.visible))
      .catch(() => {});
  }, []);

  useEffect(() => {
    syncAll();
    const unlistenCorePromise = subscribeCoreEvents((evt) => {
      if (evt.event === "progress") {
        setProgress(evt.snapshot);
      } else if (evt.event === "settings_changed") {
        setPlayMode(evt.settings.play_mode);
      }
    });
    const unlistenOpenPromise = listen("bitaria://tray-menu-open", () => {
      syncAll();
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void bitariaApi.trayMenuHide();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      void unlistenCorePromise.then((fn) => fn());
      void unlistenOpenPromise.then((fn) => fn());
    };
  }, [syncAll]);

  const currentItem = progress?.current_item ?? null;
  const isPlaying =
    progress?.phase.state === "playing" || progress?.phase.state === "loading";
  const currentTrackId =
    currentItem?.source_type === "provider_track" ? currentItem.track.id : null;
  const isLiked = currentTrackId !== null && likedIds.has(currentTrackId);

  const handlePlayPause = () => {
    const req = isPlaying ? bitariaApi.pausePlayback() : bitariaApi.resumePlayback();
    void req.then(setProgress).catch(() => {});
  };

  const handleToggleLike = () => {
    if (!currentTrackId) return;
    const nextLike = !isLiked;
    void bitariaApi
      .trackLike(currentTrackId, nextLike)
      .then(() => {
        setLikedIds((prev) => {
          const next = new Set(prev);
          if (nextLike) next.add(currentTrackId);
          else next.delete(currentTrackId);
          return next;
        });
      })
      .catch(() => {});
  };

  const handleCycleMode = () => {
    const idx = MODE_ORDER.indexOf(playMode);
    const nextMode = MODE_ORDER[(idx + 1) % MODE_ORDER.length];
    setPlayMode(nextMode);
    void bitariaApi.setPlayMode(nextMode).catch(() => {});
  };

  const handleToggleLyrics = () => {
    void bitariaApi
      .toggleDesktopLyrics()
      .then((st) => {
        setLyricsVisible(st.visible);
        void bitariaApi.trayMenuHide();
      })
      .catch(() => {});
  };

  return (
    <div className="h-screen w-screen select-none p-1.5">
      <div
        className={
          "flex h-full w-full flex-col overflow-hidden rounded-xl border " +
          "border-white/12 bg-[#23242a]/96 text-zinc-200 shadow-2xl"
        }
      >
        <button
          type="button"
          onClick={() => void bitariaApi.trayMenuShowMain()}
          title={formatTrackLabel(currentItem)}
          className={
            "flex cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-left " +
            "text-xs transition hover:bg-white/[0.06]"
          }
        >
          <Music2 className="h-4 w-4 shrink-0 text-zinc-400" />
          <span className="min-w-0 flex-1 truncate text-zinc-100">
            {formatTrackLabel(currentItem)}
          </span>
        </button>

        <div className="mx-3 h-px bg-white/[0.08]" />

        <div className="grid grid-cols-4 items-center px-2.5 py-2">
          <button
            type="button"
            onClick={() => void bitariaApi.prevTrack().then(setProgress).catch(() => {})}
            title="上一首"
            className={
              "flex h-9 cursor-pointer items-center justify-center rounded-lg " +
              "text-zinc-300 transition hover:bg-white/[0.08] hover:text-white"
            }
          >
            <SkipBack className="h-4 w-4 fill-current" />
          </button>
          <button
            type="button"
            onClick={handlePlayPause}
            title={isPlaying ? "暂停" : "播放"}
            className={
              "flex h-9 cursor-pointer items-center justify-center rounded-lg " +
              "text-zinc-100 transition hover:bg-white/[0.08] hover:text-white"
            }
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 fill-current" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void bitariaApi.nextTrack().then(setProgress).catch(() => {})}
            title="下一首"
            className={
              "flex h-9 cursor-pointer items-center justify-center rounded-lg " +
              "text-zinc-300 transition hover:bg-white/[0.08] hover:text-white"
            }
          >
            <SkipForward className="h-4 w-4 fill-current" />
          </button>
          <button
            type="button"
            disabled={!currentTrackId}
            onClick={handleToggleLike}
            title={isLiked ? "取消喜欢" : "喜欢"}
            className={
              "flex h-9 cursor-pointer items-center justify-center rounded-lg " +
              "transition hover:bg-white/[0.08] disabled:cursor-default disabled:opacity-35 " +
              (isLiked ? "text-rose-500" : "text-zinc-400 hover:text-rose-400")
            }
          >
            <Heart className={`h-4 w-4 ${isLiked ? "fill-current" : ""}`} />
          </button>
        </div>

        <div className="mx-3 h-px bg-white/[0.08]" />

        <div className="flex flex-1 flex-col justify-between py-1 text-xs">
          <button
            type="button"
            onClick={handleCycleMode}
            title="点击切换播放模式"
            className="flex cursor-pointer items-center justify-between px-3.5 py-2 transition hover:bg-white/[0.07]"
          >
            <span className="flex items-center gap-2.5">
              <ModeIcon mode={playMode} />
              <span>{modeLabel(playMode)}</span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
          </button>

          <button
            type="button"
            onClick={() => void bitariaApi.trayMenuShowMain()}
            className="flex cursor-pointer items-center gap-2.5 px-3.5 py-2 transition hover:bg-white/[0.07]"
          >
            <Monitor className="h-4 w-4 text-zinc-400" />
            <span>显示主窗口</span>
          </button>

          <button
            type="button"
            onClick={handleToggleLyrics}
            className="flex cursor-pointer items-center justify-between px-3.5 py-2 transition hover:bg-white/[0.07]"
          >
            <span className="flex items-center gap-2.5">
              <Subtitles className="h-4 w-4 text-zinc-400" />
              <span>{lyricsVisible ? "关闭桌面歌词" : "打开桌面歌词"}</span>
            </span>
            {lyricsVisible && <Check className="h-3.5 w-3.5 text-emerald-400" />}
          </button>

          <div className="mx-3 my-0.5 h-px bg-white/[0.08]" />

          <button
            type="button"
            onClick={() => void bitariaApi.trayMenuOpenSettings()}
            className="flex cursor-pointer items-center gap-2.5 px-3.5 py-2 transition hover:bg-white/[0.07]"
          >
            <Settings className="h-4 w-4 text-zinc-400" />
            <span>设置</span>
          </button>

          <button
            type="button"
            onClick={() => void bitariaApi.trayMenuQuit()}
            className={
              "flex cursor-pointer items-center gap-2.5 px-3.5 py-2 text-zinc-300 " +
              "transition hover:bg-rose-500/15 hover:text-rose-300"
            }
          >
            <Power className="h-4 w-4 text-zinc-400" />
            <span>退出</span>
          </button>
        </div>
      </div>
    </div>
  );
}
