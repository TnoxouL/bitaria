import { Moon, Sun } from "lucide-react";
import { usePluginManager } from "../plugins/registry";

export function ThemeToggleSwitch() {
  const mgr = usePluginManager();
  const isDark = mgr.activeTheme.colorScheme === "dark";

  function handleToggle() {
    mgr.setActiveThemeId(isDark ? "builtin.swiss-paper" : "builtin.obsidian-gallery");
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      onClick={handleToggle}
      title={isDark ? "当前夜间模式，点击切换日间模式" : "当前日间模式，点击切换夜间模式"}
      className={
        "group relative flex h-7 w-[58px] shrink-0 items-center overflow-hidden rounded-full p-[3px] " +
        "transition-all duration-500 [transition-timing-function:var(--ba-ease-s)] focus:outline-none " +
        (isDark
          ? "bg-gradient-to-r from-[#111827] via-[#172136] to-[#1e2942] " +
            "shadow-[inset_0_1px_3px_rgba(0,0,0,0.65)] ring-1 ring-white/14 hover:ring-white/24"
          : "bg-gradient-to-r from-[#dbeafe] via-[#eff6ff] to-[#fef3c7] " +
            "shadow-[inset_0_1px_3px_rgba(15,23,42,0.12)] ring-1 ring-amber-400/35 hover:ring-amber-400/55")
      }
    >
      <span
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
          isDark ? "opacity-100" : "opacity-0"
        }`}
      >
        <span className="absolute left-[10px] top-[7px] h-[2px] w-[2px] rounded-full bg-sky-200/90" />
        <span className="absolute left-[18px] top-[15px] h-[1.5px] w-[1.5px] rounded-full bg-indigo-200/75" />
        <span className="absolute left-[12px] top-[19px] h-[1.5px] w-[1.5px] rounded-full bg-white/60" />
        <span className="absolute left-[23px] top-[9px] h-[1.5px] w-[1.5px] rounded-full bg-sky-100/70" />
      </span>

      <span
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
          isDark ? "opacity-0" : "opacity-100"
        }`}
      >
        <span className="absolute right-[10px] top-[13px] h-[6px] w-[12px] rounded-full bg-white/80 blur-[0.3px]" />
        <span className="absolute right-[16px] top-[10px] h-[6px] w-[6px] rounded-full bg-white/85" />
        <span className="absolute right-[7px] top-[16px] h-[5px] w-[8px] rounded-full bg-amber-100/80" />
      </span>

      <span
        className={
          "relative z-10 flex h-[22px] w-[22px] items-center justify-center rounded-full " +
          "transition-all duration-500 [transition-timing-function:var(--ba-ease-s)] " +
          (isDark
            ? "translate-x-[30px] rotate-0 bg-gradient-to-br from-slate-100 via-sky-100 to-indigo-200 " +
              "text-slate-900 shadow-[0_0_10px_rgba(148,187,255,0.45)] group-active:scale-95"
            : "translate-x-0 rotate-90 bg-gradient-to-br from-amber-300 via-amber-400 to-orange-400 " +
              "text-white shadow-[0_0_10px_rgba(251,191,36,0.55)] group-active:scale-95")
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
