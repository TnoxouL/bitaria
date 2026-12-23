import { useEffect, useState } from "react";
import { Disc3 } from "lucide-react";
import { extractCoverVinylPalette, type CoverVinylPalette } from "../plugins/monet";
import { useLyricSettings, type VinylColorStyle } from "../utils/lyricSettingsStore";

interface VinylDiscProps {
  coverUrl: string | null;
  title?: string;
  spinning: boolean;
  sizeClassName?: string;
  sizePx?: number;
  labelPct?: string;
  ringAccentClassName?: string;
  showSpindleHole?: boolean;
  overrideStyle?: VinylColorStyle;
  overrideIntensity?: number;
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

const SPLATTER_DOTS = Array.from({ length: 34 }, (_, idx) => {
  const angle = (idx * 137.508 * Math.PI) / 180;
  const radius = 50 + ((idx * 19) % 44);
  const cx = 100 + Math.cos(angle) * radius;
  const cy = 100 + Math.sin(angle) * radius;
  const rx = 2.4 + ((idx * 7) % 9) * 0.85;
  const ry = rx * (0.45 + ((idx * 3) % 5) * 0.14);
  const rot = Math.round((angle * 180) / Math.PI);
  const slot = idx % 4;
  return {
    key: idx,
    cx: Number(cx.toFixed(1)),
    cy: Number(cy.toFixed(1)),
    rx: Number(rx.toFixed(1)),
    ry: Number(ry.toFixed(1)),
    rot,
    slot,
    opacity: Number((0.46 + ((idx * 11) % 5) * 0.1).toFixed(2)),
  };
});

const MARBLE_SPARKLES = Array.from({ length: 24 }, (_, idx) => {
  const angle = (idx * 151.3 * Math.PI) / 180;
  const radius = 24 + ((idx * 17) % 23);
  const left = 50 + Math.cos(angle) * radius;
  const top = 50 + Math.sin(angle) * radius;
  const size = idx % 3 === 0 ? 2.6 : 1.6;
  return {
    key: idx,
    left: `${left.toFixed(1)}%`,
    top: `${top.toFixed(1)}%`,
    size: `${size}px`,
    opacity: idx % 2 === 0 ? 0.65 : 0.35,
  };
});

const FALLBACK_PALETTE: CoverVinylPalette = {
  primary: "hsl(340 72% 58%)",
  secondary: "hsl(28 76% 58%)",
  accent: "hsl(320 92% 76%)",
  deep: "hsl(335 28% 14%)",
};

function VinylColorOverlay({
  style,
  intensity,
  palette,
  coverUrl,
}: {
  style: VinylColorStyle;
  intensity: number;
  palette: CoverVinylPalette;
  coverUrl: string | null;
}) {
  if (style === "classic") return null;

  if (style === "gradient") {
    return (
      <div
        className="pointer-events-none absolute inset-0 rounded-full"
        style={{
          opacity: intensity,
          background:
            `radial-gradient(circle at 72% 24%, ${palette.accent} 0%, transparent 56%), ` +
            `linear-gradient(142deg, ${palette.accent} 0%, ${palette.primary} 38%, ` +
            `${palette.secondary} 68%, ${palette.deep} 98%)`,
        }}
      />
    );
  }

  if (style === "marble") {
    return (
      <div className="pointer-events-none absolute inset-0 rounded-full" style={{ opacity: intensity }}>
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background:
              `radial-gradient(ellipse 68% 48% at 28% 26%, ${palette.accent} 0%, transparent 66%), ` +
              `radial-gradient(ellipse 64% 52% at 76% 32%, ${palette.primary} 0%, transparent 64%), ` +
              `radial-gradient(ellipse 72% 56% at 64% 78%, ${palette.secondary} 0%, transparent 68%), ` +
              `radial-gradient(ellipse 58% 60% at 24% 74%, ${palette.primary} 0%, transparent 65%), ` +
              `linear-gradient(135deg, ${palette.deep} 0%, ${palette.primary} 55%, ${palette.deep} 100%)`,
          }}
        />
        <div
          className="absolute inset-0 rounded-full mix-blend-overlay opacity-55"
          style={{
            background:
              `conic-gradient(from 40deg, transparent 0deg, rgba(255,255,255,0.35) 55deg, ` +
              `transparent 120deg, rgba(0,0,0,0.4) 185deg, rgba(255,255,255,0.3) 250deg, ` +
              `transparent 320deg, transparent 360deg)`,
          }}
        />
        {MARBLE_SPARKLES.map((sp) => (
          <span
            key={sp.key}
            className="absolute rounded-full bg-white"
            style={{
              left: sp.left,
              top: sp.top,
              width: sp.size,
              height: sp.size,
              opacity: sp.opacity,
              boxShadow: "0 0 6px rgba(255,255,255,0.8)",
            }}
          />
        ))}
      </div>
    );
  }

  if (style === "blur") {
    return (
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
        style={{ opacity: intensity }}
      >
        {coverUrl ? (
          <img
            src={coverUrl}
            alt=""
            className="h-full w-full scale-[1.42] object-cover blur-[18px] saturate-[1.45] contrast-[1.08]"
          />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background:
                `radial-gradient(circle at 30% 30%, ${palette.accent} 0%, ` +
                `${palette.primary} 50%, ${palette.deep} 100%)`,
            }}
          />
        )}
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background:
              "radial-gradient(circle at center, rgba(0,0,0,0.12) 0%, " +
              "rgba(0,0,0,0.06) 56%, rgba(0,0,0,0.38) 100%)",
          }}
        />
      </div>
    );
  }

  if (style === "splatter") {
    return (
      <div className="pointer-events-none absolute inset-0 rounded-full" style={{ opacity: intensity }}>
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background:
              `radial-gradient(circle at 50% 50%, ${palette.deep} 0%, ` +
              `${palette.primary} 62%, ${palette.deep} 100%)`,
          }}
        />
        <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full" aria-hidden="true">
          {SPLATTER_DOTS.map((d) => {
            const fill =
              d.slot === 0
                ? palette.accent
                : d.slot === 1
                  ? palette.secondary
                  : d.slot === 2
                    ? palette.primary
                    : "rgba(255,255,255,0.72)";
            return (
              <ellipse
                key={d.key}
                cx={d.cx}
                cy={d.cy}
                rx={d.rx}
                ry={d.ry}
                fill={fill}
                fillOpacity={d.opacity}
                transform={`rotate(${d.rot} ${d.cx} ${d.cy})`}
              />
            );
          })}
        </svg>
      </div>
    );
  }

  if (style === "swirl") {
    return (
      <div className="pointer-events-none absolute inset-0 rounded-full" style={{ opacity: intensity }}>
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background:
              `conic-gradient(from 0deg, ` +
              `${palette.primary} 0deg, ${palette.accent} 55deg, ` +
              `${palette.secondary} 120deg, ${palette.deep} 180deg, ` +
              `${palette.primary} 235deg, ${palette.accent} 300deg, ${palette.primary} 360deg)`,
          }}
        />
        <div
          className="absolute inset-0 rounded-full mix-blend-soft-light"
          style={{
            background:
              `radial-gradient(circle at center, rgba(255,255,255,0.22) 20%, ` +
              `transparent 58%, rgba(0,0,0,0.45) 100%)`,
          }}
        />
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 rounded-full" style={{ opacity: intensity }}>
      <div
        className="absolute inset-0 rounded-full"
        style={{
          background:
            `radial-gradient(circle at 32% 28%, ${palette.accent} 0%, ` +
            `${palette.primary} 48%, ${palette.deep} 100%)`,
        }}
      />
      <div
        className="absolute inset-0 rounded-full mix-blend-screen opacity-55"
        style={{
          background:
            "conic-gradient(from 25deg, " +
            "rgba(255,110,199,0.55) 0deg, rgba(120,180,255,0.55) 60deg, " +
            "rgba(120,255,214,0.5) 120deg, rgba(255,232,128,0.52) 180deg, " +
            "rgba(192,132,252,0.55) 240deg, rgba(255,110,199,0.55) 360deg)",
        }}
      />
    </div>
  );
}

export function VinylDisc({
  coverUrl,
  title = "",
  spinning,
  sizeClassName = "h-[284px] w-[284px]",
  sizePx,
  labelPct = "38%",
  ringAccentClassName = "ring-black/80",
  showSpindleHole = true,
  overrideStyle,
  overrideIntensity,
}: VinylDiscProps) {
  const lyricSettings = useLyricSettings();
  const vinylStyle = overrideStyle ?? lyricSettings.vinylStyle;
  const vinylIntensity = overrideIntensity ?? lyricSettings.vinylIntensity;
  const [palette, setPalette] = useState<CoverVinylPalette>(FALLBACK_PALETTE);

  useEffect(() => {
    if (vinylStyle === "classic") return undefined;
    let alive = true;
    void extractCoverVinylPalette(coverUrl).then((next) => {
      if (alive) setPalette(next);
    });
    return () => {
      alive = false;
    };
  }, [coverUrl, vinylStyle]);

  const isColored = vinylStyle !== "classic";
  const dimensionStyle = sizePx ? { width: sizePx, height: sizePx } : undefined;

  return (
    <div
      className={
        `relative rounded-full bg-white/[0.03] p-[5px] shadow-[0_26px_68px_rgba(0,0,0,0.86)] ` +
        `ring-1 ${isColored ? "ring-white/25" : "ring-white/[0.08]"} ${sizePx ? "" : sizeClassName}`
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
          <VinylColorOverlay
            style={vinylStyle}
            intensity={vinylIntensity}
            palette={palette}
            coverUrl={coverUrl}
          />

          <div
            className={`pointer-events-none absolute inset-0 rounded-full ${
              isColored ? "opacity-24" : "opacity-16"
            }`}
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
            <circle
              cx="100"
              cy="100"
              r="97.2"
              fill="none"
              stroke={isColored ? "rgba(255,255,255,0.32)" : "rgba(255,255,255,0.07)"}
              strokeWidth="0.75"
            />
            <circle
              cx="100"
              cy="100"
              r="95.5"
              fill="none"
              stroke={isColored ? "rgba(0,0,0,0.36)" : "rgba(0,0,0,0.9)"}
              strokeWidth="1.2"
            />

            {GROOVE_RINGS.map((ring) => (
              <circle
                key={ring.r}
                cx="100"
                cy="100"
                r={ring.r}
                fill="none"
                stroke={ring.isGap ? (isColored ? "rgba(0,0,0,0.42)" : "#030304") : "#ffffff"}
                strokeOpacity={
                  ring.isGap ? (isColored ? 0.62 : ring.opacity) : isColored ? ring.opacity * 2.4 : ring.opacity
                }
                strokeWidth={ring.width}
              />
            ))}

            <circle
              cx="100"
              cy="100"
              r="44.2"
              fill="none"
              stroke={isColored ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.10)"}
              strokeWidth="0.6"
            />
          </svg>

          <div
            className={
              `relative z-10 flex items-center justify-center overflow-hidden rounded-full ` +
              `bg-stone-900 ${
                isColored ? "shadow-[0_0_0_3px_rgba(255,255,255,0.28)]" : "shadow-[0_0_0_4px_rgba(6,6,8,0.95)]"
              } ring-1 ${ringAccentClassName}`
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
            background: isColored
              ? "conic-gradient(from 18deg, " +
                "rgba(255,255,255,0.00) 0deg, " +
                "rgba(255,255,255,0.05) 18deg, " +
                "rgba(255,255,255,0.22) 34deg, " +
                "rgba(255,255,255,0.36) 44deg, " +
                "rgba(255,255,255,0.14) 56deg, " +
                "rgba(255,255,255,0.00) 72deg, " +
                "rgba(255,255,255,0.00) 180deg, " +
                "rgba(255,255,255,0.04) 198deg, " +
                "rgba(255,255,255,0.18) 215deg, " +
                "rgba(255,255,255,0.28) 224deg, " +
                "rgba(255,255,255,0.10) 236deg, " +
                "rgba(255,255,255,0.00) 252deg, " +
                "rgba(255,255,255,0.00) 360deg)"
              : "conic-gradient(from 18deg, " +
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
            boxShadow: isColored
              ? "inset 0 1px 2px rgba(255,255,255,0.42), inset 0 -2px 4px rgba(0,0,0,0.45)"
              : "inset 0 1px 1px rgba(255,255,255,0.12), inset 0 -1.5px 3px rgba(0,0,0,0.9)",
          }}
        />
      </div>
    </div>
  );
}
