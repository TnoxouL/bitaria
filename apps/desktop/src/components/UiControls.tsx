import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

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
}

export function CustomSelect({ value, options, onChange, className = "" }: CustomSelectProps) {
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
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={
          "ba-btn flex min-w-[140px] items-center justify-between gap-2 rounded-full " +
          "border border-white/10 bg-white/[0.06] px-4 py-1.5 text-xs text-zinc-100 " +
          "hover:bg-white/[0.12]"
        }
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          className={
            "absolute right-0 top-full z-50 mt-1.5 max-h-60 min-w-full overflow-y-auto rounded-xl " +
            "border border-white/12 bg-zinc-950/96 p-1 text-xs shadow-2xl backdrop-blur-2xl"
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
                className={
                  "flex w-full items-center justify-between gap-3 rounded-full px-3 py-1.5 " +
                  "text-left transition " +
                  (active
                    ? "bg-sky-500/20 font-medium text-sky-400"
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
              `ba-btn flex items-center gap-2.5 rounded-full border px-4 py-2 text-left text-xs ` +
              (active
                ? "border-sky-400/50 bg-sky-500/12 font-medium text-white"
                : "border-white/8 bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]")
            }
          >
            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                active ? "border-sky-400 bg-sky-500" : "border-zinc-500"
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
