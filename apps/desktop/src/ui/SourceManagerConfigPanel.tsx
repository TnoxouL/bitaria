import { useCallback, useEffect, useState } from "react";
import { Check, Disc3, HardDrive, RefreshCw } from "lucide-react";
import { bitariaApi } from "../api";
import type { AudioProviderStatus } from "../types";
import { writeSourceManagerPrefs } from "../utils/providerBadges";

interface SourceManagerConfigPanelProps {
  onNotice: (msg: string) => void;
}

export function SourceManagerConfigPanel({ onNotice }: SourceManagerConfigPanelProps) {
  const [providers, setProviders] = useState<AudioProviderStatus[]>([]);
  const [loading, setLoading] = useState(false);

  const loadProviders = useCallback(async () => {
    setLoading(true);
    try {
      const list = await bitariaApi.listAudioProviders();
      setProviders(list);
    } catch {
      setProviders([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const enabledProviders = providers.filter((p) => p.enabled);

  const handleSelectPrimary = async (providerId: string, label: string) => {
    try {
      const next = await bitariaApi.setPrimaryAudioProvider(providerId);
      setProviders(next);
      writeSourceManagerPrefs({ primaryProvider: providerId });
      window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
      onNotice(`已将「${label}」设为主音源`);
    } catch (err) {
      onNotice(`切换主音源失败：${String(err)}`);
    }
  };

  return (
    <section className="squircle-card surface-card space-y-3 p-5 text-xs">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-zinc-100">已启用的音源提供方插件</div>
          <div className="mt-0.5 text-[11px] text-zinc-400">
            音源启停请在「插件与商店」中控制独立音源插件；全部关闭后即退化为纯本地无损播放器
          </div>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadProviders()}
          className={
            "ba-btn inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/[0.06] " +
            "px-3 py-1.5 text-[11px] text-zinc-300 hover:bg-white/[0.12]"
          }
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          <span>刷新</span>
        </button>
      </div>

      {enabledProviders.length === 0 ? (
        <div
          className={
            "flex items-center gap-3 rounded-xl border border-amber-400/20 bg-amber-500/[0.07] " +
            "px-4 py-3 text-amber-200"
          }
        >
          <HardDrive className="h-4 w-4 shrink-0 text-amber-300" />
          <span>
            当前未启用任何在线音源插件，BitAria 正在以纯本地高解析度播放器模式运行。
          </span>
        </div>
      ) : (
        <div className="space-y-2">
          {enabledProviders.map((item) => (
            <div
              key={item.provider_id}
              className={
                "flex flex-wrap items-center justify-between gap-3 rounded-xl border " +
                "border-white/[0.07] bg-white/[0.03] px-4 py-3"
              }
            >
              <div className="flex items-center gap-2.5">
                <Disc3 className="h-4 w-4 text-sky-400" />
                <div>
                  <div className="flex items-center gap-2 font-medium text-zinc-100">
                    <span>{item.display_name}</span>
                    {item.has_cookie && (
                      <span
                        className={
                          "rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300"
                        }
                      >
                        已登录
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-500">{item.provider_id}</div>
                </div>
              </div>
              {item.is_primary ? (
                <span
                  className={
                    "inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-3 py-1 " +
                    "text-[11px] font-medium text-sky-300"
                  }
                >
                  <Check className="h-3 w-3" />
                  <span>当前主音源</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSelectPrimary(item.provider_id, item.display_name)}
                  className={
                    "ba-btn cursor-pointer rounded-full bg-white/[0.08] px-3 py-1 text-[11px] " +
                    "text-zinc-200 hover:bg-white/[0.16]"
                  }
                >
                  设为主音源
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
