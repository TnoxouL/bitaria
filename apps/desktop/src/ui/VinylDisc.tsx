import { Disc3 } from "lucide-react";

interface VinylDiscProps {
  coverUrl: string | null;
  title?: string;
  spinning: boolean;
  sizeClassName?: string;
  sizePx?: number;
  labelPct?: string;
  ringAccentClassName?: string;
  showSpindleHole?: boolean;
}

export function VinylDisc({
  coverUrl,
  title = "",
  spinning,
  sizeClassName = "h-[284px] w-[284px]",
  sizePx,
  labelPct = "38%",
  ringAccentClassName = "ring-amber-200/40",
  showSpindleHole = true,
}: VinylDiscProps) {
  const dimensionStyle = sizePx ? { width: sizePx, height: sizePx } : undefined;

  return (
    <div
      className={
        `relative overflow-hidden rounded-full shadow-[0_28px_72px_rgba(0,0,0,0.82)] ` +
        `ring-1 ring-white/20 ${sizePx ? "" : sizeClassName}`
      }
      style={dimensionStyle}
    >
      <div
        className={
          "vinyl-spin relative flex h-full w-full items-center justify-center rounded-full " +
          (spinning ? "" : "[animation-play-state:paused]")
        }
        style={{
          background:
            "radial-gradient(circle at center, #09090b 0%, #16161b 30%, #0b0b0e 56%, #18181d 82%, #070709 100%)",
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            background:
              "repeating-radial-gradient(circle at center, " +
              "rgba(255,255,255,0.09) 0px, rgba(255,255,255,0.09) 0.8px, " +
              "rgba(0,0,0,0.62) 1.4px, rgba(255,255,255,0.03) 2.2px, " +
              "rgba(0,0,0,0.48) 3.1px)",
          }}
        />

        <div
          className="pointer-events-none absolute inset-0 rounded-full opacity-55"
          style={{
            background:
              "conic-gradient(from 0deg, " +
              "rgba(255,255,255,0.06) 0deg, rgba(0,0,0,0.22) 16deg, rgba(255,255,255,0.05) 34deg, " +
              "rgba(0,0,0,0.18) 62deg, rgba(255,255,255,0.08) 95deg, rgba(0,0,0,0.24) 132deg, " +
              "rgba(255,255,255,0.06) 175deg, rgba(0,0,0,0.20) 215deg, rgba(255,255,255,0.08) 265deg, " +
              "rgba(0,0,0,0.22) 310deg, rgba(255,255,255,0.06) 360deg)",
          }}
        />

        <svg
          viewBox="0 0 200 200"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="ba-v-arc-hi" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="50%" stopColor="#ffffff" stopOpacity="0.34" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="ba-v-arc-mid" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="50%" stopColor="#e4e4e7" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>

          <circle cx="100" cy="100" r="96" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="0.9" />
          <circle cx="100" cy="100" r="92.5" fill="none" stroke="rgba(0,0,0,0.8)" strokeWidth="1.2" />
          <circle cx="100" cy="100" r="82" fill="none" stroke="rgba(0,0,0,0.82)" strokeWidth="2.1" />
          <circle cx="100" cy="100" r="80.6" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="0.6" />
          <circle cx="100" cy="100" r="67" fill="none" stroke="rgba(0,0,0,0.78)" strokeWidth="1.9" />
          <circle cx="100" cy="100" r="65.8" fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="0.6" />
          <circle cx="100" cy="100" r="53" fill="none" stroke="rgba(0,0,0,0.82)" strokeWidth="2.0" />
          <circle cx="100" cy="100" r="44" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="0.8" />

          <path d="M 100 9 A 91 91 0 0 1 182 60" fill="none" stroke="url(#ba-v-arc-hi)" strokeWidth="1.6" />
          <path d="M 100 191 A 91 91 0 0 1 18 140" fill="none" stroke="url(#ba-v-arc-hi)" strokeWidth="1.6" />
          <path d="M 158 40 A 75 75 0 0 1 174 122" fill="none" stroke="url(#ba-v-arc-mid)" strokeWidth="1.4" />
          <path d="M 42 160 A 75 75 0 0 1 26 78" fill="none" stroke="url(#ba-v-arc-mid)" strokeWidth="1.4" />
          <path d="M 136 48 A 61 61 0 0 1 160 116" fill="none" stroke="url(#ba-v-arc-hi)" strokeWidth="1.2" />
          <path d="M 64 152 A 61 61 0 0 1 40 84" fill="none" stroke="url(#ba-v-arc-hi)" strokeWidth="1.2" />
          <path d="M 122 142 A 48 48 0 0 1 70 138" fill="none" stroke="url(#ba-v-arc-mid)" strokeWidth="1.0" />
          <path d="M 78 58 A 48 48 0 0 1 130 62" fill="none" stroke="url(#ba-v-arc-mid)" strokeWidth="1.0" />

          <circle cx="154" cy="46" r="1.2" fill="rgba(255,255,255,0.34)" />
          <circle cx="46" cy="154" r="1.1" fill="rgba(255,255,255,0.28)" />
          <circle cx="168" cy="128" r="1.0" fill="rgba(255,255,255,0.26)" />
          <circle cx="32" cy="72" r="1.0" fill="rgba(255,255,255,0.26)" />
        </svg>

        <div
          className={
            `relative z-10 flex items-center justify-center overflow-hidden rounded-full ` +
            `bg-stone-900 shadow-[0_0_0_5px_rgba(0,0,0,0.88)] ring-1 ${ringAccentClassName}`
          }
          style={{ width: labelPct, height: labelPct }}
        >
          {coverUrl ? (
            <img src={coverUrl} alt={title} className="h-full w-full object-cover" />
          ) : (
            <Disc3 className="h-10 w-10 text-amber-200/70" />
          )}
          <div
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{
              boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,0.22), inset 0 6px 16px rgba(0,0,0,0.42)",
            }}
          />
          {showSpindleHole && (
            <div
              className={
                "pointer-events-none absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 " +
                "-translate-y-1/2 rounded-full bg-stone-950 ring-2 ring-zinc-200/85"
              }
            />
          )}
        </div>
      </div>

      <div
        className="pointer-events-none absolute inset-0 rounded-full mix-blend-screen"
        style={{
          background:
            "conic-gradient(from 12deg, " +
            "rgba(255,255,255,0.00) 0deg, " +
            "rgba(255,255,255,0.05) 14deg, " +
            "rgba(255,255,255,0.34) 32deg, " +
            "rgba(255,255,255,0.52) 44deg, " +
            "rgba(255,255,255,0.26) 58deg, " +
            "rgba(255,255,255,0.04) 76deg, " +
            "rgba(255,255,255,0.00) 92deg, " +
            "rgba(255,255,255,0.08) 124deg, " +
            "rgba(255,255,255,0.16) 136deg, " +
            "rgba(255,255,255,0.00) 156deg, " +
            "rgba(255,255,255,0.00) 180deg, " +
            "rgba(255,255,255,0.05) 194deg, " +
            "rgba(255,255,255,0.30) 212deg, " +
            "rgba(255,255,255,0.46) 224deg, " +
            "rgba(255,255,255,0.22) 238deg, " +
            "rgba(255,255,255,0.00) 268deg, " +
            "rgba(255,255,255,0.00) 360deg)",
        }}
      />

      <div
        className="pointer-events-none absolute inset-0 rounded-full"
        style={{
          boxShadow:
            "inset 0 1.5px 2px rgba(255,255,255,0.38), " +
            "inset 0 -2px 5px rgba(0,0,0,0.75), " +
            "inset 0 0 22px rgba(0,0,0,0.5)",
        }}
      />
    </div>
  );
}
