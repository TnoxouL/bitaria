import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { bitariaApi } from "../api";
import type { AuthSessionStatus, QrLoginTicket } from "../types";
import { RefreshIcon, UserIcon } from "./Icons";

interface AuthPanelProps {
  auth: AuthSessionStatus | null;
  onAuthUpdated: (status: AuthSessionStatus) => void;
  onNotice: (msg: string) => void;
}

export function AuthPanel({ auth, onAuthUpdated, onNotice }: AuthPanelProps) {
  const [ticket, setTicket] = useState<QrLoginTicket | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [pollHint, setPollHint] = useState<string>("");
  const [cookieInput, setCookieInput] = useState<string>("");
  const [busy, setBusy] = useState<boolean>(false);
  const onAuthUpdatedRef = useRef(onAuthUpdated);
  onAuthUpdatedRef.current = onAuthUpdated;

  useEffect(() => {
    if (ticket === null) {
      return;
    }
    let cancelled = false;
    const timer = window.setInterval(() => {
      void bitariaApi
        .qrPoll(ticket.unikey)
        .then((res) => {
          if (cancelled) {
            return;
          }
          if (res.status === "waiting_scan") {
            setPollHint("等待网易云音乐 App 扫码...");
          } else if (res.status === "waiting_confirm") {
            setPollHint(`已扫码 (${res.nickname ?? "待确认"})，请在手机端确认`);
          } else if (res.status === "expired") {
            setPollHint("二维码已过期，请重新生成");
            setTicket(null);
            setQrDataUrl(null);
          } else if (res.status === "authorized") {
            setPollHint("扫码授权成功，凭据已通过 DPAPI 加密持久化");
            setTicket(null);
            setQrDataUrl(null);
            void bitariaApi
              .authStatus()
              .then((status) => {
                if (!cancelled) {
                  onAuthUpdatedRef.current(status);
                }
              })
              .catch((err: unknown) => {
                if (!cancelled) {
                  setPollHint(`获取登录状态失败: ${String(err)}`);
                }
              });
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setPollHint(`轮询失败: ${String(err)}`);
          }
        });
    }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [ticket]);

  async function handleCreateQr() {
    setBusy(true);
    try {
      const created = await bitariaApi.qrCreate();
      const dataUrl = await QRCode.toDataURL(created.qr_url, { width: 168, margin: 1 });
      setTicket(created);
      setQrDataUrl(dataUrl);
      setPollHint("请使用网易云音乐 App 扫描二维码");
    } catch (err: unknown) {
      onNotice(`生成二维码失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshStatus() {
    setBusy(true);
    try {
      const status = await bitariaApi.authStatus();
      onAuthUpdated(status);
      onNotice(status.logged_in ? `当前已登录: ${status.nickname ?? status.user_id}` : "当前未登录");
    } catch (err: unknown) {
      onNotice(`查询账号状态失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleImportCookie() {
    if (cookieInput.trim() === "") {
      return;
    }
    setBusy(true);
    try {
      await bitariaApi.importCookies(cookieInput.trim());
      setCookieInput("");
      const status = await bitariaApi.authStatus();
      onAuthUpdated(status);
      onNotice("Cookie 快照已导入并加密落盘");
    } catch (err: unknown) {
      onNotice(`导入 Cookie 失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    try {
      await bitariaApi.authLogout();
      setTicket(null);
      setQrDataUrl(null);
      setPollHint("");
      onAuthUpdated({
        logged_in: false,
        user_id: null,
        nickname: null,
        avatar_url: null,
        vip_type: null,
      });
      onNotice("已退出登录并物理擦除本地凭据");
    } catch (err: unknown) {
      onNotice(`退出登录失败: ${String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="surface-card rounded-xl p-4 text-xs">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">网易云账号会话</h3>
          <p className="mt-0.5 text-[11px] text-zinc-400">
            凭据经本地加密保险库持久化，支持扫码登录或导入 Cookie 快照
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleRefreshStatus()}
          className={
            "flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900 " +
            "px-2.5 py-1.5 text-zinc-300 transition hover:bg-zinc-800"
          }
        >
          <RefreshIcon size={13} />
          <span>刷新状态</span>
        </button>
      </div>

      {auth?.logged_in ? (
        <div
          className={
            "flex flex-wrap items-center justify-between gap-3 rounded-lg " +
            "border border-emerald-500/20 bg-emerald-500/5 p-3"
          }
        >
          <div className="flex items-center gap-3">
            {auth.avatar_url ? (
              <img
                src={auth.avatar_url}
                alt=""
                className="h-11 w-11 rounded-full object-cover ring-1 ring-white/15"
              />
            ) : (
              <div
                className={
                  "flex h-11 w-11 items-center justify-center rounded-full " +
                  "bg-zinc-800 text-zinc-400"
                }
              >
                <UserIcon size={20} />
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-emerald-300">
                  {auth.nickname ?? "已登录用户"}
                </span>
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                  UID {auth.user_id}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-400">
                VIP 等级代码: {auth.vip_type ?? 0}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void bitariaApi
                  .authRefresh()
                  .then(() => onNotice("会话令牌已续期"))
                  .catch((err: unknown) => onNotice(`续期失败: ${String(err)}`))
              }
              className={
                "rounded-lg border border-white/10 bg-zinc-900 px-3 py-1.5 " +
                "text-zinc-200 transition hover:bg-zinc-800"
              }
            >
              续期令牌
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleLogout()}
              className={
                "rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 " +
                "text-rose-300 transition hover:bg-rose-500/20"
              }
            >
              退出并擦除凭据
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          <div
            className={
              "flex flex-col items-center justify-center gap-2.5 rounded-lg " +
              "border border-white/8 bg-zinc-900/60 p-3"
            }
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateQr()}
              className={
                "w-full rounded-lg bg-sky-600 px-3 py-2 font-medium text-white " +
                "transition hover:bg-sky-500 disabled:opacity-50"
              }
            >
              生成网易云扫码登录二维码
            </button>
            {qrDataUrl !== null ? (
              <div className="flex flex-col items-center gap-1.5">
                <img src={qrDataUrl} alt="QR Login" className="h-36 w-36 rounded-lg bg-white p-1.5" />
                <span className="text-center text-[11px] text-zinc-300">{pollHint}</span>
              </div>
            ) : (
              <span className="text-center text-[11px] text-zinc-500">
                点击按钮后使用网易云音乐 App 扫码授权
              </span>
            )}
          </div>

          <div className="flex flex-col justify-between gap-2 rounded-lg border border-white/8 bg-zinc-900/60 p-3">
            <div>
              <div className="font-medium text-zinc-200">导入 Cookie 快照</div>
              <p className="mt-1 text-[11px] text-zinc-500">
                适用于已有桌面端或浏览器会话，粘贴包含 MUSIC_U 的 Cookie 字符串。
              </p>
            </div>
            <div className="flex gap-1.5">
              <input
                type="password"
                value={cookieInput}
                onChange={(e) => setCookieInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    void handleImportCookie();
                  }
                }}
                placeholder="MUSIC_U=..."
                className={
                  "min-w-0 flex-1 rounded-lg border border-white/10 bg-zinc-950 " +
                  "px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none " +
                  "focus:border-sky-500/50"
                }
              />
              <button
                type="button"
                disabled={busy || cookieInput.trim() === ""}
                onClick={() => void handleImportCookie()}
                className={
                  "rounded-lg border border-white/10 bg-zinc-800 px-3 py-1.5 " +
                  "text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-40"
                }
              >
                导入
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
