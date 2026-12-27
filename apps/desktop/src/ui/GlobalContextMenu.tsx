import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";

export interface ContextMenuItem {
  label: string;
  icon?: LucideIcon;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface ContextMenuRequest {
  x: number;
  y: number;
  title?: string;
  subtitle?: string;
  items: ContextMenuItem[];
}

type Listener = (req: ContextMenuRequest | null) => void;

let currentMenu: ContextMenuRequest | null = null;
const listeners = new Set<Listener>();

function emitMenu(next: ContextMenuRequest | null) {
  currentMenu = next;
  for (const fn of listeners) {
    fn(next);
  }
}

export function openContextMenu(req: ContextMenuRequest) {
  emitMenu(req);
}

export function closeContextMenu() {
  if (currentMenu !== null) {
    emitMenu(null);
  }
}

export function GlobalContextMenu() {
  const [menu, setMenu] = useState<ContextMenuRequest | null>(currentMenu);
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false,
  });

  useEffect(() => {
    listeners.add(setMenu);
    const onGlobalContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.closest("input, textarea") || target.isContentEditable)) {
        return;
      }
      const sel = window.getSelection()?.toString() ?? "";
      if (sel.trim().length > 0) return;
      e.preventDefault();
      closeContextMenu();
    };
    window.addEventListener("contextmenu", onGlobalContextMenu);
    return () => {
      listeners.delete(setMenu);
      window.removeEventListener("contextmenu", onGlobalContextMenu);
    };
  }, []);

  useEffect(() => {
    if (menu === null) return undefined;
    const onDown = (e: MouseEvent) => {
      if (ref.current !== null && !ref.current.contains(e.target as Node)) {
        closeContextMenu();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeContextMenu();
    };
    const onScroll = () => closeContextMenu();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [menu]);

  useLayoutEffect(() => {
    if (menu === null || ref.current === null) return;
    const rect = ref.current.getBoundingClientRect();
    const pad = 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = menu.x;
    if (left + rect.width > vw - pad) {
      left = menu.x - rect.width;
    }
    left = Math.max(pad, Math.min(left, vw - rect.width - pad));

    let top = menu.y;
    if (top + rect.height > vh - pad) {
      const above = menu.y - rect.height;
      top = above >= pad ? above : vh - rect.height - pad;
    }
    top = Math.max(pad, top);
    setPos({ left, top, ready: true });
  }, [menu]);

  if (menu === null || menu.items.length === 0) return null;

  return createPortal(
    <div
      ref={ref}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: pos.left,
        top: pos.top,
        visibility: pos.ready ? "visible" : "hidden",
      }}
      className={
        "fixed z-[999] max-h-[calc(100vh-20px)] w-[228px] overflow-y-auto rounded-2xl " +
        "border border-white/12 bg-[var(--ba-bg-elevated)]/96 p-1.5 text-xs " +
        "text-[var(--ba-text-primary)] shadow-[0_10px_28px_rgba(15,23,42,0.16)] backdrop-blur-2xl"
      }
    >
      {menu.title && (
        <div className="mb-1 border-b border-white/[0.08] px-3 py-2">
          <div className="truncate font-semibold">{menu.title}</div>
          {menu.subtitle && (
            <div className="mt-0.5 truncate text-[11px] opacity-60">{menu.subtitle}</div>
          )}
        </div>
      )}
      <div className="space-y-0.5">
        {menu.items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              disabled={item.disabled}
              onClick={() => {
                closeContextMenu();
                item.onSelect();
              }}
              className={
                "ba-btn flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left " +
                "disabled:opacity-35 " +
                (item.danger ? "text-rose-400 hover:bg-rose-500/15" : "hover:bg-white/[0.1]")
              }
            >
              {Icon && <Icon className="h-3.5 w-3.5 shrink-0 opacity-75" />}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}
