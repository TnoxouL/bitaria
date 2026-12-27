import { useCallback, useEffect, useMemo, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  ArrowUpCircle,
  Download,
  FolderInput,
  Globe,
  PackagePlus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import type { AudioProviderStatus, InstalledFeaturePackage } from "../types";
import { bitariaApi } from "../api";
import { AccentColorRow } from "../components/settings/AccentColorRow";
import { CustomToggle } from "../components/UiControls";
import { usePluginManager } from "../plugins/registry";
import { formatLayoutBindingBadge } from "../plugins/layoutBadge";
import {
  DEFAULT_MAIN_SHELL_ID,
  type PluginLayoutBinding,
  type PluginManifestV1,
} from "../plugins/sdk";
import { loadPluginSources, savePluginSources, type PluginSourceEntry } from "../plugins/sourcesStore";
import { PluginConfigPage } from "../ui/PluginConfigPage";
import { PluginSourcesView } from "../ui/PluginSourcesView";

type ScopeTab = "all" | "installed" | "store" | "updates";
type LevelTab = "ALL" | "L1" | "L2" | "L3";

function isNewerVersion(remote: string, local: string): boolean {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, "")
      .split("-")[0]
      .split(".")
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      });
  const r = parse(remote);
  const l = parse(local);
  const len = Math.max(r.length, l.length);
  for (let i = 0; i < len; i += 1) {
    const rv = r[i] ?? 0;
    const lv = l[i] ?? 0;
    if (rv > lv) return true;
    if (rv < lv) return false;
  }
  return false;
}

interface StoreCatalogItem {
  manifest: PluginManifestV1;
  sourceName: string;
}

const FALLBACK_CATALOG: StoreCatalogItem[] = [];

const SAMPLE_THEME_JSON = JSON.stringify(
  {
    id: "community.example-skin",
    name: "示例外置皮肤",
    version: "1.0.0",
    apiVersion: "1",
    kind: "theme",
    author: "Community",
    description: "自定义明暗双态令牌皮肤包示例",
    colorScheme: "dark",
    tokens: { bgBase: "#0a0c10", bgElevated: "#141820", accent: "#38bdf8" },
  },
  null,
  2,
);

interface UnifiedCard {
  id: string;
  name: string;
  author: string;
  version: string;
  oneLine: string;
  level: "L1" | "L2" | "L3";
  levelTag?: string;
  cardKind?: "layout" | "slot" | "skin" | "feature" | "external-provider" | "external-feature";
  providerId?: string;
  layoutBinding?: PluginLayoutBinding;
  suspended?: boolean;
  installed: boolean;
  active: boolean;
  builtin?: boolean;
  hasConfig: boolean;
  gradient: string;
  coverUrl?: string;
  repo?: string;
  sourceName: string;
  storeManifest?: PluginManifestV1;
  updateManifest?: PluginManifestV1;
}

function toFastCoverUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  const match = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(
    trimmed,
  );
  if (match) {
    return `https://cdn.jsdelivr.net/gh/${match[1]}/${match[2]}@${match[3]}/${match[4]}`;
  }
  return trimmed;
}

function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
      <path
        d={
          "M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 " +
          "0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13" +
          "-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66" +
          ".07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15" +
          "-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 " +
          "1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 " +
          "1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 " +
          "1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
        }
      />
    </svg>
  );
}

interface PluginSettingsSectionProps {
  onNotice: (msg: string) => void;
}

function slotGradient(id: string): string {
  if (id.includes("layout-classic")) return "linear-gradient(135deg,#1e1b4b 0%,#4338ca 52%,#6366f1 100%)";
  if (id.includes("material-you")) return "linear-gradient(135deg,#f59e0b 0%,#ea580c 52%,#7c2d12 100%)";
  if (id.includes("vinyl")) return "linear-gradient(135deg,#292524 0%,#78350f 55%,#f59e0b 100%)";
  return "linear-gradient(135deg,#0f172a 0%,#0369a1 55%,#38bdf8 100%)";
}

function themeGradient(bg?: string, elev?: string, accent?: string): string {
  return `linear-gradient(135deg,${bg ?? "#111318"} 0%,${elev ?? "#1e293b"} 55%,${accent ?? "#38bdf8"} 100%)`;
}

function resolvePlatformDownloadUrl(m: PluginManifestV1): string | null {
  if (m.downloads) {
    const ua = navigator.userAgent.toLowerCase();
    const key = ua.includes("win")
      ? "windows-x64"
      : ua.includes("mac")
        ? "macos-arm64"
        : "linux-x64";
    if (m.downloads[key]) return m.downloads[key];
    if (m.downloads.noarch) return m.downloads.noarch;
  }
  return m.downloadUrl ?? null;
}

export function PluginSettingsSection({ onNotice }: PluginSettingsSectionProps) {
  const mgr = usePluginManager();
  const [scope, setScope] = useState<ScopeTab>("all");
  const [level, setLevel] = useState<LevelTab>("ALL");
  const [query, setQuery] = useState("");
  const [sources, setSources] = useState<PluginSourceEntry[]>(loadPluginSources);
  const [catalog, setCatalog] = useState<StoreCatalogItem[]>(FALLBACK_CATALOG);
  const [loading, setLoading] = useState(false);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [updatingAll, setUpdatingAll] = useState(false);
  const [confirmUninstallId, setConfirmUninstallId] = useState<string | null>(null);
  const [dynamicProviders, setDynamicProviders] = useState<AudioProviderStatus[]>([]);
  const [diskFeatures, setDiskFeatures] = useState<InstalledFeaturePackage[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [installingLocal, setInstallingLocal] = useState(false);
  const [uninstalledIds, setUninstalledIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem("bitaria.plugins.uninstalled_builtin.v1");
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [reloadPrompt, setReloadPrompt] = useState<string | null>(null);

  const refreshExternalPlugins = useCallback(() => {
    void bitariaApi.listAudioProviders().then(setDynamicProviders).catch(() => {});
    void bitariaApi.listFeaturePackages().then(setDiskFeatures).catch(() => {});
  }, []);

  useEffect(() => {
    refreshExternalPlugins();
    const onChanged = () => refreshExternalPlugins();
    window.addEventListener("bitaria:providers-changed", onChanged);
    return () => window.removeEventListener("bitaria:providers-changed", onChanged);
  }, [refreshExternalPlugins]);

  useEffect(() => {
    if (confirmUninstallId === null) return;
    const timer = window.setTimeout(() => setConfirmUninstallId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmUninstallId]);
  const [configuringId, setConfiguringId] = useState<string | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);

  const syncSources = useCallback(
    async (targetSources: PluginSourceEntry[], manual = false) => {
      setLoading(true);
      const collected: StoreCatalogItem[] = [];
      const seen = new Set<string>();
      for (const src of targetSources) {
        if (!src.enabled) continue;
        const urls = src.fallbackUrl ? [src.url, src.fallbackUrl] : [src.url];
        for (const u of urls) {
          try {
            const sep = u.includes("?") ? "&" : "?";
            const res = await fetch(`${u}${sep}_t=${Date.now()}`, { cache: "no-store" });
            if (!res.ok) continue;
            const data = (await res.json()) as { plugins?: unknown[] };
            if (!Array.isArray(data.plugins)) continue;
            for (const raw of data.plugins) {
              if (typeof raw !== "object" || raw === null) continue;
              const m = raw as PluginManifestV1;
              if (typeof m.id === "string" && !seen.has(m.id)) {
                seen.add(m.id);
                collected.push({ manifest: m, sourceName: src.name });
              }
            }
            break;
          } catch {
            continue;
          }
        }
      }
      for (const fb of FALLBACK_CATALOG) {
        if (!seen.has(fb.manifest.id)) {
          seen.add(fb.manifest.id);
          collected.push(fb);
        }
      }
      setCatalog(collected);
      setLoading(false);
      if (manual) onNotice(`已刷新插件源（共发现 ${collected.length} 款插件）`);
    },
    [onNotice],
  );

  useEffect(() => {
    void syncSources(sources, false);
  }, [sources, syncSources]);

  const activeNowPlayingId = mgr.activeSlotIds.nowPlaying ?? "builtin.vinyl-editorial";

  const allCards = useMemo<UnifiedCard[]>(() => {
    const cards: UnifiedCard[] = [];
    const installedIds = new Set<string>();

    const uninstalledSet = new Set(uninstalledIds);

    for (const p of mgr.slotPlugins.filter((s) => s.slot === "mainShell")) {
      if (p.id === DEFAULT_MAIN_SHELL_ID) {
        installedIds.add(p.id);
        continue;
      }
      if (uninstalledSet.has(p.id)) continue;
      installedIds.add(p.id);
      cards.push({
        id: p.id,
        name: p.name,
        author: p.author,
        version: p.version,
        oneLine: p.description,
        level: "L1",
        levelTag: "L1 布局",
        cardKind: "layout",
        installed: true,
        active: mgr.activeLayoutId === p.id,
        builtin: p.builtin,
        hasConfig: Boolean(p.settingsSchema && p.settingsSchema.length > 0),
        gradient: slotGradient(p.id),
        sourceName: "官方布局插件",
      });
    }

    for (const p of mgr.slotPlugins.filter((s) => s.slot === "nowPlaying")) {
      if (p.id === "builtin.vinyl-editorial") {
        installedIds.add(p.id);
        continue;
      }
      if (uninstalledSet.has(p.id)) continue;
      installedIds.add(p.id);
      cards.push({
        id: p.id,
        name: p.name,
        author: p.author,
        version: p.version,
        oneLine: p.description,
        level: "L1",
        levelTag: "L1 界面",
        cardKind: "slot",
        layoutBinding: p.layoutBinding,
        suspended: mgr.isPluginSuspendedByLayout(p.id),
        installed: true,
        active: p.id === activeNowPlayingId,
        builtin: p.builtin,
        hasConfig: Boolean(p.settingsSchema && p.settingsSchema.length > 0),
        gradient: slotGradient(p.id),
        sourceName: "官方内置",
      });
    }

    for (const p of mgr.diskSkins) {
      installedIds.add(p.id);
      cards.push({
        id: p.id,
        name: p.name,
        author: p.author,
        version: p.version,
        oneLine: p.description,
        level: "L1",
        cardKind: "skin",
        installed: true,
        active: mgr.activeTheme.id === p.id,
        builtin: false,
        hasConfig: false,
        gradient: themeGradient(p.tokens.bgBase, p.tokens.bgElevated, p.tokens.accent),
        sourceName: "外置皮肤包",
      });
    }

    for (const p of mgr.themes) {
      if (p.builtin || installedIds.has(p.id)) continue;
      installedIds.add(p.id);
      cards.push({
        id: p.id,
        name: p.name,
        author: p.author,
        version: p.version,
        oneLine: p.description,
        level: "L1",
        cardKind: "skin",
        installed: true,
        active: mgr.activeTheme.id === p.id,
        builtin: false,
        hasConfig: false,
        gradient: themeGradient(p.tokens.bgBase, p.tokens.bgElevated, p.tokens.accent),
        sourceName: "已安装主题",
      });
    }

    for (const p of mgr.featurePlugins) {
      if (uninstalledSet.has(p.id)) continue;
      let matchedProvider: AudioProviderStatus | undefined;
      if (p.id === "official.provider-netease" || p.id === "official.provider-qqmusic") {
        const pid = p.id === "official.provider-netease" ? "netease" : "qqmusic";
        matchedProvider = dynamicProviders.find((d) => d.provider_id === pid);
        if (matchedProvider && matchedProvider.installed === false) continue;
      }
      if (
        p.id === "official.playback-enhancer" &&
        diskFeatures.length > 0 &&
        !diskFeatures.some((df) => df.id === p.id)
      ) {
        continue;
      }
      const diskPkg = diskFeatures.find((df) => df.id === p.id);
      const isExternalFeature = Boolean(diskPkg);
      if (p.builtin === false && !isExternalFeature) {
        continue;
      }
      installedIds.add(p.id);
      const isProvider = p.category === "provider";
      const providerGrad = p.id.includes("netease")
        ? "linear-gradient(135deg,#450a0a 0%,#b91c1c 55%,#f87171 100%)"
        : p.id.includes("qqmusic")
          ? "linear-gradient(135deg,#052e16 0%,#15803d 55%,#4ade80 100%)"
          : p.id.includes("fanxuner")
            ? "linear-gradient(135deg,#2e1065 0%,#be185d 55%,#f472b6 100%)"
            : "linear-gradient(135deg,#064e3b 0%,#0d9488 55%,#34d399 100%)";
      cards.push({
        id: p.id,
        name: p.name,
        author: diskPkg?.author || p.author,
        version: matchedProvider?.version || diskPkg?.version || p.version,
        oneLine: p.description,
        level: isProvider ? "L3" : "L2",
        cardKind: isExternalFeature ? "external-feature" : "feature",
        layoutBinding: p.layoutBinding,
        suspended: mgr.isPluginSuspendedByLayout(p.id),
        installed: true,
        active: mgr.isFeatureEnabled(p.id),
        builtin: !isExternalFeature && p.builtin,
        hasConfig: Boolean(
          p.configComponent || (p.settingsSchema && p.settingsSchema.length > 0),
        ),
        gradient: providerGrad,
        coverUrl: diskPkg?.cover || undefined,
        repo: diskPkg?.repo || undefined,
        sourceName: isExternalFeature ? "外置功能包" : "官方内置",
      });
    }

    for (const dp of dynamicProviders) {
      if (dp.provider_id === "netease" || dp.provider_id === "qqmusic") continue;
      const cid = `external.provider-${dp.provider_id}`;
      installedIds.add(cid);
      cards.push({
        id: cid,
        name: dp.display_name,
        author: "外置音源",
        version: dp.version || "1.0.0",
        oneLine: dp.package_path ? `外置声源包：${dp.package_path}` : "动态发现的第三方 L3 音源",
        level: "L3",
        cardKind: "external-provider",
        providerId: dp.provider_id,
        installed: dp.installed !== false,
        active: dp.enabled,
        builtin: false,
        hasConfig: false,
        gradient: themeGradient("#0f172a", "#1e293b", dp.accent_color || "#38bdf8"),
        sourceName: "外置音源包",
      });
    }

    for (const item of catalog) {
      const m = item.manifest;
      const alreadyInstalled = installedIds.has(m.id);
      if (alreadyInstalled && scope !== "store") continue;
      cards.push({
        id: alreadyInstalled ? `store-view:${m.id}` : m.id,
        name: m.name,
        author: m.author,
        version: m.version,
        oneLine: m.description,
        level: m.kind === "provider" ? "L3" : m.kind === "feature" ? "L2" : "L1",
        levelTag: m.slots?.includes("mainShell") ? "L1 布局" : undefined,
        cardKind: m.kind === "theme" ? "skin" : undefined,
        layoutBinding: m.layoutMode
          ? {
              compatibleLayouts: m.compatibleLayouts,
              preferredLayout: m.preferredLayout,
              layoutMode: m.layoutMode,
            }
          : undefined,
        installed: alreadyInstalled,
        active: false,
        hasConfig: false,
        gradient:
          m.kind === "slot"
            ? slotGradient(m.id)
            : m.kind === "provider" && m.id.includes("netease")
              ? "linear-gradient(135deg,#450a0a 0%,#b91c1c 55%,#f87171 100%)"
              : m.kind === "provider" && m.id.includes("qqmusic")
                ? "linear-gradient(135deg,#052e16 0%,#15803d 55%,#4ade80 100%)"
                : m.kind === "feature"
                  ? "linear-gradient(135deg,#064e3b 0%,#0d9488 55%,#34d399 100%)"
                  : themeGradient(m.tokens?.bgBase, m.tokens?.bgElevated, m.tokens?.accent),
        sourceName: item.sourceName,
        coverUrl: m.cover,
        repo: m.repo,
        storeManifest: m,
      });
    }

    const catalogById = new Map(catalog.map((item) => [item.manifest.id, item.manifest]));
    const installedVersionById = new Map<string, string>();
    for (const card of cards) {
      if (card.installed && !card.id.startsWith("store-view:")) {
        installedVersionById.set(card.id, card.version);
      }
    }
    for (const card of cards) {
      const isStoreView = card.id.startsWith("store-view:");
      const baseId = isStoreView ? card.id.slice("store-view:".length) : card.id;
      const meta = catalogById.get(baseId);
      if (meta) {
        if (!card.coverUrl && meta.cover) card.coverUrl = meta.cover;
        if (!card.repo && meta.repo) card.repo = meta.repo;
        const localVer = installedVersionById.get(baseId);
        if (localVer && isNewerVersion(meta.version, localVer)) {
          card.updateManifest = meta;
        }
      }
    }
    return cards;
  }, [mgr, activeNowPlayingId, catalog, dynamicProviders, diskFeatures, uninstalledIds, scope]);

  const installedCount = useMemo(
    () => allCards.filter((c) => c.installed && !c.id.startsWith("store-view:")).length,
    [allCards],
  );

  const updatableCards = useMemo(
    () => allCards.filter((c) => c.installed && !c.id.startsWith("store-view:") && Boolean(c.updateManifest)),
    [allCards],
  );

  const installFromManifest = useCallback(
    async (manifest: PluginManifestV1, cardKey: string, isUpdate: boolean): Promise<boolean> => {
      const remoteUrl = resolvePlatformDownloadUrl(manifest);
      setInstallingId(cardKey);
      try {
        if (manifest.kind === "slot") {
          setUninstalledIds((prev) => {
            const next = prev.filter((id) => id !== manifest.id);
            try {
              window.localStorage.setItem(
                "bitaria.plugins.uninstalled_builtin.v1",
                JSON.stringify(next),
              );
            } catch {
              void 0;
            }
            return next;
          });
          onNotice(`${isUpdate ? "已更新" : "已安装"}界面插件「${manifest.name}」`);
          return true;
        }
        if (manifest.kind === "provider" && manifest.providerId && remoteUrl) {
          await bitariaApi.installProviderPackageFromUrl(manifest.providerId, remoteUrl);
          refreshExternalPlugins();
          window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
          onNotice(
            `${isUpdate ? "已更新" : "已在线安装"}声源「${manifest.name}」至 v${manifest.version}`,
          );
          return true;
        }
        if (manifest.kind === "feature" && remoteUrl) {
          const nextFeatures = await bitariaApi.installFeaturePackageFromUrl(remoteUrl);
          setDiskFeatures(nextFeatures);
          setUninstalledIds((prev) => {
            const next = prev.filter((id) => id !== manifest.id);
            try {
              window.localStorage.setItem(
                "bitaria.plugins.uninstalled_builtin.v1",
                JSON.stringify(next),
              );
            } catch {
              void 0;
            }
            return next;
          });
          if (!isUpdate) {
            mgr.toggleFeaturePlugin(manifest.id, true);
          }
          onNotice(
            `${isUpdate ? "已更新" : "已在线安装"}功能插件「${manifest.name}」至 v${manifest.version}`,
          );
          return true;
        }
        if (manifest.kind === "theme" && remoteUrl) {
          const res = await mgr.installDiskSkinFromUrl(remoteUrl);
          onNotice(res.message);
          return true;
        }
        const res = mgr.importThemeManifestJson(JSON.stringify(manifest));
        onNotice(res.message);
        return true;
      } catch (err) {
        onNotice(`${isUpdate ? "更新" : "安装"}「${manifest.name}」失败：${String(err)}`);
        return false;
      } finally {
        setInstallingId(null);
      }
    },
    [mgr, onNotice, refreshExternalPlugins],
  );

  const handleUpdateAll = useCallback(async () => {
    if (updatingAll || updatableCards.length === 0) return;
    setUpdatingAll(true);
    let okCount = 0;
    let failCount = 0;
    try {
      for (const card of updatableCards) {
        if (!card.updateManifest) continue;
        const ok = await installFromManifest(card.updateManifest, card.id, true);
        if (ok) okCount += 1;
        else failCount += 1;
      }
      if (failCount === 0) {
        onNotice(`已全部更新 ${okCount} 个插件`);
      } else {
        onNotice(`更新完成：成功 ${okCount} 个，失败 ${failCount} 个`);
      }
    } finally {
      setUpdatingAll(false);
    }
  }, [installFromManifest, onNotice, updatableCards, updatingAll]);

  const visibleCards = useMemo(() => {
    const kw = query.trim().toLowerCase();
    return allCards.filter((c) => {
      if (scope === "installed" && (!c.installed || c.id.startsWith("store-view:"))) return false;
      if (scope === "updates" && (!c.installed || c.id.startsWith("store-view:") || !c.updateManifest)) {
        return false;
      }
      if (scope === "store" && !c.storeManifest) return false;
      if (scope === "all" && c.id.startsWith("store-view:")) return false;
      if (level !== "ALL" && c.level !== level) return false;
      if (kw !== "" && !(c.name + c.oneLine + c.author + c.id).toLowerCase().includes(kw)) return false;
      return true;
    });
  }, [allCards, scope, level, query]);

  const handleInstallLocalPaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0 || installingLocal) return;
      setInstallingLocal(true);
      try {
        const report = await bitariaApi.installLocalPluginPackages(paths);
        await mgr.refreshDiskSkins();
        const [nextFeatures, nextProviders] = await Promise.all([
          bitariaApi.listFeaturePackages().catch(() => [] as InstalledFeaturePackage[]),
          bitariaApi.listAudioProviders().catch(() => [] as AudioProviderStatus[]),
        ]);
        setDiskFeatures(nextFeatures);
        setDynamicProviders(nextProviders);
        for (const item of report.installed) {
          if (item.level === "L2") {
            mgr.toggleFeaturePlugin(item.id, true);
          }
          if (item.level === "L3") {
            window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
          }
        }
        if (report.installed.length > 0 && report.skipped.length === 0) {
          const names = report.installed.map((i) => i.name).join("、");
          onNotice(`已安装 ${report.installed.length} 个本地插件：${names}`);
        } else if (report.installed.length > 0 && report.skipped.length > 0) {
          const names = report.installed.map((i) => i.name).join("、");
          onNotice(
            `已安装 ${report.installed.length} 个插件（${names}），跳过 ${report.skipped.length} 个不合规文件`,
          );
        } else if (report.skipped.length > 0) {
          const first = report.skipped[0];
          onNotice(`未安装任何插件：${first.fileName}（${first.reason}）`);
        }
      } catch (err) {
        onNotice(`安装本地插件失败：${String(err)}`);
      } finally {
        setInstallingLocal(false);
      }
    },
    [installingLocal, mgr, onNotice],
  );

  useEffect(() => {
    if (configuringId !== null || sourcesOpen) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    try {
      void getCurrentWebview()
        .onDragDropEvent((event) => {
          if (disposed) return;
          if (event.payload.type === "enter" || event.payload.type === "over") {
            setDragOver(true);
          } else if (event.payload.type === "leave") {
            setDragOver(false);
          } else if (event.payload.type === "drop") {
            setDragOver(false);
            const droppedPaths = event.payload.paths ?? [];
            if (droppedPaths.length > 0) {
              void handleInstallLocalPaths(droppedPaths);
            }
          }
        })
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch(() => {});
    } catch {
      void 0;
    }
    return () => {
      disposed = true;
      setDragOver(false);
      if (unlisten) unlisten();
    };
  }, [configuringId, sourcesOpen, handleInstallLocalPaths]);

  if (configuringId !== null) {
    const slotTarget = mgr.slotPlugins.find((p) => p.id === configuringId);
    const featTarget = mgr.featurePlugins.find((p) => p.id === configuringId);
    const target = slotTarget ?? featTarget;
    if (target) {
      const CustomPanel = featTarget?.configComponent;
      const kindLabel = slotTarget
        ? "L1 界面插槽"
        : featTarget?.category === "provider"
          ? "L3 音源插件"
          : "L2 功能插件";
      return (
        <PluginConfigPage
          pluginId={target.id}
          name={target.name}
          author={target.author}
          version={target.version}
          description={target.description}
          kindLabel={kindLabel}
          schema={target.settingsSchema ?? []}
          customPanel={
            CustomPanel ? <CustomPanel pluginId={target.id} onNotice={onNotice} /> : undefined
          }
          values={mgr.pluginSettings[target.id] ?? {}}
          onChange={(k, v) => mgr.updatePluginSetting(target.id, k, v)}
          onReset={() => {
            mgr.resetPluginSettings(target.id);
            onNotice(`已恢复「${target.name}」默认配置`);
          }}
          onBack={() => setConfiguringId(null)}
        />
      );
    }
  }

  if (sourcesOpen) {
    return (
      <PluginSourcesView
        sources={sources}
        sampleJson={SAMPLE_THEME_JSON}
        onImportJson={(txt) => mgr.importThemeManifestJson(txt)}
        onAddSource={(name, url) => {
          const next: PluginSourceEntry[] = [
            ...sources,
            { id: `custom-${Date.now()}`, name, url, enabled: true },
          ];
          setSources(next);
          savePluginSources(next);
          onNotice(`已添加插件源：${name}`);
        }}
        onToggleSource={(id, enabled) => {
          const next = sources.map((s) => (s.id === id ? { ...s, enabled } : s));
          setSources(next);
          savePluginSources(next);
        }}
        onRemoveSource={(id) => {
          const next = sources.filter((s) => s.id !== id);
          setSources(next);
          savePluginSources(next);
          onNotice("已移除自定义插件源");
        }}
        onBack={() => setSourcesOpen(false)}
        onNotice={onNotice}
      />
    );
  }

  return (
    <div className="relative space-y-4">
      {dragOver && (
        <div
          className={
            "pointer-events-none fixed inset-4 z-[85] flex flex-col items-center justify-center " +
            "gap-3 rounded-2xl border-2 border-dashed border-[var(--ba-accent)] backdrop-blur-md transition " +
            (mgr.activeTheme.colorScheme === "light"
              ? "bg-white/82 shadow-[0_12px_32px_rgba(15,23,42,0.12)]"
              : "bg-zinc-950/78")
          }
        >
          <PackagePlus className="h-10 w-10 text-[var(--ba-accent)]" />
          <div
            className={`text-sm font-semibold ${
              mgr.activeTheme.colorScheme === "light" ? "text-zinc-900" : "text-white"
            }`}
          >
            拖拽到此处松开即可安装本地插件
          </div>
          <div
            className={`text-xs ${
              mgr.activeTheme.colorScheme === "light" ? "text-zinc-600" : "text-zinc-300"
            }`}
          >
            支持一次拖入多个 .zip / .json 文件，自动识别 L1 / L2 / L3 并跳过不合规文件
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex gap-1 rounded-full bg-white/[0.06] p-1 text-xs ring-1 ring-white/[0.08]">
          {(
            [
              ["all", "全部"],
              ["installed", `已安装 (${installedCount})`],
              ["store", "发现"],
              ["updates", `可更新 (${updatableCards.length})`],
            ] as const
          ).map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              onClick={() => setScope(val)}
              className={`ba-btn rounded-full px-3.5 py-1.5 transition ${
                scope === val
                  ? "ba-accent-solid font-medium shadow-sm"
                  : val === "updates" && updatableCards.length > 0
                    ? "text-sky-300 hover:bg-white/[0.06] hover:text-sky-200"
                    : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className={
              "flex w-52 items-center gap-2 rounded-full bg-white/[0.06] px-3 py-1.5 " +
              "ring-1 ring-white/[0.1] focus-within:ring-sky-500/50"
            }
          >
            <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索插件..."
              className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none"
            />
            {query !== "" && (
              <button type="button" onClick={() => setQuery("")} className="text-zinc-500 hover:text-zinc-200">
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={installingLocal}
            onClick={() => {
              void bitariaApi
                .pickLocalPluginFiles()
                .then((paths) => handleInstallLocalPaths(paths))
                .catch((err) => onNotice(`选择本地插件失败：${String(err)}`));
            }}
            className={
              "ba-btn flex cursor-pointer items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 py-1.5 " +
              "text-xs text-zinc-200 hover:bg-white/[0.14] disabled:opacity-50"
            }
          >
            <FolderInput className="h-3.5 w-3.5 text-emerald-400" />
            <span>{installingLocal ? "安装中..." : "安装本地插件"}</span>
          </button>

          <button
            type="button"
            onClick={() => setSourcesOpen(true)}
            className={
              "ba-btn flex items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 py-1.5 " +
              "text-xs text-zinc-200 hover:bg-white/[0.14]"
            }
          >
            <Globe className="h-3.5 w-3.5 text-sky-400" />
            <span>插件源</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void syncSources(sources, true)}
            title="刷新插件商店"
            className={
              "ba-btn flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.07] " +
              "text-zinc-300 hover:bg-white/[0.14] disabled:opacity-40"
            }
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex gap-1 rounded-full bg-white/[0.05] p-1 text-xs ring-1 ring-white/[0.07]">
          {(
            [
              ["ALL", "全部分级"],
              ["L1", "L1 界面"],
              ["L2", "L2 功能"],
              ["L3", "L3 音源"],
            ] as const
          ).map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              onClick={() => setLevel(val)}
              className={`ba-btn cursor-pointer rounded-full px-3 py-1 transition ${
                level === val
                  ? "ba-accent-solid font-semibold shadow-sm"
                  : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {scope === "updates" && updatableCards.length > 0 && (
          <button
            type="button"
            disabled={updatingAll || installingId !== null}
            onClick={() => void handleUpdateAll()}
            className={
              "ba-btn flex cursor-pointer items-center gap-1.5 rounded-full bg-sky-600 px-3.5 py-1.5 " +
              "text-xs font-medium text-white shadow-sm hover:bg-sky-500 disabled:opacity-50"
            }
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            <span>{updatingAll ? "正在全部更新..." : `全部更新 (${updatableCards.length})`}</span>
          </button>
        )}
      </div>

      {(level === "ALL" || level === "L1") && scope !== "store" && scope !== "updates" && (
        <AccentColorRow />
      )}

      {reloadPrompt !== null && (
        <div
          className={
            "ba-accent-soft flex flex-wrap items-center justify-between gap-3 rounded-2xl border " +
            "px-4 py-2.5 text-xs"
          }
        >
          <span className="text-zinc-100">
            已切换至「{reloadPrompt}」，建议重载界面以完整应用外壳风格（后台播放不中断）
          </span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="ba-btn ba-accent-solid shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 font-medium"
          >
            立即刷新界面
          </button>
        </div>
      )}

      {visibleCards.length === 0 ? (
        <div className="squircle-card surface-card py-14 text-center text-xs text-zinc-500">
          当前筛选条件下暂无插件
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {visibleCards.map((card) => (
            <div
              key={card.id}
              className={
                "group squircle-card surface-card flex flex-col overflow-hidden " +
                "transition hover:bg-white/[0.04]"
              }
            >
              <div
                className={
                  "preserve-light-text relative flex h-[96px] items-end justify-between " +
                  "overflow-hidden px-4 pb-2.5"
                }
                style={{ background: card.gradient }}
              >
                {card.coverUrl && (
                  <>
                    <img
                      src={
                        card.coverUrl.startsWith("data:")
                          ? card.coverUrl
                          : toFastCoverUrl(card.coverUrl)
                      }
                      alt=""
                      referrerPolicy="no-referrer"
                      onLoad={(e) => {
                        e.currentTarget.style.opacity = "1";
                      }}
                      onError={(e) => {
                        const el = e.currentTarget;
                        if (
                          card.coverUrl &&
                          !card.coverUrl.startsWith("data:") &&
                          el.src !== card.coverUrl
                        ) {
                          el.src = card.coverUrl;
                        } else {
                          el.style.display = "none";
                        }
                      }}
                      style={{ opacity: card.coverUrl.startsWith("data:") ? 1 : 0 }}
                      className={
                        "pointer-events-none absolute inset-0 h-full w-full object-cover " +
                        "transition-opacity duration-300"
                      }
                    />
                    <div
                      className={
                        "pointer-events-none absolute inset-0 " +
                        "bg-gradient-to-t from-black/70 via-black/20 to-black/10"
                      }
                    />
                  </>
                )}
                <span
                  className={
                    "relative z-10 rounded-full bg-black/50 px-2.5 py-0.5 text-[10px] font-semibold " +
                    "text-white backdrop-blur-md"
                  }
                >
                  {card.levelTag ?? card.level} · v{card.version}
                </span>
                {card.repo ? (
                  <button
                    type="button"
                    title={`访问仓库：${card.repo}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void bitariaApi.openExternalUrl(card.repo!);
                    }}
                    className={
                      "relative z-10 inline-flex cursor-pointer items-center gap-1.5 rounded-full " +
                      "bg-black/45 px-2.5 py-0.5 text-[11px] font-medium text-white/95 " +
                      "backdrop-blur-md transition hover:bg-black/70 hover:text-white"
                    }
                  >
                    <GithubMark className="h-3 w-3 shrink-0" />
                    <span>{card.author}</span>
                  </button>
                ) : (
                  <span className="relative z-10 text-[11px] font-medium text-white/85 drop-shadow">
                    {card.author}
                  </span>
                )}
              </div>

              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <div className="truncate text-sm font-semibold text-zinc-100">{card.name}</div>
                  <p className="mt-1 truncate text-xs text-zinc-400" title={card.oneLine}>
                    {card.oneLine}
                  </p>
                  {(() => {
                    const badge = formatLayoutBindingBadge(card.layoutBinding, mgr.layoutPlugins);
                    if (!badge && !card.suspended) return null;
                    return (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {badge && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              badge.tone === "required"
                                ? "bg-amber-500/15 text-amber-300"
                                : "bg-sky-500/15 text-sky-300"
                            }`}
                          >
                            {badge.label}
                          </span>
                        )}
                        {card.suspended && (
                          <span className="rounded-full bg-zinc-500/20 px-2 py-0.5 text-[10px] text-zinc-300">
                            当前布局已挂起
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div className="mt-4 flex items-center justify-between gap-2">
                  {card.installed && !card.id.startsWith("store-view:") ? (
                    <CustomToggle
                      checked={card.active}
                      onChange={(next) => {
                        if (card.level === "L2" || card.level === "L3") {
                          if (card.cardKind === "external-provider" && card.providerId) {
                            void bitariaApi
                              .setAudioProviderEnabled(card.providerId, next)
                              .then(() => {
                                window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
                                onNotice(`${next ? "已启用" : "已停用"}外置音源「${card.name}」`);
                              })
                              .catch((err) => onNotice(`切换外置音源失败：${String(err)}`));
                          } else {
                            mgr.toggleFeaturePlugin(card.id, next);
                            onNotice(`${next ? "已启用" : "已停用"}「${card.name}」`);
                          }
                        } else if (card.cardKind === "layout") {
                          if (next) {
                            mgr.setActiveLayout(card.id);
                            onNotice(`已切换至「${card.name}」`);
                          } else {
                            mgr.setActiveLayout(DEFAULT_MAIN_SHELL_ID);
                            onNotice("已恢复默认黑胶杂志双栏布局");
                          }
                        } else if (card.cardKind === "skin") {
                          if (next) {
                            mgr.setActiveThemeId(card.id);
                            onNotice(`已启用皮肤「${card.name}」`);
                          } else {
                            mgr.setActiveThemeId("builtin.obsidian-gallery");
                            onNotice("已恢复默认基础界面");
                          }
                        } else if (next) {
                          mgr.setActiveSlotPlugin("nowPlaying", card.id);
                          setReloadPrompt(card.name);
                          onNotice(`已启用「${card.name}」`);
                        } else {
                          mgr.setActiveSlotPlugin("nowPlaying", "builtin.vinyl-editorial");
                          setReloadPrompt("默认基础界面");
                          onNotice(`已关闭「${card.name}」，恢复默认基础界面`);
                        }
                      }}
                    />
                  ) : (
                    <span className="text-[11px] text-zinc-500">{card.sourceName}</span>
                  )}

                  <div className="flex items-center gap-1.5">
                    {card.installed && card.id.startsWith("store-view:") && !card.updateManifest && (
                      <span
                        className={
                          "rounded-full bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-zinc-400"
                        }
                      >
                        已安装
                      </span>
                    )}
                    {card.installed && card.updateManifest && (
                      <button
                        type="button"
                        disabled={installingId === card.id || updatingAll}
                        onClick={() => void installFromManifest(card.updateManifest!, card.id, true)}
                        className={
                          "ba-btn flex cursor-pointer items-center gap-1 rounded-full bg-sky-600 px-3 py-1.5 " +
                          "text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                        }
                      >
                        <ArrowUpCircle className="h-3.5 w-3.5" />
                        <span>
                          {installingId === card.id
                            ? "更新中..."
                            : `更新 v${card.updateManifest.version}`}
                        </span>
                      </button>
                    )}
                    {card.installed && !card.id.startsWith("store-view:") && (
                      confirmUninstallId === card.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmUninstallId(null);
                              if (card.cardKind === "external-feature") {
                                mgr.toggleFeaturePlugin(card.id, false);
                                void bitariaApi
                                  .uninstallFeaturePackage(card.id)
                                  .then((nextList) => {
                                    setDiskFeatures(nextList);
                                    onNotice(`已卸载插件「${card.name}」`);
                                  })
                                  .catch((err) => onNotice(`卸载插件失败：${String(err)}`));
                              } else if (card.cardKind === "skin") {
                                mgr.removeCustomTheme(card.id);
                                void mgr
                                  .uninstallDiskSkinPackage(card.id)
                                  .then(() => onNotice(`已卸载皮肤「${card.name}」`))
                                  .catch(() => onNotice(`已卸载皮肤「${card.name}」`));
                              } else if (
                                card.cardKind === "external-provider" ||
                                card.id === "official.provider-netease" ||
                                card.id === "official.provider-qqmusic"
                              ) {
                                const pid =
                                  card.providerId ??
                                  (card.id === "official.provider-netease" ? "netease" : "qqmusic");
                                mgr.toggleFeaturePlugin(card.id, false);
                                void bitariaApi
                                  .uninstallProviderPackage(pid)
                                  .then((nextProviders) => {
                                    setDynamicProviders(nextProviders);
                                    window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
                                    onNotice(`已卸载声源插件「${card.name}」`);
                                  })
                                  .catch((err) => onNotice(`卸载声源失败：${String(err)}`));
                              } else {
                                if (card.cardKind === "layout" && card.active) {
                                  mgr.setActiveLayout(DEFAULT_MAIN_SHELL_ID);
                                } else if (card.cardKind === "slot" && card.active) {
                                  mgr.setActiveSlotPlugin("nowPlaying", "builtin.vinyl-editorial");
                                } else if (card.level === "L2" || card.level === "L3") {
                                  mgr.toggleFeaturePlugin(card.id, false);
                                }
                                setUninstalledIds((prev) => {
                                  const next = prev.includes(card.id) ? prev : [...prev, card.id];
                                  try {
                                    window.localStorage.setItem(
                                      "bitaria.plugins.uninstalled_builtin.v1",
                                      JSON.stringify(next),
                                    );
                                  } catch {
                                    void 0;
                                  }
                                  return next;
                                });
                                onNotice(`已卸载插件「${card.name}」`);
                              }
                            }}
                            className={
                              "ba-btn flex cursor-pointer items-center gap-1 rounded-full bg-rose-600 px-3 py-1.5 " +
                              "text-xs font-medium text-white hover:bg-rose-500"
                            }
                          >
                            <span>确认卸载</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmUninstallId(null)}
                            className={
                              "ba-btn cursor-pointer rounded-full bg-white/[0.08] px-2.5 py-1.5 " +
                              "text-xs text-zinc-300 hover:bg-white/[0.16]"
                            }
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmUninstallId(card.id)}
                          className={
                            "ba-btn flex cursor-pointer items-center gap-1 rounded-full bg-rose-500/15 px-3 py-1.5 " +
                            "text-xs text-rose-300 hover:bg-rose-500/25"
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>卸载</span>
                        </button>
                      )
                    )}
                    {card.installed && card.hasConfig && (
                      <button
                        type="button"
                        onClick={() => setConfiguringId(card.id)}
                        className={
                          "ba-btn flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1.5 " +
                          "text-xs text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
                        }
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>设置</span>
                      </button>
                    )}
                    {!card.installed && card.storeManifest && (
                      <button
                        type="button"
                        disabled={installingId === card.id || updatingAll}
                        onClick={() => void installFromManifest(card.storeManifest!, card.id, false)}
                        className={
                          "ba-btn flex cursor-pointer items-center gap-1 rounded-full bg-sky-600 px-3.5 py-1.5 " +
                          "text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                        }
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{installingId === card.id ? "下载中..." : "安装"}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
