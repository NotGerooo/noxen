import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import "./sk-select.css";

export interface SkSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SkSelectProps {
  value: string;
  options: SkSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  icon?: ReactNode;
  size?: "sm" | "md";
  fullWidth?: boolean;
  searchable?: boolean;
  disabled?: boolean;
  minWidth?: number | string;
}

export default function SkSelect({
  value,
  options,
  onChange,
  placeholder = "Seleccionar...",
  icon,
  size = "md",
  fullWidth = false,
  searchable,
  disabled = false,
  minWidth
}: SkSelectProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 180
  });

  const showSearch = searchable ?? options.length >= 10;
  const activeOpt = options.find(o => o.value === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(o => o.label.toLowerCase().includes(q));
  }, [options, query]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = Math.max(r.width, 175);
    const estHeight = Math.min(280, options.length * 34 + (showSearch ? 46 : 14));
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < estHeight && r.top > estHeight;
    const top = openUp ? Math.max(8, r.top - estHeight - 6) : r.bottom + 6;
    const left = Math.min(r.left, window.innerWidth - width - 10);
    setCoords({ top, left: Math.max(8, left), width });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    setQuery("");
    const timer = window.setTimeout(() => searchInputRef.current?.focus(), 20);

    const onDocDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };

    window.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", updatePosition);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [open, options.length]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        className={`sk-dropdown-trigger ${size} ${fullWidth ? "full" : ""} ${open ? "open" : ""}`}
        style={minWidth ? { minWidth } : undefined}
        onClick={() => setOpen(v => !v)}
      >
        <span className="sk-dropdown-val">
          {icon}
          <span>{activeOpt?.label ?? placeholder}</span>
        </span>
        <ChevronDown size={14} className="sk-dropdown-chev" />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="sk-dropdown-menu"
            style={{ top: coords.top, left: coords.left, minWidth: coords.width }}
          >
            {showSearch && (
              <div className="sk-dropdown-search">
                <Search size={13} />
                <input
                  ref={searchInputRef}
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Filtrar..."
                />
              </div>
            )}
            <div className="sk-dropdown-list">
              {filtered.length === 0 ? (
                <div className="sk-dropdown-empty">Sin coincidencias</div>
              ) : (
                filtered.map(opt => {
                  const isActive = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={opt.disabled}
                      className={`sk-dropdown-option ${isActive ? "active" : ""}`}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                    >
                      <span>{opt.label}</span>
                      {isActive && <Check size={14} />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}