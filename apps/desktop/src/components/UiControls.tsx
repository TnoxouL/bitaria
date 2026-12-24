import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, HelpCircle } from "lucide-react";

interface CustomToggleProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}

export function CustomToggle({ checked, onChange, disabled = false }: CustomToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-[3px] " +
        "transition-colors duration-300 [transition-timing-function:var(--ba-ease-s)] " +
        "disabled:opacity-40 " +
        (checked ? "bg-[var(--ba-accent)]" : "bg-white/15 ring-1 ring-white/12")
      }
    >
      <span
        className={
          "h-[18px] w-[18px] rounded-full bg-white shadow-md transition-transform duration-300 " +
          "[transition-timing-function:var(--ba-ease-s)] " +
          (checked ? "translate-x-5" : "translate-x-0")
        }
      />
    </button>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

interface CustomSelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  className?: string;
  isLight?: boolean;
  fullWidth?: boolean;
}

export function CustomSelect({
  value,
  options,
  onChange,
  className = "",
  isLight = false,
  fullWidth = false,
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${fullWidth ? "block w-full" : "inline-block"} ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={selected?.label ?? value}
        className={
          `ba-btn flex ${fullWidth ? "w-full" : "min-w-[140px]"} items-center justify-between gap-2 ` +
          "rounded-full border px-3.5 py-1.5 text-xs " +
          (isLight
            ? "border-black/10 bg-black/[0.04] text-zinc-800 hover:bg-black/[0.08]"
            : "border-white/10 bg-white/[0.06] text-zinc-100 hover:bg-white/[0.12]")
        }
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
            isLight ? "text-zinc-500" : "text-zinc-400"
          } ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          style={{ scrollbarGutter: "auto" }}
          className={
            "absolute right-0 top-full z-50 mt-1.5 flex max-h-60 min-w-full flex-col gap-0.5 " +
            "overflow-y-auto rounded-xl border p-1 text-xs shadow-2xl backdrop-blur-2xl " +
            (isLight
              ? "border-black/10 bg-white/98 text-zinc-800"
              : "border-white/12 bg-zinc-950/96 text-zinc-100")
          }
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                style={
                  active
                    ? { backgroundColor: "var(--ba-accent)", color: "var(--ba-accent-contrast)" }
                    : undefined
                }
                className={
                  "flex w-full items-center justify-between gap-3 rounded-full px-3 py-1.5 " +
                  "text-left transition " +
                  (active
                    ? "font-medium"
                    : isLight
                      ? "text-zinc-700 hover:bg-black/[0.06]"
                      : "text-zinc-200 hover:bg-white/[0.08]")
                }
              >
                <span className="whitespace-nowrap">{opt.label}</span>
                {active && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface CustomRadioOption {
  value: string;
  label: string;
}

interface CustomRadioGroupProps {
  value: string;
  options: CustomRadioOption[];
  onChange: (value: string) => void;
  vertical?: boolean;
}

export function CustomRadioGroup({
  value,
  options,
  onChange,
  vertical = false,
}: CustomRadioGroupProps) {
  return (
    <div className={vertical ? "space-y-2" : "flex flex-wrap gap-2.5"}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={
              `ba-btn flex cursor-pointer items-center gap-2.5 rounded-full border px-4 py-2 text-left text-xs ` +
              (active
                ? "ba-accent-soft font-medium"
                : "border-white/8 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]")
            }
          >
            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                active ? "ba-accent-bar border-transparent" : "border-zinc-500"
              }`}
            >
              {active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
            </span>
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

interface CustomSliderProps {
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (next: number) => void;
  isLight?: boolean;
}

export function CustomSlider({
  min,
  max,
  step,
  value,
  onChange,
  isLight = false,
}: CustomSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const ratio = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;

  const commitFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const rawRatio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const rawVal = min + rawRatio * (max - min);
    const snapped = Math.round((rawVal - min) / step) * step + min;
    const decimals = String(step).includes(".") ? String(step).split(".")[1].length : 0;
    const clamped = Math.min(max, Math.max(min, Number(snapped.toFixed(decimals))));
    onChange(clamped);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      onPointerDown={(e) => {
        draggingRef.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        commitFromClientX(e.clientX);
      }}
      onPointerMove={(e) => {
        if (draggingRef.current) {
          commitFromClientX(e.clientX);
        }
      }}
      onPointerUp={(e) => {
        draggingRef.current = false;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowUp") {
          e.preventDefault();
          onChange(Math.min(max, Number((value + step).toFixed(4))));
        } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
          e.preventDefault();
          onChange(Math.max(min, Number((value - step).toFixed(4))));
        }
      }}
      className="group relative flex h-5 w-full cursor-pointer select-none items-center touch-none"
    >
      <div
        className={`relative h-1.5 w-full overflow-hidden rounded-full ${
          isLight ? "bg-black/[0.10]" : "bg-white/[0.12]"
        }`}
      >
        <div
          className="h-full rounded-full transition-[width] duration-75"
          style={{
            width: `${(ratio * 100).toFixed(2)}%`,
            backgroundColor: "var(--ba-accent)",
          }}
        />
      </div>
      <span
        style={{
          left: `${(ratio * 100).toFixed(2)}%`,
          backgroundColor: "#ffffff",
          border: "2px solid var(--ba-accent)",
          boxShadow: isLight
            ? "0 2px 6px rgba(0,0,0,0.16)"
            : "0 2px 8px rgba(0,0,0,0.45)",
        }}
        className={
          "pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 " +
          "rounded-full transition-transform duration-150 group-hover:scale-115 group-active:scale-125"
        }
      />
    </div>
  );
}

interface HoverHintProps {
  label: string;
  hint: string;
  className?: string;
}

export function HoverHint({ label, hint, className = "" }: HoverHintProps) {
  return (
    <span className={`group/hint relative inline-flex items-center gap-1.5 ${className}`}>
      <span>{label}</span>
      <HelpCircle className="h-3.5 w-3.5 shrink-0 opacity-40 transition-opacity group-hover/hint:opacity-90" />
      <span
        role="tooltip"
        className={
          "pointer-events-none invisible absolute bottom-full left-0 z-50 mb-2 w-64 " +
          "rounded-xl border border-white/12 bg-zinc-950/95 px-3 py-2 text-[11px] " +
          "font-normal leading-relaxed text-zinc-200 opacity-0 shadow-xl backdrop-blur-xl " +
          "transition-all duration-150 group-hover/hint:visible group-hover/hint:opacity-100"
        }
      >
        {hint}
      </span>
    </span>
  );
}
