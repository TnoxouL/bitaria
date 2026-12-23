import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { bitariaApi } from "../api";

export type ToastKind = "success" | "info" | "warning" | "error";

export interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
  exiting: boolean;
}

type ToastListener = (items: ToastItem[]) => void;

const TOAST_LIFETIME_MS = 3800;
const TOAST_EXIT_MS = 240;

let nextToastId = 1;
let toastStore: ToastItem[] = [];
let hoverPaused = false;
const listeners = new Set<ToastListener>();
const timers = new Map<number, number>();

function notifyListeners() {
  const snapshot = [...toastStore];
  for (const fn of listeners) {
    fn(snapshot);
  }
}

function sanitizeToastMessage(raw: string): string {
  const clean = raw.trim();
  if (/audio stream is unavailable for track/i.test(clean)) {
    return "该曲目暂无可用音源（可能需要对应平台会员或暂无版权）";
  }
  if (/remote json-rpc error on resolvestream\s*\(code -32098\):\s*/i.test(clean)) {
    return clean.replace(/^.*remote json-rpc error on resolvestream\s*\(code -32098\):\s*/i, "");
  }
  if (/error reading http response:\s*end of file|error opening input:\s*end of file/i.test(clean)) {
    return "音频流连接意外中断（CDN EOF），请重试或切换音质";
  }
  if (/http 403|403 forbidden/i.test(clean)) {
    return "音频直链已过期或无权限（403），正在尝试重新获取";
  }
  if (/timed out after \d+ms/i.test(clean)) {
    return "音源服务响应超时（上游网络波动），请重试或切换下一首";
  }
  if (/decoder error:\s*ffmpeg exited/i.test(clean)) {
    const stripped = clean.replace(/https?:\/\/\S+/g, "[音频地址]").slice(0, 110);
    return `音频解码异常：${stripped}`;
  }
  return clean.replace(/https?:\/\/[^\s]{48,}/g, (u) => `${u.slice(0, 32)}…`);
}

function inferToastKind(message: string): ToastKind {
  if (/失败|错误|无法|异常|超时|error|failed|timeout/i.test(message)) return "error";
  if (/请先|跳过|注意|未选择|为空/.test(message)) return "warning";
  if (/已|成功|完成|清空|迁移|切换|开启|更新|保存|下载至/.test(message)) return "success";
  return "info";
}

function scheduleDismiss(id: number, delayMs: number) {
  const old = timers.get(id);
  if (old !== undefined) window.clearTimeout(old);
  const timer = window.setTimeout(() => {
    if (hoverPaused) {
      scheduleDismiss(id, 900);
      return;
    }
    dismissToast(id);
  }, delayMs);
  timers.set(id, timer);
}

export function dismissToast(id: number) {
  const old = timers.get(id);
  if (old !== undefined) {
    window.clearTimeout(old);
    timers.delete(id);
  }
  const target = toastStore.find((t) => t.id === id);
  if (!target || target.exiting) return;
  toastStore = toastStore.map((t) => (t.id === id ? { ...t, exiting: true } : t));
  notifyListeners();
  window.setTimeout(() => {
    toastStore = toastStore.filter((t) => t.id !== id);
    notifyListeners();
  }, TOAST_EXIT_MS);
}

export function pushToast(message: string | null, kind?: ToastKind) {
  if (!message || message.trim() === "") return;
  const clean = sanitizeToastMessage(message);
  const resolvedKind = kind ?? inferToastKind(clean);
  if (resolvedKind === "error" || resolvedKind === "warning") {
    void bitariaApi.logClientEvent(resolvedKind.toUpperCase(), "toast", message).catch(() => {});
  }
  const id = nextToastId++;
  const item: ToastItem = {
    id,
    message: clean,
    kind: resolvedKind,
    exiting: false,
  };
  const active = toastStore.filter((t) => !t.exiting);
  if (active.length >= 4) {
    dismissToast(active[0].id);
  }
  toastStore = [...toastStore, item];
  notifyListeners();
  scheduleDismiss(id, TOAST_LIFETIME_MS);
}

export function ToastStack() {
  const [items, setItems] = useState<ToastItem[]>(toastStore);

  useEffect(() => {
    listeners.add(setItems);
    return () => {
      listeners.delete(setItems);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      onMouseEnter={() => {
        hoverPaused = true;
      }}
      onMouseLeave={() => {
        hoverPaused = false;
      }}
      className={
        "pointer-events-none fixed bottom-6 left-1/2 z-[90] flex w-[min(430px,92vw)] " +
        "-translate-x-1/2 flex-col items-center gap-2"
      }
    >
      {items.map((toast) => {
        const barColor =
          toast.kind === "success"
            ? "bg-emerald-400"
            : toast.kind === "error"
              ? "bg-rose-400"
              : toast.kind === "warning"
                ? "bg-amber-400"
                : "bg-sky-400";
        const icon =
          toast.kind === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : toast.kind === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          ) : toast.kind === "warning" ? (
            <TriangleAlert className="h-4 w-4 shrink-0 text-amber-400" />
          ) : (
            <Info className="h-4 w-4 shrink-0 text-sky-400" />
          );

        return (
          <div
            key={toast.id}
            className={
              "pointer-events-auto w-full transition-all duration-300 " +
              "[transition-timing-function:var(--ba-ease-spring)] " +
              (toast.exiting ? "ba-pcl-toast-out" : "ba-pcl-toast-in")
            }
          >
            <div
              className={
                "squircle-card relative flex items-center gap-3 overflow-hidden border border-white/10 " +
                "bg-[var(--ba-bg-elevated)]/95 px-4 pb-3 pt-2.5 text-xs text-[var(--ba-text-primary)] " +
                "shadow-[0_12px_32px_rgba(0,0,0,0.26)] backdrop-blur-2xl"
              }
            >
              {icon}
              <span className="min-w-0 flex-1 break-words line-clamp-3 leading-snug">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className={
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full " +
                  "text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                }
                title="关闭提示"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              <span className={`pointer-events-none absolute inset-x-0 bottom-0 h-[3px] ${barColor}`} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
