import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { bitariaApi } from "../api";
import type { AuthSessionStatus, QrLoginTicket } from "../types";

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
            void bitariaApi.authStatus().then(onAuthUpdated);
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
  }, [ticket, onAuthUpdated]);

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
    <section className="flex flex-col gap-2.5 border-b border-zinc-800 p-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-zinc-200">账号会话</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleRefreshStatus()}
          className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-300 hover:bg-zinc-800"
        >
          刷新
        </button>
      </div>

      {auth?.logged_in ? (
        <div className="rounded bg-zinc-900 p-2">
          <div className="font-medium text-emerald-300">
            {auth.nickname ?? "已登录用户"} (UID: {auth.user_id})
          </div>
          <div className="mt-0.5 text-zinc-400">VIP 类型: {auth.vip_type ?? 0}</div>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void bitariaApi.authRefresh().then(() => onNotice("会话令牌已续期"))}
              className="rounded border border-zinc-700 px-2 py-1 hover:bg-zinc-800"
            >
              续期
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleLogout()}
              className="rounded border border-rose-800 px-2 py-1 text-rose-300 hover:bg-rose-950"
            >
              退出并清除凭据
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCreateQr()}
            className="rounded bg-sky-700 px-2.5 py-1.5 font-medium text-white hover:bg-sky-600"
          >
            生成网易云扫码登录二维码
          </button>
          {qrDataUrl !== null && (
            <div className="flex flex-col items-center gap-1 rounded bg-zinc-900 p-2">
              <img src={qrDataUrl} alt="QR Login" className="h-36 w-36 rounded bg-white p-1" />
              <span className="text-center text-zinc-300">{pollHint}</span>
            </div>
          )}
          <div className="flex gap-1">
            <input
              type="password"
              value={cookieInput}
              onChange={(e) => setCookieInput(e.target.value)}
              placeholder="或粘贴 MUSIC_U=... Cookie"
              className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleImportCookie()}
              className="rounded border border-zinc-700 px-2 py-1 hover:bg-zinc-800"
            >
              导入
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
