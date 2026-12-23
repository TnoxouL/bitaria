import { useId } from "react";

interface TonearmSvgProps {
  playing: boolean;
  progressRatio?: number;
  light?: boolean;
  className?: string;
}

export function TonearmSvg({
  playing,
  progressRatio = 0,
  light = false,
  className = "",
}: TonearmSvgProps) {
  const uid = useId().replace(/:/g, "");
  const baseGrad = `ta-base-${uid}`;
  const ringGrad = `ta-ring-${uid}`;
  const rodGrad = `ta-rod-${uid}`;
  const headGrad = `ta-head-${uid}`;

  const clamped = Math.min(1, Math.max(0, Number.isFinite(progressRatio) ? progressRatio : 0));
  const angleDeg = playing ? -3 + clamped * 19 : -17;

  return (
    <svg
      width="136"
      height="270"
      viewBox="0 0 136 270"
      fill="none"
      aria-hidden="true"
      style={{
        transformOrigin: "94px 36px",
        transform: `rotate(${angleDeg.toFixed(2)}deg)`,
      }}
      className={
        "pointer-events-none select-none drop-shadow-[0_14px_22px_rgba(0,0,0,0.48)] " +
        "transition-transform duration-700 [transition-timing-function:var(--ba-ease-s)] " +
        className
      }
    >
      <defs>
        <radialGradient id={baseGrad} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor={light ? "#f4f4f5" : "#52525b"} />
          <stop offset="55%" stopColor={light ? "#d4d4d8" : "#27272a"} />
          <stop offset="100%" stopColor={light ? "#a1a1aa" : "#18181b"} />
        </radialGradient>
        <linearGradient id={ringGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="50%" stopColor="#a1a1aa" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#27272a" stopOpacity="0.85" />
        </linearGradient>
        <linearGradient id={rodGrad} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#71717a" />
          <stop offset="35%" stopColor="#fafafa" />
          <stop offset="70%" stopColor="#d4d4d8" />
          <stop offset="100%" stopColor="#52525b" />
        </linearGradient>
        <linearGradient id={headGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#3f3f46" />
          <stop offset="50%" stopColor="#27272a" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
      </defs>

      <rect
        x="88"
        y="6"
        width="12"
        height="18"
        rx="3"
        fill={`url(#${headGrad})`}
        stroke="#71717a"
        strokeWidth="0.9"
      />
      <line
        x1="94"
        y1="24"
        x2="94"
        y2="36"
        stroke={`url(#${rodGrad})`}
        strokeWidth="5.5"
        strokeLinecap="round"
      />

      <circle cx="94" cy="36" r="21" fill={`url(#${baseGrad})`} stroke={`url(#${ringGrad})`} strokeWidth="2" />
      <circle cx="94" cy="36" r="13.5" fill={light ? "#e4e4e7" : "#1f1f23"} stroke="#a1a1aa" strokeOpacity="0.45" />

      <path
        d="M94 36 L94 182 Q94 202 80 218 L66 234"
        stroke={`url(#${rodGrad})`}
        strokeWidth="5.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M93 38 L93 181 Q93 201 79 217 L65 233"
        stroke="#ffffff"
        strokeOpacity="0.65"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <circle cx="94" cy="36" r="6.5" fill={`url(#${rodGrad})`} stroke="#52525b" strokeWidth="1" />
      <circle cx="94" cy="36" r="2.2" fill="#27272a" />

      <g transform="translate(66 234) rotate(36)">
        <rect
          x="-8.5"
          y="-4"
          width="17"
          height="28"
          rx="4"
          fill={`url(#${headGrad})`}
          stroke="#a1a1aa"
          strokeOpacity="0.65"
          strokeWidth="1.2"
        />
        <rect x="-4.5" y="1" width="9" height="10" rx="1.8" fill="#52525b" fillOpacity="0.55" />
        <circle cx="0" cy="18.5" r="2.1" fill="#fbbf24" />
      </g>
    </svg>
  );
}
