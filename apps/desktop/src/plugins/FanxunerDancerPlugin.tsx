import { useEffect, useRef, useState } from "react";
import { EyeOff, FlipHorizontal2, RotateCcw } from "lucide-react";
import { bitariaApi } from "../api";
import type { AudioSpectrumFrame, BeatGridSnapshot } from "../types";
import {
  FANXUNER_SPRITES,
  FanxunerBeatEngine,
  type DancerMotionMode,
  type DancerPose,
  type DancerSensitivity,
} from "./fanxunerBeatEngine";
import { usePluginManager } from "./registry";
import type { FeaturePluginRuntimeProps } from "./sdk";

const PLUGIN_ID = "community.fanxuner-dancer";
const PLUGIN_VERSION = "v1.0.0";
const POS_STORAGE_KEY = "bitaria.fanxuner.customPos.v1";

const SIZE_MAP: Record<string, number> = {
  sm: 144,
  md: 188,
  lg: 236,
};

interface CustomPos {
  xRatio: number;
  yRatio: number;
}

interface MenuState {
  x: number;
  y: number;
}

function loadCustomPos(): CustomPos | null {
  try {
    const raw = window.localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CustomPos>;
    if (typeof parsed.xRatio === "number" && typeof parsed.yRatio === "number") {
      return {
        xRatio: Math.min(1, Math.max(0, parsed.xRatio)),
        yRatio: Math.min(1, Math.max(0, parsed.yRatio)),
      };
    }
  } catch {
    void 0;
  }
  return null;
}

function saveCustomPos(pos: CustomPos | null) {
  try {
    if (!pos) {
      window.localStorage.removeItem(POS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(pos));
    }
  } catch {
    void 0;
  }
}

function defaultPixelCoords(pos: string, sizePx: number): { x: number; y: number } {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const y = Math.max(16, h - sizePx - 80);
  if (pos === "bottom-left") return { x: 24, y };
  if (pos === "bottom-center") return { x: Math.max(16, (w - sizePx) / 2), y };
  return { x: Math.max(16, w - sizePx - 24), y };
}

function clampCoords(x: number, y: number, sizePx: number): { x: number; y: number } {
  const maxX = Math.max(8, window.innerWidth - sizePx - 8);
  const maxY = Math.max(8, window.innerHeight - sizePx - 8);
  return {
    x: Math.min(maxX, Math.max(8, x)),
    y: Math.min(maxY, Math.max(8, y)),
  };
}

export function FanxunerDancerRuntime({ ctx, settings, notify }: FeaturePluginRuntimeProps) {
  const mgr = usePluginManager();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<FanxunerBeatEngine>(new FanxunerBeatEngine());
  const imagesRef = useRef<Partial<Record<DancerPose, HTMLImageElement>>>({});
  const latestSpectrumRef = useRef<AudioSpectrumFrame | null>(null);
  const latestGridRef = useRef<BeatGridSnapshot | null>(null);
  const statusLabelRef = useRef<string>("分析节奏中...");
  const clockRef = useRef<{ basePosMs: number; basePerfMs: number; playing: boolean }>({
    basePosMs: 0,
    basePerfMs: performance.now(),
    playing: false,
  });
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({ active: false, moved: false, startX: 0, startY: 0, originX: 0, originY: 0 });

  const visible = ctx.nowPlayingOpen;
  const isPlaying = ctx.progress.phase.state === "playing";
  const trackKey =
    ctx.progress.current_item?.source_type === "provider_track"
      ? `track:${ctx.progress.current_item.track.id}`
      : ctx.progress.current_item?.source_type === "local_file"
        ? `local:${ctx.progress.current_item.path}`
        : "";

  useEffect(() => {
    clockRef.current = {
      basePosMs: ctx.progress.position_ms,
      basePerfMs: performance.now(),
      playing: isPlaying,
    };
  }, [ctx.progress.position_ms, isPlaying]);

  const motionMode = (
    typeof settings.motionMode === "string" ? settings.motionMode : "auto"
  ) as DancerMotionMode;
  const sensitivity = (
    typeof settings.sensitivity === "string" ? settings.sensitivity : "normal"
  ) as DancerSensitivity;
  const position = typeof settings.position === "string" ? settings.position : "bottom-right";
  const sizeKey = typeof settings.size === "string" ? settings.size : "md";
  const flipped = settings.flipX === true;
  const sizePx = SIZE_MAP[sizeKey] ?? 188;

  const renderOptsRef = useRef({
    isPlaying,
    motionMode,
    sensitivity,
    sizePx,
    flipped,
  });
  renderOptsRef.current = {
    isPlaying,
    motionMode,
    sensitivity,
    sizePx,
    flipped,
  };

  const [customPos, setCustomPos] = useState<CustomPos | null>(loadCustomPos);
  const [dragging, setDragging] = useState(false);
  const [viewportTick, setViewportTick] = useState(0);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [menuStatus, setMenuStatus] = useState<string>("分析节奏中...");
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    const onResize = () => setViewportTick((v) => v + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!menu) return;
    setMenuStatus(statusLabelRef.current);
    const id = window.setInterval(() => {
      setMenuStatus(statusLabelRef.current);
    }, 300);
    const onClose = () => setMenu(null);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setMenu(null);
    };
    window.addEventListener("pointerdown", onClose);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("pointerdown", onClose);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  useEffect(() => {
    engineRef.current.reset();
    latestGridRef.current = null;
  }, [trackKey]);

  useEffect(() => {
    if (!visible || !trackKey) return;
    let alive = true;
    let timerId: number | null = null;
    const pollGrid = async () => {
      if (!alive) return;
      try {
        const snap = await bitariaApi.getCurrentBeatGrid();
        if (!alive) return;
        if (snap.track_key === trackKey) {
          latestGridRef.current = snap;
          if (snap.status === "complete" || snap.status === "failed") {
            return;
          }
        }
      } catch {
        void 0;
      }
      if (alive) {
        timerId = window.setTimeout(() => void pollGrid(), 450);
      }
    };
    void pollGrid();
    return () => {
      alive = false;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [visible, trackKey, retryToken]);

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
        timerId = window.setTimeout(() => void poll(), 40);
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

      const opts = renderOptsRef.current;
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const targetPx = Math.round(opts.sizePx * dpr);
        if (canvas.width !== targetPx || canvas.height !== targetPx) {
          canvas.width = targetPx;
          canvas.height = targetPx;
        }
        const ctx2d = canvas.getContext("2d");
        if (ctx2d) {
          const clk = clockRef.current;
          const interpPosMs = clk.playing
            ? clk.basePosMs + Math.max(0, now - clk.basePerfMs)
            : clk.basePosMs;
          const out = engineRef.current.step(
            latestGridRef.current,
            interpPosMs,
            latestSpectrumRef.current,
            dtSec,
            opts.isPlaying,
            opts.motionMode,
            opts.sensitivity,
          );
          statusLabelRef.current = out.gridStatusLabel;
          const spec = FANXUNER_SPRITES[out.pose];
          const sprite = imagesRef.current[out.pose] ?? imagesRef.current.closed;

          ctx2d.clearRect(0, 0, targetPx, targetPx);
          if (sprite && sprite.complete && sprite.naturalWidth > 0) {
            const sx = out.frameIndex * spec.cellSize;
            const sy = 0;
            const activeGrid =
              opts.isPlaying &&
              latestGridRef.current !== null &&
              latestGridRef.current.status !== "pending";
            const squashY = activeGrid
              ? 1 - out.beatPulse * 0.042
              : 1 - out.idleBreath * 0.012;
            const stretchX = activeGrid
              ? 1 + out.beatPulse * 0.028
              : 1 + out.idleBreath * 0.006;

            ctx2d.save();
            ctx2d.translate(targetPx / 2, targetPx);
            ctx2d.scale(opts.flipped ? -stretchX : stretchX, squashY);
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
  }, [visible]);

  if (!visible) return null;

  void viewportTick;
  const resolvedCoords = customPos
    ? clampCoords(
        customPos.xRatio * Math.max(1, window.innerWidth - sizePx),
        customPos.yRatio * Math.max(1, window.innerHeight - sizePx),
        sizePx,
      )
    : clampCoords(
        defaultPixelCoords(position, sizePx).x,
        defaultPixelCoords(position, sizePx).y,
        sizePx,
      );

  const handlePointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (menu) setMenu(null);
    dragRef.current = {
      active: true,
      moved: false,
      startX: ev.clientX,
      startY: ev.clientY,
      originX: resolvedCoords.x,
      originY: resolvedCoords.y,
    };

    const onMove = (moveEv: PointerEvent) => {
      if (!dragRef.current.active) return;
      const dx = moveEv.clientX - dragRef.current.startX;
      const dy = moveEv.clientY - dragRef.current.startY;
      if (!dragRef.current.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        dragRef.current.moved = true;
        setDragging(true);
      }
      const clamped = clampCoords(
        dragRef.current.originX + dx,
        dragRef.current.originY + dy,
        sizePx,
      );
      const next: CustomPos = {
        xRatio: clamped.x / Math.max(1, window.innerWidth - sizePx),
        yRatio: clamped.y / Math.max(1, window.innerHeight - sizePx),
      };
      setCustomPos(next);
    };

    const onUp = (upEv: PointerEvent) => {
      if (!dragRef.current.active) return;
      const didMove = dragRef.current.moved;
      dragRef.current.active = false;
      dragRef.current.moved = false;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (!didMove) return;
      setDragging(false);
      const dx = upEv.clientX - dragRef.current.startX;
      const dy = upEv.clientY - dragRef.current.startY;
      const clamped = clampCoords(
        dragRef.current.originX + dx,
        dragRef.current.originY + dy,
        sizePx,
      );
      const next: CustomPos = {
        xRatio: clamped.x / Math.max(1, window.innerWidth - sizePx),
        yRatio: clamped.y / Math.max(1, window.innerHeight - sizePx),
      };
      setCustomPos(next);
      saveCustomPos(next);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleContextMenu = (ev: React.MouseEvent<HTMLDivElement>) => {
    ev.preventDefault();
    ev.stopPropagation();
    const menuW = 248;
    const menuH = 342;
    const x = Math.min(window.innerWidth - menuW - 12, Math.max(12, ev.clientX));
    const y = Math.min(window.innerHeight - menuH - 12, Math.max(12, ev.clientY));
    setMenu({ x, y });
  };

  const setSetting = (key: string, val: unknown) => {
    mgr.updatePluginSetting(PLUGIN_ID, key, val);
    setMenu(null);
  };

  const modeItems: Array<{ value: DancerMotionMode; label: string }> = [
    { value: "auto", label: "智能律动" },
    { value: "lipsync", label: "柔和跟唱" },
    { value: "excited", label: "兴奋蹦" },
    { value: "hype", label: "举拳狂欢" },
  ];

  const sizeItems: Array<{ value: string; label: string }> = [
    { value: "sm", label: "小" },
    { value: "md", label: "中" },
    { value: "lg", label: "大" },
  ];

  const sensItems: Array<{ value: DancerSensitivity; label: string }> = [
    { value: "chill", label: "柔和" },
    { value: "normal", label: "标准" },
    { value: "high", label: "高敏" },
  ];

  return (
    <>
      <div
        onPointerDown={handlePointerDown}
        onContextMenu={handleContextMenu}
        title="左键拖动挪动位置，右键打开律动控制菜单"
        className={`fixed z-[45] select-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
        style={{
          left: resolvedCoords.x,
          top: resolvedCoords.y,
          width: sizePx,
          height: sizePx,
        }}
      >
        <canvas
          ref={canvasRef}
          className="h-full w-full drop-shadow-[0_12px_24px_rgba(0,0,0,0.45)]"
        />
      </div>

      {menu && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          className={
            "fixed z-[80] w-[248px] rounded-2xl border border-white/[0.12] bg-[#16171d]/92 " +
            "p-3 text-xs text-zinc-200 shadow-[0_20px_48px_rgba(0,0,0,0.55)] backdrop-blur-2xl"
          }
          style={{ left: menu.x, top: menu.y }}
        >
          <div className="mb-2.5 flex items-center justify-between border-b border-white/[0.08] pb-2">
            <span className="text-[13px] font-semibold tracking-tight text-white">梵醺儿律动</span>
            <span
              className={
                "rounded-full border border-white/[0.10] bg-white/[0.06] " +
                "px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-300"
              }
            >
              {PLUGIN_VERSION}
            </span>
          </div>

          <div
            className={
              "mb-2.5 flex items-center justify-between rounded-lg border border-white/[0.06] " +
              "bg-white/[0.03] px-2.5 py-1.5 text-[11px]"
            }
          >
            <span className="text-zinc-400">当前节奏</span>
            <div className="flex items-center gap-1.5">
              <span className="font-mono font-medium text-zinc-100">{menuStatus}</span>
              {menuStatus === "分析失败" && (
                <button
                  type="button"
                  onClick={() => {
                    latestGridRef.current = null;
                    statusLabelRef.current = "分析节奏中...";
                    setMenuStatus("分析节奏中...");
                    void bitariaApi.retryCurrentBeatGrid();
                    setRetryToken((v) => v + 1);
                  }}
                  className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] text-sky-300 hover:bg-white/20"
                >
                  重试
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-zinc-400">动作模式</div>
              <div
                className={
                  "grid grid-cols-2 gap-1 rounded-xl border border-white/[0.06] " +
                  "bg-white/[0.04] p-1"
                }
              >
                {modeItems.map((it) => (
                  <button
                    key={it.value}
                    type="button"
                    onClick={() => setSetting("motionMode", it.value)}
                    className={
                      "rounded-lg px-2 py-1.5 text-center text-[11px] font-medium transition-all " +
                      (motionMode === it.value
                        ? "bg-[var(--ba-accent)] text-white shadow-sm"
                        : "text-zinc-300 hover:bg-white/[0.08] hover:text-white")
                    }
                  >
                    {it.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-zinc-400">尺寸</div>
                <div
                  className={
                    "grid grid-cols-3 gap-0.5 rounded-xl border border-white/[0.06] " +
                    "bg-white/[0.04] p-0.5"
                  }
                >
                  {sizeItems.map((it) => (
                    <button
                      key={it.value}
                      type="button"
                      onClick={() => setSetting("size", it.value)}
                      className={
                        "rounded-lg py-1 text-center text-[11px] font-medium transition-all " +
                        (sizeKey === it.value
                          ? "bg-[var(--ba-accent)] text-white shadow-sm"
                          : "text-zinc-400 hover:bg-white/[0.08] hover:text-white")
                      }
                    >
                      {it.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-medium text-zinc-400">灵敏度</div>
                <div
                  className={
                    "grid grid-cols-3 gap-0.5 rounded-xl border border-white/[0.06] " +
                    "bg-white/[0.04] p-0.5"
                  }
                >
                  {sensItems.map((it) => (
                    <button
                      key={it.value}
                      type="button"
                      onClick={() => setSetting("sensitivity", it.value)}
                      className={
                        "rounded-lg py-1 text-center text-[11px] font-medium transition-all " +
                        (sensitivity === it.value
                          ? "bg-[var(--ba-accent)] text-white shadow-sm"
                          : "text-zinc-400 hover:bg-white/[0.08] hover:text-white")
                      }
                    >
                      {it.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-0.5 border-t border-white/[0.08] pt-2">
            <button
              type="button"
              onClick={() => setSetting("flipX", !flipped)}
              className={
                "flex w-full items-center justify-between rounded-lg px-2 py-1.5 " +
                "text-zinc-200 transition-colors hover:bg-white/[0.08]"
              }
            >
              <span className="flex items-center gap-2">
                <FlipHorizontal2 className="h-3.5 w-3.5 text-zinc-400" />
                <span>水平镜像</span>
              </span>
              <span className="text-[11px] text-zinc-400">{flipped ? "已开启" : "关闭"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCustomPos(null);
                saveCustomPos(null);
                setMenu(null);
              }}
              className={
                "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 " +
                "text-zinc-200 transition-colors hover:bg-white/[0.08]"
              }
            >
              <RotateCcw className="h-3.5 w-3.5 text-zinc-400" />
              <span>重置默认位置</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenu(null);
                mgr.toggleFeaturePlugin(PLUGIN_ID, false);
                notify("已隐藏梵醺儿挂件，可在「插件与商店」随时重新开启");
              }}
              className={
                "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 " +
                "text-rose-300 transition-colors hover:bg-rose-500/15"
              }
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span>隐藏挂件</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
}
