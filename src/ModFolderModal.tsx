import { X } from "lucide-react";
import { FOLDER_CATEGORIES, type ModFolderCategory } from "./modFoldersTypes";

type Props = {
  open: boolean; editingFolderId: string | null; folderNameDraft: string;
  folderCategoryDraft: ModFolderCategory; folderDescDraft: string; targetCount: number;
  onChangeName: (v: string) => void; onChangeCategory: (cat: ModFolderCategory, defaultDesc: string) => void;
  onChangeDesc: (v: string) => void; onSave: () => void; onClose: () => void;
};

export default function ModFolderModal({
  open, editingFolderId, folderNameDraft, folderCategoryDraft, folderDescDraft, targetCount,
  onChangeName, onChangeCategory, onChangeDesc, onSave, onClose
}: Props) {
  if (!open) return null;
  return (
    <div className="sk-modal-backdrop" onClick={onClose}>
      <div className="sk-new-inst-modal" onClick={e => e.stopPropagation()}>
        <div className="sk-new-inst-head">
          <h2>{editingFolderId ? "Editar carpeta de mods" : "Nueva carpeta de mods"}</h2>
          <button type="button" className="sk-modal-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: "var(--nx-text-muted)" }}>Nombre de la carpeta</label>
            <input className="sk-input" autoFocus placeholder="Ej. Rendimiento base, Librerias..." value={folderNameDraft} onChange={e => onChangeName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") onSave(); }} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: "var(--nx-text-muted)" }}>Tipo / Proposito</label>
            <div className="sk-folder-cat-grid">
              {FOLDER_CATEGORIES.map(cat => (
                <button key={cat.id} type="button" className={`sk-folder-cat-chip ${folderCategoryDraft === cat.id ? "active" : ""}`} onClick={() => onChangeCategory(cat.id, cat.desc)}>
                  <span className="sk-folder-cat-dot" style={{ background: cat.color }} />
                  <span>{cat.label}</span>
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: "var(--nx-text-muted)" }}>Que contiene / descripcion (opcional)</label>
            <input className="sk-input" placeholder="Ej. Mods de FPS, dependencias de Fabric..." value={folderDescDraft} onChange={e => onChangeDesc(e.target.value)} onKeyDown={e => { if (e.key === "Enter") onSave(); }} />
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="sk-btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="button" className="sk-add-btn" onClick={onSave}>{editingFolderId ? "Guardar cambios" : `Crear carpeta (${targetCount})`}</button>
        </div>
      </div>
    </div>
  );
}
