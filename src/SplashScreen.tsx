type Props = {
  progress: number;
  status: string;
  exiting: boolean;
};

export default function SplashScreen({ progress, status, exiting }: Props) {
  return (
    <div
      className={`nx-splash ${exiting ? "exiting" : ""}`}
      data-tauri-drag-region
      role="status"
      aria-live="polite"
    >
      <div className="nx-splash-center" data-tauri-drag-region>
        {/* Espacio reservado para el logo animado final de NOXEN */}
        <div className="nx-splash-logo-stage" data-tauri-drag-region>
          <div className="nx-splash-aura" />
          <div className="nx-splash-orbit" />
          <div className="nx-splash-logo-box">
            <svg
              width="32"
              height="32"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 2 20 6.5v11L12 22 4 17.5v-11L12 2z" />
              <path d="M12 22V12M20 6.5l-8 5.5-8-5.5" />
            </svg>
          </div>
        </div>

        <div className="nx-splash-brand" data-tauri-drag-region>
          <h1 className="nx-splash-title">NOXEN</h1>
          <div className="nx-splash-track">
            <div
              className="nx-splash-fill"
              style={{ width: `${Math.max(8, Math.min(100, progress))}%` }}
            />
          </div>
          <p className="nx-splash-status">{status}</p>
        </div>
      </div>
    </div>
  );
}