import { Activity, AudioWaveform, Gauge, Headphones, SlidersHorizontal } from "lucide-react";
import type { DspConfig } from "../../types";

export type DspModuleId = "replay_gain" | "headroom" | "peq" | "crossfeed" | "output";

interface DspSignalChainSidebarProps {
  config: DspConfig;
  activeModule: DspModuleId;
  isLight: boolean;
  onSelectModule: (id: DspModuleId) => void;
  onToggleModule: (id: DspModuleId) => void;
}

export function DspSignalChainSidebar({
  config,
  activeModule,
  isLight,
  onSelectModule,
  onToggleModule,
}: DspSignalChainSidebarProps) {
  const activePeqCount = config.peq_bands.filter(
    (b) => b.enabled && (b.filter_type === "low_pass" || b.filter_type === "high_pass" || Math.abs(b.gain_db) > 0.01),
  ).length;

  const items: {
    id: DspModuleId;
    title: string;
    summary: string;
    enabled: boolean;
    icon: typeof Activity;
  }[] = [
    {
      id: "replay_gain",
      title: "回放增益 2.0",
      summary:
        config.replay_gain_mode === "off"
          ? "已关闭"
          : config.replay_gain_mode === "track"
            ? "单曲 · -18 LUFS"
            : "专辑 · -18 LUFS",
      enabled: config.replay_gain_mode !== "off",
      icon: AudioWaveform,
    },
    {
      id: "headroom",
      title: "前级与余量",
      summary:
        `前级 ${config.preamp_db >= 0 ? "+" : ""}${config.preamp_db.toFixed(1)} / ` +
        `余量 ${config.headroom_db.toFixed(1)} dB`,
      enabled: Math.abs(config.preamp_db) > 0.01 || Math.abs(config.headroom_db) > 0.01,
      icon: Gauge,
    },
    {
      id: "peq",
      title: "参数均衡器 (PEQ)",
      summary: config.peq_enabled ? `${activePeqCount} / ${config.peq_bands.length} 段生效` : "已旁路",
      enabled: config.peq_enabled,
      icon: SlidersHorizontal,
    },
    {
      id: "crossfeed",
      title: "耳机声场 (BS2B)",
      summary:
        config.crossfeed_mode === "off"
          ? "原始立体声"
          : config.crossfeed_mode === "default"
            ? "标准 700 Hz"
            : config.crossfeed_mode === "chu_moy"
              ? "Chu Moy"
              : "Jan Meier",
      enabled: config.crossfeed_mode !== "off",
      icon: Headphones,
    },
    {
      id: "output",
      title: "声道与输出级",
      summary: `${config.limiter_enabled ? "限幅" : "无限幅"} · ${config.dither_enabled ? "TPDF" : "直出"}`,
      enabled: config.limiter_enabled || config.dither_enabled || Math.abs(config.balance) > 0.01,
      icon: Activity,
    },
  ];

  return (
    <div className="flex w-full shrink-0 flex-col gap-1.5 lg:w-56">
      <div
        className={
          "px-1 text-[10px] font-semibold uppercase tracking-[0.16em] " +
          (isLight ? "text-zinc-500" : "text-zinc-400")
        }
      >
        64-BIT 信号链
      </div>
      <div className="relative flex flex-col gap-1.5">
        {items.map((item, idx) => {
          const Icon = item.icon;
          const selected = activeModule === item.id;
          const lit = config.enabled && item.enabled;
          return (
            <div key={item.id} className="relative">
              {idx < items.length - 1 && (
                <span
                  className={`pointer-events-none absolute left-5 top-full z-0 h-2 w-px ${
                    isLight ? "bg-black/15" : "bg-white/15"
                  }`}
                />
              )}
              <div
                onClick={() => onSelectModule(item.id)}
                className={
                  "relative z-10 flex cursor-pointer items-center justify-between gap-2 " +
                  "rounded-xl border px-3 py-2.5 transition " +
                  (selected
                    ? "ba-accent-soft border-[var(--ba-accent)]/40"
                    : isLight
                      ? "border-black/[0.07] bg-black/[0.025] text-zinc-700 hover:bg-black/[0.05]"
                      : "border-white/[0.07] bg-white/[0.03] text-zinc-200 hover:bg-white/[0.06]")
                }
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                      lit
                        ? "ba-accent-solid"
                        : isLight
                          ? "bg-black/[0.07] text-zinc-500"
                          : "bg-white/[0.08] text-zinc-400"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">{item.title}</div>
                    <div className={`truncate text-[10px] tabular-nums ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
                      {item.summary}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  title={item.enabled ? "旁路此模块" : "启用此模块"}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleModule(item.id);
                  }}
                  className={
                    "h-2.5 w-2.5 shrink-0 cursor-pointer rounded-full transition " +
                    (lit
                      ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                      : isLight
                        ? "bg-zinc-300 hover:bg-zinc-400"
                        : "bg-zinc-600 hover:bg-zinc-400")
                  }
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
