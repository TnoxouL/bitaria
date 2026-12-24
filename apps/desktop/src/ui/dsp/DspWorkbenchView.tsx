import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Copy,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { bitariaApi } from "../../api";
import { CustomSelect, CustomSlider, CustomToggle } from "../../components/UiControls";
import { usePluginManager } from "../../plugins/registry";
import type {
  CrossfeedMode,
  DspConfig,
  DspPreset,
  PeqBand,
  PeqFilterType,
  ReplayGainMode,
} from "../../types";
import {
  CROSSFEED_OPTIONS,
  DSP_CHANGED_EVENT,
  estimatePeakGainDb,
  FILTER_TYPE_OPTIONS,
  formatFreqLabel,
  notifyDspChanged,
  OPEN_DSP_WORKBENCH_EVENT,
  REPLAY_GAIN_MODE_OPTIONS,
} from "../../utils/dspResponse";
import { DspSignalChainSidebar, type DspModuleId } from "./DspSignalChainSidebar";
import { PeqCurveSvg } from "./PeqCurveSvg";

interface DspWorkbenchViewProps {
  onNotice?: (message: string) => void;
  onClose?: () => void;
}

export function DspWorkbenchView({ onNotice, onClose }: DspWorkbenchViewProps) {
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const [config, setConfig] = useState<DspConfig | null>(null);
  const [presets, setPresets] = useState<DspPreset[]>([]);
  const [activeModule, setActiveModule] = useState<DspModuleId>("peq");
  const [selectedBand, setSelectedBand] = useState(0);
  const [abSlot, setAbSlot] = useState<"A" | "B">("A");
  const [slotAConfig, setSlotAConfig] = useState<DspConfig | null>(null);
  const [slotBConfig, setSlotBConfig] = useState<DspConfig | null>(null);
  const [undoStack, setUndoStack] = useState<DspConfig[]>([]);
  const [redoStack, setRedoStack] = useState<DspConfig[]>([]);
  const [presetName, setPresetName] = useState("");
  const [showAutoEq, setShowAutoEq] = useState(false);
  const [autoEqText, setAutoEqText] = useState("");
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    void bitariaApi
      .getDspConfig()
      .then((cfg) => {
        if (!alive) return;
        setConfig(cfg);
        setSlotAConfig(cfg);
        setSlotBConfig(cfg);
      })
      .catch(() => {});
    void bitariaApi
      .getDspPresets()
      .then((list) => {
        if (alive) setPresets(list);
      })
      .catch(() => {});
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<DspConfig>).detail;
      if (detail) setConfig(detail);
    };
    window.addEventListener(DSP_CHANGED_EVENT, onChanged);
    return () => {
      alive = false;
      window.removeEventListener(DSP_CHANGED_EVENT, onChanged);
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const commitConfig = (next: DspConfig, immediate = false, recordHistory = true) => {
    if (config && recordHistory) {
      setUndoStack((prev) => [...prev.slice(-29), config]);
      setRedoStack([]);
    }
    setConfig(next);
    if (abSlot === "A") setSlotAConfig(next);
    else setSlotBConfig(next);

    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    const send = () => {
      void bitariaApi
        .setDspConfig(next)
        .then((saved) => notifyDspChanged(saved))
        .catch((err) => onNotice?.(`保存 DSP 配置失败：${String(err)}`));
    };
    if (immediate) send();
    else saveTimerRef.current = window.setTimeout(send, 35);
  };

  const handleUndo = () => {
    if (!config || undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-29), config]);
    commitConfig(prev, true, false);
  };

  const handleRedo = () => {
    if (!config || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-29), config]);
    commitConfig(next, true, false);
  };

  const switchAb = (target: "A" | "B") => {
    if (!config || target === abSlot) return;
    if (target === "A") {
      setSlotBConfig(config);
      const next = slotAConfig ?? config;
      setAbSlot("A");
      commitConfig(next, true, false);
    } else {
      setSlotAConfig(config);
      const next = slotBConfig ?? config;
      setAbSlot("B");
      commitConfig(next, true, false);
    }
  };

  const copyAToB = () => {
    if (!config) return;
    if (abSlot === "A") {
      setSlotBConfig(config);
      onNotice?.("已将当前 A 槽参数复制到 B 槽，可切换 B 进行微调对比");
    } else {
      setSlotAConfig(config);
      onNotice?.("已将当前 B 槽参数复制到 A 槽");
    }
  };

  const peakDb = useMemo(() => (config ? estimatePeakGainDb(config) : 0), [config]);

  if (!config) {
    return (
      <div className={`py-12 text-center text-xs ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
        正在加载 64 位 DSP 控制台...
      </div>
    );
  }

  const safeIdx = Math.min(selectedBand, Math.max(0, config.peq_bands.length - 1));
  const currentBand = config.peq_bands[safeIdx];
  const subText = isLight ? "text-zinc-500" : "text-zinc-400";
  const panelCls = isLight
    ? "rounded-2xl border border-black/[0.08] bg-black/[0.025] p-3.5"
    : "rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3.5";
  const btnGhost = isLight
    ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09]"
    : "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]";

  const updateBand = (index: number, patch: Partial<PeqBand>, record = false) => {
    const nextBands = config.peq_bands.map((b, i) => (i === index ? { ...b, ...patch } : b));
    commitConfig({ ...config, active_preset_id: null, peq_bands: nextBands }, false, record);
  };

  const addBandAt = (freqHz: number, gainDb: number) => {
    if (config.peq_bands.length >= 24) {
      onNotice?.("最多支持 24 段参数均衡器");
      return;
    }
    const nextBands: PeqBand[] = [
      ...config.peq_bands,
      { enabled: true, filter_type: "peaking", freq_hz: freqHz, gain_db: gainDb, q: 1.41 },
    ];
    setSelectedBand(nextBands.length - 1);
    commitConfig({ ...config, enabled: true, peq_enabled: true, active_preset_id: null, peq_bands: nextBands }, true);
  };

  const removeBand = (index: number) => {
    if (config.peq_bands.length <= 1) return;
    const nextBands = config.peq_bands.filter((_, i) => i !== index);
    setSelectedBand(Math.max(0, index - 1));
    commitConfig({ ...config, active_preset_id: null, peq_bands: nextBands }, true);
  };

  const handleToggleModule = (id: DspModuleId) => {
    if (id === "peq") {
      commitConfig({ ...config, enabled: true, peq_enabled: !config.peq_enabled }, true);
    } else if (id === "replay_gain") {
      commitConfig(
        {
          ...config,
          enabled: true,
          replay_gain_mode: config.replay_gain_mode === "off" ? "track" : "off",
        },
        true,
      );
    } else if (id === "crossfeed") {
      commitConfig(
        {
          ...config,
          enabled: true,
          crossfeed_mode: config.crossfeed_mode === "off" ? "chu_moy" : "off",
        },
        true,
      );
    } else if (id === "headroom") {
      const zero = Math.abs(config.headroom_db) > 0.01;
      commitConfig({ ...config, headroom_db: zero ? 0 : -3.0 }, true);
    } else if (id === "output") {
      commitConfig({ ...config, limiter_enabled: !config.limiter_enabled }, true);
    }
  };

  const applyPreset = (id: string) => {
    const found = presets.find((p) => p.id === id);
    if (!found) return;
    setSelectedBand(0);
    commitConfig({ ...found.config, enabled: true, active_preset_id: found.id }, true);
    onNotice?.(`已切换预设：${found.name}`);
  };

  const handleSavePreset = async () => {
    const clean = presetName.trim();
    if (!clean) {
      onNotice?.("请先输入预设名称");
      return;
    }
    try {
      const id = `custom-${Date.now()}`;
      const list = await bitariaApi.saveDspPreset({
        id,
        name: clean,
        category: "自定义",
        builtin: false,
        config: { ...config, active_preset_id: id },
      });
      setPresets(list);
      setPresetName("");
      commitConfig({ ...config, active_preset_id: id }, true, false);
      onNotice?.(`已保存预设「${clean}」`);
    } catch (err) {
      onNotice?.(`保存预设失败：${String(err)}`);
    }
  };

  const handleDeletePreset = async (id: string) => {
    try {
      const list = await bitariaApi.deleteDspPreset(id);
      setPresets(list);
      if (config.active_preset_id === id) {
        commitConfig({ ...config, active_preset_id: null }, true, false);
      }
      onNotice?.("已删除自定义预设");
    } catch (err) {
      onNotice?.(`删除预设失败：${String(err)}`);
    }
  };

  const handleImportAutoEq = async () => {
    if (!autoEqText.trim()) return;
    try {
      const res = await bitariaApi.parseAutoeqText(autoEqText);
      setSelectedBand(0);
      setShowAutoEq(false);
      setAutoEqText("");
      commitConfig(
        {
          ...config,
          enabled: true,
          peq_enabled: true,
          active_preset_id: null,
          preamp_db: res.preamp_db,
          peq_bands: res.bands,
        },
        true,
      );
      onNotice?.(`已导入 AutoEQ：${res.bands.length} 段，Preamp ${res.preamp_db.toFixed(1)} dB`);
    } catch (err) {
      onNotice?.(`AutoEQ 解析失败：${String(err)}`);
    }
  };

  const activePreset = presets.find((p) => p.id === config.active_preset_id);

  return (
    <div className="flex flex-col gap-3.5">
      <div className={`${panelCls} flex flex-wrap items-center justify-between gap-2.5`}>
        <div className="flex flex-wrap items-center gap-2.5">
          <CustomToggle
            checked={config.enabled}
            onChange={(enabled) => commitConfig({ ...config, enabled }, true)}
          />
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              config.enabled ? "ba-accent-soft" : "bg-emerald-500/15 text-emerald-400"
            }`}
          >
            {config.enabled ? "64-bit DSP 已激活" : "位精确直通（已绕过）"}
          </span>

          <div
            className={`inline-flex items-center rounded-full p-0.5 text-[11px] ${
              isLight ? "bg-black/[0.06]" : "bg-white/[0.06]"
            }`}
          >
            {(["A", "B"] as const).map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => switchAb(slot)}
                className={`ba-btn cursor-pointer rounded-full px-2.5 py-0.5 font-semibold ${
                  abSlot === slot ? "ba-accent-solid" : subText
                }`}
              >
                {slot}
              </button>
            ))}
            <button
              type="button"
              onClick={copyAToB}
              title="将当前槽位复制到另一槽位便于对比"
              className={`ba-btn cursor-pointer rounded-full px-2 py-0.5 ${subText}`}
            >
              <Copy className="h-3 w-3" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="撤销"
              className={`ba-btn cursor-pointer rounded-full p-1.5 disabled:opacity-35 ${btnGhost}`}
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="重做"
              className={`ba-btn cursor-pointer rounded-full p-1.5 disabled:opacity-35 ${btnGhost}`}
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <CustomSelect
            value={config.active_preset_id ?? "__custom"}
            options={[
              ...presets.map((p) => ({
                value: p.id,
                label: `${p.name}${p.builtin ? "" : " · 自定义"}`,
              })),
              ...(config.active_preset_id === null
                ? [{ value: "__custom", label: "当前未保存微调" }]
                : []),
            ]}
            onChange={(v) => {
              if (v !== "__custom") applyPreset(v);
            }}
            isLight={isLight}
          />
          {activePreset && !activePreset.builtin && (
            <button
              type="button"
              onClick={() => void handleDeletePreset(activePreset.id)}
              title="删除当前自定义预设"
              className="ba-btn cursor-pointer rounded-full bg-rose-500/15 p-1.5 text-rose-400 hover:bg-rose-500/25"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowAutoEq((v) => !v)}
            className={`ba-btn flex cursor-pointer items-center gap-1 rounded-full px-3 py-1.5 text-xs ${
              showAutoEq ? "ba-accent-soft font-medium" : btnGhost
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>AutoEQ</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const flat = presets.find((p) => p.id === "flat");
              if (flat) commitConfig({ ...flat.config, enabled: config.enabled }, true);
            }}
            title="重置为平直曲线"
            className={`ba-btn cursor-pointer rounded-full p-1.5 ${btnGhost}`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="关闭控制台"
              className={`ba-btn cursor-pointer rounded-full p-1.5 ${btnGhost}`}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {showAutoEq && (
        <div className={`${panelCls} space-y-2`}>
          <textarea
            rows={4}
            value={autoEqText}
            onChange={(e) => setAutoEqText(e.target.value)}
            placeholder={
              "粘贴 EqualizerAPO / AutoEQ 参数文本，例如：\n" +
              "Preamp: -6.2 dB\nFilter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70"
            }
            className={`w-full rounded-xl border p-2.5 font-mono text-xs outline-none ${
              isLight
                ? "border-black/10 bg-white text-zinc-800"
                : "border-white/10 bg-black/35 text-zinc-100"
            }`}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="另存当前配置为预设..."
                className={`w-44 rounded-full border px-3 py-1 text-xs outline-none ${
                  isLight
                    ? "border-black/10 bg-white text-zinc-800"
                    : "border-white/10 bg-white/[0.05] text-zinc-100"
                }`}
              />
              <button
                type="button"
                onClick={() => void handleSavePreset()}
                className={`ba-btn flex cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-xs ${btnGhost}`}
              >
                <Save className="h-3 w-3" />
                <span>保存预设</span>
              </button>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowAutoEq(false)}
                className={`ba-btn cursor-pointer rounded-full px-3 py-1 text-xs ${subText}`}
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleImportAutoEq()}
                className="ba-btn ba-accent-solid cursor-pointer rounded-full px-4 py-1 text-xs font-medium"
              >
                解析并应用 AutoEQ
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col gap-3.5 lg:flex-row">
        <DspSignalChainSidebar
          config={config}
          activeModule={activeModule}
          isLight={isLight}
          onSelectModule={setActiveModule}
          onToggleModule={handleToggleModule}
        />

        <div className="min-w-0 flex-1 space-y-3">
          {activeModule === "peq" && (
            <div className={`${panelCls} space-y-3`}>
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold">
                  参数均衡器画布（PEQ · {config.peq_bands.length} 段）
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => addBandAt(1000, 0)}
                    className={
                      "ba-btn flex cursor-pointer items-center gap-1 rounded-full " +
                      `px-2.5 py-1 text-xs ${btnGhost}`
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>新增频段</span>
                  </button>
                  <CustomToggle
                    checked={config.peq_enabled}
                    onChange={(peq_enabled) => commitConfig({ ...config, peq_enabled }, true)}
                  />
                </div>
              </div>

              <PeqCurveSvg
                config={config}
                isLight={isLight}
                selectedIdx={safeIdx}
                onSelectBand={setSelectedBand}
                onDragBand={(idx, freqHz, gainDb) =>
                  updateBand(idx, { freq_hz: freqHz, gain_db: gainDb }, false)
                }
                onWheelQ={(idx, q) => updateBand(idx, { q }, false)}
                onAddBandAt={addBandAt}
              />

              <div className="flex flex-wrap gap-1.5">
                {config.peq_bands.map((band, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedBand(idx)}
                    className={`ba-btn cursor-pointer rounded-xl px-2 py-1 text-center text-[11px] tabular-nums ${
                      idx === safeIdx ? "ba-accent-soft font-semibold" : btnGhost
                    }`}
                  >
                    <div>{formatFreqLabel(band.freq_hz)}</div>
                    <div className={`text-[10px] ${band.enabled ? "" : "opacity-40"}`}>
                      {band.gain_db >= 0 ? `+${band.gain_db.toFixed(1)}` : band.gain_db.toFixed(1)}
                    </div>
                  </button>
                ))}
              </div>

              {currentBand && (
                <div
                  className={`grid grid-cols-1 gap-3 rounded-xl p-3 md:grid-cols-3 ${
                    isLight ? "bg-black/[0.03]" : "bg-white/[0.03]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 md:col-span-3">
                    <div className="flex items-center gap-2 text-xs font-medium">
                      <span>频段 #{safeIdx + 1}</span>
                      <CustomSelect
                        value={currentBand.filter_type}
                        options={FILTER_TYPE_OPTIONS}
                        onChange={(v) =>
                          updateBand(safeIdx, { filter_type: v as PeqFilterType }, true)
                        }
                        isLight={isLight}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <CustomToggle
                        checked={currentBand.enabled}
                        onChange={(enabled) => updateBand(safeIdx, { enabled }, true)}
                      />
                      {config.peq_bands.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeBand(safeIdx)}
                          className={
                            "ba-btn cursor-pointer rounded-full bg-rose-500/15 p-1.5 " +
                            "text-rose-400 hover:bg-rose-500/25"
                          }
                          title="删除此频段"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] tabular-nums">
                      <span className={subText}>频率</span>
                      <span>{Math.round(currentBand.freq_hz)} Hz</span>
                    </div>
                    <CustomSlider
                      min={20}
                      max={20000}
                      step={5}
                      value={Math.round(currentBand.freq_hz)}
                      onChange={(freq_hz) => updateBand(safeIdx, { freq_hz })}
                      isLight={isLight}
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] tabular-nums">
                      <span className={subText}>增益</span>
                      <span>
                        {currentBand.gain_db >= 0 ? "+" : ""}
                        {currentBand.gain_db.toFixed(1)} dB
                      </span>
                    </div>
                    <CustomSlider
                      min={-15}
                      max={15}
                      step={0.5}
                      value={currentBand.gain_db}
                      onChange={(gain_db) => updateBand(safeIdx, { gain_db })}
                      isLight={isLight}
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[11px] tabular-nums">
                      <span className={subText}>Q 值</span>
                      <span>{currentBand.q.toFixed(2)}</span>
                    </div>
                    <CustomSlider
                      min={0.2}
                      max={10}
                      step={0.05}
                      value={currentBand.q}
                      onChange={(q) => updateBand(safeIdx, { q })}
                      isLight={isLight}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {activeModule === "replay_gain" && (
            <div className={`${panelCls} space-y-4`}>
              <div>
                <div className="text-sm font-semibold">回放增益 2.0（EBU R128 / -18 LUFS）</div>
                <p className={`mt-1 text-xs ${subText}`}>
                  自动读取本地无损曲库响度标签统一切歌音量；
                  可在「本地与已下载」页点击「扫描响度」批量写入。
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div className="mb-1.5 text-xs">响度模式</div>
                  <CustomSelect
                    fullWidth
                    value={config.replay_gain_mode}
                    options={REPLAY_GAIN_MODE_OPTIONS}
                    onChange={(v) =>
                      commitConfig({ ...config, replay_gain_mode: v as ReplayGainMode }, true)
                    }
                    isLight={isLight}
                  />
                </div>
                <div className="flex items-center justify-between pt-4">
                  <div>
                    <div className="text-xs font-medium">峰值防削波保护</div>
                    <div className={`text-[11px] ${subText}`}>依据曲目峰值自动限制正向增益</div>
                  </div>
                  <CustomToggle
                    checked={config.replay_gain_prevent_clipping}
                    onChange={(replay_gain_prevent_clipping) =>
                      commitConfig({ ...config, replay_gain_prevent_clipping }, true)
                    }
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs tabular-nums">
                    <span>带标签微调</span>
                    <span>
                      {config.replay_gain_preamp_db >= 0 ? "+" : ""}
                      {config.replay_gain_preamp_db.toFixed(1)} dB
                    </span>
                  </div>
                  <CustomSlider
                    min={-12}
                    max={12}
                    step={0.5}
                    value={config.replay_gain_preamp_db}
                    onChange={(replay_gain_preamp_db) =>
                      commitConfig({ ...config, replay_gain_preamp_db })
                    }
                    isLight={isLight}
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs tabular-nums">
                    <span>无标签回退增益</span>
                    <span>
                      {config.replay_gain_fallback_db >= 0 ? "+" : ""}
                      {config.replay_gain_fallback_db.toFixed(1)} dB
                    </span>
                  </div>
                  <CustomSlider
                    min={-12}
                    max={6}
                    step={0.5}
                    value={config.replay_gain_fallback_db}
                    onChange={(replay_gain_fallback_db) =>
                      commitConfig({ ...config, replay_gain_fallback_db })
                    }
                    isLight={isLight}
                  />
                </div>
              </div>
            </div>
          )}

          {activeModule === "headroom" && (
            <div className={`${panelCls} space-y-4`}>
              <div>
                <div className="text-sm font-semibold">前级增益与数字余量管理（Headroom）</div>
                <p className={`mt-1 text-xs ${subText}`}>
                  在进入多段均衡器前预留负余量，防止高频或低频大幅提升导致 0 dBFS 数字削波失真。
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div className="mb-1 flex justify-between text-xs tabular-nums">
                    <span>前级增益（Preamp）</span>
                    <span>
                      {config.preamp_db >= 0 ? "+" : ""}
                      {config.preamp_db.toFixed(1)} dB
                    </span>
                  </div>
                  <CustomSlider
                    min={-18}
                    max={12}
                    step={0.5}
                    value={config.preamp_db}
                    onChange={(preamp_db) =>
                      commitConfig({ ...config, active_preset_id: null, preamp_db })
                    }
                    isLight={isLight}
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs tabular-nums">
                    <span>防削波余量衰减（Headroom）</span>
                    <span>{config.headroom_db.toFixed(1)} dB</span>
                  </div>
                  <CustomSlider
                    min={-12}
                    max={0}
                    step={0.5}
                    value={config.headroom_db}
                    onChange={(headroom_db) =>
                      commitConfig({ ...config, active_preset_id: null, headroom_db })
                    }
                    isLight={isLight}
                  />
                </div>
              </div>
            </div>
          )}

          {activeModule === "crossfeed" && (
            <div className={`${panelCls} space-y-4`}>
              <div>
                <div className="text-sm font-semibold">耳机声场交叉馈送（BS2B）</div>
                <p className={`mt-1 text-xs ${subText}`}>
                  模拟音箱听音时的耳间低频串扰与自然时间差，显著缓解耳机久听疲劳与头中效应。
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {CROSSFEED_OPTIONS.map((opt) => {
                  const active = config.crossfeed_mode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        commitConfig(
                          { ...config, enabled: true, crossfeed_mode: opt.value as CrossfeedMode },
                          true,
                        )
                      }
                      className={`ba-btn cursor-pointer rounded-xl border px-3.5 py-2.5 text-left text-xs ${
                        active ? "ba-accent-soft border-[var(--ba-accent)]/40 font-semibold" : btnGhost
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeModule === "output" && (
            <div className={`${panelCls} space-y-4`}>
              <div className="text-sm font-semibold">声道平衡与输出级保护</div>
              <div>
                <div className="mb-1 flex justify-between text-xs tabular-nums">
                  <span>左右声道平衡</span>
                  <span>
                    {Math.abs(config.balance) < 0.01
                      ? "居中"
                      : config.balance < 0
                        ? `偏左 ${Math.round(Math.abs(config.balance) * 100)}%`
                        : `偏右 ${Math.round(config.balance * 100)}%`}
                  </span>
                </div>
                <CustomSlider
                  min={-1}
                  max={1}
                  step={0.05}
                  value={config.balance}
                  onChange={(balance) =>
                    commitConfig({ ...config, active_preset_id: null, balance })
                  }
                  isLight={isLight}
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium">防削波软限幅（Soft-Knee Limiter）</div>
                  <div className={`text-[11px] ${subText}`}>超过 -0.5 dBFS 时平滑压缩，杜绝数字破音</div>
                </div>
                <CustomToggle
                  checked={config.limiter_enabled}
                  onChange={(limiter_enabled) => commitConfig({ ...config, limiter_enabled }, true)}
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium">TPDF 三角概率抖动</div>
                  <div className={`text-[11px] ${subText}`}>64 位转 16/24 位输出时消除量化谐波失真</div>
                </div>
                <CustomToggle
                  checked={config.dither_enabled}
                  onChange={(dither_enabled) => commitConfig({ ...config, dither_enabled }, true)}
                />
              </div>
            </div>
          )}

          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs ${
              peakDb > 0.2
                ? "bg-amber-500/15 text-amber-300"
                : isLight
                  ? "bg-black/[0.03] text-zinc-600"
                  : "bg-white/[0.03] text-zinc-400"
            }`}
          >
            <div className="flex items-center gap-2">
              {peakDb > 0.2 && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
              <span className="tabular-nums">
                估算峰值增益：{peakDb >= 0 ? "+" : ""}
                {peakDb.toFixed(1)} dB
                {peakDb > 0.2
                  ? config.limiter_enabled
                    ? "（已超 0 dBFS，当前由软限幅兜底，建议适当降低余量）"
                    : "（削波风险！请调低余量衰减或开启防削波软限幅）"
                  : "（安全余量充足）"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="另存为预设..."
                className={`w-32 rounded-full border px-2.5 py-0.5 text-[11px] outline-none ${
                  isLight
                    ? "border-black/10 bg-white text-zinc-800"
                    : "border-white/10 bg-white/[0.05] text-zinc-100"
                }`}
              />
              <button
                type="button"
                onClick={() => void handleSavePreset()}
                className="ba-btn ba-accent-solid cursor-pointer rounded-full px-2.5 py-0.5 text-[11px] font-medium"
              >
                保存
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DspWorkbenchModal({ onNotice }: { onNotice?: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";

  useEffect(() => {
    const onOpen = () => setOpen(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener(OPEN_DSP_WORKBENCH_EVENT, onOpen);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(OPEN_DSP_WORKBENCH_EVENT, onOpen);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!open) return null;

  return (
    <div
      onClick={() => setOpen(false)}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={
          "liquid-glass max-h-[88vh] w-full max-w-5xl overflow-y-auto rounded-3xl p-5 shadow-2xl " +
          (isLight ? "text-zinc-900" : "text-zinc-100")
        }
      >
        <DspWorkbenchView onNotice={onNotice} onClose={() => setOpen(false)} />
      </div>
    </div>
  );
}
