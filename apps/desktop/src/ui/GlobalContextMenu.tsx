import { useEffect, useRef, useState } from "react";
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

  if (menu === null || menu.items.length === 0) return null;

  const menuW = 228;
  const estH = (menu.title ? 52 : 8) + menu.items.length * 36 + 12;
  const left = Math.min(menu.x, Math.max(8, window.innerWidth - menuW - 8));
  const top = Math.min(menu.y, Math.max(8, window.innerHeight - estH - 8));

  return (
    <div
      ref={ref}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left, top }}
      className={
        "fixed z-[96] w-[228px] rounded-2xl border border-white/12 " +
        "bg-[var(--ba-bg-elevated)]/96 p-1.5 text-xs text-[var(--ba-text-primary)] " +
        "shadow-2xl backdrop-blur-2xl"
      }
    >
      {menu.title && (
        <div className="mb-1 border-b border-white/[0.08] px-3 py-2">
          <div className="truncate font-semibold">{menu.title}</div>
          {menu.subtitle && <div className="mt-0.5 truncate text-[11px] opacity-60">{menu.subtitle}</div>}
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
                "ba-btn flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left " +
                "disabled:opacity-35 " +
                (item.danger
                  ? "text-rose-400 hover:bg-rose-500/15"
                  : "hover:bg-white/[0.1]")
              }
            >
              {Icon && <Icon className="h-3.5 w-3.5 shrink-0 opacity-75" />}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
