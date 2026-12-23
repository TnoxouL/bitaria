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

const TRACK_GAP_RADII = new Set([61, 74, 86]);

const GROOVE_RINGS = Array.from({ length: 48 }, (_, idx) => {
  const r = 46 + idx * 1.02;
  const isGap = TRACK_GAP_RADII.has(Math.round(r));
  const wave = Math.sin(idx * 0.72) * 0.5 + 0.5;
  return {
    r: Number(r.toFixed(2)),
    isGap,
    opacity: isGap ? 0.85 : Number((0.045 + wave * 0.085).toFixed(3)),
    width: isGap ? 1.15 : Number((0.36 + wave * 0.16).toFixed(2)),
  };
});

export function VinylDisc({
  coverUrl,
  title = "",
  spinning,
  sizeClassName = "h-[284px] w-[284px]",
  sizePx,
  labelPct = "38%",
  ringAccentClassName = "ring-black/80",
  showSpindleHole = true,
}: VinylDiscProps) {
  const dimensionStyle = sizePx ? { width: sizePx, height: sizePx } : undefined;

  return (
    <div
      className={
        `relative rounded-full bg-white/[0.07] p-[5px] shadow-[0_26px_68px_rgba(0,0,0,0.8)] ` +
        `ring-1 ring-white/[0.12] ${sizePx ? "" : sizeClassName}`
      }
      style={dimensionStyle}
    >
      <div className="relative h-full w-full overflow-hidden rounded-full bg-[#09090b]">
        <div
          className={
            "vinyl-spin relative flex h-full w-full items-center justify-center rounded-full " +
            (spinning ? "" : "[animation-play-state:paused]")
          }
          style={{
            background:
              "radial-gradient(circle at center, #050507 0%, #111114 48%, #0a0a0c 74%, #151519 94%, #060608 100%)",
          }}
        >
          <div
            className="pointer-events-none absolute inset-0 rounded-full opacity-35"
            style={{
              background:
                "conic-gradient(from 0deg, " +
                "rgba(255,255,255,0.00) 0deg, rgba(255,255,255,0.09) 28deg, " +
                "rgba(0,0,0,0.28) 72deg, rgba(255,255,255,0.06) 118deg, " +
                "rgba(0,0,0,0.22) 168deg, rgba(255,255,255,0.10) 212deg, " +
                "rgba(0,0,0,0.28) 262deg, rgba(255,255,255,0.07) 312deg, " +
                "rgba(255,255,255,0.00) 360deg)",
            }}
          />

          <svg
            viewBox="0 0 200 200"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <circle cx="100" cy="100" r="97.2" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="0.8" />
            <circle cx="100" cy="100" r="95.5" fill="none" stroke="rgba(0,0,0,0.9)" strokeWidth="1.2" />

            {GROOVE_RINGS.map((ring) => (
              <circle
                key={ring.r}
                cx="100"
                cy="100"
                r={ring.r}
                fill="none"
                stroke={ring.isGap ? "#030304" : "#ffffff"}
                strokeOpacity={ring.opacity}
                strokeWidth={ring.width}
              />
            ))}

            <circle cx="100" cy="100" r="44.2" fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="0.6" />
          </svg>

          <div
            className={
              `relative z-10 flex items-center justify-center overflow-hidden rounded-full ` +
              `bg-stone-900 shadow-[0_0_0_4px_rgba(6,6,8,0.95)] ring-1 ${ringAccentClassName}`
            }
            style={{ width: labelPct, height: labelPct }}
          >
            {coverUrl ? (
              <img src={coverUrl} alt={title} className="h-full w-full object-cover" />
            ) : (
              <Disc3 className="h-10 w-10 text-zinc-500" />
            )}
            <div
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.16), inset 0 4px 12px rgba(0,0,0,0.38)",
              }}
            />
            {showSpindleHole && (
              <div
                className={
                  "pointer-events-none absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 " +
                  "-translate-y-1/2 rounded-full bg-[#09090b] ring-2 ring-zinc-300/75"
                }
              />
            )}
          </div>
        </div>

        <div
          className="pointer-events-none absolute inset-0 rounded-full mix-blend-screen"
          style={{
            background:
              "conic-gradient(from 18deg, " +
              "rgba(255,255,255,0.00) 0deg, " +
              "rgba(255,255,255,0.04) 16deg, " +
              "rgba(255,255,255,0.22) 34deg, " +
              "rgba(255,255,255,0.34) 44deg, " +
              "rgba(255,255,255,0.16) 56deg, " +
              "rgba(255,255,255,0.00) 76deg, " +
              "rgba(255,255,255,0.00) 180deg, " +
              "rgba(255,255,255,0.04) 196deg, " +
              "rgba(255,255,255,0.20) 214deg, " +
              "rgba(255,255,255,0.30) 224deg, " +
              "rgba(255,255,255,0.14) 236deg, " +
              "rgba(255,255,255,0.00) 256deg, " +
              "rgba(255,255,255,0.00) 360deg)",
          }}
        />

        <div
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            boxShadow:
              "inset 0 1px 1.5px rgba(255,255,255,0.24), " +
              "inset 0 -1.5px 3px rgba(0,0,0,0.85)",
          }}
        />
      </div>
    </div>
  );
}
