import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, RotateCcw, Save, SlidersHorizontal, Trash2, Upload } from "lucide-react";
import { bitariaApi } from "../../api";
import { CustomSelect, CustomSlider, CustomToggle } from "../../components/UiControls";
import { usePluginManager } from "../../plugins/registry";
import type { CrossfeedMode, DspConfig, DspPreset, PeqBand, PeqFilterType } from "../../types";
import {
  buildResponseSvgPaths,
  CROSSFEED_OPTIONS,
  dbToY,
  DSP_CHANGED_EVENT,
  FILTER_TYPE_OPTIONS,
  formatFreqLabel,
  freqToX,
  notifyDspChanged,
} from "../../utils/dspResponse";

interface DspConfigPanelProps {
  onNotice?: (message: string) => void;
}

const SVG_WIDTH = 640;
const SVG_HEIGHT = 200;
const FREQ_TICKS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const DB_TICKS = [12, 6, 0, -6, -12];

export function DspConfigPanel({ onNotice }: DspConfigPanelProps) {
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const [config, setConfig] = useState<DspConfig | null>(null);
  const [presets, setPresets] = useState<DspPreset[]>([]);
  const [selectedBand, setSelectedBand] = useState(0);
  const [presetName, setPresetName] = useState("");
  const [showAutoEq, setShowAutoEq] = useState(false);
  const [autoEqText, setAutoEqText] = useState("");
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const loadAll = () => {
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
    loadAll();
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<DspConfig>).detail;
      if (detail) setConfig(detail);
    };
    window.addEventListener(DSP_CHANGED_EVENT, onChanged);
    return () => {
      active = false;
      window.removeEventListener(DSP_CHANGED_EVENT, onChanged);
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const persistConfig = (next: DspConfig, immediate = false) => {
    setConfig(next);
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    const run = () => {
      void bitariaApi
        .setDspConfig(next)
        .then((saved) => {
          notifyDspChanged(saved);
        })
        .catch((err) => onNotice?.(`保存 DSP 配置失败：${String(err)}`));
    };
    if (immediate) {
      run();
    } else {
      saveTimerRef.current = window.setTimeout(run, 40);
    }
  };

  const svgPaths = useMemo(() => {
    if (!config) return null;
    return buildResponseSvgPaths(config, SVG_WIDTH, SVG_HEIGHT, 48000);
  }, [config]);

  if (!config || !svgPaths) {
    return (
      <div className={`py-8 text-center text-xs ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
        正在加载 64 位 DSP 引擎状态...
      </div>
    );
  }

  const safeIdx = Math.min(selectedBand, Math.max(0, config.peq_bands.length - 1));
  const currentBand = config.peq_bands[safeIdx];

  const updateBand = (index: number, patch: Partial<PeqBand>) => {
    const nextBands = config.peq_bands.map((b, i) => (i === index ? { ...b, ...patch } : b));
    persistConfig({ ...config, active_preset_id: null, peq_bands: nextBands });
  };

  const addBand = () => {
    if (config.peq_bands.length >= 24) {
      onNotice?.("最多支持 24 段参数均衡器");
      return;
    }
    const nextBand: PeqBand = {
      enabled: true,
      filter_type: "peaking",
      freq_hz: 1000,
      gain_db: 0,
      q: 1.41,
    };
    const nextBands = [...config.peq_bands, nextBand];
    setSelectedBand(nextBands.length - 1);
    persistConfig({ ...config, active_preset_id: null, peq_bands: nextBands }, true);
  };

  const removeBand = (index: number) => {
    if (config.peq_bands.length <= 1) return;
    const nextBands = config.peq_bands.filter((_, i) => i !== index);
    setSelectedBand(Math.max(0, index - 1));
    persistConfig({ ...config, active_preset_id: null, peq_bands: nextBands }, true);
  };

  const resetFlat = () => {
    const flat = presets.find((p) => p.id === "flat");
    if (flat) {
      persistConfig({ ...flat.config, enabled: config.enabled }, true);
      onNotice?.("已重置为原声平直曲线");
    }
  };

  const applyPreset = (presetId: string) => {
    const found = presets.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedBand(0);
    persistConfig({ ...found.config, enabled: true, active_preset_id: found.id }, true);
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
      persistConfig({ ...config, active_preset_id: id }, true);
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
        persistConfig({ ...config, active_preset_id: null }, true);
      }
      onNotice?.("已删除自定义预设");
    } catch (err) {
      onNotice?.(`删除预设失败：${String(err)}`);
    }
  };

  const handleImportAutoEq = async () => {
    if (!autoEqText.trim()) {
      onNotice?.("请先粘贴 EqualizerAPO / AutoEQ 文本内容");
      return;
    }
    try {
      const res = await bitariaApi.parseAutoeqText(autoEqText);
      setSelectedBand(0);
      setShowAutoEq(false);
      setAutoEqText("");
      persistConfig(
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
      onNotice?.(
        `已导入 AutoEQ 曲线：${res.bands.length} 个频段，Preamp ${res.preamp_db.toFixed(1)} dB`,
      );
    } catch (err) {
      onNotice?.(`AutoEQ 解析失败：${String(err)}`);
    }
  };

  const cardCls = isLight
    ? "rounded-2xl border border-black/[0.08] bg-black/[0.025] p-4"
    : "rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4";
  const subTextCls = isLight ? "text-zinc-500" : "text-zinc-400";
  const activePreset = presets.find((p) => p.id === config.active_preset_id);

  return (
    <div className="space-y-4">
      <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
        <div className="flex items-center gap-3">
          <div className="ba-accent-soft flex h-10 w-10 items-center justify-center rounded-xl">
            <SlidersHorizontal className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span>64 位双精度浮点 DSP 引擎</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  config.enabled
                    ? "ba-accent-soft"
                    : "bg-emerald-500/15 text-emerald-500"
                }`}
              >
                {config.enabled ? "64-bit 处理已激活" : "位精确直通（已绕过）"}
              </span>
            </div>
            <p className={`mt-0.5 text-xs ${subTextCls}`}>
              作用于全部在线音源与本地无损曲库；关闭时零修改透传原始 PCM 比特流。
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={resetFlat}
            className={`ba-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs ${
              isLight
                ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09]"
                : "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>重置平直</span>
          </button>
          <CustomToggle
            checked={config.enabled}
            onChange={(enabled) => persistConfig({ ...config, enabled }, true)}
          />
        </div>
      </div>

      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium">音效预设</span>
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
              onChange={(val) => {
                if (val !== "__custom") applyPreset(val);
              }}
              isLight={isLight}
            />
            {activePreset && !activePreset.builtin && (
              <button
                type="button"
                onClick={() => void handleDeletePreset(activePreset.id)}
                title="删除当前自定义预设"
                className={
                  "ba-btn flex cursor-pointer items-center gap-1 rounded-full " +
                  "bg-rose-500/15 px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/25"
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="另存为预设名称..."
              className={`w-40 rounded-full border px-3 py-1.5 text-xs outline-none ${
                isLight
                  ? "border-black/10 bg-white text-zinc-800 placeholder:text-zinc-400"
                  : "border-white/10 bg-white/[0.05] text-zinc-100 placeholder:text-zinc-500"
              }`}
            />
            <button
              type="button"
              onClick={() => void handleSavePreset()}
              className={
                "ba-btn ba-accent-solid flex cursor-pointer items-center gap-1.5 " +
                "rounded-full px-3 py-1.5 text-xs font-medium"
              }
            >
              <Save className="h-3.5 w-3.5" />
              <span>保存预设</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAutoEq((v) => !v)}
              className={`ba-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs ${
                showAutoEq
                  ? "ba-accent-soft font-medium"
                  : isLight
                    ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09]"
                    : "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]"
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              <span>导入 AutoEQ</span>
            </button>
          </div>
        </div>

        {showAutoEq && (
          <div className="mt-3 space-y-2">
            <textarea
              rows={5}
              value={autoEqText}
              onChange={(e) => setAutoEqText(e.target.value)}
              placeholder={
                "粘贴 EqualizerAPO / AutoEQ 参数文本，例如：\n" +
                "Preamp: -6.2 dB\n" +
                "Filter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70\n" +
                "Filter 2: ON PK Fc 210 Hz Gain -2.1 dB Q 1.41"
              }
              className={`w-full rounded-xl border p-3 font-mono text-xs outline-none ${
                isLight
                  ? "border-black/10 bg-white text-zinc-800"
                  : "border-white/10 bg-black/30 text-zinc-100"
              }`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAutoEq(false)}
                className={`ba-btn cursor-pointer rounded-full px-3 py-1.5 text-xs ${subTextCls}`}
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleImportAutoEq()}
                className="ba-btn ba-accent-solid cursor-pointer rounded-full px-4 py-1.5 text-xs font-medium"
              >
                解析并应用曲线
              </button>
            </div>
          </div>
        )}
      </div>

      <div className={cardCls}>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold">
              参数均衡器（PEQ · {config.peq_bands.length} 段）
            </div>
            <div className={`text-[11px] ${subTextCls}`}>
              20 Hz – 20 kHz 对数频响曲线 · 点击节点切换选中频段
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={addBand}
              className={`ba-btn flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs ${
                isLight
                  ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09]"
                  : "bg-white/[0.06] text-zinc-200 hover:bg-white/[0.12]"
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增频段</span>
            </button>
            <CustomToggle
              checked={config.peq_enabled}
              onChange={(peq_enabled) => persistConfig({ ...config, peq_enabled }, true)}
            />
          </div>
        </div>

        <div
          className={`overflow-hidden rounded-xl border ${
            isLight ? "border-black/[0.08] bg-white/80" : "border-white/[0.08] bg-black/35"
          }`}
        >
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            className="h-48 w-full select-none"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="ba-dsp-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--ba-accent)" stopOpacity="0.34" />
                <stop offset="100%" stopColor="var(--ba-accent)" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {DB_TICKS.map((db) => {
              const y = dbToY(db, SVG_HEIGHT);
              return (
                <g key={db}>
                  <line
                    x1={28}
                    y1={y}
                    x2={SVG_WIDTH - 28}
                    y2={y}
                    stroke={
                      db === 0
                        ? isLight
                          ? "rgba(0,0,0,0.22)"
                          : "rgba(255,255,255,0.22)"
                        : isLight
                          ? "rgba(0,0,0,0.07)"
                          : "rgba(255,255,255,0.07)"
                    }
                    strokeDasharray={db === 0 ? undefined : "3 3"}
                  />
                  <text
                    x={22}
                    y={y + 3}
                    textAnchor="end"
                    fontSize="9"
                    fill={isLight ? "#71717a" : "#a1a1aa"}
                  >
                    {db > 0 ? `+${db}` : db}
                  </text>
                </g>
              );
            })}

            {FREQ_TICKS.map((f) => {
              const x = freqToX(f, SVG_WIDTH);
              return (
                <g key={f}>
                  <line
                    x1={x}
                    y1={18}
                    x2={x}
                    y2={SVG_HEIGHT - 18}
                    stroke={isLight ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.06)"}
                  />
                  <text
                    x={x}
                    y={SVG_HEIGHT - 4}
                    textAnchor="middle"
                    fontSize="9"
                    fill={isLight ? "#71717a" : "#a1a1aa"}
                  >
                    {formatFreqLabel(f)}
                  </text>
                </g>
              );
            })}

            <path
              d={svgPaths.areaPath}
              fill="url(#ba-dsp-fill)"
              opacity={config.enabled && config.peq_enabled ? 1 : 0.35}
            />
            <path
              d={svgPaths.linePath}
              fill="none"
              stroke="var(--ba-accent)"
              strokeWidth="2.2"
              opacity={config.enabled && config.peq_enabled ? 1 : 0.4}
            />

            {config.peq_bands.map((band, idx) => {
              const cx = freqToX(band.freq_hz, SVG_WIDTH);
              const cy = dbToY(band.enabled ? band.gain_db : 0, SVG_HEIGHT);
              const active = idx === safeIdx;
              return (
                <g
                  key={idx}
                  onClick={() => setSelectedBand(idx)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={active ? 6.5 : 4.5}
                    fill={band.enabled ? "var(--ba-accent)" : "#71717a"}
                    stroke="#ffffff"
                    strokeWidth={active ? 2 : 1.2}
                  />
                </g>
              );
            })}
          </svg>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {config.peq_bands.map((band, idx) => {
            const active = idx === safeIdx;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setSelectedBand(idx)}
                className={
                  "ba-btn cursor-pointer rounded-xl px-2.5 py-1.5 text-center text-[11px] tabular-nums " +
                  (active
                    ? "ba-accent-soft font-semibold"
                    : isLight
                      ? "bg-black/[0.04] text-zinc-700 hover:bg-black/[0.08]"
                      : "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.10]")
                }
              >
                <div>{formatFreqLabel(band.freq_hz)} Hz</div>
                <div className={`text-[10px] ${band.enabled ? "" : "opacity-40"}`}>
                  {band.gain_db >= 0 ? `+${band.gain_db.toFixed(1)}` : band.gain_db.toFixed(1)} dB
                </div>
              </button>
            );
          })}
        </div>

        {currentBand && (
          <div
            className={`mt-3 grid grid-cols-1 gap-3 rounded-xl p-3 md:grid-cols-2 ${
              isLight ? "bg-black/[0.03]" : "bg-white/[0.03]"
            }`}
          >
            <div className="flex items-center justify-between gap-2 md:col-span-2">
              <div className="flex items-center gap-2 text-xs font-medium">
                <span>频段 #{safeIdx + 1}</span>
                <CustomSelect
                  value={currentBand.filter_type}
                  options={FILTER_TYPE_OPTIONS}
                  onChange={(v) => updateBand(safeIdx, { filter_type: v as PeqFilterType })}
                  isLight={isLight}
                />
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-xs ${subTextCls}`}>启用此频段</span>
                <CustomToggle
                  checked={currentBand.enabled}
                  onChange={(enabled) => updateBand(safeIdx, { enabled })}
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
              <div className="mb-1 flex justify-between text-xs tabular-nums">
                <span className={subTextCls}>增益 (Gain)</span>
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
              <div className="mb-1 flex justify-between text-xs tabular-nums">
                <span className={subTextCls}>品质因数 (Q)</span>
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

            <div className="md:col-span-2">
              <div className="mb-1 flex justify-between text-xs tabular-nums">
                <span className={subTextCls}>中心频率 (Hz)</span>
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
          </div>
        )}
      </div>

      <div className={`${cardCls} grid grid-cols-1 gap-4 md:grid-cols-2`}>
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
              persistConfig({ ...config, active_preset_id: null, preamp_db })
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
              persistConfig({ ...config, active_preset_id: null, headroom_db })
            }
            isLight={isLight}
          />
        </div>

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
            onChange={(balance) => persistConfig({ ...config, active_preset_id: null, balance })}
            isLight={isLight}
          />
        </div>

        <div>
          <div className="mb-1.5 text-xs">耳机声场交叉馈送（BS2B）</div>
          <CustomSelect
            fullWidth
            value={config.crossfeed_mode}
            options={CROSSFEED_OPTIONS}
            onChange={(v) =>
              persistConfig(
                { ...config, active_preset_id: null, crossfeed_mode: v as CrossfeedMode },
                true,
              )
            }
            isLight={isLight}
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <div>
            <div className="text-xs font-medium">防削波软限幅（Soft-Knee Limiter）</div>
            <div className={`text-[11px] ${subTextCls}`}>超过 -0.5 dBFS 时平滑压缩防止破音</div>
          </div>
          <CustomToggle
            checked={config.limiter_enabled}
            onChange={(limiter_enabled) => persistConfig({ ...config, limiter_enabled }, true)}
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <div>
            <div className="text-xs font-medium">TPDF 三角概率抖动</div>
            <div className={`text-[11px] ${subTextCls}`}>
              64 位转 16/24 位输出时消除量化谐波失真
            </div>
          </div>
          <CustomToggle
            checked={config.dither_enabled}
            onChange={(dither_enabled) => persistConfig({ ...config, dither_enabled }, true)}
          />
        </div>
      </div>
    </div>
  );
}
