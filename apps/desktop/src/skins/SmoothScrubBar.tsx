import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useChorusSegments, type ChorusSegment } from "../hooks/useTrackChorus";
import { formatDurationMs } from "../utils/format";

interface SmoothScrubBarProps {
  positionMs: number;
  durationMs: number;
  bufferedPct?: number;
  isLoading?: boolean;
  accent?: "theme" | "amber" | "white";
  chorusSegments?: ChorusSegment[];
  onSeek: (ms: number) => void;
}

export function SmoothScrubBar({
  positionMs,
  durationMs,
  bufferedPct = 0,
  isLoading = false,
  accent = "theme",
  chorusSegments,
  onSeek,
}: SmoothScrubBarProps) {
  const ctxChorus = useChorusSegments();
  const activeChorus = chorusSegments ?? ctxChorus;
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [draggingMs, setDraggingMs] = useState<number | null>(null);
  const [pendingSeekMs, setPendingSeekMs] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number | null>(null);
  const pendingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (pendingSeekMs === null) return;
    if (Math.abs(positionMs - pendingSeekMs) <= 2000 && !isLoading) {
      setPendingSeekMs(null);
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
    }
  }, [positionMs, pendingSeekMs, isLoading]);

  useEffect(() => {
    return () => {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
      }
    };
  }, []);

  const safeDuration = Math.max(0, durationMs);
  const effectiveMs = draggingMs ?? pendingSeekMs ?? positionMs;
  const pct = safeDuration > 0 ? Math.min(100, Math.max(0, (effectiveMs / safeDuration) * 100)) : 0;
  const clampedBuffered = Math.min(100, Math.max(pct, bufferedPct));
  const seekingOrLoading = pendingSeekMs !== null || isLoading;

  function calcMsFromClientX(clientX: number): number {
    const el = trackRef.current;
    if (el === null || safeDuration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    return Math.round(ratio * safeDuration);
  }

  function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
    if (safeDuration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingMs(calcMsFromClientX(e.clientX));
  }

  function handlePointerMove(e: PointerEvent<HTMLDivElement>) {
    const el = trackRef.current;
    if (el !== null) {
      const rect = el.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
      setHoverPct(ratio * 100);
    }
    if (draggingMs !== null) {
      setDraggingMs(calcMsFromClientX(e.clientX));
    }
  }

  function handlePointerUp(e: PointerEvent<HTMLDivElement>) {
    if (draggingMs === null) return;
    const finalMs = calcMsFromClientX(e.clientX);
    setDraggingMs(null);
    setPendingSeekMs(finalMs);
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current);
    }
    pendingTimerRef.current = window.setTimeout(() => {
      setPendingSeekMs(null);
      pendingTimerRef.current = null;
    }, 3500);
    onSeek(finalMs);
  }

  const fillClass =
    accent === "amber"
      ? "bg-gradient-to-r from-amber-300 to-amber-200 shadow-[0_0_10px_rgba(252,211,77,0.45)]"
      : accent === "white"
        ? "bg-white shadow-[0_0_10px_rgba(255,255,255,0.45)]"
        : "bg-[var(--ba-accent)] shadow-[0_0_10px_rgba(56,189,248,0.35)]";

  const thumbClass =
    accent === "amber"
      ? "bg-amber-100 ring-amber-300/60"
      : accent === "white"
        ? "bg-white ring-white/50"
        : "bg-white ring-[var(--ba-accent)]/50";

  return (
    <div className="flex w-full items-center gap-3 select-none">
      <span className="w-10 text-right font-mono text-[11px] tabular-nums text-zinc-400">
        {formatDurationMs(effectiveMs)}
      </span>

      <div
        ref={trackRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => setHoverPct(null)}
        className={`group relative flex h-5 flex-1 items-center ${
          safeDuration > 0 ? "cursor-pointer" : "cursor-default opacity-50"
        }`}
      >
        <div
          className={
            "ba-scrub-track relative h-[4px] w-full overflow-hidden rounded-full " +
            "transition-[height] duration-300 [transition-timing-function:var(--ba-ease-s)] " +
            "group-hover:h-[6px]"
          }
        >
          {safeDuration > 0 && clampedBuffered > 0 && (
            <div
              className={
                "pointer-events-none absolute inset-y-0 left-0 rounded-full bg-white/20 " +
                "transition-[width] duration-500 [transition-timing-function:var(--ba-ease-s)]"
              }
              style={{ width: `${clampedBuffered}%` }}
            />
          )}

          {hoverPct !== null && safeDuration > 0 && (
            <div
              className="pointer-events-none absolute inset-y-0 left-0 bg-white/14 transition-opacity duration-200"
              style={{ width: `${hoverPct}%` }}
            />
          )}

          {safeDuration > 0 &&
            activeChorus.map((seg, idx) => {
              const leftPct = Math.min(99, Math.max(0, (seg.start_ms / safeDuration) * 100));
              const endPct = Math.min(100, Math.max(leftPct, (seg.end_ms / safeDuration) * 100));
              const widthPct = Math.max(1, endPct - leftPct);
              return (
                <div
                  key={`chorus-range-${idx}-${seg.start_ms}`}
                  className="pointer-events-none absolute inset-y-0 rounded-full bg-amber-300/35"
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                />
              );
            })}

          <div
            className={`absolute inset-y-0 left-0 overflow-hidden rounded-full ${fillClass} ${
              draggingMs === null && pendingSeekMs === null
                ? "transition-[width] duration-200 [transition-timing-function:var(--ba-ease-s)]"
                : ""
            }`}
            style={{ width: `${pct}%` }}
          >
            {seekingOrLoading && <div className="ba-scrub-shimmer absolute inset-0" />}
          </div>
        </div>

        {safeDuration > 0 &&
          activeChorus.map((seg, idx) => {
            const leftPct = Math.min(98.5, Math.max(1.5, (seg.start_ms / safeDuration) * 100));
            return (
              <button
                key={`chorus-dot-${idx}-${seg.start_ms}`}
                type="button"
                title={`副歌高潮 ${formatDurationMs(seg.start_ms)} · 点击直达`}
                aria-label={`跳转到副歌高潮 ${formatDurationMs(seg.start_ms)}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  setDraggingMs(null);
                  setPendingSeekMs(seg.start_ms);
                  if (pendingTimerRef.current !== null) {
                    window.clearTimeout(pendingTimerRef.current);
                  }
                  pendingTimerRef.current = window.setTimeout(() => {
                    setPendingSeekMs(null);
                    pendingTimerRef.current = null;
                  }, 3500);
                  onSeek(seg.start_ms);
                }}
                style={{ left: `${leftPct}%` }}
                className={
                  "absolute top-1/2 z-10 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 " +
                  "rounded-full bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.85)] " +
                  "ring-2 ring-zinc-950/70 transition-transform duration-200 " +
                  "hover:scale-150 hover:bg-amber-200"
                }
              />
            );
          })}

        <span
          style={{ left: `${pct}%` }}
          className={
            "pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 " +
            "transition-transform duration-300 [transition-timing-function:var(--ba-ease-s)] " +
            (seekingOrLoading
              ? "flex h-4 w-4 items-center justify-center rounded-full bg-zinc-950/85 ring-1 ring-white/25"
              : `h-3 w-3 rounded-full ring-2 shadow-md ${thumbClass} ` +
                (draggingMs !== null
                  ? "scale-125 opacity-100"
                  : "scale-80 opacity-90 group-hover:scale-110 group-hover:opacity-100"))
          }
        >
          {seekingOrLoading && (
            <span
              className={
                "h-2.5 w-2.5 animate-spin rounded-full border-[1.5px] border-white/25 " +
                (accent === "amber" ? "border-t-amber-300" : "border-t-white")
              }
            />
          )}
        </span>
      </div>

      <span className="w-10 font-mono text-[11px] tabular-nums text-zinc-400">
        {formatDurationMs(safeDuration)}
      </span>
    </div>
  );
}
