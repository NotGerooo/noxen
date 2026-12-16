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
  const isBadge = variant === "badge";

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

      {isBadge && (
        <>
          <rect x="4" y="4" width="92" height="92" rx="24" fill="#0c0c14" />
          <rect x="4.5" y="4.5" width="91" height="91" rx="23.5" stroke="rgba(236, 232, 255, 0.1)" />
        </>
      )}

      <g className="nx-lg">
        <polygon className="nx-lg-d" points="22,26 38,26 78,74 62,74" fill="#7c5cff" />
        <rect className="nx-lg-a" x="22" y="26" width="16" height="60" fill="#ece8ff" />
        <rect className="nx-lg-b" x="62" y="14" width="16" height="60" fill="#4c82ff" />
        <rect className="nx-lg-p" x="62" y="80" width="16" height="6" fill="#ece8ff" />
      </g>
    </svg>
  );
}
