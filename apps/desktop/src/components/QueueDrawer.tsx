import { useRef } from "react";
import type { LocalTrackEntry, PlayMode, PlayableItem, QueueSnapshot } from "../types";
import { formatDurationMs, formatSampleRate } from "../utils/format";
import { MusicNoteIcon, PlayIcon, StopIcon } from "./Icons";

interface QueueDrawerProps {
  queue: QueueSnapshot;
  playMode: PlayMode;
  localTrackMap: Map<string, LocalTrackEntry>;
  onPlayQueueIndex: (index: number) => void;
  onStop: () => void;
}

function playModeName(mode: PlayMode): string {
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

function resolveQueueItemMeta(
  item: PlayableItem,
  localTrackMap: Map<string, LocalTrackEntry>,
): {
  title: string;
  subtitle: string;
  coverUrl: string | null;
  durationMs: number | null;
  badge: string;
} {
  if (item.source_type === "local_file") {
    const matched = localTrackMap.get(item.path);
    if (matched !== undefined) {
      const artists = matched.artists.join(" / ") || "未知艺人";
      const rate = matched.sample_rate_hz !== null ? ` · ${formatSampleRate(matched.sample_rate_hz)}` : "";
      return {
        title: matched.title,
        subtitle: `${artists} — ${matched.album}${rate}`,
        coverUrl: null,
        durationMs: matched.duration_ms,
        badge: matched.format.toUpperCase(),
      };
    }
    const fallbackName = item.title ?? item.path.split(/[\\/]/).pop() ?? item.path;
    return {
      title: fallbackName,
      subtitle: item.path,
      coverUrl: null,
      durationMs: null,
      badge: "LOCAL",
    };
  }
  const t = item.track;
  return {
    title: t.title,
    subtitle: `${t.artists.join(" / ") || "未知艺人"} — ${t.album || "未知专辑"}`,
    coverUrl: t.cover_url,
    durationMs: t.duration_ms,
    badge: t.is_cloud ? "云盘" : t.is_podcast ? "播客" : "在线",
  };
}

export function QueueDrawer({
  queue,
  playMode,
  localTrackMap,
  onPlayQueueIndex,
  onStop,
}: QueueDrawerProps) {
  const activeItemRef = useRef<HTMLButtonElement | null>(null);

  function scrollToActive() {
    activeItemRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-white/8 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="tabular-nums font-medium text-zinc-200">
            共 {queue.items.length} 首
          </span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
            {playModeName(playMode)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {queue.current_index !== null && (
            <button
              type="button"
              onClick={scrollToActive}
              className="rounded border border-white/10 px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/5"
            >
              定位当前
            </button>
          )}
          {queue.items.length > 0 && (
            <button
              type="button"
              onClick={onStop}
              className={
                "flex items-center gap-1 rounded border border-white/10 px-2 py-1 " +
                "text-[11px] text-zinc-300 hover:bg-white/5"
              }
            >
              <StopIcon size={11} />
              <span>停止</span>
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {queue.items.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-xs text-zinc-500">
            当前播放队列为空，请从曲库或本地音乐选择曲目起播
          </div>
        ) : (
          <div className="space-y-1">
            {queue.items.map((item, idx) => {
              const isCurrent = queue.current_index === idx;
              const meta = resolveQueueItemMeta(item, localTrackMap);
              return (
                <button
                  key={`${idx}-${meta.title}`}
                  ref={isCurrent ? activeItemRef : null}
                  type="button"
                  onClick={() => onPlayQueueIndex(idx)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                    isCurrent
                      ? "bg-sky-500/15 ring-1 ring-sky-500/30"
                      : "hover:bg-white/5"
                  }`}
                >
                  <span
                    className={
                      "w-5 shrink-0 text-center tabular-nums font-mono text-[11px] " +
                      "text-zinc-500"
                    }
                  >
                    {isCurrent ? (
                      <PlayIcon size={12} className="mx-auto text-sky-400" />
                    ) : (
                      idx + 1
                    )}
                  </span>

                  {meta.coverUrl ? (
                    <img
                      src={meta.coverUrl}
                      alt=""
                      className="h-9 w-9 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <div
                      className={
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded " +
                        "bg-zinc-800 text-zinc-500"
                      }
                    >
                      <MusicNoteIcon size={14} />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div
                      className={`truncate font-medium ${
                        isCurrent ? "text-sky-300" : "text-zinc-100"
                      }`}
                    >
                      {meta.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <span className="shrink-0 rounded bg-zinc-800 px-1 py-0.5 text-[9px] text-zinc-400">
                        {meta.badge}
                      </span>
                      <span className="truncate">{meta.subtitle}</span>
                    </div>
                  </div>

                  <span className="shrink-0 tabular-nums font-mono text-[11px] text-zinc-500">
                    {formatDurationMs(meta.durationMs)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
