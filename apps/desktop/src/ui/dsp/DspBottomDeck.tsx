import { AlertTriangle, Save } from "lucide-react";
import { CustomSlider, CustomToggle, HoverHint } from "../../components/UiControls";
import type { CrossfeedMode, DspConfig, ReplayGainMode } from "../../types";
import { CROSSFEED_OPTIONS } from "../../utils/dspResponse";

interface DspBottomDeckProps {
  config: DspConfig;
  isLight: boolean;
  peakDb: number;
  presetName: string;
  onPresetNameChange: (v: string) => void;
  onSavePreset: () => void;
  onUpdate: (patch: Partial<DspConfig>, immediate?: boolean) => void;
}

export function DspBottomDeck({
  config,
  isLight,
  peakDb,
  presetName,
  onPresetNameChange,
  onSavePreset,
  onUpdate,
}: DspBottomDeckProps) {
  const cardCls = isLight
    ? "rounded-2xl border border-black/[0.08] bg-black/[0.02] p-3.5 space-y-2.5"
    : "rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3.5 space-y-2.5";
  const subCls = isLight ? "text-zinc-500" : "text-zinc-400";
  const pillIdle = isLight
    ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09]"
    : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]";

  const bass = config.bass_boost_db ?? 0;
  const treble = config.treble_boost_db ?? 0;
  const width = config.stereo_width ?? 1;
  const mono = Boolean(config.mono_downmix);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className={cardCls}>
          <div className="text-xs font-semibold">音色与声场</div>

          <div>
            <div className="mb-0.5 flex justify-between text-[11px] tabular-nums">
              <HoverHint label="低音增强 (100 Hz)" hint="独立低架滤波器，快速增加低频量感与氛围" />
              <span>{bass >= 0 ? `+${bass.toFixed(1)}` : bass.toFixed(1)} dB</span>
            </div>
            <CustomSlider
              min={-12}
              max={12}
              step={0.5}
              value={bass}
              onChange={(bass_boost_db) =>
                onUpdate({ active_preset_id: null, bass_boost_db })
              }
              isLight={isLight}
            />
          </div>

          <div>
            <div className="mb-0.5 flex justify-between text-[11px] tabular-nums">
              <HoverHint label="高音明亮度 (8 kHz)" hint="独立高架滤波器，快速调整解析感与通透度" />
              <span>{treble >= 0 ? `+${treble.toFixed(1)}` : treble.toFixed(1)} dB</span>
            </div>
            <CustomSlider
              min={-12}
              max={12}
              step={0.5}
              value={treble}
              onChange={(treble_boost_db) =>
                onUpdate({ active_preset_id: null, treble_boost_db })
              }
              isLight={isLight}
            />
          </div>

          <div>
            <div className="mb-0.5 flex justify-between text-[11px] tabular-nums">
              <HoverHint
                label="立体声宽度"
                hint="Mid/Side 声场拓展：100% 为原始立体声，小于 100% 收窄，大于 100% 拓宽声场"
              />
              <span>{mono ? "单声道" : `${Math.round(width * 100)}%`}</span>
            </div>
            <CustomSlider
              min={0}
              max={2}
              step={0.05}
              value={mono ? 0 : width}
              onChange={(stereo_width) =>
                onUpdate({ active_preset_id: null, mono_downmix: false, stereo_width })
              }
              isLight={isLight}
            />
          </div>

          <div>
            <div className={`mb-1 text-[11px] ${subCls}`}>
              <HoverHint
                label="耳机声场交叉馈送 (BS2B)"
                hint="模拟音箱低频串扰与自然时间差，缓解耳机久听疲劳与头中效应"
              />
            </div>
            <div className="grid grid-cols-4 gap-1">
              {CROSSFEED_OPTIONS.map((opt) => {
                const active = config.crossfeed_mode === opt.value;
                const short =
                  opt.value === "off"
                    ? "关闭"
                    : opt.value === "default"
                      ? "标准"
                      : opt.value === "chu_moy"
                        ? "Moy"
                        : "Meier";
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      onUpdate({ crossfeed_mode: opt.value as CrossfeedMode }, true)
                    }
                    className={`ba-btn cursor-pointer rounded-lg py-1 text-[10px] ${
                      active ? "ba-accent-soft font-semibold" : pillIdle
                    }`}
                  >
                    {short}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-0.5 text-[11px]">
            <HoverHint label="单声道合并 (Mono)" hint="将左右声道等比混合为单声道，适合单耳佩戴或老唱片试听" />
            <CustomToggle
              checked={mono}
              onChange={(mono_downmix) => onUpdate({ mono_downmix }, true)}
            />
          </div>
        </div>

        <div className={cardCls}>
          <div className="text-xs font-semibold">增益与响度（ReplayGain 2.0）</div>

          <div>
            <div className="mb-0.5 flex justify-between text-[11px] tabular-nums">
              <HoverHint label="前级增益 (Preamp)" hint="在滤波前整体放大或衰减输入电平" />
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
              onChange={(preamp_db) => onUpdate({ active_preset_id: null, preamp_db })}
              isLight={isLight}
            />
          </div>

          <div>
            <div className="mb-0.5 flex justify-between text-[11px] tabular-nums">
              <HoverHint label="防削波余量 (Headroom)" hint="预留数字余量避免均衡器正增益引起 0 dBFS 破音" />
              <span>{config.headroom_db.toFixed(1)} dB</span>
            </div>
            <CustomSlider
              min={-12}
              max={0}
              step={0.5}
              value={config.headroom_db}
              onChange={(headroom_db) => onUpdate({ active_preset_id: null, headroom_db })}
              isLight={isLight}
            />
          </div>

          <div>
            <div className={`mb-1 text-[11px] ${subCls}`}>
              <HoverHint
                label="回放增益 2.0 响度基准"
                hint="以 -18 LUFS 基准自动统一切歌响度；本地文件可在「本地与已下载」页批量扫描写入标签"
              />
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { value: "off", label: "关闭" },
                  { value: "track", label: "单曲" },
                  { value: "album", label: "专辑" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() =>
                    onUpdate({ replay_gain_mode: opt.value as ReplayGainMode }, true)
                  }
                  className={`ba-btn cursor-pointer rounded-lg py-1 text-[10px] ${
                    config.replay_gain_mode === opt.value ? "ba-accent-soft font-semibold" : pillIdle
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-0.5 flex justify-between text-[11px] tabular-nums">
              <span className={subCls}>响度微调</span>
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
              onChange={(replay_gain_preamp_db) => onUpdate({ replay_gain_preamp_db })}
              isLight={isLight}
            />
          </div>

          <div className="flex items-center justify-between pt-0.5 text-[11px]">
            <HoverHint label="峰值防削波保护" hint="根据曲目峰值标签自动限制回放增益上限" />
            <CustomToggle
              checked={config.replay_gain_prevent_clipping}
              onChange={(replay_gain_prevent_clipping) =>
                onUpdate({ replay_gain_prevent_clipping }, true)
              }
            />
          </div>
        </div>

        <div className={cardCls}>
          <div className="text-xs font-semibold">输出级与预设保存</div>

          <div>
            <div className="mb-0.5 flex justify-between text-[11px] tabular-nums">
              <HoverHint label="左右声道平衡" hint="校正耳机偏音或桌面音箱摆位不对称" />
              <span>
                {Math.abs(config.balance) < 0.01
                  ? "居中"
                  : config.balance < 0
                    ? `L ${Math.round(Math.abs(config.balance) * 100)}%`
                    : `R ${Math.round(config.balance * 100)}%`}
              </span>
            </div>
            <CustomSlider
              min={-1}
              max={1}
              step={0.05}
              value={config.balance}
              onChange={(balance) => onUpdate({ active_preset_id: null, balance })}
              isLight={isLight}
            />
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <HoverHint label="防削波软限幅" hint="超过 -0.5 dBFS 时平滑压缩，杜绝数字削波爆音" />
            <CustomToggle
              checked={config.limiter_enabled}
              onChange={(limiter_enabled) => onUpdate({ limiter_enabled }, true)}
            />
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <HoverHint label="TPDF 三角概率抖动" hint="64 位浮点转 16/24 位输出时消除量化谐波失真" />
            <CustomToggle
              checked={config.dither_enabled}
              onChange={(dither_enabled) => onUpdate({ dither_enabled }, true)}
            />
          </div>

          <div
            className={`rounded-xl px-2.5 py-2 text-[11px] tabular-nums ${
              peakDb > 0.2
                ? "bg-amber-500/15 text-amber-300"
                : isLight
                  ? "bg-black/[0.04] text-zinc-600"
                  : "bg-white/[0.04] text-zinc-400"
            }`}
          >
            <div className="flex items-center gap-1.5 font-medium">
              {peakDb > 0.2 && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
              <span>
                估算峰值：{peakDb >= 0 ? "+" : ""}
                {peakDb.toFixed(1)} dB
              </span>
            </div>
            <div className="mt-0.5 text-[10px] opacity-85">
              {peakDb > 0.2
                ? config.limiter_enabled
                  ? "已超 0 dBFS，软限幅生效中"
                  : "存在削波风险，请调低余量"
                : "动态余量安全，无削波风险"}
            </div>
          </div>

          <div className="flex items-center gap-1.5 pt-0.5">
            <input
              type="text"
              value={presetName}
              onChange={(e) => onPresetNameChange(e.target.value)}
              placeholder="另存自定义预设名..."
              className={`min-w-0 flex-1 rounded-full border px-3 py-1 text-xs outline-none ${
                isLight
                  ? "border-black/10 bg-white text-zinc-800"
                  : "border-white/10 bg-white/[0.05] text-zinc-100"
              }`}
            />
            <button
              type="button"
              onClick={onSavePreset}
              className={
                "ba-btn ba-accent-solid flex cursor-pointer items-center gap-1 " +
                "rounded-full px-3 py-1 text-xs font-medium"
              }
            >
              <Save className="h-3 w-3" />
              <span>保存</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
