interface RoamingModeBarProps {
  mode: string;
  subMode: string | null;
  loading: boolean;
  onSelectMode: (mode: string, subMode: string | null, label: string) => void;
}

const ROAMING_MODES: Array<{ mode: string; label: string }> = [
  { mode: "DEFAULT", label: "默认" },
  { mode: "FAMILIAR", label: "熟悉" },
  { mode: "EXPLORE", label: "探索" },
  { mode: "PUZZLE_MODE_RCMD", label: "拼图" },
  { mode: "AIDJ", label: "AI DJ" },
];

const ROAMING_SCENES: Array<{ subMode: string; label: string }> = [
  { subMode: "NIGHT_EMO", label: "伤感" },
  { subMode: "EXERCISE", label: "运动" },
  { subMode: "SLEEP_HELP", label: "助眠" },
  { subMode: "FOCUS", label: "专注" },
  { subMode: "RELAX", label: "放松" },
  { subMode: "CHEERFUL", label: "欢快" },
  { subMode: "CURE", label: "治愈" },
  { subMode: "RAINY", label: "雨天" },
  { subMode: "GAMES", label: "游戏" },
];

export function RoamingModeBar({ mode, subMode, loading, onSelectMode }: RoamingModeBarProps) {
  const currentLabel =
    subMode !== null
      ? `场景 · ${ROAMING_SCENES.find((s) => s.subMode === subMode)?.label ?? subMode}`
      : (ROAMING_MODES.find((m) => m.mode === mode)?.label ?? mode);

  return (
    <div className="space-y-2 border-b border-white/8 bg-[#0c0c10] px-6 py-3 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] text-zinc-500">基础模式</span>
        {ROAMING_MODES.map((item) => {
          const active = mode === item.mode && subMode === null;
          return (
            <button
              key={item.mode}
              type="button"
              disabled={loading}
              onClick={() => onSelectMode(item.mode, null, item.label)}
              className={`rounded-full px-3 py-1 text-[11px] transition ${
                active
                  ? "bg-sky-600 font-medium text-white"
                  : "border border-white/10 bg-zinc-900 text-zinc-300 hover:bg-zinc-800"
              }`}
            >
              {item.label}
            </button>
          );
        })}
        <button
          type="button"
          disabled={loading}
          onClick={() => onSelectMode(mode, subMode, currentLabel)}
          className={
            "ml-auto rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 " +
            "text-[11px] text-sky-300 hover:bg-sky-500/20"
          }
        >
          换一批
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] text-zinc-500">场景模式</span>
        {ROAMING_SCENES.map((scene) => {
          const active = mode === "SCENE_RCMD" && subMode === scene.subMode;
          return (
            <button
              key={scene.subMode}
              type="button"
              disabled={loading}
              onClick={() => onSelectMode("SCENE_RCMD", scene.subMode, `场景 · ${scene.label}`)}
              className={`rounded-full px-2.5 py-0.5 text-[11px] transition ${
                active
                  ? "bg-rose-600 font-medium text-white"
                  : "border border-white/10 bg-zinc-900/80 text-zinc-400 hover:text-zinc-100"
              }`}
            >
              {scene.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
