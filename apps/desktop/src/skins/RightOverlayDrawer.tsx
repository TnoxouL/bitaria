import { useEffect, useState } from "react";
import { CloseIcon, QueueIcon } from "../components/Icons";
import { QueueDrawer } from "../components/QueueDrawer";
import { usePluginManager } from "../plugins/registry";
import type { LocalTrackEntry, PlayMode, QueueSnapshot } from "../types";

interface RightOverlayDrawerProps {
  open: boolean;
  fullHeight?: boolean;
  queue: QueueSnapshot;
  playMode: PlayMode;
  localTrackMap: Map<string, LocalTrackEntry>;
  onClose: () => void;
  onPlayQueueIndex: (idx: number) => void;
  onStop: () => void;
}

export function RightOverlayDrawer({
  open,
  fullHeight = false,
  queue,
  playMode,
  localTrackMap,
  onClose,
  onPlayQueueIndex,
  onStop,
}: RightOverlayDrawerProps) {
  const [mounted, setMounted] = useState(open);
  const [exiting, setExiting] = useState(false);
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";

  useEffect(() => {
    if (open) {
      setMounted(true);
      setExiting(false);
      return undefined;
    }
    if (!mounted) return undefined;
    setExiting(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setExiting(false);
    }, 190);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  if (!mounted) {
    return null;
  }

  return (
    <>
      <div
        onClick={onClose}
        className={
          `fixed inset-0 ${fullHeight ? "top-0" : "top-14"} z-[60] bg-black/25 backdrop-blur-[2px] ` +
          `${exiting ? "ba-backdrop-exit" : "ba-backdrop-enter"}`
        }
      />
      <aside
        className={
          `fixed bottom-0 right-0 ${fullHeight ? "top-0" : "top-14"} z-[65] flex w-96 max-w-full flex-col ` +
          "shadow-2xl backdrop-blur-xl " +
          (exiting ? "ba-drawer-exit " : "ba-drawer-enter ") +
          (isLight
            ? "border-l border-black/10 bg-white/95 text-zinc-900 shadow-black/15"
            : "border-l border-white/10 bg-[#0d0d12]/95 text-white shadow-black/80")
        }
      >
        <div
          className={`flex h-12 shrink-0 items-center justify-between border-b px-4 ${
            isLight ? "border-black/8" : "border-white/8"
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-semibold">
            <QueueIcon size={14} className="text-sky-400" />
            <span>当前播放队列 ({queue.items.length})</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="关闭播放队列"
            className={`ba-btn cursor-pointer rounded-full p-1.5 ${
              isLight
                ? "text-zinc-500 hover:bg-black/8 hover:text-zinc-900"
                : "text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            }`}
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <QueueDrawer
          queue={queue}
          playMode={playMode}
          localTrackMap={localTrackMap}
          onPlayQueueIndex={onPlayQueueIndex}
          onStop={onStop}
        />
      </aside>
    </>
  );
}
