import React from "react";
import { ArrowLeftRight, ArrowUpCircle, ChevronDown, ChevronUp, ExternalLink, GripVertical, LoaderCircle, Package, Trash2, TriangleAlert, X } from "lucide-react";
import type { InstalledContentItem } from "./InstanceContentBrowser";
import { type AvailableUpdate, formatSourceLabel, getItemSource } from "./modFoldersTypes";

function RowSourceCornerBadge({ source }: { source: "modrinth" | "curseforge" }) {
  const isCf = source === "curseforge";
  return (
    <span className={`sk-source-corner ${isCf ? "cf" : "mr"}`} title={`Fuente: ${formatSourceLabel(source)}`}>
      {isCf ? (
        <svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M18.9 7.1h-4.7V4.7H4.7v3.6H2.3v3.5h2.4v.4c0 2.7 1.8 4.9 4.3 5.5v2.6h6v-2.6c2.5-.6 4.3-2.8 4.3-5.5V9.5h2.4V7.1h-2.8zm-1.9 4.8c0 2-1.6 3.6-3.6 3.6h-2.8c-2 0-3.6-1.6-3.6-3.6V9.1h10v2.8z" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M12 2L3.3 7v10L12 22l8.7-5V7L12 2zm4.8 11.4l-2.1 1.2-2.7-1.6v3.1L9.5 17.5V11l2.5-1.4 4.8 2.8v1z" /></svg>
      )}
    </span>
  );
}

export type ModItemRowProps = {
  item: InstalledContentItem; itemKey: string; selectMode: boolean; checked: boolean;
  incompatible: boolean; compatReason: string; pendingUpdate?: AvailableUpdate;
  isUpdatingThis: boolean; updatingAll: boolean; refreshingMods: boolean; enrichingIcons: boolean;
  folderId: string | null; folderIndex?: number; folderTotal?: number;
  isDraggingThis: boolean; dropPosition: "before" | "after" | null;
  onStartPointerDrag: (e: React.PointerEvent, itemKey: string, sourceFolderId: string | null, label: string) => void;
  onToggleSelect: (itemId: string) => void;
  onApplyUpdate: (item: InstalledContentItem, update: AvailableUpdate) => void;
  onMoveInFolder: (folderId: string, itemKey: string, dir: -1 | 1) => void;
  onOpenChangeVersion: (item: InstalledContentItem) => void;
  onOpenExternalPage: (item: InstalledContentItem) => void;
  onToggleEnabled: (item: InstalledContentItem) => void;
  onRemoveFromFolder: (folderId: string, itemKey: string) => void;
  onRemoveItem: (item: InstalledContentItem) => void;
};

function ModItemRowComponent({
  item, itemKey, selectMode, checked, incompatible, compatReason, pendingUpdate,
  isUpdatingThis, updatingAll, refreshingMods, enrichingIcons, folderId, folderIndex,
  folderTotal, isDraggingThis, dropPosition, onStartPointerDrag, onToggleSelect,
  onApplyUpdate, onMoveInFolder, onOpenChangeVersion, onOpenExternalPage,
  onToggleEnabled, onRemoveFromFolder, onRemoveItem
}: ModItemRowProps) {
  const itemSource = getItemSource(item);
  const hasFolderCtx = folderId !== null && folderIndex !== undefined && folderTotal !== undefined;
  const dropClass = dropPosition === "before" ? "drop-before" : dropPosition === "after" ? "drop-after" : "";
  return (
    <div
      className={`sk-mod-item ${!item.enabled ? "disabled" : ""} ${incompatible ? "incompatible" : ""} ${checked ? "selected" : ""} ${isDraggingThis ? "dragging" : ""} ${dropClass}`}
      data-drop-mod-key={itemKey}
      data-drop-mod-folder={folderId ?? ""}
      onPointerDown={e => onStartPointerDrag(e, itemKey, folderId, item.name)}
    >
      <div className="sk-mod-left">
        <span className="sk-drag-grip" title="Arrastrar para mover a una carpeta o reordenar" aria-hidden="true"><GripVertical size={14} /></span>
        {selectMode && (
          <button type="button" className={`sk-check-box ${checked ? "checked" : ""}`} onClick={e => { e.stopPropagation(); onToggleSelect(item.id); }} aria-label={checked ? "Deseleccionar" : "Seleccionar"} aria-pressed={checked}>
            {checked && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
          </button>
        )}
        <div className="sk-mod-thumb-wrap">
          <div className={`sk-mod-thumb ${refreshingMods || isUpdatingThis || (enrichingIcons && !item.iconUrl) ? "reloading" : ""}`}>
            {item.iconUrl ? <img src={item.iconUrl} alt={item.name} /> : <Package size={18} />}
            {(refreshingMods || isUpdatingThis || (enrichingIcons && !item.iconUrl)) && <div className="sk-thumb-reload-overlay"><LoaderCircle size={14} className="mods-spinner" /></div>}
          </div>
          {itemSource && <RowSourceCornerBadge source={itemSource} />}
        </div>
        <div className="sk-mod-copy">
          <div className="sk-mod-title-line">
            <strong>{item.name}</strong>
            <span className="sk-mod-ver-pill">{item.versionLabel}</span>
            {incompatible && <span className="sk-mod-incompat-pill"><TriangleAlert size={11} /> Incompatible</span>}
            {!incompatible && pendingUpdate && <span className="sk-mod-outdated-pill">Más reciente en {formatSourceLabel(pendingUpdate.source)} → {pendingUpdate.versionNumber}</span>}
          </div>
          <small>{incompatible ? `${compatReason} · ${item.fileName}` : item.description || `${item.fileName} · por ${item.author}`}</small>
        </div>
      </div>
      <div className="sk-mod-actions">
        {pendingUpdate && incompatible ? (
          <button type="button" className="sk-mod-fix-btn" disabled={isUpdatingThis || updatingAll} onClick={() => onApplyUpdate(item, pendingUpdate)} title={`Instalar ${pendingUpdate.versionNumber} (${formatSourceLabel(pendingUpdate.source)}) y borrar ${item.fileName}`}>
            {isUpdatingThis ? <LoaderCircle size={13} className="mods-spinner" /> : <ArrowUpCircle size={14} />}
            <span>Instalar {pendingUpdate.versionNumber} ({pendingUpdate.source === "curseforge" ? "CF" : "MR"})</span>
          </button>
        ) : pendingUpdate ? (
          <button type="button" className="sk-mod-update-btn" disabled={isUpdatingThis || updatingAll} onClick={() => onApplyUpdate(item, pendingUpdate)} title={`Instalar ${pendingUpdate.versionNumber} desde ${formatSourceLabel(pendingUpdate.source)} y borrar la anterior`}>
            {isUpdatingThis ? <LoaderCircle size={14} className="mods-spinner" /> : <ArrowUpCircle size={15} />}
          </button>
        ) : null}
        {hasFolderCtx && (
          <div className="sk-order-pair">
            <button type="button" className="sk-action-icon" disabled={folderIndex === 0} onClick={() => onMoveInFolder(folderId, itemKey, -1)} title="Subir orden"><ChevronUp size={13} /></button>
            <button type="button" className="sk-action-icon" disabled={folderIndex >= folderTotal - 1} onClick={() => onMoveInFolder(folderId, itemKey, 1)} title="Bajar orden"><ChevronDown size={13} /></button>
          </div>
        )}
        <button type="button" className="sk-action-icon" onClick={() => onOpenChangeVersion(item)} title="Cambiar versión"><ArrowLeftRight size={14} /></button>
        <button type="button" className="sk-action-icon" onClick={() => onOpenExternalPage(item)} title={itemSource === "curseforge" ? "Ver en CurseForge" : itemSource === "modrinth" ? "Ver en Modrinth" : "Ver pagina del mod"}><ExternalLink size={14} /></button>
        <button type="button" className={`sk-switch ${item.enabled ? "on" : ""}`} onClick={() => onToggleEnabled(item)} title={item.enabled ? "Desactivar" : "Activar"}><span className="sk-switch-thumb" /></button>
        {folderId !== null && <button type="button" className="sk-action-icon" onClick={() => onRemoveFromFolder(folderId, itemKey)} title="Sacar de esta carpeta"><X size={13} /></button>}
        <button type="button" className="sk-action-icon danger" onClick={() => onRemoveItem(item)} title="Eliminar"><Trash2 size={14} /></button>
      </div>
    </div>
  );
}

const ModItemRow = React.memo(ModItemRowComponent);
export default ModItemRow;
