import { useState, type ChangeEvent } from "react";
import { Check, RotateCcw, Upload, X } from "lucide-react";
import {
  INSTANCE_ICON_PRESETS,
  getPresetMeta,
  resizeImageToDataUrl
} from "./instanceIcons";

interface IconPickerModalProps {
  title?: string;
  initialPreset?: string;
  initialCustomIcon: string | null;
  onSave: (presetId: string, customDataUrl: string | null) => void;
  onClose: () => void;
}

export default function IconPickerModal({
  title = "Icono de la instancia",
  initialPreset = "oak",
  initialCustomIcon,
  onSave,
  onClose
}: IconPickerModalProps) {
  const [presetId, setPresetId] = useState(initialPreset);
  const [customIcon, setCustomIcon] = useState<string | null>(initialCustomIcon);
  const [error, setError] = useState("");

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setCustomIcon(dataUrl);
    } catch {
      setError("No se pudo procesar la imagen seleccionada.");
    }
  };

  const presetMeta = getPresetMeta(presetId);

  return (
    <div className="sk-modal-backdrop" style={{ zIndex: 1700 }} onClick={onClose}>
      <div className="sk-icon-modal" onClick={e => e.stopPropagation()}>
        <div className="sk-new-inst-head">
          <h2>{title}</h2>
          <button type="button" className="sk-modal-close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="sk-icon-modal-preview-row">
          <div
            className="sk-icon-picker-box"
            style={{ background: presetMeta.bg, color: presetMeta.fg }}
          >
            {customIcon ? <img src={customIcon} alt="Preview" /> : <span>{presetMeta.short}</span>}
          </div>

          <div className="sk-icon-modal-actions">
            <label className="sk-btn-secondary" style={{ cursor: "pointer", position: "relative" }}>
              <Upload size={14} />
              <span>Subir imagen</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleFile}
                style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
              />
            </label>

            {customIcon && (
              <button
                type="button"
                className="sk-btn-secondary"
                onClick={() => setCustomIcon(null)}
              >
                <RotateCcw size={13} />
                <span>Usar icono predefinido</span>
              </button>
            )}
          </div>
        </div>

        <div>
          <div className="sk-filter-label" style={{ marginBottom: 10 }}>
            Iconos predefinidos
          </div>
          <div className="sk-icon-preset-grid">
            {INSTANCE_ICON_PRESETS.map(p => {
              const active = !customIcon && presetId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`sk-icon-preset-tile ${active ? "active" : ""}`}
                  onClick={() => {
                    setCustomIcon(null);
                    setPresetId(p.id);
                  }}
                >
                  <div className="sk-icon-preset-swatch" style={{ background: p.bg, color: p.fg }}>
                    {p.short}
                  </div>
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error && <div className="nx-inline-error">{error}</div>}

        <div className="sk-new-inst-foot">
          <span />
          <div className="sk-inline-controls">
            <button type="button" className="sk-cancel-btn" style={{ height: 36 }} onClick={onClose}>
              Cancelar
            </button>
            <button
              type="button"
              className="sk-save-btn"
              style={{ height: 36 }}
              onClick={() => {
                onSave(presetId, customIcon);
                onClose();
              }}
            >
              <Check size={14} />
              <span>Aplicar icono</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}