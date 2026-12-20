import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  ArrowUpDown,
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Download,
  Filter,
  Globe,
  Hammer,
  LayoutGrid,
  List,
  LoaderCircle,
  Monitor,
  Package,
  Palette,
  RefreshCw,
  ScrollText,
  Search,
  Server,
  Sparkles,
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
  author_avatar?: string | null;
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

type CurseForgeCategory = {
  id: number;
  name: string;
  slug: string;
  icon_url: string | null;
};

const CF_CLASS_IDS: Record<StoreKind, number> = {
  mod: 6,
  resourcepack: 12,
  shader: 6552,
  datapack: 6945
};

const ENV_OPTIONS = [
  { id: "client", label: "Cliente" },
  { id: "server", label: "Servidor" }
];

const toggleInList = (list: string[], val: string) =>
  list.includes(val) ? list.filter(x => x !== val) : [...list, val];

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

const MR_AVATAR_STORAGE_KEY = "noxen-mr-author-avatars-v1";
let mrAvatarHydrated = false;
const mrAvatarMem = new Map<string, string | null>();
const mrAvatarInFlight = new Map<string, Promise<string | null>>();
let mrAvatarActive = 0;
const mrAvatarQueue: Array<() => void> = [];

function hydrateMrAvatars() {
  if (mrAvatarHydrated) return;
  mrAvatarHydrated = true;
  try {
    const raw = JSON.parse(localStorage.getItem(MR_AVATAR_STORAGE_KEY) || "{}");
    if (raw && typeof raw === "object") {
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === "string") {
          mrAvatarMem.set(k.toLowerCase(), v.length > 0 ? v : null);
        }
      }
    }
  } catch {
    // Ignora storage invalido
  }
}

function persistMrAvatar(usernameKey: string, url: string | null) {
  mrAvatarMem.set(usernameKey, url);
  try {
    const obj: Record<string, string> = {};
    mrAvatarMem.forEach((val, key) => {
      obj[key] = val ?? "";
    });
    localStorage.setItem(MR_AVATAR_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // Ignora limite de storage
  }
}

function getCachedMrAvatar(username: string): string | null | undefined {
  hydrateMrAvatars();
  const key = username.toLowerCase();
  return mrAvatarMem.has(key) ? mrAvatarMem.get(key) : undefined;
}

function runMrAvatarTask<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      mrAvatarActive += 1;
      fn()
        .then(resolve, reject)
        .finally(() => {
          mrAvatarActive -= 1;
          const next = mrAvatarQueue.shift();
          if (next) next();
        });
    };
    if (mrAvatarActive < 4) start();
    else mrAvatarQueue.push(start);
  });
}

function fetchMrAuthorAvatar(username: string): Promise<string | null> {
  const key = username.toLowerCase();
  const cached = getCachedMrAvatar(username);
  if (cached !== undefined) return Promise.resolve(cached);
  const pending = mrAvatarInFlight.get(key);
  if (pending) return pending;
  const req = runMrAvatarTask(() =>
    invoke<string | null>("get_modrinth_author_avatar", { username })
  )
    .then(url => {
      const clean = typeof url === "string" && url.trim().length > 0 ? url.trim() : null;
      persistMrAvatar(key, clean);
      return clean;
    })
    .catch(() => null)
    .finally(() => {
      mrAvatarInFlight.delete(key);
    });
  mrAvatarInFlight.set(key, req);
  return req;
}

function AuthorAvatar({
  author,
  source,
  avatarUrl
}: {
  author: string;
  source: "modrinth" | "curseforge";
  avatarUrl?: string | null;
}) {
  const cleanName = (author || "?").trim();
  const initial = (cleanName.charAt(0) || "?").toUpperCase();
  const spanRef = useRef<HTMLSpanElement>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    source === "curseforge" ? avatarUrl || null : getCachedMrAvatar(cleanName) ?? null
  );

  useEffect(() => {
    setImgFailed(false);
    if (source === "curseforge") {
      setResolvedUrl(avatarUrl || null);
      return;
    }
    const cached = getCachedMrAvatar(cleanName);
    if (cached !== undefined) {
      setResolvedUrl(cached);
      return;
    }
    setResolvedUrl(null);
    if (!/^[a-zA-Z0-9_-]+$/.test(cleanName)) return;

    let alive = true;
    let started = false;
    const triggerFetch = () => {
      if (started || !alive) return;
      started = true;
      void fetchMrAuthorAvatar(cleanName).then(url => {
        if (alive) setResolvedUrl(url);
      });
    };

    const el = spanRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      triggerFetch();
      return () => {
        alive = false;
      };
    }

    const io = new IntersectionObserver(
      entries => {
        if (entries.some(en => en.isIntersecting)) {
          io.disconnect();
          triggerFetch();
        }
      },
      { rootMargin: "120px" }
    );
    io.observe(el);
    return () => {
      alive = false;
      io.disconnect();
    };
  }, [source, cleanName, avatarUrl]);

  if (resolvedUrl && !imgFailed) {
    return (
      <span ref={spanRef} className="sk-author-avatar-wrap" aria-hidden="true">
        <img
          src={resolvedUrl}
          alt=""
          className="sk-author-avatar"
          loading="lazy"
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }

  return (
    <span ref={spanRef} className="sk-author-avatar-fallback" aria-hidden="true">
      {initial}
    </span>
  );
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
  const searchSeqRef = useRef(0);
  const [source, setSource] = useState<"modrinth" | "curseforge">("modrinth");
  const [kind, setKind] = useState<StoreKind | null>(initialKind);
  const [query, setQuery] = useState("");
  const [selectedVersion, setSelectedVersion] = useState(instance.version);
  const [selectedLoaders, setSelectedLoaders] = useState<string[]>(() => {
    const ld = instance.loader.toLowerCase();
    return LOADER_OPTIONS.some(l => l.id === ld) ? [ld] : [];
  });
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedEnvironments, setSelectedEnvironments] = useState<string[]>([]);
  const [openSourceOnly, setOpenSourceOnly] = useState(false);
  const [cfCategories, setCfCategories] = useState<CurseForgeCategory[]>([]);
  const [loadingCfCategories, setLoadingCfCategories] = useState(false);
  const [cfCategoriesError, setCfCategoriesError] = useState("");
  const [cfCatRetryTick, setCfCatRetryTick] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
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
    if (source !== "curseforge" || !kind) {
      setCfCategories([]);
      setLoadingCfCategories(false);
      setCfCategoriesError("");
      return;
    }
    let active = true;
    setCfCategories([]);
    setLoadingCfCategories(true);
    setCfCategoriesError("");
    const cfKey = loadUiSettings().curseforgeApiKey || null;
    invoke<CurseForgeCategory[]>("get_curseforge_categories", {
      classId: CF_CLASS_IDS[kind],
      apiKey: cfKey
    })
      .then(list => {
        if (active) setCfCategories(Array.isArray(list) ? list : []);
      })
      .catch(err => {
        if (active) {
          setCfCategories([]);
          setCfCategoriesError(String(err));
        }
      })
      .finally(() => {
        if (active) setLoadingCfCategories(false);
      });
    return () => {
      active = false;
    };
  }, [source, kind, cfCatRetryTick]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      const reqId = ++searchSeqRef.current;
      const isCurrent = () => active && reqId === searchSeqRef.current;
      if (!isCurrent()) return;
      setLoading(true);
      setError("");
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      const smart = prepareRemoteSmartQuery(query);
      setSmartHint(smart.hintLabel);
      const effSort = smart.isDescriptive ? "relevance" : sortMode;
      const effLoaders = kind === null || kind === "mod" ? selectedLoaders : [];
      const cfCategoryIds = selectedCategories
        .map(id => Number(id))
        .filter(n => Number.isInteger(n) && n > 0);
      try {
        const searchTask =
          source === "curseforge"
            ? invoke<ModrinthSearchResponse>("search_curseforge_paged", {
                projectType: kind,
                query: smart.apiQuery,
                versions: selectedVersion ? [selectedVersion] : [],
                loaders: effLoaders,
                categoryIds: cfCategoryIds.length > 0 ? cfCategoryIds : null,
                sortIndex: effSort,
                offset: (page - 1) * PAGE_SIZE,
                limit: PAGE_SIZE,
                apiKey: cfKey
              })
            : invoke<ModrinthSearchResponse>("search_modrinth_paged", {
                projectType: kind,
                query: smart.apiQuery,
                versions: selectedVersion ? [selectedVersion] : [],
                loaders: effLoaders,
                categories: selectedCategories,
                environments: selectedEnvironments.length > 0 ? selectedEnvironments : null,
                openSource: openSourceOnly ? true : null,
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
              .filter(p => p?.id && (!kind || !p.project_type || p.project_type === kind))
              .filter(p => !selectedVersion || !Array.isArray(p.game_versions) || p.game_versions.includes(selectedVersion))
              .filter(p => (kind !== null && kind !== "mod") || effLoaders.length === 0 || !Array.isArray(p.loaders) || effLoaders.some(ld => p.loaders!.includes(ld)))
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
                author: smart.authorCandidate as string,
                author_avatar: null
              }));
          } catch { return []; } finally { window.clearTimeout(tm); }
        };
        const [res, authorHits] = await Promise.all([searchTask, fetchAuthorProjects()]);
        if (isCurrent()) {
          const seenIds = new Set(res.hits.map(h => h.project_id));
          const uniqueAuthorHits = authorHits.filter(ah => !seenIds.has(ah.project_id));
          const combined = [...uniqueAuthorHits, ...res.hits];
          setItems(rankRemoteSmartResults(combined, query));
          setTotalHits(res.total_hits + uniqueAuthorHits.length);
        }
      } catch (err) {
        if (isCurrent()) {
          setError(String(err));
          setItems([]);
          setTotalHits(0);
        }
      } finally {
        if (isCurrent()) setLoading(false);
      }
    }, 200);

    return () => {
      active = false;
      searchSeqRef.current += 1;
      window.clearTimeout(timer);
    };
  }, [source, kind, query, selectedVersion, selectedLoaders, selectedCategories, selectedEnvironments, openSourceOnly, sortMode, page, retryTick]);

  const resolveInstallKind = (project: ModrinthProject): StoreKind => {
    if (kind) return kind;
    const cats = project.categories.map(c => c.toLowerCase());
    if (cats.includes("shader") || cats.includes("shaders")) return "shader";
    if (cats.includes("resourcepack") || cats.includes("resource pack") || cats.includes("texture packs")) return "resourcepack";
    if (cats.includes("datapack") || cats.includes("data pack") || cats.includes("data packs")) return "datapack";
    return "mod";
  };

  const handleSourceChange = (nextSource: "modrinth" | "curseforge") => {
    if (nextSource === source) return;
    setSource(nextSource);
    setSelectedCategories([]);
    setSelectedLoaders([]);
    setSelectedEnvironments([]);
    setOpenSourceOnly(false);
    setCfCategoriesError("");
    if (
      selectedVersion &&
      (selectedVersion !== instance.version ||
        (nextSource === "curseforge" && !/^\d+\.\d+(?:\.\d+)?$/.test(selectedVersion)))
    ) {
      setSelectedVersion("");
    }
    setPage(1);
  };

  const handleKindToggle = (nextKind: StoreKind) => {
    setKind(prev => (prev === nextKind ? null : nextKind));
    setSelectedCategories([]);
    setSelectedLoaders([]);
    setPage(1);
  };

  const installProject = async (project: ModrinthProject) => {
    if (installingId) return;
    setInstallingId(project.project_id);
    setError("");
    const targetKind = resolveInstallKind(project);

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
          if (targetKind === "mod") {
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
          contentType: targetKind,
          apiKey: cfKey
        });
      } else {
        await invoke<string>("install_modrinth_mod", {
          projectId: project.project_id,
          versionId: match.id,
          instanceId: instance.id,
          contentType: targetKind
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
        type: targetKind,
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
  const activeTypeLabel = kind ? (CONTENT_TYPES.find(t => t.id === kind)?.label ?? "Mods") : "Todos";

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
          const targetKind = resolveInstallKind(detailProject);
          if (source === "curseforge") {
            await invoke<string>("install_curseforge_file", {
              projectId: detailProject.project_id,
              fileId: ver.id,
              instanceId: instance.id,
              contentType: targetKind,
              apiKey: cfKey
            });
          } else {
            await invoke<string>("install_modrinth_mod", {
              projectId: detailProject.project_id,
              versionId: ver.id,
              instanceId: instance.id,
              contentType: targetKind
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
            type: targetKind,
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
              placeholder={`Buscar ${kind ? activeTypeLabel.toLowerCase() : "todo el contenido"}...`}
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
          {error && (
            <div className="nx-inline-error sk-error-banner">
              <span>{error}</span>
              <button
                type="button"
                className="sk-retry-btn"
                onClick={() => setRetryTick(n => n + 1)}
              >
                <RefreshCw size={13} />
                <span>Reintentar</span>
              </button>
            </div>
          )}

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
                            <AuthorAvatar author={item.author} source={source} avatarUrl={item.author_avatar} />
                            <span className="sk-browser-author-name">{item.author}</span>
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
              setKind(null);
              setSelectedLoaders([]);
              setSelectedCategories([]);
              setSelectedEnvironments([]);
              setOpenSourceOnly(false);
              setCfCategoriesError("");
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
              aria-pressed={source === "modrinth"}
              onClick={() => handleSourceChange("modrinth")}
            >
              <ModrinthLogo />
              <span>Modrinth</span>
            </button>
            <button
              type="button"
              className={`src-cf ${source === "curseforge" ? "active" : ""}`}
              aria-pressed={source === "curseforge"}
              onClick={() => handleSourceChange("curseforge")}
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
              const isActive = kind === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isActive}
                  className={`sk-filter-pill ${isActive ? "active" : ""}`}
                  onClick={() => handleKindToggle(item.id)}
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
            {LOADER_OPTIONS.map(ld => {
              const isActive = selectedLoaders.includes(ld.id);
              return (
                <button
                  key={ld.id}
                  type="button"
                  aria-pressed={isActive}
                  className={`sk-filter-pill ${isActive ? "active" : ""}`}
                  onClick={() => {
                    setSelectedLoaders(old => toggleInList(old, ld.id));
                    setPage(1);
                  }}
                >
                  {ld.renderIcon()}
                  <span>{ld.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {source === "modrinth" && (
          <div className="sk-filter-section">
            <span className="sk-filter-label">Entorno y licencia</span>
            <div className="sk-filter-pills">
              {ENV_OPTIONS.map(env => {
                const isActive = selectedEnvironments.includes(env.id);
                return (
                  <button
                    key={env.id}
                    type="button"
                    aria-pressed={isActive}
                    className={`sk-filter-pill ${isActive ? "active" : ""}`}
                    onClick={() => {
                      setSelectedEnvironments(old => toggleInList(old, env.id));
                      setPage(1);
                    }}
                  >
                    {env.id === "client" ? <Monitor size={13} /> : <Server size={13} />}
                    <span>{env.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={openSourceOnly}
                className={`sk-filter-pill ${openSourceOnly ? "active" : ""}`}
                onClick={() => {
                  setOpenSourceOnly(prev => !prev);
                  setPage(1);
                }}
              >
                <Code2 size={13} />
                <span>Solo código abierto</span>
              </button>
            </div>
          </div>
        )}

        <div className="sk-filter-section" style={{ borderBottom: "none", marginBottom: 0 }}>
          <span className="sk-filter-label">Categorías</span>
          {source === "curseforge" ? (
            !kind ? (
              <p className="sk-filter-hint">Selecciona un tipo de contenido para filtrar por categorías de CurseForge.</p>
            ) : loadingCfCategories ? (
              <div className="sk-filter-hint">
                <LoaderCircle className="mods-spinner" size={13} />
                <span>Cargando categorías...</span>
              </div>
            ) : cfCategoriesError ? (
              <div className="sk-filter-error-box">
                <span>{cfCategoriesError}</span>
                <button
                  type="button"
                  className="sk-mini-retry-btn"
                  onClick={() => setCfCatRetryTick(n => n + 1)}
                >
                  <RefreshCw size={12} />
                  <span>Reintentar</span>
                </button>
              </div>
            ) : cfCategories.length === 0 ? (
              <p className="sk-filter-hint">Sin categorías disponibles para este tipo.</p>
            ) : (
              <div className="sk-filter-pills sk-cf-cats">
                {cfCategories.map(cat => {
                  const catKey = String(cat.id);
                  const isActive = selectedCategories.includes(catKey);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={isActive}
                      className={`sk-filter-pill ${isActive ? "active" : ""}`}
                      onClick={() => {
                        setSelectedCategories(old => toggleInList(old, catKey));
                        setPage(1);
                      }}
                    >
                      {cat.icon_url && (
                        <img
                          src={cat.icon_url}
                          alt=""
                          className="sk-cat-icon"
                          loading="lazy"
                          onError={e => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                      )}
                      <span>{cat.name}</span>
                    </button>
                  );
                })}
              </div>
            )
          ) : (
            <div className="sk-filter-pills">
              {CATEGORIES.map(cat => {
                const isActive = selectedCategories.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={isActive}
                    className={`sk-filter-pill ${isActive ? "active" : ""}`}
                    onClick={() => {
                      setSelectedCategories(old => toggleInList(old, cat.id));
                      setPage(1);
                    }}
                  >
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}