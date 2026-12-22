import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Sparkles, Waves } from "lucide-react";
import type {
  AudioQualityTier,
  HostOperatingState,
  OutputRouteKind,
  PlayableItem,
  PlaybackPhase,
  SignalPathSnapshot,
  TrackQualityOption,
} from "../types";
import {
  formatBitrate,
  formatDurationMs,
  formatFileSize,
  formatSampleRate,
  formatStreamBitDepthDetail,
  formatStreamPrecisionSummary,
} from "../utils/format";

const TIER_LABELS: Record<AudioQualityTier, string> = {
  standard: "标准",
  higher: "较高",
  exhigh: "极高 (HQ)",
  lossless: "无损 (SQ)",
  hires: "Hi-Res 无损",
  jyeffect: "高清臻音",
  sky: "沉浸环绕声",
  vivid: "臻音全景声",
  dolby: "杜比全景声",
  jymaster: "超清母带",
};

const TIER_BIT_HINT: Partial<Record<AudioQualityTier, string>> = {
  lossless: "16-bit",
  hires: "24-bit",
  jyeffect: "24-bit",
  jymaster: "24-bit",
};

const AI_TIERS = new Set<AudioQualityTier>(["jyeffect", "sky", "vivid", "dolby", "jymaster"]);

function describeRoute(route: OutputRouteKind): { short: string; detail: string; dot: string } {
  switch (route.kind) {
    case "external_host_bit_perfect":
      return {
        short: "原码直通",
        detail: "外部独占宿主 Bit-Perfect 直通（零重采样）",
        dot: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]",
      };
    case "external_host_rate_adapted":
      return {
        short: route.integer_divisor ? "整数倍降采样" : "采样率适配",
        detail: route.integer_divisor
          ? "硬件采样率受限，已启用整数倍抽取降采样"
          : "硬件采样率受限，已启用高精度重采样",
        dot: "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]",
      };
    case "windows_shared_fallback":
      return {
        short: "系统共享",
        detail: "系统混音器共享输出（非独占直通）",
        dot: "bg-zinc-400",
      };
  }
}

function describeHostState(state: HostOperatingState): string {
  switch (state) {
    case "silent_bypass_bit_perfect":
      return "宿主静默直通 (Bit-Perfect)";
    case "soft_limited_mixing":
      return "宿主软限幅混音";
    case "focus_exclusive":
      return "宿主专注独占";
    case "gaming_bypass":
      return "宿主游戏直通中";
    case "offline_shared_fallback":
      return "宿主离线 / 共享回退";
  }
}

interface SignalPathPopoverProps {
  phase: PlaybackPhase;
  currentItem: PlayableItem | null;
  signalPath: SignalPathSnapshot;
  direction?: "up" | "down";
  align?: "left" | "right";
}

export function SignalPathPopover({
  phase,
  currentItem,
  signalPath,
  direction = "down",
  align = "right",
}: SignalPathPopoverProps) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current !== null && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const fmt = signalPath.authoritative_format;
  const route = describeRoute(signalPath.output_route);
  const summary =
    fmt !== null
      ? formatStreamPrecisionSummary(fmt.sample_rate_hz, fmt.valid_bits, fmt.codec_name)
      : route.short;

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={
          "flex items-center gap-2 whitespace-nowrap rounded-full bg-white/[0.07] " +
          "px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-white/[0.13]"
        }
        title="查看端到端音频信号路径"
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${route.dot}`} />
        <span className="tabular-nums">{summary}</span>
      </button>

      {open && (
        <div
          className={
            `absolute z-50 w-80 rounded-2xl border border-white/12 bg-zinc-950/95 p-4 ` +
            `text-zinc-100 shadow-2xl shadow-black/80 backdrop-blur-2xl ` +
            `${direction === "up" ? "bottom-full mb-2.5" : "top-full mt-2.5"} ` +
            `${align === "right" ? "right-0" : "left-0"}`
          }
        >
          <div className="flex items-center justify-between border-b border-white/8 pb-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Waves className="h-3.5 w-3.5 text-emerald-400" />
              <span>端到端信号路径</span>
            </div>
            <span className="font-mono text-[10px] text-zinc-400">
              {phase.state.toUpperCase()} #{signalPath.stream_generation}
            </span>
          </div>

          <div className="mt-3 space-y-3 text-xs">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">1 · 音源与请求档位</div>
              <div className="mt-0.5 font-medium text-zinc-100">
                {currentItem?.source_type === "local_file"
                  ? "本地无损文件"
                  : signalPath.source_origin.kind === "official_original"
                    ? "官方原厂音源"
                    : signalPath.source_origin.kind === "free_trial_preview"
                      ? "版权受限试听切片"
                      : "第三方灰歌替换音源"}
                <span className="ml-2 font-mono text-[11px] text-zinc-400">
                  ({signalPath.requested_quality ?? "local"})
                </span>
              </div>
            </div>

            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">2 · 解码权威格式</div>
              {fmt !== null ? (
                <div className="mt-0.5 tabular-nums text-zinc-200">
                  {fmt.codec_name} · {formatSampleRate(fmt.sample_rate_hz)} ·{" "}
                  {formatStreamBitDepthDetail(fmt.valid_bits, fmt.bit_depth, fmt.codec_name)} · {fmt.channels}ch ·{" "}
                  {formatDurationMs(fmt.duration_ms)}
                </div>
              ) : (
                <div className="mt-0.5 text-zinc-500">暂无活动解码流</div>
              )}
            </div>

            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">3 · 宿主与硬件时钟</div>
              <div className="mt-0.5 flex items-center justify-between text-zinc-200">
                <span>{describeHostState(signalPath.host_state)}</span>
                <span className="font-mono text-[11px] text-emerald-300">
                  {formatSampleRate(signalPath.hardware_sample_rate_hz)}
                </span>
              </div>
            </div>

            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">4 · 输出路由判定</div>
              <div className="mt-0.5 flex items-center gap-2 font-medium text-zinc-100">
                <span className={`h-2 w-2 rounded-full ${route.dot}`} />
                <span>{route.short}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-400">{route.detail}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface QualityPopoverProps {
  currentTier: AudioQualityTier;
  availableQualities: TrackQualityOption[] | null;
  showAiQualities: boolean;
  onSelectTier: (tier: AudioQualityTier) => void;
  onToggleAi: (enabled: boolean) => void;
  direction?: "up" | "down";
  align?: "left" | "right";
}

export function QualityPopover({
  currentTier,
  availableQualities,
  showAiQualities,
  onSelectTier,
  onToggleAi,
  direction = "up",
  align = "right",
}: QualityPopoverProps) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current !== null && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const fallbackOptions: TrackQualityOption[] = (
    ["hires", "lossless", "exhigh", "higher", "standard", "jymaster", "jyeffect", "sky", "vivid", "dolby"] as const
  ).map((tier) => ({
    tier,
    bitrate_bps: null,
    sample_rate_hz: null,
    size_bytes: null,
    is_ai_remaster: AI_TIERS.has(tier),
  }));

  const rawList = availableQualities && availableQualities.length > 0 ? availableQualities : fallbackOptions;
  const visible = rawList.filter((opt) => showAiQualities || !opt.is_ai_remaster || opt.tier === currentTier);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={
          "flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/[0.08] " +
          "px-3 py-1 text-xs font-medium text-zinc-100 transition hover:bg-white/[0.15]"
        }
      >
        <span>{TIER_LABELS[currentTier] ?? currentTier}</span>
        <ChevronDown className="h-3.5 w-3.5 opacity-70" />
      </button>

      {open && (
        <div
          className={
            `absolute z-50 w-80 rounded-2xl border border-white/12 bg-zinc-950/95 p-3.5 ` +
            `text-zinc-100 shadow-2xl shadow-black/80 backdrop-blur-2xl ` +
            `${direction === "up" ? "bottom-full mb-2.5" : "top-full mt-2.5"} ` +
            `${align === "right" ? "right-0" : "left-0"}`
          }
        >
          <div className="mb-2.5 flex items-center justify-between px-1">
            <span className="text-xs font-semibold">实时音质档位</span>
            <button
              type="button"
              onClick={() => onToggleAi(!showAiQualities)}
              className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] transition ${
                showAiQualities
                  ? "bg-amber-400/20 text-amber-300"
                  : "bg-white/8 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>{showAiQualities ? "已显示 AI 档位" : "显示 AI 增强"}</span>
            </button>
          </div>

          <div className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
            {visible.map((opt) => {
              const active = opt.tier === currentTier;
              const bitHint = TIER_BIT_HINT[opt.tier];
              const isNativeLossless =
                !opt.is_ai_remaster &&
                (opt.tier === "lossless" || opt.tier === "hires" || opt.tier === "jymaster");
              const specParts: string[] = [];
              if (opt.sample_rate_hz !== null && opt.sample_rate_hz > 0) {
                specParts.push(
                  bitHint !== undefined
                    ? `${formatSampleRate(opt.sample_rate_hz)} / ${bitHint}`
                    : formatSampleRate(opt.sample_rate_hz),
                );
              } else if (bitHint !== undefined) {
                specParts.push(bitHint);
              }
              if (bitHint === undefined && opt.bitrate_bps !== null && opt.bitrate_bps > 0) {
                specParts.push(formatBitrate(opt.bitrate_bps));
              }
              if (opt.size_bytes !== null && opt.size_bytes > 0) {
                specParts.push(formatFileSize(opt.size_bytes));
              }

              return (
                <button
                  key={opt.tier}
                  type="button"
                  onClick={() => {
                    onSelectTier(opt.tier);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition ${
                    active ? "bg-white/14 text-white" : "hover:bg-white/[0.06]"
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <span>{TIER_LABELS[opt.tier]}</span>
                      {opt.is_ai_remaster ? (
                        <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] text-amber-300">
                          AI
                        </span>
                      ) : isNativeLossless ? (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] text-emerald-300">
                          原生
                        </span>
                      ) : null}
                    </div>
                    {specParts.length > 0 && (
                      <div className="mt-0.5 text-[11px] tabular-nums text-zinc-400">
                        {specParts.join(" · ")}
                      </div>
                    )}
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0 text-emerald-400" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
