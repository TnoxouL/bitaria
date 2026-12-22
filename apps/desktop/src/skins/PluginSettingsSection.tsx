import { useState } from "react";
import { Check, Layers, Palette, Plus, Trash2 } from "lucide-react";
import { usePluginManager } from "../plugins/registry";

const SAMPLE_THEME_JSON = JSON.stringify(
  {
    id: "community.midnight-jade",
    name: "午夜翡翠（示例主题）",
    version: "1.0.0",
    apiVersion: "1",
    kind: "theme",
    author: "Community",
    description: "社区自定义主题令牌包示例",
    colorScheme: "dark",
    tokens: {
      bgBase: "#07100e",
      bgElevated: "#0e1a17",
      accent: "#34d399",
    },
  },
  null,
  2,
);

interface PluginSettingsSectionProps {
  onNotice: (msg: string) => void;
}

export function PluginSettingsSection({ onNotice }: PluginSettingsSectionProps) {
  const mgr = usePluginManager();
  const [importOpen, setImportOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState(SAMPLE_THEME_JSON);

  const nowPlayingPlugins = mgr.slotPlugins.filter((p) => p.slot === "nowPlaying");
  const activeNowPlayingId = mgr.activeSlotIds.nowPlaying ?? nowPlayingPlugins[0]?.id ?? "";

  function handleImportTheme() {
    const result = mgr.importThemeManifestJson(jsonInput);
    onNotice(result.message);
    if (result.ok) {
      setImportOpen(false);
    }
  }

  return (
    <section className="surface-card space-y-4 rounded-xl p-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Palette className="h-4 w-4 text-sky-400" />
            <span>外观主题与界面插件（Plugin API v1）</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-zinc-400">
            L1 主题令牌包与 L2 视图插槽皮肤支持零重启热切换，为未来插件商店预留统一契约
          </p>
        </div>
        <button
          type="button"
          onClick={() => setImportOpen((v) => !v)}
          className={
            "flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] " +
            "px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-white/[0.12]"
          }
        >
          <Plus className="h-3.5 w-3.5" />
          <span>导入主题 JSON</span>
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
              className="rounded-lg px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleImportTheme}
              className="rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-medium text-zinc-950 hover:bg-sky-400"
            >
              校验并启用主题
            </button>
          </div>
        </div>
      )}

      <div>
        <div className="mb-2 text-xs font-medium text-zinc-300">L1 主题令牌包</div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {mgr.themes.map((theme) => {
            const active = theme.id === mgr.activeTheme.id;
            return (
              <div
                key={theme.id}
                onClick={() => {
                  mgr.setActiveThemeId(theme.id);
                  onNotice(`已切换主题：${theme.name}`);
                }}
                className={`cursor-pointer rounded-xl border p-3 transition ${
                  active
                    ? "border-sky-400/60 bg-sky-500/10"
                    : "border-white/8 bg-zinc-900/50 hover:border-white/20"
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
                        onNotice(`已移除自定义主题：${theme.name}`);
                      }}
                      className="text-zinc-500 hover:text-rose-400"
                      title="移除自定义主题"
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
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-zinc-300">
          <Layers className="h-3.5 w-3.5 text-amber-300" />
          <span>L2 沉浸播放页插槽（nowPlaying）</span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {nowPlayingPlugins.map((plugin) => {
            const active = plugin.id === activeNowPlayingId;
            return (
              <button
                key={plugin.id}
                type="button"
                onClick={() => {
                  mgr.setActiveSlotPlugin("nowPlaying", plugin.id);
                  onNotice(`已切换沉浸播放页插槽：${plugin.name}`);
                }}
                className={`rounded-xl border p-3 text-left transition ${
                  active
                    ? "border-amber-400/60 bg-amber-400/10"
                    : "border-white/8 bg-zinc-900/50 hover:border-white/20"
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
      </div>
    </section>
  );
}
