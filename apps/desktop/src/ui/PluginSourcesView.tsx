import { useState } from "react";
import { ArrowLeft, Globe, Plus, Trash2 } from "lucide-react";
import { CustomToggle } from "../components/UiControls";
import type { PluginSourceEntry } from "../plugins/sourcesStore";

interface PluginSourcesViewProps {
  sources: PluginSourceEntry[];
  onAddSource: (name: string, url: string) => void;
  onToggleSource: (id: string, enabled: boolean) => void;
  onRemoveSource: (id: string) => void;
  onImportJson: (jsonText: string) => { ok: boolean; message: string };
  sampleJson: string;
  onBack: () => void;
  onNotice: (msg: string) => void;
}

export function PluginSourcesView({
  sources,
  onAddSource,
  onToggleSource,
  onRemoveSource,
  onImportJson,
  sampleJson,
  onBack,
  onNotice,
}: PluginSourcesViewProps) {
  const [nameInput, setNameInput] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [jsonOpen, setJsonOpen] = useState(false);
  const [jsonText, setJsonText] = useState(sampleJson);

  function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const url = urlInput.trim();
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      onNotice("请输入以 http:// 或 https:// 开头的插件源 JSON 索引地址");
      return;
    }
    const label = nameInput.trim() || new URL(url).hostname;
    onAddSource(label, url);
    setNameInput("");
    setUrlInput("");
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className={
            "ba-btn flex items-center gap-1.5 rounded-full bg-white/[0.07] px-3.5 py-1.5 " +
            "text-xs font-medium text-zinc-200 hover:bg-white/[0.14]"
          }
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回插件商店</span>
        </button>

        <button
          type="button"
          onClick={() => setJsonOpen((v) => !v)}
          className={
            "ba-btn rounded-full bg-white/[0.07] px-3.5 py-1.5 text-xs " +
            "text-zinc-200 hover:bg-white/[0.14]"
          }
        >
          {jsonOpen ? "收起手动导入" : "手动导入 JSON 主题包"}
        </button>
      </div>

      <section className="squircle-card surface-card space-y-4 p-5 text-xs">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Globe className="h-4 w-4 text-sky-400" />
            <span>插件源订阅管理</span>
          </h3>
          <p className="mt-1 text-[11px] text-zinc-400">
            默认订阅 BitAria 官方索引，可自由添加第三方社区源 URL 以扩展更多主题、界面与功能插件
          </p>
        </div>

        <form onSubmit={handleAdd} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="源名称（可选）"
            className={
              "w-36 rounded-full bg-white/[0.06] px-3.5 py-2 text-xs text-zinc-100 " +
              "placeholder-zinc-500 ring-1 ring-white/[0.1] outline-none focus:ring-sky-500/50"
            }
          />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://example.com/registry.json"
            className={
              "min-w-52 flex-1 rounded-full bg-white/[0.06] px-3.5 py-2 font-mono text-xs " +
              "text-zinc-100 placeholder-zinc-500 ring-1 ring-white/[0.1] outline-none focus:ring-sky-500/50"
            }
          />
          <button
            type="submit"
            disabled={urlInput.trim() === ""}
            className={
              "ba-btn flex items-center gap-1 rounded-full bg-sky-600 px-4 py-2 font-medium " +
              "text-white hover:bg-sky-500 disabled:opacity-40"
            }
          >
            <Plus className="h-3.5 w-3.5" />
            <span>添加源</span>
          </button>
        </form>

        <div className="space-y-2">
          {sources.map((src) => (
            <div
              key={src.id}
              className={
                "flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] " +
                "bg-white/[0.03] px-4 py-3"
              }
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-zinc-100">{src.name}</span>
                  {src.builtin && (
                    <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] text-sky-400">
                      官方默认
                    </span>
                  )}
                </div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">{src.url}</div>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <CustomToggle
                  checked={src.enabled}
                  onChange={(next) => onToggleSource(src.id, next)}
                />
                {!src.builtin && (
                  <button
                    type="button"
                    onClick={() => onRemoveSource(src.id)}
                    className="text-zinc-500 hover:text-rose-400"
                    title="移除该插件源"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {jsonOpen && (
        <section className="squircle-card surface-card space-y-3 p-5 text-xs">
          <div className="font-semibold text-zinc-100">手动导入 PluginManifestV1 主题 JSON</div>
          <textarea
            rows={7}
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            className={
              "w-full rounded-xl bg-white/[0.05] p-3 font-mono text-[11px] text-zinc-200 " +
              "ring-1 ring-white/[0.1] outline-none focus:ring-sky-500/50"
            }
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                const res = onImportJson(jsonText);
                onNotice(res.message);
                if (res.ok) setJsonOpen(false);
              }}
              className="ba-btn rounded-full bg-sky-600 px-4 py-1.5 font-medium text-white hover:bg-sky-500"
            >
              校验并安装启用
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
