import { useEffect, useRef } from "react";
import { bitariaApi } from "../api";
import type { AudioSpectrumFrame } from "../types";
import {
  FANXUNER_SPRITES,
  FanxunerBeatEngine,
  type DancerMotionMode,
  type DancerPose,
  type DancerSensitivity,
} from "./fanxunerBeatEngine";
import type { FeaturePluginRuntimeProps } from "./sdk";

const SIZE_MAP: Record<string, number> = {
  sm: 144,
  md: 188,
  lg: 236,
};

function resolvePositionClass(pos: string): string {
  switch (pos) {
    case "bottom-left":
      return "bottom-20 left-6";
    case "bottom-center":
      return "bottom-20 left-1/2 -translate-x-1/2";
    default:
      return "bottom-20 right-6";
  }
}

export function FanxunerDancerRuntime({ ctx, settings }: FeaturePluginRuntimeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FanxunerBeatEngine>(new FanxunerBeatEngine());
  const imagesRef = useRef<Partial<Record<DancerPose, HTMLImageElement>>>({});
  const latestSpectrumRef = useRef<AudioSpectrumFrame | null>(null);

  const visible = ctx.nowPlayingOpen;
  const isPlaying = ctx.progress.phase.state === "playing";
  const trackKey =
    ctx.progress.current_item?.source_type === "provider_track"
      ? ctx.progress.current_item.track.id
      : ctx.progress.current_item?.source_type === "local_file"
        ? ctx.progress.current_item.path
        : "";

  const motionMode = (
    typeof settings.motionMode === "string" ? settings.motionMode : "auto"
  ) as DancerMotionMode;
  const sensitivity = (
    typeof settings.sensitivity === "string" ? settings.sensitivity : "normal"
  ) as DancerSensitivity;
  const position = typeof settings.position === "string" ? settings.position : "bottom-right";
  const sizeKey = typeof settings.size === "string" ? settings.size : "md";
  const sizePx = SIZE_MAP[sizeKey] ?? 188;

  useEffect(() => {
    engineRef.current.reset();
  }, [trackKey]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    for (const pose of Object.keys(FANXUNER_SPRITES) as DancerPose[]) {
      if (imagesRef.current[pose]) continue;
      const img = new Image();
      img.decoding = "async";
      img.src = FANXUNER_SPRITES[pose].url;
      img.onload = () => {
        if (!cancelled) {
          imagesRef.current[pose] = img;
        }
      };
    }
    return () => {
      cancelled = true;
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || !isPlaying) {
      latestSpectrumRef.current = null;
      return;
    }
    let alive = true;
    let timerId: number | null = null;
    const poll = async () => {
      if (!alive) return;
      try {
        const frame = await bitariaApi.getAudioSpectrum();
        if (alive) latestSpectrumRef.current = frame;
      } catch {
        void 0;
      }
      if (alive) {
        timerId = window.setTimeout(() => void poll(), 30);
      }
    };
    void poll();
    return () => {
      alive = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [visible, isPlaying]);

  useEffect(() => {
    if (!visible) return;
    let rafId = 0;
    let lastTs = performance.now();

    const render = (now: number) => {
      const dtSec = (now - lastTs) / 1000;
      lastTs = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const targetPx = Math.round(sizePx * dpr);
        if (canvas.width !== targetPx || canvas.height !== targetPx) {
          canvas.width = targetPx;
          canvas.height = targetPx;
        }
        const ctx2d = canvas.getContext("2d");
        if (ctx2d) {
          const out = engineRef.current.step(
            latestSpectrumRef.current,
            dtSec,
            isPlaying,
            motionMode,
            sensitivity,
          );
          const spec = FANXUNER_SPRITES[out.pose];
          const sprite = imagesRef.current[out.pose] ?? imagesRef.current.closed;

          ctx2d.clearRect(0, 0, targetPx, targetPx);
          if (sprite && sprite.complete && sprite.naturalWidth > 0) {
            const sx = out.frameIndex * spec.cellSize;
            const sy = 0;
            const squashY = isPlaying
              ? 1 - out.beatPulse * 0.036
              : 1 - out.idleBreath * 0.015;
            const stretchX = isPlaying
              ? 1 + out.beatPulse * 0.024
              : 1 + out.idleBreath * 0.008;

            ctx2d.save();
            ctx2d.translate(targetPx / 2, targetPx);
            ctx2d.scale(stretchX, squashY);
            ctx2d.imageSmoothingEnabled = true;
            ctx2d.imageSmoothingQuality = "high";
            ctx2d.drawImage(
              sprite,
              sx,
              sy,
              spec.cellSize,
              spec.cellSize,
              -targetPx / 2,
              -targetPx,
              targetPx,
              targetPx,
            );
            ctx2d.restore();
          }
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [visible, isPlaying, motionMode, sensitivity, sizePx]);

  if (!visible) return null;

  return (
    <div
      className={`pointer-events-none fixed z-[45] select-none ${resolvePositionClass(position)}`}
      style={{ width: sizePx, height: sizePx }}
    >
      <canvas
        ref={canvasRef}
        className="h-full w-full drop-shadow-[0_12px_24px_rgba(0,0,0,0.45)]"
      />
    </div>
  );
}
