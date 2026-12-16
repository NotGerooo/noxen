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
  const idStroke = `nx-stroke-${uid}`;
  const idBlur = `nx-blur-${uid}`;
  const glyph = "M 31 69 L 31 31 L 69 69 L 69 31";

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
          <stop offset="0" stopColor="#16161d" />
          <stop offset="1" stopColor="#09090c" />
        </linearGradient>
        <linearGradient id={idEdge} x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.26" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.05" />
          <stop offset="1" stopColor="#ef4444" stopOpacity="0.45" />
        </linearGradient>
        <radialGradient id={idGlow} cx="50" cy="104" r="62" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ef4444" stopOpacity="0.38" />
          <stop offset="1" stopColor="#ef4444" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={idStroke} x1="30" y1="30" x2="70" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" stopColor="#ffffff" />
          <stop offset="1" stopColor="#f87171" />
        </linearGradient>
        <filter id={idBlur} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
      </defs>

      {isBadge && (
        <>
          <rect x="4" y="4" width="92" height="92" rx="26" fill={`url(#${idBg})`} />
          <rect x="4" y="4" width="92" height="92" rx="26" fill={`url(#${idGlow})`} />
          <rect x="4.75" y="4.75" width="90.5" height="90.5" rx="25.25" stroke={`url(#${idEdge})`} strokeWidth="1.5" />
        </>
      )}

      <g className="nx-logo-glyph">
        <path
          d={glyph}
          pathLength={100}
          stroke="#ef4444"
          strokeOpacity="0.55"
          strokeWidth="13"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter={`url(#${idBlur})`}
          className="nx-logo-glow-path"
        />
        <path
          d={glyph}
          pathLength={100}
          stroke={`url(#${idStroke})`}
          strokeWidth="9"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="nx-logo-main-path"
        />
        <circle cx="79" cy="21" r="3.4" fill="#ef4444" className="nx-logo-spark" />
        <circle cx="79" cy="21" r="1.4" fill="#ffffff" className="nx-logo-spark" />
      </g>
    </svg>
  );
}
