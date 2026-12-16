import type { CSSProperties } from "react";
import NoxenLogo from "./NoxenLogo";

type Props = {
  progress: number;
  status: string;
  exiting: boolean;
};

const LETTERS = "NOXEN".split("");

const SPARKS = [
  { x: "10%", y: "72%", s: 3, d: "1.2s", t: "5.4s" },
  { x: "18%", y: "34%", s: 2, d: "1.6s", t: "6.1s" },
  { x: "27%", y: "82%", s: 3, d: "2.0s", t: "5.0s" },
  { x: "34%", y: "22%", s: 2, d: "1.4s", t: "6.4s" },
  { x: "43%", y: "88%", s: 2, d: "2.4s", t: "5.7s" },
  { x: "56%", y: "16%", s: 3, d: "1.8s", t: "5.9s" },
  { x: "63%", y: "84%", s: 3, d: "2.2s", t: "5.2s" },
  { x: "71%", y: "26%", s: 2, d: "1.5s", t: "6.2s" },
  { x: "79%", y: "70%", s: 3, d: "2.6s", t: "5.5s" },
  { x: "88%", y: "38%", s: 2, d: "1.9s", t: "6.0s" },
  { x: "92%", y: "78%", s: 2, d: "2.8s", t: "5.3s" },
  { x: "6%", y: "50%", s: 2, d: "2.1s", t: "6.3s" },
  { x: "50%", y: "92%", s: 2, d: "1.7s", t: "5.8s" },
  { x: "84%", y: "12%", s: 3, d: "2.3s", t: "5.6s" }
];

export default function SplashScreen({ progress, status, exiting }: Props) {
  const pct = Math.max(4, Math.min(100, Math.round(progress)));

  return (
    <div
      className={`nx-splash ${exiting ? "exiting" : ""}`}
      data-tauri-drag-region
      role="status"
      aria-live="polite"
    >
      <div className="nx-sp-aurora" aria-hidden="true" />
      <div className="nx-sp-grid" aria-hidden="true" />
      <div className="nx-sp-speed" aria-hidden="true" />

      <div className="nx-sp-sparks" aria-hidden="true">
        {SPARKS.map((p, i) => (
          <span
            key={i}
            className="nx-sp-spark"
            style={
              {
                left: p.x,
                top: p.y,
                width: p.s,
                height: p.s,
                ["--d" as string]: p.d,
                ["--t" as string]: p.t
              } as CSSProperties
            }
          />
        ))}
      </div>

      <div className="nx-sp-flash" aria-hidden="true" />
      <div className="nx-sp-vignette" aria-hidden="true" />

      <div className="nx-sp-center" data-tauri-drag-region>
        <div className="nx-sp-emblem" data-tauri-drag-region>
          <span className="nx-sp-shock" />
          <span className="nx-sp-shock two" />
          <span className="nx-sp-halo" />
          <span className="nx-sp-orbit" />
          <div className="nx-sp-logo">
            <NoxenLogo size={104} variant="badge" animated={true} />
            <span className="nx-sp-slash" />
          </div>
        </div>

        <div className="nx-sp-brand" data-tauri-drag-region>
          <h1 className="nx-sp-title" aria-label="NOXEN">
            {LETTERS.map((c, i) => (
              <span key={i} style={{ ["--i" as string]: i } as CSSProperties}>
                {c}
              </span>
            ))}
          </h1>
          <span className="nx-sp-line" />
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
