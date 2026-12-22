import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  PLUGIN_API_VERSION,
  validatePluginManifest,
  type BitAriaPluginContextValue,
  type PluginSlotName,
  type SlotPluginDefinition,
  type ThemePluginDefinition,
} from "./sdk";
import { SlotBoundary } from "./SlotBoundary";
import { applyThemeToDocument, BUILTIN_THEMES, mergeThemeTokens } from "./themes";

const STORAGE_THEME_ID = "bitaria.plugin.activeThemeId";
const STORAGE_CUSTOM_THEMES = "bitaria.plugin.customThemes";
const STORAGE_ACTIVE_SLOTS = "bitaria.plugin.activeSlots";

export interface PluginManagerValue {
  themes: ThemePluginDefinition[];
  activeTheme: ThemePluginDefinition;
  setActiveThemeId: (id: string) => void;
  importThemeManifestJson: (jsonText: string) => { ok: boolean; message: string };
  removeCustomTheme: (id: string) => void;
  slotPlugins: SlotPluginDefinition[];
  activeSlotIds: Partial<Record<PluginSlotName, string>>;
  setActiveSlotPlugin: (slot: PluginSlotName, pluginId: string) => void;
  registerSlotPlugin: (plugin: SlotPluginDefinition) => void;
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
  const [externalSlots, setExternalSlots] = useState<SlotPluginDefinition[]>([]);
  const [activeSlotIds, setActiveSlotIds] = useState<Partial<Record<PluginSlotName, string>>>(() =>
    loadStoredActiveSlots(defaultSlotIds),
  );

  const themes = useMemo(() => [...BUILTIN_THEMES, ...customThemes], [customThemes]);
  const activeTheme = useMemo(
    () => themes.find((t) => t.id === activeThemeId) ?? BUILTIN_THEMES[0],
    [themes, activeThemeId],
  );

  const slotPlugins = useMemo(
    () => [...builtinSlotPlugins, ...externalSlots],
    [builtinSlotPlugins, externalSlots],
  );

  useEffect(() => {
    applyThemeToDocument(activeTheme);
  }, [activeTheme]);

  const setActiveThemeId = useCallback((id: string) => {
    setActiveThemeIdState(id);
    window.localStorage.setItem(STORAGE_THEME_ID, id);
  }, []);

  const importThemeManifestJson = useCallback((jsonText: string): { ok: boolean; message: string } => {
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
      setCustomThemes((prev) => {
        const filtered = prev.filter((item) => item.id !== nextTheme.id);
        const updated = [...filtered, nextTheme];
        window.localStorage.setItem(STORAGE_CUSTOM_THEMES, JSON.stringify(updated));
        return updated;
      });
      setActiveThemeIdState(nextTheme.id);
      window.localStorage.setItem(STORAGE_THEME_ID, nextTheme.id);
      return { ok: true, message: `已安装并启用主题：${nextTheme.name}` };
    } catch (err: unknown) {
      return { ok: false, message: `JSON 解析失败：${String(err)}` };
    }
  }, []);

  const removeCustomTheme = useCallback(
    (id: string) => {
      setCustomThemes((prev) => {
        const updated = prev.filter((item) => item.id !== id);
        window.localStorage.setItem(STORAGE_CUSTOM_THEMES, JSON.stringify(updated));
        return updated;
      });
      if (activeThemeId === id) {
        setActiveThemeId(BUILTIN_THEMES[0].id);
      }
    },
    [activeThemeId, setActiveThemeId],
  );

  const setActiveSlotPlugin = useCallback((slot: PluginSlotName, pluginId: string) => {
    setActiveSlotIds((prev) => {
      const next = { ...prev, [slot]: pluginId };
      window.localStorage.setItem(STORAGE_ACTIVE_SLOTS, JSON.stringify(next));
      return next;
    });
  }, []);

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
      setActiveThemeId,
      importThemeManifestJson,
      removeCustomTheme,
      slotPlugins,
      activeSlotIds,
      setActiveSlotPlugin,
      registerSlotPlugin,
    }),
    [
      themes,
      activeTheme,
      setActiveThemeId,
      importThemeManifestJson,
      removeCustomTheme,
      slotPlugins,
      activeSlotIds,
      setActiveSlotPlugin,
      registerSlotPlugin,
    ],
  );

  return (
    <PluginManagerContext.Provider value={managerValue}>
      <PluginDataContext.Provider value={value}>{children}</PluginDataContext.Provider>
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
