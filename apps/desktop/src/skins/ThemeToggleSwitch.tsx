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
      title={isDark ? "当前暗色模式，点击切换日间模式" : "当前亮色模式，点击切换夜间模式"}
      className={
        "group relative flex h-7 w-[52px] shrink-0 items-center rounded-full p-[3px] " +
        "transition-all duration-400 [transition-timing-function:var(--ba-ease-s)] focus:outline-none " +
        (isDark
          ? "bg-white/[0.08] ring-1 ring-white/12 hover:bg-white/[0.12]"
          : "bg-zinc-900/[0.08] ring-1 ring-zinc-900/12 hover:bg-zinc-900/[0.12]")
      }
    >
      <span className="pointer-events-none flex w-full items-center justify-between px-1.5">
        <Sun
          className={`h-3 w-3 transition-opacity duration-300 ${
            isDark ? "text-zinc-500 opacity-55" : "text-amber-500 opacity-0"
          }`}
        />
        <Moon
          className={`h-3 w-3 transition-opacity duration-300 ${
            isDark ? "text-sky-300 opacity-0" : "text-zinc-500 opacity-55"
          }`}
        />
      </span>

      <span
        className={
          "absolute left-[3px] top-[3px] flex h-[22px] w-[22px] items-center justify-center rounded-full " +
          "shadow-sm transition-all duration-400 [transition-timing-function:var(--ba-ease-s)] " +
          (isDark
            ? "translate-x-[24px] bg-zinc-100 text-zinc-900 group-active:scale-95"
            : "translate-x-0 bg-white text-amber-500 ring-1 ring-zinc-900/8 group-active:scale-95")
        }
      >
        {isDark ? <Moon className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
      </span>
    </button>
  );
}
