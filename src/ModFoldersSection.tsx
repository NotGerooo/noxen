import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronUp, Edit3, Folder, GripVertical, Layers, Package, Trash2 } from "lucide-react";
import type { InstalledContentItem } from "./InstanceContentBrowser";
import type { InstanceItem } from "./InstanceSettingsModal";
import { type AvailableUpdate, FOLDER_CATEGORIES, type ModFolderItem, normalizeModFileKey } from "./modFoldersTypes";
import ModItemRow from "./ModItemRow";

type DragMeta = { kind: "mod" | "folder"; itemKey?: string; sourceFolderId?: string | null; folderId?: string; label: string; startX: number; startY: number; active: boolean };
type DropTarget =
  | { kind: "folder"; folderId: string }
  | { kind: "mod-in-folder"; folderId: string; targetItemKey: string; pos: "before" | "after" }
  | { kind: "loose"; targetLooseKey?: string; pos?: "before" | "after" }
  | { kind: "loose-reorder"; targetLooseKey: string; pos: "before" | "after" }
  | { kind: "folder-reorder"; targetFolderId: string; pos: "before" | "after" };
type DragVisual = { kind: "mod" | "folder"; label: string; sourceFolderId: string | null; itemKey?: string; folderId?: string; x: number; y: number };

type Props = {
  activeInstance: InstanceItem; isModpackInst: boolean; filteredItems: InstalledContentItem[];
  folderList: ModFolderItem[]; contentSearch: string; selectMode: boolean; selectedItemIds: string[];
  unusedLibraryMap: Record<string, boolean>; updatesMap: Record<string, AvailableUpdate>; updatingItemIds: Record<string, boolean>;
  updatingAll: boolean; refreshingMods: boolean; enrichingIcons: boolean;
  getItemCompat: (item: InstalledContentItem, inst: InstanceItem) => { incompatible: boolean; reason: string };
  onToggleSelect: (itemId: string) => void;
  onApplyUpdate: (item: InstalledContentItem, update: AvailableUpdate) => void;
  onOpenChangeVersion: (item: InstalledContentItem) => void;
  onOpenExternalPage: (item: InstalledContentItem) => void;
  onOpenModDetail?: (item: InstalledContentItem) => void;
  onToggleEnabled: (item: InstalledContentItem) => void;
  onRemoveItem: (item: InstalledContentItem) => void;
  onMoveInFolder: (folderId: string, itemKey: string, dir: -1 | 1) => void;
  onRemoveFromFolder: (folderId: string, itemKey: string) => void;
  onToggleFolderCollapsed: (folderId: string) => void;
  onMoveFolderOrder: (folderId: string, dir: -1 | 1) => void;
  onEditFolder: (folder: ModFolderItem) => void;
  onUngroupFolder: (folderId: string) => void;
  onToggleFolderItems: (targetEnabled: boolean, folderItems: InstalledContentItem[]) => void | Promise<void>;
  onRequestDeleteFolder: (folder: ModFolderItem) => void;
  onDropModToFolder: (itemKey: string, sourceFolderId: string | null, targetFolderId: string, targetItemKey?: string, insertAfter?: boolean) => void;
  onDropModToLoose: (itemKey: string, sourceFolderId: string, targetLooseKey?: string, insertAfter?: boolean) => void;
  onReorderLooseMod: (itemKey: string, targetItemKey: string, insertAfter: boolean) => void;
  onReorderFolder: (draggedFolderId: string, targetFolderId: string, insertAfter: boolean) => void;
};

export default function ModFoldersSection({
  activeInstance, isModpackInst, filteredItems, folderList, contentSearch, selectMode, selectedItemIds,
  unusedLibraryMap, updatesMap, updatingItemIds, updatingAll, refreshingMods, enrichingIcons, getItemCompat,
  onToggleSelect, onApplyUpdate, onOpenChangeVersion, onOpenExternalPage, onOpenModDetail, onToggleEnabled,
  onRemoveItem, onMoveInFolder, onRemoveFromFolder, onToggleFolderCollapsed, onMoveFolderOrder,
  onEditFolder, onUngroupFolder, onToggleFolderItems, onRequestDeleteFolder,
  onDropModToFolder, onDropModToLoose, onReorderLooseMod, onReorderFolder
}: Props) {
  const selectedSet = useMemo(() => new Set(selectedItemIds), [selectedItemIds]);
  const filteredByKey = useMemo(() => new Map(filteredItems.map(it => [normalizeModFileKey(it.fileName), it])), [filteredItems]);
  const assignedKeys = useMemo(() => new Set(folderList.flatMap(f => f.itemKeys)), [folderList]);
  const visibleFolders = useMemo(
    () => folderList.map(folder => ({ folder, folderItems: folder.itemKeys.map(k => filteredByKey.get(k)).filter((it): it is InstalledContentItem => !!it) })).filter(e => e.folderItems.length > 0),
    [folderList, filteredByKey]
  );
  const looseFilteredItems = useMemo(() => filteredItems.filter(it => !assignedKeys.has(normalizeModFileKey(it.fileName))), [filteredItems, assignedKeys]);

  const dragMetaRef = useRef<DragMeta | null>(null);
  const dropTargetRef = useRef<DropTarget | null>(null);
  const suppressClickUntilRef = useRef(0);
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const handlersRef = useRef({ onDropModToFolder, onDropModToLoose, onReorderLooseMod, onReorderFolder });
  handlersRef.current = { onDropModToFolder, onDropModToLoose, onReorderLooseMod, onReorderFolder };

  const clearDragState = useCallback(() => {
    dragMetaRef.current = null;
    dropTargetRef.current = null;
    setDragVisual(null);
    setDropTarget(null);
    document.body.classList.remove("nx-dragging-mods");
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const meta = dragMetaRef.current;
      if (!meta) return;
      if (!meta.active) {
        if (Math.hypot(e.clientX - meta.startX, e.clientY - meta.startY) < 6) return;
        meta.active = true;
        document.body.classList.add("nx-dragging-mods");
      }
      const sc = document.querySelector(".sk-center");
      if (sc instanceof HTMLElement) {
        const sr = sc.getBoundingClientRect();
        if (e.clientY < sr.top + 56) sc.scrollTop -= 10;
        else if (e.clientY > sr.bottom - 56) sc.scrollTop += 10;
      }
      setDragVisual({ kind: meta.kind, label: meta.label, sourceFolderId: meta.sourceFolderId ?? null, itemKey: meta.itemKey, folderId: meta.folderId, x: e.clientX, y: e.clientY });
      const els = document.elementsFromPoint(e.clientX, e.clientY);
      let nextDrop: DropTarget | null = null;
      if (meta.kind === "mod" && meta.itemKey) {
        const modEl = els.find(el => el.hasAttribute("data-drop-mod-key")) as HTMLElement | undefined;
        if (modEl) {
          const targetKey = modEl.getAttribute("data-drop-mod-key") || "";
          const targetFolderId = modEl.getAttribute("data-drop-mod-folder") || "";
          const rect = modEl.getBoundingClientRect();
          const pos: "before" | "after" = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
          if (targetFolderId) {
            if (targetKey !== meta.itemKey || meta.sourceFolderId !== targetFolderId) {
              nextDrop = { kind: "mod-in-folder", folderId: targetFolderId, targetItemKey: targetKey, pos };
            }
          } else if (meta.sourceFolderId) {
            nextDrop = { kind: "loose", targetLooseKey: targetKey, pos };
          } else if (targetKey && targetKey !== meta.itemKey) {
            nextDrop = { kind: "loose-reorder", targetLooseKey: targetKey, pos };
          }
        } else {
          const folderEl = els.find(el => el.hasAttribute("data-drop-folder-id")) as HTMLElement | undefined;
          if (folderEl) {
            const fid = folderEl.getAttribute("data-drop-folder-id") || "";
            if (fid && fid !== meta.sourceFolderId) nextDrop = { kind: "folder", folderId: fid };
          } else if (meta.sourceFolderId && els.some(el => el.hasAttribute("data-drop-loose-zone"))) {
            nextDrop = { kind: "loose" };
          }
        }
      } else if (meta.kind === "folder" && meta.folderId) {
        const folderEl = els.find(el => el.hasAttribute("data-drop-folder-id")) as HTMLElement | undefined;
        if (folderEl) {
          const fid = folderEl.getAttribute("data-drop-folder-id") || "";
          if (fid && fid !== meta.folderId) {
            const rect = folderEl.getBoundingClientRect();
            const pos: "before" | "after" = e.clientY < rect.top + rect.height / 2 ? "before" : "after";
            nextDrop = { kind: "folder-reorder", targetFolderId: fid, pos };
          }
        }
      }
      dropTargetRef.current = nextDrop;
      setDropTarget(nextDrop);
    };
    const onPointerUp = () => {
      const meta = dragMetaRef.current;
      if (!meta) return;
      const dt = dropTargetRef.current;
      const wasActive = meta.active;
      clearDragState();
      if (!wasActive) return;
      suppressClickUntilRef.current = Date.now() + 180;
      if (!dt) return;
      if (meta.kind === "mod" && meta.itemKey) {
        if (dt.kind === "folder") handlersRef.current.onDropModToFolder(meta.itemKey, meta.sourceFolderId ?? null, dt.folderId);
        else if (dt.kind === "mod-in-folder") handlersRef.current.onDropModToFolder(meta.itemKey, meta.sourceFolderId ?? null, dt.folderId, dt.targetItemKey, dt.pos === "after");
        else if (dt.kind === "loose" && meta.sourceFolderId) handlersRef.current.onDropModToLoose(meta.itemKey, meta.sourceFolderId, dt.targetLooseKey, dt.pos === "after");
        else if (dt.kind === "loose-reorder") handlersRef.current.onReorderLooseMod(meta.itemKey, dt.targetLooseKey, dt.pos === "after");
      } else if (meta.kind === "folder" && meta.folderId && dt.kind === "folder-reorder") {
        handlersRef.current.onReorderFolder(meta.folderId, dt.targetFolderId, dt.pos === "after");
      }
    };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape" && dragMetaRef.current) clearDragState(); };
    const onCaptureClick = (e: MouseEvent) => { if (Date.now() < suppressClickUntilRef.current) { e.stopPropagation(); e.preventDefault(); } };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", clearDragState);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("click", onCaptureClick, true);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", clearDragState);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("click", onCaptureClick, true);
      document.body.classList.remove("nx-dragging-mods");
    };
  }, [clearDragState]);

  const handleStartModPointerDrag = useCallback((e: React.PointerEvent, itemKey: string, sourceFolderId: string | null, label: string) => {
    if (e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest("button, input, a, select, label, .sk-switch, .sk-check-box, .sk-action-icon, .sk-mod-fix-btn, .sk-mod-update-btn")) return;
    dragMetaRef.current = { kind: "mod", itemKey, sourceFolderId, label, startX: e.clientX, startY: e.clientY, active: false };
  }, []);

  const handleStartFolderPointerDrag = (e: React.PointerEvent, folder: ModFolderItem) => {
    if (e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest("button, input, a, .sk-switch, .sk-action-icon, .sk-folder-collapse-btn")) return;
    dragMetaRef.current = { kind: "folder", folderId: folder.id, label: folder.name, startX: e.clientX, startY: e.clientY, active: false };
  };

  const renderRow = (item: InstalledContentItem, folderId: string | null, folderIndex?: number, folderTotal?: number) => {
    const itemKey = normalizeModFileKey(item.fileName);
    const compat = isModpackInst ? { incompatible: false, reason: "" } : getItemCompat(item, activeInstance);
    const pendingUpdate = isModpackInst ? undefined : updatesMap[item.id];
    const isDraggingThis = dragVisual?.kind === "mod" && dragVisual.itemKey === itemKey && (dragVisual.sourceFolderId ?? null) === folderId;
    let dropPosition: "before" | "after" | null = null;
    if (dropTarget?.kind === "mod-in-folder" && dropTarget.folderId === folderId && dropTarget.targetItemKey === itemKey) dropPosition = dropTarget.pos;
    else if (dropTarget?.kind === "loose-reorder" && folderId === null && dropTarget.targetLooseKey === itemKey) dropPosition = dropTarget.pos;
    else if (dropTarget?.kind === "loose" && folderId === null && dropTarget.targetLooseKey === itemKey && dropTarget.pos) dropPosition = dropTarget.pos;
    return (
      <ModItemRow key={item.id} item={item} itemKey={itemKey} selectMode={selectMode} checked={selectedSet.has(item.id)} incompatible={compat.incompatible} compatReason={compat.reason} unusedLibrary={!!unusedLibraryMap[item.id]} pendingUpdate={pendingUpdate} isUpdatingThis={!!updatingItemIds[item.id]} updatingAll={updatingAll} refreshingMods={refreshingMods} enrichingIcons={enrichingIcons} folderId={folderId} folderIndex={folderIndex} folderTotal={folderTotal} isDraggingThis={isDraggingThis} dropPosition={dropPosition} onStartPointerDrag={handleStartModPointerDrag} onToggleSelect={onToggleSelect} onApplyUpdate={onApplyUpdate} onMoveInFolder={onMoveInFolder} onOpenChangeVersion={onOpenChangeVersion} onOpenExternalPage={onOpenExternalPage} onOpenModDetail={onOpenModDetail} onToggleEnabled={onToggleEnabled} onRemoveFromFolder={onRemoveFromFolder} onRemoveItem={onRemoveItem} />
    );
  };

  return (
    <>
      {visibleFolders.map(({ folder, folderItems }, fIdx) => {
        const catMeta = FOLDER_CATEGORIES.find(c => c.id === folder.category) ?? FOLDER_CATEGORIES[0];
        const stacked = folderItems.slice(0, 4);
        const extraCount = Math.max(0, folderItems.length - stacked.length);
        const enabledCount = folderItems.filter(it => it.enabled).length;
        const allEnabled = enabledCount > 0 && enabledCount === folderItems.length;
        const isCollapsed = !contentSearch.trim() && folder.collapsed;
        const isFolderDragOver = (dropTarget?.kind === "folder" || dropTarget?.kind === "mod-in-folder") && dropTarget.folderId === folder.id;
        const isDraggingFolder = dragVisual?.kind === "folder" && dragVisual.folderId === folder.id;
        const reorderCls = dropTarget?.kind === "folder-reorder" && dropTarget.targetFolderId === folder.id ? (dropTarget.pos === "before" ? "folder-drop-before" : "folder-drop-after") : "";
        return (
          <section key={folder.id} data-drop-folder-id={folder.id} className={`sk-mod-folder-card ${isCollapsed ? "collapsed" : ""} ${isFolderDragOver ? "drag-over" : ""} ${isDraggingFolder ? "dragging" : ""} ${reorderCls}`} style={{ borderLeft: `3px solid ${catMeta.color}` }}>
            <header className="sk-mod-folder-head" onPointerDown={e => handleStartFolderPointerDrag(e, folder)} onClick={() => onToggleFolderCollapsed(folder.id)}>
              <div className="sk-mod-folder-head-left">
                <span className="sk-drag-grip" title="Arrastrar para reordenar carpeta" aria-hidden="true"><GripVertical size={14} /></span>
                <button type="button" className="sk-folder-collapse-btn" onClick={e => { e.stopPropagation(); onToggleFolderCollapsed(folder.id); }} title={isCollapsed ? "Expandir carpeta" : "Contraer carpeta"}>{isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}</button>
                <div className="sk-folder-icon-stack">
                  {stacked.map((it, idx) => <div key={it.id} className="sk-folder-stack-item" style={{ zIndex: idx + 1 }} title={it.name}>{it.iconUrl ? <img src={it.iconUrl} alt={it.name} /> : <Package size={14} />}</div>)}
                  {extraCount > 0 && <div className="sk-folder-stack-more" style={{ zIndex: stacked.length + 1 }}>+{extraCount}</div>}
                </div>
                <div className="sk-mod-folder-meta">
                  <div className="sk-mod-folder-title-row">
                    <strong>{folder.name}</strong>
                    <span className="sk-folder-cat-pill" style={{ background: catMeta.bg, color: catMeta.color, borderColor: `${catMeta.color}44` }}>{catMeta.label}</span>
                    <span className="sk-folder-count-pill">{enabledCount}/{folderItems.length} activos</span>
                  </div>
                  {folder.description && <span className="sk-mod-folder-desc">{folder.description}</span>}
                </div>
              </div>
              <div className="sk-mod-folder-actions" onClick={e => e.stopPropagation()}>
                <div className="sk-order-pair">
                  <button type="button" className="sk-action-icon" disabled={fIdx === 0} onClick={() => onMoveFolderOrder(folder.id, -1)} title="Subir carpeta"><ChevronUp size={14} /></button>
                  <button type="button" className="sk-action-icon" disabled={fIdx >= visibleFolders.length - 1} onClick={() => onMoveFolderOrder(folder.id, 1)} title="Bajar carpeta"><ChevronDown size={14} /></button>
                </div>
                <button type="button" className="sk-action-icon" onClick={() => onEditFolder(folder)} title="Editar carpeta"><Edit3 size={14} /></button>
                <button type="button" className="sk-action-icon" onClick={() => onUngroupFolder(folder.id)} title="Desagrupar (saca los mods sin borrarlos)"><Layers size={14} /></button>
                <button type="button" className={`sk-switch ${allEnabled ? "on" : ""}`} onClick={() => void onToggleFolderItems(!allEnabled, folderItems)} title={allEnabled ? "Desactivar toda la carpeta" : "Activar toda la carpeta"}><span className="sk-switch-thumb" /></button>
                <button type="button" className="sk-action-icon danger" onClick={() => onRequestDeleteFolder(folder)} title="Eliminar carpeta y sus mods"><Trash2 size={14} /></button>
              </div>
            </header>
            {!isCollapsed && <div className="sk-mod-folder-body">{folderItems.map((it, mIdx) => renderRow(it, folder.id, mIdx, folderItems.length))}</div>}
          </section>
        );
      })}
      <div data-drop-loose-zone="true" className={`sk-loose-drop-zone ${dropTarget?.kind === "loose" ? "drag-over" : ""}`}>
        {looseFilteredItems.map(item => renderRow(item, null))}
        {visibleFolders.length > 0 && looseFilteredItems.length === 0 && dragVisual?.kind === "mod" && !!dragVisual.sourceFolderId && (
          <div className="sk-loose-drop-hint">Suelta aquí para sacar de la carpeta</div>
        )}
      </div>
      {dragVisual && createPortal(
        <div className="sk-drag-ghost" style={{ left: dragVisual.x, top: dragVisual.y }}>
          {dragVisual.kind === "folder" ? <Folder size={13} /> : <Package size={13} />}
          <span>{dragVisual.label}</span>
        </div>,
        document.body
      )}
    </>
  );
}
