import { useSyncExternalStore } from "react";

export type AccentPresetId =
  | "auto"
  | "vermilion"
  | "sky"
  | "amber"
  | "rose"
  | "emerald"
  | "violet"
  | "mono"
  | "custom";

export interface AccentColorPref {
  preset: AccentPresetId;
  customHex: string;
}

export const ACCENT_PRESETS: Array<{
  id: Exclude<AccentPresetId, "custom">;
  label: string;
  lightHex: string;
  darkHex: string;
  swatch: string;
}> = [
  {
    id: "auto",
    label: "跟随主题",
    lightHex: "#e63917",
    darkHex: "#38bdf8",
    swatch: "linear-gradient(135deg,#e63917 0%,#38bdf8 100%)",
  },
  { id: "vermilion", label: "瑞士朱红", lightHex: "#e63917", darkHex: "#fb7185", swatch: "#e63917" },
  { id: "sky", label: "晴空澄蓝", lightHex: "#0284c7", darkHex: "#38bdf8", swatch: "#0ea5e9" },
  { id: "amber", label: "暖金琥珀", lightHex: "#d97706", darkHex: "#fbbf24", swatch: "#f59e0b" },
  { id: "rose", label: "玫瑰绯红", lightHex: "#e11d48", darkHex: "#fb7185", swatch: "#f43f5e" },
  { id: "emerald", label: "翡翠青绿", lightHex: "#059669", darkHex: "#34d399", swatch: "#10b981" },
  { id: "violet", label: "暮光紫韵", lightHex: "#7c3aed", darkHex: "#a78bfa", swatch: "#8b5cf6" },
  { id: "mono", label: "极简石墨", lightHex: "#18181b", darkHex: "#f4f4f5", swatch: "#3f3f46" },
];

const ACCENT_STORAGE_KEY = "bitaria:accent-pref:v1";

function isValidHex(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex.trim());
}

export function computeContrastColor(hex: string): string {
  const clean = hex.trim();
  if (!isValidHex(clean)) return "#ffffff";
  const r = Number.parseInt(clean.slice(1, 3), 16);
  const g = Number.parseInt(clean.slice(3, 5), 16);
  const b = Number.parseInt(clean.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#09090b" : "#ffffff";
}

function readInitialAccentPref(): AccentColorPref {
  try {
    const raw = window.localStorage.getItem(ACCENT_STORAGE_KEY);
    if (!raw) return { preset: "auto", customHex: "#e63917" };
    const parsed = JSON.parse(raw) as Partial<AccentColorPref>;
    const preset: AccentPresetId =
      parsed.preset === "vermilion" ||
      parsed.preset === "sky" ||
      parsed.preset === "amber" ||
      parsed.preset === "rose" ||
      parsed.preset === "emerald" ||
      parsed.preset === "violet" ||
      parsed.preset === "mono" ||
      parsed.preset === "custom"
        ? parsed.preset
        : "auto";
    const customHex =
      typeof parsed.customHex === "string" && isValidHex(parsed.customHex)
        ? parsed.customHex
        : "#e63917";
    return { preset, customHex };
  } catch {
    return { preset: "auto", customHex: "#e63917" };
  }
}

let cachedPref: AccentColorPref = readInitialAccentPref();
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

export function getAccentPref(): AccentColorPref {
  return cachedPref;
}

export function resolveAccentPair(
  pref: AccentColorPref,
  isLight: boolean,
): { accent: string; contrast: string } | null {
  if (pref.preset === "auto") return null;
  if (pref.preset === "custom") {
    const hex = isValidHex(pref.customHex) ? pref.customHex : "#e63917";
    return { accent: hex, contrast: computeContrastColor(hex) };
  }
  const found = ACCENT_PRESETS.find((p) => p.id === pref.preset);
  if (!found) return null;
  const hex = isLight ? found.lightHex : found.darkHex;
  return { accent: hex, contrast: computeContrastColor(hex) };
}

export function applyAccentPrefToDocument(
  isLight: boolean,
  themeDefaultAccent?: string,
  themeDefaultContrast?: string,
): void {
  const root = document.documentElement;
  const resolved = resolveAccentPair(cachedPref, isLight);
  if (resolved) {
    root.style.setProperty("--ba-accent", resolved.accent);
    root.style.setProperty("--ba-accent-contrast", resolved.contrast);
  } else if (themeDefaultAccent) {
    root.style.setProperty("--ba-accent", themeDefaultAccent);
    root.style.setProperty(
      "--ba-accent-contrast",
      themeDefaultContrast ?? computeContrastColor(themeDefaultAccent),
    );
  }
}

export function updateAccentPref(patch: Partial<AccentColorPref>): AccentColorPref {
  const next: AccentColorPref = {
    preset: patch.preset ?? cachedPref.preset,
    customHex:
      patch.customHex !== undefined && isValidHex(patch.customHex)
        ? patch.customHex
        : cachedPref.customHex,
  };
  cachedPref = next;
  try {
    window.localStorage.setItem(ACCENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    void 0;
  }
  notify();
  return next;
}

export function useAccentPref(): AccentColorPref {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getAccentPref,
    getAccentPref,
  );
}
