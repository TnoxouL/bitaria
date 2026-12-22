import { usePluginManager } from "../plugins/registry";

const SPRING_STYLE = {
  transitionTimingFunction: "cubic-bezier(0.56, 1.35, 0.52, 1)",
};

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
        "group relative h-7 w-[62px] shrink-0 overflow-hidden rounded-full " +
        "transition-colors duration-700 focus:outline-none " +
        (isDark
          ? "bg-[#191e32] shadow-[inset_0_2px_6px_rgba(0,0,0,0.78),0_1px_1px_rgba(255,255,255,0.12)]"
          : "bg-[#4685c0] shadow-[inset_0_2px_6px_rgba(0,0,0,0.42),0_1px_1px_rgba(255,255,255,0.85)]")
      }
    >
      <span
        style={SPRING_STYLE}
        className={
          "pointer-events-none absolute -top-2 left-0 h-11 w-11 rounded-full bg-white/[0.11] " +
          "transition-transform duration-700 " +
          (isDark ? "translate-x-[22px]" : "-translate-x-1")
        }
      />
      <span
        style={SPRING_STYLE}
        className={
          "pointer-events-none absolute -top-4 left-0 h-15 w-15 rounded-full bg-white/[0.08] " +
          "transition-transform duration-700 " +
          (isDark ? "translate-x-[15px]" : "-translate-x-3")
        }
      />
      <span
        style={SPRING_STYLE}
        className={
          "pointer-events-none absolute -top-6 left-0 h-19 w-19 rounded-full bg-white/[0.05] " +
          "transition-transform duration-700 " +
          (isDark ? "translate-x-[8px]" : "-translate-x-5")
        }
      />

      <span
        style={SPRING_STYLE}
        className={
          "pointer-events-none absolute inset-0 transition-transform duration-700 " +
          (isDark ? "translate-y-7 opacity-0" : "translate-y-0 opacity-100")
        }
      >
        <span className="absolute -bottom-2.5 right-3 h-5 w-5 rounded-full bg-white/55" />
        <span className="absolute -bottom-2 right-0 h-6 w-6 rounded-full bg-white/55" />
        <span className="absolute -bottom-3 right-6 h-5 w-5 rounded-full bg-white/55" />
        <span className="absolute -bottom-3 right-1 h-5 w-5 rounded-full bg-white" />
        <span className="absolute -bottom-2.5 -right-1 h-5 w-5 rounded-full bg-white" />
        <span className="absolute -bottom-3.5 right-4 h-5 w-5 rounded-full bg-white" />
        <span className="absolute -bottom-3.5 right-8 h-4 w-4 rounded-full bg-white" />
      </span>

      <span
        style={SPRING_STYLE}
        className={
          "pointer-events-none absolute inset-0 transition-transform duration-700 " +
          (isDark ? "translate-y-0 opacity-100" : "-translate-y-7 opacity-0")
        }
      >
        <svg className="h-full w-full" viewBox="0 0 62 28" fill="none" aria-hidden="true">
          <path d="M12 5l.9 2.1L15 8l-2.1.9L12 11l-.9-2.1L9 8l2.1-.9L12 5Z" fill="#fff" />
          <path d="M22 14l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7.7-1.6Z" fill="#fff" />
          <path d="M26 5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4L24 7l1.4-.6.6-1.4Z" fill="#e2e8f0" />
          <circle cx="15" cy="19" r="1" fill="#fff" fillOpacity="0.85" />
          <circle cx="8" cy="15" r="0.8" fill="#cbd5e1" fillOpacity="0.8" />
          <circle cx="29" cy="20" r="0.8" fill="#fff" fillOpacity="0.7" />
        </svg>
      </span>

      <span
        style={SPRING_STYLE}
        className={
          "relative z-10 block h-[22px] w-[22px] overflow-hidden rounded-full " +
          "shadow-[0_2px_6px_rgba(0,0,0,0.45)] transition-transform duration-700 " +
          (isDark
            ? "translate-x-[36px] group-hover:translate-x-[34px]"
            : "translate-x-[3px] group-hover:translate-x-[5px]")
        }
      >
        <span
          className={
            "absolute inset-0 rounded-full bg-[#e6c828] " +
            "shadow-[inset_1px_1px_2px_rgba(255,255,255,0.65),inset_-1px_-1px_2px_rgba(161,128,12,0.5)]"
          }
        />
        <span
          style={SPRING_STYLE}
          className={
            "absolute inset-0 rounded-full bg-[#c3c9d1] " +
            "shadow-[inset_1px_1px_2px_rgba(255,255,255,0.7),inset_-1px_-1px_2px_rgba(71,85,105,0.45)] " +
            "transition-transform duration-700 " +
            (isDark ? "translate-x-0" : "translate-x-full")
          }
        >
          <span className="absolute left-1.5 top-2.5 h-2 w-2 rounded-full bg-[#959db1] shadow-inner" />
          <span className="absolute right-1.5 top-1 h-1.5 w-1.5 rounded-full bg-[#959db1] shadow-inner" />
          <span className="absolute bottom-1 right-2 h-1.5 w-1.5 rounded-full bg-[#959db1] shadow-inner" />
        </span>
      </span>
    </button>
  );
}
