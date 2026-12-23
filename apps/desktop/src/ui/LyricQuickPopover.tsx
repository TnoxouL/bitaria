import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { CustomSelect, CustomToggle } from "../components/UiControls";
import {
  LYRIC_ACCENT_OPTIONS,
  LyricRangeRow,
  LyricSegmentedRow,
} from "../components/settings/LyricSettingsSection";
import {
  LYRIC_FONT_PRESETS,
  VINYL_STYLE_OPTIONS,
  resetLyricSettings,
  updateLyricSettings,
  useLyricSettings,
  type ImmersiveBgStyle,
  type LyricAlign,
  type LyricAnchor,
  type LyricGlowStrength,
  type LyricScrollStyle,
  type LyricWordBounce,
} from "../utils/lyricSettingsStore";

export function LyricQuickPopover({ isLight }: { isLight: boolean }) {
  const ls = useLyricSettings();
  const [tab, setTab] = useState<"layout" | "visual" | "motion" | "vinyl">("layout");

  return (
    <div
      className={
        "ba-popover-down absolute right-0 top-full z-50 mt-2 w-76 space-y-3 " +
        "rounded-2xl p-4 text-xs shadow-2xl backdrop-blur-xl " +
        (isLight
          ? "border border-black/10 bg-white/95 text-zinc-800 shadow-black/15"
          : "border border-white/12 bg-zinc-900/95 text-zinc-100 shadow-black/70")
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-full bg-white/[0.06] p-0.5">
          {(
            [
              { id: "layout", label: "排版" },
              { id: "visual", label: "视觉" },
              { id: "motion", label: "动效" },
              { id: "vinyl", label: "唱片" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              style={
                tab === item.id
                  ? { backgroundColor: "var(--ba-accent)", color: "var(--ba-accent-contrast)" }
                  : undefined
              }
              className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                tab === item.id
                  ? "shadow-sm"
                  : isLight
                    ? "text-zinc-600 hover:text-zinc-900"
                    : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => resetLyricSettings()}
          className={`flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-[10px] ${
            isLight
              ? "text-zinc-500 hover:bg-black/[0.06] hover:text-zinc-900"
              : "text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-100"
          }`}
          title="恢复默认歌词设置"
        >
          <RotateCcw className="h-3 w-3" />
          <span>重置</span>
        </button>
      </div>

      {tab === "layout" && (
        <div className="space-y-3">
          <LyricSegmentedRow<LyricAlign>
            label="水平对齐"
            isLight={isLight}
            value={ls.align}
            options={[
              { id: "left", label: "左对齐" },
              { id: "center", label: "居中" },
              { id: "right", label: "右对齐" },
            ]}
            onChange={(align) => updateLyricSettings({ align })}
          />
          <LyricSegmentedRow<LyricAnchor>
            label="焦点位置"
            isLight={isLight}
            value={ls.verticalAnchor}
            options={[
              { id: "top", label: "偏上" },
              { id: "center", label: "居中" },
              { id: "bottom", label: "偏下" },
            ]}
            onChange={(verticalAnchor) => updateLyricSettings({ verticalAnchor })}
          />
          <LyricRangeRow
            label="主字号"
            valueText={`${ls.fontSizePx}px`}
            min={16}
            max={52}
            step={1}
            value={ls.fontSizePx}
            isLight={isLight}
            onChange={(fontSizePx) => updateLyricSettings({ fontSizePx })}
          />
          <LyricRangeRow
            label="译文比例"
            valueText={`${Math.round(ls.subFontScale * 100)}%`}
            min={0.45}
            max={0.95}
            step={0.05}
            value={ls.subFontScale}
            isLight={isLight}
            onChange={(subFontScale) => updateLyricSettings({ subFontScale })}
          />
          <LyricRangeRow
            label="行间距"
            valueText={`${ls.lineGapPx}px`}
            min={8}
            max={52}
            step={2}
            value={ls.lineGapPx}
            isLight={isLight}
            onChange={(lineGapPx) => updateLyricSettings({ lineGapPx })}
          />
          <LyricSegmentedRow<number>
            label="字重"
            isLight={isLight}
            value={ls.fontWeight}
            options={[
              { id: 400, label: "常规" },
              { id: 600, label: "半粗" },
              { id: 700, label: "粗体" },
              { id: 800, label: "特粗" },
            ]}
            onChange={(fontWeight) => updateLyricSettings({ fontWeight })}
          />
          <div className="space-y-1">
            <div className={`text-[11px] font-medium ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
              字体预设
            </div>
            <CustomSelect
              value={ls.fontFamily}
              options={LYRIC_FONT_PRESETS}
              isLight={isLight}
              fullWidth
              onChange={(fontFamily) => updateLyricSettings({ fontFamily })}
            />
          </div>
        </div>
      )}

      {tab === "visual" && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className={`text-[11px] font-medium ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
              高亮颜色
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {LYRIC_ACCENT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateLyricSettings({ accentMode: opt.id })}
                  style={
                    ls.accentMode === opt.id
                      ? { backgroundColor: "var(--ba-accent)", color: "var(--ba-accent-contrast)" }
                      : undefined
                  }
                  className={
                    "ba-btn flex cursor-pointer items-center justify-center gap-1 rounded-full " +
                    "py-1 text-[11px] font-medium " +
                    (ls.accentMode === opt.id
                      ? "shadow-sm"
                      : isLight
                        ? "bg-black/[0.05] text-zinc-700"
                        : "bg-white/[0.07] text-zinc-300")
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
            isLight={isLight}
            value={ls.glowStrength}
            options={[
              { id: "off", label: "关闭" },
              { id: "soft", label: "柔和" },
              { id: "strong", label: "强烈" },
            ]}
            onChange={(glowStrength) => updateLyricSettings({ glowStrength })}
          />
          <LyricRangeRow
            label="景深模糊强度"
            valueText={ls.blurEnabled ? `${ls.blurStrength.toFixed(1)}px` : "关闭"}
            min={0}
            max={6}
            step={0.2}
            value={ls.blurEnabled ? ls.blurStrength : 0}
            isLight={isLight}
            onChange={(v) => updateLyricSettings({ blurEnabled: v > 0, blurStrength: v })}
          />
          <LyricRangeRow
            label="非当前行不透明度"
            valueText={`${Math.round(ls.inactiveOpacity * 100)}%`}
            min={0.15}
            max={0.8}
            step={0.05}
            value={ls.inactiveOpacity}
            isLight={isLight}
            onChange={(inactiveOpacity) => updateLyricSettings({ inactiveOpacity })}
          />
          <div className="flex items-center justify-between">
            <span className={`text-[11px] ${isLight ? "text-zinc-700" : "text-zinc-300"}`}>
              上下边缘渐隐
            </span>
            <CustomToggle
              checked={ls.fadeMask}
              onChange={(fadeMask) => updateLyricSettings({ fadeMask })}
            />
          </div>
        </div>
      )}

      {tab === "motion" && (
        <div className="space-y-3">
          <LyricSegmentedRow<LyricScrollStyle>
            label="滚动与切行动效"
            isLight={isLight}
            value={ls.scrollStyle}
            options={[
              { id: "spring", label: "弹簧" },
              { id: "smooth", label: "丝滑" },
              { id: "focus", label: "景深" },
              { id: "instant", label: "即时" },
            ]}
            onChange={(scrollStyle) => updateLyricSettings({ scrollStyle })}
          />
          <LyricRangeRow
            label="当前行放大"
            valueText={`${ls.activeScale.toFixed(2)}x`}
            min={1}
            max={1.18}
            step={0.02}
            value={ls.activeScale}
            isLight={isLight}
            onChange={(activeScale) => updateLyricSettings({ activeScale })}
          />
          <LyricSegmentedRow<LyricWordBounce>
            label="逐字弹跳"
            isLight={isLight}
            value={ls.wordBounce}
            options={[
              { id: "off", label: "关闭" },
              { id: "subtle", label: "轻盈" },
              { id: "bouncy", label: "弹跳" },
            ]}
            onChange={(wordBounce) => updateLyricSettings({ wordBounce })}
          />
          <div className="flex items-center justify-between">
            <span className={`text-[11px] ${isLight ? "text-zinc-700" : "text-zinc-300"}`}>
              逐字渐变扫光
            </span>
            <CustomToggle
              checked={ls.wordByWord && ls.karaokeSweep}
              onChange={(enabled) => updateLyricSettings({ wordByWord: enabled, karaokeSweep: enabled })}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className={`text-[11px] ${isLight ? "text-zinc-700" : "text-zinc-300"}`}>
              长音扩散辉光
            </span>
            <CustomToggle
              checked={ls.longNoteGlow}
              onChange={(longNoteGlow) => updateLyricSettings({ longNoteGlow })}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className={`text-[11px] ${isLight ? "text-zinc-700" : "text-zinc-300"}`}>
              悬停显示时间戳
            </span>
            <CustomToggle
              checked={ls.hoverTimestamp}
              onChange={(hoverTimestamp) => updateLyricSettings({ hoverTimestamp })}
            />
          </div>
          <div className="flex items-center justify-between">
            <span className={`text-[11px] ${isLight ? "text-zinc-700" : "text-zinc-300"}`}>
              间奏三点呼吸动画
            </span>
            <CustomToggle
              checked={ls.interludeDots}
              onChange={(interludeDots) => updateLyricSettings({ interludeDots })}
            />
          </div>
          <div className="space-y-1.5 border-t border-white/10 pt-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className={isLight ? "text-zinc-600" : "text-zinc-300"}>时间轴偏移</span>
              <span className="font-mono text-zinc-400">
                {ls.offsetMs >= 0
                  ? `+${(ls.offsetMs / 1000).toFixed(1)}s`
                  : `${(ls.offsetMs / 1000).toFixed(1)}s`}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => updateLyricSettings({ offsetMs: ls.offsetMs - 500 })}
                className="ba-btn flex-1 cursor-pointer rounded-full bg-white/[0.08] py-1 text-[11px]"
              >
                -0.5s
              </button>
              <button
                type="button"
                onClick={() => updateLyricSettings({ offsetMs: 0 })}
                className="ba-btn flex-1 cursor-pointer rounded-full bg-white/[0.08] py-1 text-[11px]"
              >
                归零
              </button>
              <button
                type="button"
                onClick={() => updateLyricSettings({ offsetMs: ls.offsetMs + 500 })}
                className="ba-btn flex-1 cursor-pointer rounded-full bg-white/[0.08] py-1 text-[11px]"
              >
                +0.5s
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === "vinyl" && (
        <div className="space-y-3">
          <LyricSegmentedRow<ImmersiveBgStyle>
            label="沉浸背景风格"
            isLight={isLight}
            value={ls.bgStyle}
            options={[
              { id: "coverGlow", label: "封面光" },
              { id: "fluidMesh", label: "流体极光" },
              { id: "minimal", label: "极简" },
            ]}
            onChange={(bgStyle) => updateLyricSettings({ bgStyle })}
          />
          <div className="space-y-1.5">
            <div className={`text-[11px] font-medium ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
              专辑取色彩胶着色方式
            </div>
            <div className="grid grid-cols-2 gap-1.5">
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
                      "ba-btn cursor-pointer rounded-xl px-2.5 py-2 text-left " +
                      (ls.vinylStyle === opt.id
                        ? "shadow-sm"
                        : isLight
                          ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.10]"
                          : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]")
                    }
                  >
                  <div className="text-[11px] font-medium">{opt.label}</div>
                  <div className="mt-0.5 truncate text-[10px] opacity-65">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {ls.vinylStyle !== "classic" && (
            <LyricRangeRow
              label="彩胶着色浓郁度"
              valueText={`${Math.round(ls.vinylIntensity * 100)}%`}
              min={0.35}
              max={1}
              step={0.05}
              value={ls.vinylIntensity}
              isLight={isLight}
              onChange={(vinylIntensity) => updateLyricSettings({ vinylIntensity })}
            />
          )}
        </div>
      )}
    </div>
  );
}
