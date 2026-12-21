import type { ReactNode } from "react";
import { X } from "lucide-react";

const CF_CATEGORIES_CACHE_PREFIX = "noxen.cfCategories.v1.";

export function readCfCategoriesCache<T>(classId: number): T[] | null {
  try {
    const raw = window.localStorage.getItem(`${CF_CATEGORIES_CACHE_PREFIX}${classId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

export function writeCfCategoriesCache<T>(classId: number, items: T[]): void {
  if (!Array.isArray(items) || items.length === 0) return;
  try {
    window.localStorage.setItem(`${CF_CATEGORIES_CACHE_PREFIX}${classId}`, JSON.stringify(items));
  } catch {
    // Ignorar errores de cuota o acceso a localStorage
  }
}

export interface FilterPillProps {
  label: string;
  icon?: ReactNode;
  active: boolean;
  onClick: () => void;
  title?: string;
  ariaLabel?: string;
}

export function FilterPill({ label, icon, active, onClick, title, ariaLabel }: FilterPillProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={ariaLabel}
      title={title}
      className={`sk-filter-pill ${active ? "active" : ""}`}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
      {active && <X size={11} className="sk-filter-pill-x" aria-hidden="true" />}
    </button>
  );
}

export interface ActiveFilterChip {
  id: string;
  label: string;
  kind: "loader" | "category" | "version" | "exclude";
  onRemove: () => void;
}

export interface ActiveFiltersBarProps {
  chips: ActiveFilterChip[];
  onClearAll: () => void;
}

export function ActiveFiltersBar({ chips, onClearAll }: ActiveFiltersBarProps) {
  if (chips.length === 0) return null;
  return (
    <div className="sk-active-filters-bar" role="region" aria-label="Filtros activos">
      <span className="sk-active-filters-label">Filtros activos</span>
      <div className="sk-active-filters-list">
        {chips.map(chip => (
          <button
            key={chip.id}
            type="button"
            className={`sk-active-filter-chip ${chip.kind}`}
            onClick={chip.onRemove}
            title={`Quitar filtro: ${chip.label}`}
            aria-label={`Quitar filtro ${chip.label}`}
          >
            <span>{chip.label}</span>
            <X size={11} className="sk-filter-pill-x" aria-hidden="true" />
          </button>
        ))}
      </div>
      <button type="button" className="sk-active-filters-clear" onClick={onClearAll}>
        <X size={11} aria-hidden="true" />
        <span>Limpiar todo</span>
      </button>
    </div>
  );
}
