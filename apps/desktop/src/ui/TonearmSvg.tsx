import { useId } from "react";

interface TonearmSvgProps {
  playing: boolean;
  light?: boolean;
  className?: string;
}

export function TonearmSvg({ playing, light = false, className = "" }: TonearmSvgProps) {
  const uid = useId().replace(/:/g, "");
  const baseGrad = `ta-base-${uid}`;
  const ringGrad = `ta-ring-${uid}`;
  const rodGrad = `ta-rod-${uid}`;
  const headGrad = `ta-head-${uid}`;

  return (
    <svg
      width="116"
      height="168"
      viewBox="0 0 116 168"
      fill="none"
      aria-hidden="true"
      style={{ transformOrigin: "36px 36px" }}
      className={
        "pointer-events-none select-none drop-shadow-[0_12px_20px_rgba(0,0,0,0.45)] " +
        "transition-transform duration-700 [transition-timing-function:var(--ba-ease-s)] " +
        (playing ? "rotate-[10deg]" : "-rotate-[20deg]") +
        ` ${className}`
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
          <stop offset="0%" stopColor="#a1a1aa" />
          <stop offset="40%" stopColor="#fafafa" />
          <stop offset="75%" stopColor="#d4d4d8" />
          <stop offset="100%" stopColor="#71717a" />
        </linearGradient>
        <linearGradient id={headGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#3f3f46" />
          <stop offset="50%" stopColor="#27272a" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
      </defs>

      <rect x="30" y="9" width="12" height="16" rx="3" fill={`url(#${headGrad})`} stroke="#71717a" strokeWidth="0.9" />
      <line x1="36" y1="24" x2="36" y2="36" stroke={`url(#${rodGrad})`} strokeWidth="5.5" strokeLinecap="round" />

      <circle cx="36" cy="36" r="21" fill={`url(#${baseGrad})`} stroke={`url(#${ringGrad})`} strokeWidth="2" />
      <circle cx="36" cy="36" r="13.5" fill={light ? "#e4e4e7" : "#1f1f23"} stroke="#a1a1aa" strokeOpacity="0.45" />

      <path
        d="M36 36 L36 106 Q36 116 44 123 L60 137"
        stroke={`url(#${rodGrad})`}
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M35 38 L35 105 Q35 115 43 122 L59 136"
        stroke="#ffffff"
        strokeOpacity="0.65"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <circle cx="36" cy="36" r="6.5" fill={`url(#${rodGrad})`} stroke="#52525b" strokeWidth="1" />
      <circle cx="36" cy="36" r="2.2" fill="#27272a" />

      <g transform="translate(59 136) rotate(-42)">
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
        <line x1="8.5" y1="15" x2="14" y2="18" stroke="#e4e4e7" strokeWidth="1.8" strokeLinecap="round" />
      </g>
    </svg>
  );
}
