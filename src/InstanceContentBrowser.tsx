import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  ArrowUpDown,
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Globe,
  Hammer,
  LayoutGrid,
  List,
  LoaderCircle,
  Package,
  Palette,
  ScrollText,
  Search,
  Sparkles,
  User,
  X
} from "lucide-react";
import { getPresetMeta } from "./instanceIcons";
import { loadUiSettings } from "./settingsStore";
import SkSelect from "./SkSelect";
import ProjectDetailView, { type ProjectVersionItem } from "./ProjectDetailView";
import type { InstanceItem } from "./InstanceSettingsModal";
import { ModrinthIcon as ModrinthLogo, CurseForgeIcon as CurseForgeLogo } from "./SourceLogos";
import { prepareRemoteSmartQuery, rankRemoteSmartResults } from "./smartSearch";

export interface InstalledContentItem {
  sha1?: string | null;
  id: string;
  projectId?: string;
  curseforgeId?: string;
  versionId?: string;
  slug?: string;
  source?: "modrinth" | "curseforge";
  datePublished?: string;
  name: string;
  author: string;
  versionLabel: string;
  fileName: string;
  enabled: boolean;
  type: "mod" | "resourcepack" | "datapack" | "shader";
  iconUrl?: string | null;
  description?: string;
  gameVersions?: string[];
  loaders?: string[];
  modId?: string | null;
  providesIds?: string[];
  dependsOnIds?: string[];
  isLibraryMod?: boolean;
  categories?: string[];
  requiredProjectIds?: string[];
}

type ModrinthProject = {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  categories: string[];
  downloads: number;
  icon_url: string | null;
  gallery: string[];
  featured_gallery: string | null;
  author: string;
};

type ModrinthSearchResponse = {
  hits: ModrinthProject[];
  total_hits: number;
};

type ModVersion = {
  id: string;
  version_number: string;
  version_type: string;
  game_versions: string[];
  loaders: string[];
  date_published: string;
  primary_filename?: string | null;
};

type StoreKind = "mod" | "resourcepack" | "shader" | "datapack";

interface Props {
  instance: InstanceItem;
  customIcon: string | null;
  initialKind: StoreKind;
  installedItems: InstalledContentItem[];
  onInstalled: (item: InstalledContentItem) => void;
  onBack: () => void;
  onToast?: (msg: string) => void;
}

const PAGE_SIZE = 21;

const CONTENT_TYPES: { id: StoreKind; label: string; icon: typeof Box }[] = [
  { id: "mod", label: "Mods", icon: Box },
  { id: "resourcepack", label: "Paquetes de recursos", icon: Palette },
  { id: "shader", label: "Shaders", icon: Sparkles },
  { id: "datapack", label: "Paquetes de datos", icon: Package }
];

const CATEGORIES = [
  { id: "adventure", label: "Adventure" },
  { id: "cursed", label: "Cursed" },
  { id: "decoration", label: "Decoration" },
  { id: "equipment", label: "Equipment" },
  { id: "library", label: "Library" },
  { id: "magic", label: "Magic" },
  { id: "optimization", label: "Optimization" },
  { id: "storage", label: "Storage" },
  { id: "technology", label: "Technology" },
  { id: "utility", label: "Utility" },
  { id: "worldgen", label: "Worldgen" }
];



function NeoForgeIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 5l4 3h6l4-3-1 8-6 6-6-6-1-8z" />
      <circle cx="9.5" cy="12" r="1" fill="#f97316" />
      <circle cx="14.5" cy="12" r="1" fill="#f97316" />
    </svg>
  );
}

function QuiltIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#c084fc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <path d="M16.5 13.5v6M13.5 16.5h6" />
    </svg>
  );
}

const LOADER_OPTIONS = [
  { id: "fabric", label: "Fabric", renderIcon: () => <ScrollText size={14} color="#eab308" /> },
  { id: "forge", label: "Forge", renderIcon: () => <Hammer size={14} color="#3b82f6" /> },
  { id: "neoforge", label: "NeoForge", renderIcon: () => <NeoForgeIcon /> },
  { id: "quilt", label: "Quilt", renderIcon: () => <QuiltIcon /> }
];

function formatDownloads(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

function getPageNumbers(current: number, total: number): (number | "...")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 4) return [1, 2, 3, 4, 5, "...", total];
  if (current >= total - 3) return [1, "...", total - 4, total - 3, total - 2, total - 1, total];
  return [1, "...", current - 1, current, current + 1, "...", total];
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findMatchingInstalled(
  project: ModrinthProject,
  list: InstalledContentItem[]
): InstalledContentItem | undefined {
  const pid = project.project_id.toLowerCase();
  const slugNorm = normalizeKey(project.slug || "");
  const titleNorm = normalizeKey(project.title || "");

  return list.find(it => {
    if (it.projectId && it.projectId.toLowerCase() === pid) return true;
    if (it.curseforgeId && it.curseforgeId.toLowerCase() === pid) return true;
    const itSlug = normalizeKey(it.slug || "");
    const itName = normalizeKey(it.name || "");
    if (slugNorm && itSlug && slugNorm === itSlug) return true;
    if (titleNorm && itName && titleNorm === itName) return true;
    if (slugNorm && itName && slugNorm === itName) return true;
    return false;
  });
}

export default function InstanceContentBrowser({
  instance,
  customIcon,
  initialKind,
  installedItems,
  onInstalled,
  onBack,
  onToast
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState<"modrinth" | "curseforge">("modrinth");
  const [kind, setKind] = useState<StoreKind>(initialKind);
  const [query, setQuery] = useState("");
  const [selectedVersion, setSelectedVersion] = useState(instance.version);
  const [selectedLoaders, setSelectedLoaders] = useState<string[]>(() => {
    const ld = instance.loader.toLowerCase();
    return LOADER_OPTIONS.some(l => l.id === ld) ? [ld] : [];
  });
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [sortMode, setSortMode] = useState("downloads");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<ModrinthProject[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [smartHint, setSmartHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [detailProject, setDetailProject] = useState<ModrinthProject | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      const smart = prepareRemoteSmartQuery(query);
      if (active) setSmartHint(smart.hintLabel);
      const effSort = smart.isDescriptive ? "relevance" : sortMode;
      try {
        const searchTask =
          source === "curseforge"
            ? invoke<ModrinthSearchResponse>("search_curseforge_paged", {
                projectType: kind,
                query: smart.apiQuery,
                versions: selectedVersion ? [selectedVersion] : [],
                loaders: kind === "mod" ? selectedLoaders : [],
                sortIndex: effSort,
                offset: (page - 1) * PAGE_SIZE,
                limit: PAGE_SIZE,
                apiKey: cfKey
              })
            : invoke<ModrinthSearchResponse>("search_modrinth_paged", {
                projectType: kind,
                query: smart.apiQuery,
                versions: selectedVersion ? [selectedVersion] : [],
                loaders: kind === "mod" ? selectedLoaders : [],
                categories: selectedCategories,
                sortIndex: effSort,
                offset: (page - 1) * PAGE_SIZE,
                limit: PAGE_SIZE
              });
        const fetchAuthorProjects = async (): Promise<ModrinthProject[]> => {
          if (source !== "modrinth" || !smart.authorCandidate || page !== 1) return [];
          const ctrl = new AbortController();
          const tm = window.setTimeout(() => ctrl.abort(), 2400);
          try {
            const r = await fetch(`https://api.modrinth.com/v2/user/${encodeURIComponent(smart.authorCandidate)}/projects`, { signal: ctrl.signal });
            if (!r.ok) return [];
            const arr = (await r.json()) as Array<{ id?: string; slug?: string; title?: string; description?: string; categories?: string[]; downloads?: number; icon_url?: string | null; project_type?: string; game_versions?: string[]; loaders?: string[] }>;
            if (!Array.isArray(arr)) return [];
            return arr
              .filter(p => p?.id && (!p.project_type || p.project_type === kind))
              .filter(p => !selectedVersion || !Array.isArray(p.game_versions) || p.game_versions.includes(selectedVersion))
              .filter(p => kind !== "mod" || selectedLoaders.length === 0 || !Array.isArray(p.loaders) || selectedLoaders.some(ld => p.loaders!.includes(ld)))
              .slice(0, 8)
              .map(p => ({
                project_id: String(p.id),
                slug: String(p.slug || p.id),
                title: String(p.title || p.slug || ""),
                description: String(p.description || ""),
                categories: Array.isArray(p.categories) ? p.categories : [],
                downloads: Number(p.downloads || 0),
                icon_url: p.icon_url ?? null,
                gallery: [],
                featured_gallery: null,
                author: smart.authorCandidate as string
              }));
          } catch { return []; } finally { window.clearTimeout(tm); }
        };
        const [res, authorHits] = await Promise.all([searchTask, fetchAuthorProjects()]);
        if (active) {
          const seenIds = new Set(res.hits.map(h => h.project_id));
          const combined = [...authorHits.filter(ah => !seenIds.has(ah.project_id)), ...res.hits];
          setItems(rankRemoteSmartResults(combined, query));
          setTotalHits(res.total_hits + authorHits.filter(ah => !seenIds.has(ah.project_id)).length);
        }
      } catch (err) {
        if (active) {
          setError(String(err));
          setItems([]);
          setTotalHits(0);
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [source, kind, query, selectedVersion, selectedLoaders, selectedCategories, sortMode, page]);

  const installProject = async (project: ModrinthProject) => {
    if (installingId) return;
    setInstallingId(project.project_id);
    setError("");

    try {
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      const versions = await invoke<ModVersion[]>(
        source === "curseforge" ? "get_curseforge_versions" : "get_modrinth_versions",
        {
          ...(source === "curseforge" ? { apiKey: cfKey } : {}),
          projectId: project.project_id
        }
      );
      const sorted = [...versions].sort(
        (a, b) => Date.parse(b.date_published || "") - Date.parse(a.date_published || "")
      );

      const instLoader = instance.loader.toLowerCase();
      const match =
        sorted.find(v => {
          const verOk = v.game_versions.includes(instance.version);
          if (!verOk) return false;
          if (kind === "mod") {
            const vLoaders = v.loaders.map(l => l.toLowerCase());
            return (
              vLoaders.includes(instLoader) ||
              (instLoader === "quilt" && vLoaders.includes("fabric"))
            );
          }
          return true;
        }) ?? sorted[0];

      if (!match) throw new Error("No hay versión compatible disponible.");

      if (source === "curseforge") {
        await invoke<string>("install_curseforge_file", {
          projectId: project.project_id,
          fileId: match.id,
          instanceId: instance.id,
          contentType: kind,
          apiKey: cfKey
        });
      } else {
        await invoke<string>("install_modrinth_mod", {
          projectId: project.project_id,
          versionId: match.id,
          instanceId: instance.id,
          contentType: kind
        });
      }

      onInstalled({
        id: `${project.project_id}-${match.id}-${Date.now()}`,
        projectId: project.project_id,
        curseforgeId: source === "curseforge" ? project.project_id : undefined,
        versionId: match.id,
        slug: project.slug,
        source,
        datePublished: match.date_published,
        name: project.title,
        author: project.author,
        description: project.description,
        versionLabel: match.version_number,
        fileName: match.primary_filename || `${project.slug}-${match.version_number}.jar`,
        enabled: true,
        type: kind,
        iconUrl: project.icon_url,
        categories: project.categories,
        gameVersions: match.game_versions,
        loaders: match.loaders
      });
      onToast?.(
        `${project.title} instalado desde ${source === "curseforge" ? "CurseForge" : "Modrinth"} en ${instance.name}`
      );
    } catch (err) {
      setError(String(err));
      onToast?.(String(err));
    } finally {
      setInstallingId(null);
    }
  };

  const preset = getPresetMeta(instance.icon_preset);
  const totalPages = Math.max(1, Math.ceil(totalHits / PAGE_SIZE));
  const startItem = totalHits === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endItem = Math.min(page * PAGE_SIZE, totalHits);
  const activeTypeLabel = CONTENT_TYPES.find(t => t.id === kind)?.label ?? "Mods";

  if (detailProject) {
    const matched = findMatchingInstalled(detailProject, installedItems);
    return (
      <ProjectDetailView
        project={detailProject}
        source={source}
        contentTypeLabel={activeTypeLabel}
        isInstalled={!!matched}
        installedVersionId={matched?.versionId}
        installing={installingId === detailProject.project_id}
        onInstallDefault={() => void installProject(detailProject)}
        onInstallVersion={async (ver: ProjectVersionItem) => {
          const cfKey = loadUiSettings().curseforgeApiKey || null;
          if (source === "curseforge") {
            await invoke<string>("install_curseforge_file", {
              projectId: detailProject.project_id,
              fileId: ver.id,
              instanceId: instance.id,
              contentType: kind,
              apiKey: cfKey
            });
          } else {
            await invoke<string>("install_modrinth_mod", {
              projectId: detailProject.project_id,
              versionId: ver.id,
              instanceId: instance.id,
              contentType: kind
            });
          }
          onInstalled({
            id: `${detailProject.project_id}-${ver.id}-${Date.now()}`,
            projectId: detailProject.project_id,
            curseforgeId: source === "curseforge" ? detailProject.project_id : undefined,
            versionId: ver.id,
            slug: detailProject.slug,
            source,
            datePublished: ver.date_published,
            name: detailProject.title,
            author: detailProject.author,
            description: detailProject.description,
            versionLabel: ver.version_number,
            fileName: ver.primary_filename || `${detailProject.slug}-${ver.version_number}.jar`,
            enabled: true,
            type: kind,
            iconUrl: detailProject.icon_url,
            categories: detailProject.categories,
            gameVersions: ver.game_versions,
            loaders: ver.loaders
          });
          onToast?.(`${detailProject.title} (${ver.version_number}) instalado en ${instance.name}`);
        }}
        onBack={() => setDetailProject(null)}
      />
    );
  }

  return (
    <div className="sk-content-shell">
      <div className="sk-content-main" ref={scrollRef}>
        <div className="sk-content-inner">
          <button type="button" className="sk-back-link" onClick={onBack}>
            <ArrowLeft size={15} /> Volver
          </button>

          <header className="sk-content-header">
            <div>
              <h1>Navegador de contenido</h1>
              <p>Busca e instala contenido para tu instancia</p>
            </div>

            <button
              type="button"
              className="sk-target-inst-pill sk-target-inst-pill-btn"
              onClick={onBack}
              title={`Volver a ${instance.name}`}
            >
              <div
                className="sk-target-inst-avatar"
                style={{ background: preset.bg, color: preset.fg }}
              >
                {customIcon ? (
                  <img src={customIcon} alt={instance.name} />
                ) : preset.svgDataUrl ? (
                  <img src={preset.svgDataUrl} alt={instance.name} />
                ) : (
                  <span>{preset.short}</span>
                )}
              </div>
              <span>{instance.name}</span>
            </button>
          </header>

          <label className="sk-content-search">
            <Search size={17} />
            <input
              value={query}
              onChange={e => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder={`Buscar ${activeTypeLabel.toLowerCase()}...`}
            />
            {query && (
              <button
                type="button"
                className="sk-action-icon"
                onClick={() => {
                  setQuery("");
                  setPage(1);
                }}
              >
                <X size={14} />
              </button>
            )}
          </label>

          <div className="sk-content-toolbar">
            <div className="sk-content-count">
              {activeTypeLabel} <span>({totalHits.toLocaleString("es-CO")} resultados)</span>
            </div>

            <div className="sk-lib-controls">
              <SkSelect
                size="sm"
                icon={<ArrowUpDown size={13} />}
                minWidth={145}
                value={sortMode}
                onChange={val => {
                  setSortMode(val);
                  setPage(1);
                }}
                options={[
                  { value: "downloads", label: "Descargas" },
                  { value: "relevance", label: "Relevancia" },
                  { value: "follows", label: "Seguidores" },
                  { value: "newest", label: "Recientes" },
                  { value: "updated", label: "Actualizados" }
                ]}
              />

              <div className="sk-lib-view-toggle">
                <button
                  type="button"
                  className={viewMode === "grid" ? "active" : ""}
                  onClick={() => setViewMode("grid")}
                >
                  <LayoutGrid size={15} />
                </button>
                <button
                  type="button"
                  className={viewMode === "list" ? "active" : ""}
                  onClick={() => setViewMode("list")}
                >
                  <List size={15} />
                </button>
              </div>
            </div>
          </div>

          {smartHint && <div className="sk-smart-search-hint">{smartHint}</div>}
          {error && <div className="nx-inline-error">{error}</div>}

          {loading ? (
            <div className="mods-loading">
              <LoaderCircle className="mods-spinner" size={26} />
              <span>Buscando en {source === "curseforge" ? "CurseForge" : "Modrinth"}...</span>
            </div>
          ) : items.length > 0 ? (
            <>
              <div className={`sk-browser-grid ${viewMode}`}>
                {items.map(item => {
                  const banner = item.featured_gallery || item.gallery?.[0] || null;
                  const matchLocal = findMatchingInstalled(item, installedItems);
                  const isInstalled = !!matchLocal;
                  const installedSource =
                    matchLocal?.source ||
                    (matchLocal?.projectId && /^\d+$/.test(matchLocal.projectId)
                      ? "curseforge"
                      : "modrinth");
                  const fromOtherSource = !!matchLocal && installedSource !== source;
                  const busy = installingId === item.project_id;

                  return (
                    <div
                      key={item.project_id}
                      role="button"
                      tabIndex={0}
                      className="sk-browser-card"
                      onClick={() => setDetailProject(item)}
                      onKeyDown={e => { if (e.key === "Enter") setDetailProject(item); }}
                    >
                      <div className="sk-browser-banner">
                        {banner && <img src={banner} alt={item.title} loading="lazy" />}
                        <span className={`sk-source-pill ${source}`} title={source === "curseforge" ? "CurseForge" : "Modrinth"}>
                          {source === "curseforge" ? <CurseForgeLogo size={13} /> : <ModrinthLogo size={13} />}
                        </span>
                        <div className="sk-browser-icon">
                          {item.icon_url ? (
                            <img src={item.icon_url} alt={item.title} loading="lazy" />
                          ) : (
                            <Package size={20} />
                          )}
                        </div>
                      </div>

                      <div className="sk-browser-body">
                        <div className="sk-browser-top-row">
                          <strong>{item.title}</strong>
                          <span>
                            <Download size={12} /> {formatDownloads(item.downloads)}
                          </span>
                        </div>
                        <p className="sk-browser-desc">{item.description}</p>
                        <div className="sk-browser-footer">
                          <span className="sk-browser-author">
                            <User size={12} /> {item.author}
                          </span>
                          {isInstalled ? (
                            <span
                              className="sk-installed-badge"
                              title={
                                fromOtherSource
                                  ? `Instalado desde ${installedSource === "curseforge" ? "CurseForge" : "Modrinth"}`
                                  : "Instalado"
                              }
                            >
                              <Check size={12} />
                              <span>Instalado</span>
                              {fromOtherSource && (
                                <span
                                  className={`sk-installed-src-icon ${installedSource}`}
                                  aria-label={installedSource === "curseforge" ? "CurseForge" : "Modrinth"}
                                >
                                  {installedSource === "curseforge" ? <CurseForgeLogo /> : <ModrinthLogo />}
                                </span>
                              )}
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="sk-card-install-pill"
                              disabled={!!installingId}
                              onClick={e => {
                                e.stopPropagation();
                                void installProject(item);
                              }}
                            >
                              {busy ? (
                                <LoaderCircle className="mods-spinner" size={11} />
                              ) : (
                                <>
                                  <Download size={11} /> Instalar
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="sk-pagination-bar">
                <div className="sk-pagination-info">
                  Mostrando <strong>{startItem}-{endItem}</strong> de{" "}
                  <strong>{totalHits.toLocaleString("es-CO")}</strong>
                </div>
                <div className="sk-pagination-controls">
                  <button
                    type="button"
                    className="sk-page-btn"
                    disabled={page <= 1}
                    onClick={() => {
                      setPage(p => p - 1);
                      scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  {getPageNumbers(page, totalPages).map((p, i) =>
                    p === "..." ? (
                      <span key={`e-${i}`} className="sk-page-ellipsis">...</span>
                    ) : (
                      <button
                        key={p}
                        type="button"
                        className={`sk-page-btn ${page === p ? "active" : ""}`}
                        onClick={() => {
                          setPage(p);
                          scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        {p}
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    className="sk-page-btn"
                    disabled={page >= totalPages}
                    onClick={() => {
                      setPage(p => p + 1);
                      scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="nx-empty-library">
              <h3>Sin resultados</h3>
              <p>No se encontraron proyectos compatibles con estos filtros.</p>
            </div>
          )}
        </div>
      </div>

      <aside className="sk-filters-rail">
        <div className="sk-filters-head">
          <div>
            <Filter size={15} />
            <span>Filtros</span>
          </div>
          <button
            type="button"
            className="sk-clear-filters-btn"
            onClick={() => {
              setQuery("");
              setSelectedCategories([]);
              setSelectedVersion(instance.version);
              setPage(1);
            }}
          >
            <X size={12} /> Limpiar
          </button>
        </div>

        <div className="sk-filter-section">
          <span className="sk-filter-label">Fuente</span>
          <div className="sk-source-switch">
            <button
              type="button"
              className={`src-mr ${source === "modrinth" ? "active" : ""}`}
              onClick={() => {
                setSource("modrinth");
                setPage(1);
              }}
            >
              <ModrinthLogo />
              <span>Modrinth</span>
            </button>
            <button
              type="button"
              className={`src-cf ${source === "curseforge" ? "active" : ""}`}
              onClick={() => {
                setSource("curseforge");
                setPage(1);
              }}
            >
              <CurseForgeLogo />
              <span>CurseForge</span>
            </button>
          </div>
        </div>

        <div className="sk-filter-section">
          <span className="sk-filter-label">Tipo de contenido</span>
          <div className="sk-filter-pills">
            {CONTENT_TYPES.map(item => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`sk-filter-pill ${kind === item.id ? "active" : ""}`}
                  onClick={() => {
                    setKind(item.id);
                    setPage(1);
                  }}
                >
                  <Icon size={13} />
                  <span>{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              className="sk-filter-pill"
              onClick={() => onToast?.("Mundos próximamente")}
            >
              <Globe size={13} />
              <span>Mundos</span>
            </button>
          </div>
        </div>

        <div className="sk-filter-section">
          <span className="sk-filter-label">Versión del juego</span>
          <SkSelect
            fullWidth
            value={selectedVersion}
            onChange={val => {
              setSelectedVersion(val);
              setPage(1);
            }}
            options={[
              { value: instance.version, label: `${instance.version} (Instancia)` },
              { value: "", label: "Cualquier versión" }
            ]}
          />
        </div>

        <div className="sk-filter-section">
          <span className="sk-filter-label">Cargadores de mods</span>
          <div className="sk-filter-pills">
            {LOADER_OPTIONS.map(ld => (
              <button
                key={ld.id}
                type="button"
                className={`sk-filter-pill ${selectedLoaders.includes(ld.id) ? "active" : ""}`}
                onClick={() => {
                  setSelectedLoaders(old =>
                    old.includes(ld.id) ? old.filter(x => x !== ld.id) : [...old, ld.id]
                  );
                  setPage(1);
                }}
              >
                {ld.renderIcon()}
                <span>{ld.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="sk-filter-section" style={{ borderBottom: "none", marginBottom: 0 }}>
          <span className="sk-filter-label">Categorías</span>
          <div className="sk-filter-pills">
            {CATEGORIES.map(cat => (
              <button
                key={cat.id}
                type="button"
                className={`sk-filter-pill ${selectedCategories.includes(cat.id) ? "active" : ""}`}
                onClick={() => {
                  setSelectedCategories(old =>
                    old.includes(cat.id) ? old.filter(x => x !== cat.id) : [...old, cat.id]
                  );
                  setPage(1);
                }}
              >
                <span>{cat.label}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}