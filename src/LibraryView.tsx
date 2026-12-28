import type React from "react";
import { ArrowUpDown, Calendar, Clock, Download, LayoutGrid, List, Play, Plus, RefreshCw, Search, Settings, X } from "lucide-react";
import SkSelect from "./SkSelect";
import type { InstanceItem } from "./InstanceSettingsModal";
import { formatLastPlayed, formatPlaytime } from "./modFoldersTypes";
import type { InstanceLaunchStatus } from "./InstancesPage";

type Props = {
  visibleInstances: InstanceItem[]; selectedName: string; query: string;
  sort: "lastPlayed" | "name" | "version"; view: "grid" | "list"; error: string;
  launchingId?: string | null; launchStatus?: InstanceLaunchStatus | null;
  onQueryChange: (val: string) => void; onSortChange: (val: "lastPlayed" | "name" | "version") => void;
  onViewChange: (val: "grid" | "list") => void; onRefreshLibrary: () => void;
  onOpenCreateModal: (mode: "create" | "import") => void; onOpenInstance: (inst: InstanceItem) => void;
  onPlayInstance: (inst: InstanceItem) => void; onCloseInstance?: (inst: InstanceItem) => void; onOpenSettings: (inst: InstanceItem) => void;
  renderInstanceAvatar: (inst: InstanceItem, className: string) => React.ReactNode;
};

export default function LibraryView({
  visibleInstances, selectedName, query, sort, view, error, launchingId, launchStatus,
  onQueryChange, onSortChange, onViewChange, onRefreshLibrary, onOpenCreateModal,
  onOpenInstance, onPlayInstance, onCloseInstance, onOpenSettings, renderInstanceAvatar
}: Props) {
  return (
    <>
      <header className="sk-lib-header">
        <div><h1>Biblioteca</h1><p>Gestiona tus instancias de Minecraft</p></div>
        <div className="sk-lib-header-actions">
          <button type="button" className="sk-icon-square" style={{ width: 38, height: 38 }} onClick={onRefreshLibrary} title="Detectar carpetas nuevas en .minecraft/instances"><RefreshCw size={15} /></button>
          <button type="button" className="sk-lib-import-btn" onClick={() => onOpenCreateModal("import")}><Download size={14} /> Importar</button>
          <button type="button" className="sk-add-btn" style={{ height: 38, padding: "0 16px" }} onClick={() => onOpenCreateModal("create")}><Plus size={15} /> Nueva instancia</button>
        </div>
      </header>
      <label className="sk-lib-searchbar">
        <Search size={16} />
        <input value={query} onChange={e => onQueryChange(e.target.value)} placeholder="Buscar instancias..." />
        {query && <button type="button" className="sk-action-icon" onClick={() => onQueryChange("")} aria-label="Limpiar búsqueda"><X size={14} /></button>}
      </label>
      <div className="sk-lib-subbar">
        <div className="sk-lib-count">Instancias <span>({visibleInstances.length} encontradas)</span></div>
        <div className="sk-lib-controls">
          <SkSelect size="sm" icon={<ArrowUpDown size={13} />} minWidth={170} value={sort} onChange={val => onSortChange(val as "lastPlayed" | "name" | "version")} options={[{ value: "lastPlayed", label: "Última vez jugado" }, { value: "name", label: "Nombre A-Z" }, { value: "version", label: "Versión" }]} />
          <div className="sk-lib-view-toggle">
            <button type="button" className={view === "grid" ? "active" : ""} onClick={() => onViewChange("grid")} title="Vista cuadrícula"><LayoutGrid size={15} /></button>
            <button type="button" className={view === "list" ? "active" : ""} onClick={() => onViewChange("list")} title="Vista lista"><List size={15} /></button>
          </div>
        </div>
      </div>
      {error && <div className="nx-inline-error">{error}</div>}
      <div className={`sk-lib-grid ${view}`}>
        {visibleInstances.map(inst => {
          const isSelected = selectedName === inst.name;
          const isRunning = launchStatus?.instanceId === inst.id && launchStatus.phase === "running";
          const isStarting = launchingId === inst.id || (launchStatus?.instanceId === inst.id && (launchStatus.phase === "launching" || launchStatus.phase === "installing"));
          return (
            <article key={inst.id} className={`sk-lib-card ${isSelected ? "active" : ""}`} onClick={() => onOpenInstance(inst)}>
              <div className="sk-lib-card-body">
                <div className="sk-lib-card-top">{renderInstanceAvatar(inst, "sk-lib-icon-box")}<span className="sk-lib-date"><Calendar size={12} /> {formatLastPlayed(inst.last_played_at)}</span></div>
                <div className="sk-lib-card-mid"><h3>{inst.name}</h3><span className="sk-lib-playtime"><Clock size={12} /> {formatPlaytime(inst.play_time_secs)}</span></div>
                <div className="sk-lib-card-foot"><span className={`sk-loader-badge ${inst.loader.toLowerCase()}`}>{inst.loader}</span><span className="sk-ver-pill">{inst.version}</span></div>
              </div>
              <div className="sk-lib-hover-overlay">
                {isRunning || isStarting ? (<button type="button" className="sk-hover-close" onClick={e => { e.stopPropagation(); onCloseInstance?.(inst); }} title={isRunning ? "Forzar cierre del juego" : "Cancelar inicio"}><X size={14} /><span>Cerrar</span></button>) : (<button type="button" className="sk-hover-play" onClick={e => { e.stopPropagation(); onPlayInstance(inst); }}><Play size={14} fill="currentColor" /><span>Jugar ahora</span></button>)}
                <button type="button" className="sk-hover-gear" onClick={e => { e.stopPropagation(); onOpenSettings(inst); }} title="Ajustes de la instancia"><Settings size={16} /></button>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
