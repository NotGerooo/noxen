import ModalPortal from "./ModalPortal";
import ModFolderModal from "./ModFolderModal";
import ConfirmModal from "./ConfirmModal";
import CreateInstanceModal, { type ImportedInstanceResult } from "./CreateInstanceModal";
import IconPickerModal from "./IconPickerModal";
import InstanceSettingsModal, { type InstanceItem, type MinecraftVersion } from "./InstanceSettingsModal";
import type { InstalledContentItem } from "./InstanceContentBrowser";
import type { ModFolderItem, ModFolderCategory, ModVersion } from "./modFoldersTypes";
import { Package, TriangleAlert, X } from "lucide-react";

type Props = {
  folderModalOpen: boolean;
  editingFolderId: string | null;
  folderNameDraft: string;
  folderCategoryDraft: ModFolderCategory;
  folderDescDraft: string;
  targetCount: number;
  onChangeName: (v: string) => void;
  onChangeCategory: (cat: ModFolderCategory, defaultDesc: string) => void;
  onChangeDesc: (v: string) => void;
  onSaveFolder: () => void;
  onCloseFolderModal: () => void;

  confirmDeleteFolder: ModFolderItem | null;
  onCloseDeleteFolder: () => void;
  onUngroupFolder: (id: string) => void;
  onConfirmDeleteFolderMods: (folder: ModFolderItem) => void;

  depDeletePrompt: { targets: InstalledContentItem[]; dependents: InstalledContentItem[]; clearBulk: boolean } | null;
  onCloseDepPrompt: () => void;
  onConfirmDepDelete: (targets: InstalledContentItem[], clearBulk: boolean) => void;
  getItemSource: (item: InstalledContentItem) => "modrinth" | "curseforge" | null;
  dependentsText: (deps: InstalledContentItem[]) => string;

  versionModalItem: InstalledContentItem | null;
  versionModalSource: "modrinth" | "curseforge";
  switchingVersionId: string | null;
  loadingItemVersions: boolean;
  itemVersions: ModVersion[];
  showAllVersionsInModal: boolean;
  activeInstance: InstanceItem | null;
  getItemCompatibility: (item: InstalledContentItem, inst: InstanceItem) => { incompatible: boolean; reason: string };
  isModVersionCompatible: (v: ModVersion, inst: InstanceItem, type: string) => boolean;
  onCloseVersionModal: () => void;
  onToggleShowAllVersions: React.Dispatch<React.SetStateAction<boolean>>;
  onSwitchItemVersion: (v: ModVersion) => void;
  onOpenChangeVersion: (item: InstalledContentItem, src: "modrinth" | "curseforge") => void;

  iconPickerForInstance: InstanceItem | null;
  customIcons: Record<string, string>;
  onSaveIconPicker: (preset: string, custom: string | null) => void;
  onCloseIconPicker: () => void;

  settingsModalInstance: InstanceItem | null;
  allInstances: InstanceItem[];
  versions: MinecraftVersion[];
  onSaveInstanceSettings: (updated: InstanceItem) => void;
  onRepairInstance: (inst: InstanceItem) => void;
  onDeleteInstance: (inst: InstanceItem) => void;
  onExportInstance: (inst: InstanceItem) => void;
  onCloseInstanceSettings: () => void;
  onToast?: (msg: string) => void;

  confirmDeleteInst: InstanceItem | null;
  onCancelDeleteInst: () => void;
  onConfirmDeleteInstNow: () => void;

  exportModalInst: InstanceItem | null;
  exporting: boolean;
  exportName: string;
  exportIncludeSaves: boolean;
  exportIncludeShots: boolean;
  onChangeExportName: (v: string) => void;
  onChangeExportSaves: React.Dispatch<React.SetStateAction<boolean>>;
  onChangeExportShots: React.Dispatch<React.SetStateAction<boolean>>;
  onCloseExportModal: () => void;
  onRunExportNoxen: () => void;

  showForm: boolean;
  defaultLoader: string;
  initialShowSnapshots: boolean;
  createModalMode: "create" | "import";
  onCreateInstance: (p: any) => void;
  onImportedInstance: (res: ImportedInstanceResult, launch: boolean) => void;
  onCloseCreateModal: () => void;
};

export default function ModalsContainer(props: Props) {
  return (
    <ModalPortal>
      <ModFolderModal
        open={props.folderModalOpen}
        editingFolderId={props.editingFolderId}
        folderNameDraft={props.folderNameDraft}
        folderCategoryDraft={props.folderCategoryDraft}
        folderDescDraft={props.folderDescDraft}
        targetCount={props.targetCount}
        onChangeName={props.onChangeName}
        onChangeCategory={(cat, desc) => { props.onChangeCategory(cat, desc); }}
        onChangeDesc={props.onChangeDesc}
        onSave={props.onSaveFolder}
        onClose={props.onCloseFolderModal}
      />

      {props.confirmDeleteFolder && (
        <div className="sk-modal-backdrop" onClick={props.onCloseDeleteFolder}>
          <div className="sk-new-inst-modal" style={{ width: "min(440px, 100%)" }} onClick={e => e.stopPropagation()}>
            <div className="sk-new-inst-head">
              <h2>Eliminar carpeta y sus mods</h2>
              <button type="button" className="sk-modal-close" onClick={props.onCloseDeleteFolder}><X size={16} /></button>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: "var(--nx-text-muted)", lineHeight: 1.5 }}>
              Se eliminarán permanentemente del disco los mods dentro de <strong>{props.confirmDeleteFolder.name}</strong>. Si solo quieres quitar el grupo sin borrar archivos, usa Desagrupar.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="sk-btn-secondary" onClick={() => { props.onUngroupFolder(props.confirmDeleteFolder!.id); props.onCloseDeleteFolder(); }}>
                Solo desagrupar
              </button>
              <button type="button" className="sk-danger-btn" style={{ height: 34, padding: "0 14px", borderRadius: 8, border: 0, fontSize: 12.5, fontWeight: 700 }} onClick={() => props.onConfirmDeleteFolderMods(props.confirmDeleteFolder!)}>
                Eliminar todo
              </button>
            </div>
          </div>
        </div>
      )}

      {props.depDeletePrompt && (
        <div className="sk-modal-backdrop" onClick={props.onCloseDepPrompt}>
          <div className="sk-pick-modal" onClick={e => e.stopPropagation()}>
            <div className="sk-pick-head">
              <div className="sk-pick-title-wrap">
                <div className="sk-pick-mod-icon-wrap">
                  <div className="sk-pick-mod-icon">
                    {props.depDeletePrompt.targets[0]?.iconUrl ? <img src={props.depDeletePrompt.targets[0].iconUrl} alt={props.depDeletePrompt.targets[0].name} /> : <Package size={20} />}
                  </div>
                  {(() => {
                    const first = props.depDeletePrompt.targets[0];
                    const depSrc = first ? props.getItemSource(first) : null;
                    return depSrc ? <span className={`sk-mod-source-badge ${depSrc}`} style={{ position: "absolute", right: -4, bottom: -4 }} /> : null;
                  })()}
                </div>
                <div>
                  <h2>{props.depDeletePrompt.targets.length === 1 ? `¿Eliminar ${props.depDeletePrompt.targets[0].name}?` : `¿Eliminar ${props.depDeletePrompt.targets.length} mods?`}</h2>
                  <p>Este mod es una dependencia necesaria · {props.activeInstance?.loader} {props.activeInstance?.version}</p>
                </div>
              </div>
              <button type="button" className="sk-modal-close" onClick={props.onCloseDepPrompt}><X size={16} /></button>
            </div>
            <div className="sk-modal-incompat-alert">
              <TriangleAlert size={15} />
              <span>
                <strong>{props.depDeletePrompt.targets.length === 1 ? props.depDeletePrompt.targets[0].name : `${props.depDeletePrompt.targets.length} elementos`}</strong> es necesario para {props.dependentsText(props.depDeletePrompt.dependents)}. Si lo eliminas, podrían fallar.
              </span>
            </div>
            <div className="sk-pick-list">
              {props.depDeletePrompt.dependents.map(dep => (
                <div key={dep.id} className="sk-pick-row sk-dep-req-row">
                  <div className="sk-pick-row-left">
                    <div className="sk-pick-inst-icon" style={{ background: "var(--nx-surface)", borderRadius: 9 }}>
                      {dep.iconUrl ? <img src={dep.iconUrl} alt={dep.name} /> : <Package size={16} />}
                    </div>
                    <div className="sk-pick-inst-info">
                      <strong>{dep.name}</strong>
                      <span>{dep.versionLabel} · {dep.fileName}</span>
                    </div>
                  </div>
                  <span className="sk-dep-req-badge">Requiere este mod</span>
                </div>
              ))}
            </div>
            <div className="sk-dep-modal-foot">
              <button type="button" className="sk-btn-secondary" onClick={props.onCloseDepPrompt}>Cancelar</button>
              <button type="button" className="sk-dep-danger-confirm" onClick={() => props.onConfirmDepDelete(props.depDeletePrompt!.targets, props.depDeletePrompt!.clearBulk)}>Eliminar de todos modos</button>
            </div>
          </div>
        </div>
      )}

      {props.versionModalItem && props.activeInstance && (
        <div className="sk-modal-backdrop" onClick={() => !props.switchingVersionId && props.onCloseVersionModal()}>
          <div className="sk-pick-modal" onClick={e => e.stopPropagation()}>
            <div className="sk-pick-head">
              <div className="sk-pick-title-wrap">
                <div className="sk-pick-mod-icon-wrap">
                  <div className="sk-pick-mod-icon">
                    {props.versionModalItem.iconUrl ? <img src={props.versionModalItem.iconUrl} alt={props.versionModalItem.name} /> : <Package size={20} />}
                  </div>
                  <span className={`sk-mod-source-badge ${props.versionModalSource}`} style={{ position: "absolute", right: -4, bottom: -4 }} />
                </div>
                <div>
                  <h2>Cambiar versión de {props.versionModalItem.name}</h2>
                  <p>Archivo instalado: {props.versionModalItem.fileName} · {props.activeInstance.loader} {props.activeInstance.version}</p>
                </div>
              </div>
              <button type="button" className="sk-modal-close" disabled={!!props.switchingVersionId} onClick={props.onCloseVersionModal}><X size={16} /></button>
            </div>

            {props.getItemCompatibility(props.versionModalItem, props.activeInstance).incompatible && (
              <div className="sk-modal-incompat-alert">
                <TriangleAlert size={15} />
                <span>El archivo instalado es incompatible: {props.getItemCompatibility(props.versionModalItem, props.activeInstance).reason}.</span>
              </div>
            )}

            <div className="sk-source-switch" style={{ width: "fit-content", minWidth: 230 }}>
              <button type="button" className={`src-mr ${props.versionModalSource === "modrinth" ? "active" : ""}`} disabled={!!props.switchingVersionId} onClick={() => props.onOpenChangeVersion(props.versionModalItem!, "modrinth")}>Modrinth</button>
              <button type="button" className={`src-cf ${props.versionModalSource === "curseforge" ? "active" : ""}`} disabled={!!props.switchingVersionId} onClick={() => props.onOpenChangeVersion(props.versionModalItem!, "curseforge")}>CurseForge</button>
            </div>

            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: "var(--nx-text-muted)" }}>
              <span>{props.showAllVersionsInModal ? `Mostrando todas (${props.itemVersions.length})` : `Compatibles con ${props.activeInstance.loader} ${props.activeInstance.version}`}</span>
              <label className="sk-field-subtoggle" style={{ cursor: "pointer" }}>
                <span>Mostrar todas las versiones</span>
                <button type="button" className={`sk-switch ${props.showAllVersionsInModal ? "on" : ""}`} style={{ transform: "scale(0.84)" }} onClick={() => props.onToggleShowAllVersions(v => !v)}><span className="sk-switch-thumb" /></button>
              </label>
            </div>

            <div className="sk-pick-list">
              {props.loadingItemVersions ? (
                <div className="mods-loading" style={{ minHeight: 140 }}>
                  <span>Cargando versiones de {props.versionModalSource === "curseforge" ? "CurseForge" : "Modrinth"}...</span>
                </div>
              ) : (() => {
                const filtered = props.showAllVersionsInModal ? props.itemVersions : props.itemVersions.filter(v => props.isModVersionCompatible(v, props.activeInstance!, props.versionModalItem!.type));
                if (filtered.length === 0) return <div className="sk-code-box">No hay versiones exactas para esta versión. Activa "Mostrar todas".</div>;
                return filtered.slice(0, 60).map(v => {
                  const isCompat = props.isModVersionCompatible(v, props.activeInstance!, props.versionModalItem!.type);
                  const isCurrent = v.id === props.versionModalItem!.versionId;
                  const busy = props.switchingVersionId === v.id;
                  return (
                    <button key={v.id} type="button" className={`sk-pick-row ${!isCompat ? "incompatible" : ""}`} disabled={isCurrent || !!props.switchingVersionId} onClick={() => props.onSwitchItemVersion(v)}>
                      <div className="sk-pick-inst-info">
                        <strong>{v.version_number} <span className="sk-mod-ver-pill">{v.version_type}</span></strong>
                        <span>MC: {v.game_versions.slice(0, 3).join(", ")} · {v.loaders.join(", ")}</span>
                      </div>
                      {busy ? <span>Cargando...</span> : isCurrent ? <span className="sk-pick-installed">Actual</span> : <span className="sk-pick-action-hint">Instalar</span>}
                    </button>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      {props.iconPickerForInstance && (
        <IconPickerModal
          initialPreset={props.iconPickerForInstance.icon_preset}
          initialCustomIcon={props.customIcons[props.iconPickerForInstance.id] ?? null}
          onSave={props.onSaveIconPicker}
          onClose={props.onCloseIconPicker}
        />
      )}

      {props.settingsModalInstance && (
        <InstanceSettingsModal
          allInstances={props.allInstances}
          instance={props.settingsModalInstance}
          versions={props.versions}
          onSave={props.onSaveInstanceSettings}
          onRepair={props.onRepairInstance}
          onDelete={props.onDeleteInstance}
          onExport={props.onExportInstance}
          onClose={props.onCloseInstanceSettings}
          onToast={props.onToast}
        />
      )}

      <ConfirmModal
        open={!!props.confirmDeleteInst}
        title="Eliminar instancia"
        message={`¿Eliminar "${props.confirmDeleteInst?.name ?? ""}" y todos sus archivos? Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar instancia"
        onCancel={props.onCancelDeleteInst}
        onConfirm={props.onConfirmDeleteInstNow}
      />

      {props.exportModalInst && (
        <div className="sk-modal-backdrop" onClick={() => !props.exporting && props.onCloseExportModal()}>
          <div className="sk-new-inst-modal sk-new-inst-min" onClick={e => e.stopPropagation()}>
            <div className="sk-new-inst-head">
              <h2>Exportar "{props.exportModalInst.name}" (.noxen)</h2>
              <button type="button" className="sk-modal-close" disabled={props.exporting} onClick={props.onCloseExportModal}><X size={16} /></button>
            </div>
            <div className="sk-create-identity-grid" style={{ alignItems: "center" }}>
              <div className="sk-min-avatar" style={{ width: 58, height: 58, borderRadius: 13, background: "#222" }}>
                <span>{props.exportModalInst.name.charAt(0)}</span>
              </div>
              <div className="sk-field-group" style={{ marginBottom: 0, flex: 1 }}>
                <div className="sk-field-label-row"><span>Nombre en el paquete</span></div>
                <input className="sk-input" style={{ height: 40 }} value={props.exportName} onChange={e => props.onChangeExportName(e.target.value)} />
              </div>
            </div>
            <div className="sk-group-card">
              <div className="sk-setting-row"><div className="sk-setting-copy"><strong>Incluir mundos (saves)</strong></div><button type="button" className={`sk-switch ${props.exportIncludeSaves ? "on" : ""}`} onClick={() => props.onChangeExportSaves(v => !v)}><span className="sk-switch-thumb" /></button></div>
              <div className="sk-setting-row"><div className="sk-setting-copy"><strong>Incluir screenshots</strong></div><button type="button" className={`sk-switch ${props.exportIncludeShots ? "on" : ""}`} onClick={() => props.onChangeExportShots(v => !v)}><span className="sk-switch-thumb" /></button></div>
            </div>
            <div className="sk-new-inst-foot"><div className="sk-inline-controls"><button type="button" className="sk-cancel-btn" disabled={props.exporting} onClick={props.onCloseExportModal}>Cancelar</button><button type="button" className="sk-save-btn" disabled={props.exporting} onClick={props.onRunExportNoxen}><span>Exportar .noxen</span></button></div></div>
          </div>
        </div>
      )}

      {props.showForm && (
        <CreateInstanceModal
          versions={props.versions}
          versionsLoading={false}
          defaultLoader={props.defaultLoader}
          initialShowSnapshots={props.initialShowSnapshots}
          initialMode={props.createModalMode}
          onCreate={props.onCreateInstance}
          onImported={props.onImportedInstance}
          onToast={props.onToast}
          onClose={props.onCloseCreateModal}
        />
      )}
    </ModalPortal>
  );
}
