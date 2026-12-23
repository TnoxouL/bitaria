import { useEffect, useRef } from "react";
import { Copy, Disc3, Heart, HeartPulse, ListPlus, MessageSquare, Play, Plus } from "lucide-react";
import { formatProviderLabel } from "../utils/providerBadges";
import type { TrackSummary } from "../types";

export interface TrackContextMenuState {
  x: number;
  y: number;
  track: TrackSummary;
  alternates?: TrackSummary[];
  onPlay: () => void;
  onPlayAlternate?: (alt: TrackSummary) => void;
}

interface TrackContextMenuProps {
  menu: TrackContextMenuState | null;
  liked: boolean;
  onClose: () => void;
  onToggleLike: (track: TrackSummary) => void;
  onEnqueue: (track: TrackSummary) => void;
  onAddToPlaylist: (track: TrackSummary) => void;
  onOpenComments: (track: TrackSummary) => void;
  onStartHeartbeat: (track: TrackSummary) => void;
  onNotice: (msg: string) => void;
}

export function TrackContextMenu({
  menu,
  liked,
  onClose,
  onToggleLike,
  onEnqueue,
  onAddToPlaylist,
  onOpenComments,
  onStartHeartbeat,
  onNotice,
}: TrackContextMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (menu === null) return undefined;
    const onDown = (e: MouseEvent) => {
      if (ref.current !== null && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu, onClose]);

  if (menu === null) return null;

  const menuW = 224;
  const menuH = 296;
  const left = Math.min(menu.x, Math.max(8, window.innerWidth - menuW - 8));
  const top = Math.min(menu.y, Math.max(8, window.innerHeight - menuH - 8));

  const items = [
    {
      label: "立即播放",
      icon: Play,
      action: () => menu.onPlay(),
    },
    {
      label: "加入播放队列",
      icon: Plus,
      action: () => onEnqueue(menu.track),
    },
    {
      label: liked ? "取消红心喜欢" : "红心喜欢",
      icon: Heart,
      action: () => onToggleLike(menu.track),
    },
    {
      label: "以此曲开启心动模式",
      icon: HeartPulse,
      action: () => onStartHeartbeat(menu.track),
    },
    {
      label: "收藏到歌单",
      icon: ListPlus,
      action: () => onAddToPlaylist(menu.track),
    },
    {
      label: "查看歌曲评论",
      icon: MessageSquare,
      action: () => onOpenComments(menu.track),
    },
    {
      label: "复制歌名与歌手",
      icon: Copy,
      action: () => {
        const text = `${menu.track.title} - ${menu.track.artists.join(" / ")}`;
        void navigator.clipboard?.writeText(text).then(() => onNotice(`已复制：${text}`)).catch(() => {});
      },
    },
  ];

  return (
    <div
      ref={ref}
      style={{ left, top }}
      className="liquid-glass fixed z-[60] w-56 rounded-2xl p-1.5 text-xs text-zinc-100"
    >
      <div className="mb-1 border-b border-white/[0.08] px-3 py-2">
        <div className="truncate font-semibold text-white">{menu.track.title}</div>
        <div className="mt-0.5 truncate text-[11px] text-zinc-400">
          {menu.track.artists.join(" / ")}
        </div>
      </div>
      <div className="space-y-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                item.action();
                onClose();
              }}
              className={
                "ba-btn flex w-full items-center gap-2.5 rounded-xl px-3 py-2 " +
                "text-left text-zinc-200 hover:bg-white/[0.1] hover:text-white"
              }
            >
              <Icon className="h-3.5 w-3.5 text-zinc-400" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
      {menu.alternates && menu.alternates.length > 0 && menu.onPlayAlternate && (
        <div className="mt-1 border-t border-white/[0.08] pt-1">
          <div className="px-3 py-1 text-[10px] font-medium text-zinc-500">
            切换音源版本 ({menu.alternates.length + 1})
          </div>
          {menu.alternates.map((alt) => (
            <button
              key={`${alt.provider_id}:${alt.id}`}
              type="button"
              onClick={() => {
                menu.onPlayAlternate?.(alt);
                onClose();
              }}
              className={
                "ba-btn flex w-full items-center justify-between gap-2 rounded-xl px-3 py-1.5 " +
                "text-left text-zinc-200 hover:bg-white/[0.1] hover:text-white"
              }
            >
              <span className="flex items-center gap-2 truncate">
                <Disc3 className="h-3 w-3 shrink-0 text-sky-400" />
                <span className="truncate">{formatProviderLabel(alt.provider_id)}</span>
              </span>
              <span className="shrink-0 text-[10px] text-zinc-400">切换播放</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
