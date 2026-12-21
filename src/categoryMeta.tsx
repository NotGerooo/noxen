import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Aperture,
  Archive,
  Armchair,
  Ban,
  BookOpen,
  Box,
  Check,
  ClipboardList,
  CloudSun,
  Code2,
  Coins,
  Compass,
  Contrast,
  Cpu,
  Cuboid,
  Droplets,
  Eye,
  Feather,
  Flame,
  Gamepad2,
  Gem,
  Globe,
  Languages,
  Layers,
  LayoutGrid,
  Leaf,
  Lightbulb,
  Moon,
  Palette,
  PawPrint,
  Puzzle,
  ScrollText,
  Shield,
  Skull,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Square,
  Sun,
  Swords,
  Tag,
  TrainFront,
  Trees,
  Type,
  Users,
  Utensils,
  Volume2,
  WandSparkles,
  Wrench,
  X,
  Zap,
  type LucideIcon
} from "lucide-react";

export type CategoryFilterMode = "include" | "exclude";
export type CategoryFilterState = Record<string, CategoryFilterMode>;
export type CategoryContentKind = "mod" | "datapack" | "modpack" | "resourcepack" | "shader";

export interface CategoryMeta {
  id: string;
  label: string;
  icon: LucideIcon;
}

export interface CategoryListItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  iconUrl?: string | null;
}

export const CATEGORY_META: Record<string, CategoryMeta> = {
  adventure: { id: "adventure", label: "Adventure", icon: Compass },
  atmosphere: { id: "atmosphere", label: "Atmosphere", icon: CloudSun },
  audio: { id: "audio", label: "Audio", icon: Volume2 },
  blocks: { id: "blocks", label: "Blocks", icon: Box },
  bloom: { id: "bloom", label: "Bloom", icon: Sun },
  cartoon: { id: "cartoon", label: "Cartoon", icon: Smile },
  challenging: { id: "challenging", label: "Challenging", icon: Flame },
  "colored-lighting": { id: "colored-lighting", label: "Colored Lighting", icon: Lightbulb },
  combat: { id: "combat", label: "Combat", icon: Swords },
  "core-shaders": { id: "core-shaders", label: "Core Shaders", icon: Code2 },
  cursed: { id: "cursed", label: "Cursed", icon: Skull },
  decoration: { id: "decoration", label: "Decoration", icon: Armchair },
  economy: { id: "economy", label: "Economy", icon: Coins },
  entities: { id: "entities", label: "Entities", icon: PawPrint },
  environment: { id: "environment", label: "Environment", icon: Trees },
  equipment: { id: "equipment", label: "Equipment", icon: Shield },
  fantasy: { id: "fantasy", label: "Fantasy", icon: Sparkles },
  foliage: { id: "foliage", label: "Foliage", icon: Leaf },
  fonts: { id: "fonts", label: "Fonts", icon: Type },
  food: { id: "food", label: "Food", icon: Utensils },
  "game-mechanics": { id: "game-mechanics", label: "Game Mechanics", icon: SlidersHorizontal },
  gui: { id: "gui", label: "GUI", icon: LayoutGrid },
  items: { id: "items", label: "Items", icon: Gem },
  "kitchen-sink": { id: "kitchen-sink", label: "Kitchen Sink", icon: Layers },
  library: { id: "library", label: "Library", icon: BookOpen },
  lightweight: { id: "lightweight", label: "Lightweight", icon: Feather },
  locale: { id: "locale", label: "Locale", icon: Languages },
  magic: { id: "magic", label: "Magic", icon: WandSparkles },
  management: { id: "management", label: "Management", icon: ClipboardList },
  minigame: { id: "minigame", label: "Minigame", icon: Gamepad2 },
  mobs: { id: "mobs", label: "Mobs", icon: PawPrint },
  modded: { id: "modded", label: "Modded", icon: Puzzle },
  models: { id: "models", label: "Models", icon: Cuboid },
  multiplayer: { id: "multiplayer", label: "Multiplayer", icon: Users },
  optimization: { id: "optimization", label: "Optimization", icon: Zap },
  "path-tracing": { id: "path-tracing", label: "Path Tracing", icon: Aperture },
  pbr: { id: "pbr", label: "PBR", icon: Layers },
  quests: { id: "quests", label: "Quests", icon: ScrollText },
  realistic: { id: "realistic", label: "Realistic", icon: Eye },
  reflections: { id: "reflections", label: "Reflections", icon: Droplets },
  "semi-realistic": { id: "semi-realistic", label: "Semi-realistic", icon: Contrast },
  shadows: { id: "shadows", label: "Shadows", icon: Moon },
  simplistic: { id: "simplistic", label: "Simplistic", icon: Square },
  social: { id: "social", label: "Social", icon: Users },
  storage: { id: "storage", label: "Storage", icon: Archive },
  technology: { id: "technology", label: "Technology", icon: Cpu },
  themed: { id: "themed", label: "Themed", icon: Palette },
  transportation: { id: "transportation", label: "Transportation", icon: TrainFront },
  tweaks: { id: "tweaks", label: "Tweaks", icon: SlidersHorizontal },
  utility: { id: "utility", label: "Utility", icon: Wrench },
  "vanilla-like": { id: "vanilla-like", label: "Vanilla-like", icon: Sparkles },
  worldgen: { id: "worldgen", label: "Worldgen", icon: Globe }
};

const pick = (ids: string[]): CategoryMeta[] => ids.map(id => CATEGORY_META[id]);

const MOD_AND_DATAPACK = pick([
  "adventure",
  "cursed",
  "decoration",
  "economy",
  "equipment",
  "food",
  "game-mechanics",
  "library",
  "magic",
  "management",
  "minigame",
  "mobs",
  "optimization",
  "social",
  "storage",
  "technology",
  "transportation",
  "utility",
  "worldgen"
]);

export const MODRINTH_CATEGORIES_BY_TYPE: Record<CategoryContentKind, CategoryMeta[]> = {
  mod: MOD_AND_DATAPACK,
  datapack: MOD_AND_DATAPACK,
  modpack: pick([
    "adventure",
    "challenging",
    "combat",
    "kitchen-sink",
    "lightweight",
    "magic",
    "multiplayer",
    "optimization",
    "quests",
    "technology"
  ]),
  resourcepack: pick([
    "audio",
    "blocks",
    "combat",
    "core-shaders",
    "cursed",
    "decoration",
    "entities",
    "environment",
    "equipment",
    "fonts",
    "gui",
    "items",
    "locale",
    "modded",
    "models",
    "realistic",
    "simplistic",
    "themed",
    "tweaks",
    "utility",
    "vanilla-like"
  ]),
  shader: pick([
    "atmosphere",
    "bloom",
    "cartoon",
    "colored-lighting",
    "cursed",
    "fantasy",
    "foliage",
    "path-tracing",
    "pbr",
    "realistic",
    "reflections",
    "semi-realistic",
    "shadows",
    "vanilla-like"
  ])
};

const ALL_MODRINTH_CATEGORIES: CategoryMeta[] = Object.values(CATEGORY_META).sort((a, b) =>
  a.label.localeCompare(b.label)
);

export function getModrinthCategoriesForType(kind: CategoryContentKind | null): CategoryMeta[] {
  return kind ? MODRINTH_CATEGORIES_BY_TYPE[kind] : ALL_MODRINTH_CATEGORIES;
}

export function cycleCategoryFilter(
  prev: CategoryFilterState,
  id: string,
  allowExclude = true
): CategoryFilterState {
  const cur = prev[id];
  const next = { ...prev };
  if (!allowExclude) {
    if (cur === "include") delete next[id];
    else next[id] = "include";
    return next;
  }
  if (!cur) next[id] = "include";
  else if (cur === "include") next[id] = "exclude";
  else delete next[id];
  return next;
}

export function setCategoryFilterMode(
  prev: CategoryFilterState,
  id: string,
  mode: CategoryFilterMode
): CategoryFilterState {
  const next = { ...prev };
  if (next[id] === mode) delete next[id];
  else next[id] = mode;
  return next;
}

export function splitCategoryFilters(state: CategoryFilterState): {
  include: string[];
  exclude: string[];
} {
  const include: string[] = [];
  const exclude: string[] = [];
  for (const [id, mode] of Object.entries(state)) {
    if (mode === "include") include.push(id);
    else if (mode === "exclude") exclude.push(id);
  }
  return { include, exclude };
}

function CategoryImageIcon({ iconUrl }: { iconUrl?: string | null }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [iconUrl]);
  if (!iconUrl || failed) {
    return <Tag size={13} className="sk-cat-glyph" aria-hidden="true" />;
  }
  return (
    <img
      src={iconUrl}
      alt=""
      className="sk-cat-icon"
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

interface CategoryFilterListProps {
  items: CategoryListItem[];
  filters: CategoryFilterState;
  allowExclude: boolean;
  onCycle: (id: string) => void;
  onSetMode: (id: string, mode: CategoryFilterMode) => void;
}

export function CategoryFilterList({
  items,
  filters,
  allowExclude,
  onCycle,
  onSetMode
}: CategoryFilterListProps) {
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);

  const showTip = useCallback((el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setTip({ x: r.left + r.width / 2, y: r.top - 7 });
  }, []);

  const hideTip = useCallback(() => setTip(null), []);

  useEffect(() => {
    if (!tip) return;
    const clear = () => setTip(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTip(null);
    };
    window.addEventListener("scroll", clear, true);
    window.addEventListener("resize", clear);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", clear, true);
      window.removeEventListener("resize", clear);
      window.removeEventListener("keydown", onKey);
    };
  }, [tip]);

  return (
    <>
      <div className="sk-cat-list" onScroll={hideTip}>
        {items.map(item => {
          const mode = filters[item.id];
          const Icon = item.icon;
          const rowCls = mode === "include" ? "include" : mode === "exclude" ? "exclude" : "";
          return (
            <div key={item.id} role="group" className={`sk-cat-row ${rowCls}`}>
              <button
                type="button"
                className="sk-cat-main"
                aria-pressed={mode === "include" ? true : mode === "exclude" ? "mixed" : false}
                onClick={() => onCycle(item.id)}
              >
                {Icon ? (
                  <Icon size={14} className="sk-cat-glyph" aria-hidden="true" />
                ) : (
                  <CategoryImageIcon iconUrl={item.iconUrl} />
                )}
                <span className="sk-cat-label">{item.label}</span>
              </button>
              <div className="sk-cat-actions">
                <button
                  type="button"
                  className={`sk-cat-btn inc ${mode === "include" ? "active" : ""}`}
                  aria-label={mode === "include" ? `Quitar ${item.label}` : `Incluir ${item.label}`}
                  aria-pressed={mode === "include"}
                  onClick={() => onSetMode(item.id, "include")}
                >
                  {mode === "include" ? (
                    <X size={11} strokeWidth={2.5} />
                  ) : (
                    <Check size={13} strokeWidth={2.4} />
                  )}
                </button>
                {allowExclude && (
                  <button
                    type="button"
                    className={`sk-cat-btn exc ${mode === "exclude" ? "active" : ""}`}
                    aria-label={`Excluir ${item.label}`}
                    aria-pressed={mode === "exclude"}
                    onClick={() => onSetMode(item.id, "exclude")}
                    onMouseEnter={e => showTip(e.currentTarget)}
                    onMouseLeave={hideTip}
                    onFocus={e => showTip(e.currentTarget)}
                    onBlur={hideTip}
                  >
                    <Ban size={12} strokeWidth={2.2} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {tip &&
        createPortal(
          <div className="sk-cat-tooltip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
            Exclude
          </div>,
          document.body
        )}
    </>
  );
}
