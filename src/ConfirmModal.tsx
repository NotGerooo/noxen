import { useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  danger = true,
  onConfirm,
  onCancel
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="sk-modal-backdrop" style={{ zIndex: 1800 }} onClick={onCancel}>
      <div className="sk-confirm-modal" onClick={e => e.stopPropagation()}>
        <div className="sk-new-inst-head">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div className={`sk-confirm-badge ${danger ? "danger" : "accent"}`}>
              <AlertTriangle size={17} />
            </div>
            <h2 style={{ fontSize: 16 }}>{title}</h2>
          </div>
          <button type="button" className="sk-modal-close" onClick={onCancel}>
            <X size={15} />
          </button>
        </div>

        <p className="sk-confirm-msg">{message}</p>

        <div className="sk-new-inst-foot" style={{ paddingTop: 12 }}>
          <span />
          <div className="sk-inline-controls">
            <button type="button" className="sk-cancel-btn" style={{ height: 35 }} onClick={onCancel}>
              {cancelLabel}
            </button>
            <button
              type="button"
              className={danger ? "sk-danger-btn" : "sk-save-btn"}
              style={{ height: 35 }}
              onClick={onConfirm}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}