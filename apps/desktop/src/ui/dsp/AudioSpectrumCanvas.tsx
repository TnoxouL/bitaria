import { useCallback, useEffect, useRef, useState } from "react";
import { bitariaApi } from "../../api";

export type VisualizerMode = "bars" | "wave" | "off";

const STORAGE_KEY = "bitaria.visualizer.mode";

export function useVisualizerMode(): [VisualizerMode, () => void] {
  const [mode, setMode] = useState<VisualizerMode>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "bars" || saved === "wave" || saved === "off") return saved;
    } catch {
      void 0;
    }
    return "bars";
  });

  const cycleMode = useCallback(() => {
    setMode((prev) => {
      const next: VisualizerMode = prev === "bars" ? "wave" : prev === "wave" ? "off" : "bars";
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

interface AudioSpectrumCanvasProps {
  isPlaying: boolean;
  mode: VisualizerMode;
  className?: string;
}

export function AudioSpectrumCanvas({ isPlaying, mode, className = "" }: AudioSpectrumCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetRef = useRef<number[]>(new Array(32).fill(0));
  const currentRef = useRef<number[]>(new Array(32).fill(0));
  const peaksRef = useRef<number[]>(new Array(32).fill(0));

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
          if (frame.active && frame.bands.length === 32) {
            targetRef.current = frame.bands;
          } else {
            targetRef.current.fill(0);
          }
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 34);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [isPlaying, mode]);

  useEffect(() => {
    if (mode === "off") return;
    let rafId = 0;

    const draw = () => {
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
            const accent =
              getComputedStyle(document.documentElement).getPropertyValue("--ba-accent").trim() ||
              "#38bdf8";

            const cur = currentRef.current;
            const tgt = targetRef.current;
            const pks = peaksRef.current;
            for (let i = 0; i < 32; i++) {
              const t = isPlaying ? (tgt[i] ?? 0) : 0;
              cur[i] = t > cur[i] ? cur[i] * 0.45 + t * 0.55 : cur[i] * 0.84 + t * 0.16;
              if (cur[i] > pks[i]) {
                pks[i] = cur[i];
              } else {
                pks[i] = Math.max(0, pks[i] - 0.008);
              }
            }

            if (mode === "bars") {
              const gap = 5;
              const barW = Math.max(3, (w - gap * 31) / 32);
              const grad = ctx.createLinearGradient(0, h, 0, 0);
              grad.addColorStop(0, `${accent}22`);
              grad.addColorStop(0.6, `${accent}88`);
              grad.addColorStop(1, accent);
              for (let i = 0; i < 32; i++) {
                const x = i * (barW + gap);
                const bh = Math.max(2, cur[i] * (h - 6));
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.roundRect(x, h - bh, barW, bh, [3, 3, 0, 0]);
                ctx.fill();
                if (pks[i] > 0.04) {
                  const py = h - pks[i] * (h - 6) - 3;
                  ctx.fillStyle = accent;
                  ctx.globalAlpha = 0.85;
                  ctx.fillRect(x, Math.max(0, py), barW, 2);
                  ctx.globalAlpha = 1;
                }
              }
            } else {
              const grad = ctx.createLinearGradient(0, 0, w, 0);
              grad.addColorStop(0, `${accent}33`);
              grad.addColorStop(0.5, accent);
              grad.addColorStop(1, `${accent}33`);
              ctx.beginPath();
              ctx.moveTo(0, h);
              for (let i = 0; i < 32; i++) {
                const x = (i / 31) * w;
                const y = h - Math.max(2, cur[i] * (h - 8));
                if (i === 0) {
                  ctx.lineTo(x, y);
                } else {
                  const px = ((i - 1) / 31) * w;
                  const py = h - Math.max(2, cur[i - 1] * (h - 8));
                  ctx.quadraticCurveTo(px, py, (px + x) * 0.5, (py + y) * 0.5);
                }
              }
              ctx.lineTo(w, h);
              ctx.closePath();
              ctx.fillStyle = grad;
              ctx.globalAlpha = 0.28;
              ctx.fill();
              ctx.globalAlpha = 0.9;
              ctx.strokeStyle = grad;
              ctx.lineWidth = 1.8;
              ctx.stroke();
              ctx.globalAlpha = 1;
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, mode]);

  if (mode === "off") return null;

  return <canvas ref={canvasRef} className={`pointer-events-none block h-full w-full ${className}`} />;
}
