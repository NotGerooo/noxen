import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowRight, Download, Sparkles, X } from "lucide-react";
import NoxenLogo from "./NoxenLogo";

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  releaseName: string;
  notes: string;
  downloadUrl: string;
  assetName: string;
  assetSizeMb: number;
  isDirectBinary: boolean;
  sha256Url?: string | null;
}

interface UpdateProgress {
  stage: string;
  percent: number;
  downloadedMb: number;
  totalMb: number;
}

export default function UpdateModal({
  update,
  busy,
  onClose
}: {
  update: AppUpdateInfo;
  busy: boolean;
  onClose: () => void;
}) {
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<UpdateProgress>({
    stage: "Preparando descarga...",
    percent: 0,
    downloadedMb: 0,
    totalMb: update.assetSizeMb
  });

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    listen<UpdateProgress>("app-update-progress", event => {
      if (active) setProgress(event.payload);
    }).then(fn => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const handleStartUpdate = async () => {
    setError(null);
    setUpdating(true);
    try {
      await invoke("download_and_apply_update", {
        downloadUrl: update.downloadUrl,
        assetName: update.assetName,
        isDirectBinary: update.isDirectBinary,
        sha256Url: update.sha256Url ?? null
      });
    } catch (err) {
      setError(String(err));
      setUpdating(false);
    }
  };

  const autoStarted = useRef(false);
  useEffect(() => {
    if (busy || autoStarted.current) return;
    const timer = window.setTimeout(() => { autoStarted.current = true; void handleStartUpdate(); }, 1500);
    return () => window.clearTimeout(timer);
  }, [busy]);

  return (
    <div className="nx-update-backdrop" onClick={() => !updating && onClose()}>
      <div className="nx-update-card" onClick={e => e.stopPropagation()}>
        <div className="nx-update-glow-top" />
        <div className="nx-update-glow-bot" />

        <div className="nx-update-inner">
          <div className="nx-update-head">
            <div>
              <div className="nx-update-badge">
                <Sparkles size={12} />
                Actualización disponible
              </div>
              <h2 className="nx-update-title">Nueva versión de Noxen</h2>
              <div className="nx-update-versions">
                <span className="nx-ver-chip">v{update.currentVersion}</span>
                <ArrowRight size={13} color="#71717a" />
                <span className="nx-ver-chip new">v{update.latestVersion}</span>
                {update.assetSizeMb > 0 && (
                  <span style={{ color: "#71717a" }}>· {update.assetSizeMb} MB</span>
                )}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <NoxenLogo size={46} variant="badge" />
              {!updating && (
                <button
                  type="button"
                  className="sk-modal-close"
                  onClick={onClose}
                  aria-label="Cerrar"
                >
                  <X size={16} />
                </button>
              )}
            </div>
          </div>

          {!updating ? (
            <>
              <div className="nx-update-notes">{update.notes}</div>
              {error && (
                <div style={{ fontSize: 12, color: "#fca5a5", background: "rgba(239,68,68,0.12)", padding: "8px 12px", borderRadius: 10, border: "1px solid rgba(239,68,68,0.3)" }}>
                  {error}
                </div>
              )}
              <div className="nx-update-actions">
                <button type="button" className="sk-btn-secondary" onClick={onClose}>
                  {error ? "Cerrar" : "Más tarde"}
                </button>
                <button type="button" className="sk-save-btn" onClick={() => void handleStartUpdate()}>
                  <Download size={15} />
                  <span>{error ? "Reintentar" : "Actualizar ahora"}</span>
                </button>
              </div>
            </>
          ) : (
            <div className="nx-update-progress-box">
              <div className="nx-update-progress-top">
                <span style={{ color: "#e4e4e7", fontWeight: 600 }}>{progress.stage}</span>
                <span style={{ fontFamily: "Consolas, monospace", fontWeight: 700, color: "#fff" }}>
                  {progress.percent}%
                </span>
              </div>
              <div className="nx-update-bar-track">
                <div className="nx-update-bar-fill" style={{ width: `${progress.percent}%` }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#a1a1aa" }}>
                <span>
                  {progress.downloadedMb} MB {progress.totalMb > 0 ? `/ ${progress.totalMb} MB` : ""}
                </span>
                <span>Noxen se reiniciará solo al terminar</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}