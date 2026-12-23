import { useId } from "react";

interface BitAriaLogoProps {
  className?: string;
}

export function BitAriaLogo({ className = "h-5 w-5" }: BitAriaLogoProps) {
  const uid = useId().replace(/:/g, "");
  const bgId = `ba-bg-${uid}`;
  const ringId = `ba-ring-${uid}`;
  const waveId = `ba-wave-${uid}`;

  return (
    <svg viewBox="0 0 256 256" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="24" y1="16" x2="232" y2="240" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#172033" />
          <stop offset="55%" stopColor="#0b101b" />
          <stop offset="100%" stopColor="#05070c" />
        </linearGradient>
        <linearGradient id={ringId} x1="48" y1="48" x2="208" y2="208" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="55%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <linearGradient id={waveId} x1="116" y1="68" x2="204" y2="188" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7dd3fc" />
          <stop offset="55%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#fbbf24" />
        </linearGradient>
      </defs>
      <rect
        x="12"
        y="12"
        width="232"
        height="232"
        rx="56"
        fill={`url(#${bgId})`}
        stroke={`url(#${ringId})`}
        strokeOpacity="0.4"
        strokeWidth="4"
      />
      <circle cx="122" cy="128" r="74" fill="#0d1320" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="3" />
      <circle cx="122" cy="128" r="54" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="2" />
      <path
        d="M122 54 A74 74 0 0 1 196 128 A74 74 0 0 1 122 202"
        stroke={`url(#${ringId})`}
        strokeWidth="10"
        strokeLinecap="round"
      />
      <path d="M168 86 A56 56 0 0 1 168 170" stroke={`url(#${waveId})`} strokeWidth="8.5" strokeLinecap="round" />
      <circle cx="122" cy="128" r="24" fill={`url(#${ringId})`} />
      <circle cx="122" cy="128" r="10.5" fill="#090d16" />
      <circle cx="122" cy="128" r="4.5" fill="#f8fafc" />
    </svg>
  );
}
