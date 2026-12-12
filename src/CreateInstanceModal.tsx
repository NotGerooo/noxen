import SkSelect from "./SkSelect";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Plus, Upload, X } from "lucide-react";
import {
  INSTANCE_ICON_PRESETS,
  getPresetMeta,
  resizeImageToDataUrl
} from "./instanceIcons";

export interface MinecraftVersionItem {
  id: string;
  version_type: string;
  release_time: string;
}

interface CreateInstanceModalProps {
  versions: MinecraftVersionItem[];
  versionsLoading: boolean;
  defaultLoader: string;
  initialShowSnapshots: boolean;
  onCreate: (payload: {
    name: string;
    version: string;
    loader: string;
    iconPreset: string;
    customIconDataUrl: string | null;
    launchAfterCreate: boolean;
  }) => void;
  onClose: () => void;
}

const LOADERS: { id: string; dot: string }[] = [
  { id: "Vanilla", dot: "#34d399" },
  { id: "Fabric", dot: "#eab308" },
  { id: "Forge", dot: "#3b82f6" },
  { id: "NeoForge", dot: "#f97316" },
  { id: "Quilt", dot: "#c084fc" }
];

export default function CreateInstanceModal({
  versions,
  versionsLoading,
  defaultLoader,
  initialShowSnapshots,
  onCreate,
  onClose
}: CreateInstanceModalProps) {
  const [name, setName] = useState("");
  const [loader, setLoader] = useState(defaultLoader || "Vanilla");
  const [showSnapshots, setShowSnapshots] = useState(initialShowSnapshots);
  const [iconPreset, setIconPreset] = useState("oak");
  const [customIcon, setCustomIcon] = useState<string | null>(null);
  const [launchAfter, setLaunchAfter] = useState(false);

  const visibleVersions = versions.filter(v =>
    showSnapshots
      ? v.version_type === "release" || v.version_type === "snapshot"
      : v.version_type === "release"
  );

  const [selectedVersion, setSelectedVersion] = useState(
    () => visibleVersions[0]?.id ?? "1.21.4"
  );

  const currentVersion = visibleVersions.some(v => v.id === selectedVersion)
    ? selectedVersion
    : visibleVersions[0]?.id ?? selectedVersion;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setCustomIcon(dataUrl);
    } catch {
      // Ignora archivos inválidos
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const autoName = name.trim() || `${loader} ${currentVersion}`;
    onCreate({
      name: autoName,
      version: currentVersion,
      loader,
      iconPreset,
      customIconDataUrl: customIcon,
      launchAfterCreate: launchAfter
    });
  };

  const presetMeta = getPresetMeta(iconPreset);

  return (
    <div className="sk-modal-backdrop" onClick={onClose}>
      <form
        className="sk-new-inst-modal sk-new-inst-min"
        onSubmit={handleSubmit}
        onClick={e => e.stopPropagation()}
      >
        <div className="sk-new-inst-head">
          <h2>Nueva instancia</h2>
          <button type="button" className="sk-modal-close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="sk-min-identity">
          <label
            className="sk-min-avatar"
            style={{ background: presetMeta.bg, color: presetMeta.fg }}
            title="Clic para subir icono"
          >
            {customIcon ? (
              <img src={customIcon} alt="Icono" />
            ) : (
              <span>{presetMeta.short}</span>
            )}
            <span className="sk-min-avatar-hover">
              <Upload size={14} />
            </span>
            <input type="file" accept="image/*" onChange={handleFileChange} hidden />
          </label>

          <div className="sk-min-identity-fields">
            <input
              className="sk-input"
              value={name}
              maxLength={35}
              placeholder={`Nombre (auto: ${loader} ${currentVersion})`}
              onChange={e => setName(e.target.value)}
              autoFocus
            />

            <div className="sk-min-swatches">
              {INSTANCE_ICON_PRESETS.map(p => (
                <button
                  key={p.id}
                  type="button"
                  title={p.label}
                  className={`sk-min-swatch ${!customIcon && iconPreset === p.id ? "active" : ""}`}
                  style={{ background: p.bg, color: p.fg }}
                  onClick={() => {
                    setCustomIcon(null);
                    setIconPreset(p.id);
                  }}
                >
                  {p.short}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="sk-field-group" style={{ marginBottom: 0 }}>
          <div className="sk-field-label-row">
            <span>Versión de Minecraft</span>
            <label className="sk-field-subtoggle" style={{ cursor: "pointer" }}>
              <span>Snapshots</span>
              <button
                type="button"
                className={`sk-switch ${showSnapshots ? "on" : ""}`}
                style={{ transform: "scale(0.82)" }}
                onClick={() => setShowSnapshots(!showSnapshots)}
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
                : visibleVersions.length === 0
                ? [{ value: currentVersion, label: currentVersion }]
                : visibleVersions.map(v => ({
                    value: v.id,
                    label: v.version_type !== "release" ? `${v.id} (${v.version_type})` : v.id
                  }))
            }
          />
        </div>

        <div className="sk-field-group" style={{ marginBottom: 0 }}>
          <div className="sk-field-label-row">
            <span>Cargador</span>
          </div>
          <div className="sk-loader-pills-row">
            {LOADERS.map(ld => (
              <button
                key={ld.id}
                type="button"
                className={`sk-loader-pill-btn ${loader === ld.id ? "active" : ""}`}
                onClick={() => setLoader(ld.id)}
              >
                <span className="sk-loader-dot" style={{ background: ld.dot }} />
                <span>{ld.id}</span>
              </button>
            ))}
          </div>
        </div>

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
            <span>Iniciar al crear</span>
          </label>

          <div className="sk-inline-controls">
            <button type="button" className="sk-cancel-btn" style={{ height: 35 }} onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="sk-save-btn" style={{ height: 35, display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Plus size={14} /> Crear
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}