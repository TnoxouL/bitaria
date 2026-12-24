import { useEffect, useState } from "react";
import { Download, Headphones, Loader2, Search } from "lucide-react";
import { bitariaApi } from "../../api";
import type { AutoEqHeadphoneEntry, AutoEqImportResult } from "../../types";

interface AutoEqSearchPanelProps {
  isLight: boolean;
  onApplyProfile: (result: AutoEqImportResult, label: string) => void;
  onNotice?: (message: string) => void;
  onClose: () => void;
}

const HOT_MODELS = ["HD 650", "AirPods Pro", "WH-1000XM5", "Moondrop Aria", "IE 600", "DT 990 Pro"];

export function AutoEqSearchPanel({
  isLight,
  onApplyProfile,
  onNotice,
  onClose,
}: AutoEqSearchPanelProps) {
  const [tab, setTab] = useState<"search" | "paste">("search");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AutoEqHeadphoneEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const [applyingPath, setApplyingPath] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState("");

  useEffect(() => {
    if (tab !== "search") return undefined;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void bitariaApi
        .searchAutoeqHeadphones(query)
        .then((list) => {
          if (!cancelled) setResults(list);
        })
        .catch((err) => {
          if (!cancelled) onNotice?.(`搜索 AutoEQ 耳机库失败：${String(err)}`);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, query.trim() === "" ? 0 : 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, tab, onNotice]);

  const handleSelectEntry = async (entry: AutoEqHeadphoneEntry) => {
    setApplyingPath(entry.rel_path);
    try {
      const parsed = await bitariaApi.fetchAutoeqProfile(entry.rel_path);
      onApplyProfile(parsed, `${entry.name} (${entry.source})`);
      onClose();
    } catch (err) {
      onNotice?.(`拉取耳机曲线失败：${String(err)}`);
    } finally {
      setApplyingPath(null);
    }
  };

  const handleImportPaste = async () => {
    if (!pasteText.trim()) return;
    try {
      const parsed = await bitariaApi.parseAutoeqText(pasteText);
      onApplyProfile(parsed, "自定义 AutoEQ 文本");
      setPasteText("");
      onClose();
    } catch (err) {
      onNotice?.(`AutoEQ 文本解析失败：${String(err)}`);
    }
  };

  const panelCls = isLight
    ? "rounded-2xl border border-black/[0.08] bg-black/[0.02] p-3.5"
    : "rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3.5";
  const subCls = isLight ? "text-zinc-500" : "text-zinc-400";
  const pillIdle = isLight
    ? "bg-black/[0.05] text-zinc-700 hover:bg-black/[0.09]"
    : "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]";

  return (
    <div className={`${panelCls} space-y-2.5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Headphones className="h-3.5 w-3.5 opacity-75" />
          <span>AutoEQ 官方耳机库（8,800+ 测量模型）</span>
        </div>
        <div
          className={`inline-flex rounded-full p-0.5 text-[11px] ${
            isLight ? "bg-black/[0.06]" : "bg-white/[0.06]"
          }`}
        >
          <button
            type="button"
            onClick={() => setTab("search")}
            className={`ba-btn cursor-pointer rounded-full px-2.5 py-0.5 font-medium ${
              tab === "search" ? "ba-accent-solid" : subCls
            }`}
          >
            在线搜索耳机
          </button>
          <button
            type="button"
            onClick={() => setTab("paste")}
            className={`ba-btn cursor-pointer rounded-full px-2.5 py-0.5 font-medium ${
              tab === "paste" ? "ba-accent-solid" : subCls
            }`}
          >
            粘贴文本导入
          </button>
        </div>
      </div>

      {tab === "search" ? (
        <div className="space-y-2">
          <div className="relative">
            <Search
              className={`pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${subCls}`}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="输入耳机型号搜索，例如 HD 650 / AirPods Pro / Moondrop Aria / XM5..."
              className={`w-full rounded-full border py-1.5 pl-8 pr-8 text-xs outline-none ${
                isLight
                  ? "border-black/10 bg-white text-zinc-800"
                  : "border-white/10 bg-black/35 text-zinc-100"
              }`}
            />
            {searching && (
              <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin opacity-60" />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {HOT_MODELS.map((model) => (
              <button
                key={model}
                type="button"
                onClick={() => setQuery(model)}
                className={`ba-btn cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] ${pillIdle}`}
              >
                {model}
              </button>
            ))}
          </div>

          <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
            {results.length === 0 ? (
              <div className={`py-6 text-center text-xs ${subCls}`}>
                {searching ? "正在拉取 AutoEQ 官方索引..." : "未找到匹配的耳机型号"}
              </div>
            ) : (
              results.map((entry) => {
                const busy = applyingPath === entry.rel_path;
                return (
                  <div
                    key={entry.rel_path}
                    className={`flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs ${
                      isLight ? "bg-black/[0.03] hover:bg-black/[0.06]" : "bg-white/[0.03] hover:bg-white/[0.07]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium">{entry.name}</div>
                      <div className={`truncate text-[10px] ${subCls}`}>测量来源：{entry.source}</div>
                    </div>
                    <button
                      type="button"
                      disabled={applyingPath !== null}
                      onClick={() => void handleSelectEntry(entry)}
                      className={
                        "ba-btn ba-accent-solid flex shrink-0 cursor-pointer items-center gap-1 " +
                        "rounded-full px-3 py-1 text-[11px] font-medium disabled:opacity-45"
                      }
                    >
                      {busy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Download className="h-3 w-3" />
                      )}
                      <span>{busy ? "拉取中" : "应用"}</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <textarea
            rows={4}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={
              "粘贴 EqualizerAPO / AutoEQ 参数文本，例如：\n" +
              "Preamp: -6.2 dB\nFilter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70"
            }
            className={`w-full rounded-xl border p-2.5 font-mono text-xs outline-none ${
              isLight
                ? "border-black/10 bg-white text-zinc-800"
                : "border-white/10 bg-black/35 text-zinc-100"
            }`}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className={`ba-btn cursor-pointer rounded-full px-3 py-1 text-xs ${subCls}`}
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void handleImportPaste()}
              className="ba-btn ba-accent-solid cursor-pointer rounded-full px-4 py-1 text-xs font-medium"
            >
              解析并应用
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
