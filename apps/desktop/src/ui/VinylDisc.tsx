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
  ringAccentClassName = "ring-amber-200/35",
  showSpindleHole = true,
}: VinylDiscProps) {
  const dimensionStyle = sizePx ? { width: sizePx, height: sizePx } : undefined;

  return (
    <div
      className={
        `relative overflow-hidden rounded-full shadow-[0_24px_64px_rgba(0,0,0,0.72)] ` +
        `ring-1 ring-white/15 ${sizePx ? "" : sizeClassName}`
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
            "radial-gradient(circle at center, #0a0a0c 0%, #141418 28%, #09090b 52%, #131317 76%, #050507 100%)",
        }}
      >
        <div
          className="pointer-events-none absolute inset-0 rounded-full opacity-90"
          style={{
            background:
              "repeating-radial-gradient(circle at center, " +
              "rgba(255,255,255,0.045) 0px, rgba(255,255,255,0.045) 0.7px, " +
              "rgba(0,0,0,0.52) 1.2px, rgba(255,255,255,0.015) 2.1px, " +
              "rgba(0,0,0,0.38) 2.9px)",
          }}
        />

        <svg
          viewBox="0 0 200 200"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="ba-vinyl-arc-a" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="50%" stopColor="#ffffff" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="ba-vinyl-arc-b" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="50%" stopColor="#d4d4d8" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>

          <circle cx="100" cy="100" r="95" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="0.7" />
          <circle cx="100" cy="100" r="82" fill="none" stroke="rgba(0,0,0,0.65)" strokeWidth="1.4" />
          <circle cx="100" cy="100" r="68" fill="none" stroke="rgba(0,0,0,0.58)" strokeWidth="1.2" />
          <circle cx="100" cy="100" r="54" fill="none" stroke="rgba(0,0,0,0.62)" strokeWidth="1.4" />
          <circle cx="100" cy="100" r="44" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="0.6" />

          <path
            d="M 100 10 A 90 90 0 0 1 178 55"
            fill="none"
            stroke="url(#ba-vinyl-arc-a)"
            strokeWidth="1.2"
          />
          <path
            d="M 100 190 A 90 90 0 0 1 22 145"
            fill="none"
            stroke="url(#ba-vinyl-arc-a)"
            strokeWidth="1.2"
          />
          <path
            d="M 156 38 A 76 76 0 0 1 174 118"
            fill="none"
            stroke="url(#ba-vinyl-arc-b)"
            strokeWidth="1.1"
          />
          <path
            d="M 44 162 A 76 76 0 0 1 26 82"
            fill="none"
            stroke="url(#ba-vinyl-arc-b)"
            strokeWidth="1.1"
          />
          <path
            d="M 135 50 A 61 61 0 0 1 160 112"
            fill="none"
            stroke="url(#ba-vinyl-arc-a)"
            strokeWidth="0.9"
          />
          <path
            d="M 65 150 A 61 61 0 0 1 40 88"
            fill="none"
            stroke="url(#ba-vinyl-arc-a)"
            strokeWidth="0.9"
          />

          <circle cx="152" cy="48" r="0.9" fill="rgba(255,255,255,0.22)" />
          <circle cx="48" cy="152" r="0.8" fill="rgba(255,255,255,0.18)" />
          <circle cx="166" cy="126" r="0.7" fill="rgba(255,255,255,0.16)" />
          <circle cx="36" cy="74" r="0.7" fill="rgba(255,255,255,0.16)" />
        </svg>

        <div
          className={
            `relative z-10 flex items-center justify-center overflow-hidden rounded-full ` +
            `bg-stone-900 shadow-[0_0_0_4px_rgba(0,0,0,0.82)] ring-1 ${ringAccentClassName}`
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
              boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.16), inset 0 6px 14px rgba(0,0,0,0.35)",
            }}
          />
          {showSpindleHole && (
            <div
              className={
                "pointer-events-none absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 " +
                "-translate-y-1/2 rounded-full bg-stone-950 ring-2 ring-zinc-300/75"
              }
            />
          )}
        </div>
      </div>

      <div
        className="pointer-events-none absolute inset-0 rounded-full mix-blend-screen"
        style={{
          background:
            "conic-gradient(from -32deg, " +
            "rgba(255,255,255,0.00) 0deg, " +
            "rgba(255,255,255,0.02) 18deg, " +
            "rgba(255,255,255,0.22) 38deg, " +
            "rgba(255,255,255,0.36) 48deg, " +
            "rgba(255,255,255,0.18) 60deg, " +
            "rgba(255,255,255,0.00) 86deg, " +
            "rgba(255,255,255,0.00) 180deg, " +
            "rgba(255,255,255,0.03) 198deg, " +
            "rgba(255,255,255,0.20) 218deg, " +
            "rgba(255,255,255,0.34) 228deg, " +
            "rgba(255,255,255,0.16) 240deg, " +
            "rgba(255,255,255,0.00) 268deg, " +
            "rgba(255,255,255,0.00) 360deg)",
        }}
      />

      <div
        className="pointer-events-none absolute inset-0 rounded-full"
        style={{
          boxShadow:
            "inset 0 1px 1.5px rgba(255,255,255,0.28), " +
            "inset 0 -2px 4px rgba(0,0,0,0.65), " +
            "inset 0 0 18px rgba(0,0,0,0.45)",
        }}
      />
    </div>
  );
}
