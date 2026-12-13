import NoxenLogo from "./NoxenLogo";

type Props = {
  progress: number;
  status: string;
  exiting: boolean;
};

const PARTICLES = [
  { x: "14%", y: "72%", d: "0s", dur: "4.6s", s: 3 },
  { x: "23%", y: "28%", d: "0.7s", dur: "5.2s", s: 2 },
  { x: "31%", y: "80%", d: "1.4s", dur: "4.1s", s: 4 },
  { x: "42%", y: "18%", d: "0.3s", dur: "5.6s", s: 2 },
  { x: "58%", y: "78%", d: "1.1s", dur: "4.8s", s: 3 },
  { x: "69%", y: "24%", d: "0.5s", dur: "5.1s", s: 3 },
  { x: "78%", y: "68%", d: "1.8s", dur: "4.4s", s: 2 },
  { x: "86%", y: "36%", d: "0.9s", dur: "5.4s", s: 4 },
  { x: "18%", y: "48%", d: "2.1s", dur: "4.9s", s: 2 },
  { x: "82%", y: "52%", d: "1.5s", dur: "4.7s", s: 2 },
  { x: "49%", y: "86%", d: "0.2s", dur: "5.0s", s: 3 },
  { x: "52%", y: "14%", d: "1.6s", dur: "4.5s", s: 3 }
];

export default function SplashScreen({ progress, status, exiting }: Props) {
  const pct = Math.max(6, Math.min(100, Math.round(progress)));

  return (
    <div
      className={`nx-splash ${exiting ? "exiting" : ""}`}
      data-tauri-drag-region
      role="status"
      aria-live="polite"
    >
      <div className="nx-splash-grid" aria-hidden="true" />
      <div className="nx-splash-nebula" aria-hidden="true" />

      <div className="nx-splash-particles" aria-hidden="true">
        {PARTICLES.map((p, i) => (
          <span
            key={i}
            className="nx-splash-particle"
            style={{
              left: p.x,
              top: p.y,
              width: p.s,
              height: p.s,
              animationDelay: p.d,
              animationDuration: p.dur
            }}
          />
        ))}
      </div>

      <div className="nx-splash-center" data-tauri-drag-region>
        <div className="nx-splash-logo-stage" data-tauri-drag-region>
          <div className="nx-splash-aura" />
          <span className="nx-splash-ripple" />
          <span className="nx-splash-ripple delay" />
          <div className="nx-splash-ring-outer">
            <span className="nx-splash-node" />
          </div>
          <div className="nx-splash-orbit" />
          <div className="nx-splash-logo-box">
            <NoxenLogo size={54} variant="mark" animated={true} />
          </div>
        </div>

        <div className="nx-splash-brand" data-tauri-drag-region>
          <div className="nx-splash-wordmark">
            <h1 className="nx-splash-title">NOXEN</h1>
            <span className="nx-splash-pill">LAUNCHER</span>
          </div>

          <div className="nx-splash-progress-wrap">
            <div className="nx-splash-track">
              <div className="nx-splash-fill" style={{ width: `${pct}%` }}>
                <span className="nx-splash-sheen" />
              </div>
            </div>
            <span className="nx-splash-pct">{pct}%</span>
          </div>

          <div className="nx-splash-status-pill">
            <span className="nx-splash-status-dot" />
            <p className="nx-splash-status">{status}</p>
          </div>
        </div>
      </div>
    </div>
  );
}