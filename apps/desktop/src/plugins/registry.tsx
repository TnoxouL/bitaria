import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { bitariaApi } from "../api";
import { pushToast } from "../ui/ToastStack";
import { applyAccentPrefToDocument, useAccentPref } from "../utils/accentColorStore";
import { BUILTIN_FEATURE_PLUGINS } from "./featurePlugins";
import { extractMonetPalette, type MonetPalette } from "./monet";
import {
  PLUGIN_API_VERSION,
  validatePluginManifest,
  type BitAriaPluginContextValue,
  type FeaturePluginDefinition,
  type PluginColorScheme,
  type PluginSlotName,
  type SlotPluginDefinition,
  type ThemePluginDefinition,
} from "./sdk";
import { SlotBoundary } from "./SlotBoundary";
import {
  applyThemeToDocument,
  BUILTIN_THEMES,
  mergeThemeTokens,
  resolveThemeForScheme,
} from "./themes";

const STORAGE_THEME_ID = "bitaria.plugin.activeThemeId";
const STORAGE_COLOR_SCHEME = "bitaria.plugin.colorScheme";
const STORAGE_CUSTOM_THEMES = "bitaria.plugin.customThemes";
const STORAGE_ACTIVE_SLOTS = "bitaria.plugin.activeSlots";
const STORAGE_PLUGIN_SETTINGS = "bitaria.plugin.settings";

function isThemeDefinition(item: unknown): item is ThemePluginDefinition {
  return (
    typeof item === "object" &&
    item !== null &&
    typeof (item as ThemePluginDefinition).id === "string" &&
    typeof (item as ThemePluginDefinition).tokens === "object"
  );
}

function loadStoredPluginSettings(): Record<string, Record<string, unknown>> {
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

function persistPluginsToDisk(
  activeThemeId: string,
  activeSlotIds: Partial<Record<PluginSlotName, string>>,
  customThemes: ThemePluginDefinition[],
  pluginSettings: Record<string, Record<string, unknown>>,
) {
  window.localStorage.setItem(STORAGE_THEME_ID, activeThemeId);
  window.localStorage.setItem(STORAGE_ACTIVE_SLOTS, JSON.stringify(activeSlotIds));
  window.localStorage.setItem(STORAGE_CUSTOM_THEMES, JSON.stringify(customThemes));
  window.localStorage.setItem(STORAGE_PLUGIN_SETTINGS, JSON.stringify(pluginSettings));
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
    })
    .catch(() => {});
}

export interface PluginManagerValue {
  themes: ThemePluginDefinition[];
  activeTheme: ThemePluginDefinition;
  colorScheme: PluginColorScheme;
  setColorScheme: (scheme: PluginColorScheme) => void;
  toggleColorScheme: () => void;
  setActiveThemeId: (id: string) => void;
  importThemeManifestJson: (jsonText: string) => { ok: boolean; message: string };
  removeCustomTheme: (id: string) => void;
  slotPlugins: SlotPluginDefinition[];
  activeSlotIds: Partial<Record<PluginSlotName, string>>;
  setActiveSlotPlugin: (slot: PluginSlotName, pluginId: string) => void;
  registerSlotPlugin: (plugin: SlotPluginDefinition) => void;
  featurePlugins: FeaturePluginDefinition[];
  isFeatureEnabled: (pluginId: string) => boolean;
  toggleFeaturePlugin: (pluginId: string, enabled: boolean) => void;
  pluginSettings: Record<string, Record<string, unknown>>;
  updatePluginSetting: (pluginId: string, key: string, value: unknown) => void;
  resetPluginSettings: (pluginId: string) => void;
  monetPalette: MonetPalette | null;
}

const PluginDataContext = createContext<BitAriaPluginContextValue | null>(null);
const PluginManagerContext = createContext<PluginManagerValue | null>(null);

function loadStoredCustomThemes(): ThemePluginDefinition[] {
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

function loadStoredActiveSlots(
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

interface BitAriaPluginProviderProps {
  value: BitAriaPluginContextValue;
  builtinSlotPlugins: SlotPluginDefinition[];
  defaultSlotIds: Partial<Record<PluginSlotName, string>>;
  children: ReactNode;
}

declare global {
  interface Window {
    __BITARIA_PLUGIN_HOST__?: {
      apiVersion: typeof PLUGIN_API_VERSION;
      registerSlot: (plugin: SlotPluginDefinition) => void;
    };
  }
}

export function BitAriaPluginProvider({
  value,
  builtinSlotPlugins,
  defaultSlotIds,
  children,
}: BitAriaPluginProviderProps) {
  const [customThemes, setCustomThemes] = useState<ThemePluginDefinition[]>(loadStoredCustomThemes);
  const [activeThemeId, setActiveThemeIdState] = useState<string>(() => {
    return window.localStorage.getItem(STORAGE_THEME_ID) ?? BUILTIN_THEMES[0].id;
  });
  const [colorScheme, setColorSchemeState] = useState<PluginColorScheme>(() => {
    const saved = window.localStorage.getItem(STORAGE_COLOR_SCHEME);
    if (saved === "light" || saved === "dark") return saved;
    const initialId = window.localStorage.getItem(STORAGE_THEME_ID);
    const matched = BUILTIN_THEMES.find((t) => t.id === initialId);
    return matched?.colorScheme ?? "dark";
  });
  const [externalSlots, setExternalSlots] = useState<SlotPluginDefinition[]>([]);
  const [activeSlotIds, setActiveSlotIds] = useState<Partial<Record<PluginSlotName, string>>>(() =>
    loadStoredActiveSlots(defaultSlotIds),
  );
  const [pluginSettings, setPluginSettings] = useState<Record<string, Record<string, unknown>>>(
    loadStoredPluginSettings,
  );
  const [monetPalette, setMonetPalette] = useState<MonetPalette | null>(null);

  const themes = useMemo(() => [...BUILTIN_THEMES, ...customThemes], [customThemes]);
  const rawActiveTheme = useMemo(
    () => themes.find((t) => t.id === activeThemeId) ?? BUILTIN_THEMES[0],
    [themes, activeThemeId],
  );
  const activeTheme = useMemo(
    () => resolveThemeForScheme(rawActiveTheme, colorScheme),
    [rawActiveTheme, colorScheme],
  );

  const setColorScheme = useCallback((scheme: PluginColorScheme) => {
    setColorSchemeState(scheme);
    try {
      window.localStorage.setItem(STORAGE_COLOR_SCHEME, scheme);
    } catch {
      void 0;
    }
  }, []);

  const toggleColorScheme = useCallback(() => {
    setColorSchemeState((prev) => {
      const next: PluginColorScheme = prev === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem(STORAGE_COLOR_SCHEME, next);
      } catch {
        void 0;
      }
      return next;
    });
  }, []);

  const slotPlugins = useMemo(
    () => [...builtinSlotPlugins, ...externalSlots],
    [builtinSlotPlugins, externalSlots],
  );

  const currentCoverUrl =
    value.progress.current_item?.source_type === "provider_track"
      ? value.progress.current_item.track.cover_url
      : null;
  const materialSettings = pluginSettings["official.material-you-nowplaying"] ?? {};
  const monetEnabled =
    activeSlotIds.nowPlaying === "official.material-you-nowplaying" &&
    materialSettings.dynamicMonetColor !== false;

  useEffect(() => {
    let cancelled = false;
    void extractMonetPalette(currentCoverUrl).then((pal) => {
      if (!cancelled) setMonetPalette(pal);
    });
    return () => {
      cancelled = true;
    };
  }, [currentCoverUrl]);

  useEffect(() => {
    let disposed = false;
    void bitariaApi
      .getPluginsState()
      .then((persisted) => {
        if (disposed) return;
        const diskThemes = Array.isArray(persisted.custom_themes)
          ? persisted.custom_themes.filter(isThemeDefinition)
          : [];
        const diskSettings =
          persisted.plugin_settings && typeof persisted.plugin_settings === "object"
            ? persisted.plugin_settings
            : {};
        const hasDiskData =
          persisted.active_theme_id !== null ||
          Object.keys(persisted.active_slot_ids ?? {}).length > 0 ||
          diskThemes.length > 0 ||
          Object.keys(diskSettings).length > 0;
        if (hasDiskData) {
          setCustomThemes(diskThemes);
          if (persisted.active_theme_id) setActiveThemeIdState(persisted.active_theme_id);
          if (persisted.active_slot_ids && Object.keys(persisted.active_slot_ids).length > 0) {
            setActiveSlotIds((prev) => ({
              ...prev,
              ...(persisted.active_slot_ids as Partial<Record<PluginSlotName, string>>),
            }));
          }
          if (Object.keys(diskSettings).length > 0) {
            setPluginSettings(diskSettings);
          }
        } else {
          persistPluginsToDisk(activeThemeId, activeSlotIds, customThemes, pluginSettings);
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
    };
  }, []);

  const accentPref = useAccentPref();

  useEffect(() => {
    applyThemeToDocument(activeTheme);
    const root = document.documentElement;
    const isLight = activeTheme.colorScheme === "light";
    const isMaterial = activeSlotIds.nowPlaying === "official.material-you-nowplaying";
    if (isMaterial) {
      root.dataset.baSkin = "material-you";
    } else {
      delete root.dataset.baSkin;
    }
    if (monetEnabled && monetPalette) {
      root.style.setProperty("--ba-accent", isLight ? monetPalette.accentLight : monetPalette.accentDark);
      root.style.setProperty("--ba-bg-base", isLight ? monetPalette.surfaceLight : monetPalette.surfaceDark);
      root.style.setProperty("--ba-bg-elevated", isLight ? monetPalette.elevatedLight : monetPalette.elevatedDark);
      root.style.setProperty(
        "--ba-md3-container",
        isLight ? monetPalette.containerLight : monetPalette.containerDark,
      );
      root.style.setProperty("--ba-md3-hue", String(monetPalette.hue));
    } else {
      root.style.removeProperty("--ba-md3-container");
      root.style.removeProperty("--ba-md3-hue");
    }
    applyAccentPrefToDocument(
      isLight,
      monetEnabled && monetPalette
        ? isLight
          ? monetPalette.accentLight
          : monetPalette.accentDark
        : activeTheme.tokens.accent,
      activeTheme.tokens.accentContrast,
    );
  }, [activeTheme, activeSlotIds.nowPlaying, monetEnabled, monetPalette, accentPref]);

  const setActiveThemeId = useCallback(
    (id: string) => {
      setActiveThemeIdState(id);
      persistPluginsToDisk(id, activeSlotIds, customThemes, pluginSettings);
    },
    [activeSlotIds, customThemes, pluginSettings],
  );

  const importThemeManifestJson = useCallback(
    (jsonText: string): { ok: boolean; message: string } => {
      try {
        const parsed = JSON.parse(jsonText) as unknown;
        const check = validatePluginManifest(parsed);
        if (!check.ok || !check.manifest) {
          return { ok: false, message: check.error ?? "插件清单校验失败" };
        }
        if (check.manifest.kind !== "theme") {
          return { ok: false, message: '当前导入仅支持 kind: "theme" 的主题令牌包' };
        }
        const baseTheme =
          check.manifest.colorScheme === "light" ? BUILTIN_THEMES[2] : BUILTIN_THEMES[0];
        const nextTheme: ThemePluginDefinition = {
          id: check.manifest.id,
          name: check.manifest.name,
          author: check.manifest.author,
          version: check.manifest.version,
          description: check.manifest.description || "外部导入主题包",
          colorScheme: check.manifest.colorScheme ?? "dark",
          builtin: false,
          tokens: mergeThemeTokens(baseTheme.tokens, check.manifest.tokens),
          customCss: check.manifest.customCss,
        };
        const updated = [...customThemes.filter((item) => item.id !== nextTheme.id), nextTheme];
        setCustomThemes(updated);
        setActiveThemeIdState(nextTheme.id);
        persistPluginsToDisk(nextTheme.id, activeSlotIds, updated, pluginSettings);
        return { ok: true, message: `已安装并启用主题：${nextTheme.name}` };
      } catch (err: unknown) {
        return { ok: false, message: `JSON 解析失败：${String(err)}` };
      }
    },
    [activeSlotIds, customThemes, pluginSettings],
  );

  const removeCustomTheme = useCallback(
    (id: string) => {
      const updated = customThemes.filter((item) => item.id !== id);
      const nextActiveId = activeThemeId === id ? BUILTIN_THEMES[0].id : activeThemeId;
      setCustomThemes(updated);
      if (nextActiveId !== activeThemeId) {
        setActiveThemeIdState(nextActiveId);
      }
      persistPluginsToDisk(nextActiveId, activeSlotIds, updated, pluginSettings);
    },
    [activeSlotIds, activeThemeId, customThemes, pluginSettings],
  );

  const setActiveSlotPlugin = useCallback(
    (slot: PluginSlotName, pluginId: string) => {
      const next = { ...activeSlotIds, [slot]: pluginId };
      setActiveSlotIds(next);
      persistPluginsToDisk(activeThemeId, next, customThemes, pluginSettings);
    },
    [activeSlotIds, activeThemeId, customThemes, pluginSettings],
  );

  const updatePluginSetting = useCallback(
    (pluginId: string, key: string, val: unknown) => {
      const next = {
        ...pluginSettings,
        [pluginId]: { ...(pluginSettings[pluginId] ?? {}), [key]: val },
      };
      setPluginSettings(next);
      persistPluginsToDisk(activeThemeId, activeSlotIds, customThemes, next);
    },
    [activeSlotIds, activeThemeId, customThemes, pluginSettings],
  );

  const resetPluginSettings = useCallback(
    (pluginId: string) => {
      const prevCfg = pluginSettings[pluginId];
      const preservedEnabled =
        prevCfg && typeof prevCfg.__enabled === "boolean" ? { __enabled: prevCfg.__enabled } : {};
      const next = { ...pluginSettings, [pluginId]: preservedEnabled };
      setPluginSettings(next);
      persistPluginsToDisk(activeThemeId, activeSlotIds, customThemes, next);
    },
    [activeSlotIds, activeThemeId, customThemes, pluginSettings],
  );

  const isFeatureEnabled = useCallback(
    (pluginId: string) => {
      const stored = pluginSettings[pluginId]?.__enabled;
      if (typeof stored === "boolean") return stored;
      const def = BUILTIN_FEATURE_PLUGINS.find((p) => p.id === pluginId);
      return def ? def.enabledByDefault : false;
    },
    [pluginSettings],
  );

  const toggleFeaturePlugin = useCallback(
    (pluginId: string, enabled: boolean) => {
      updatePluginSetting(pluginId, "__enabled", enabled);
    },
    [updatePluginSetting],
  );

  const registerSlotPlugin = useCallback((plugin: SlotPluginDefinition) => {
    setExternalSlots((prev) => {
      const filtered = prev.filter((item) => item.id !== plugin.id);
      return [...filtered, plugin];
    });
  }, []);

  useEffect(() => {
    window.__BITARIA_PLUGIN_HOST__ = {
      apiVersion: PLUGIN_API_VERSION,
      registerSlot: registerSlotPlugin,
    };
    return () => {
      delete window.__BITARIA_PLUGIN_HOST__;
    };
  }, [registerSlotPlugin]);

  const managerValue = useMemo<PluginManagerValue>(
    () => ({
      themes,
      activeTheme,
      colorScheme,
      setColorScheme,
      toggleColorScheme,
      setActiveThemeId,
      importThemeManifestJson,
      removeCustomTheme,
      slotPlugins,
      activeSlotIds,
      setActiveSlotPlugin,
      registerSlotPlugin,
      featurePlugins: BUILTIN_FEATURE_PLUGINS,
      isFeatureEnabled,
      toggleFeaturePlugin,
      pluginSettings,
      updatePluginSetting,
      resetPluginSettings,
      monetPalette,
    }),
    [
      themes,
      activeTheme,
      colorScheme,
      setColorScheme,
      toggleColorScheme,
      setActiveThemeId,
      importThemeManifestJson,
      removeCustomTheme,
      slotPlugins,
      activeSlotIds,
      setActiveSlotPlugin,
      registerSlotPlugin,
      isFeatureEnabled,
      toggleFeaturePlugin,
      pluginSettings,
      updatePluginSetting,
      resetPluginSettings,
      monetPalette,
    ],
  );

  return (
    <PluginManagerContext.Provider value={managerValue}>
      <PluginDataContext.Provider value={value}>
        {BUILTIN_FEATURE_PLUGINS.map((plugin) => {
          if (!isFeatureEnabled(plugin.id)) return null;
          const Runtime = plugin.runtimeComponent;
          return (
            <SlotBoundary key={plugin.id} pluginId={plugin.id} slotName="mainShell" fallback={null}>
              <Runtime
                ctx={value}
                settings={pluginSettings[plugin.id] ?? {}}
                notify={(msg) => pushToast(msg)}
              />
            </SlotBoundary>
          );
        })}
        {children}
      </PluginDataContext.Provider>
    </PluginManagerContext.Provider>
  );
}

export function useBitAriaPluginContext(): BitAriaPluginContextValue {
  const ctx = useContext(PluginDataContext);
  if (ctx === null) {
    throw new Error("useBitAriaPluginContext must be used inside BitAriaPluginProvider");
  }
  return ctx;
}

export function usePluginManager(): PluginManagerValue {
  const mgr = useContext(PluginManagerContext);
  if (mgr === null) {
    throw new Error("usePluginManager must be used inside BitAriaPluginProvider");
  }
  return mgr;
}

interface PluginSlotProps {
  slot: PluginSlotName;
  fallback: ReactNode;
}

export function PluginSlot({ slot, fallback }: PluginSlotProps) {
  const ctx = useBitAriaPluginContext();
  const mgr = usePluginManager();
  const preferredId = mgr.activeSlotIds[slot];
  const candidates = mgr.slotPlugins.filter((item) => item.slot === slot);
  const activePlugin =
    candidates.find((item) => item.id === preferredId) ?? candidates[0] ?? null;

  if (activePlugin === null) {
    return <>{fallback}</>;
  }

  const ActiveComponent = activePlugin.component;
  return (
    <SlotBoundary pluginId={activePlugin.id} slotName={slot} fallback={fallback}>
      <ActiveComponent ctx={ctx} />
    </SlotBoundary>
  );
}
