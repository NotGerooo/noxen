import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  FileArchive,
  FolderOpen,
  Hammer,
  LoaderCircle,
  Plus,
  ScrollText,
  Sparkles,
  Upload,
  X
} from "lucide-react";
import IconPickerModal from "./IconPickerModal";
import SkSelect from "./SkSelect";
import { getPresetMeta } from "./instanceIcons";
import { loadUiSettings } from "./settingsStore";
import type { InstanceItem } from "./InstanceSettingsModal";

export interface MinecraftVersionItem {
  id: string;
  version_type: string;
  release_time: string;
}

export interface ImportInspection {
  path: string;
  is_dir: boolean;
  format: string;
  format_label: string;
  suggested_name: string;
  mc_version: string;
  loader: string;
  mods_count: number;
  has_saves: boolean;
  icon_preset: string | null;
  custom_icon_data_url: string | null;
  needs_version_confirm: boolean;
}

export interface ImportFailedItem {
  name: string;
  path: string;
  reason: string;
}

export interface ImportManualItem {
  name: string;
  file_name: string;
  url: string;
}

export interface ImportedInstanceResult {
  instance: InstanceItem;
  installed_files: string[];
  content_metadata: Record<string, unknown>[] | null;
  modpack_meta: Record<string, unknown> | null;
  custom_icon_data_url: string | null;
  message: string;
  failed_files?: ImportFailedItem[];
  manual_downloads?: ImportManualItem[];
}

interface CreateInstanceModalProps {
  versions: MinecraftVersionItem[];
  versionsLoading: boolean;
  defaultLoader: string;
  initialShowSnapshots: boolean;
  initialMode?: "create" | "import";
  onCreate: (payload: {
    name: string;
    version: string;
    loader: string;
    iconPreset: string;
    customIconDataUrl: string | null;
    launchAfterCreate: boolean;
  }) => void;
  onImported?: (result: ImportedInstanceResult, launchAfterImport: boolean) => void;
  onToast?: (msg: string) => void;
  onClose: () => void;
}

function NeoForgeMiniIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 5l4 3h6l4-3-1 8-6 6-6-6-1-8z" />
      <circle cx="9.5" cy="12" r="1" fill="#f97316" />
      <circle cx="14.5" cy="12" r="1" fill="#f97316" />
    </svg>
  );
}

function QuiltMiniIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#c084fc" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <path d="M16.5 13.5v6M13.5 16.5h6" />
    </svg>
  );
}

const LOADERS: { id: string; renderIcon: () => ReactNode }[] = [
  { id: "Vanilla", renderIcon: () => <Sparkles size={13} color="#34d399" /> },
  { id: "Fabric", renderIcon: () => <ScrollText size={13} color="#eab308" /> },
  { id: "Forge", renderIcon: () => <Hammer size={13} color="#3b82f6" /> },
  { id: "NeoForge", renderIcon: () => <NeoForgeMiniIcon /> },
  { id: "Quilt", renderIcon: () => <QuiltMiniIcon /> }
];

export default function CreateInstanceModal({
  versions,
  versionsLoading,
  defaultLoader,
  initialShowSnapshots,
  initialMode = "create",
  onCreate,
  onImported,
  onToast,
  onClose
}: CreateInstanceModalProps) {
  const [mode, setMode] = useState<"create" | "import">(initialMode);
  const [name, setName] = useState("");
  const [loader, setLoader] = useState(defaultLoader || "Vanilla");
  const [showAllVersions, setShowAllVersions] = useState(initialShowSnapshots);
  const [iconPreset, setIconPreset] = useState("lectern");
  const [customIcon, setCustomIcon] = useState<string | null>(null);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [launchAfter, setLaunchAfter] = useState(false);

  const [inspection, setInspection] = useState<ImportInspection | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !iconPickerOpen && !importing) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, iconPickerOpen, importing]);

  const visibleVersions = showAllVersions
    ? versions
    : versions.filter(v => v.version_type === "release");

  const [selectedVersion, setSelectedVersion] = useState(
    () => visibleVersions[0]?.id ?? "1.21.4"
  );

  const currentVersion = visibleVersions.some(v => v.id === selectedVersion)
    ? selectedVersion
    : selectedVersion || visibleVersions[0]?.id || "1.21.4";

  const inspectPath = async (pickedPath: string) => {
    setInspecting(true);
    setImportError("");
    try {
      const info = await invoke<ImportInspection>("inspect_import_source", { path: pickedPath });
      setInspection(info);
      setName(info.suggested_name);
      setLoader(info.loader || "Vanilla");
      if (info.mc_version) setSelectedVersion(info.mc_version);
      setIconPreset(info.icon_preset || "lectern");
      setCustomIcon(info.custom_icon_data_url || null);
    } catch (err) {
      setImportError(String(err));
    } finally {
      setInspecting(false);
    }
  };

  const handlePickFile = async () => {
    try {
      const path = await invoke<string | null>("pick_import_file");
      if (path) await inspectPath(path);
    } catch (err) {
      setImportError(String(err));
    }
  };

  const handlePickFolder = async () => {
    try {
      const path = await invoke<string | null>("pick_import_folder");
      if (path) await inspectPath(path);
    } catch (err) {
      setImportError(String(err));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (mode === "create") {
      const autoName = name.trim() || `${loader} ${currentVersion}`;
      onCreate({
        name: autoName,
        version: currentVersion,
        loader,
        iconPreset,
        customIconDataUrl: customIcon,
        launchAfterCreate: launchAfter
      });
      return;
    }

    if (!inspection || importing) return;
    setImporting(true);
    setImportError("");
    try {
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      const res = await invoke<ImportedInstanceResult>("import_instance_package", {
        sourcePath: inspection.path,
        instanceName: name.trim() || inspection.suggested_name,
        version: selectedVersion || inspection.mc_version,
        loader,
        iconPreset,
        customIconDataUrl: customIcon,
        apiKey: cfKey
      });
      onImported?.(res, launchAfter);
      onToast?.(res.message);
      onClose();
    } catch (err) {
      setImportError(String(err));
    } finally {
      setImporting(false);
    }
  };

  const presetMeta = getPresetMeta(iconPreset);

  return (
    <div className="sk-modal-backdrop" onClick={() => !importing && onClose()}>
      <form
        className="sk-new-inst-modal sk-new-inst-min"
        onSubmit={handleSubmit}
        onClick={e => e.stopPropagation()}
      >
        <div className="sk-new-inst-head">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <h2>Nueva instancia</h2>
            <div className="sk-segmented" style={{ height: 32, padding: 3 }}>
              <button
                type="button"
                className={mode === "create" ? "active" : ""}
                style={{ height: 24, padding: "0 10px", fontSize: 11.5 }}
                onClick={() => setMode("create")}
              >
                Personalizada
              </button>
              <button
                type="button"
                className={mode === "import" ? "active" : ""}
                style={{ height: 24, padding: "0 10px", fontSize: 11.5 }}
                onClick={() => setMode("import")}
              >
                Importar
              </button>
            </div>
          </div>
          <button type="button" className="sk-modal-close" disabled={importing} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {mode === "import" && (
          <div className="sk-import-drop-panel">
            {!inspection ? (
              <div className="sk-import-pickers">
                <button type="button" className="sk-import-source-btn" disabled={inspecting} onClick={() => void handlePickFile()}>
                  {inspecting ? <LoaderCircle size={18} className="mods-spinner" /> : <FileArchive size={18} />}
                  <div>
                    <strong>Importar archivo</strong>
                    <span>.noxen · .mrpack (Modrinth) · .zip (CurseForge / Prism / MultiMC)</span>
                  </div>
                </button>
                <button type="button" className="sk-import-source-btn" disabled={inspecting} onClick={() => void handlePickFolder()}>
                  <FolderOpen size={18} />
                  <div>
                    <strong>Importar carpeta</strong>
                    <span>Carpeta de instancia .minecraft, Prism, MultiMC o NOXEN</span>
                  </div>
                </button>
              </div>
            ) : (
              <div className="sk-import-detected-card">
                <div className="sk-import-detected-info">
                  <span className="sk-import-format-badge">{inspection.format_label}</span>
                  <small title={inspection.path}>{inspection.path}</small>
                  <div className="sk-import-stats">
                    <span>{inspection.mods_count} mods</span>
                    <span>·</span>
                    <span>{inspection.has_saves ? "Incluye mundos" : "Sin mundos"}</span>
                    {inspection.needs_version_confirm && (
                      <>
                        <span>·</span>
                        <span style={{ color: "#fbbf24" }}>Confirma versión/cargador</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="sk-btn-secondary"
                  style={{ height: 30, fontSize: 11.5 }}
                  disabled={importing}
                  onClick={() => setInspection(null)}
                >
                  Cambiar
                </button>
              </div>
            )}
            {importError && <div className="nx-inline-error">{importError}</div>}
          </div>
        )}

        {(mode === "create" || inspection) && (
          <>
            <div className="sk-create-identity-grid">
              <div className="sk-field-group" style={{ marginBottom: 0 }}>
                <div className="sk-field-label-row">
                  <span>Icono</span>
                </div>
                <button
                  type="button"
                  className="sk-min-avatar sk-create-avatar-lg"
                  style={{ background: presetMeta.bg, color: presetMeta.fg }}
                  onClick={() => setIconPickerOpen(true)}
                  title="Clic para elegir icono o subir imagen"
                >
                  {customIcon ? (
                    <img src={customIcon} alt="Icono" />
                  ) : presetMeta.svgDataUrl ? (
                    <img src={presetMeta.svgDataUrl} alt={presetMeta.label} />
                  ) : (
                    <span>{presetMeta.short}</span>
                  )}
                  <span className="sk-min-avatar-hover">
                    <Upload size={14} />
                  </span>
                </button>
              </div>

              <div className="sk-field-group" style={{ marginBottom: 0, flex: 1 }}>
                <div className="sk-field-label-row">
                  <span>Nombre de la instancia</span>
                </div>
                <input
                  className="sk-input"
                  style={{ height: 42 }}
                  value={name}
                  maxLength={35}
                  placeholder="Introduce un nombre o deja vacío para automático"
                  onChange={e => setName(e.target.value)}
                  autoFocus={mode === "create"}
                />
              </div>
            </div>

            <div className="sk-field-group" style={{ marginBottom: 0 }}>
              <div className="sk-field-label-row">
                <span>Versión de Minecraft</span>
                <label className="sk-field-subtoggle" style={{ cursor: "pointer" }}>
                  <span>Mostrar snapshots, históricas y locales</span>
                  <button
                    type="button"
                    className={`sk-switch ${showAllVersions ? "on" : ""}`}
                    style={{ transform: "scale(0.82)" }}
                    onClick={() => setShowAllVersions(!showAllVersions)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </label>
              </div>
              <SkSelect
                fullWidth
                searchable
                value={currentVersion}
                onChange={setSelectedVersion}
                options={
                  versionsLoading
                    ? [{ value: currentVersion, label: "Cargando versiones..." }]
                    : [
                        ...(!visibleVersions.some(v => v.id === currentVersion)
                          ? [{ value: currentVersion, label: currentVersion }]
                          : []),
                        ...visibleVersions.map(v => ({
                          value: v.id,
                          label: v.version_type !== "release" ? `${v.id} (${v.version_type})` : v.id
                        }))
                      ]
                }
              />
            </div>

            <div className="sk-field-group" style={{ marginBottom: 0 }}>
              <div className="sk-field-label-row">
                <span>Cargador de mods</span>
              </div>
              <div className="sk-loader-pills-row">
                {LOADERS.map(ld => (
                  <button
                    key={ld.id}
                    type="button"
                    className={`sk-loader-pill-btn ${loader === ld.id ? "active" : ""}`}
                    onClick={() => setLoader(ld.id)}
                  >
                    {ld.renderIcon()}
                    <span>{ld.id}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        <div className="sk-new-inst-foot">
          <label className="sk-field-subtoggle" style={{ fontSize: 12, color: "var(--nx-text-muted)", cursor: "pointer" }}>
            <button
              type="button"
              className={`sk-switch ${launchAfter ? "on" : ""}`}
              style={{ transform: "scale(0.84)" }}
              onClick={() => setLaunchAfter(!launchAfter)}
            >
              <span className="sk-switch-thumb" />
            </button>
            <span>Iniciar tras instalar</span>
          </label>

          <div className="sk-inline-controls">
            <button type="button" className="sk-cancel-btn" style={{ height: 36 }} disabled={importing} onClick={onClose}>
              Cancelar
            </button>
            {mode === "create" ? (
              <button type="submit" className="sk-save-btn" style={{ height: 36, display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Plus size={14} /> Crear instancia
              </button>
            ) : (
              <button
                type="submit"
                className="sk-save-btn"
                style={{ height: 36, display: "inline-flex", alignItems: "center", gap: 6 }}
                disabled={!inspection || importing}
              >
                {importing ? <LoaderCircle size={14} className="mods-spinner" /> : <Upload size={14} />}
                <span>{importing ? "Importando..." : "Importar instancia"}</span>
              </button>
            )}
          </div>
        </div>
      </form>

      {iconPickerOpen && (
        <IconPickerModal
          initialPreset={iconPreset}
          initialCustomIcon={customIcon}
          onSave={(newPreset, newCustom) => {
            setIconPreset(newPreset);
            setCustomIcon(newCustom);
          }}
          onClose={() => setIconPickerOpen(false)}
        />
      )}
    </div>
  );
}