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
  const metalGrad = `ta-metal-${uid}`;
  const tubeGrad = `ta-tube-${uid}`;
  const weightGrad = `ta-weight-${uid}`;
  const headGrad = `ta-head-${uid}`;

  const clamped = Math.min(1, Math.max(0, Number.isFinite(progressRatio) ? progressRatio : 0));
  const angleDeg = playing ? 7.9 + clamped * 18.7 : -1.5;

  return (
    <svg
      width="156"
      height="296"
      viewBox="0 0 156 296"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none select-none overflow-visible ${className}`}
    >
      <defs>
        <radialGradient id={baseGrad} cx="35%" cy="30%" r="72%">
          <stop offset="0%" stopColor={light ? "#f4f4f5" : "#44444a"} />
          <stop offset="58%" stopColor={light ? "#d4d4d8" : "#222226"} />
          <stop offset="100%" stopColor={light ? "#a1a1aa" : "#101012"} />
        </radialGradient>
        <linearGradient id={ringGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.8" />
          <stop offset="50%" stopColor="#a1a1aa" stopOpacity="0.38" />
          <stop offset="100%" stopColor="#18181b" stopOpacity="0.9" />
        </linearGradient>
        <linearGradient id={metalGrad} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#52525b" />
          <stop offset="32%" stopColor="#e4e4e7" />
          <stop offset="68%" stopColor="#a1a1aa" />
          <stop offset="100%" stopColor="#27272a" />
        </linearGradient>
        <linearGradient id={tubeGrad} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#71717a" />
          <stop offset="38%" stopColor="#fafafa" />
          <stop offset="72%" stopColor="#d4d4d8" />
          <stop offset="100%" stopColor="#52525b" />
        </linearGradient>
        <linearGradient id={weightGrad} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#18181b" />
          <stop offset="30%" stopColor="#52525b" />
          <stop offset="55%" stopColor="#a1a1aa" />
          <stop offset="80%" stopColor="#27272a" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
        <linearGradient id={headGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#3f3f46" />
          <stop offset="52%" stopColor="#1f1f23" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
      </defs>

      <g
        className={
          light
            ? "drop-shadow-[0_4px_8px_rgba(0,0,0,0.14)]"
            : "drop-shadow-[0_8px_14px_rgba(0,0,0,0.34)]"
        }
      >
        <circle cx="92" cy="54" r="27" fill={`url(#${baseGrad})`} stroke={`url(#${ringGrad})`} strokeWidth="1.6" />
        <circle
          cx="92"
          cy="54"
          r="21.5"
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="0.9"
          strokeDasharray="2 3"
        />
        <circle cx="92" cy="54" r="17" fill={light ? "#e4e4e7" : "#18181b"} stroke="#71717a" strokeWidth="1" />

        <circle cx="121" cy="70" r="6.5" fill={`url(#${baseGrad})`} stroke="#71717a" strokeWidth="0.9" />
        <circle cx="121" cy="70" r="2.6" fill="#a1a1aa" />
        <line x1="121" y1="65.5" x2="121" y2="68" stroke="#fafafa" strokeWidth="1" strokeLinecap="round" />

        <g transform="translate(107 146)">
          <rect x="-5" y="-5" width="12" height="10" rx="2.5" fill="#18181b" stroke="#52525b" strokeWidth="0.9" />
          <path d="M-3 -2 L3 -2 L3 2 L-3 2" stroke="#a1a1aa" strokeWidth="1.1" strokeLinecap="round" />
        </g>
      </g>

      <g
        style={{
          transformOrigin: "92px 54px",
          transform: `rotate(${angleDeg.toFixed(2)}deg)`,
        }}
        className={
          (light
            ? "drop-shadow-[0_5px_10px_rgba(0,0,0,0.15)] "
            : "drop-shadow-[0_8px_14px_rgba(0,0,0,0.36)] ") +
          "transition-transform duration-700 [transition-timing-function:var(--ba-ease-s)]"
        }
      >
        <line x1="92" y1="12" x2="92" y2="54" stroke={`url(#${tubeGrad})`} strokeWidth="4.6" strokeLinecap="round" />
        <rect
          x="82.5"
          y="14"
          width="19"
          height="21"
          rx="3"
          fill={`url(#${weightGrad})`}
          stroke="#71717a"
          strokeWidth="0.8"
        />
        <rect x="82.5" y="29" width="19" height="4.2" rx="1" fill={`url(#${metalGrad})`} />
        <line x1="85" y1="31.1" x2="99" y2="31.1" stroke="#18181b" strokeWidth="0.7" strokeDasharray="1.5 2" />

        <path
          d="M 92 54 C 92 98, 107 122, 106 154 C 105 186, 102 208, 97 232"
          stroke={`url(#${tubeGrad})`}
          strokeWidth="4.4"
          strokeLinecap="round"
        />
        <path
          d="M 91.2 55 C 91.2 98, 106.2 122, 105.2 154 C 104.2 186, 101.2 208, 96.2 231"
          stroke="#ffffff"
          strokeOpacity="0.58"
          strokeWidth="1.1"
          strokeLinecap="round"
        />

        <rect
          x="77"
          y="49.5"
          width="30"
          height="9"
          rx="3.2"
          fill={`url(#${metalGrad})`}
          stroke="#27272a"
          strokeWidth="0.8"
        />
        <circle cx="92" cy="54" r="6.8" fill={`url(#${baseGrad})`} stroke={`url(#${ringGrad})`} strokeWidth="1.1" />
        <circle cx="92" cy="54" r="2.2" fill="#e4e4e7" />

        <g transform="translate(97 232) rotate(22)">
          <rect
            x="-4.2"
            y="-3"
            width="8.4"
            height="7"
            rx="1.5"
            fill={`url(#${metalGrad})`}
            stroke="#27272a"
            strokeWidth="0.7"
          />
          <path
            d="M -6.5 4 L 6.5 4 L 8.2 33 C 8.2 35.5, 6.2 37, 4 37 L -4 37 C -6.2 37, -8.2 35.5, -8.2 33 Z"
            fill={`url(#${headGrad})`}
            stroke="#a1a1aa"
            strokeOpacity="0.65"
            strokeWidth="1"
          />
          <circle cx="0" cy="14" r="2.2" fill="#09090b" stroke="#52525b" strokeWidth="0.7" />
          <circle cx="0" cy="22" r="2.2" fill="#09090b" stroke="#52525b" strokeWidth="0.7" />
          <circle cx="-3.6" cy="29.5" r="1.2" fill="#d4d4d8" />
          <circle cx="3.6" cy="29.5" r="1.2" fill="#d4d4d8" />
          <rect x="-3.5" y="36.5" width="7" height="4.2" rx="1.2" fill="#27272a" stroke="#71717a" strokeWidth="0.6" />
          <circle cx="0" cy="39.2" r="1.3" fill="#fbbf24" />
        </g>
      </g>
    </svg>
  );
}
