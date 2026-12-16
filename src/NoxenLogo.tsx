import { useId } from "react";

interface NoxenLogoProps {
  size?: number;
  variant?: "badge" | "mark";
  className?: string;
  title?: string;
  animated?: boolean;
}

export default function NoxenLogo({
  size = 28,
  variant = "badge",
  className = "",
  title = "NOXEN",
  animated = false
}: NoxenLogoProps) {
  const uid = useId().replace(/:/g, "");
  const isBadge = variant === "badge";
  const idBg = `nx-bg-${uid}`;
  const idEdge = `nx-edge-${uid}`;
  const idGlow = `nx-glow-${uid}`;
  const idHi = `nx-hi-${uid}`;
  const idRing = `nx-ring-${uid}`;
  const idStroke = `nx-stroke-${uid}`;
  const idBlur = `nx-blur-${uid}`;
  const glyph = "M 40 62 L 40 38 L 60 62 L 60 38";
  const ring = "M 71.21 28.79 A 30 30 0 1 1 50 20";
  const spark = "M 61.5 17.6 L 62.6 21.2 L 66.2 22.3 L 62.6 23.4 L 61.5 27 L 60.4 23.4 L 56.8 22.3 L 60.4 21.2 Z";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`nx-logo-svg ${animated ? "nx-logo-anim" : ""} ${className}`}
      role="img"
      aria-label={title}
    >
      <title>{title}</title>
      <defs>
        <linearGradient id={idBg} x1="50" y1="0" x2="50" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#15152b" />
          <stop offset="1" stopColor="#07070d" />
        </linearGradient>
        <linearGradient id={idEdge} x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#c4b5fd" stopOpacity="0.5" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.05" />
          <stop offset="1" stopColor="#4c82ff" stopOpacity="0.55" />
        </linearGradient>
        <radialGradient id={idGlow} cx="50" cy="106" r="64" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6d5cff" stopOpacity="0.4" />
          <stop offset="1" stopColor="#4c82ff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={idHi} cx="24" cy="8" r="52" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.09" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={idRing} x1="20" y1="20" x2="80" y2="80" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#c4b5fd" />
          <stop offset="1" stopColor="#4c82ff" />
        </linearGradient>
        <linearGradient id={idStroke} x1="40" y1="38" x2="60" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f5f3ff" />
          <stop offset="0.5" stopColor="#c4b5fd" />
          <stop offset="1" stopColor="#7aa2ff" />
        </linearGradient>
        <filter id={idBlur} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.6" />
        </filter>
      </defs>

      {isBadge && (
        <>
          <rect x="4" y="4" width="92" height="92" rx="26" fill={`url(#${idBg})`} />
          <rect x="4" y="4" width="92" height="92" rx="26" fill={`url(#${idGlow})`} />
          <rect x="4" y="4" width="92" height="92" rx="26" fill={`url(#${idHi})`} />
          <rect x="4.75" y="4.75" width="90.5" height="90.5" rx="25.25" stroke={`url(#${idEdge})`} strokeWidth="1.5" />
        </>
      )}

      <circle cx="50" cy="50" r="24" stroke="#c4b5fd" strokeOpacity="0.12" strokeWidth="0.9" />

      <g className="nx-logo-glyph">
        <path
          d={ring}
          pathLength={100}
          stroke={`url(#${idRing})`}
          strokeWidth="2.2"
          strokeLinecap="round"
          className="nx-logo-ring"
        />
        <path
          d={glyph}
          pathLength={100}
          stroke="#7c6bff"
          strokeOpacity="0.7"
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter={`url(#${idBlur})`}
          className="nx-logo-glow-path"
        />
        <path
          d={glyph}
          pathLength={100}
          stroke={`url(#${idStroke})`}
          strokeWidth="4.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="nx-logo-main-path"
        />
        <path d={spark} fill="#ffffff" className="nx-logo-spark" />
      </g>
    </svg>
  );
}
