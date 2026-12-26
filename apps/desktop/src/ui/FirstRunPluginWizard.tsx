import { useEffect, useState } from "react";
import { Check, Download, Sparkles, X } from "lucide-react";
import { bitariaApi } from "../api";
import { OFFICIAL_PLUGIN_SOURCE } from "../plugins/sourcesStore";
import type { PluginManifestV1 } from "../plugins/sdk";

const ONBOARDING_KEY = "bitaria.onboarding.plugins.v1";
const RECOMMENDED_IDS = [
  "official.provider-netease",
  "official.provider-qqmusic",
  "official.playback-enhancer",
];

function resolveDownloadUrl(m: PluginManifestV1): string | null {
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

interface FirstRunPluginWizardProps {
  onNotice: (msg: string) => void;
}

export function FirstRunPluginWizard({ onNotice }: FirstRunPluginWizardProps) {
  const [open, setOpen] = useState(false);
  const [plugins, setPlugins] = useState<PluginManifestV1[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([
    "official.provider-netease",
    "official.playback-enhancer",
  ]);
  const [installing, setInstalling] = useState(false);
  const [progressText, setProgressText] = useState("");

  useEffect(() => {
    try {
      if (window.localStorage.getItem(ONBOARDING_KEY) === "done") return;
    } catch {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const providers = await bitariaApi.listAudioProviders();
        if (cancelled) return;
        if (providers.some((p) => p.installed !== false)) {
          try {
            window.localStorage.setItem(ONBOARDING_KEY, "done");
          } catch {
            void 0;
          }
          return;
        }
        const urls = OFFICIAL_PLUGIN_SOURCE.fallbackUrl
          ? [OFFICIAL_PLUGIN_SOURCE.url, OFFICIAL_PLUGIN_SOURCE.fallbackUrl]
          : [OFFICIAL_PLUGIN_SOURCE.url];
        for (const u of urls) {
          try {
            const sep = u.includes("?") ? "&" : "?";
            const res = await fetch(`${u}${sep}_t=${Date.now()}`, { cache: "no-store" });
            if (!res.ok) continue;
            const data = (await res.json()) as { plugins?: PluginManifestV1[] };
            if (!Array.isArray(data.plugins)) continue;
            const picked = RECOMMENDED_IDS.map((id) =>
              data.plugins!.find((p) => p.id === id),
            ).filter((p): p is PluginManifestV1 => Boolean(p));
            if (!cancelled && picked.length > 0) {
              setPlugins(picked);
              setOpen(true);
            }
            break;
          } catch {
            continue;
          }
        }
      } catch {
        void 0;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  function markDone() {
    try {
      window.localStorage.setItem(ONBOARDING_KEY, "done");
    } catch {
      void 0;
    }
    setOpen(false);
  }

  function toggleSelect(id: string) {
    if (installing) return;
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleInstallSelected() {
    const targets = plugins.filter((p) => selectedIds.includes(p.id));
    if (targets.length === 0) {
      markDone();
      return;
    }
    setInstalling(true);
    let okCount = 0;
    try {
      for (let i = 0; i < targets.length; i += 1) {
        const m = targets[i];
        setProgressText(`正在安装 ${m.name} (${i + 1}/${targets.length})...`);
        const url = resolveDownloadUrl(m);
        if (!url) continue;
        try {
          if (m.kind === "provider" && m.providerId) {
            await bitariaApi.installProviderPackageFromUrl(m.providerId, url);
            okCount += 1;
          } else if (m.kind === "feature") {
            await bitariaApi.installFeaturePackageFromUrl(url);
            okCount += 1;
          }
        } catch {
          continue;
        }
      }
      window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
      if (okCount > 0) {
        onNotice(`已完成首次初始化，成功安装 ${okCount} 个推荐插件`);
      } else {
        onNotice("未能在线安装插件，可稍后在「设置 → 插件与商店」手动安装");
      }
      markDone();
    } finally {
      setInstalling(false);
      setProgressText("");
    }
  }

  if (!open) return null;

  return (
    <div
      className={
        "fixed inset-0 z-[90] flex items-center justify-center bg-black/65 " +
        "p-4 backdrop-blur-sm"
      }
    >
      <div
        className={
          "w-full max-w-md rounded-2xl border border-white/12 bg-zinc-950/95 " +
          "p-5 text-zinc-100 shadow-2xl"
        }
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={
                "flex h-9 w-9 items-center justify-center rounded-xl " +
                "bg-sky-500/15 text-sky-400"
              }
            >
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-semibold">欢迎使用 BitAria</div>
              <div className="text-[11px] text-zinc-400">
                按需选择在线音源与官方插件（将直接拉取商店最新版本）
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={installing}
            onClick={markDone}
            className="rounded-lg p-1 text-zinc-500 hover:bg-white/10 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2">
          {plugins.map((m) => {
            const checked = selectedIds.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                disabled={installing}
                onClick={() => toggleSelect(m.id)}
                className={
                  "flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl " +
                  "border px-3.5 py-2.5 text-left transition " +
                  (checked
                    ? "border-sky-500/45 bg-sky-500/10"
                    : "border-white/8 bg-white/[0.03] hover:bg-white/[0.06]")
                }
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-medium text-zinc-100">{m.name}</span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                      v{m.version}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-400">{m.description}</div>
                </div>
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                    checked
                      ? "border-sky-400 bg-sky-500 text-white"
                      : "border-white/20 bg-transparent text-transparent"
                  }`}
                >
                  <Check className="h-3.5 w-3.5" />
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-5 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={installing}
            onClick={markDone}
            className={
              "cursor-pointer rounded-full px-3 py-1.5 text-xs text-zinc-400 " +
              "hover:bg-white/[0.06] hover:text-zinc-200 disabled:opacity-40"
            }
          >
            暂不安装，仅用本地曲库
          </button>
          <button
            type="button"
            disabled={installing}
            onClick={() => void handleInstallSelected()}
            className={
              "flex cursor-pointer items-center gap-1.5 rounded-full bg-sky-600 px-4 py-1.5 " +
              "text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
            }
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              {installing
                ? progressText || "安装中..."
                : selectedIds.length > 0
                  ? `安装所选 (${selectedIds.length})`
                  : "开始使用"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
