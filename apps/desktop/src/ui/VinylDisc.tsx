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
    opacity: isGap ? 0.92 : Number((0.02 + wave * 0.038).toFixed(3)),
    width: isGap ? 1.15 : Number((0.34 + wave * 0.14).toFixed(2)),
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
        `relative rounded-full bg-white/[0.03] p-[5px] shadow-[0_26px_68px_rgba(0,0,0,0.86)] ` +
        `ring-1 ring-white/[0.08] ${sizePx ? "" : sizeClassName}`
      }
      style={dimensionStyle}
    >
      <div className="relative h-full w-full overflow-hidden rounded-full bg-[#040405]">
        <div
          className="vinyl-spin relative flex h-full w-full items-center justify-center rounded-full"
          style={{
            animationPlayState: spinning ? "running" : "paused",
            background:
              "radial-gradient(circle at center, #030304 0%, #09090b 48%, #050506 74%, #0b0b0e 94%, #030304 100%)",
          }}
        >
          <div
            className="pointer-events-none absolute inset-0 rounded-full opacity-16"
            style={{
              background:
                "conic-gradient(from 0deg, " +
                "rgba(255,255,255,0.00) 0deg, rgba(255,255,255,0.06) 28deg, " +
                "rgba(0,0,0,0.35) 72deg, rgba(255,255,255,0.04) 118deg, " +
                "rgba(0,0,0,0.30) 168deg, rgba(255,255,255,0.07) 212deg, " +
                "rgba(0,0,0,0.35) 262deg, rgba(255,255,255,0.05) 312deg, " +
                "rgba(255,255,255,0.00) 360deg)",
            }}
          />

          <svg
            viewBox="0 0 200 200"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <circle cx="100" cy="100" r="97.2" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="0.7" />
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
              "rgba(255,255,255,0.02) 18deg, " +
              "rgba(255,255,255,0.10) 35deg, " +
              "rgba(255,255,255,0.16) 44deg, " +
              "rgba(255,255,255,0.07) 55deg, " +
              "rgba(255,255,255,0.00) 70deg, " +
              "rgba(255,255,255,0.00) 180deg, " +
              "rgba(255,255,255,0.02) 198deg, " +
              "rgba(255,255,255,0.09) 215deg, " +
              "rgba(255,255,255,0.14) 224deg, " +
              "rgba(255,255,255,0.06) 235deg, " +
              "rgba(255,255,255,0.00) 250deg, " +
              "rgba(255,255,255,0.00) 360deg)",
          }}
        />

        <div
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            boxShadow:
              "inset 0 1px 1px rgba(255,255,255,0.12), " +
              "inset 0 -1.5px 3px rgba(0,0,0,0.9)",
          }}
        />
      </div>
    </div>
  );
}
