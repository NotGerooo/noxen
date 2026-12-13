import NoxenLogo from "./NoxenLogo";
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
          <div className="nx-splash-logo-box" style={{ background: "#040508", border: "1.5px solid rgba(255,255,255,0.16)" }}>
            <NoxenLogo size={52} variant="mark" animated={true} />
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