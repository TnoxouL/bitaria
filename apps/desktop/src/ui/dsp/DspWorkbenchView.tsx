import { useEffect, useMemo, useRef, useState } from "react";
import {
  Copy,
  Download,
  Ear,
  Plus,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { bitariaApi } from "../../api";
import { CustomSelect, CustomSlider, CustomToggle, HoverHint } from "../../components/UiControls";
import { usePluginManager } from "../../plugins/registry";
import type { DspConfig, DspPreset, PeqBand, PeqFilterType } from "../../types";
import {
  DSP_CHANGED_EVENT,
  estimatePeakGainDb,
  exportConfigToAutoEqText,
  FILTER_TYPE_OPTIONS,
  formatFreqLabel,
  notifyDspChanged,
  OPEN_DSP_WORKBENCH_EVENT,
  parseFreqInput,
} from "../../utils/dspResponse";
import { DspBottomDeck } from "./DspBottomDeck";
import { DspVerticalFaders } from "./DspVerticalFaders";
import { PeqCurveSvg } from "./PeqCurveSvg";

interface DspWorkbenchViewProps {
  onNotice?: (message: string) => void;
  onClose?: () => void;
}

type EqControlMode = "faders" | "parametric";

export function DspWorkbenchView({ onNotice, onClose }: DspWorkbenchViewProps) {
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const [config, setConfig] = useState<DspConfig | null>(null);
  const [presets, setPresets] = useState<DspPreset[]>([]);
  const [eqMode, setEqMode] = useState<EqControlMode>("faders");
  const [selectedBand, setSelectedBand] = useState(0);
  const [compareSlot, setCompareSlot] = useState<1 | 2>(1);
  const [slot1, setSlot1] = useState<DspConfig | null>(null);
  const [slot2, setSlot2] = useState<DspConfig | null>(null);
  const [auditionDry, setAuditionDry] = useState(false);
  const [undoStack, setUndoStack] = useState<DspConfig[]>([]);
  const [redoStack, setRedoStack] = useState<DspConfig[]>([]);
  const [presetName, setPresetName] = useState("");
  const [showAutoEq, setShowAutoEq] = useState(false);
  const [autoEqText, setAutoEqText] = useState("");
  const [freqDraft, setFreqDraft] = useState("");
  const [gainDraft, setGainDraft] = useState("");
  const [qDraft, setQDraft] = useState("");
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    void bitariaApi
      .getDspConfig()
      .then((cfg) => {
        if (!alive) return;
        setConfig(cfg);
        setSlot1(cfg);
        setSlot2(cfg);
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

  const safeIdx = config ? Math.min(selectedBand, Math.max(0, config.peq_bands.length - 1)) : 0;
  const currentBand = config?.peq_bands[safeIdx] ?? null;

  useEffect(() => {
    if (!currentBand) return;
    setFreqDraft(String(Math.round(currentBand.freq_hz)));
    setGainDraft(currentBand.gain_db.toFixed(1));
    setQDraft(currentBand.q.toFixed(2));
  }, [safeIdx, currentBand?.freq_hz, currentBand?.gain_db, currentBand?.q]);

  const sendToBackend = (next: DspConfig, immediate: boolean) => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    const run = () => {
      void bitariaApi
        .setDspConfig(next)
        .then((saved) => notifyDspChanged(saved))
        .catch((err) => onNotice?.(`保存 DSP 配置失败：${String(err)}`));
    };
    if (immediate) run();
    else saveTimerRef.current = window.setTimeout(run, 35);
  };

  const commitConfig = (next: DspConfig, immediate = false, recordHistory = true) => {
    if (config && recordHistory) {
      setUndoStack((prev) => [...prev.slice(-29), config]);
      setRedoStack([]);
    }
    setAuditionDry(false);
    setConfig(next);
    if (compareSlot === 1) setSlot1(next);
    else setSlot2(next);
    sendToBackend(next, immediate);
  };

  const toggleAuditionDry = () => {
    if (!config || !config.enabled) return;
    const nextDry = !auditionDry;
    setAuditionDry(nextDry);
    sendToBackend({ ...config, enabled: !nextDry }, true);
  };

  const switchCompareSlot = (target: 1 | 2) => {
    if (!config || target === compareSlot) return;
    const keepEnabled = config.enabled;
    if (target === 1) {
      setSlot2(config);
      const loaded = { ...(slot1 ?? config), enabled: keepEnabled };
      setCompareSlot(1);
      setConfig(loaded);
      setAuditionDry(false);
      sendToBackend(loaded, true);
    } else {
      setSlot1(config);
      const loaded = { ...(slot2 ?? config), enabled: keepEnabled };
      setCompareSlot(2);
      setConfig(loaded);
      setAuditionDry(false);
      sendToBackend(loaded, true);
    }
  };

  const copyCompareSlot = () => {
    if (!config) return;
    if (compareSlot === 1) {
      setSlot2(config);
      onNotice?.("已将方案 1 的参数复制到方案 2，切换方案 2 即可微调对比");
    } else {
      setSlot1(config);
      onNotice?.("已将方案 2 的参数复制到方案 1");
    }
  };

  const handleUndo = () => {
    if (!config || undoStack.length === 0) return;
    const prev = { ...undoStack[undoStack.length - 1], enabled: config.enabled };
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-29), config]);
    commitConfig(prev, true, false);
  };

  const handleRedo = () => {
    if (!config || redoStack.length === 0) return;
    const next = { ...redoStack[redoStack.length - 1], enabled: config.enabled };
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-29), config]);
    commitConfig(next, true, false);
  };

  const peakDb = useMemo(() => (config ? estimatePeakGainDb(config) : 0), [config]);

  if (!config) {
    return (
      <div className={`py-12 text-center text-xs ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
        正在加载 64 位 DSP 控制台...
      </div>
    );
  }

  const subText = isLight ? "text-zinc-500" : "text-zinc-400";
  const panelCls = isLight
    ? "rounded-2xl border border-black/[0.08] bg-black/[0.02] p-3.5"
    : "rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3.5";
  const btnGhost = isLight
    ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09]"
    : "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]";
  const inputCls = isLight
    ? "rounded-lg border border-black/10 bg-white px-2 py-1 font-mono text-xs text-zinc-800 outline-none"
    : "rounded-lg border border-white/10 bg-black/35 px-2 py-1 font-mono text-xs text-zinc-100 outline-none";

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
    commitConfig(
      { ...config, peq_enabled: true, active_preset_id: null, peq_bands: nextBands },
      true,
    );
  };

  const removeBand = (index: number) => {
    if (config.peq_bands.length <= 1) return;
    const nextBands = config.peq_bands.filter((_, i) => i !== index);
    setSelectedBand(Math.max(0, index - 1));
    commitConfig({ ...config, active_preset_id: null, peq_bands: nextBands }, true);
  };

  const applyPreset = (id: string) => {
    const found = presets.find((p) => p.id === id);
    if (!found) return;
    setSelectedBand(0);
    commitConfig({ ...found.config, enabled: true, active_preset_id: found.id }, true);
    onNotice?.(`已应用预设：${found.name}`);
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
      onNotice?.(`已保存自定义预设「${clean}」`);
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

  const handleExportAutoEq = async () => {
    const text = exportConfigToAutoEqText(config);
    try {
      await navigator.clipboard.writeText(text);
      onNotice?.("已复制当前 EqualizerAPO / AutoEQ 参数文本到剪贴板");
    } catch {
      setAutoEqText(text);
      setShowAutoEq(true);
    }
  };

  const activePreset = presets.find((p) => p.id === config.active_preset_id);

  return (
    <div className="flex flex-col gap-3">
      <div className={`${panelCls} flex flex-wrap items-center justify-between gap-2`}>
        <div className="flex flex-wrap items-center gap-2">
          <CustomToggle
            checked={config.enabled}
            onChange={(enabled) => commitConfig({ ...config, enabled }, true)}
          />
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              auditionDry
                ? "bg-amber-500/20 text-amber-300"
                : config.enabled
                  ? "ba-accent-soft"
                  : "bg-emerald-500/15 text-emerald-400"
            }`}
          >
            {auditionDry ? "临时听原声" : config.enabled ? "64-bit DSP" : "位精确直通"}
          </span>

          {config.enabled && (
            <button
              type="button"
              onClick={toggleAuditionDry}
              title="临时旁路全部 DSP 效果对比原声，再次点击恢复"
              className={
                "ba-btn flex cursor-pointer items-center gap-1 rounded-full " +
                `px-2.5 py-1 text-[11px] font-medium ${
                  auditionDry ? "bg-amber-500/20 text-amber-300" : btnGhost
                }`
              }
            >
              <Ear className="h-3.5 w-3.5" />
              <span>{auditionDry ? "恢复调音" : "听原声"}</span>
            </button>
          )}

          <div
            className={`inline-flex items-center gap-0.5 rounded-full p-0.5 text-[11px] ${
              isLight ? "bg-black/[0.06]" : "bg-white/[0.06]"
            }`}
          >
            <button
              type="button"
              onClick={() => switchCompareSlot(1)}
              title="保存两套调音参数用于盲听对比（不影响总开关）"
              className={`ba-btn cursor-pointer rounded-full px-2.5 py-0.5 font-medium ${
                compareSlot === 1 ? "ba-accent-solid" : subText
              }`}
            >
              方案 1
            </button>
            <button
              type="button"
              onClick={() => switchCompareSlot(2)}
              title="保存两套调音参数用于盲听对比（不影响总开关）"
              className={`ba-btn cursor-pointer rounded-full px-2.5 py-0.5 font-medium ${
                compareSlot === 2 ? "ba-accent-solid" : subText
              }`}
            >
              方案 2
            </button>
            <button
              type="button"
              onClick={copyCompareSlot}
              title="将当前方案复制到另一方案便于微调对比"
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

        <div className="flex flex-wrap items-center gap-1.5">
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
            title="导入 EqualizerAPO / AutoEQ 文本曲线"
            className={`ba-btn flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1.5 text-xs ${
              showAutoEq ? "ba-accent-soft font-medium" : btnGhost
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>导入</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportAutoEq()}
            title="复制当前参数为 EqualizerAPO / AutoEQ 文本"
            className={`ba-btn flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1.5 text-xs ${btnGhost}`}
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出</span>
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
          <div className="flex justify-end gap-2">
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
      )}

      <div className={`${panelCls} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <SlidersHorizontal className="h-3.5 w-3.5 opacity-70" />
            <HoverHint
              label={`频响曲线与均衡器 (${config.peq_bands.length} 段)`}
              hint="在曲线上直接拖拽节点改频率与增益，悬停滚轮调 Q 值，双击空白处新增频段"
            />
          </div>
          <div className="flex items-center gap-2">
            <div
              className={`inline-flex rounded-full p-0.5 text-[11px] ${
                isLight ? "bg-black/[0.06]" : "bg-white/[0.06]"
              }`}
            >
              <button
                type="button"
                onClick={() => setEqMode("faders")}
                className={`ba-btn cursor-pointer rounded-full px-2.5 py-0.5 font-medium ${
                  eqMode === "faders" ? "ba-accent-solid" : subText
                }`}
              >
                垂直推子台
              </button>
              <button
                type="button"
                onClick={() => setEqMode("parametric")}
                className={`ba-btn cursor-pointer rounded-full px-2.5 py-0.5 font-medium ${
                  eqMode === "parametric" ? "ba-accent-solid" : subText
                }`}
              >
                参数精调
              </button>
            </div>
            <button
              type="button"
              onClick={() => addBandAt(1000, 0)}
              className={`ba-btn flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs ${btnGhost}`}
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

        {eqMode === "faders" ? (
          <DspVerticalFaders
            bands={config.peq_bands}
            selectedIdx={safeIdx}
            isLight={isLight}
            onSelectBand={setSelectedBand}
            onChangeGain={(idx, gain_db) => updateBand(idx, { gain_db })}
            onToggleBand={(idx, enabled) => updateBand(idx, { enabled }, true)}
          />
        ) : (
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {config.peq_bands.map((band, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelectedBand(idx)}
                  className={`ba-btn cursor-pointer rounded-xl px-2.5 py-1 text-center text-[11px] tabular-nums ${
                    idx === safeIdx ? "ba-accent-soft font-semibold" : btnGhost
                  }`}
                >
                  <div>{formatFreqLabel(band.freq_hz)} Hz</div>
                  <div className={`text-[10px] ${band.enabled ? "" : "opacity-40"}`}>
                    {band.gain_db >= 0 ? `+${band.gain_db.toFixed(1)}` : band.gain_db.toFixed(1)} dB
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
                <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-3">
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
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className={subText}>频率 (Hz)</span>
                    <input
                      type="text"
                      value={freqDraft}
                      onChange={(e) => setFreqDraft(e.target.value)}
                      onBlur={() => {
                        const parsed = parseFreqInput(freqDraft);
                        if (parsed !== null) updateBand(safeIdx, { freq_hz: parsed }, true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const parsed = parseFreqInput(freqDraft);
                          if (parsed !== null) updateBand(safeIdx, { freq_hz: parsed }, true);
                        }
                      }}
                      className={`w-20 text-right ${inputCls}`}
                    />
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
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className={subText}>增益 (dB)</span>
                    <input
                      type="text"
                      value={gainDraft}
                      onChange={(e) => setGainDraft(e.target.value)}
                      onBlur={() => {
                        const v = Number(gainDraft);
                        if (Number.isFinite(v)) {
                          updateBand(safeIdx, { gain_db: Math.min(24, Math.max(-24, v)) }, true);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const v = Number(gainDraft);
                          if (Number.isFinite(v)) {
                            updateBand(safeIdx, { gain_db: Math.min(24, Math.max(-24, v)) }, true);
                          }
                        }
                      }}
                      className={`w-20 text-right ${inputCls}`}
                    />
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
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className={subText}>Q 值</span>
                    <input
                      type="text"
                      value={qDraft}
                      onChange={(e) => setQDraft(e.target.value)}
                      onBlur={() => {
                        const v = Number(qDraft);
                        if (Number.isFinite(v)) {
                          updateBand(safeIdx, { q: Math.min(20, Math.max(0.1, v)) }, true);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const v = Number(qDraft);
                          if (Number.isFinite(v)) {
                            updateBand(safeIdx, { q: Math.min(20, Math.max(0.1, v)) }, true);
                          }
                        }
                      }}
                      className={`w-20 text-right ${inputCls}`}
                    />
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
      </div>

      <DspBottomDeck
        config={config}
        isLight={isLight}
        peakDb={peakDb}
        presetName={presetName}
        onPresetNameChange={setPresetName}
        onSavePreset={() => void handleSavePreset()}
        onUpdate={(patch, immediate = false) => commitConfig({ ...config, ...patch }, immediate)}
      />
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
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={
          "liquid-glass max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-3xl p-5 shadow-2xl " +
          (isLight ? "text-zinc-900" : "text-zinc-100")
        }
      >
        <DspWorkbenchView onNotice={onNotice} onClose={() => setOpen(false)} />
      </div>
    </div>
  );
}
