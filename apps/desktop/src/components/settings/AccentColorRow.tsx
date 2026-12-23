import { useState } from "react";
import { Check, Palette } from "lucide-react";
import {
  ACCENT_PRESETS,
  updateAccentPref,
  useAccentPref,
} from "../../utils/accentColorStore";

export function AccentColorRow() {
  const pref = useAccentPref();
  const [hexDraft, setHexDraft] = useState(pref.customHex);

  const commitHex = (raw: string) => {
    const trimmed = raw.trim();
    const normalized = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
    if (/^#[0-9a-fA-F]{6}$/.test(normalized)) {
      updateAccentPref({ preset: "custom", customHex: normalized.toLowerCase() });
      setHexDraft(normalized.toLowerCase());
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-white/6 bg-zinc-900/45 px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-100">
            <Palette className="h-3.5 w-3.5 ba-accent-text" />
            <span>全局主题强调色</span>
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-400">
            统一控制全站主按钮、单选框、开关、滑块与激活胶囊的配色，明暗模式自动匹配文字对比度
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={hexDraft}
            maxLength={7}
            onChange={(e) => {
              setHexDraft(e.target.value);
              commitHex(e.target.value);
            }}
            placeholder="#e63917"
            className={
              "w-22 rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-1 " +
              "font-mono text-[11px] text-zinc-100 outline-none"
            }
          />
          <button
            type="button"
            onClick={() => commitHex(hexDraft)}
            className={`ba-btn cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium ${
              pref.preset === "custom"
                ? "ba-accent-solid"
                : "bg-white/[0.08] text-zinc-300 hover:bg-white/[0.14]"
            }`}
          >
            应用 HEX
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {ACCENT_PRESETS.map((item) => {
          const active = pref.preset === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => updateAccentPref({ preset: item.id })}
              className={
                "ba-btn flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 " +
                "text-[11px] font-medium transition " +
                (active
                  ? "ba-accent-soft"
                  : "border-white/8 bg-white/[0.04] text-zinc-300 hover:bg-white/[0.10]")
              }
            >
              <span
                className="flex h-3.5 w-3.5 items-center justify-center rounded-full ring-1 ring-black/20"
                style={{ background: item.swatch }}
              >
                {active && <Check className="h-2.5 w-2.5 text-white drop-shadow" />}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
