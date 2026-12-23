import { useSyncExternalStore } from "react";

export type LyricAlign = "left" | "center" | "right";
export type LyricAnchor = "top" | "center" | "bottom";
export type LyricScrollStyle = "spring" | "smooth" | "focus" | "instant";
export type LyricAccentMode = "white" | "amber" | "sky" | "rose" | "emerald" | "theme";
export type LyricGlowStrength = "off" | "soft" | "strong";
export type LyricWordBounce = "off" | "subtle" | "bouncy";
export type ImmersiveBgStyle = "coverGlow" | "fluidMesh" | "minimal";
export type VinylColorStyle =
  | "classic"
  | "gradient"
  | "marble"
  | "blur"
  | "splatter"
  | "swirl"
  | "prism";

export const VINYL_STYLE_OPTIONS: Array<{ id: VinylColorStyle; label: string; desc: string }> = [
  { id: "classic", label: "经典黑胶", desc: "深邃纯黑传统黑胶盘面" },
  { id: "gradient", label: "梦幻彩胶", desc: "专辑双色通透烟熏渐变限定盘" },
  { id: "marble", label: "流麻云纹", desc: "封面云雾流态色块与细腻闪沙" },
  { id: "blur", label: "柔焦弥散", desc: "专辑封面大半径高斯弥散着色" },
  { id: "splatter", label: "泼墨散点", desc: "封面主副色飞溅泼墨限定彩胶" },
  { id: "swirl", label: "螺旋彩胶", desc: "三色螺旋扇面交融转动特效" },
  { id: "prism", label: "极光棱镜", desc: "专辑主色叠加细腻镭射衍射光泽" },
];

export interface LyricSettings {
  fontFamily: string;
  customFontFamily: string;
  fontSizePx: number;
  subFontScale: number;
  fontWeight: number;
  letterSpacingPx: number;
  lineGapPx: number;
  align: LyricAlign;
  verticalAnchor: LyricAnchor;
  blurEnabled: boolean;
  blurStrength: number;
  inactiveOpacity: number;
  fadeMask: boolean;
  accentMode: LyricAccentMode;
  glowStrength: LyricGlowStrength;
  scrollStyle: LyricScrollStyle;
  activeScale: number;
  wordByWord: boolean;
  karaokeSweep: boolean;
  longNoteGlow: boolean;
  hoverTimestamp: boolean;
  wordBounce: LyricWordBounce;
  interludeDots: boolean;
  offsetMs: number;
  vinylStyle: VinylColorStyle;
  vinylIntensity: number;
  bgStyle: ImmersiveBgStyle;
}

export interface DesktopLyricSettings {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  showTranslation: boolean;
  accent: "amber" | "sky" | "white" | "rose" | "emerald";
  strokeStrength: "soft" | "medium" | "strong";
}

export const LYRIC_FONT_PRESETS: Array<{ value: string; label: string }> = [
  { value: "", label: "跟随全局字体" },
  {
    value: '"PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", sans-serif',
    label: "苹方 / 思源黑体",
  },
  {
    value: '"Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
    label: "微软雅黑 (YaHei)",
  },
  {
    value: '"LXGW WenKai", "Noto Serif SC", "Songti SC", "SimSun", serif',
    label: "文楷 / 优雅衬线",
  },
  {
    value: '"Inter", "SF Pro Display", "PingFang SC", sans-serif',
    label: "现代无衬线 (Inter / SF)",
  },
  {
    value: '"JetBrains Mono", "Cascadia Code", "Noto Sans SC", monospace',
    label: "等宽极客风",
  },
];

export const DEFAULT_LYRIC_SETTINGS: LyricSettings = {
  fontFamily: "",
  customFontFamily: "",
  fontSizePx: 28,
  subFontScale: 0.62,
  fontWeight: 600,
  letterSpacingPx: 0,
  lineGapPx: 22,
  align: "left",
  verticalAnchor: "center",
  blurEnabled: true,
  blurStrength: 2.2,
  inactiveOpacity: 0.48,
  fadeMask: true,
  accentMode: "white",
  glowStrength: "soft",
  scrollStyle: "spring",
  activeScale: 1.04,
  wordByWord: true,
  karaokeSweep: true,
  longNoteGlow: true,
  hoverTimestamp: true,
  wordBounce: "subtle",
  interludeDots: true,
  offsetMs: 0,
  vinylStyle: "classic",
  vinylIntensity: 0.85,
  bgStyle: "coverGlow",
};

export const DEFAULT_DESKTOP_LYRIC_SETTINGS: DesktopLyricSettings = {
  fontFamily: "",
  fontSize: 28,
  fontWeight: 700,
  showTranslation: true,
  accent: "amber",
  strokeStrength: "medium",
};

const LYRIC_SETTINGS_KEY = "bitaria:lyric-settings:v2";
const LEGACY_LYRIC_PREFS_KEY = "bitaria:lyric-prefs:v1";
const DESKTOP_LYRIC_PREFS_KEY = "bitaria:desktop-lyric-prefs:v1";

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function normalizeLyricSettings(raw: Partial<LyricSettings> | null | undefined): LyricSettings {
  if (!raw) return { ...DEFAULT_LYRIC_SETTINGS };
  return {
    fontFamily: typeof raw.fontFamily === "string" ? raw.fontFamily : DEFAULT_LYRIC_SETTINGS.fontFamily,
    customFontFamily:
      typeof raw.customFontFamily === "string" ? raw.customFontFamily : DEFAULT_LYRIC_SETTINGS.customFontFamily,
    fontSizePx:
      typeof raw.fontSizePx === "number" && Number.isFinite(raw.fontSizePx)
        ? clamp(Math.round(raw.fontSizePx), 16, 52)
        : DEFAULT_LYRIC_SETTINGS.fontSizePx,
    subFontScale:
      typeof raw.subFontScale === "number" && Number.isFinite(raw.subFontScale)
        ? clamp(Number(raw.subFontScale.toFixed(2)), 0.45, 0.95)
        : DEFAULT_LYRIC_SETTINGS.subFontScale,
    fontWeight:
      typeof raw.fontWeight === "number" && [300, 400, 500, 600, 700, 800].includes(raw.fontWeight)
        ? raw.fontWeight
        : DEFAULT_LYRIC_SETTINGS.fontWeight,
    letterSpacingPx:
      typeof raw.letterSpacingPx === "number" && Number.isFinite(raw.letterSpacingPx)
        ? clamp(Number(raw.letterSpacingPx.toFixed(1)), -1, 4)
        : DEFAULT_LYRIC_SETTINGS.letterSpacingPx,
    lineGapPx:
      typeof raw.lineGapPx === "number" && Number.isFinite(raw.lineGapPx)
        ? clamp(Math.round(raw.lineGapPx), 8, 52)
        : DEFAULT_LYRIC_SETTINGS.lineGapPx,
    align: raw.align === "center" || raw.align === "right" ? raw.align : "left",
    verticalAnchor:
      raw.verticalAnchor === "top" || raw.verticalAnchor === "bottom" ? raw.verticalAnchor : "center",
    blurEnabled: raw.blurEnabled !== false,
    blurStrength:
      typeof raw.blurStrength === "number" && Number.isFinite(raw.blurStrength)
        ? clamp(Number(raw.blurStrength.toFixed(1)), 0, 6)
        : DEFAULT_LYRIC_SETTINGS.blurStrength,
    inactiveOpacity:
      typeof raw.inactiveOpacity === "number" && Number.isFinite(raw.inactiveOpacity)
        ? clamp(Number(raw.inactiveOpacity.toFixed(2)), 0.15, 0.8)
        : DEFAULT_LYRIC_SETTINGS.inactiveOpacity,
    fadeMask: raw.fadeMask !== false,
    accentMode:
      raw.accentMode === "amber" ||
      raw.accentMode === "sky" ||
      raw.accentMode === "rose" ||
      raw.accentMode === "emerald" ||
      raw.accentMode === "theme"
        ? raw.accentMode
        : "white",
    glowStrength:
      raw.glowStrength === "off" || raw.glowStrength === "strong" ? raw.glowStrength : "soft",
    scrollStyle:
      raw.scrollStyle === "smooth" ||
      raw.scrollStyle === "focus" ||
      raw.scrollStyle === "instant"
        ? raw.scrollStyle
        : "spring",
    activeScale:
      typeof raw.activeScale === "number" && Number.isFinite(raw.activeScale)
        ? clamp(Number(raw.activeScale.toFixed(2)), 1, 1.18)
        : DEFAULT_LYRIC_SETTINGS.activeScale,
    wordByWord: raw.wordByWord !== false,
    karaokeSweep: raw.karaokeSweep !== false,
    longNoteGlow: raw.longNoteGlow !== false,
    hoverTimestamp: raw.hoverTimestamp !== false,
    wordBounce:
      raw.wordBounce === "off" || raw.wordBounce === "bouncy" ? raw.wordBounce : "subtle",
    interludeDots: raw.interludeDots !== false,
    offsetMs:
      typeof raw.offsetMs === "number" && Number.isFinite(raw.offsetMs)
        ? clamp(Math.round(raw.offsetMs), -5000, 5000)
        : 0,
    vinylStyle:
      raw.vinylStyle === "gradient" ||
      raw.vinylStyle === "marble" ||
      raw.vinylStyle === "blur" ||
      raw.vinylStyle === "splatter" ||
      raw.vinylStyle === "swirl" ||
      raw.vinylStyle === "prism"
        ? raw.vinylStyle
        : "classic",
    vinylIntensity:
      typeof raw.vinylIntensity === "number" && Number.isFinite(raw.vinylIntensity)
        ? clamp(Number(raw.vinylIntensity.toFixed(2)), 0.35, 1)
        : DEFAULT_LYRIC_SETTINGS.vinylIntensity,
    bgStyle:
      raw.bgStyle === "fluidMesh" || raw.bgStyle === "minimal" ? raw.bgStyle : "coverGlow",
  };
}

function readInitialLyricSettings(): LyricSettings {
  try {
    const raw = window.localStorage.getItem(LYRIC_SETTINGS_KEY);
    if (raw) {
      return normalizeLyricSettings(JSON.parse(raw) as Partial<LyricSettings>);
    }
    const legacyRaw = window.localStorage.getItem(LEGACY_LYRIC_PREFS_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as {
        centered?: boolean;
        scale?: "compact" | "standard" | "large" | "xlarge";
        weight?: "normal" | "semibold" | "bold";
        spacing?: "tight" | "normal" | "relaxed";
        blur?: boolean;
        glow?: boolean;
      };
      const fontSizePx =
        legacy.scale === "compact"
          ? 22
          : legacy.scale === "large"
            ? 34
            : legacy.scale === "xlarge"
              ? 40
              : 28;
      const fontWeight = legacy.weight === "normal" ? 400 : legacy.weight === "bold" ? 700 : 600;
      const lineGapPx = legacy.spacing === "tight" ? 14 : legacy.spacing === "relaxed" ? 32 : 22;
      return normalizeLyricSettings({
        align: legacy.centered ? "center" : "left",
        fontSizePx,
        fontWeight,
        lineGapPx,
        blurEnabled: legacy.blur !== false,
        glowStrength: legacy.glow === false ? "off" : "soft",
      });
    }
  } catch {
    return { ...DEFAULT_LYRIC_SETTINGS };
  }
  return { ...DEFAULT_LYRIC_SETTINGS };
}

function normalizeDesktopLyricSettings(
  raw: Partial<DesktopLyricSettings> | null | undefined,
): DesktopLyricSettings {
  if (!raw) return { ...DEFAULT_DESKTOP_LYRIC_SETTINGS };
  return {
    fontFamily: typeof raw.fontFamily === "string" ? raw.fontFamily : "",
    fontSize:
      typeof raw.fontSize === "number" && Number.isFinite(raw.fontSize)
        ? clamp(Math.round(raw.fontSize), 16, 52)
        : DEFAULT_DESKTOP_LYRIC_SETTINGS.fontSize,
    fontWeight:
      typeof raw.fontWeight === "number" && [400, 500, 600, 700, 800].includes(raw.fontWeight)
        ? raw.fontWeight
        : DEFAULT_DESKTOP_LYRIC_SETTINGS.fontWeight,
    showTranslation: raw.showTranslation !== false,
    accent:
      raw.accent === "sky" ||
      raw.accent === "white" ||
      raw.accent === "rose" ||
      raw.accent === "emerald"
        ? raw.accent
        : "amber",
    strokeStrength:
      raw.strokeStrength === "soft" || raw.strokeStrength === "strong"
        ? raw.strokeStrength
        : "medium",
  };
}

function readInitialDesktopLyricSettings(): DesktopLyricSettings {
  try {
    const raw = window.localStorage.getItem(DESKTOP_LYRIC_PREFS_KEY);
    if (!raw) return { ...DEFAULT_DESKTOP_LYRIC_SETTINGS };
    return normalizeDesktopLyricSettings(JSON.parse(raw) as Partial<DesktopLyricSettings>);
  } catch {
    return { ...DEFAULT_DESKTOP_LYRIC_SETTINGS };
  }
}

let cachedLyricSettings: LyricSettings = readInitialLyricSettings();
let cachedDesktopLyricSettings: DesktopLyricSettings = readInitialDesktopLyricSettings();
const lyricListeners = new Set<() => void>();
const desktopListeners = new Set<() => void>();

function notifyLyricListeners() {
  for (const fn of lyricListeners) fn();
}

function notifyDesktopListeners() {
  for (const fn of desktopListeners) fn();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === LYRIC_SETTINGS_KEY) {
      cachedLyricSettings = readInitialLyricSettings();
      notifyLyricListeners();
    } else if (e.key === DESKTOP_LYRIC_PREFS_KEY) {
      cachedDesktopLyricSettings = readInitialDesktopLyricSettings();
      notifyDesktopListeners();
    }
  });
}

export function getLyricSettings(): LyricSettings {
  return cachedLyricSettings;
}

export function updateLyricSettings(patch: Partial<LyricSettings>): LyricSettings {
  cachedLyricSettings = normalizeLyricSettings({ ...cachedLyricSettings, ...patch });
  try {
    window.localStorage.setItem(LYRIC_SETTINGS_KEY, JSON.stringify(cachedLyricSettings));
  } catch {
    void 0;
  }
  notifyLyricListeners();
  return cachedLyricSettings;
}

export function resetLyricSettings(): LyricSettings {
  cachedLyricSettings = { ...DEFAULT_LYRIC_SETTINGS };
  try {
    window.localStorage.setItem(LYRIC_SETTINGS_KEY, JSON.stringify(cachedLyricSettings));
  } catch {
    void 0;
  }
  notifyLyricListeners();
  return cachedLyricSettings;
}

export function useLyricSettings(): LyricSettings {
  return useSyncExternalStore(
    (cb) => {
      lyricListeners.add(cb);
      return () => lyricListeners.delete(cb);
    },
    getLyricSettings,
    getLyricSettings,
  );
}

export function getDesktopLyricSettings(): DesktopLyricSettings {
  return cachedDesktopLyricSettings;
}

export function updateDesktopLyricSettings(
  patch: Partial<DesktopLyricSettings>,
): DesktopLyricSettings {
  cachedDesktopLyricSettings = normalizeDesktopLyricSettings({
    ...cachedDesktopLyricSettings,
    ...patch,
  });
  try {
    window.localStorage.setItem(DESKTOP_LYRIC_PREFS_KEY, JSON.stringify(cachedDesktopLyricSettings));
  } catch {
    void 0;
  }
  notifyDesktopListeners();
  return cachedDesktopLyricSettings;
}

export function resetDesktopLyricSettings(): DesktopLyricSettings {
  cachedDesktopLyricSettings = { ...DEFAULT_DESKTOP_LYRIC_SETTINGS };
  try {
    window.localStorage.setItem(DESKTOP_LYRIC_PREFS_KEY, JSON.stringify(cachedDesktopLyricSettings));
  } catch {
    void 0;
  }
  notifyDesktopListeners();
  return cachedDesktopLyricSettings;
}

export function useDesktopLyricSettings(): DesktopLyricSettings {
  return useSyncExternalStore(
    (cb) => {
      desktopListeners.add(cb);
      return () => desktopListeners.delete(cb);
    },
    getDesktopLyricSettings,
    getDesktopLyricSettings,
  );
}

export function resolveLyricFontFamily(
  settings: Pick<LyricSettings, "fontFamily" | "customFontFamily">,
): string | undefined {
  const custom = settings.customFontFamily.trim();
  if (custom.length > 0) {
    return `${custom}, "PingFang SC", "Microsoft YaHei UI", sans-serif`;
  }
  return settings.fontFamily.trim().length > 0 ? settings.fontFamily : undefined;
}

export function resolveLyricAccentHex(
  mode: LyricAccentMode,
  fallbackHex: string,
  isLight = false,
): string {
  if (isLight) {
    switch (mode) {
      case "white":
        return "#18181b";
      case "amber":
        return "#b45309";
      case "sky":
        return "#0284c7";
      case "rose":
        return "#e11d48";
      case "emerald":
        return "#059669";
      case "theme":
        return "#18181b";
    }
  }
  switch (mode) {
    case "white":
      return "#ffffff";
    case "amber":
      return "#fde68a";
    case "sky":
      return "#7dd3fc";
    case "rose":
      return "#fda4af";
    case "emerald":
      return "#6ee7b7";
    case "theme":
      return fallbackHex || "#fcd34d";
  }
}
