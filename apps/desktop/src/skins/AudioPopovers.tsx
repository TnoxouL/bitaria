import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Speaker, Sparkles } from "lucide-react";
import { usePluginManager } from "../plugins/registry";
import type {
  AudioQualityTier,
  AuthoritativeStreamFormat,
  PlayableItem,
  PlaybackPhase,
  SignalPathSnapshot,
  TrackQualityOption,
} from "../types";
import {
  formatBitrate,
  formatFileSize,
  formatSampleRate,
  formatStreamBitDepthDetail,
  formatStreamPrecisionSummary,
  isLossyCodec,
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

const TIER_SHORT_LABELS: Record<AudioQualityTier, string> = {
  standard: "STD",
  higher: "HQ",
  exhigh: "HQ+",
  lossless: "SQ",
  hires: "HR",
  jyeffect: "臻音",
  sky: "环绕",
  vivid: "全景",
  dolby: "Dolby",
  jymaster: "母带",
};

const TIER_BIT_HINT: Partial<Record<AudioQualityTier, string>> = {
  hires: "24-bit",
  jyeffect: "24-bit",
  jymaster: "24-bit",
};

const AI_TIERS = new Set<AudioQualityTier>(["jyeffect", "sky", "vivid", "dolby", "jymaster"]);

interface SignalPathPopoverProps {
  phase: PlaybackPhase;
  currentItem: PlayableItem | null;
  signalPath: SignalPathSnapshot;
  direction?: "up" | "down";
  align?: "left" | "right";
}

export function SignalPathPopover({
  signalPath,
  direction = "down",
  align = "right",
}: SignalPathPopoverProps) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";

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
  const isDirect = signalPath.external_host_connected;
  const dotClass = isDirect
    ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]"
    : "bg-zinc-400";
  const rateCompact =
    fmt !== null
      ? fmt.sample_rate_hz % 1000 === 0
        ? `${fmt.sample_rate_hz / 1000}k`
        : `${(fmt.sample_rate_hz / 1000).toFixed(1)}k`
      : "";
  const specSummary =
    fmt !== null
      ? isLossyCodec(fmt.codec_name)
        ? `${rateCompact}·${fmt.codec_name.trim().toUpperCase()}`
        : `${rateCompact}/${fmt.valid_bits}b`
      : isDirect
        ? "直通"
        : "默认";

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={
          "ba-btn flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full " +
          "px-1.5 py-0.5 text-[10px] font-medium " +
          (open
            ? isLight
              ? "bg-black/[0.08] text-zinc-900"
              : "bg-white/[0.14] text-zinc-100"
            : isLight
              ? "bg-transparent text-zinc-600 hover:bg-black/[0.06] hover:text-zinc-950"
              : "bg-transparent text-zinc-300 hover:bg-white/[0.10] hover:text-white")
        }
        title={
          fmt !== null
            ? formatStreamPrecisionSummary(fmt.sample_rate_hz, fmt.valid_bits, fmt.codec_name)
            : "查看音频输出状态"
        }
      >
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
        <span className="tabular-nums">{specSummary}</span>
      </button>

      {open && (
        <div
          data-ba-popover-open="true"
          className={
            `absolute z-50 w-64 ` +
            `${direction === "up" ? "bottom-full pb-2.5" : "top-full pt-2.5"} ` +
            `${align === "right" ? "right-0" : "left-0"}`
          }
        >
          <div
            className={
              `liquid-glass rounded-2xl p-3.5 text-zinc-100 ` +
              `${direction === "up" ? "ba-popover-up" : "ba-popover-down"}`
            }
          >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Speaker className="h-3.5 w-3.5 text-zinc-300" />
              <span>音频输出</span>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                isDirect ? "bg-emerald-500/20 text-emerald-300" : "bg-white/10 text-zinc-300"
              }`}
            >
              {isDirect ? "DacLock 直通" : "系统默认共享"}
            </span>
          </div>

          <div className="mt-2.5 space-y-2 text-xs">
            <div className="rounded-xl bg-white/[0.04] px-3 py-2">
              <div className="text-[10px] text-zinc-500">音频规格</div>
              <div className="mt-0.5 tabular-nums font-medium text-zinc-100">
                {fmt !== null
                  ? `${fmt.codec_name} · ${formatSampleRate(fmt.sample_rate_hz)} · ${formatStreamBitDepthDetail(
                      fmt.valid_bits,
                      fmt.bit_depth,
                      fmt.codec_name,
                    )}`
                  : "暂无播放流"}
              </div>
            </div>

            <div
              className="rounded-xl bg-white/[0.04] px-3 py-2"
              title={
                signalPath.dsp?.active
                  ? "当前经过 64-bit 浮点 DSP 链路处理"
                  : "已绕过 DSP，原始 PCM 样本直接输出"
              }
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-zinc-500">DSP</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                    signalPath.dsp?.active
                      ? "ba-accent-soft"
                      : "bg-emerald-500/15 text-emerald-300"
                  }`}
                >
                  {signalPath.dsp?.active ? "64-bit 增强" : "位精确直通"}
                </span>
              </div>
              {signalPath.dsp?.active && signalPath.dsp.active_nodes.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {signalPath.dsp.active_nodes.map((node, idx) => (
                    <span
                      key={idx}
                      className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-zinc-200"
                    >
                      {node}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div
              className="flex items-center justify-between px-1 text-[11px] text-zinc-400"
              title={
                isDirect
                  ? "DacLock 独占直通已连接"
                  : signalPath.host_diagnostic || "未检测到运行中的 DacLock"
              }
            >
              <span>输出链路</span>
              <span className="tabular-nums text-zinc-300">
                {isDirect
                  ? `硬件时钟 ${formatSampleRate(signalPath.hardware_sample_rate_hz)}`
                  : "DacLock 未连接"}
              </span>
            </div>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface QualityPopoverProps {
  currentTier: AudioQualityTier;
  authoritativeFormat?: AuthoritativeStreamFormat | null;
  availableQualities: TrackQualityOption[] | null;
  showAiQualities: boolean;
  onSelectTier: (tier: AudioQualityTier) => void;
  onToggleAi: (enabled: boolean) => void;
  direction?: "up" | "down";
  align?: "left" | "right";
}

function resolveActualPlayingTier(
  fmt: AuthoritativeStreamFormat | null | undefined,
  preferredTier: AudioQualityTier,
  fallbackTier: AudioQualityTier,
  availableQualities: TrackQualityOption[] | null,
): AudioQualityTier {
  if (!fmt) return fallbackTier;
  if (isLossyCodec(fmt.codec_name)) {
    if (preferredTier === "standard" || preferredTier === "higher" || preferredTier === "exhigh") {
      return preferredTier;
    }
    return "exhigh";
  }
  const hasTier = (tier: AudioQualityTier) =>
    availableQualities === null ||
    availableQualities.length === 0 ||
    availableQualities.some((q) => q.tier === tier);

  const highRate = fmt.sample_rate_hz > 48_000;
  const highBits = fmt.valid_bits >= 24;
  if (fmt.sample_rate_hz >= 192_000) {
    return preferredTier === "jymaster" && hasTier("jymaster") ? "jymaster" : "hires";
  }
  if (highRate) {
    if (preferredTier === "jymaster" && fmt.sample_rate_hz >= 96_000 && hasTier("jymaster")) {
      return "jymaster";
    }
    if (
      (preferredTier === "sky" || preferredTier === "jyeffect" || preferredTier === "vivid") &&
      hasTier(preferredTier)
    ) {
      return preferredTier;
    }
    return hasTier("hires") ? "hires" : fallbackTier;
  }
  if (highBits) {
    if (
      (preferredTier === "sky" ||
        preferredTier === "jyeffect" ||
        preferredTier === "vivid" ||
        preferredTier === "jymaster") &&
      hasTier(preferredTier)
    ) {
      return preferredTier;
    }
    if (preferredTier === "hires" && hasTier("hires")) {
      return "hires";
    }
  }
  return "lossless";
}

export function QualityPopover({
  currentTier,
  authoritativeFormat,
  availableQualities,
  showAiQualities,
  onSelectTier,
  onToggleAi,
  direction = "up",
  align = "right",
}: QualityPopoverProps) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";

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
  const nativeOrder: AudioQualityTier[] = ["jymaster", "hires", "lossless", "exhigh", "higher", "standard"];
  const hasCurrent =
    availableQualities === null ||
    availableQualities.length === 0 ||
    availableQualities.some((o) => o.tier === currentTier);
  const catalogTier: AudioQualityTier = hasCurrent
    ? currentTier
    : (nativeOrder.find((t) => availableQualities.some((o) => o.tier === t)) ??
        availableQualities[0]?.tier ??
        currentTier);
  const effectiveTier: AudioQualityTier = resolveActualPlayingTier(
    authoritativeFormat,
    currentTier,
    catalogTier,
    availableQualities,
  );
  const isDowngraded = effectiveTier !== currentTier;
  const actualLabel = TIER_LABELS[effectiveTier] ?? effectiveTier;
  const prefLabel = TIER_LABELS[currentTier] ?? currentTier;

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={
          "ba-btn group/q flex cursor-pointer items-center gap-0.5 whitespace-nowrap rounded-full " +
          "px-1.5 py-0.5 text-[10px] font-semibold tracking-wider " +
          (open
            ? isLight
              ? "bg-black/[0.08] text-zinc-900"
              : "bg-white/[0.14] text-zinc-100"
            : isLight
              ? "bg-transparent text-zinc-600 hover:bg-black/[0.06] hover:text-zinc-950"
              : "bg-transparent text-zinc-300 hover:bg-white/[0.10] hover:text-white")
        }
        title={
          isDowngraded
            ? `当前实际音质：${actualLabel}（目标偏好：${prefLabel}）`
            : `当前音质：${actualLabel}`
        }
      >
        <span>{TIER_SHORT_LABELS[effectiveTier] ?? TIER_LABELS[effectiveTier] ?? effectiveTier}</span>
        <ChevronDown
          className={`h-2.5 w-2.5 transition-all duration-200 ${
            open ? "rotate-180 opacity-85" : "opacity-45 group-hover/q:opacity-85"
          }`}
        />
      </button>

      {open && (
        <div
          data-ba-popover-open="true"
          className={
            `absolute z-50 w-80 ` +
            `${direction === "up" ? "bottom-full pb-2.5" : "top-full pt-2.5"} ` +
            `${align === "right" ? "right-0" : "left-0"}`
          }
        >
          <div
            className={
              `liquid-glass rounded-2xl p-3.5 text-zinc-100 ` +
              `${direction === "up" ? "ba-popover-up" : "ba-popover-down"}`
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

          <div
            style={{ scrollbarGutter: "auto" }}
            className="max-h-72 space-y-1 overflow-y-auto pr-0.5"
          >
            {visible.map((opt) => {
              const active = opt.tier === effectiveTier;
              const isPreferred = isDowngraded && opt.tier === currentTier;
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
                      {isPreferred && (
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] text-zinc-300">
                          偏好
                        </span>
                      )}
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
        </div>
      )}
    </div>
  );
}
