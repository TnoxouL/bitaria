import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from "lucide-react";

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

function inferToastKind(message: string): ToastKind {
  if (/失败|错误|无法|异常|超时/.test(message)) return "error";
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
  const clean = message.trim();
  const id = nextToastId++;
  const item: ToastItem = {
    id,
    message: clean,
    kind: kind ?? inferToastKind(clean),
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
                "bg-[var(--ba-bg-elevated)]/95 py-2.5 pl-4 pr-3 text-xs text-[var(--ba-text-primary)] " +
                "shadow-[0_12px_32px_rgba(0,0,0,0.26)] backdrop-blur-2xl"
              }
            >
              <span className={`absolute bottom-2 left-1.5 top-2 w-[3.5px] rounded-full ${barColor}`} />
              {icon}
              <span className="min-w-0 flex-1 leading-snug">{toast.message}</span>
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
            </div>
          </div>
        );
      })}
    </div>
  );
}
