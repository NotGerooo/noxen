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

      {/* Contenedor negro OLED con esquinas suaves y bisel de cristal */}
      {isBadge && (
        <>
          <rect
            x="4"
            y="4"
            width="92"
            height="92"
            rx="24"
            fill="#030407"
            stroke="rgba(255, 255, 255, 0.12)"
            strokeWidth="1.8"
            className="nx-logo-bg"
          />
          <rect
            x="5.5"
            y="5.5"
            width="89"
            height="89"
            rx="22.5"
            fill="none"
            stroke="rgba(255, 255, 255, 0.04)"
            strokeWidth="1"
          />
        </>
      )}

      {/* Isotipo N más bajito y con curvas interiores más pronunciadas */}
      <g className="nx-logo-glyph">
        {/* Halo de resplandor difuso */}
        <path
          d="M 36 66
             C 44 54, 46 42, 48 34
             C 52 42, 54 56, 58 64
             C 63 56, 65 42, 72 34"
          fill="none"
          stroke="rgba(255, 255, 255, 0.22)"
          strokeWidth="13"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="nx-logo-glow-path"
        />

        {/* Trazo blanco principal nítido */}
        <path
          d="M 36 66
             C 44 54, 46 42, 48 34
             C 52 42, 54 56, 58 64
             C 63 56, 65 42, 72 34"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="10"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="nx-logo-main-path"
        />
      </g>
    </svg>
  );
}