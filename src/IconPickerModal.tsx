import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { Search, Upload, X } from "lucide-react";
import { INSTANCE_ICON_PRESETS, resizeImageToDataUrl } from "./instanceIcons";

interface IconPickerModalProps {
  title?: string;
  initialPreset?: string;
  initialCustomIcon: string | null;
  onSave: (presetId: string, customDataUrl: string | null) => void;
  onClose: () => void;
}

export default function IconPickerModal({
  title = "Elegir icono",
  initialPreset = "lectern",
  initialCustomIcon,
  onSave,
  onClose
}: IconPickerModalProps) {
  const [presetId, setPresetId] = useState(initialPreset);
  const [customIcon, setCustomIcon] = useState<string | null>(initialCustomIcon);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [, setTick] = useState(0);
  useEffect(() => { const fn = () => setTick(t => t + 1); window.addEventListener("noxen-icons-updated", fn); return () => window.removeEventListener("noxen-icons-updated", fn); }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return INSTANCE_ICON_PRESETS;
    return INSTANCE_ICON_PRESETS.filter(p =>
      `${p.label} ${p.id}`.toLowerCase().includes(q)
    );
  }, [search]);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setCustomIcon(dataUrl);
      onSave(presetId, dataUrl);
      onClose();
    } catch {
      setError("No se pudo procesar la imagen seleccionada.");
    }
  };

  return (
    <div className="sk-modal-backdrop" style={{ zIndex: 1700 }} onClick={onClose}>
      <div className="sk-icon-modal sk-icon-modal-grid" onClick={e => e.stopPropagation()}>
        <div className="sk-new-inst-head">
          <h2>{title}</h2>
          <button type="button" className="sk-modal-close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <label className="sk-lib-searchbar" style={{ height: 40 }}>
          <Search size={15} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar iconos..."
            autoFocus
          />
          {search && (
            <button type="button" className="sk-action-icon" onClick={() => setSearch("")}>
              <X size={13} />
            </button>
          )}
        </label>

        <div className="sk-icon-wall">
          <label className="sk-icon-tile sk-icon-tile-upload" title="Subir imagen personalizada">
            <Upload size={18} />
            <input type="file" accept="image/*" onChange={handleFile} hidden />
          </label>

          {filtered.map(p => {
            const active = !customIcon && presetId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                title={p.label}
                className={`sk-icon-tile ${active ? "active" : ""}`}
                style={{ background: p.bg, color: p.fg }}
                onClick={() => {
                  setCustomIcon(null);
                  setPresetId(p.id);
                  onSave(p.id, null);
                  onClose();
                }}
              >
                {p.svgDataUrl ? <img src={p.svgDataUrl} alt={p.label} /> : <span>{p.short}</span>}
              </button>
            );
          })}
        </div>

        {error && <div className="nx-inline-error">{error}</div>}

        <div className="sk-new-inst-foot">
          <span style={{ fontSize: 12, color: "var(--nx-text-dim)" }}>
            {filtered.length} iconos
          </span>
          <button type="button" className="sk-cancel-btn" style={{ height: 34 }} onClick={onClose}>
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}