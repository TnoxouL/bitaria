import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PeqBand } from "../../types";
import { formatFreqLabel, parseFreqInput } from "../../utils/dspResponse";

interface DspVerticalFadersProps {
  bands: PeqBand[];
  selectedIdx: number;
  isLight: boolean;
  onSelectBand: (idx: number) => void;
  onChangeGain: (idx: number, gainDb: number) => void;
  onChangeFreq: (idx: number, freqHz: number, commitSort: boolean) => number;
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
  onChangeFreq,
  onToggleBand,
}: DspVerticalFadersProps) {
  const draggingGainRef = useRef<{ idx: number; el: HTMLDivElement } | null>(null);
  const scrubRef = useRef<{
    idx: number;
    startX: number;
    startFreq: number;
    moved: boolean;
  } | null>(null);
  const callbacksRef = useRef({ onChangeGain, onChangeFreq, bands });
  callbacksRef.current = { onChangeGain, onChangeFreq, bands };
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [freqDraft, setFreqDraft] = useState("");
  const nextSlotIdRef = useRef(0);
  const slotIdsRef = useRef<number[]>([]);
  const cardRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const prevRectsRef = useRef<Map<number, number> | null>(null);

  if (slotIdsRef.current.length !== bands.length) {
    slotIdsRef.current = bands.map(() => {
      nextSlotIdRef.current += 1;
      return nextSlotIdRef.current;
    });
  }

  const snapshotAndReorderSlot = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    const rects = new Map<number, number>();
    for (const id of slotIdsRef.current) {
      const el = cardRefs.current.get(id);
      if (el) {
        const left = el.getBoundingClientRect().left;
        el.style.transition = "none";
        el.style.transform = "";
        rects.set(id, left);
      }
    }
    prevRectsRef.current = rects;
    const ids = [...slotIdsRef.current];
    const [moved] = ids.splice(fromIdx, 1);
    if (moved !== undefined) {
      ids.splice(toIdx, 0, moved);
      slotIdsRef.current = ids;
    }
  };

  useEffect(() => {
    const clearDragVisuals = () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    const cancelAllDrags = () => {
      draggingGainRef.current = null;
      scrubRef.current = null;
      clearDragVisuals();
    };

    const handleWindowMove = (e: PointerEvent) => {
      if ((e.buttons & 1) === 0) {
        if (draggingGainRef.current || scrubRef.current) {
          cancelAllDrags();
        }
        return;
      }
      const gainDrag = draggingGainRef.current;
      if (gainDrag) {
        const rect = gainDrag.el.getBoundingClientRect();
        if (rect.height > 0) {
          const ratio = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
          const raw = MAX_DB - ratio * (MAX_DB - MIN_DB);
          const snapped = Math.round(raw * 2) / 2;
          callbacksRef.current.onChangeGain(
            gainDrag.idx,
            Math.min(MAX_DB, Math.max(MIN_DB, snapped)),
          );
        }
        return;
      }
      const s = scrubRef.current;
      if (!s) return;
      const dx = e.clientX - s.startX;
      if (!s.moved && Math.abs(dx) > 4) {
        s.moved = true;
        document.body.style.cursor = "ew-resize";
        document.body.style.userSelect = "none";
      }
      if (!s.moved) return;
      const pxPerOctave = Math.max(110, window.innerWidth * 0.13);
      const factor = Math.pow(2, dx / pxPerOctave);
      const nextFreq = Math.min(20000, Math.max(20, Math.round(s.startFreq * factor)));
      const prevIdx = s.idx;
      const nextIdx = callbacksRef.current.onChangeFreq(prevIdx, nextFreq, true);
      if (nextIdx !== prevIdx) {
        snapshotAndReorderSlot(prevIdx, nextIdx);
      }
      s.idx = nextIdx;
    };

    const handleWindowUp = () => {
      if (draggingGainRef.current) {
        draggingGainRef.current = null;
        clearDragVisuals();
      }
      const s = scrubRef.current;
      if (s) {
        const wasMoved = s.moved;
        const finalIdx = s.idx;
        scrubRef.current = null;
        clearDragVisuals();
        if (!wasMoved) {
          const targetBand = callbacksRef.current.bands[finalIdx];
          setEditingIdx(finalIdx);
          setFreqDraft(formatFreqLabel(targetBand?.freq_hz ?? s.startFreq));
        }
      }
    };

    window.addEventListener("pointermove", handleWindowMove);
    window.addEventListener("pointerup", handleWindowUp);
    window.addEventListener("pointercancel", cancelAllDrags);
    window.addEventListener("blur", cancelAllDrags);
    return () => {
      window.removeEventListener("pointermove", handleWindowMove);
      window.removeEventListener("pointerup", handleWindowUp);
      window.removeEventListener("pointercancel", cancelAllDrags);
      window.removeEventListener("blur", cancelAllDrags);
      clearDragVisuals();
    };
  }, []);

  useLayoutEffect(() => {
    const prevRects = prevRectsRef.current;
    if (!prevRects) return;
    prevRectsRef.current = null;
    for (const id of slotIdsRef.current) {
      const el = cardRefs.current.get(id);
      const prevLeft = prevRects.get(id);
      if (!el || prevLeft === undefined) continue;
      const nextLeft = el.getBoundingClientRect().left;
      const deltaX = prevLeft - nextLeft;
      if (Math.abs(deltaX) < 1) continue;
      el.style.transition = "none";
      el.style.transform = `translateX(${deltaX}px)`;
      void el.offsetWidth;
      el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "translateX(0)";
    }
  });

  const commitGainPointer = (idx: number, el: HTMLDivElement, clientY: number) => {
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    const raw = MAX_DB - ratio * (MAX_DB - MIN_DB);
    const snapped = Math.round(raw * 2) / 2;
    onChangeGain(idx, Math.min(MAX_DB, Math.max(MIN_DB, snapped)));
  };

  const commitFreqEdit = (idx: number) => {
    const parsed = parseFreqInput(freqDraft);
    setEditingIdx(null);
    if (parsed !== null) {
      const nextIdx = onChangeFreq(idx, parsed, true);
      snapshotAndReorderSlot(idx, nextIdx);
    }
  };

  return (
    <div className="flex items-stretch gap-1.5 overflow-x-auto pb-1 pt-0.5">
      {bands.map((band, idx) => {
        const slotId = slotIdsRef.current[idx] ?? idx;
        const active = idx === selectedIdx;
        const pct = ((band.gain_db - MIN_DB) / (MAX_DB - MIN_DB)) * 100;
        const clampedPct = Math.min(100, Math.max(0, pct));
        const fillBottom = Math.min(50, clampedPct);
        const fillHeight = Math.abs(clampedPct - 50);

        return (
          <div
            key={slotId}
            ref={(el) => {
              if (el) cardRefs.current.set(slotId, el);
              else cardRefs.current.delete(slotId);
            }}
            onClick={() => onSelectBand(idx)}
            className={
              "relative flex min-w-[54px] flex-1 flex-col items-center rounded-xl border px-1 py-2 " +
              "transition-colors will-change-transform " +
              (active
                ? "ba-accent-soft z-10 border-[var(--ba-accent)]/40"
                : isLight
                  ? "border-black/[0.06] bg-black/[0.02] hover:bg-black/[0.04]"
                  : "border-white/[0.06] bg-white/[0.025] hover:bg-white/[0.05]")
            }
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBand(idx, !band.enabled);
              }}
              title={band.enabled ? "点击旁路该频段" : "点击启用该频段"}
              className={`cursor-pointer font-mono text-[10px] tabular-nums ${
                band.enabled
                  ? isLight
                    ? "text-zinc-700"
                    : "text-zinc-200"
                  : "line-through opacity-45"
              }`}
            >
              {band.gain_db >= 0 ? `+${band.gain_db.toFixed(1)}` : band.gain_db.toFixed(1)}
            </button>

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
                if (e.button !== 0) return;
                e.stopPropagation();
                onSelectBand(idx);
                draggingGainRef.current = { idx, el: e.currentTarget };
                document.body.style.cursor = "ns-resize";
                document.body.style.userSelect = "none";
                commitGainPointer(idx, e.currentTarget, e.clientY);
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

            {editingIdx === idx ? (
              <input
                type="text"
                autoFocus
                value={freqDraft}
                onChange={(e) => setFreqDraft(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onBlur={() => commitFreqEdit(idx)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitFreqEdit(idx);
                  if (e.key === "Escape") setEditingIdx(null);
                }}
                className={`w-12 rounded border px-1 py-0.5 text-center font-mono text-[10px] outline-none ${
                  isLight
                    ? "border-black/20 bg-white text-zinc-900"
                    : "border-white/25 bg-black/60 text-white"
                }`}
              />
            ) : (
              <span
                title="左右拖动调节频率（自动排序），单击可键盘输入（支持 k 如 1.5k）"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  onSelectBand(idx);
                  scrubRef.current = {
                    idx,
                    startX: e.clientX,
                    startFreq: band.freq_hz,
                    moved: false,
                  };
                }}
                className={
                  "cursor-ew-resize select-none rounded px-1 py-0.5 font-mono text-[10px] tabular-nums " +
                  (isLight ? "hover:bg-black/[0.08]" : "hover:bg-white/[0.12]")
                }
              >
                {formatFreqLabel(band.freq_hz)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
