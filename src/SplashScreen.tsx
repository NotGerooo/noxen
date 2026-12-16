import NoxenLogo from "./NoxenLogo";

type Props = {
  progress: number;
  status: string;
  exiting: boolean;
};

export default function SplashScreen({ progress, status, exiting }: Props) {
  const pct = Math.max(4, Math.min(100, Math.round(progress)));

  return (
    <div
      className={`nx-splash ${exiting ? "exiting" : ""}`}
      data-tauri-drag-region
      role="status"
      aria-live="polite"
    >
      <div className="nx-sp-grid" aria-hidden="true" />
      <div className="nx-sp-aurora" aria-hidden="true" />
      <div className="nx-sp-vignette" aria-hidden="true" />

      <div className="nx-sp-center" data-tauri-drag-region>
        <div className="nx-sp-emblem" data-tauri-drag-region>
          <span className="nx-sp-halo" />
          <span className="nx-sp-ring" />
          <span className="nx-sp-ring slow" />
          <div className="nx-sp-logo">
            <NoxenLogo size={104} variant="badge" animated={true} />
          </div>
        </div>

        <div className="nx-sp-brand" data-tauri-drag-region>
          <h1 className="nx-sp-title">NOXEN</h1>
          <span className="nx-sp-tag">LAUNCHER</span>
        </div>

        <div className="nx-sp-progress">
          <div className="nx-sp-bar">
            <div className="nx-sp-fill" style={{ width: `${pct}%` }} />
          </div>
          <div className="nx-sp-meta">
            <span className="nx-sp-status">{status}</span>
            <span className="nx-sp-pct">{pct}%</span>
          </div>
        </div>
      </div>

      <div className="nx-sp-foot">v0.1.1 Beta</div>
    </div>
  );
}
