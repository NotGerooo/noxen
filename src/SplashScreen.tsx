type Props = {
  progress: number;
  status: string;
  exiting: boolean;
};

export default function SplashScreen({ progress, status, exiting }: Props) {
  const pct = Math.max(0, Math.min(100, Math.round(progress)));
  const isReady = pct >= 99 || exiting;

  return (
    <div
      className={`nx-splash ${exiting ? "exiting" : ""} ${isReady ? "ready" : ""}`}
      data-tauri-drag-region
      role="status"
      aria-live="polite"
    >
      <div className="nx-sp-container" data-tauri-drag-region>
        <div className="nx-sp-stage">
          <svg
            className="nx-sp-logo-svg"
            viewBox="0 0 880 300"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            role="img"
            aria-label="NOXEN LAUNCHER"
          >
            <defs>
              <linearGradient id="nx-sp-icon-grad" x1="60" y1="60" x2="240" y2="240" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#5b21b6" />
                <stop offset="50%" stopColor="#7c3aed" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
              <linearGradient id="nx-sp-word-grad" x1="300" y1="150" x2="810" y2="150" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#6d28d9" />
                <stop offset="50%" stopColor="#7c3aed" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
            </defs>

            {/* ÍCONO: Inicia en el centro (x=440) y se desliza a la izquierda */}
            <g className="nx-sp-icon-group">
              <rect
                className="nx-sp-icon-badge"
                x="60"
                y="60"
                width="180"
                height="180"
                rx="40"
                fill="url(#nx-sp-icon-grad)"
              />
              <polyline
                className="nx-sp-icon-n"
                points="120,200 120,100 180,200 180,100"
                fill="none"
                stroke="#ffffff"
                strokeWidth="19"
                strokeLinejoin="bevel"
                strokeLinecap="butt"
                pathLength="100"
              />
            </g>

            {/* PALABRA NOXEN: Emerge disparada a la derecha conforme el ícono viaja a la izquierda */}
            <g className="nx-sp-word-group" fill="none" stroke="url(#nx-sp-word-grad)" strokeWidth="20">
              {/* N1 */}
              <g className="nx-sp-letter-wrap nx-sp-wrap-n1">
                <polyline
                  className="nx-sp-letter"
                  points="310,200 310,100 370,200 370,100"
                  strokeLinejoin="bevel"
                  strokeLinecap="butt"
                  pathLength="100"
                />
              </g>
              {/* O */}
              <g className="nx-sp-letter-wrap nx-sp-wrap-o">
                <rect
                  className="nx-sp-letter"
                  x="421"
                  y="105"
                  width="60"
                  height="90"
                  rx="30"
                  pathLength="100"
                />
              </g>
              {/* X entrelazada */}
              <g className="nx-sp-letter-wrap nx-sp-wrap-x">
                <line
                  className="nx-sp-letter nx-sp-x-main"
                  x1="520"
                  y1="100"
                  x2="590"
                  y2="200"
                  strokeLinecap="butt"
                  pathLength="100"
                />
                <line
                  className="nx-sp-letter nx-sp-x-sub-a"
                  x1="590"
                  y1="100"
                  x2="572"
                  y2="126"
                  strokeLinecap="butt"
                  pathLength="100"
                />
                <line
                  className="nx-sp-letter nx-sp-x-sub-b"
                  x1="520"
                  y1="200"
                  x2="538"
                  y2="174"
                  strokeLinecap="butt"
                  pathLength="100"
                />
              </g>
              {/* E */}
              <g className="nx-sp-letter-wrap nx-sp-wrap-e">
                <polyline
                  className="nx-sp-letter"
                  points="694,105 640,105 640,195 694,195"
                  strokeLinejoin="miter"
                  strokeLinecap="butt"
                  pathLength="100"
                />
                <line
                  className="nx-sp-letter"
                  x1="640"
                  y1="150"
                  x2="686"
                  y2="150"
                  strokeLinecap="butt"
                  pathLength="100"
                />
              </g>
              {/* N2 */}
              <g className="nx-sp-letter-wrap nx-sp-wrap-n2">
                <polyline
                  className="nx-sp-letter"
                  points="740,200 740,100 800,200 800,100"
                  strokeLinejoin="bevel"
                  strokeLinecap="butt"
                  pathLength="100"
                />
              </g>
            </g>

            {/* SUBTEXTO LAUNCHER */}
            <text
              x="560"
              y="258"
              textAnchor="middle"
              fontFamily="'Helvetica Neue', Arial, sans-serif"
              fontSize="15"
              fontWeight="600"
              fill="#8b8fb8"
              className="nx-sp-launcher-txt"
            >
              LAUNCHER
            </text>
          </svg>
        </div>

        {/* BARRA DE TELEMETRÍA Y PROGRESO REAL (DISEÑO ARQUITECTÓNICO) */}
        <div className="nx-sp-footer">
          <div className="nx-sp-progress-meta">
            <span className="nx-sp-status">{status || "Iniciando sistema"}</span>
            <span className="nx-sp-pct">{pct}%</span>
          </div>
          <div className="nx-sp-gauge">
            <div className="nx-sp-gauge-track">
              <div className="nx-sp-gauge-fill" style={{ width: `${pct}%` }} />
              <div className="nx-sp-gauge-pip" style={{ left: `${pct}%` }} />
            </div>
            <div className="nx-sp-ticks" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
