import { useEffect, useRef, useState } from "react";
import { Check, SlidersHorizontal } from "lucide-react";
import { bitariaApi } from "../../api";
import { CustomToggle } from "../../components/UiControls";
import { usePluginManager } from "../../plugins/registry";
import type { CrossfeedMode, DspConfig, DspPreset } from "../../types";
import { CROSSFEED_OPTIONS, DSP_CHANGED_EVENT, notifyDspChanged } from "../../utils/dspResponse";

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
    void commit({
      ...preset.config,
      enabled: true,
      active_preset_id: preset.id,
    });
  };

  const toggleEnabled = (enabled: boolean) => {
    if (!config) return;
    void commit({ ...config, enabled });
  };

  const setCrossfeed = (mode: CrossfeedMode) => {
    if (!config) return;
    void commit({ ...config, enabled: true, crossfeed_mode: mode, active_preset_id: null });
  };

  const dspActive = Boolean(config?.enabled);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={dspActive ? "64-bit DSP 已启用 · 点击切换预设" : "DSP 已关闭（位精确直通）"}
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
          className={
            `liquid-glass absolute z-50 w-72 rounded-2xl p-3.5 ` +
            `${isLight ? "text-zinc-800" : "text-zinc-100"} ` +
            `${direction === "up" ? "ba-popover-up bottom-full mb-2.5" : "ba-popover-down top-full mt-2.5"} ` +
            `${align === "right" ? "right-0" : "left-0"}`
          }
        >
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <div>
              <div className="text-xs font-semibold">64 位发烧级 DSP</div>
              <div className={`text-[10px] ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
                {dspActive ? "64-bit 双精度浮点处理中" : "已绕过 · 位精确直通"}
              </div>
            </div>
            <CustomToggle checked={dspActive} onChange={toggleEnabled} />
          </div>

          <div
            className={`border-t pt-2.5 ${isLight ? "border-black/[0.08]" : "border-white/[0.08]"}`}
          >
            <div className={`mb-1.5 text-[10px] font-medium ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
              快速预设
            </div>
            <div className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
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

          <div
            className={`mt-2.5 border-t pt-2.5 ${isLight ? "border-black/[0.08]" : "border-white/[0.08]"}`}
          >
            <div className={`mb-1.5 text-[10px] font-medium ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
              耳机声场交叉馈送（BS2B）
            </div>
            <div className="grid grid-cols-2 gap-1">
              {CROSSFEED_OPTIONS.map((opt) => {
                const active = dspActive && config.crossfeed_mode === opt.value;
                const shortLabel =
                  opt.value === "off"
                    ? "关闭"
                    : opt.value === "default"
                      ? "标准"
                      : opt.value === "chu_moy"
                        ? "Chu Moy"
                        : "Jan Meier";
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCrossfeed(opt.value)}
                    className={
                      "ba-btn cursor-pointer rounded-lg px-2 py-1 text-[11px] " +
                      (active
                        ? "ba-accent-soft font-medium"
                        : isLight
                          ? "bg-black/[0.04] text-zinc-600 hover:bg-black/[0.08]"
                          : "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.10]")
                    }
                  >
                    {shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className={`mt-2.5 border-t pt-2 text-[10px] ${
              isLight ? "border-black/[0.08] text-zinc-500" : "border-white/[0.08] text-zinc-400"
            }`}
          >
            完整 10 段 PEQ 曲线与 AutoEQ 导入请前往「设置 → 插件与商店 → 64 位发烧级 DSP」
          </div>
        </div>
      )}
    </div>
  );
}
