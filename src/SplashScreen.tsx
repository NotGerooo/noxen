import type { CSSProperties } from "react";
import NoxenLogo from "./NoxenLogo";

type Props = {
  progress: number;
  status: string;
  exiting: boolean;
};

const LETTERS = "NOXEN".split("");

export default function SplashScreen({ progress, status, exiting }: Props) {
  const pct = Math.max(1, Math.min(100, Math.round(progress)));

  return (
    <div
      className={`nx-splash ${exiting ? "exiting" : ""}`}
      data-tauri-drag-region
      role="status"
      aria-live="polite"
    >
      <div className="nx-sp-band" aria-hidden="true" />
      <div className="nx-sp-band two" aria-hidden="true" />

      <span className="nx-sp-corner tl" aria-hidden="true" />
      <span className="nx-sp-corner tr" aria-hidden="true" />
      <span className="nx-sp-corner bl" aria-hidden="true" />
      <span className="nx-sp-corner br" aria-hidden="true" />
      <span className="nx-sp-top left">MINECRAFT LAUNCHER</span>
      <span className="nx-sp-top right">V0.1.1 BETA</span>

      <div className="nx-sp-center" data-tauri-drag-region>
        <div className="nx-sp-mark">
          <NoxenLogo size={124} variant="mark" animated={true} />
        </div>
        <div className="nx-sp-brand" data-tauri-drag-region>
          <h1 className="nx-sp-word" aria-label="NOXEN">
            {LETTERS.map((c, i) => (
              <span key={i} className="l" aria-hidden="true">
                <i style={{ ["--i" as string]: i } as CSSProperties}>{c}</i>
              </span>
            ))}
          </h1>
          <span className="nx-sp-rule">
            <i />
            <i />
          </span>
        </div>
      </div>

      <div className="nx-sp-readout">
        <span className="nx-sp-num">
          {String(pct).padStart(2, "0")}
          <small>%</small>
        </span>
        <span className="nx-sp-status">{status}</span>
      </div>

      <div className="nx-sp-track">
        <div className="nx-sp-fill" style={{ width: `${pct}%` }} />
      </div>

      <span className="nx-sp-wipe w1" aria-hidden="true" />
      <span className="nx-sp-wipe w2" aria-hidden="true" />
      <span className="nx-sp-wipe w3" aria-hidden="true" />
    </div>
  );
}
