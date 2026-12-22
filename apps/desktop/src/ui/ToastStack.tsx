import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from "lucide-react";

export type ToastKind = "success" | "info" | "warning" | "error";

export interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

type ToastListener = (items: ToastItem[]) => void;

let nextToastId = 1;
let toastStore: ToastItem[] = [];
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

export function dismissToast(id: number) {
  const timer = timers.get(id);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    timers.delete(id);
  }
  toastStore = toastStore.filter((item) => item.id !== id);
  notifyListeners();
}

export function pushToast(message: string | null, kind?: ToastKind) {
  if (!message || message.trim() === "") return;
  const clean = message.trim();
  const id = nextToastId++;
  const item: ToastItem = {
    id,
    message: clean,
    kind: kind ?? inferToastKind(clean),
  };
  toastStore = [...toastStore.slice(-4), item];
  notifyListeners();
  const timer = window.setTimeout(() => {
    dismissToast(id);
  }, 4200);
  timers.set(id, timer);
}

export function ToastStack() {
  const [items, setItems] = useState<ToastItem[]>(toastStore);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    listeners.add(setItems);
    return () => {
      listeners.delete(setItems);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      className={
        "pointer-events-none fixed bottom-6 left-1/2 z-[90] flex w-[min(420px,92vw)] " +
        "-translate-x-1/2 flex-col-reverse items-center"
      }
    >
      {items.map((toast, idx) => {
        const fromFront = items.length - 1 - idx;
        const scale = expanded ? 1 : Math.max(0.88, 1 - fromFront * 0.045);
        const offsetY = expanded ? 0 : fromFront * 10;
        const opacity = expanded ? 1 : Math.max(0.45, 1 - fromFront * 0.22);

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
            style={{
              transform: `translateY(${offsetY}px) scale(${scale})`,
              opacity,
              marginBottom: expanded ? 8 : fromFront === 0 ? 0 : -44,
              zIndex: 100 - fromFront,
            }}
            className={
              "pointer-events-auto w-full transition-all duration-300 " +
              "[transition-timing-function:var(--ba-ease-spring)]"
            }
          >
            <div
              className={
                "squircle-card flex items-center gap-3 border border-white/10 " +
                "bg-[var(--ba-bg-elevated)]/95 px-4 py-3 text-xs text-[var(--ba-text-primary)] " +
                "shadow-[0_14px_38px_rgba(0,0,0,0.28)] backdrop-blur-2xl"
              }
            >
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
