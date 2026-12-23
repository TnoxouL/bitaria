import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Download, Globe, RefreshCw, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { CustomToggle } from "../components/UiControls";
import { usePluginManager } from "../plugins/registry";
import type { PluginManifestV1 } from "../plugins/sdk";
import { loadPluginSources, savePluginSources, type PluginSourceEntry } from "../plugins/sourcesStore";
import { PluginConfigPage } from "../ui/PluginConfigPage";
import { PluginSourcesView } from "../ui/PluginSourcesView";

type ScopeTab = "all" | "installed" | "store";
type LevelTab = "ALL" | "L1" | "L2" | "L3" | "L4";

interface StoreCatalogItem {
  manifest: PluginManifestV1;
  sourceName: string;
}

const FALLBACK_CATALOG: StoreCatalogItem[] = [
  {
    sourceName: "官方精选",
    manifest: {
      id: "official.abyss-aurora",
      name: "深海极光",
      version: "1.0.0",
      apiVersion: "1",
      kind: "theme",
      author: "BitAria Official",
      description: "深海墨绿底色配翡翠青高光，深夜护眼聆听",
      colorScheme: "dark",
      tokens: { bgBase: "#060e0c", bgElevated: "#0c1714", accent: "#2dd4bf" },
    },
  },
  {
    sourceName: "官方精选",
    manifest: {
      id: "official.kyoto-crimson",
      name: "京都绯红",
      version: "1.0.0",
      apiVersion: "1",
      kind: "theme",
      author: "BitAria Official",
      description: "炭墨暖灰融合克制绯红强调色",
      colorScheme: "dark",
      tokens: { bgBase: "#0d090a", bgElevated: "#161012", accent: "#f43f5e" },
    },
  },
  {
    sourceName: "官方精选",
    manifest: {
      id: "official.editorial-cream",
      name: "胶片米白",
      version: "1.0.0",
      apiVersion: "1",
      kind: "theme",
      author: "BitAria Official",
      description: "温润米白画册质感与暖棕强调色",
      colorScheme: "light",
      tokens: { bgBase: "#f7f3eb", bgElevated: "#fffdf8", accent: "#b45309" },
    },
  },
];

const SAMPLE_THEME_JSON = JSON.stringify(FALLBACK_CATALOG[0].manifest, null, 2);

interface UnifiedCard {
  id: string;
  name: string;
  author: string;
  version: string;
  oneLine: string;
  level: "L1" | "L2" | "L3" | "L4";
  installed: boolean;
  active: boolean;
  builtin?: boolean;
  hasConfig: boolean;
  gradient: string;
  sourceName: string;
  storeManifest?: PluginManifestV1;
}

interface PluginSettingsSectionProps {
  onNotice: (msg: string) => void;
}

function slotGradient(id: string): string {
  if (id.includes("material-you")) return "linear-gradient(135deg,#f59e0b 0%,#ea580c 52%,#7c2d12 100%)";
  if (id.includes("vinyl")) return "linear-gradient(135deg,#292524 0%,#78350f 55%,#f59e0b 100%)";
  return "linear-gradient(135deg,#0f172a 0%,#0369a1 55%,#38bdf8 100%)";
}

function themeGradient(bg?: string, elev?: string, accent?: string): string {
  return `linear-gradient(135deg,${bg ?? "#111318"} 0%,${elev ?? "#1e293b"} 55%,${accent ?? "#38bdf8"} 100%)`;
}

export function PluginSettingsSection({ onNotice }: PluginSettingsSectionProps) {
  const mgr = usePluginManager();
  const [scope, setScope] = useState<ScopeTab>("all");
  const [level, setLevel] = useState<LevelTab>("ALL");
  const [query, setQuery] = useState("");
  const [sources, setSources] = useState<PluginSourceEntry[]>(loadPluginSources);
  const [catalog, setCatalog] = useState<StoreCatalogItem[]>(FALLBACK_CATALOG);
  const [loading, setLoading] = useState(false);
  const [reloadPrompt, setReloadPrompt] = useState<string | null>(null);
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
            const res = await fetch(u, { cache: "no-cache" });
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

  const activeNowPlayingId = mgr.activeSlotIds.nowPlaying ?? mgr.slotPlugins[0]?.id ?? "";

  const allCards = useMemo<UnifiedCard[]>(() => {
    const cards: UnifiedCard[] = [];
    const installedIds = new Set<string>();

    for (const p of mgr.slotPlugins.filter((s) => s.slot === "nowPlaying")) {
      installedIds.add(p.id);
      cards.push({
        id: p.id,
        name: p.name,
        author: p.author,
        version: p.version,
        oneLine: p.description,
        level: "L2",
        installed: true,
        active: p.id === activeNowPlayingId,
        builtin: p.builtin,
        hasConfig: Boolean(p.settingsSchema && p.settingsSchema.length > 0),
        gradient: slotGradient(p.id),
        sourceName: "官方内置",
      });
    }

    for (const p of mgr.featurePlugins) {
      installedIds.add(p.id);
      const isProvider = p.category === "provider";
      const providerGrad = p.id.includes("netease")
        ? "linear-gradient(135deg,#450a0a 0%,#b91c1c 55%,#f87171 100%)"
        : p.id.includes("qqmusic")
          ? "linear-gradient(135deg,#052e16 0%,#15803d 55%,#4ade80 100%)"
          : "linear-gradient(135deg,#064e3b 0%,#0d9488 55%,#34d399 100%)";
      cards.push({
        id: p.id,
        name: p.name,
        author: p.author,
        version: p.version,
        oneLine: p.description,
        level: isProvider ? "L4" : "L3",
        installed: true,
        active: mgr.isFeatureEnabled(p.id),
        builtin: p.builtin,
        hasConfig: Boolean(
          p.configComponent || (p.settingsSchema && p.settingsSchema.length > 0),
        ),
        gradient: providerGrad,
        sourceName: "官方内置",
      });
    }

    for (const t of mgr.themes) {
      installedIds.add(t.id);
      cards.push({
        id: t.id,
        name: t.name,
        author: t.author,
        version: t.version,
        oneLine: t.description,
        level: "L1",
        installed: true,
        active: t.id === mgr.activeTheme.id,
        builtin: t.builtin,
        hasConfig: false,
        gradient: themeGradient(t.tokens.bgBase, t.tokens.bgElevated, t.tokens.accent),
        sourceName: t.builtin ? "官方内置" : "社区安装",
      });
    }

    for (const item of catalog) {
      if (installedIds.has(item.manifest.id)) continue;
      const m = item.manifest;
      cards.push({
        id: m.id,
        name: m.name,
        author: m.author,
        version: m.version,
        oneLine: m.description,
        level: m.kind === "theme" ? "L1" : "L2",
        installed: false,
        active: false,
        hasConfig: false,
        gradient: themeGradient(m.tokens?.bgBase, m.tokens?.bgElevated, m.tokens?.accent),
        sourceName: item.sourceName,
        storeManifest: m,
      });
    }
    return cards;
  }, [mgr, activeNowPlayingId, catalog]);

  const installedCount = useMemo(() => allCards.filter((c) => c.installed).length, [allCards]);

  const visibleCards = useMemo(() => {
    const kw = query.trim().toLowerCase();
    return allCards.filter((c) => {
      if (scope === "installed" && !c.installed) return false;
      if (scope === "store" && c.installed) return false;
      if (level !== "ALL" && c.level !== level) return false;
      if (kw !== "" && !(c.name + c.oneLine + c.author + c.id).toLowerCase().includes(kw)) return false;
      return true;
    });
  }, [allCards, scope, level, query]);

  if (configuringId !== null) {
    const slotTarget = mgr.slotPlugins.find((p) => p.id === configuringId);
    const featTarget = mgr.featurePlugins.find((p) => p.id === configuringId);
    const target = slotTarget ?? featTarget;
    if (target) {
      const CustomPanel = featTarget?.configComponent;
      const kindLabel = slotTarget
        ? "L2 界面插槽"
        : featTarget?.category === "provider"
          ? "L4 音源插件"
          : "L3 功能插件";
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex gap-1 rounded-full bg-white/[0.06] p-1 text-xs ring-1 ring-white/[0.08]">
          {(
            [
              ["all", "全部"],
              ["installed", `已安装 (${installedCount})`],
              ["store", "发现商店"],
            ] as const
          ).map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              onClick={() => setScope(val)}
              className={`ba-btn rounded-full px-3.5 py-1.5 transition ${
                scope === val
                  ? "bg-sky-600 font-medium text-white shadow-sm"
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

      <div className="inline-flex gap-1 rounded-full bg-white/[0.05] p-1 text-xs ring-1 ring-white/[0.07]">
        {(
          [
            ["ALL", "全部分级"],
            ["L1", "L1 主题"],
            ["L2", "L2 界面"],
            ["L3", "L3 功能"],
            ["L4", "L4 音源"],
          ] as const
        ).map(([val, lbl]) => (
          <button
            key={val}
            type="button"
            onClick={() => setLevel(val)}
            className={`ba-btn rounded-full px-3 py-1 transition ${
              level === val
                ? "bg-white/15 font-semibold text-white"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {reloadPrompt !== null && (
        <div
          className={
            "flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-400/30 " +
            "bg-sky-500/12 px-4 py-2.5 text-xs"
          }
        >
          <span className="text-zinc-100">
            已切换至「{reloadPrompt}」，建议重载界面以完整应用外壳风格（后台播放不中断）
          </span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="ba-btn shrink-0 rounded-full bg-sky-600 px-3.5 py-1.5 font-medium text-white hover:bg-sky-500"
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
              className="squircle-card surface-card flex flex-col overflow-hidden transition hover:bg-white/[0.04]"
            >
              <div
                className="preserve-light-text relative flex h-[78px] items-end justify-between px-4 pb-2.5"
                style={{ background: card.gradient }}
              >
                <span
                  className={
                    "rounded-full bg-black/45 px-2.5 py-0.5 text-[10px] font-semibold " +
                    "text-white backdrop-blur-md"
                  }
                >
                  {card.level} · v{card.version}
                </span>
                <span className="text-[11px] font-medium text-white/85 drop-shadow">{card.author}</span>
              </div>

              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <div className="truncate text-sm font-semibold text-zinc-100">{card.name}</div>
                  <p className="mt-1 truncate text-xs text-zinc-400" title={card.oneLine}>
                    {card.oneLine}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2">
                  {card.installed ? (
                    card.level === "L3" || card.level === "L4" ? (
                      <CustomToggle
                        checked={card.active}
                        onChange={(next) => {
                          mgr.toggleFeaturePlugin(card.id, next);
                          onNotice(`${next ? "已启用" : "已停用"}「${card.name}」`);
                        }}
                      />
                    ) : card.active ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-sky-400">
                        <Check className="h-3.5 w-3.5" />
                        <span>当前使用中</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (card.level === "L1") {
                            mgr.setActiveThemeId(card.id);
                            onNotice(`已切换主题：${card.name}`);
                          } else {
                            mgr.setActiveSlotPlugin("nowPlaying", card.id);
                            setReloadPrompt(card.name);
                            onNotice(`已启用「${card.name}」`);
                          }
                        }}
                        className={
                          "ba-btn rounded-full bg-white/[0.09] px-3.5 py-1 text-xs " +
                          "text-zinc-200 hover:bg-white/[0.16]"
                        }
                      >
                        启用
                      </button>
                    )
                  ) : (
                    <span className="text-[11px] text-zinc-500">{card.sourceName}</span>
                  )}

                  <div className="flex items-center gap-1.5">
                    {card.installed && card.hasConfig && (
                      <button
                        type="button"
                        onClick={() => setConfiguringId(card.id)}
                        className={
                          "ba-btn flex items-center gap-1 rounded-full bg-white/[0.08] px-3 py-1.5 " +
                          "text-xs text-zinc-200 hover:bg-white/[0.16]"
                        }
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>设置</span>
                      </button>
                    )}
                    {card.installed && !card.builtin && card.level === "L1" && (
                      <button
                        type="button"
                        onClick={() => {
                          mgr.removeCustomTheme(card.id);
                          onNotice(`已卸载主题：${card.name}`);
                        }}
                        className={
                          "flex h-7 w-7 items-center justify-center rounded-full text-zinc-500 " +
                          "hover:bg-rose-500/15 hover:text-rose-400"
                        }
                        title="卸载"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {!card.installed && card.storeManifest && (
                      <button
                        type="button"
                        onClick={() => {
                          const res = mgr.importThemeManifestJson(JSON.stringify(card.storeManifest));
                          onNotice(res.message);
                        }}
                        className={
                          "ba-btn flex items-center gap-1 rounded-full bg-sky-600 px-3.5 py-1.5 " +
                          "text-xs font-medium text-white hover:bg-sky-500"
                        }
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>安装</span>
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
