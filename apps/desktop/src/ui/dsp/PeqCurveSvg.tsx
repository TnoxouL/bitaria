import { useEffect, useRef, useState } from "react";
import type { DspConfig, PeqBand } from "../../types";
import {
  buildResponseSvgPaths,
  dbToY,
  formatFreqLabel,
  freqToX,
  xToFreq,
  yToDb,
} from "../../utils/dspResponse";

interface PeqCurveSvgProps {
  config: DspConfig;
  isLight: boolean;
  selectedIdx?: number;
  compact?: boolean;
  onSelectBand?: (idx: number) => void;
  onDragBand?: (idx: number, freqHz: number, gainDb: number) => void;
  onWheelQ?: (idx: number, nextQ: number) => void;
  onAddBandAt?: (freqHz: number, gainDb: number) => void;
  onClickCanvas?: () => void;
}

export const PEQ_SVG_WIDTH = 720;
export const PEQ_SVG_HEIGHT = 270;
const COMPACT_WIDTH = 300;
const COMPACT_HEIGHT = 82;
const FREQ_TICKS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const DB_TICKS = [12, 6, 0, -6, -12];

export function PeqCurveSvg({
  config,
  isLight,
  selectedIdx = 0,
  compact = false,
  onSelectBand,
  onDragBand,
  onWheelQ,
  onAddBandAt,
  onClickCanvas,
}: PeqCurveSvgProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = compact ? COMPACT_WIDTH : PEQ_SVG_WIDTH;
  const height = compact ? COMPACT_HEIGHT : PEQ_SVG_HEIGHT;
  const padX = compact ? 10 : 32;
  const padY = compact ? 10 : 22;

  const { linePath, areaPath } = buildResponseSvgPaths(config, width, height, 48000, padX, padY);

  const clientToSvgCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = ((clientX - rect.left) / rect.width) * width;
    const y = ((clientY - rect.top) / rect.height) * height;
    return { x, y };
  };

  useEffect(() => {
    const cancel = () => setDraggingIdx(null);
    window.addEventListener("blur", cancel);
    window.addEventListener("pointerup", cancel);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      window.removeEventListener("pointerup", cancel);
      window.removeEventListener("pointercancel", cancel);
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (compact || draggingIdx === null || !onDragBand) return;
    if ((e.buttons & 1) === 0) {
      setDraggingIdx(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      return;
    }
    const pt = clientToSvgCoords(e.clientX, e.clientY);
    if (!pt) return;
    const freqHz = xToFreq(pt.x, width, padX);
    const gainDb = yToDb(pt.y, height, padY);
    onDragBand(draggingIdx, freqHz, gainDb);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingIdx !== null) {
      setDraggingIdx(null);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (compact || !onAddBandAt) return;
    const pt = clientToSvgCoords(e.clientX, e.clientY);
    if (!pt) return;
    onAddBandAt(xToFreq(pt.x, width, padX), yToDb(pt.y, height, padY));
  };

  const handleNodeWheel = (idx: number, band: PeqBand, e: React.WheelEvent) => {
    if (compact || !onWheelQ) return;
    e.preventDefault();
    e.stopPropagation();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextQ = Math.min(10, Math.max(0.2, Number((band.q * factor).toFixed(2))));
    onWheelQ(idx, nextQ);
  };

  const activeBand =
    !compact && (draggingIdx !== null || hoveredIdx !== null)
      ? config.peq_bands[draggingIdx ?? hoveredIdx ?? 0]
      : null;

  return (
    <div
      onClick={onClickCanvas}
      className={
        "relative overflow-hidden rounded-xl border " +
        (compact ? "cursor-pointer " : "") +
        (isLight ? "border-black/[0.08] bg-white/85" : "border-white/[0.08] bg-black/40")
      }
    >
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        className={`${compact ? "h-20" : "h-64"} w-full select-none touch-none`}
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={compact ? "ba-dsp-mini-fill" : "ba-dsp-fill"} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--ba-accent)" stopOpacity="0.38" />
            <stop offset="100%" stopColor="var(--ba-accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {(compact ? [0] : DB_TICKS).map((db) => {
          const y = dbToY(db, height, padY);
          return (
            <g key={db}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke={
                  db === 0
                    ? isLight
                      ? "rgba(0,0,0,0.22)"
                      : "rgba(255,255,255,0.22)"
                    : isLight
                      ? "rgba(0,0,0,0.07)"
                      : "rgba(255,255,255,0.07)"
                }
                strokeDasharray={db === 0 ? undefined : "3 3"}
              />
              {!compact && (
                <text
                  x={padX - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9.5"
                  fill={isLight ? "#71717a" : "#a1a1aa"}
                >
                  {db > 0 ? `+${db}` : db}
                </text>
              )}
            </g>
          );
        })}

        {!compact &&
          FREQ_TICKS.map((f) => {
            const x = freqToX(f, width, padX);
            return (
              <g key={f}>
                <line
                  x1={x}
                  y1={padY}
                  x2={x}
                  y2={height - padY}
                  stroke={isLight ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.06)"}
                />
                <text
                  x={x}
                  y={height - 5}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill={isLight ? "#71717a" : "#a1a1aa"}
                >
                  {formatFreqLabel(f)}
                </text>
              </g>
            );
          })}

        <path
          d={areaPath}
          fill={`url(#${compact ? "ba-dsp-mini-fill" : "ba-dsp-fill"})`}
          opacity={config.enabled && config.peq_enabled ? 1 : 0.3}
        />
        <path
          d={linePath}
          fill="none"
          stroke="var(--ba-accent)"
          strokeWidth={compact ? "1.8" : "2.4"}
          opacity={config.enabled && config.peq_enabled ? 1 : 0.38}
        />

        {!compact &&
          config.peq_bands.map((band, idx) => {
            const cx = freqToX(band.freq_hz, width, padX);
            const cy = dbToY(band.enabled ? band.gain_db : 0, height, padY);
            const active = idx === selectedIdx || idx === draggingIdx;
            return (
              <g
                key={idx}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelectBand?.(idx);
                  if (onDragBand) {
                    setDraggingIdx(idx);
                    svgRef.current?.setPointerCapture(e.pointerId);
                  }
                }}
                onPointerEnter={() => setHoveredIdx(idx)}
                onPointerLeave={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
                onWheel={(e) => handleNodeWheel(idx, band, e)}
                className="cursor-grab active:cursor-grabbing"
              >
                <circle cx={cx} cy={cy} r={12} fill="transparent" />
                {active && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={10.5}
                    fill="var(--ba-accent)"
                    fillOpacity="0.22"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={active ? 6.5 : 4.5}
                  fill={band.enabled ? "var(--ba-accent)" : "#71717a"}
                  stroke="#ffffff"
                  strokeWidth={active ? 2 : 1.2}
                />
              </g>
            );
          })}
      </svg>

      {!compact && activeBand && (
        <div
          className={
            "pointer-events-none absolute right-3 top-2.5 rounded-lg px-2.5 py-1 " +
            "font-mono text-[11px] tabular-nums backdrop-blur-md " +
            (isLight ? "bg-white/90 text-zinc-800 shadow-sm" : "bg-black/75 text-zinc-100")
          }
        >
          {Math.round(activeBand.freq_hz)} Hz · {activeBand.gain_db >= 0 ? "+" : ""}
          {activeBand.gain_db.toFixed(1)} dB · Q {activeBand.q.toFixed(2)}
        </div>
      )}

      {!compact && !activeBand && (
        <div
          className={`pointer-events-none absolute right-3 top-2 text-[10px] ${
            isLight ? "text-zinc-500" : "text-zinc-500"
          }`}
        >
          拖拽频点调频响 · 滚轮调 Q 值 · 双击空白新增频段
        </div>
      )}
    </div>
  );
}
