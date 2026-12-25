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
import { BUILTIN_FEATURE_PLUGINS, SourceManagerRuntime } from "./featurePlugins";
import {
  evaluateActivationBinding,
  reconcileLayoutSwitch,
} from "./layoutBinding";
import { extractMonetPalette, type MonetPalette } from "./monet";
import {
  DEFAULT_MAIN_SHELL_ID,
  PLUGIN_API_VERSION,
  validatePluginManifest,
  type BitAriaPluginContextValue,
  type FeaturePluginDefinition,
  type MainShellProps,
  type PluginColorScheme,
  type PluginLayoutBinding,
  type PluginSlotName,
  type SlotPluginDefinition,
  type ThemePluginDefinition,
} from "./sdk";
import { SlotBoundary } from "./SlotBoundary";
import {
  STORAGE_COLOR_SCHEME,
  STORAGE_THEME_ID,
  convertInstalledSkinPackage,
  isThemeDefinition,
  loadStoredActiveSlots,
  loadStoredCustomThemes,
  loadStoredPluginSettings,
  loadStoredSuspendedByLayout,
  persistPluginsToDisk,
} from "./storage";
import {
  applyThemeToDocument,
  BUILTIN_THEMES,
  mergeThemeTokens,
  resolveThemeForScheme,
} from "./themes";

export interface PluginManagerValue {
  themes: ThemePluginDefinition[];
  diskSkins: ThemePluginDefinition[];
  activeTheme: ThemePluginDefinition;
  colorScheme: PluginColorScheme;
  setColorScheme: (scheme: PluginColorScheme) => void;
  toggleColorScheme: () => void;
  setActiveThemeId: (id: string) => void;
  importThemeManifestJson: (jsonText: string) => { ok: boolean; message: string };
  removeCustomTheme: (id: string) => void;
  installDiskSkinPackage: () => Promise<{ ok: boolean; message: string }>;
  installDiskSkinFromUrl: (downloadUrl: string) => Promise<{ ok: boolean; message: string }>;
  uninstallDiskSkinPackage: (skinId: string) => Promise<void>;
  refreshDiskSkins: () => Promise<void>;
  slotPlugins: SlotPluginDefinition[];
  layoutPlugins: SlotPluginDefinition[];
  activeLayoutId: string;
  setActiveLayout: (layoutId: string) => void;
  suspendedByLayout: Record<string, string>;
  isPluginSuspendedByLayout: (pluginId: string) => boolean;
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
  const [diskSkins, setDiskSkins] = useState<ThemePluginDefinition[]>([]);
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
  const [suspendedByLayout, setSuspendedByLayout] = useState<Record<string, string>>(
    loadStoredSuspendedByLayout,
  );
  const [monetPalette, setMonetPalette] = useState<MonetPalette | null>(null);

  const themes = useMemo(() => {
    const map = new Map<string, ThemePluginDefinition>();
    for (const t of BUILTIN_THEMES) map.set(t.id, t);
    for (const t of customThemes) map.set(t.id, t);
    for (const t of diskSkins) map.set(t.id, t);
    return Array.from(map.values());
  }, [customThemes, diskSkins]);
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
  const layoutPlugins = useMemo(
    () => slotPlugins.filter((item) => item.slot === "mainShell"),
    [slotPlugins],
  );
  const activeLayoutId = activeSlotIds.mainShell || DEFAULT_MAIN_SHELL_ID;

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
          if (
            persisted.suspended_by_layout &&
            typeof persisted.suspended_by_layout === "object" &&
            Object.keys(persisted.suspended_by_layout).length > 0
          ) {
            setSuspendedByLayout(persisted.suspended_by_layout);
          }
        } else {
          persistPluginsToDisk(
            activeThemeId,
            activeSlotIds,
            customThemes,
            pluginSettings,
            suspendedByLayout,
          );
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
    };
  }, []);

  const accentPref = useAccentPref();

  const refreshDiskSkins = useCallback(async () => {
    try {
      const pkgs = await bitariaApi.listSkinPackages();
      setDiskSkins(pkgs.map(convertInstalledSkinPackage));
    } catch {
      void 0;
    }
  }, []);

  useEffect(() => {
    void refreshDiskSkins();
  }, [refreshDiskSkins]);

  useEffect(() => {
    applyThemeToDocument(activeTheme);
    const root = document.documentElement;
    root.dataset.bitariaSkin = activeTheme.id;
    let styleEl = document.getElementById("bitaria-external-skin-css") as HTMLStyleElement | null;
    if (activeTheme.customCss && activeTheme.customCss.trim().length > 0) {
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "bitaria-external-skin-css";
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = activeTheme.customCss;
    } else if (styleEl) {
      styleEl.remove();
    }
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
      persistPluginsToDisk(id, activeSlotIds, customThemes, pluginSettings, suspendedByLayout);
    },
    [activeSlotIds, customThemes, pluginSettings, suspendedByLayout],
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
        persistPluginsToDisk(
          nextTheme.id,
          activeSlotIds,
          updated,
          pluginSettings,
          suspendedByLayout,
        );
        return { ok: true, message: `已安装并启用主题：${nextTheme.name}` };
      } catch (err: unknown) {
        return { ok: false, message: `JSON 解析失败：${String(err)}` };
      }
    },
    [activeSlotIds, customThemes, pluginSettings, suspendedByLayout],
  );

  const installDiskSkinPackage = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    try {
      const picked = await bitariaApi.pickSkinPackageFile();
      if (!picked) return { ok: false, message: "" };
      const pkgs = await bitariaApi.installSkinPackage(picked);
      const converted = pkgs.map(convertInstalledSkinPackage);
      setDiskSkins(converted);
      return { ok: true, message: "已导入外置皮肤包" };
    } catch (err) {
      return { ok: false, message: `导入皮肤包失败：${String(err)}` };
    }
  }, []);

  const installDiskSkinFromUrl = useCallback(
    async (downloadUrl: string): Promise<{ ok: boolean; message: string }> => {
      try {
        const pkgs = await bitariaApi.installSkinPackageFromUrl(downloadUrl);
        setDiskSkins(pkgs.map(convertInstalledSkinPackage));
        return { ok: true, message: "已在线下载并安装外置皮肤包" };
      } catch (err) {
        return { ok: false, message: `在线安装皮肤包失败：${String(err)}` };
      }
    },
    [],
  );

  const uninstallDiskSkinPackage = useCallback(
    async (skinId: string) => {
      const pkgs = await bitariaApi.uninstallSkinPackage(skinId);
      setDiskSkins(pkgs.map(convertInstalledSkinPackage));
      if (activeThemeId === skinId) {
        setActiveThemeIdState(BUILTIN_THEMES[0].id);
        persistPluginsToDisk(
          BUILTIN_THEMES[0].id,
          activeSlotIds,
          customThemes,
          pluginSettings,
          suspendedByLayout,
        );
      }
    },
    [activeThemeId, activeSlotIds, customThemes, pluginSettings, suspendedByLayout],
  );

  const removeCustomTheme = useCallback(
    (id: string) => {
      const updated = customThemes.filter((item) => item.id !== id);
      const nextActiveId = activeThemeId === id ? BUILTIN_THEMES[0].id : activeThemeId;
      setCustomThemes(updated);
      if (nextActiveId !== activeThemeId) {
        setActiveThemeIdState(nextActiveId);
      }
      persistPluginsToDisk(
        nextActiveId,
        activeSlotIds,
        updated,
        pluginSettings,
        suspendedByLayout,
      );
    },
    [activeSlotIds, activeThemeId, customThemes, pluginSettings, suspendedByLayout],
  );

  const setActiveLayout = useCallback(
    (layoutId: string) => {
      const targetLayoutId = layoutId || DEFAULT_MAIN_SHELL_ID;
      const slotBindings: Record<string, PluginLayoutBinding | undefined> = {};
      for (const sp of slotPlugins) {
        slotBindings[sp.id] = sp.layoutBinding;
      }
      const featureEnabledMap: Record<string, boolean> = {};
      const featureBindings: Record<string, PluginLayoutBinding | undefined> = {};
      for (const fp of BUILTIN_FEATURE_PLUGINS) {
        const stored = pluginSettings[fp.id]?.__enabled;
        featureEnabledMap[fp.id] = typeof stored === "boolean" ? stored : fp.enabledByDefault;
        featureBindings[fp.id] = fp.layoutBinding;
      }
      const reconciled = reconcileLayoutSwitch({
        nextLayoutId: targetLayoutId,
        activeSlotIds,
        defaultSlotIds,
        slotBindings,
        featureEnabledMap,
        featureBindings,
        suspendedByLayout,
      });
      const nextSlots = reconciled.nextActiveSlotIds as Partial<Record<PluginSlotName, string>>;
      const nextSettings = { ...pluginSettings };
      for (const [pid, en] of Object.entries(reconciled.nextFeatureChanges)) {
        nextSettings[pid] = { ...(nextSettings[pid] ?? {}), __enabled: en };
      }
      setActiveSlotIds(nextSlots);
      setPluginSettings(nextSettings);
      setSuspendedByLayout(reconciled.nextSuspendedByLayout);
      persistPluginsToDisk(
        activeThemeId,
        nextSlots,
        customThemes,
        nextSettings,
        reconciled.nextSuspendedByLayout,
      );
      if (reconciled.suspendedIds.length > 0) {
        pushToast(`已自动暂停 ${reconciled.suspendedIds.length} 个不兼容当前布局的绑定插件`);
      }
      if (reconciled.restoredIds.length > 0) {
        pushToast(`已自动恢复 ${reconciled.restoredIds.length} 个与当前布局匹配的插件`);
      }
    },
    [
      activeSlotIds,
      activeThemeId,
      customThemes,
      defaultSlotIds,
      pluginSettings,
      slotPlugins,
      suspendedByLayout,
    ],
  );

  const setActiveSlotPlugin = useCallback(
    (slot: PluginSlotName, pluginId: string) => {
      if (slot === "mainShell") {
        setActiveLayout(pluginId);
        return;
      }
      const targetPlugin = slotPlugins.find((p) => p.id === pluginId);
      const installedLayouts = layoutPlugins.map((l) => l.id);
      const decision = evaluateActivationBinding(
        targetPlugin?.layoutBinding,
        activeLayoutId,
        installedLayouts,
      );
      if (decision.action === "missing_required_layout") {
        pushToast(`该插件需搭配布局「${decision.targetLayoutId}」使用，请先安装对应布局插件`);
        return;
      }
      let nextSlots: Partial<Record<PluginSlotName, string>> = {
        ...activeSlotIds,
        [slot]: pluginId,
      };
      if (decision.action === "auto_switch") {
        nextSlots = { ...nextSlots, mainShell: decision.targetLayoutId };
        const layoutName =
          layoutPlugins.find((l) => l.id === decision.targetLayoutId)?.name ??
          decision.targetLayoutId;
        pushToast(`已自动切换至绑定布局「${layoutName}」`);
      } else if (decision.action === "suggest_switch") {
        const layoutName =
          layoutPlugins.find((l) => l.id === decision.targetLayoutId)?.name ??
          decision.targetLayoutId;
        pushToast(`提示：该插件推荐搭配「${layoutName}」使用`);
      }
      const nextSuspended = { ...suspendedByLayout };
      delete nextSuspended[`slot:${slot}`];
      setActiveSlotIds(nextSlots);
      setSuspendedByLayout(nextSuspended);
      persistPluginsToDisk(activeThemeId, nextSlots, customThemes, pluginSettings, nextSuspended);
    },
    [
      activeLayoutId,
      activeSlotIds,
      activeThemeId,
      customThemes,
      layoutPlugins,
      pluginSettings,
      setActiveLayout,
      slotPlugins,
      suspendedByLayout,
    ],
  );

  const updatePluginSetting = useCallback(
    (pluginId: string, key: string, val: unknown) => {
      const next = {
        ...pluginSettings,
        [pluginId]: { ...(pluginSettings[pluginId] ?? {}), [key]: val },
      };
      setPluginSettings(next);
      persistPluginsToDisk(activeThemeId, activeSlotIds, customThemes, next, suspendedByLayout);
    },
    [activeSlotIds, activeThemeId, customThemes, pluginSettings, suspendedByLayout],
  );

  const resetPluginSettings = useCallback(
    (pluginId: string) => {
      const prevCfg = pluginSettings[pluginId];
      const preservedEnabled =
        prevCfg && typeof prevCfg.__enabled === "boolean" ? { __enabled: prevCfg.__enabled } : {};
      const next = { ...pluginSettings, [pluginId]: preservedEnabled };
      setPluginSettings(next);
      persistPluginsToDisk(activeThemeId, activeSlotIds, customThemes, next, suspendedByLayout);
    },
    [activeSlotIds, activeThemeId, customThemes, pluginSettings, suspendedByLayout],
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
      if (enabled) {
        const fp = BUILTIN_FEATURE_PLUGINS.find((p) => p.id === pluginId);
        const decision = evaluateActivationBinding(
          fp?.layoutBinding,
          activeLayoutId,
          layoutPlugins.map((l) => l.id),
        );
        if (decision.action === "missing_required_layout") {
          pushToast(`该插件需搭配布局「${decision.targetLayoutId}」使用，请先安装对应布局插件`);
          return;
        }
        if (decision.action === "auto_switch") {
          setActiveLayout(decision.targetLayoutId);
        } else if (decision.action === "suggest_switch") {
          const layoutName =
            layoutPlugins.find((l) => l.id === decision.targetLayoutId)?.name ??
            decision.targetLayoutId;
          pushToast(`提示：该插件推荐搭配「${layoutName}」使用`);
        }
      }
      updatePluginSetting(pluginId, "__enabled", enabled);
    },
    [activeLayoutId, layoutPlugins, setActiveLayout, updatePluginSetting],
  );

  const isPluginSuspendedByLayout = useCallback(
    (pluginId: string) => Object.values(suspendedByLayout).includes(pluginId),
    [suspendedByLayout],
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
      diskSkins,
      activeTheme,
      colorScheme,
      setColorScheme,
      toggleColorScheme,
      setActiveThemeId,
      importThemeManifestJson,
      removeCustomTheme,
      installDiskSkinPackage,
      installDiskSkinFromUrl,
      uninstallDiskSkinPackage,
      refreshDiskSkins,
      slotPlugins,
      layoutPlugins,
      activeLayoutId,
      setActiveLayout,
      suspendedByLayout,
      isPluginSuspendedByLayout,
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
      diskSkins,
      activeTheme,
      colorScheme,
      setColorScheme,
      toggleColorScheme,
      setActiveThemeId,
      importThemeManifestJson,
      removeCustomTheme,
      installDiskSkinPackage,
      installDiskSkinFromUrl,
      uninstallDiskSkinPackage,
      refreshDiskSkins,
      slotPlugins,
      layoutPlugins,
      activeLayoutId,
      setActiveLayout,
      suspendedByLayout,
      isPluginSuspendedByLayout,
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
        <SourceManagerRuntime settings={pluginSettings["official.source-manager"] ?? {}} />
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
  shell?: MainShellProps;
}

export function PluginSlot({ slot, fallback, shell }: PluginSlotProps) {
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
      <ActiveComponent ctx={ctx} shell={shell} />
    </SlotBoundary>
  );
}
