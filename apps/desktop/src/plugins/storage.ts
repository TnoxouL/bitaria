import { bitariaApi } from "../api";
import type { InstalledSkinPackage } from "../types";
import type { PluginColorScheme, PluginSlotName, ThemePluginDefinition } from "./sdk";
import { BUILTIN_THEMES, mergeThemeTokens } from "./themes";

export const STORAGE_THEME_ID = "bitaria.plugin.activeThemeId";
export const STORAGE_COLOR_SCHEME = "bitaria.plugin.colorScheme";
export const STORAGE_CUSTOM_THEMES = "bitaria.plugin.customThemes";
export const STORAGE_ACTIVE_SLOTS = "bitaria.plugin.activeSlots";
export const STORAGE_PLUGIN_SETTINGS = "bitaria.plugin.settings";
export const STORAGE_SUSPENDED_LAYOUT = "bitaria.plugin.suspendedByLayout";

export function isThemeDefinition(item: unknown): item is ThemePluginDefinition {
  return (
    typeof item === "object" &&
    item !== null &&
    typeof (item as ThemePluginDefinition).id === "string" &&
    typeof (item as ThemePluginDefinition).tokens === "object"
  );
}

export function loadStoredPluginSettings(): Record<string, Record<string, unknown>> {
  try {
    const raw = window.localStorage.getItem(STORAGE_PLUGIN_SETTINGS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, Record<string, unknown>>)
      : {};
  } catch {
    return {};
  }
}

export function loadStoredSuspendedByLayout(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(STORAGE_SUSPENDED_LAYOUT);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

export function loadStoredCustomThemes(): ThemePluginDefinition[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_CUSTOM_THEMES);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ThemePluginDefinition =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as ThemePluginDefinition).id === "string" &&
        typeof (item as ThemePluginDefinition).tokens === "object",
    );
  } catch {
    return [];
  }
}

export function loadStoredActiveSlots(
  defaults: Partial<Record<PluginSlotName, string>>,
): Partial<Record<PluginSlotName, string>> {
  try {
    const raw = window.localStorage.getItem(STORAGE_ACTIVE_SLOTS);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<Record<PluginSlotName, string>>;
    return { ...defaults, ...parsed };
  } catch {
    return defaults;
  }
}

export function persistPluginsToDisk(
  activeThemeId: string,
  activeSlotIds: Partial<Record<PluginSlotName, string>>,
  customThemes: ThemePluginDefinition[],
  pluginSettings: Record<string, Record<string, unknown>>,
  suspendedByLayout: Record<string, string>,
) {
  window.localStorage.setItem(STORAGE_THEME_ID, activeThemeId);
  window.localStorage.setItem(STORAGE_ACTIVE_SLOTS, JSON.stringify(activeSlotIds));
  window.localStorage.setItem(STORAGE_CUSTOM_THEMES, JSON.stringify(customThemes));
  window.localStorage.setItem(STORAGE_PLUGIN_SETTINGS, JSON.stringify(pluginSettings));
  window.localStorage.setItem(STORAGE_SUSPENDED_LAYOUT, JSON.stringify(suspendedByLayout));
  const cleanSlots: Record<string, string> = {};
  for (const [k, v] of Object.entries(activeSlotIds)) {
    if (typeof v === "string" && v.length > 0) {
      cleanSlots[k] = v;
    }
  }
  void bitariaApi
    .savePluginsState({
      active_theme_id: activeThemeId,
      active_slot_ids: cleanSlots,
      custom_themes: customThemes,
      plugin_settings: pluginSettings,
      suspended_by_layout: suspendedByLayout,
    })
    .catch(() => {});
}

export function convertInstalledSkinPackage(pkg: InstalledSkinPackage): ThemePluginDefinition {
  const scheme: PluginColorScheme = pkg.colorScheme === "light" ? "light" : "dark";
  const baseDark = BUILTIN_THEMES[0].darkTokens ?? BUILTIN_THEMES[0].tokens;
  const baseLight = BUILTIN_THEMES[0].lightTokens ?? BUILTIN_THEMES[0].tokens;
  const darkTokens = pkg.darkTokens
    ? mergeThemeTokens(baseDark, pkg.darkTokens)
    : pkg.tokens && scheme === "dark"
      ? mergeThemeTokens(baseDark, pkg.tokens)
      : undefined;
  const lightTokens = pkg.lightTokens
    ? mergeThemeTokens(baseLight, pkg.lightTokens)
    : pkg.tokens && scheme === "light"
      ? mergeThemeTokens(baseLight, pkg.tokens)
      : undefined;
  const base = scheme === "light" ? baseLight : baseDark;
  return {
    id: pkg.id,
    name: pkg.name,
    author: pkg.author,
    version: pkg.version,
    description: pkg.description || "外置 L1 皮肤包",
    colorScheme: scheme,
    builtin: false,
    tokens: mergeThemeTokens(
      base,
      pkg.tokens ?? (scheme === "light" ? pkg.lightTokens : pkg.darkTokens) ?? undefined,
    ),
    darkTokens,
    lightTokens,
    customCss: pkg.css ?? undefined,
  };
}
