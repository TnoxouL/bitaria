import { CloseIcon, CommentIcon, QueueIcon } from "../components/Icons";
import { CommentsPanel, type CommentTarget } from "../components/CommentsPanel";
import { ListenTogetherPanel } from "../components/ListenTogetherPanel";
import { QueueDrawer } from "../components/QueueDrawer";
import type {
  AuthSessionStatus,
  LocalTrackEntry,
  PlayMode,
  PlaybackProgressSnapshot,
  QueueSnapshot,
} from "../types";

interface RightOverlayDrawerProps {
  open: boolean;
  tab: "queue" | "comments" | "together";
  auth: AuthSessionStatus | null;
  progress: PlaybackProgressSnapshot;
  queue: QueueSnapshot;
  playMode: PlayMode;
  localTrackMap: Map<string, LocalTrackEntry>;
  commentTarget: CommentTarget | null;
  onSelectTab: (tab: "queue" | "comments" | "together") => void;
  onClose: () => void;
  onPlayQueueIndex: (idx: number) => void;
  onStop: () => void;
  onNotice: (msg: string) => void;
}

export function RightOverlayDrawer({
  open,
  tab,
  auth,
  progress,
  queue,
  playMode,
  localTrackMap,
  commentTarget,
  onSelectTab,
  onClose,
  onPlayQueueIndex,
  onStop,
  onNotice,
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
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/8 px-3">
        <div className="flex gap-1 rounded-lg border border-white/8 bg-zinc-900/70 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => onSelectTab("queue")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1 transition ${
              tab === "queue" ? "bg-sky-600 font-medium text-white" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <QueueIcon size={13} />
            <span>播放队列 ({queue.items.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectTab("comments")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1 transition ${
              tab === "comments" ? "bg-sky-600 font-medium text-white" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <CommentIcon size={13} />
            <span>评论区</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectTab("together")}
            className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1 transition ${
              tab === "together" ? "bg-rose-600 font-medium text-white" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <span>一起听</span>
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="关闭抽屉"
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
        >
          <CloseIcon size={15} />
        </button>
      </div>

      {tab === "queue" ? (
        <QueueDrawer
          queue={queue}
          playMode={playMode}
          localTrackMap={localTrackMap}
          onPlayQueueIndex={onPlayQueueIndex}
          onStop={onStop}
        />
      ) : tab === "comments" ? (
        <CommentsPanel target={commentTarget} onNotice={onNotice} />
      ) : (
        <ListenTogetherPanel auth={auth} progress={progress} queue={queue} onNotice={onNotice} />
      )}
    </aside>
  );
}
