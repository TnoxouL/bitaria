import { useCallback, useEffect, useRef, useState } from "react";
import { bitariaApi } from "../../api";

export type VisualizerMode = "bars" | "mirror" | "wave" | "off";

const STORAGE_KEY = "bitaria.visualizer.mode";
const DISPLAY_BANDS = 112;
const ATTACK_HALF_LIFE_S = 0.014;
const DECAY_HALF_LIFE_S = 0.115;
const PEAK_HOLD_S = 0.15;
const PEAK_GRAVITY = 2.6;

export function useVisualizerMode(): [VisualizerMode, () => void] {
  const [mode, setMode] = useState<VisualizerMode>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "bars" || saved === "mirror" || saved === "wave" || saved === "off") {
        return saved;
      }
    } catch {
      void 0;
    }
    return "bars";
  });

  const cycleMode = useCallback(() => {
    setMode((prev) => {
      const next: VisualizerMode =
        prev === "bars"
          ? "mirror"
          : prev === "mirror"
            ? "wave"
            : prev === "wave"
              ? "off"
              : "bars";
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        void 0;
      }
      return next;
    });
  }, []);

  return [mode, cycleMode];
}

function resampleSmooth(src: number[], count: number): number[] {
  const out = new Array<number>(count);
  const srcLen = src.length;
  if (srcLen === 0) {
    out.fill(0);
    return out;
  }
  if (srcLen === 1) {
    out.fill(src[0] ?? 0);
    return out;
  }
  for (let i = 0; i < count; i++) {
    const pos = (i / (count - 1)) * (srcLen - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(srcLen - 1, lo + 1);
    const frac = pos - lo;
    const smooth = (1 - Math.cos(frac * Math.PI)) * 0.5;
    out[i] = (src[lo] ?? 0) * (1 - smooth) + (src[hi] ?? 0) * smooth;
  }
  return out;
}

function parseHexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : [r, g, b];
  }
  return null;
}

interface CachedGradients {
  key: string;
  barGrad: CanvasGradient;
  waveMainGrad: CanvasGradient;
  waveEchoGrad: CanvasGradient;
}

interface AudioSpectrumCanvasProps {
  isPlaying: boolean;
  mode: VisualizerMode;
  tintHex?: string;
  className?: string;
}

export function AudioSpectrumCanvas({
  isPlaying,
  mode,
  tintHex,
  className = "",
}: AudioSpectrumCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetRef = useRef<number[]>(new Array(DISPLAY_BANDS).fill(0));
  const currentRef = useRef<number[]>(new Array(DISPLAY_BANDS).fill(0));
  const peaksRef = useRef<number[]>(new Array(DISPLAY_BANDS).fill(0));
  const peakVelRef = useRef<number[]>(new Array(DISPLAY_BANDS).fill(0));
  const peakHoldRef = useRef<number[]>(new Array(DISPLAY_BANDS).fill(0));
  const gradCacheRef = useRef<CachedGradients | null>(null);

  useEffect(() => {
    if (mode === "off" || !isPlaying) {
      targetRef.current.fill(0);
      return;
    }
    let alive = true;
    const poll = () => {
      if (!alive) return;
      void bitariaApi
        .getAudioSpectrum()
        .then((frame) => {
          if (!alive) return;
          if (frame.active && frame.bands.length > 0) {
            targetRef.current = resampleSmooth(frame.bands, DISPLAY_BANDS);
          } else {
            targetRef.current.fill(0);
          }
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 28);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [isPlaying, mode]);

  useEffect(() => {
    if (mode === "off") return;
    let rafId = 0;
    let lastTs = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (w > 0 && h > 0) {
          if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
          }
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, w, h);

            const rawAccent =
              tintHex ||
              getComputedStyle(document.documentElement).getPropertyValue("--ba-accent").trim() ||
              "#fde68a";
            const [r, g, b] = parseHexToRgb(rawAccent) ?? [253, 230, 138];
            const gradKey = `${h}:${r},${g},${b}`;
            let grads = gradCacheRef.current;
            if (grads === null || grads.key !== gradKey) {
              const barGrad = ctx.createLinearGradient(0, h, 0, 4);
              barGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.03)`);
              barGrad.addColorStop(0.42, `rgba(${r}, ${g}, ${b}, 0.36)`);
              barGrad.addColorStop(0.86, `rgba(${r}, ${g}, ${b}, 0.78)`);
              barGrad.addColorStop(1, "rgba(255, 255, 255, 0.94)");

              const waveMainGrad = ctx.createLinearGradient(0, h, 0, 4);
              waveMainGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.0)`);
              waveMainGrad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.14)`);
              waveMainGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.28)`);

              const waveEchoGrad = ctx.createLinearGradient(0, h, 0, 4);
              waveEchoGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.0)`);
              waveEchoGrad.addColorStop(0.6, `rgba(${r}, ${g}, ${b}, 0.07)`);
              waveEchoGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.14)`);

              grads = { key: gradKey, barGrad, waveMainGrad, waveEchoGrad };
              gradCacheRef.current = grads;
            }

            const attackKeep = Math.pow(2, -dt / ATTACK_HALF_LIFE_S);
            const decayKeep = Math.pow(2, -dt / DECAY_HALF_LIFE_S);
            const cur = currentRef.current;
            const tgt = targetRef.current;
            const pks = peaksRef.current;
            const vel = peakVelRef.current;
            const hold = peakHoldRef.current;

            for (let i = 0; i < DISPLAY_BANDS; i++) {
              const t = isPlaying ? (tgt[i] ?? 0) : 0;
              const prev = cur[i] ?? 0;
              const next = t > prev ? prev * attackKeep + t * (1 - attackKeep) : prev * decayKeep + t * (1 - decayKeep);
              cur[i] = next;

              if (next >= pks[i]) {
                pks[i] = next;
                vel[i] = 0;
                hold[i] = PEAK_HOLD_S;
              } else if (hold[i] > 0) {
                hold[i] = Math.max(0, hold[i] - dt);
              } else {
                vel[i] += PEAK_GRAVITY * dt;
                pks[i] = Math.max(next, pks[i] - vel[i] * dt);
              }
            }

            const usableH = Math.max(8, h - 6);

            if (mode === "bars" || mode === "mirror") {
              const desired = Math.max(64, Math.min(DISPLAY_BANDS, Math.floor(w / 7.5)));
              const count = mode === "mirror" ? (desired % 2 === 0 ? desired : desired - 1) : desired;
              const gap = Math.max(2.5, Math.min(4.5, (w / count) * 0.45));
              const barW = Math.max(2, (w - gap * (count - 1)) / count);
              const radius = Math.min(barW * 0.5, 2.2);
              const half = count / 2;

              for (let i = 0; i < count; i++) {
                let normPos: number;
                if (mode === "mirror") {
                  const dist = Math.abs(i + 0.5 - half) / half;
                  normPos = Math.min(1, dist);
                } else {
                  normPos = i / (count - 1);
                }
                const srcIdx = Math.min(DISPLAY_BANDS - 1, Math.round(normPos * (DISPLAY_BANDS - 1)));
                const val = cur[srcIdx] ?? 0;
                const pk = pks[srcIdx] ?? 0;
                const x = i * (barW + gap);
                const bh = Math.max(1.5, val * usableH);

                ctx.fillStyle = grads.barGrad;
                ctx.beginPath();
                ctx.roundRect(x, h - bh, barW, bh, [radius, radius, 0, 0]);
                ctx.fill();

                if (pk > 0.05 && pk - val > 0.015) {
                  const py = Math.max(1, h - pk * usableH - 3.5);
                  ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.72)`;
                  ctx.beginPath();
                  ctx.roundRect(x, py, barW, 1.5, 1);
                  ctx.fill();
                }
              }
            } else {
              const drawRibbon = (
                scale: number,
                offset: number,
                fillGrad: CanvasGradient,
                strokeAlpha: number,
                lineW: number,
              ) => {
                const sampleY = (idx: number) => {
                  const shifted = Math.min(DISPLAY_BANDS - 1, Math.max(0, idx + offset));
                  return h - Math.max(1.5, (cur[shifted] ?? 0) * scale * (h - 8));
                };

                ctx.beginPath();
                ctx.moveTo(0, h);
                for (let i = 0; i < DISPLAY_BANDS; i++) {
                  const x = (i / (DISPLAY_BANDS - 1)) * w;
                  const y = sampleY(i);
                  if (i === 0) {
                    ctx.lineTo(x, y);
                  } else {
                    const px = ((i - 1) / (DISPLAY_BANDS - 1)) * w;
                    const py = sampleY(i - 1);
                    ctx.quadraticCurveTo(px, py, (px + x) * 0.5, (py + y) * 0.5);
                  }
                }
                ctx.lineTo(w, h);
                ctx.closePath();
                ctx.fillStyle = fillGrad;
                ctx.fill();

                ctx.beginPath();
                for (let i = 0; i < DISPLAY_BANDS; i++) {
                  const x = (i / (DISPLAY_BANDS - 1)) * w;
                  const y = sampleY(i);
                  if (i === 0) {
                    ctx.moveTo(x, y);
                  } else {
                    const px = ((i - 1) / (DISPLAY_BANDS - 1)) * w;
                    const py = sampleY(i - 1);
                    ctx.quadraticCurveTo(px, py, (px + x) * 0.5, (py + y) * 0.5);
                  }
                }
                ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${strokeAlpha})`;
                ctx.lineWidth = lineW;
                ctx.stroke();
              };

              drawRibbon(1.0, 0, grads.waveMainGrad, 0.84, 1.5);
              drawRibbon(0.68, 2, grads.waveEchoGrad, 0.36, 1.0);
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, mode, tintHex]);

  if (mode === "off") return null;

  return (
    <canvas
      ref={canvasRef}
      style={{
        maskImage: "linear-gradient(to right, transparent 0%, black 9%, black 91%, transparent 100%)",
        WebkitMaskImage:
          "linear-gradient(to right, transparent 0%, black 9%, black 91%, transparent 100%)",
      }}
      className={`pointer-events-none block h-full w-full ${className}`}
    />
  );
}
