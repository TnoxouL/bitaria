import { useRef } from "react";
import type { PeqBand } from "../../types";
import { formatFreqLabel } from "../../utils/dspResponse";

interface DspVerticalFadersProps {
  bands: PeqBand[];
  selectedIdx: number;
  isLight: boolean;
  onSelectBand: (idx: number) => void;
  onChangeGain: (idx: number, gainDb: number) => void;
  onToggleBand: (idx: number, enabled: boolean) => void;
}

const MIN_DB = -15;
const MAX_DB = 15;

export function DspVerticalFaders({
  bands,
  selectedIdx,
  isLight,
  onSelectBand,
  onChangeGain,
  onToggleBand,
}: DspVerticalFadersProps) {
  const draggingRef = useRef<number | null>(null);

  const commitPointer = (idx: number, el: HTMLDivElement, clientY: number) => {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    const raw = MAX_DB - ratio * (MAX_DB - MIN_DB);
    const snapped = Math.round(raw * 2) / 2;
    onChangeGain(idx, Math.min(MAX_DB, Math.max(MIN_DB, snapped)));
  };

  return (
    <div className="flex items-stretch gap-1.5 overflow-x-auto pb-1 pt-0.5">
      {bands.map((band, idx) => {
        const active = idx === selectedIdx;
        const pct = ((band.gain_db - MIN_DB) / (MAX_DB - MIN_DB)) * 100;
        const clampedPct = Math.min(100, Math.max(0, pct));
        const fillBottom = Math.min(50, clampedPct);
        const fillHeight = Math.abs(clampedPct - 50);

        return (
          <div
            key={idx}
            onClick={() => onSelectBand(idx)}
            className={
              "flex min-w-[50px] flex-1 flex-col items-center rounded-xl border px-1.5 py-2 transition " +
              (active
                ? "ba-accent-soft border-[var(--ba-accent)]/40"
                : isLight
                  ? "border-black/[0.06] bg-black/[0.02] hover:bg-black/[0.04]"
                  : "border-white/[0.06] bg-white/[0.025] hover:bg-white/[0.05]")
            }
          >
            <span
              className={`font-mono text-[10px] tabular-nums ${
                band.enabled
                  ? isLight
                    ? "text-zinc-700"
                    : "text-zinc-200"
                  : "text-zinc-500 opacity-50"
              }`}
            >
              {band.gain_db >= 0 ? `+${band.gain_db.toFixed(1)}` : band.gain_db.toFixed(1)}
            </span>

            <div
              role="slider"
              aria-valuemin={MIN_DB}
              aria-valuemax={MAX_DB}
              aria-valuenow={band.gain_db}
              title="上下拖动调增益，双击归零 0 dB"
              onDoubleClick={(e) => {
                e.stopPropagation();
                onChangeGain(idx, 0);
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectBand(idx);
                draggingRef.current = idx;
                e.currentTarget.setPointerCapture(e.pointerId);
                commitPointer(idx, e.currentTarget, e.clientY);
              }}
              onPointerMove={(e) => {
                if (draggingRef.current === idx) {
                  commitPointer(idx, e.currentTarget, e.clientY);
                }
              }}
              onPointerUp={(e) => {
                if (draggingRef.current === idx) {
                  draggingRef.current = null;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }
              }}
              className="relative my-2 flex h-28 w-7 cursor-ns-resize items-center justify-center touch-none"
            >
              <div
                className={`relative h-full w-1.5 overflow-hidden rounded-full ${
                  isLight ? "bg-black/[0.10]" : "bg-white/[0.12]"
                }`}
              >
                <span
                  className={`absolute left-0 right-0 top-1/2 h-px ${
                    isLight ? "bg-black/25" : "bg-white/30"
                  }`}
                />
                <div
                  style={{
                    bottom: `${fillBottom}%`,
                    height: `${fillHeight}%`,
                    backgroundColor: band.enabled ? "var(--ba-accent)" : "#71717a",
                  }}
                  className="absolute left-0 right-0 rounded-full"
                />
              </div>
              <span
                style={{
                  bottom: `calc(${clampedPct}% - 6px)`,
                  backgroundColor: "#ffffff",
                  border: `2px solid ${band.enabled ? "var(--ba-accent)" : "#71717a"}`,
                }}
                className="pointer-events-none absolute h-3 w-3 rounded-full shadow"
              />
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBand(idx, !band.enabled);
              }}
              title={band.enabled ? "点击旁路该频段" : "点击启用该频段"}
              className={`cursor-pointer font-mono text-[10px] tabular-nums ${
                band.enabled ? "" : "line-through opacity-45"
              }`}
            >
              {formatFreqLabel(band.freq_hz)}
            </button>
          </div>
        );
      })}
    </div>
  );
}
