import { useRef, useState, type PointerEvent } from "react";
import { formatDurationMs } from "../utils/format";

interface SmoothScrubBarProps {
  positionMs: number;
  durationMs: number;
  accent?: "theme" | "amber" | "white";
  onSeek: (ms: number) => void;
}

export function SmoothScrubBar({
  positionMs,
  durationMs,
  accent = "theme",
  onSeek,
}: SmoothScrubBarProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [draggingMs, setDraggingMs] = useState<number | null>(null);
  const [hoverPct, setHoverPct] = useState<number | null>(null);

  const safeDuration = Math.max(0, durationMs);
  const effectiveMs = draggingMs ?? positionMs;
  const pct = safeDuration > 0 ? Math.min(100, Math.max(0, (effectiveMs / safeDuration) * 100)) : 0;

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
          {hoverPct !== null && safeDuration > 0 && (
            <div
              className="pointer-events-none absolute inset-y-0 left-0 bg-white/14 transition-opacity duration-200"
              style={{ width: `${hoverPct}%` }}
            />
          )}
          <div
            className={`absolute inset-y-0 left-0 rounded-full ${fillClass} ${
              draggingMs === null
                ? "transition-[width] duration-200 [transition-timing-function:var(--ba-ease-s)]"
                : ""
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>

        <span
          style={{ left: `${pct}%` }}
          className={
            `pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 ` +
            `rounded-full ring-2 shadow-md transition-transform duration-300 ` +
            `[transition-timing-function:var(--ba-ease-s)] ${thumbClass} ` +
            (draggingMs !== null
              ? "scale-125 opacity-100"
              : "scale-75 opacity-85 group-hover:scale-110 group-hover:opacity-100")
          }
        />
      </div>

      <span className="w-10 font-mono text-[11px] tabular-nums text-zinc-400">
        {formatDurationMs(safeDuration)}
      </span>
    </div>
  );
}
