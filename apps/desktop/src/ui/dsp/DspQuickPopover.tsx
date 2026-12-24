import { useEffect, useRef, useState } from "react";
import { Check, Maximize2, SlidersHorizontal } from "lucide-react";
import { bitariaApi } from "../../api";
import { CustomSlider, CustomToggle } from "../../components/UiControls";
import { usePluginManager } from "../../plugins/registry";
import type { CrossfeedMode, DspConfig, DspPreset, ReplayGainMode } from "../../types";
import {
  CROSSFEED_OPTIONS,
  DSP_CHANGED_EVENT,
  notifyDspChanged,
  openDspWorkbench,
} from "../../utils/dspResponse";
import { PeqCurveSvg } from "./PeqCurveSvg";

interface DspQuickPopoverProps {
  direction?: "up" | "down";
  align?: "left" | "right";
}

export function DspQuickPopover({
  direction = "up",
  align = "left",
}: DspQuickPopoverProps) {
  const [open, setOpen] = useState(false);
  const [config, setConfig] = useState<DspConfig | null>(null);
  const [presets, setPresets] = useState<DspPreset[]>([]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";

  useEffect(() => {
    let active = true;
    const sync = () => {
      void bitariaApi
        .getDspConfig()
        .then((cfg) => {
          if (active) setConfig(cfg);
        })
        .catch(() => {});
      void bitariaApi
        .getDspPresets()
        .then((list) => {
          if (active) setPresets(list);
        })
        .catch(() => {});
    };
    sync();
    const onDspChanged = (e: Event) => {
      const detail = (e as CustomEvent<DspConfig>).detail;
      if (detail) setConfig(detail);
      void bitariaApi
        .getDspPresets()
        .then((list) => {
          if (active) setPresets(list);
        })
        .catch(() => {});
    };
    window.addEventListener(DSP_CHANGED_EVENT, onDspChanged);
    return () => {
      active = false;
      window.removeEventListener(DSP_CHANGED_EVENT, onDspChanged);
    };
  }, []);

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

  const commit = async (next: DspConfig) => {
    setConfig(next);
    try {
      const saved = await bitariaApi.setDspConfig(next);
      setConfig(saved);
      notifyDspChanged(saved);
    } catch {
      void bitariaApi.getDspConfig().then(setConfig).catch(() => {});
    }
  };

  const applyPreset = (preset: DspPreset) => {
    void commit({ ...preset.config, enabled: true, active_preset_id: preset.id });
  };

  const setCrossfeed = (mode: CrossfeedMode) => {
    if (!config) return;
    void commit({ ...config, enabled: true, crossfeed_mode: mode, active_preset_id: null });
  };

  const setReplayGain = (mode: ReplayGainMode) => {
    if (!config) return;
    void commit({ ...config, enabled: true, replay_gain_mode: mode });
  };

  const handleExpand = () => {
    setOpen(false);
    openDspWorkbench();
  };

  const dspActive = Boolean(config?.enabled);
  const borderCls = isLight ? "border-black/[0.08]" : "border-white/[0.08]";
  const subCls = isLight ? "text-zinc-500" : "text-zinc-400";
  const pillIdle = isLight
    ? "bg-black/[0.04] text-zinc-600 hover:bg-black/[0.08]"
    : "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.10]";

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={dspActive ? "64-bit DSP 已启用 · 点击快速切换或展开控制台" : "DSP 已关闭（位精确直通）"}
        className={
          "ba-btn flex cursor-pointer items-center gap-1 rounded-full px-1.5 py-0.5 " +
          "text-[10px] font-medium transition-colors " +
          (dspActive
            ? "ba-accent-soft"
            : open
              ? isLight
                ? "bg-black/[0.08] text-zinc-900"
                : "bg-white/[0.14] text-zinc-100"
              : isLight
                ? "bg-transparent text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-900"
                : "bg-transparent text-zinc-400 hover:bg-white/[0.10] hover:text-zinc-100")
        }
      >
        <SlidersHorizontal className="h-3 w-3 shrink-0" />
        <span>DSP</span>
      </button>

      {open && config !== null && (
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
              `liquid-glass rounded-2xl p-3.5 ` +
              `${isLight ? "text-zinc-800" : "text-zinc-100"} ` +
              `${direction === "up" ? "ba-popover-up" : "ba-popover-down"}`
            }
          >
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <div className="min-w-0">
              <div className="text-xs font-semibold">64-bit DSP 控制台</div>
              <div className={`text-[10px] ${subCls}`}>
                {dspActive ? "64 位双精度浮点处理中" : "已绕过 · 位精确直通"}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExpand}
                title="展开完整专业 DSP 控制台"
                className={
                  "ba-btn flex cursor-pointer items-center gap-1 rounded-full " +
                  `px-2 py-1 text-[10px] font-medium ${pillIdle}`
                }
              >
                <Maximize2 className="h-3 w-3" />
                <span>展开</span>
              </button>
              <CustomToggle
                checked={dspActive}
                onChange={(enabled) => void commit({ ...config, enabled })}
              />
            </div>
          </div>

          <div className="mb-2.5 space-y-2">
            <PeqCurveSvg
              config={config}
              isLight={isLight}
              compact
              onClickCanvas={handleExpand}
            />
            <div className="grid grid-cols-2 gap-2.5 pt-0.5">
              <div>
                <div className="mb-0.5 flex justify-between text-[10px] tabular-nums">
                  <span className={subCls}>低音</span>
                  <span>
                    {(config.bass_boost_db ?? 0) >= 0 ? "+" : ""}
                    {(config.bass_boost_db ?? 0).toFixed(1)} dB
                  </span>
                </div>
                <CustomSlider
                  min={-12}
                  max={12}
                  step={0.5}
                  value={config.bass_boost_db ?? 0}
                  onChange={(bass_boost_db) =>
                    void commit({
                      ...config,
                      enabled: true,
                      active_preset_id: null,
                      bass_boost_db,
                    })
                  }
                  isLight={isLight}
                />
              </div>
              <div>
                <div className="mb-0.5 flex justify-between text-[10px] tabular-nums">
                  <span className={subCls}>高音</span>
                  <span>
                    {(config.treble_boost_db ?? 0) >= 0 ? "+" : ""}
                    {(config.treble_boost_db ?? 0).toFixed(1)} dB
                  </span>
                </div>
                <CustomSlider
                  min={-12}
                  max={12}
                  step={0.5}
                  value={config.treble_boost_db ?? 0}
                  onChange={(treble_boost_db) =>
                    void commit({
                      ...config,
                      enabled: true,
                      active_preset_id: null,
                      treble_boost_db,
                    })
                  }
                  isLight={isLight}
                />
              </div>
            </div>
          </div>

          <div className={`border-t pt-2 ${borderCls}`}>
            <div className={`mb-1.5 text-[10px] font-medium ${subCls}`}>快速预设</div>
            <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
              {presets.map((preset) => {
                const selected = dspActive && config.active_preset_id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={
                      "ba-btn flex w-full cursor-pointer items-center justify-between " +
                      "rounded-xl px-2.5 py-1.5 text-left text-xs " +
                      (selected
                        ? "ba-accent-soft font-medium"
                        : isLight
                          ? "text-zinc-700 hover:bg-black/[0.05]"
                          : "text-zinc-200 hover:bg-white/[0.06]")
                    }
                  >
                    <span className="truncate">{preset.name}</span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`mt-2.5 border-t pt-2 ${borderCls}`}>
            <div className={`mb-1.5 text-[10px] font-medium ${subCls}`}>耳机声场（BS2B）</div>
            <div className="grid grid-cols-4 gap-1">
              {CROSSFEED_OPTIONS.map((opt) => {
                const active = dspActive && config.crossfeed_mode === opt.value;
                const shortLabel =
                  opt.value === "off"
                    ? "关"
                    : opt.value === "default"
                      ? "标准"
                      : opt.value === "chu_moy"
                        ? "Moy"
                        : "Meier";
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCrossfeed(opt.value)}
                    className={`ba-btn cursor-pointer rounded-lg px-1.5 py-1 text-[10px] ${
                      active ? "ba-accent-soft font-semibold" : pillIdle
                    }`}
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={`mt-2.5 border-t pt-2 ${borderCls}`}>
            <div className={`mb-1.5 text-[10px] font-medium ${subCls}`}>回放增益 2.0（EBU R128）</div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { value: "off", label: "关闭" },
                  { value: "track", label: "单曲" },
                  { value: "album", label: "专辑" },
                ] as const
              ).map((opt) => {
                const active = dspActive && config.replay_gain_mode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setReplayGain(opt.value)}
                    className={`ba-btn cursor-pointer rounded-lg px-2 py-1 text-[10px] ${
                      active ? "ba-accent-soft font-semibold" : pillIdle
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
