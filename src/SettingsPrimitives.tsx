import type { ReactNode } from "react";
import { Check, ChevronDown, RotateCcw, X } from "lucide-react";
import SkSelect, { type SkSelectOption } from "./SkSelect";

export type { SkSelectOption };

export interface SettingsNavItemDef {
  id: string;
  label: string;
  icon: ReactNode;
}

export function SettingsShell({
  sidebarTitle, sidebarMeta, sidebarNav, sidebarFooter,
  title, description, onClose, children,
  footerLeft, cancelLabel = "Cancelar", onCancel,
  saveLabel = "Guardar cambios", onSave, saving = false, saveDisabled = false
}: {
  sidebarTitle: string; sidebarMeta?: ReactNode; sidebarNav: ReactNode; sidebarFooter?: ReactNode;
  title: string; description: string; onClose: () => void; children: ReactNode;
  footerLeft?: ReactNode; cancelLabel?: string; onCancel?: () => void;
  saveLabel?: string; onSave: () => void; saving?: boolean; saveDisabled?: boolean;
}) {
  return (
    <div className="sk-modal-backdrop" onClick={onClose}>
      <div className="nx-cfg-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={sidebarTitle}>
        <aside className="nx-cfg-sidebar">
          <div className="nx-cfg-sidebar-head">
            <h2 className="nx-cfg-sidebar-title">{sidebarTitle}</h2>
            {sidebarMeta && <div className="nx-cfg-sidebar-meta">{sidebarMeta}</div>}
          </div>
          <nav className="nx-cfg-nav">{sidebarNav}</nav>
          {sidebarFooter && <div className="nx-cfg-sidebar-foot">{sidebarFooter}</div>}
        </aside>
        <section className="nx-cfg-main">
          <header className="nx-cfg-head">
            <div className="nx-cfg-head-copy">
              <h3>{title}</h3>
              <p>{description}</p>
            </div>
            <button type="button" className="sk-modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
          </header>
          <div className="nx-cfg-body">{children}</div>
          <footer className="nx-cfg-footer">
            <div className="nx-cfg-footer-left">{footerLeft}</div>
            <div className="nx-cfg-footer-right">
              <button type="button" className="sk-cancel-btn" onClick={onCancel ?? onClose}>{cancelLabel}</button>
              <button type="button" className="sk-save-btn" onClick={onSave} disabled={saving || saveDisabled}><Check size={15} /><span>{saving ? "Guardando..." : saveLabel}</span></button>
            </div>
          </footer>
        </section>
      </div>
    </div>
  );
}

export function SettingsNavGroup({
  label, icon, expanded, onToggle, items, activeId, onSelect
}: {
  label: string; icon: ReactNode; expanded: boolean; onToggle: () => void;
  items: SettingsNavItemDef[]; activeId: string; onSelect: (id: string) => void;
}) {
  const hasActive = items.some(it => it.id === activeId);
  return (
    <div className="nx-cfg-group">
      <button type="button" className={`nx-cfg-group-btn ${hasActive ? "has-active" : ""}`} onClick={onToggle} aria-expanded={expanded}>
        <span className="nx-cfg-group-left">{icon}<span>{label}</span></span>
        <ChevronDown size={14} className={`nx-cfg-group-chev ${expanded ? "open" : ""}`} />
      </button>
      {expanded && (
        <div className="nx-cfg-group-items">
          {items.map(it => (
            <button key={it.id} type="button" className={`nx-cfg-nav-item ${activeId === it.id ? "active" : ""}`} onClick={() => onSelect(it.id)}>
              {it.icon}<span>{it.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function SettingsPanel({ children }: { children: ReactNode }) {
  return <div className="nx-cfg-panel">{children}</div>;
}

export function SettingsSubheader({ label }: { label: string }) {
  return <div className="nx-cfg-subhead">{label}</div>;
}

export function SettingsRow({
  title, description, vertical = false, modified = false, onReset, resetTitle = "Restablecer valor", children
}: {
  title: string; description?: string; vertical?: boolean; modified?: boolean;
  onReset?: () => void; resetTitle?: string; children: ReactNode;
}) {
  const showReset = modified && !!onReset;
  if (vertical) {
    return (
      <div className="nx-cfg-row vertical">
        <div className="nx-cfg-row-top">
          <div className="nx-cfg-row-copy"><strong>{title}</strong>{description && <span>{description}</span>}</div>
          {showReset && (<button type="button" className="nx-cfg-reset-btn" onClick={onReset} title={resetTitle} aria-label={resetTitle}><RotateCcw size={13} /></button>)}
        </div>
        <div className="nx-cfg-row-body">{children}</div>
      </div>
    );
  }
  return (
    <div className="nx-cfg-row">
      <div className="nx-cfg-row-copy"><strong>{title}</strong>{description && <span>{description}</span>}</div>
      <div className="nx-cfg-row-ctrl">
        {showReset && (<button type="button" className="nx-cfg-reset-btn" onClick={onReset} title={resetTitle} aria-label={resetTitle}><RotateCcw size={13} /></button>)}
        {children}
      </div>
    </div>
  );
}

export function SettingsSwitch({ checked, onChange, disabled = false, label }: { checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={`sk-switch ${checked ? "on" : ""}`} onClick={() => onChange(!checked)}>
      <span className="sk-switch-thumb" />
    </button>
  );
}

export function SettingsSlider({
  value, min, max, step = 1, onChange, formatValue, disabled = false, presets
}: {
  value: number; min: number; max: number; step?: number; onChange: (next: number) => void;
  formatValue?: (val: number) => string; disabled?: boolean; presets?: { label: string; value: number }[];
}) {
  return (
    <div className="nx-cfg-slider-wrap">
      <div className="nx-cfg-slider-line">
        <input className="nx-cfg-slider" type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={e => onChange(Number(e.target.value))} />
        {formatValue && <span className="nx-cfg-slider-val">{formatValue(value)}</span>}
      </div>
      {presets && presets.length > 0 && (
        <div className="sk-ram-presets">
          {presets.map(p => (<button key={p.label} type="button" disabled={disabled} className={value === p.value ? "active" : ""} onClick={() => onChange(p.value)}>{p.label}</button>))}
        </div>
      )}
    </div>
  );
}

export function SettingsSelect({
  value, options, onChange, minWidth = 175, fullWidth = false, searchable, disabled = false, placeholder
}: {
  value: string; options: SkSelectOption[]; onChange: (val: string) => void;
  minWidth?: number | string; fullWidth?: boolean; searchable?: boolean; disabled?: boolean; placeholder?: string;
}) {
  return <SkSelect value={value} options={options} onChange={onChange} minWidth={minWidth} fullWidth={fullWidth} searchable={searchable} disabled={disabled} placeholder={placeholder} />;
}
