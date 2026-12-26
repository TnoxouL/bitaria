import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  GitBranch,
  Loader2,
  RefreshCw,
  Scale,
} from "lucide-react";
import pkg from "../../package.json";
import { bitariaApi } from "../api";
import { BitAriaLogo } from "./BitAriaLogo";
import { pushToast } from "./ToastStack";
import type { StoragePathsInfo, UpdateCheckResult } from "../types";

const REPO_URL = "https://github.com/TnoxouL/bitaria";
const RELEASES_URL = "https://github.com/TnoxouL/bitaria/releases";
const ISSUES_URL = "https://github.com/TnoxouL/bitaria/issues";
const LICENSE_URL = "https://github.com/TnoxouL/bitaria/blob/main/LICENSE";

const CREDITS = [
  { name: "BetterNCM", url: "https://github.com/std-microblock/BetterNCM" },
  { name: "Day-night-toggle-button", url: "https://github.com/Xiumuzaidiao/Day-night-toggle-button" },
  { name: "Liquid Glass WebGL", url: "https://github.com/rxing365/html-liquid-glass-effect-webgl" },
  { name: "Tauri 2", url: "https://v2.tauri.app" },
  { name: "FFmpeg", url: "https://ffmpeg.org" },
];

export function AboutCreditsSection({ storageInfo }: { storageInfo: StoragePathsInfo | null }) {
  const [showPaths, setShowPaths] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const handleInstallUpdate = async (downloadUrl: string) => {
    setInstallingUpdate(true);
    pushToast("正在后台下载更新包，完成后将自动静默升级并重启...", "info");
    try {
      await bitariaApi.downloadAndInstallUpdate(downloadUrl);
    } catch (err) {
      pushToast(`应用内更新失败：${String(err)}`, "error");
      setInstallingUpdate(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const result = await bitariaApi.checkForUpdates();
      setUpdateResult(result);
    } catch (err) {
      setUpdateResult(null);
      setUpdateError(String(err));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleOpenLogsDir = async () => {
    try {
      await bitariaApi.openLogsDir();
    } catch (err) {
      pushToast(`打开日志目录失败：${String(err)}`, "error");
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <section className="surface-card rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              className={
                "flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl " +
                "border border-white/10 bg-white/[0.04]"
              }
            >
              <BitAriaLogo className="h-9 w-9" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold tracking-tight text-zinc-100">BitAria</h3>
                <span
                  className={
                    "ba-accent-soft rounded-full border px-2 py-0.5 " +
                    "font-mono text-[11px] font-medium"
                  }
                >
                  v{pkg.version}
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400">高解析度原码直通桌面音乐播放器</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className={
                "ba-btn inline-flex items-center gap-1.5 rounded-full border border-white/10 " +
                "bg-white/[0.06] px-3.5 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.12]"
              }
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>GitHub</span>
            </a>
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={() => void handleCheckUpdate()}
              className={
                "ba-btn ba-accent-soft inline-flex cursor-pointer items-center gap-1.5 rounded-full border " +
                "px-3.5 py-1.5 text-xs font-medium disabled:cursor-wait disabled:opacity-60"
              }
            >
              {checkingUpdate ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{checkingUpdate ? "检查中..." : "检查更新"}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOpenLogsDir()}
              className={
                "ba-btn inline-flex cursor-pointer items-center gap-1.5 rounded-full border " +
                "border-white/10 bg-white/[0.06] px-3.5 py-1.5 text-xs text-zinc-200 " +
                "hover:bg-white/[0.12]"
              }
            >
              <FileText className="h-3.5 w-3.5" />
              <span>打开日志</span>
            </button>
            <a
              href={ISSUES_URL}
              target="_blank"
              rel="noreferrer"
              className={
                "ba-btn inline-flex items-center gap-1.5 rounded-full border border-white/10 " +
                "bg-white/[0.06] px-3.5 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.12]"
              }
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>反馈问题</span>
            </a>
          </div>
        </div>

        {updateError && (
          <div
            className={
              "mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border " +
              "border-amber-400/25 bg-amber-500/10 px-3.5 py-2.5 text-amber-200"
            }
          >
            <span className="min-w-0 flex-1 break-all">{updateError}</span>
            <a
              href={RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 text-sky-400 hover:underline"
            >
              前往 Releases
            </a>
          </div>
        )}

        {updateResult && !updateResult.has_update && (
          <div
            className={
              "mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border " +
              "border-emerald-400/25 bg-emerald-500/10 px-3.5 py-2.5 text-emerald-200"
            }
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                当前已是最新版本（本地 v{updateResult.current_version}，GitHub 最新 v
                {updateResult.latest_version}）
              </span>
            </div>
            <a
              href={updateResult.release_url}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 text-emerald-300 hover:underline"
            >
              查看发布页
            </a>
          </div>
        )}

        {updateResult && updateResult.has_update && (
          <div
            className={
              "mt-4 space-y-2.5 rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-3"
            }
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-medium text-sky-200">
                  发现新版本 v{updateResult.latest_version}
                </span>
                {updateResult.published_at && (
                  <span className="font-mono text-[11px] text-zinc-400">
                    {updateResult.published_at.slice(0, 10)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {updateResult.asset_name?.toLowerCase().endsWith("-setup.exe") ? (
                  <button
                    type="button"
                    disabled={installingUpdate}
                    onClick={() => void handleInstallUpdate(updateResult.download_url)}
                    className={
                      "ba-btn ba-accent-solid inline-flex cursor-pointer items-center gap-1.5 rounded-full " +
                      "px-3 py-1 text-[11px] font-medium disabled:cursor-wait disabled:opacity-60"
                    }
                  >
                    {installingUpdate ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span>{installingUpdate ? "下载更新中..." : "一键静默更新"}</span>
                  </button>
                ) : (
                  <a
                    href={updateResult.download_url}
                    target="_blank"
                    rel="noreferrer"
                    className={
                      "ba-btn ba-accent-solid inline-flex items-center gap-1.5 rounded-full " +
                      "px-3 py-1 text-[11px] font-medium"
                    }
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>下载安装包</span>
                  </a>
                )}
                <a
                  href={updateResult.release_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-sky-300 hover:underline"
                >
                  更新日志
                </a>
              </div>
            </div>
            {updateResult.asset_name && (
              <div className="font-mono text-[11px] text-zinc-400">
                推荐包：{updateResult.asset_name}
              </div>
            )}
          </div>
        )}

        <div className="mt-5 divide-y divide-white/[0.06] border-t border-white/[0.06] pt-2">
          <div className="flex items-center justify-between py-2.5">
            <span className="text-zinc-400">当前版本</span>
            <span className="font-mono text-zinc-200">v{pkg.version}</span>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <span className="text-zinc-400">仓库地址</span>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-sky-400 hover:underline"
            >
              github.com/TnoxouL/bitaria
            </a>
          </div>
          <div className="flex items-center justify-between py-2.5">
            <span className="text-zinc-400">开源协议</span>
            <a
              href={LICENSE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-zinc-200 hover:text-sky-400"
            >
              <Scale className="h-3.5 w-3.5 text-zinc-400" />
              <span>MIT License</span>
            </a>
          </div>
          <div className="py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-zinc-400">开源致谢</span>
              <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                {CREDITS.map((c) => (
                  <a
                    key={c.name}
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-zinc-300 hover:text-sky-400 hover:underline"
                  >
                    {c.name}
                  </a>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-2 border-t border-white/[0.06] pt-3">
          <button
            type="button"
            onClick={() => setShowPaths((v) => !v)}
            className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-200"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>本地数据目录</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-200 ${showPaths ? "rotate-180" : ""}`}
            />
          </button>
          {showPaths && (
            <div
              className={
                "mt-2.5 space-y-1 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 " +
                "font-mono text-[11px] text-zinc-400"
              }
            >
              <div className="truncate">配置：{storageInfo?.config_dir ?? "—"}</div>
              <div className="truncate">日志：{storageInfo?.logs_dir ?? "—"}</div>
              <div className="truncate">下载：{storageInfo?.download_dir ?? "—"}</div>
              <div className="truncate">插件：{storageInfo?.plugins_dir ?? "—"}</div>
              <div className="truncate">缓存：{storageInfo?.audio_cache_dir ?? "—"}</div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
