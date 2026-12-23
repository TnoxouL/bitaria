import { RotateCcw } from "lucide-react";
import { bitariaApi } from "../../api";
import { CustomSelect, CustomSlider, CustomToggle } from "../UiControls";
import { VinylDisc } from "../../ui/VinylDisc";
import type { DesktopLyricsState } from "../../types";
import {
  LYRIC_FONT_PRESETS,
  VINYL_STYLE_OPTIONS,
  resetDesktopLyricSettings,
  resetLyricSettings,
  resolveLyricAccentHex,
  resolveLyricFontFamily,
  updateDesktopLyricSettings,
  updateLyricSettings,
  useDesktopLyricSettings,
  useLyricSettings,
  type DesktopLyricSettings,
  type ImmersiveBgStyle,
  type LyricAccentMode,
  type LyricAlign,
  type LyricAnchor,
  type LyricGlowStrength,
  type LyricScrollStyle,
  type LyricSettings,
  type LyricWordBounce,
} from "../../utils/lyricSettingsStore";

export const LYRIC_ACCENT_OPTIONS: Array<{ id: LyricAccentMode; label: string; swatch: string }> = [
  { id: "white", label: "纯白", swatch: "#ffffff" },
  { id: "amber", label: "暖金", swatch: "#fde68a" },
  { id: "theme", label: "随封面", swatch: "linear-gradient(135deg,#f59e0b,#38bdf8,#f472b6)" },
  { id: "sky", label: "天蓝", swatch: "#7dd3fc" },
  { id: "rose", label: "浅粉", swatch: "#fda4af" },
  { id: "emerald", label: "翠绿", swatch: "#6ee7b7" },
];

const DESKTOP_ACCENT_OPTIONS: Array<{
  id: DesktopLyricSettings["accent"];
  label: string;
  swatch: string;
}> = [
  { id: "amber", label: "暖金", swatch: "#fde68a" },
  { id: "sky", label: "天蓝", swatch: "#7dd3fc" },
  { id: "white", label: "纯白", swatch: "#ffffff" },
  { id: "rose", label: "浅粉", swatch: "#fda4af" },
  { id: "emerald", label: "翠绿", swatch: "#6ee7b7" },
];

const WEIGHT_OPTIONS = [
  { id: 300, label: "细体" },
  { id: 400, label: "常规" },
  { id: 500, label: "中等" },
  { id: 600, label: "半粗" },
  { id: 700, label: "粗体" },
  { id: 800, label: "特粗" },
];

export function LyricRangeRow({
  label,
  valueText,
  min,
  max,
  step,
  value,
  onChange,
  isLight = false,
}: {
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (next: number) => void;
  isLight?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className={isLight ? "text-zinc-600" : "text-zinc-300"}>{label}</span>
        <span className={`font-mono ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>{valueText}</span>
      </div>
      <CustomSlider
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={onChange}
        isLight={isLight}
      />
    </div>
  );
}

export function LyricSegmentedRow<T extends string | number>({
  label,
  options,
  value,
  onChange,
  isLight = false,
}: {
  label: string;
  options: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  isLight?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className={`text-[11px] font-medium ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
        {label}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const active = opt.id === value;
          return (
            <button
              key={String(opt.id)}
              type="button"
              onClick={() => onChange(opt.id)}
              style={
                active
                  ? { backgroundColor: "var(--ba-accent)", color: "var(--ba-accent-contrast)" }
                  : undefined
              }
              className={`ba-btn flex-1 cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium ${
                active
                  ? "shadow-sm"
                  : isLight
                    ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.10]"
                    : "bg-white/[0.07] text-zinc-300 hover:bg-white/[0.14]"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function LiveLyricPreview({ ls }: { ls: LyricSettings }) {
  const fontFamily = resolveLyricFontFamily(ls);
  const accentHex = resolveLyricAccentHex(ls.accentMode, "#fcd34d");
  const alignCls =
    ls.align === "center" ? "text-center" : ls.align === "right" ? "text-right" : "text-left";
  const activePx = Math.min(34, Math.max(18, Math.round(ls.fontSizePx * 0.85)));
  const inactivePx = Math.max(13, Math.round(activePx * 0.78));
  const subPx = Math.max(11, Math.round(activePx * ls.subFontScale));
  const blurVal = ls.blurEnabled ? Math.min(4, ls.blurStrength * 0.65) : 0;
  const glowShadow =
    ls.glowStrength === "strong"
      ? `0 0 24px ${accentHex}99, 0 0 8px ${accentHex}66`
      : ls.glowStrength === "soft"
        ? `0 0 16px ${accentHex}55`
        : "none";

  return (
    <div
      style={{ fontFamily }}
      className={
        "relative overflow-hidden rounded-2xl border border-white/10 " +
        "bg-gradient-to-br from-[#1b1815] via-[#121114] to-[#0c0e14] px-6 py-5"
      }
    >
      <div className="mb-3 flex items-center justify-between text-[10px] uppercase tracking-[0.2em] text-zinc-500">
        <span>LIVE PREVIEW</span>
        <span className="font-mono normal-case tracking-normal text-zinc-400">
          {ls.fontSizePx}px · W{ls.fontWeight} ·{" "}
          {ls.scrollStyle === "spring" ? "弹簧动效" : ls.scrollStyle === "smooth" ? "丝滑线性" : "即时"}
        </span>
      </div>
      <div
        style={{ gap: `${Math.max(8, Math.round(ls.lineGapPx * 0.65))}px` }}
        className={`flex flex-col ${alignCls} ${ls.fadeMask ? "lyrics-fade-mask py-1" : ""}`}
      >
        <div
          style={{
            fontSize: `${inactivePx}px`,
            fontWeight: ls.fontWeight,
            letterSpacing: `${ls.letterSpacingPx}px`,
            opacity: ls.inactiveOpacity,
            filter: blurVal > 0 ? `blur(${blurVal.toFixed(1)}px)` : "none",
          }}
          className="text-white transition-all duration-300"
        >
          夜空に咲く光が 静かに揺れていた
        </div>
        <div
          style={{
            transform: `scale(${Math.min(1.08, ls.activeScale)})`,
            transformOrigin:
              ls.align === "center" ? "center" : ls.align === "right" ? "right" : "left",
          }}
          className="transition-all duration-300"
        >
          <div
            style={{
              fontSize: `${activePx}px`,
              fontWeight: ls.fontWeight,
              letterSpacing: `${ls.letterSpacingPx}px`,
              color: accentHex,
              textShadow: glowShadow,
            }}
            className="leading-snug"
          >
            花火が瞬く夜に 君の声を思い出す
          </div>
          <div style={{ fontSize: `${subPx}px` }} className="mt-1 font-normal text-white/78">
            在烟花闪烁的夜晚 想起你的声音
          </div>
        </div>
        <div
          style={{
            fontSize: `${inactivePx}px`,
            fontWeight: ls.fontWeight,
            letterSpacing: `${ls.letterSpacingPx}px`,
            opacity: Math.max(0.15, ls.inactiveOpacity - 0.12),
            filter: blurVal > 0 ? `blur(${(blurVal * 1.25).toFixed(1)}px)` : "none",
          }}
          className="text-white transition-all duration-300"
        >
          消えない余韻だけが 胸の奥に残る
        </div>
      </div>
    </div>
  );
}

export function LyricSettingsSection({
  lyricsState,
  onLyricsStateChange,
  onNotice,
}: {
  lyricsState: DesktopLyricsState;
  onLyricsStateChange: (next: DesktopLyricsState) => void;
  onNotice: (msg: string) => void;
}) {
  const ls = useLyricSettings();
  const dl = useDesktopLyricSettings();

  const toggleRow = (
    title: string,
    desc: string,
    checked: boolean,
    onChange: (next: boolean) => void,
  ) => (
    <div
      className={
        "flex items-center justify-between gap-4 rounded-xl " +
        "border border-white/6 bg-zinc-900/45 px-4 py-3"
      }
    >
      <div className="min-w-0">
        <div className="text-xs font-medium text-zinc-100">{title}</div>
        <div className="mt-0.5 text-[11px] text-zinc-400">{desc}</div>
      </div>
      <CustomToggle checked={checked} onChange={onChange} />
    </div>
  );

  return (
    <div className="space-y-4">
      <section className="surface-card space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">沉浸式与侧栏歌词</h3>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              所有排版、字体、景深与动效实时同步至全部播放皮肤，并支持在沉浸页右上角快捷微调
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetLyricSettings();
              onNotice("已恢复歌词默认样式与动效");
            }}
            className={
              "ba-btn flex cursor-pointer items-center gap-1.5 rounded-full border " +
              "border-white/10 bg-white/[0.06] px-3 py-1.5 text-[11px] text-zinc-300 " +
              "hover:bg-white/[0.12]"
            }
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>恢复默认</span>
          </button>
        </div>

        <LiveLyricPreview ls={ls} />

        <div className="grid grid-cols-1 gap-4 pt-1 md:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-white/6 bg-zinc-900/45 p-4">
            <div className="text-xs font-semibold text-zinc-200">字体与排版</div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-400">歌词字体预设</span>
              <CustomSelect
                value={ls.fontFamily}
                options={LYRIC_FONT_PRESETS}
                onChange={(v) => updateLyricSettings({ fontFamily: v })}
              />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] text-zinc-400">自定义本机字体（优先于预设）</div>
              <input
                type="text"
                value={ls.customFontFamily}
                onChange={(e) => updateLyricSettings({ customFontFamily: e.target.value })}
                placeholder='例如 "LXGW WenKai", "HarmonyOS Sans SC"'
                className={
                  "w-full rounded-full border border-white/10 bg-white/[0.06] px-3.5 py-1.5 " +
                  "text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-sky-500/50"
                }
              />
            </div>
            <LyricSegmentedRow<LyricAlign>
              label="水平对齐"
              value={ls.align}
              options={[
                { id: "left", label: "左对齐" },
                { id: "center", label: "居中" },
                { id: "right", label: "右对齐" },
              ]}
              onChange={(align) => updateLyricSettings({ align })}
            />
            <LyricSegmentedRow<LyricAnchor>
              label="当前行垂直锚点"
              value={ls.verticalAnchor}
              options={[
                { id: "top", label: "偏上 (32%)" },
                { id: "center", label: "居中 (50%)" },
                { id: "bottom", label: "偏下 (62%)" },
              ]}
              onChange={(verticalAnchor) => updateLyricSettings({ verticalAnchor })}
            />
            <LyricSegmentedRow<number>
              label="字体字重"
              value={ls.fontWeight}
              options={WEIGHT_OPTIONS}
              onChange={(fontWeight) => updateLyricSettings({ fontWeight })}
            />
            <LyricRangeRow
              label="原文主字号"
              valueText={`${ls.fontSizePx} px`}
              min={16}
              max={52}
              step={1}
              value={ls.fontSizePx}
              onChange={(fontSizePx) => updateLyricSettings({ fontSizePx })}
            />
            <LyricRangeRow
              label="译文 / 音译字号比例"
              valueText={`${Math.round(ls.subFontScale * 100)}%`}
              min={0.45}
              max={0.95}
              step={0.05}
              value={ls.subFontScale}
              onChange={(subFontScale) => updateLyricSettings({ subFontScale })}
            />
            <LyricRangeRow
              label="歌词行间距"
              valueText={`${ls.lineGapPx} px`}
              min={8}
              max={52}
              step={2}
              value={ls.lineGapPx}
              onChange={(lineGapPx) => updateLyricSettings({ lineGapPx })}
            />
            <LyricRangeRow
              label="字间距微调"
              valueText={`${ls.letterSpacingPx.toFixed(1)} px`}
              min={-1}
              max={4}
              step={0.5}
              value={ls.letterSpacingPx}
              onChange={(letterSpacingPx) => updateLyricSettings({ letterSpacingPx })}
            />
          </div>

          <div className="space-y-3 rounded-xl border border-white/6 bg-zinc-900/45 p-4">
            <div className="text-xs font-semibold text-zinc-200">动效、景深与同步</div>
            <LyricSegmentedRow<LyricScrollStyle>
              label="滚动与切行动效"
              value={ls.scrollStyle}
              options={[
                { id: "spring", label: "弹簧物理" },
                { id: "smooth", label: "丝滑线性" },
                { id: "focus", label: "聚焦景深" },
                { id: "instant", label: "即时跳转" },
              ]}
              onChange={(scrollStyle) => updateLyricSettings({ scrollStyle })}
            />
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-zinc-400">当前行高亮色</div>
              <div className="grid grid-cols-3 gap-1.5">
                {LYRIC_ACCENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateLyricSettings({ accentMode: opt.id })}
                    className={
                      "ba-btn flex cursor-pointer items-center justify-center gap-1.5 " +
                      "rounded-full py-1 text-[11px] " +
                      (ls.accentMode === opt.id
                        ? "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40"
                        : "bg-white/[0.07] text-zinc-300 hover:bg-white/[0.14]")
                    }
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full ring-1 ring-white/40"
                      style={{ background: opt.swatch }}
                    />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
            <LyricSegmentedRow<LyricGlowStrength>
              label="高亮光晕"
              value={ls.glowStrength}
              options={[
                { id: "off", label: "关闭" },
                { id: "soft", label: "柔和" },
                { id: "strong", label: "强烈" },
              ]}
              onChange={(glowStrength) => updateLyricSettings({ glowStrength })}
            />
            <LyricSegmentedRow<LyricWordBounce>
              label="逐字上浮弹跳"
              value={ls.wordBounce}
              options={[
                { id: "off", label: "关闭" },
                { id: "subtle", label: "轻盈" },
                { id: "bouncy", label: "弹跳" },
              ]}
              onChange={(wordBounce) => updateLyricSettings({ wordBounce })}
            />
            <LyricRangeRow
              label="当前行放大倍率"
              valueText={`${ls.activeScale.toFixed(2)}x`}
              min={1}
              max={1.18}
              step={0.02}
              value={ls.activeScale}
              onChange={(activeScale) => updateLyricSettings({ activeScale })}
            />
            <LyricRangeRow
              label="非当前行景深模糊"
              valueText={ls.blurEnabled ? `${ls.blurStrength.toFixed(1)} px` : "已关闭"}
              min={0}
              max={6}
              step={0.2}
              value={ls.blurEnabled ? ls.blurStrength : 0}
              onChange={(v) => updateLyricSettings({ blurEnabled: v > 0, blurStrength: v })}
            />
            <LyricRangeRow
              label="非当前行不透明度"
              valueText={`${Math.round(ls.inactiveOpacity * 100)}%`}
              min={0.15}
              max={0.8}
              step={0.05}
              value={ls.inactiveOpacity}
              onChange={(inactiveOpacity) => updateLyricSettings({ inactiveOpacity })}
            />
            <div className="space-y-1.5 border-t border-white/8 pt-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-300">全局时间轴偏移</span>
                <span className="font-mono text-zinc-400">
                  {ls.offsetMs >= 0
                    ? `+${(ls.offsetMs / 1000).toFixed(1)}s`
                    : `${(ls.offsetMs / 1000).toFixed(1)}s`}
                </span>
              </div>
              <CustomSlider
                min={-5000}
                max={5000}
                step={100}
                value={ls.offsetMs}
                onChange={(offsetMs) => updateLyricSettings({ offsetMs })}
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => updateLyricSettings({ offsetMs: ls.offsetMs - 500 })}
                  className={
                    "ba-btn flex-1 cursor-pointer rounded-full bg-white/[0.07] py-1 " +
                    "text-[11px] text-zinc-300 hover:bg-white/[0.14]"
                  }
                >
                  延后 0.5s
                </button>
                <button
                  type="button"
                  onClick={() => updateLyricSettings({ offsetMs: 0 })}
                  className={
                    "ba-btn flex-1 cursor-pointer rounded-full bg-white/[0.07] py-1 " +
                    "text-[11px] text-zinc-300 hover:bg-white/[0.14]"
                  }
                >
                  归零
                </button>
                <button
                  type="button"
                  onClick={() => updateLyricSettings({ offsetMs: ls.offsetMs + 500 })}
                  className={
                    "ba-btn flex-1 cursor-pointer rounded-full bg-white/[0.07] py-1 " +
                    "text-[11px] text-zinc-300 hover:bg-white/[0.14]"
                  }
                >
                  提前 0.5s
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {toggleRow(
            "逐字卡拉 OK 渐变扫光",
            "拥有逐字时间轴（YRC）时从左向右像素级丝滑扫光点亮",
            ls.wordByWord && ls.karaokeSweep,
            (enabled) => updateLyricSettings({ wordByWord: enabled, karaokeSweep: enabled }),
          )}
          {toggleRow(
            "长音扩散辉光与微浮起",
            "唱到长音拖腔时触发柔光扩散与轻微放大浮起特效",
            ls.longNoteGlow,
            (longNoteGlow) => updateLyricSettings({ longNoteGlow }),
          )}
          {toggleRow(
            "悬停歌词行显示时间戳",
            "鼠标悬停任意一行歌词时轻巧浮现对应时间点，方便精准跳转",
            ls.hoverTimestamp,
            (hoverTimestamp) => updateLyricSettings({ hoverTimestamp }),
          )}
          {toggleRow(
            "前奏与间奏三点呼吸动画",
            "长前奏或长间奏期间显示三点进度指示",
            ls.interludeDots,
            (interludeDots) => updateLyricSettings({ interludeDots }),
          )}
          {toggleRow(
            "上下边缘渐隐遮罩",
            "让歌词列表顶部与底部平滑渐隐融入背景",
            ls.fadeMask,
            (fadeMask) => updateLyricSettings({ fadeMask }),
          )}
          {toggleRow(
            "非当前行景深模糊",
            "聚焦当前唱段并柔和虚化远处歌词，悬停时自动清晰",
            ls.blurEnabled,
            (blurEnabled) => updateLyricSettings({ blurEnabled }),
          )}
        </div>
      </section>

      <section className="surface-card space-y-4 rounded-2xl p-5">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">沉浸黑胶与动态背景外观</h3>
          <p className="mt-0.5 text-[11px] text-zinc-400">
            自动提取当前专辑封面主色与高光，为旋转黑胶盘片施加不同工艺着色，同时完整保留 48 圈精密音轨纹理
          </p>
        </div>

        <LyricSegmentedRow<ImmersiveBgStyle>
          label="沉浸播放页动态背景"
          value={ls.bgStyle}
          options={[
            { id: "coverGlow", label: "封面氛围光" },
            { id: "fluidMesh", label: "AMLL 流体极光" },
            { id: "minimal", label: "极简纯色" },
          ]}
          onChange={(bgStyle) => updateLyricSettings({ bgStyle })}
        />

        <div className="flex flex-col items-center gap-5 md:flex-row">
          <div className="flex shrink-0 flex-col items-center gap-2">
            <VinylDisc
              coverUrl={null}
              spinning
              sizePx={132}
              overrideStyle={ls.vinylStyle}
              overrideIntensity={ls.vinylIntensity}
            />
            <span className="text-[11px] text-zinc-400">
              {VINYL_STYLE_OPTIONS.find((o) => o.id === ls.vinylStyle)?.label ?? "经典黑胶"}
            </span>
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {VINYL_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateLyricSettings({ vinylStyle: opt.id })}
                  style={
                    ls.vinylStyle === opt.id
                      ? { backgroundColor: "var(--ba-accent)", color: "var(--ba-accent-contrast)" }
                      : undefined
                  }
                  className={
                    "ba-btn cursor-pointer rounded-xl border px-3 py-2 text-left " +
                    (ls.vinylStyle === opt.id
                      ? "border-transparent shadow-sm"
                      : "border-white/8 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.10]")
                  }
                >
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div
                    className={`mt-0.5 truncate text-[10px] ${
                      ls.vinylStyle === opt.id ? "opacity-80" : "text-zinc-400"
                    }`}
                  >
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>

            {ls.vinylStyle !== "classic" && (
              <LyricRangeRow
                label="彩胶着色浓郁度"
                valueText={`${Math.round(ls.vinylIntensity * 100)}%`}
                min={0.35}
                max={1}
                step={0.05}
                value={ls.vinylIntensity}
                onChange={(vinylIntensity) => updateLyricSettings({ vinylIntensity })}
              />
            )}
          </div>
        </div>
      </section>

      <section className="surface-card space-y-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-100">桌面悬浮歌词</h3>
          <button
            type="button"
            onClick={() => {
              resetDesktopLyricSettings();
              onNotice("已恢复桌面悬浮歌词默认样式");
            }}
            className={
              "ba-btn flex cursor-pointer items-center gap-1.5 rounded-full border " +
              "border-white/10 bg-white/[0.06] px-3 py-1 text-[11px] text-zinc-300 " +
              "hover:bg-white/[0.12]"
            }
          >
            <RotateCcw className="h-3 w-3" />
            <span>恢复默认</span>
          </button>
        </div>

        {toggleRow(
          "启用桌面悬浮歌词窗口",
          "在桌面顶层显示无边框悬浮歌词，随时同步当前播放进度与译文",
          lyricsState.visible,
          () =>
            void bitariaApi
              .toggleDesktopLyrics()
              .then(onLyricsStateChange)
              .catch((err: unknown) => onNotice(`切换桌面歌词失败: ${String(err)}`)),
        )}
        {toggleRow(
          "锁定桌面歌词（鼠标穿透防误触）",
          "开启后歌词窗口忽略鼠标点击，不再遮挡下方窗口交互",
          lyricsState.locked,
          (locked) =>
            void bitariaApi
              .setDesktopLyricsLocked(locked)
              .then(onLyricsStateChange)
              .catch((err: unknown) => onNotice(`设置歌词锁定失败: ${String(err)}`)),
        )}

        <div className="grid grid-cols-1 gap-4 rounded-xl border border-white/6 bg-zinc-900/45 p-4 md:grid-cols-2">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-400">悬浮窗字体</span>
              <CustomSelect
                value={dl.fontFamily}
                options={LYRIC_FONT_PRESETS}
                onChange={(fontFamily) => updateDesktopLyricSettings({ fontFamily })}
              />
            </div>
            <LyricRangeRow
              label="悬浮歌词字号"
              valueText={`${dl.fontSize} px`}
              min={16}
              max={52}
              step={1}
              value={dl.fontSize}
              onChange={(fontSize) => updateDesktopLyricSettings({ fontSize })}
            />
            <LyricSegmentedRow<number>
              label="悬浮歌词字重"
              value={dl.fontWeight}
              options={WEIGHT_OPTIONS.filter((w) => w.id >= 400)}
              onChange={(fontWeight) => updateDesktopLyricSettings({ fontWeight })}
            />
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-zinc-400">悬浮歌词高亮色</div>
              <div className="flex flex-wrap gap-1.5">
                {DESKTOP_ACCENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateDesktopLyricSettings({ accent: opt.id })}
                    className={`ba-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] ${
                      dl.accent === opt.id
                        ? "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40"
                        : "bg-white/[0.07] text-zinc-300 hover:bg-white/[0.14]"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full ring-1 ring-white/40"
                      style={{ backgroundColor: opt.swatch }}
                    />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
            <LyricSegmentedRow<DesktopLyricSettings["strokeStrength"]>
              label="描边与投影强度"
              value={dl.strokeStrength}
              options={[
                { id: "soft", label: "柔和" },
                { id: "medium", label: "标准" },
                { id: "strong", label: "强烈" },
              ]}
              onChange={(strokeStrength) => updateDesktopLyricSettings({ strokeStrength })}
            />
            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-zinc-300">悬浮窗显示双语译文</span>
              <CustomToggle
                checked={dl.showTranslation}
                onChange={(showTranslation) => updateDesktopLyricSettings({ showTranslation })}
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
