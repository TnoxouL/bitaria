import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  CheckCircle2,
  FolderInput,
  KeyRound,
  Loader2,
  LogOut,
  QrCode,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { bitariaApi } from "../api";
import type { AudioProviderStatus, AuthSessionStatus } from "../types";

interface ProviderAuthConfigPanelProps {
  providerId: string;
  providerLabel: string;
  scanHint: string;
  cookiePlaceholder: string;
  onNotice: (msg: string) => void;
}

export function ProviderAuthConfigPanel({
  providerId,
  providerLabel,
  scanHint,
  cookiePlaceholder,
  onNotice,
}: ProviderAuthConfigPanelProps) {
  const [status, setStatus] = useState<AuthSessionStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrImageUrl, setQrImageUrl] = useState<string | null>(null);
  const [qrStateText, setQrStateText] = useState<string | null>(null);
  const [qrErrorText, setQrErrorText] = useState<string | null>(null);
  const [cookieInput, setCookieInput] = useState("");
  const [importing, setImporting] = useState(false);
  const [pkgInfo, setPkgInfo] = useState<AudioProviderStatus | null>(null);
  const [pkgBusy, setPkgBusy] = useState(false);
  const pollTimerRef = useRef<number | null>(null);
  const pollTokenRef = useRef<number>(0);

  const stopPolling = useCallback(() => {
    pollTokenRef.current += 1;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const [next, providers] = await Promise.all([
        bitariaApi.providerAuthStatus(providerId).catch(() => null),
        bitariaApi.listAudioProviders().catch(() => [] as AudioProviderStatus[]),
      ]);
      setStatus(next);
      setPkgInfo(providers.find((p) => p.provider_id === providerId) ?? null);
    } finally {
      setLoadingStatus(false);
    }
  }, [providerId]);

  useEffect(() => {
    void refreshStatus();
    return () => stopPolling();
  }, [refreshStatus, stopPolling]);

  const startQrLogin = async () => {
    stopPolling();
    const activeToken = pollTokenRef.current;
    setQrLoading(true);
    setQrErrorText(null);
    setQrStateText("正在获取登录二维码...");
    try {
      const ticket = await bitariaApi.providerQrCreate(providerId);
      if (pollTokenRef.current !== activeToken) return;
      const dataUrl = ticket.qr_url.startsWith("data:image/")
        ? ticket.qr_url
        : await QRCode.toDataURL(ticket.qr_url, { width: 180, margin: 1 });
      if (pollTokenRef.current !== activeToken) return;
      setQrImageUrl(dataUrl);
      setQrStateText(scanHint);

      const pollOnce = async () => {
        if (pollTokenRef.current !== activeToken) return;
        try {
          const poll = await bitariaApi.providerQrPoll(providerId, ticket.unikey);
          if (pollTokenRef.current !== activeToken) return;
          if (poll.status === "waiting_scan") {
            setQrStateText(scanHint);
            pollTimerRef.current = window.setTimeout(() => void pollOnce(), 2000);
          } else if (poll.status === "waiting_confirm") {
            setQrStateText(
              poll.nickname
                ? `已扫码（${poll.nickname}），请在手机端确认登录`
                : "已扫码，请在手机端确认登录",
            );
            pollTimerRef.current = window.setTimeout(() => void pollOnce(), 1500);
          } else if (poll.status === "authorized") {
            stopPolling();
            setQrImageUrl(null);
            setQrErrorText(null);
            setQrStateText("登录成功，已保存加密凭据");
            onNotice(`${providerLabel} 扫码登录成功`);
            window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
            void refreshStatus();
          } else if (poll.status === "expired") {
            stopPolling();
            setQrImageUrl(null);
            setQrErrorText("二维码已过期，请点击「扫码登录」重新生成");
            setQrStateText(null);
          }
        } catch (err) {
          if (pollTokenRef.current !== activeToken) return;
          stopPolling();
          const msg = String(err);
          setQrErrorText(`登录轮询异常：${msg}`);
          setQrStateText(null);
          onNotice(`${providerLabel} 扫码登录异常：${msg}`);
        }
      };

      pollTimerRef.current = window.setTimeout(() => void pollOnce(), 2000);
    } catch (err) {
      setQrImageUrl(null);
      setQrStateText(null);
      setQrErrorText(`生成二维码失败：${String(err)}`);
      onNotice(`${providerLabel} 生成二维码失败：${String(err)}`);
    } finally {
      setQrLoading(false);
    }
  };

  const handleLogout = async () => {
    stopPolling();
    try {
      await bitariaApi.providerAuthLogout(providerId);
      setQrImageUrl(null);
      setQrStateText(null);
      onNotice(`已退出 ${providerLabel} 账号`);
      window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
      void refreshStatus();
    } catch (err) {
      onNotice(`退出登录失败：${String(err)}`);
    }
  };

  const handleImportCookie = async () => {
    const trimmed = cookieInput.trim();
    if (!trimmed) return;
    setImporting(true);
    try {
      await bitariaApi.providerImportCookies(providerId, trimmed);
      setCookieInput("");
      onNotice(`已保存 ${providerLabel} Cookie 凭据`);
      window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
      void refreshStatus();
    } catch (err) {
      onNotice(`导入 Cookie 失败：${String(err)}`);
    } finally {
      setImporting(false);
    }
  };

  const handleInstallLocalPackage = async () => {
    setPkgBusy(true);
    try {
      const picked = await bitariaApi.pickProviderPackageFile();
      if (!picked) return;
      await bitariaApi.installProviderPackage(providerId, picked);
      onNotice(`已导入并启用 ${providerLabel} 声源引擎包`);
      window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
      void refreshStatus();
    } catch (err) {
      onNotice(`导入声源包失败：${String(err)}`);
    } finally {
      setPkgBusy(false);
    }
  };

  const handleUninstallPackage = async () => {
    setPkgBusy(true);
    try {
      await bitariaApi.uninstallProviderPackage(providerId);
      onNotice(`已卸载 ${providerLabel} 外置声源包`);
      window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
      void refreshStatus();
    } catch (err) {
      onNotice(`卸载声源包失败：${String(err)}`);
    } finally {
      setPkgBusy(false);
    }
  };

  const isPackageMissing = pkgInfo?.installed === false;

  return (
    <section className="squircle-card surface-card space-y-4 p-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-zinc-100">{providerLabel} 账号与扫码登录</div>
          <div className="mt-0.5 text-[11px] text-zinc-400">
            登录凭据仅保存在本机系统加密凭据库，关闭插件后自动停止调用该音源
          </div>
        </div>
        <button
          type="button"
          disabled={loadingStatus}
          onClick={() => void refreshStatus()}
          className={
            "ba-btn inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white/[0.06] " +
            "px-3 py-1.5 text-[11px] text-zinc-300 hover:bg-white/[0.12]"
          }
        >
          <RefreshCw className={`h-3 w-3 ${loadingStatus ? "animate-spin" : ""}`} />
          <span>刷新状态</span>
        </button>
      </div>

      {pkgInfo && pkgInfo.package_path !== undefined && (
        <div
          className={
            "flex flex-wrap items-center justify-between gap-2 rounded-xl border " +
            "border-white/[0.07] bg-white/[0.025] px-3.5 py-2.5 text-[11px]"
          }
        >
          <div className="min-w-0 flex-1">
            <span className="text-zinc-400">声源引擎包：</span>
            <span className="font-mono text-zinc-200">
              {pkgInfo.installed ? pkgInfo.package_path ?? "已安装" : "未安装（纯净本地模式）"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={pkgBusy}
              onClick={() => void handleInstallLocalPackage()}
              className={
                "ba-btn inline-flex cursor-pointer items-center gap-1 rounded-full " +
                "bg-white/[0.07] px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/[0.14] " +
                "disabled:opacity-50"
              }
            >
              <FolderInput className="h-3 w-3" />
              <span>导入引擎包</span>
            </button>
            {pkgInfo.installed && (
              <button
                type="button"
                disabled={pkgBusy}
                onClick={() => void handleUninstallPackage()}
                className={
                  "ba-btn inline-flex cursor-pointer items-center gap-1 rounded-full " +
                  "bg-rose-500/15 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/25 " +
                  "disabled:opacity-50"
                }
              >
                <Trash2 className="h-3 w-3" />
                <span>卸载外置包</span>
              </button>
            )}
          </div>
        </div>
      )}

      {isPackageMissing ? (
        <div
          className={
            "rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-4 py-3 " +
            "text-[11px] text-amber-200/90"
          }
        >
          该声源引擎包尚未安装，当前处于纯净本地模式。点击上方「导入引擎包」安装后，即可自动恢复已保存的凭据或进行扫码登录。
        </div>
      ) : (
        <>
          <div
            className={
              "flex flex-wrap items-center justify-between gap-3 rounded-xl border " +
              "border-white/[0.07] bg-white/[0.03] px-4 py-3"
            }
          >
        <div className="flex items-center gap-3">
          {status?.avatar_url ? (
            <img
              src={status.avatar_url}
              alt={status.nickname ?? providerLabel}
              className="h-9 w-9 rounded-full object-cover ring-1 ring-white/15"
            />
          ) : (
            <div
              className={
                "flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.07] text-zinc-400"
              }
            >
              <QrCode className="h-4 w-4" />
            </div>
          )}
          <div>
            {status?.logged_in ? (
              <>
                <div className="flex items-center gap-1.5 font-medium text-zinc-100">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{status.nickname ?? `${providerLabel} 用户`}</span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                  ID: {status.user_id ?? "已授权"}
                  {providerId === "qqmusic" && (
                    <span className="ml-2 text-sky-400">
                      {status.vip_type ? "· 音乐密钥已就绪" : "· 仅基础 QQ 态"}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="font-medium text-zinc-200">未登录（当前可使用免登录搜索与试听）</div>
                <div className="mt-0.5 text-[11px] text-zinc-400">
                  扫码登录后可解锁个人曲库、高码率与无损音频解析
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={qrLoading}
            onClick={() => void startQrLogin()}
            className={
              "ba-btn ba-accent-solid inline-flex cursor-pointer items-center gap-1.5 rounded-full " +
              "px-3.5 py-1.5 text-xs font-medium disabled:opacity-60"
            }
          >
            {qrLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <QrCode className="h-3.5 w-3.5" />
            )}
            <span>{status?.logged_in ? "重新扫码" : "扫码登录"}</span>
          </button>
          {status?.logged_in && (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className={
                "ba-btn inline-flex cursor-pointer items-center gap-1.5 rounded-full border " +
                "border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/[0.12]"
              }
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>退出</span>
            </button>
          )}
        </div>
      </div>

      {(qrImageUrl || qrStateText || qrErrorText) && (
        <div
          className={
            "flex flex-col items-center gap-2.5 rounded-xl border border-sky-400/20 " +
            "bg-sky-500/[0.06] px-4 py-4"
          }
        >
          {qrImageUrl && (
            <div className="rounded-xl bg-white p-2.5 shadow-sm">
              <img src={qrImageUrl} alt={`${providerLabel} 登录二维码`} className="h-40 w-40" />
            </div>
          )}
          {qrStateText && <div className="text-xs text-sky-200">{qrStateText}</div>}
          {qrErrorText && (
            <div className="max-w-full break-all text-center text-xs text-rose-300">
              {qrErrorText}
            </div>
          )}
        </div>
      )}

      <div className="space-y-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-300">
          <KeyRound className="h-3.5 w-3.5 text-zinc-400" />
          <span>备选：手动导入 Cookie 快照</span>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={cookieInput}
            placeholder={cookiePlaceholder}
            onChange={(e) => setCookieInput(e.target.value)}
            className={
              "min-w-0 flex-1 rounded-full bg-white/[0.06] px-3.5 py-1.5 text-xs text-zinc-100 " +
              "placeholder-zinc-500 ring-1 ring-white/[0.1] outline-none focus:ring-sky-500/50"
            }
          />
          <button
            type="button"
            disabled={importing || !cookieInput.trim()}
            onClick={() => void handleImportCookie()}
            className={
              "ba-btn shrink-0 cursor-pointer rounded-full bg-white/[0.1] px-3.5 py-1.5 " +
              "text-xs text-zinc-100 hover:bg-white/[0.18] disabled:opacity-40"
            }
          >
            {importing ? "导入中..." : "导入"}
          </button>
        </div>
      </div>
        </>
      )}
    </section>
  );
}
