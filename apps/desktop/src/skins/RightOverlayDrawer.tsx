import { CloseIcon, QueueIcon } from "../components/Icons";
import { QueueDrawer } from "../components/QueueDrawer";
import type { LocalTrackEntry, PlayMode, QueueSnapshot } from "../types";

interface RightOverlayDrawerProps {
  open: boolean;
  queue: QueueSnapshot;
  playMode: PlayMode;
  localTrackMap: Map<string, LocalTrackEntry>;
  onClose: () => void;
  onPlayQueueIndex: (idx: number) => void;
  onStop: () => void;
}

export function RightOverlayDrawer({
  open,
  queue,
  playMode,
  localTrackMap,
  onClose,
  onPlayQueueIndex,
  onStop,
}: RightOverlayDrawerProps) {
  if (!open) {
    return null;
  }

  return (
    <aside
      className={
        "fixed bottom-0 right-0 top-14 z-40 flex w-96 max-w-full flex-col " +
        "border-l border-white/10 bg-[#0d0d12]/95 shadow-2xl shadow-black/80 backdrop-blur-xl"
      }
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/8 px-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <QueueIcon size={14} className="text-sky-400" />
          <span>当前播放队列 ({queue.items.length})</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="关闭播放队列"
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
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
  );
}
