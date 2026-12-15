import { useEffect, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import {
  ArrowUp,
  Copy,
  FileText,
  Folder,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Trash2,
  X
} from "lucide-react";
import ConfirmModal from "./ConfirmModal";

interface WorldInfo {
  name: string;
  icon_data_url: string | null;
  modified_secs: number;
  size_bytes: number;
}

interface ScreenshotInfo {
  name: string;
  path: string;
  modified_secs: number;
}

interface FileEntryInfo {
  name: string;
  is_dir: boolean;
  size_bytes: number;
  modified_secs: number;
}

interface Props {
  instanceId: string;
  tab: "Mundos" | "Galería" | "Archivos" | "Consola";
  onToast?: (msg: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function formatDate(secs: number): string {
  if (!secs) return "Desconocido";
  return new Date(secs * 1000).toLocaleDateString("es-CO", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
}

export default function InstanceTabsContent({ instanceId, tab, onToast }: Props) {
  const [worlds, setWorlds] = useState<WorldInfo[]>([]);
  const [shots, setShots] = useState<ScreenshotInfo[]>([]);
  const [previewShot, setPreviewShot] = useState<ScreenshotInfo | null>(null);
  const [subpath, setSubpath] = useState("");
  const [files, setFiles] = useState<FileEntryInfo[]>([]);
  const [logText, setLogText] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const openSubfolder = async (sub: string) => {
    try {
      await invoke("open_instance_folder_in_explorer", {
        instanceId,
        subpath: sub || null
      });
    } catch (err) {
      onToast?.(String(err));
    }
  };

  const loadTab = async () => {
    setLoading(true);
    try {
      if (tab === "Mundos") {
        const res = await invoke<WorldInfo[]>("list_instance_worlds", { instanceId });
        setWorlds(res);
      } else if (tab === "Galería") {
        const res = await invoke<ScreenshotInfo[]>("list_instance_screenshots", { instanceId });
        setShots(res);
      } else if (tab === "Archivos") {
        const res = await invoke<FileEntryInfo[]>("list_instance_files", {
          instanceId,
          subpath
        });
        setFiles(res);
      } else if (tab === "Consola") {
        const res = await invoke<string>("read_instance_log", { instanceId });
        setLogText(res);
      }
    } catch (err) {
      onToast?.(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTab();
  }, [instanceId, tab, subpath]);

  useEffect(() => {
    if (tab !== "Consola") return;
    const timer = window.setInterval(() => {
      invoke<string>("read_instance_log", { instanceId })
        .then(setLogText)
        .catch(() => {});
    }, 2500);
    return () => window.clearInterval(timer);
  }, [instanceId, tab]);

  const confirmEl = (
    <ConfirmModal
      open={!!confirmState}
      title={confirmState?.title ?? ""}
      message={confirmState?.message ?? ""}
      confirmLabel="Eliminar"
      onCancel={() => setConfirmState(null)}
      onConfirm={() => {
        const fn = confirmState?.onConfirm;
        setConfirmState(null);
        if (fn) void fn();
      }}
    />
  );

  if (tab === "Mundos") {
    return (
      <div className="sk-tab-panel">
        {confirmEl}
        <div className="sk-tab-toolbar">
          <span>{worlds.length} mundos encontrados en saves/</span>
          <div className="sk-inline-controls">
            <button type="button" className="sk-btn-secondary" onClick={() => void loadTab()}>
              <RefreshCw size={13} /> Actualizar
            </button>
            <button type="button" className="sk-btn-secondary" onClick={() => void openSubfolder("saves")}>
              <FolderOpen size={13} /> Abrir carpeta
            </button>
          </div>
        </div>

        {loading ? (
          <div className="nx-empty-library"><p>Cargando mundos...</p></div>
        ) : worlds.length === 0 ? (
          <div className="nx-empty-library">
            <Globe size={28} style={{ opacity: 0.5, marginBottom: 8 }} />
            <h3>No hay mundos todavía</h3>
            <p>Inicia la instancia y crea un mundo para verlo aquí.</p>
          </div>
        ) : (
          <div className="sk-mod-list">
            {worlds.map(w => (
              <div className="sk-mod-item" key={w.name}>
                <div className="sk-mod-left">
                  <div className="sk-mod-thumb" style={{ width: 46, height: 46 }}>
                    {w.icon_data_url ? (
                      <img src={w.icon_data_url} alt={w.name} />
                    ) : (
                      <Globe size={18} />
                    )}
                  </div>
                  <div className="sk-mod-copy">
                    <strong>{w.name}</strong>
                    <small>
                      {formatBytes(w.size_bytes)} · Modificado: {formatDate(w.modified_secs)}
                    </small>
                  </div>
                </div>
                <div className="sk-mod-actions">
                  <button
                    type="button"
                    className="sk-action-icon"
                    title="Abrir carpeta del mundo"
                    onClick={() => void openSubfolder(`saves/${w.name}`)}
                  >
                    <FolderOpen size={14} />
                  </button>
                  <button
                    type="button"
                    className="sk-action-icon danger"
                    title="Eliminar mundo"
                    onClick={() => {
                      setConfirmState({
                        title: "Eliminar mundo",
                        message: `¿Eliminar el mundo "${w.name}" permanentemente? Esta acción no se puede deshacer.`,
                        onConfirm: async () => {
                          await invoke("delete_instance_entry", {
                            instanceId,
                            relativePath: `saves/${w.name}`
                          });
                          onToast?.(`Mundo "${w.name}" eliminado`);
                          void loadTab();
                        }
                      });
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (tab === "Galería") {
    return (
      <div className="sk-tab-panel">
        <div className="sk-tab-toolbar">
          <span>{shots.length} capturas en screenshots/</span>
          <div className="sk-inline-controls">
            <button type="button" className="sk-btn-secondary" onClick={() => void loadTab()}>
              <RefreshCw size={13} /> Actualizar
            </button>
            <button type="button" className="sk-btn-secondary" onClick={() => void openSubfolder("screenshots")}>
              <FolderOpen size={13} /> Abrir carpeta
            </button>
          </div>
        </div>

        {loading ? (
          <div className="nx-empty-library"><p>Cargando galería...</p></div>
        ) : shots.length === 0 ? (
          <div className="nx-empty-library">
            <ImageIcon size={28} style={{ opacity: 0.5, marginBottom: 8 }} />
            <h3>Sin capturas</h3>
            <p>Pulsa F2 dentro de Minecraft para guardar capturas y verlas aquí.</p>
          </div>
        ) : (
          <div className="sk-gallery-grid">
            {shots.map(s => (
              <button
                key={s.name}
                type="button"
                className="sk-gallery-card"
                onClick={() => setPreviewShot(s)}
              >
                <img src={convertFileSrc(s.path)} alt={s.name} loading="lazy" decoding="async" />
                <span>{s.name}</span>
              </button>
            ))}
          </div>
        )}

        {previewShot && (
          <div className="sk-modal-backdrop" onClick={() => setPreviewShot(null)}>
            <div className="sk-shot-lightbox" onClick={e => e.stopPropagation()}>
              <div className="sk-new-inst-head">
                <strong style={{ fontSize: 13 }}>{previewShot.name}</strong>
                <button type="button" className="sk-modal-close" onClick={() => setPreviewShot(null)}>
                  <X size={15} />
                </button>
              </div>
              <img src={convertFileSrc(previewShot.path)} alt={previewShot.name} />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (tab === "Archivos") {
    const parentSubpath = subpath.includes("/")
      ? subpath.slice(0, subpath.lastIndexOf("/"))
      : "";

    return (
      <div className="sk-tab-panel">
        {confirmEl}
        <div className="sk-tab-toolbar">
          <div className="sk-inline-controls">
            {subpath && (
              <button
                type="button"
                className="sk-icon-square"
                onClick={() => setSubpath(parentSubpath)}
                title="Subir una carpeta"
              >
                <ArrowUp size={14} />
              </button>
            )}
            <code>/{subpath || ""}</code>
          </div>
          <div className="sk-inline-controls">
            <button type="button" className="sk-btn-secondary" onClick={() => void loadTab()}>
              <RefreshCw size={13} /> Actualizar
            </button>
            <button type="button" className="sk-btn-secondary" onClick={() => void openSubfolder(subpath)}>
              <FolderOpen size={13} /> Abrir en Explorador
            </button>
          </div>
        </div>

        <div className="sk-mod-list">
          {files.length === 0 ? (
            <div className="nx-empty-library"><p>Esta carpeta está vacía.</p></div>
          ) : (
            files.map(f => {
              const rel = subpath ? `${subpath}/${f.name}` : f.name;
              return (
                <div
                  key={f.name}
                  className="sk-mod-item"
                  style={{ cursor: f.is_dir ? "pointer" : "default" }}
                  onClick={() => {
                    if (f.is_dir) setSubpath(rel);
                  }}
                >
                  <div className="sk-mod-left">
                    <div className="sk-mod-thumb">
                      {f.is_dir ? <Folder size={17} /> : <FileText size={16} />}
                    </div>
                    <div className="sk-mod-copy">
                      <strong>{f.name}</strong>
                      <small>
                        {f.is_dir ? "Carpeta" : formatBytes(f.size_bytes)} ·{" "}
                        {formatDate(f.modified_secs)}
                      </small>
                    </div>
                  </div>
                  <div className="sk-mod-actions" onClick={e => e.stopPropagation()}>
                    <button
                      type="button"
                      className="sk-action-icon danger"
                      title="Eliminar"
                      onClick={() => {
                        setConfirmState({
                          title: "Eliminar archivo o carpeta",
                          message: `¿Eliminar "${f.name}" permanentemente?`,
                          onConfirm: async () => {
                            await invoke("delete_instance_entry", { instanceId, relativePath: rel });
                            onToast?.(`Eliminado: ${f.name}`);
                            void loadTab();
                          }
                        });
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  const filteredLines = logSearch.trim()
    ? logText
        .split("\n")
        .filter(line => line.toLowerCase().includes(logSearch.trim().toLowerCase()))
        .join("\n")
    : logText;

  return (
    <div className="sk-tab-panel">
      <div className="sk-tab-toolbar">
        <label className="sk-inline-search" style={{ maxWidth: 300 }}>
          <Search size={14} />
          <input
            value={logSearch}
            onChange={e => setLogSearch(e.target.value)}
            placeholder="Filtrar registro (latest.log)..."
          />
        </label>
        <div className="sk-inline-controls">
          <button
            type="button"
            className="sk-btn-secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(logText || "");
              onToast?.("Registro copiado al portapapeles");
            }}
          >
            <Copy size={13} /> Copiar log
          </button>
          <button type="button" className="sk-btn-secondary" onClick={() => void openSubfolder("logs")}>
            <FolderOpen size={13} /> Carpeta logs
          </button>
        </div>
      </div>

      <pre className="sk-console-box">
        {filteredLines || "No hay registros en logs/latest.log todavía. Inicia Minecraft para ver la consola en vivo."}
      </pre>
    </div>
  );
}