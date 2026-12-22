import { flushSync } from "react-dom";
import { Moon, Sun } from "lucide-react";
import { usePluginManager } from "../plugins/registry";

export function ThemeToggleSwitch() {
  const mgr = usePluginManager();
  const isDark = mgr.activeTheme.colorScheme === "dark";

  function handleToggle() {
    const nextId = isDark ? "builtin.swiss-paper" : "builtin.obsidian-gallery";
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => unknown;
    };
    const reduced = document.documentElement.dataset.baReduceMotion === "true";
    if (!reduced && typeof doc.startViewTransition === "function") {
      doc.startViewTransition(() => {
        flushSync(() => {
          mgr.setActiveThemeId(nextId);
        });
      });
    } else {
      mgr.setActiveThemeId(nextId);
    }
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      onClick={handleToggle}
      title={isDark ? "当前夜间模式，点击切换日间模式" : "当前日间模式，点击切换夜间模式"}
      className={
        "group relative flex h-7 w-[60px] shrink-0 cursor-pointer items-center overflow-hidden rounded-full p-[3px] " +
        "transition-all duration-500 [transition-timing-function:var(--ba-ease-s)] focus:outline-none " +
        (isDark
          ? "bg-gradient-to-r from-[#0f172a] via-[#1e293b] to-[#1e1b4b] " +
            "shadow-[inset_0_1px_4px_rgba(0,0,0,0.75)] ring-1 ring-white/15 hover:ring-sky-300/40"
          : "bg-gradient-to-r from-[#38bdf8] via-[#60a5fa] to-[#93c5fd] " +
            "shadow-[inset_0_1px_3px_rgba(14,116,144,0.28)] ring-1 ring-sky-500/40 hover:ring-sky-400/70")
      }
    >
      <span
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
          isDark ? "opacity-100" : "opacity-0"
        }`}
      >
        <span
          className={
            "absolute left-[10px] top-[7px] h-[2.5px] w-[2.5px] " +
            "rounded-full bg-white shadow-[0_0_4px_#fff]"
          }
        />
        <span className="absolute left-[19px] top-[15px] h-[2px] w-[2px] rounded-full bg-sky-200" />
        <span className="absolute left-[12px] top-[19px] h-[1.5px] w-[1.5px] rounded-full bg-indigo-200/90" />
        <span className="absolute left-[24px] top-[8px] h-[1.5px] w-[1.5px] rounded-full bg-white/80" />
      </span>

      <span
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
          isDark ? "opacity-0" : "opacity-100"
        }`}
      >
        <span className="absolute right-[7px] top-[14px] h-[9px] w-[18px] rounded-full bg-white/95 shadow-sm" />
        <span className="absolute right-[13px] top-[9px] h-[9px] w-[9px] rounded-full bg-white" />
        <span className="absolute right-[6px] top-[11px] h-[7px] w-[7px] rounded-full bg-white/95" />
      </span>

      <span
        className={
          "relative z-10 flex h-[22px] w-[22px] items-center justify-center rounded-full " +
          "transition-all duration-500 [transition-timing-function:var(--ba-ease-s)] " +
          (isDark
            ? "translate-x-[32px] rotate-0 bg-gradient-to-br from-slate-100 via-sky-100 to-indigo-200 " +
              "text-slate-900 shadow-[0_0_10px_rgba(148,187,255,0.55)] group-active:scale-95"
            : "translate-x-0 rotate-90 bg-gradient-to-br from-amber-200 via-amber-400 to-orange-400 " +
              "text-white shadow-[0_0_10px_rgba(251,191,36,0.65)] group-active:scale-95")
        }
      >
        {isDark ? (
          <Moon className="h-3 w-3" strokeWidth={2.2} />
        ) : (
          <Sun className="h-3 w-3 -rotate-90" strokeWidth={2.3} />
        )}
      </span>
    </button>
  );
}
