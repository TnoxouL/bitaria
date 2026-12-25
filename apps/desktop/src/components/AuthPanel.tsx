import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { LogOut, QrCode, RefreshCw, X } from "lucide-react";
import { bitariaApi } from "../api";
import { clearOfflineAuth, loadOfflineAuth, saveOfflineAuth } from "../utils/offlineCache";
import { HoverHint } from "./UiControls";
import type { AudioProviderStatus, AuthSessionStatus, QrLoginTicket } from "../types";
import { UserIcon } from "./Icons";

interface AuthPanelProps {
  auth: AuthSessionStatus | null;
  onAuthUpdated: (status: AuthSessionStatus) => void;
  onNotice: (msg: string) => void;
}

interface ProviderAccountCard {
  provider: AudioProviderStatus;
  status: AuthSessionStatus | null;
}

function providerAccentDot(provider: AudioProviderStatus): string {
  return provider.accent_color || "var(--ba-accent)";
}

function providerScanHint(provider?: AudioProviderStatus | null): string {
  return provider?.scan_hint || "请使用对应平台 App 扫码登录";
}

export function AuthPanel({ auth, onAuthUpdated, onNotice }: AuthPanelProps) {
  const [cards, setCards] = useState<ProviderAccountCard[]>([]);
  const [loading, setLoading] = useState(false);
  const [loginTargetId, setLoginTargetId] = useState<string | null>(null);
  const [ticket, setTicket] = useState<QrLoginTicket | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [pollHint, setPollHint] = useState<string>("");
  const [cookieInput, setCookieInput] = useState<string>("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const onAuthUpdatedRef = useRef(onAuthUpdated);
  onAuthUpdatedRef.current = onAuthUpdated;

  const refreshAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const providers = await bitariaApi.listAudioProviders();
      const enabled = providers.filter((p) => p.enabled);
      const nextCards = await Promise.all(
        enabled.map(async (provider) => {
          const cacheKey = `provider:${provider.provider_id}`;
          const cached = loadOfflineAuth(cacheKey);
          try {
            const st = await bitariaApi.providerAuthStatus(provider.provider_id);
            if (st.logged_in) {
              const sameUser = cached !== null && cached.logged_in && cached.user_id === st.user_id;
              const merged: AuthSessionStatus = sameUser
                ? {
                    ...st,
                    vip_icon_url: st.vip_icon_url ?? cached.vip_icon_url ?? null,
                    vip_dynamic_icon_url:
                      st.vip_dynamic_icon_url ?? cached.vip_dynamic_icon_url ?? null,
                    vip_label: st.vip_label ?? cached.vip_label ?? null,
                  }
                : st;
              saveOfflineAuth(cacheKey, merged);
              return { provider, status: merged };
            }
            clearOfflineAuth(cacheKey);
            return { provider, status: st };
          } catch {
            return { provider, status: cached };
          }
        }),
      );
      setCards(nextCards);
      const primaryCard =
        nextCards.find((c) => c.provider.is_primary && c.status?.logged_in) ??
        nextCards.find((c) => c.status?.logged_in) ??
        nextCards.find((c) => c.provider.is_primary) ??
        nextCards[0];
      if (primaryCard?.status) {
        onAuthUpdatedRef.current(primaryCard.status);
      }
    } catch {
      setCards([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAccounts();
    const onChanged = () => void refreshAccounts();
    window.addEventListener("bitaria:providers-changed", onChanged);
    return () => window.removeEventListener("bitaria:providers-changed", onChanged);
  }, [refreshAccounts, auth?.logged_in, auth?.user_id]);

  useEffect(() => {
    if (loginTargetId === null || ticket === null) return undefined;
    let cancelled = false;
    let timerId: number | null = null;
    const pid = loginTargetId;
    const key = ticket.unikey;

    const pollOnce = () => {
      if (cancelled) return;
      void bitariaApi
        .providerQrPoll(pid, key)
        .then((res) => {
          if (cancelled) return;
          if (res.status === "waiting_scan") {
            const targetProv = cards.find((c) => c.provider.provider_id === pid)?.provider;
            setPollHint(providerScanHint(targetProv));
            timerId = window.setTimeout(pollOnce, 1800);
          } else if (res.status === "waiting_confirm") {
            setPollHint(`已扫码${res.nickname ? ` (${res.nickname})` : ""}，请在手机端确认`);
            timerId = window.setTimeout(pollOnce, 1500);
          } else if (res.status === "expired") {
            setPollHint("二维码已过期，请重新生成");
            setTicket(null);
            setQrDataUrl(null);
          } else if (res.status === "authorized") {
            setTicket(null);
            setQrDataUrl(null);
            setLoginTargetId(null);
            setPollHint("");
            onNotice("扫码登录成功");
            window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
            void refreshAccounts();
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setPollHint(`轮询失败: ${String(err)}`);
            timerId = window.setTimeout(pollOnce, 2500);
          }
        });
    };

    timerId = window.setTimeout(pollOnce, 1500);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [loginTargetId, ticket, onNotice, refreshAccounts]);

  async function startQrLogin(providerId: string) {
    setBusyId(providerId);
    setLoginTargetId(providerId);
    setTicket(null);
    setQrDataUrl(null);
    setCookieInput("");
    setPollHint("正在生成二维码...");
    try {
      const created = await bitariaApi.providerQrCreate(providerId);
      const dataUrl = created.qr_url.startsWith("data:image/")
        ? created.qr_url
        : await QRCode.toDataURL(created.qr_url, { width: 156, margin: 1 });
      setTicket(created);
      setQrDataUrl(dataUrl);
      const targetProv = cards.find((c) => c.provider.provider_id === providerId)?.provider;
      setPollHint(providerScanHint(targetProv));
    } catch (err: unknown) {
      setPollHint(`生成二维码失败: ${String(err)}`);
      onNotice(`生成二维码失败: ${String(err)}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleImportCookie() {
    if (loginTargetId === null || cookieInput.trim() === "") return;
    setBusyId(loginTargetId);
    try {
      await bitariaApi.providerImportCookies(loginTargetId, cookieInput.trim());
      setCookieInput("");
      setLoginTargetId(null);
      setTicket(null);
      setQrDataUrl(null);
      onNotice("Cookie 凭据已导入并加密保存");
      window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
      await refreshAccounts();
    } catch (err: unknown) {
      onNotice(`导入 Cookie 失败: ${String(err)}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleLogout(providerId: string, label: string) {
    setBusyId(providerId);
    try {
      await bitariaApi.providerAuthLogout(providerId);
      if (loginTargetId === providerId) {
        setLoginTargetId(null);
        setTicket(null);
        setQrDataUrl(null);
      }
      onNotice(`已退出「${label}」并擦除本地凭据`);
      window.dispatchEvent(new CustomEvent("bitaria:providers-changed"));
      await refreshAccounts();
    } catch (err: unknown) {
      onNotice(`退出登录失败: ${String(err)}`);
    } finally {
      setBusyId(null);
    }
  }

  const loginCard = cards.find((c) => c.provider.provider_id === loginTargetId) ?? null;

  return (
    <section className="surface-card space-y-3 rounded-2xl p-5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-zinc-100">
          <HoverHint
            label="音源平台账号"
            hint="各平台登录凭据均经本地加密保存，已启用的音源插件会自动出现在下方"
          />
        </h3>
        <button
          type="button"
          disabled={loading}
          onClick={() => void refreshAccounts()}
          className={
            "ba-btn flex cursor-pointer items-center gap-1.5 rounded-full border border-white/10 " +
            "bg-white/[0.06] px-3 py-1.5 text-[11px] text-zinc-300 hover:bg-white/[0.12] disabled:opacity-50"
          }
        >
          <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          <span>刷新</span>
        </button>
      </div>

      {cards.length === 0 ? (
        <div
          className={
            "rounded-xl border border-white/6 bg-zinc-900/40 px-4 py-4 " +
            "text-center text-[11px] text-zinc-500"
          }
        >
          当前未启用在线音源插件，可在「插件与商店 → L3 音源」中启用
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {cards.map(({ provider, status }) => {
            const loggedIn = status?.logged_in === true || provider.has_cookie;
            const nickname = status?.nickname ?? (loggedIn ? "已登录" : "未登录");
            const vipIconUrl = status?.vip_icon_url ?? null;
            const vipLabel = status?.vip_label ?? null;
            const hasVip =
              vipIconUrl !== null ||
              (vipLabel !== null && vipLabel.length > 0) ||
              (status?.vip_type !== null && status?.vip_type !== undefined && status.vip_type > 0);
            const isBusy = busyId === provider.provider_id;
            const dotColor = providerAccentDot(provider);

            return (
              <div
                key={provider.provider_id}
                className={
                  "flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition " +
                  (loggedIn
                    ? "border-white/10 bg-white/[0.04]"
                    : "border-white/6 bg-zinc-900/40")
                }
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="relative h-9 w-9 shrink-0">
                    {status?.avatar_url ? (
                      <img
                        src={status.avatar_url}
                        alt=""
                        className="h-9 w-9 rounded-full object-cover ring-1 ring-white/15"
                      />
                    ) : (
                      <div
                        className={
                          "flex h-9 w-9 items-center justify-center rounded-full " +
                          "bg-white/[0.07] text-zinc-400"
                        }
                      >
                        <UserIcon size={16} />
                      </div>
                    )}
                    <span
                      className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-zinc-950"
                      style={{ backgroundColor: dotColor }}
                      title={provider.display_name}
                    />
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-zinc-100">
                        {provider.display_name}
                      </span>
                      {provider.is_primary && (
                        <span
                          className={
                            "ba-accent-soft shrink-0 rounded-full border px-1.5 py-0 " +
                            "text-[9px] font-medium"
                          }
                        >
                          主源
                        </span>
                      )}
                      {hasVip &&
                        (vipIconUrl ? (
                          <img
                            src={vipIconUrl}
                            alt={vipLabel ?? "VIP"}
                            title={vipLabel ?? "VIP"}
                            referrerPolicy="no-referrer"
                            className="h-3.5 w-auto shrink-0 object-contain"
                          />
                        ) : (
                          <span
                            title={vipLabel ?? "VIP"}
                            className={
                              "shrink-0 rounded bg-amber-500/20 px-1 py-0 " +
                              "text-[9px] font-semibold text-amber-400"
                            }
                          >
                            {vipLabel ?? "VIP"}
                          </span>
                        ))}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                      {loggedIn ? nickname : "点击右侧扫码授权"}
                    </div>
                  </div>
                </div>

                {loggedIn ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleLogout(provider.provider_id, provider.display_name)}
                    className={
                      "ba-btn flex shrink-0 cursor-pointer items-center gap-1 rounded-full " +
                      "border border-white/10 bg-white/[0.06] px-2.5 py-1 text-[11px] " +
                      "text-zinc-300 hover:border-rose-500/35 hover:bg-rose-500/15 hover:text-rose-400"
                    }
                    title="退出登录并清除本地凭据"
                  >
                    <LogOut className="h-3 w-3" />
                    <span>退出</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void startQrLogin(provider.provider_id)}
                    className={
                      "ba-btn ba-accent-solid flex shrink-0 cursor-pointer items-center gap-1 " +
                      "rounded-full px-3 py-1 text-[11px] font-medium disabled:opacity-50"
                    }
                  >
                    <QrCode className="h-3 w-3" />
                    <span>登录</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {loginCard !== null && (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-100">
              登录「{loginCard.provider.display_name}」
            </span>
            <button
              type="button"
              onClick={() => {
                setLoginTargetId(null);
                setTicket(null);
                setQrDataUrl(null);
              }}
              className={
                "flex h-6 w-6 cursor-pointer items-center justify-center rounded-full " +
                "text-zinc-400 hover:bg-white/10"
              }
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <div className="flex flex-col items-center gap-1.5">
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="QR" className="h-32 w-32 rounded-xl bg-white p-1.5 shadow" />
              ) : (
                <div
                  className={
                    "flex h-32 w-32 items-center justify-center rounded-xl " +
                    "bg-white/[0.05] text-[11px] text-zinc-500"
                  }
                >
                  加载中...
                </div>
              )}
              <span className="text-[11px] text-zinc-400">{pollHint}</span>
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <div className="text-[11px] font-medium text-zinc-300">或直接导入 Cookie 凭据</div>
              <div className="flex gap-1.5">
                <input
                  type="password"
                  value={cookieInput}
                  onChange={(e) => setCookieInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleImportCookie();
                  }}
                  placeholder={
                    loginCard.provider.provider_id === "qqmusic"
                      ? "uin=...; qm_keyst=..."
                      : "MUSIC_U=..."
                  }
                  className={
                    "min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.06] " +
                    "px-3.5 py-1.5 font-mono text-xs text-zinc-100 outline-none"
                  }
                />
                <button
                  type="button"
                  disabled={busyId !== null || cookieInput.trim() === ""}
                  onClick={() => void handleImportCookie()}
                  className={
                    "ba-btn ba-accent-solid shrink-0 cursor-pointer rounded-full px-3.5 py-1.5 " +
                    "text-[11px] font-medium disabled:opacity-40"
                  }
                >
                  导入
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
