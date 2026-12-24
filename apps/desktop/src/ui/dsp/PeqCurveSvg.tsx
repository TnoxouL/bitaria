import type { DspConfig } from "../../types";
import { dbToY, formatFreqLabel, freqToX } from "../../utils/dspResponse";

interface PeqCurveSvgProps {
  config: DspConfig;
  isLight: boolean;
  safeIdx: number;
  linePath: string;
  areaPath: string;
  onSelectBand: (idx: number) => void;
}

export const PEQ_SVG_WIDTH = 640;
export const PEQ_SVG_HEIGHT = 200;
const FREQ_TICKS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const DB_TICKS = [12, 6, 0, -6, -12];

export function PeqCurveSvg({
  config,
  isLight,
  safeIdx,
  linePath,
  areaPath,
  onSelectBand,
}: PeqCurveSvgProps) {
  return (
    <div
      className={`overflow-hidden rounded-xl border ${
        isLight ? "border-black/[0.08] bg-white/80" : "border-white/[0.08] bg-black/35"
      }`}
    >
      <svg
        viewBox={`0 0 ${PEQ_SVG_WIDTH} ${PEQ_SVG_HEIGHT}`}
        className="h-48 w-full select-none"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="ba-dsp-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--ba-accent)" stopOpacity="0.34" />
            <stop offset="100%" stopColor="var(--ba-accent)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {DB_TICKS.map((db) => {
          const y = dbToY(db, PEQ_SVG_HEIGHT);
          return (
            <g key={db}>
              <line
                x1={28}
                y1={y}
                x2={PEQ_SVG_WIDTH - 28}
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
              <text
                x={22}
                y={y + 3}
                textAnchor="end"
                fontSize="9"
                fill={isLight ? "#71717a" : "#a1a1aa"}
              >
                {db > 0 ? `+${db}` : db}
              </text>
            </g>
          );
        })}

        {FREQ_TICKS.map((f) => {
          const x = freqToX(f, PEQ_SVG_WIDTH);
          return (
            <g key={f}>
              <line
                x1={x}
                y1={18}
                x2={x}
                y2={PEQ_SVG_HEIGHT - 18}
                stroke={isLight ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.06)"}
              />
              <text
                x={x}
                y={PEQ_SVG_HEIGHT - 4}
                textAnchor="middle"
                fontSize="9"
                fill={isLight ? "#71717a" : "#a1a1aa"}
              >
                {formatFreqLabel(f)}
              </text>
            </g>
          );
        })}

        <path
          d={areaPath}
          fill="url(#ba-dsp-fill)"
          opacity={config.enabled && config.peq_enabled ? 1 : 0.35}
        />
        <path
          d={linePath}
          fill="none"
          stroke="var(--ba-accent)"
          strokeWidth="2.2"
          opacity={config.enabled && config.peq_enabled ? 1 : 0.4}
        />

        {config.peq_bands.map((band, idx) => {
          const cx = freqToX(band.freq_hz, PEQ_SVG_WIDTH);
          const cy = dbToY(band.enabled ? band.gain_db : 0, PEQ_SVG_HEIGHT);
          const active = idx === safeIdx;
          return (
            <g key={idx} onClick={() => onSelectBand(idx)} className="cursor-pointer">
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
    </div>
  );
}
