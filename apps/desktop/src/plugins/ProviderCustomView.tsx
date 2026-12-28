import { useEffect, useRef, useState } from "react";
import { Loader2, Puzzle } from "lucide-react";
import { bitariaApi } from "../api";
import { usePluginManager } from "./registry";
import { useTrackOnlineCount } from "../hooks/useTrackChorus";
import type { ListenTogetherSessionHandle } from "../hooks/useListenTogetherSession";
import type { AuthSessionStatus, PlaybackProgressSnapshot } from "../types";

export interface ProviderCustomViewHost {
  providerId: string;
  initialTab?: string;
  isLight: boolean;
  auth: AuthSessionStatus | null;
  progress: PlaybackProgressSnapshot;
  onlineCountText: string;
  session: ListenTogetherSessionHandle;
  invokeExtension: <T = unknown>(action: string, params?: Record<string, unknown>) => Promise<T>;
  openUserProfile: (userId: string, hint?: { nickname?: string; avatar_url?: string | null }) => void;
  onNotice: (msg: string) => void;
}

interface MountedPluginView {
  update?: (host: ProviderCustomViewHost) => void;
  unmount?: () => void;
}

interface ProviderCustomViewProps {
  providerId: string;
  entryKey: string;
  initialTab?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  auth: AuthSessionStatus | null;
  progress: PlaybackProgressSnapshot;
  session: ListenTogetherSessionHandle;
  onOpenUserProfile: (userId: string, hint?: { nickname?: string; avatar_url?: string | null }) => void;
  onNotice: (msg: string) => void;
}

function evaluateProviderUiModule(
  code: string,
): ((container: HTMLElement, host: ProviderCustomViewHost) => MountedPluginView | void) | null {
  const mod: { exports: unknown } = { exports: {} };
  const fn = new Function("module", "exports", code) as (m: { exports: unknown }, e: unknown) => void;
  fn(mod, mod.exports);
  const exp = mod.exports as
    | ((container: HTMLElement, host: ProviderCustomViewHost) => MountedPluginView | void)
    | { mount?: (container: HTMLElement, host: ProviderCustomViewHost) => MountedPluginView | void; default?: unknown };
  if (typeof exp === "function") return exp;
  if (exp && typeof exp.mount === "function") return exp.mount;
  if (exp && typeof exp.default === "function") {
    return exp.default as (container: HTMLElement, host: ProviderCustomViewHost) => MountedPluginView | void;
  }
  return null;
}

export function ProviderCustomView({
  providerId,
  entryKey,
  initialTab,
  emptyTitle = "当前音源插件未提供该扩展页面",
  emptyDescription = "请安装或更新支持该自定义页面的音源插件包。",
  auth,
  progress,
  session,
  onOpenUserProfile,
  onNotice,
}: ProviderCustomViewProps) {
  const { activeTheme } = usePluginManager();
  const isLight = activeTheme.colorScheme === "light";
  const onlineCountText = useTrackOnlineCount();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<MountedPluginView | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [errorText, setErrorText] = useState<string>("");

  const hostRef = useRef<ProviderCustomViewHost | null>(null);
  hostRef.current = {
    providerId,
    initialTab,
    isLight,
    auth,
    progress,
    onlineCountText,
    session,
    invokeExtension: <T = unknown>(action: string, params: Record<string, unknown> = {}) =>
      bitariaApi.providerInvokeExtension<T>(providerId, action, params),
    openUserProfile: onOpenUserProfile,
    onNotice,
  };

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setErrorText("");
    instanceRef.current?.unmount?.();
    instanceRef.current = null;
    if (containerRef.current) {
      containerRef.current.innerHTML = "";
    }

    void bitariaApi
      .readProviderUiBundle(providerId, entryKey)
      .then((code) => {
        if (cancelled) return;
        if (!code || !containerRef.current || !hostRef.current) {
          setStatus("missing");
          return;
        }
        try {
          const mountFn = evaluateProviderUiModule(code);
          if (!mountFn) {
            setErrorText("插件自定义页面未导出 mount 入口函数");
            setStatus("error");
            return;
          }
          const mounted = mountFn(containerRef.current, hostRef.current);
          instanceRef.current = mounted ?? null;
          setStatus("ready");
        } catch (err) {
          setErrorText(String(err));
          setStatus("error");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorText(String(err));
          setStatus("error");
        }
      });

    return () => {
      cancelled = true;
      instanceRef.current?.unmount?.();
      instanceRef.current = null;
    };
  }, [providerId, entryKey]);

  useEffect(() => {
    if (status === "ready" && instanceRef.current?.update && hostRef.current) {
      try {
        instanceRef.current.update(hostRef.current);
      } catch {
        void 0;
      }
    }
  }, [status, initialTab, isLight, auth, progress, onlineCountText, session]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={containerRef}
        className={`flex min-h-0 flex-1 flex-col ${status === "ready" ? "" : "hidden"}`}
      />
      {status === "loading" && (
        <div
          className={`flex flex-1 items-center justify-center gap-2 text-xs ${
            isLight ? "text-zinc-500" : "text-zinc-400"
          }`}
        >
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>正在加载插件扩展页面...</span>
        </div>
      )}
      {status === "missing" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <div
            className={
              "flex h-12 w-12 items-center justify-center rounded-2xl " +
              (isLight ? "bg-black/[0.04] text-zinc-500" : "bg-white/[0.06] text-zinc-400")
            }
          >
            <Puzzle className="h-5 w-5" />
          </div>
          <div className={`text-sm font-medium ${isLight ? "text-zinc-800" : "text-zinc-200"}`}>
            {emptyTitle}
          </div>
          <div className={`max-w-sm text-xs ${isLight ? "text-zinc-500" : "text-zinc-400"}`}>
            {emptyDescription}
          </div>
        </div>
      )}
      {status === "error" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-xs text-rose-400">
          <div className="font-medium">插件自定义页面加载失败</div>
          <div className="max-w-md break-all opacity-80">{errorText}</div>
        </div>
      )}
    </div>
  );
}
