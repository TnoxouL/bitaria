import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Download,
  Layers,
  Palette,
  Plus,
  Puzzle,
  RefreshCw,
  SlidersHorizontal,
  Store,
  Trash2,
} from "lucide-react";
import { CustomToggle } from "../components/UiControls";
import { usePluginManager } from "../plugins/registry";
import type { PluginManifestV1 } from "../plugins/sdk";
import { PluginConfigPage } from "../ui/PluginConfigPage";

const REMOTE_REGISTRY_URLS = [
  "https://cdn.jsdelivr.net/gh/TnoxouL/bitaria-plugins-registry@main/registry.json",
  "https://raw.githubusercontent.com/TnoxouL/bitaria-plugins-registry/main/registry.json",
];

const FALLBACK_CATALOG: PluginManifestV1[] = [
  {
    id: "official.abyss-aurora",
    name: "深海极光",
    version: "1.0.0",
    apiVersion: "1",
    kind: "theme",
    author: "BitAria Official",
    description: "深海墨绿底色配翡翠青高光，适合深夜长时无损聆听。",
    colorScheme: "dark",
    tokens: {
      bgBase: "#060e0c",
      bgElevated: "#0c1714",
      accent: "#2dd4bf",
    },
  },
  {
    id: "official.kyoto-crimson",
    name: "京都绯红",
    version: "1.0.0",
    apiVersion: "1",
    kind: "theme",
    author: "BitAria Official",
    description: "炭墨暖灰融合克制绯红强调色，致敬经典网易云红黑美学。",
    colorScheme: "dark",
    tokens: {
      bgBase: "#0d090a",
      bgElevated: "#161012",
      accent: "#f43f5e",
    },
  },
  {
    id: "official.editorial-cream",
    name: "胶片米白",
    version: "1.0.0",
    apiVersion: "1",
    kind: "theme",
    author: "BitAria Official",
    description: "柔和米白画册质感与暖棕强调色，日间浏览更护眼。",
    colorScheme: "light",
    tokens: {
      bgBase: "#f7f3eb",
      bgElevated: "#fffdf8",
      accent: "#b45309",
    },
  },
];

const SAMPLE_THEME_JSON = JSON.stringify(FALLBACK_CATALOG[0], null, 2);

interface PluginSettingsSectionProps {
  onNotice: (msg: string) => void;
}

export function PluginSettingsSection({ onNotice }: PluginSettingsSectionProps) {
  const mgr = usePluginManager();
  const [importOpen, setImportOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState(SAMPLE_THEME_JSON);
  const [storeCatalog, setStoreCatalog] = useState<PluginManifestV1[]>(FALLBACK_CATALOG);
  const [storeLoading, setStoreLoading] = useState(false);
  const [storeSource, setStoreSource] = useState<"remote" | "fallback">("fallback");
  const [reloadPrompt, setReloadPrompt] = useState<string | null>(null);
  const [configuringPluginId, setConfiguringPluginId] = useState<string | null>(null);

  const fetchRemoteCatalog = useCallback(async (manual = false) => {
    setStoreLoading(true);
    for (const url of REMOTE_REGISTRY_URLS) {
      try {
        const res = await fetch(url, { cache: "no-cache" });
        if (!res.ok) continue;
        const data = (await res.json()) as { plugins?: unknown[] };
        if (Array.isArray(data.plugins) && data.plugins.length > 0) {
          const themes = data.plugins.filter(
            (p): p is PluginManifestV1 =>
              typeof p === "object" && p !== null && (p as PluginManifestV1).kind === "theme",
          );
          if (themes.length > 0) {
            const merged = [...themes];
            const seen = new Set(themes.map((t) => t.id));
            for (const fb of FALLBACK_CATALOG) {
              if (!seen.has(fb.id)) merged.push(fb);
            }
            setStoreCatalog(merged);
            setStoreSource("remote");
            if (manual) onNotice(`已同步社区插件商店 (${merged.length} 款主题)`);
            setStoreLoading(false);
            return;
          }
        }
      } catch {
        continue;
      }
    }
    setStoreSource("fallback");
    if (manual) onNotice("社区仓库连接超时，已回退本地精选商店");
    setStoreLoading(false);
  }, [onNotice]);

  useEffect(() => {
    void fetchRemoteCatalog(false);
  }, [fetchRemoteCatalog]);

  const nowPlayingPlugins = mgr.slotPlugins.filter((p) => p.slot === "nowPlaying");
  const activeNowPlayingId = mgr.activeSlotIds.nowPlaying ?? nowPlayingPlugins[0]?.id ?? "";
  const installedIds = new Set(mgr.themes.map((t) => t.id));

  function handleImportTheme() {
    const result = mgr.importThemeManifestJson(jsonInput);
    onNotice(result.message);
    if (result.ok) {
      setImportOpen(false);
    }
  }

  function handleInstallStoreItem(manifest: PluginManifestV1) {
    const result = mgr.importThemeManifestJson(JSON.stringify(manifest));
    onNotice(result.message);
  }

  if (configuringPluginId !== null) {
    const slotTarget = mgr.slotPlugins.find((p) => p.id === configuringPluginId);
    const featureTarget = mgr.featurePlugins.find((p) => p.id === configuringPluginId);
    const target = slotTarget ?? featureTarget;
    if (target) {
      return (
        <PluginConfigPage
          pluginId={target.id}
          name={target.name}
          author={target.author}
          version={target.version}
          description={target.description}
          kindLabel={slotTarget ? "L2 界面插槽插件" : "L3 功能插件"}
          schema={target.settingsSchema ?? []}
          values={mgr.pluginSettings[target.id] ?? {}}
          onChange={(k, v) => mgr.updatePluginSetting(target.id, k, v)}
          onReset={() => {
            mgr.resetPluginSettings(target.id);
            onNotice(`已恢复「${target.name}」默认配置`);
          }}
          onBack={() => setConfiguringPluginId(null)}
        />
      );
    }
  }

  return (
    <div className="space-y-6">
      <section className="surface-card space-y-4 rounded-2xl p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Palette className="h-4 w-4 text-sky-400" />
              <span>已安装主题与视图插槽</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              本体仅保留无头音频核心与默认骨架，外观主题与沉浸播放页均通过 Plugin API v1 热插拔
            </p>
          </div>
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            className={
              "ba-btn flex items-center gap-1.5 rounded-full bg-white/[0.08] " +
              "px-3.5 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.15]"
            }
          >
            <Plus className="h-3.5 w-3.5" />
            <span>手动导入 JSON</span>
          </button>
        </div>

        {importOpen && (
          <div className="space-y-2 rounded-xl border border-white/10 bg-zinc-950/80 p-3">
            <div className="text-[11px] text-zinc-400">
              粘贴符合 <span className="font-mono text-zinc-200">PluginManifestV1</span> 规范的主题清单：
            </div>
            <textarea
              rows={7}
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              className={
                "w-full rounded-lg border border-white/10 bg-zinc-900 p-2.5 font-mono " +
                "text-[11px] text-zinc-200 outline-none focus:border-sky-500/60"
              }
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-full px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleImportTheme}
                className="ba-btn rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-zinc-950"
              >
                校验并启用
              </button>
            </div>
          </div>
        )}

        <div>
          <div className="mb-2.5 text-xs font-medium text-zinc-300">L1 主题令牌包</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {mgr.themes.map((theme) => {
              const active = theme.id === mgr.activeTheme.id;
              return (
                <div
                  key={theme.id}
                  onClick={() => {
                    mgr.setActiveThemeId(theme.id);
                    onNotice(`已切换主题：${theme.name}`);
                  }}
                  className={`cursor-pointer rounded-2xl border p-3.5 transition ${
                    active
                      ? "border-sky-400/60 bg-sky-500/10"
                      : "border-white/8 bg-white/[0.03] hover:border-white/20"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-4 w-4 rounded-full ring-1 ring-white/25"
                        style={{ backgroundColor: theme.tokens.bgBase }}
                      />
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: theme.tokens.accent }}
                      />
                      <span className="text-xs font-semibold text-zinc-100">{theme.name}</span>
                    </div>
                    {active ? (
                      <Check className="h-3.5 w-3.5 text-sky-400" />
                    ) : !theme.builtin ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          mgr.removeCustomTheme(theme.id);
                          onNotice(`已卸载主题：${theme.name}`);
                        }}
                        className="text-zinc-500 hover:text-rose-400"
                        title="卸载插件"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[11px] text-zinc-400">{theme.description}</p>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-medium text-zinc-300">
            <Layers className="h-3.5 w-3.5 text-amber-300" />
            <span>L2 沉浸播放页插槽（nowPlaying）</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {nowPlayingPlugins.map((plugin) => {
              const active = plugin.id === activeNowPlayingId;
              return (
                <button
                  key={plugin.id}
                  type="button"
                  onClick={() => {
                    mgr.setActiveSlotPlugin("nowPlaying", plugin.id);
                    setReloadPrompt(plugin.name);
                    onNotice(`已启用「${plugin.name}」，可点击刷新界面完整重载外壳（不断音）`);
                  }}
                  className={`squircle-card p-3.5 text-left transition ${
                    active ? "bg-amber-400/12" : "bg-white/[0.03] hover:bg-white/[0.07]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-100">{plugin.name}</span>
                    {active && <Check className="h-3.5 w-3.5 text-amber-300" />}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-zinc-500">
                    {plugin.id} · v{plugin.version}
                  </div>
                  <p className="mt-1.5 text-[11px] text-zinc-400">{plugin.description}</p>
                </button>
              );
            })}
          </div>

          {reloadPrompt !== null && (
            <div
              className={
                "mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl " +
                "border border-sky-400/30 bg-sky-500/12 px-4 py-2.5 text-xs"
              }
            >
              <span className="text-zinc-100">
                已切换至「{reloadPrompt}」，建议重载前端界面以完整应用外壳风格（后台播放与队列不会中断）
              </span>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="ba-btn shrink-0 rounded-xl bg-sky-600 px-3.5 py-1.5 font-medium text-white hover:bg-sky-500"
              >
                立即刷新界面
              </button>
            </div>
          )}

          {(() => {
            const activePlugin = nowPlayingPlugins.find((p) => p.id === activeNowPlayingId);
            if (!activePlugin?.settingsSchema || activePlugin.settingsSchema.length === 0) return null;
            return (
              <div
                className={
                  "mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl " +
                  "border border-white/10 bg-white/[0.03] px-4 py-3 text-xs"
                }
              >
                <span className="text-zinc-300">
                  「{activePlugin.name}」支持 {activePlugin.settingsSchema.length} 项外观配置
                </span>
                <button
                  type="button"
                  onClick={() => setConfiguringPluginId(activePlugin.id)}
                  className={
                    "ba-btn flex items-center gap-1.5 rounded-full bg-white/[0.1] px-3.5 py-1.5 " +
                    "text-xs font-medium text-zinc-100 hover:bg-white/[0.18]"
                  }
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>打开插件设置页</span>
                </button>
              </div>
            );
          })()}
        </div>

        <div>
          <div className="mb-2.5 flex items-center gap-1.5 text-xs font-medium text-zinc-300">
            <Puzzle className="h-3.5 w-3.5 text-emerald-400" />
            <span>L3 功能扩展插件（Feature Plugins · 宿主统一托管设置页）</span>
          </div>
          <div className="space-y-2.5">
            {mgr.featurePlugins.map((plugin) => {
              const enabled = mgr.isFeatureEnabled(plugin.id);
              return (
                <div
                  key={plugin.id}
                  className={
                    "squircle-card flex flex-wrap items-center justify-between gap-4 " +
                    "border border-white/8 bg-white/[0.03] p-4"
                  }
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-zinc-100">{plugin.name}</span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {plugin.id} · v{plugin.version}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">{plugin.description}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {plugin.settingsSchema && plugin.settingsSchema.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setConfiguringPluginId(plugin.id)}
                        className={
                          "ba-btn flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 " +
                          "text-xs text-zinc-200 hover:bg-white/[0.16]"
                        }
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>插件设置</span>
                      </button>
                    )}
                    <CustomToggle
                      checked={enabled}
                      onChange={(next) => {
                        mgr.toggleFeaturePlugin(plugin.id, next);
                        onNotice(`${next ? "已启用" : "已停用"}功能插件：${plugin.name}`);
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="surface-card space-y-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Store className="h-4 w-4 text-emerald-400" />
              <span>社区插件商店（{storeSource === "remote" ? "已连线 GitHub 社区索引" : "离线精选列表"}）</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              索引仓：TnoxouL/bitaria-plugins-registry · 开发模板：TnoxouL/bitaria-plugin-template
            </p>
          </div>
          <button
            type="button"
            disabled={storeLoading}
            onClick={() => void fetchRemoteCatalog(true)}
            className={
              "ba-btn flex items-center gap-1.5 rounded-full bg-white/[0.08] " +
              "px-3.5 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.15] disabled:opacity-40"
            }
          >
            <RefreshCw className={`h-3.5 w-3.5 ${storeLoading ? "animate-spin" : ""}`} />
            <span>刷新社区商店</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {storeCatalog.map((item) => {
            const installed = installedIds.has(item.id);
            return (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-white/8 bg-white/[0.03] p-4"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className="h-4 w-4 rounded-full ring-1 ring-white/25"
                      style={{ backgroundColor: item.tokens?.bgBase ?? "#111" }}
                    />
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: item.tokens?.accent ?? "#38bdf8" }}
                    />
                    <span className="text-xs font-semibold text-zinc-100">{item.name}</span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-zinc-500">
                    {item.author} · v{item.version}
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-zinc-400">{item.description}</p>
                </div>

                <button
                  type="button"
                  disabled={installed}
                  onClick={() => handleInstallStoreItem(item)}
                  className={
                    "ba-btn mt-4 flex w-full items-center justify-center gap-1.5 " +
                    "rounded-full py-1.5 text-xs font-medium " +
                    (installed
                      ? "bg-white/[0.06] text-zinc-500"
                      : "bg-white text-zinc-950 hover:bg-zinc-200")
                  }
                >
                  {installed ? <Check className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                  <span>{installed ? "已安装" : "一键安装"}</span>
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
