import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { loadUiSettings } from "./settingsStore";
import SkSelect from "./SkSelect";
import ProjectDetailView, { type ProjectVersionItem } from "./ProjectDetailView";
import { listen } from "@tauri-apps/api/event";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Box,
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Download,
  Filter,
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
import {
  getPresetMeta,
  hydrateCustomIconsFromDisk,
  loadCustomIcons,
  saveInstanceCustomIcon
} from "./instanceIcons";
import { upsertModpackMeta } from "./modpackMetaStore";
import { ModrinthIcon as ModrinthLogo, CurseForgeIcon as CurseForgeLogo } from "./SourceLogos";
import { prepareRemoteSmartQuery, rankRemoteSmartResults } from "./smartSearch";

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
  downloads: number;
  date_published: string;
  primary_filename?: string | null;
};

type Instance = {
  id: string;
  name: string;
  version: string;
  loader: string;
  icon_preset?: string;
};

type StoredContentItem = {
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
  categories?: string[];
  description?: string;
  gameVersions?: string[];
  loaders?: string[];
};

type ModpackInstallResult = {
  instance: Instance;
  installed_files: string[];
  message: string;
};

type Props = {
  version: string;
  loader: string;
  instances: Instance[];
  onBack?: () => void;
  onToast?: (msg: string) => void;
  onInstancesUpdated?: () => void;
};

type ContentKind = "modpack" | "mod" | "resourcepack" | "shader" | "datapack";

const PAGE_SIZE = 21;

const CONTENT_TYPES: { id: ContentKind; label: string; icon: typeof Boxes }[] = [
  { id: "modpack", label: "Modpack", icon: Boxes },
  { id: "mod", label: "Mod", icon: Box },
  { id: "resourcepack", label: "Resource Pack", icon: Palette },
  { id: "shader", label: "Shader", icon: Sparkles },
  { id: "datapack", label: "Data Pack", icon: Package }
];

type CurseForgeCategory = {
  id: number;
  name: string;
  slug: string;
  icon_url: string | null;
};

const CF_CLASS_IDS: Record<ContentKind, number> = {
  mod: 6,
  modpack: 4471,
  resourcepack: 12,
  shader: 6552,
  datapack: 6945
};

const ENV_OPTIONS = [
  { id: "client", label: "Cliente" },
  { id: "server", label: "Servidor" }
];

const CATEGORIES = [
  { id: "adventure", label: "Adventure" },
  { id: "challenging", label: "Challenging" },
  { id: "combat", label: "Combat" },
  { id: "kitchen-sink", label: "Kitchen Sink" },
  { id: "lightweight", label: "Lightweight" },
  { id: "magic", label: "Magic" },
  { id: "multiplayer", label: "Multiplayer" },
  { id: "optimization", label: "Optimization" },
  { id: "quests", label: "Quests" },
  { id: "technology", label: "Tech" },
  { id: "decoration", label: "Decoration" },
  { id: "utility", label: "Utility" }
];

const POPULAR_VERSIONS = [
  "26.4", "26.3", "26.2", "26.1.2", "26.1.1", "26.1",
  "1.21.11", "1.21.10", "1.21.8", "1.21.5", "1.21.4",
  "1.21.1", "1.20.4", "1.20.1", "1.19.2", "1.18.2", "1.16.5", "1.12.2"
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

function normalizeModKey(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function matchProjectInItems(
  project: ModrinthProject,
  items: StoredContentItem[]
): StoredContentItem | undefined {
  const pid = project.project_id.toLowerCase();
  const s = normalizeModKey(project.slug || "");
  const t = normalizeModKey(project.title || "");
  return items.find(it => {
    if (it.projectId?.toLowerCase() === pid || it.curseforgeId?.toLowerCase() === pid) return true;
    const is = normalizeModKey(it.slug || "");
    const ina = normalizeModKey(it.name || "");
    return (s && is && s === is) || (t && ina && t === ina) || (s && ina && s === ina);
  });
}

const toggleInList = (list: string[], val: string) =>
  list.includes(val) ? list.filter(x => x !== val) : [...list, val];

function findRecommendedVersion(
  versions: ModVersion[],
  inst: Instance,
  kind: ContentKind
): { match: ModVersion | null; reason: string | null } {
  if (kind === "mod" && inst.loader.toLowerCase() === "vanilla") {
    return {
      match: null,
      reason: "Vanilla no soporta mods (requiere Fabric, Forge, NeoForge o Quilt)"
    };
  }

  const instLoader = inst.loader.toLowerCase();
  const candidates = versions.filter(v => {
    const verOk = v.game_versions.includes(inst.version);
    if (!verOk) return false;
    if (kind === "mod") {
      const vLoaders = v.loaders.map(l => l.toLowerCase());
      return vLoaders.includes(instLoader) || (instLoader === "quilt" && vLoaders.includes("fabric"));
    }
    return true;
  });

  if (candidates.length === 0) {
    return {
      match: null,
      reason: `No hay versión publicada para Minecraft ${inst.version}`
    };
  }

  const release = candidates.find(v => v.version_type === "release");
  return { match: release ?? candidates[0], reason: null };
}

function getUniqueInstanceName(baseTitle: string, existing: Instance[]): string {
  const clean = baseTitle.trim() || "Modpack";
  if (!existing.some(i => i.name.toLowerCase() === clean.toLowerCase())) {
    return clean;
  }
  let counter = 2;
  while (existing.some(i => i.name.toLowerCase() === `${clean} (${counter})`.toLowerCase())) {
    counter++;
  }
  return `${clean} (${counter})`;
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

export default function ModsPage({
  version,
  loader: _loader,
  instances,
  onBack,
  onToast,
  onInstancesUpdated
}: Props) {
  const initialVersion = version.match(/\d+\.\d+(?:\.\d+)?/)?.[0] ?? "";
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const installingModpackRef = useRef(false);
  const searchSeqRef = useRef(0);

  const [source, setSource] = useState<"modrinth" | "curseforge">("modrinth");
  const [contentType, setContentType] = useState<ContentKind | null>("modpack");
  const [query, setQuery] = useState("");
  const [selectedVersion, setSelectedVersion] = useState("");
  const [selectedLoaders, setSelectedLoaders] = useState<string[]>([]);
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
  const [currentPage, setCurrentPage] = useState(1);

  const [mods, setMods] = useState<ModrinthProject[]>([]);
  const [totalHits, setTotalHits] = useState(0);
  const [smartHint, setSmartHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [pendingMod, setPendingMod] = useState<ModrinthProject | null>(null);
  const [detailProject, setDetailProject] = useState<ModrinthProject | null>(null);
  const [modVersions, setModVersions] = useState<ModVersion[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [installingInstanceId, setInstallingInstanceId] = useState<string | null>(null);
  const [installingModpackId, setInstallingModpackId] = useState<string | null>(null);
  const [installingModpackTitle, setInstallingModpackTitle] = useState("");
  const [installProgressText, setInstallProgressText] = useState("");
  const [installMessage, setInstallMessage] = useState("");
  const [installError, setInstallError] = useState(false);

  const [installedMap, setInstalledMap] = useState<Record<string, StoredContentItem[]>>(() => {
    try {
      return JSON.parse(localStorage.getItem("noxen-instance-content") || "{}");
    } catch {
      return {};
    }
  });

  const [customIcons, setCustomIcons] = useState<Record<string, string>>(() => loadCustomIcons());
  useEffect(() => {
    setCustomIcons(loadCustomIcons());
    const syncIcons = () => setCustomIcons(loadCustomIcons());
    window.addEventListener("noxen-icons-updated", syncIcons);
    void hydrateCustomIconsFromDisk();
    return () => window.removeEventListener("noxen-icons-updated", syncIcons);
  }, [instances]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<string>("install-progress", event => {
      setInstallProgressText(event.payload);
    }).then(fn => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  const versionOptions = useMemo(
    () => Array.from(new Set([...(initialVersion ? [initialVersion] : []), ...POPULAR_VERSIONS])),
    [initialVersion]
  );

  useEffect(() => {
    if (source !== "curseforge" || !contentType) {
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
      classId: CF_CLASS_IDS[contentType],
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
  }, [source, contentType, cfCatRetryTick]);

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
      const effLoaders = contentType === null || contentType === "mod" || contentType === "modpack" ? selectedLoaders : [];
      const cfCategoryIds = selectedCategories
        .map(id => Number(id))
        .filter(n => Number.isInteger(n) && n > 0);
      try {
        const searchTask =
          source === "curseforge"
            ? invoke<ModrinthSearchResponse>("search_curseforge_paged", {
                projectType: contentType,
                query: smart.apiQuery,
                versions: selectedVersion ? [selectedVersion] : [],
                loaders: effLoaders,
                categoryIds: cfCategoryIds.length > 0 ? cfCategoryIds : null,
                sortIndex: effSort,
                offset: (currentPage - 1) * PAGE_SIZE,
                limit: PAGE_SIZE,
                apiKey: cfKey
              })
            : invoke<ModrinthSearchResponse>("search_modrinth_paged", {
                projectType: contentType,
                query: smart.apiQuery,
                versions: selectedVersion ? [selectedVersion] : [],
                loaders: effLoaders,
                categories: selectedCategories,
                environments: selectedEnvironments.length > 0 ? selectedEnvironments : null,
                openSource: openSourceOnly ? true : null,
                sortIndex: effSort,
                offset: (currentPage - 1) * PAGE_SIZE,
                limit: PAGE_SIZE
              });
        const fetchAuthorProjects = async (): Promise<ModrinthProject[]> => {
          if (source !== "modrinth" || !smart.authorCandidate || currentPage !== 1) return [];
          const ctrl = new AbortController();
          const tm = window.setTimeout(() => ctrl.abort(), 2400);
          try {
            const r = await fetch(`https://api.modrinth.com/v2/user/${encodeURIComponent(smart.authorCandidate)}/projects`, { signal: ctrl.signal });
            if (!r.ok) return [];
            const arr = (await r.json()) as Array<{ id?: string; slug?: string; title?: string; description?: string; categories?: string[]; downloads?: number; icon_url?: string | null; project_type?: string; game_versions?: string[]; loaders?: string[] }>;
            if (!Array.isArray(arr)) return [];
            return arr
              .filter(p => p?.id && (!contentType || !p.project_type || p.project_type === contentType))
              .filter(p => !selectedVersion || !Array.isArray(p.game_versions) || p.game_versions.includes(selectedVersion))
              .filter(p => effLoaders.length === 0 || !Array.isArray(p.loaders) || effLoaders.some(ld => p.loaders!.includes(ld)))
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
          setMods(rankRemoteSmartResults(combined, query));
          setTotalHits(res.total_hits + uniqueAuthorHits.length);
        }
      } catch (err) {
        if (isCurrent()) {
          setError(String(err));
          setMods([]);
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
  }, [source, contentType, query, selectedVersion, selectedLoaders, selectedCategories, selectedEnvironments, openSourceOnly, sortMode, currentPage, retryTick]);

  const goToPage = (pageNum: number) => {
    setCurrentPage(pageNum);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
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
      (!versionOptions.includes(selectedVersion) ||
        (nextSource === "curseforge" && !/^\d+\.\d+(?:\.\d+)?$/.test(selectedVersion)))
    ) {
      setSelectedVersion("");
    }
    setCurrentPage(1);
  };

  const handleContentTypeToggle = (nextId: ContentKind) => {
    setContentType(prev => (prev === nextId ? null : nextId));
    setSelectedCategories([]);
    setSelectedLoaders([]);
    setCurrentPage(1);
  };

  const clearFilters = () => {
    setContentType(null);
    setSelectedVersion("");
    setSelectedLoaders([]);
    setSelectedCategories([]);
    setSelectedEnvironments([]);
    setOpenSourceOnly(false);
    setCfCategoriesError("");
    setQuery("");
    setCurrentPage(1);
  };

  const installModpackAuto = async (mod: ModrinthProject) => {
    if (installingModpackRef.current || installingModpackId) return;
    installingModpackRef.current = true;
    setInstallingModpackId(mod.project_id);
    setInstallingModpackTitle(mod.title);
    setInstallProgressText("Consultando última versión...");
    setError("");

    try {
      const cfKey = loadUiSettings().curseforgeApiKey || null; const versions = await invoke<ModVersion[]>(source === "curseforge" ? "get_curseforge_versions" : "get_modrinth_versions", { ...(source === "curseforge" ? { apiKey: cfKey } : {}),
        projectId: mod.project_id
      });
      const sorted = [...versions].sort(
        (a, b) => Date.parse(b.date_published || "") - Date.parse(a.date_published || "")
      );
      const latest = sorted.find(v => v.version_type === "release") ?? sorted[0];
      if (!latest) {
        throw new Error("Este modpack no tiene versiones disponibles.");
      }

      const instanceName = getUniqueInstanceName(mod.title, instances);
      const res = await invoke<ModpackInstallResult>(source === "curseforge" ? "install_curseforge_modpack" : "install_modrinth_modpack", { ...(source === "curseforge" ? { fileId: latest.id, apiKey: cfKey } : { versionId: latest.id }),
        projectId: mod.project_id,
        versionId: latest.id,
        instanceName
      });

      if (mod.icon_url) {
        saveInstanceCustomIcon(res.instance.id, mod.icon_url);
        void invoke("sync_instance_folder_meta", { instanceId: res.instance.id, customIconDataUrl: mod.icon_url }).catch(() => {});
      }

      const storedMods: StoredContentItem[] = res.installed_files.map((fname, idx) => ({
        id: `${res.instance.id}-${idx}-${fname}`,
        name: fname.replace(/\.jar$/i, ""),
        author: mod.title,
        description: "Incluido en el modpack",
        versionLabel: res.instance.version,
        fileName: fname,
        enabled: true,
        type: "mod",
        iconUrl: null
      }));

      const nextMap = { ...installedMap, [res.instance.id]: storedMods };
      setInstalledMap(nextMap);
      localStorage.setItem("noxen-instance-content", JSON.stringify(nextMap));
      upsertModpackMeta(res.instance.id, {
        source,
        projectId: mod.project_id,
        versionId: latest.id,
        versionNumber: latest.version_number,
        mcVersion: res.instance.version,
        loader: res.instance.loader,
        title: mod.title,
        datePublished: latest.date_published,
        iconUrl: mod.icon_url
      });
      window.dispatchEvent(new CustomEvent("noxen-content-updated", { detail: { instanceId: res.instance.id } }));
      onInstancesUpdated?.();
      onToast?.(
        `Modpack "${res.instance.name}" (${res.instance.loader} ${res.instance.version}) instalado`
      );
    } catch (err) {
      setError(`Error instalando ${mod.title}: ${String(err)}`);
      onToast?.(`Error al instalar ${mod.title}`);
    } finally {
      installingModpackRef.current = false;
      setInstallingModpackId(null);
      setInstallingModpackTitle("");
      setInstallProgressText("");
    }
  };

  const handleCardAction = async (mod: ModrinthProject) => {
    if (contentType === "modpack") {
      await installModpackAuto(mod);
      return;
    }

    setPendingMod(mod);
    setModVersions([]);
    setInstallingInstanceId(null);
    setInstallMessage("");
    setInstallError(false);
    setLoadingVersions(true);

    try {
      const cfKey = loadUiSettings().curseforgeApiKey || null; const versions = await invoke<ModVersion[]>(source === "curseforge" ? "get_curseforge_versions" : "get_modrinth_versions", { ...(source === "curseforge" ? { apiKey: cfKey } : {}),
        projectId: mod.project_id
      });
      const sorted = [...versions].sort(
        (a, b) => Date.parse(b.date_published || "") - Date.parse(a.date_published || "")
      );
      setModVersions(sorted);
    } catch (err) {
      setInstallError(true);
      setInstallMessage(String(err));
    } finally {
      setLoadingVersions(false);
    }
  };

  const installIntoInstanceAuto = async (inst: Instance, recommended: ModVersion) => {
    if (!pendingMod || installingInstanceId) return;
    setInstallingInstanceId(inst.id);
    setInstallError(false);
    setInstallMessage("");

    try {
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      const itemType: StoredContentItem["type"] = (() => {
        if (contentType === "resourcepack") return "resourcepack";
        if (contentType === "shader") return "shader";
        if (contentType === "datapack") return "datapack";
        if (contentType === "mod") return "mod";
        const cats = pendingMod.categories.map(c => c.toLowerCase());
        if (cats.includes("shader") || cats.includes("shaders")) return "shader";
        if (cats.includes("resourcepack") || cats.includes("resource pack") || cats.includes("texture packs")) return "resourcepack";
        if (cats.includes("datapack") || cats.includes("data pack") || cats.includes("data packs")) return "datapack";
        return "mod";
      })();
      if (source === "curseforge") {
        await invoke<string>("install_curseforge_file", {
          projectId: pendingMod.project_id,
          fileId: recommended.id,
          instanceId: inst.id,
          contentType: itemType,
          apiKey: cfKey
        });
      } else {
        await invoke<string>("install_modrinth_mod", {
          projectId: pendingMod.project_id,
          versionId: recommended.id,
          instanceId: inst.id,
          contentType: itemType
        });
      }

      const newItem: StoredContentItem = {
        id: `${pendingMod.project_id}-${recommended.id}-${Date.now()}`,
        projectId: pendingMod.project_id,
        curseforgeId: source === "curseforge" ? pendingMod.project_id : undefined,
        versionId: recommended.id,
        slug: pendingMod.slug,
        source,
        datePublished: recommended.date_published,
        name: pendingMod.title,
        author: pendingMod.author,
        description: pendingMod.description,
        versionLabel: recommended.version_number,
        fileName: recommended.primary_filename || `${pendingMod.slug}-${recommended.version_number}.jar`,
        enabled: true,
        type: itemType,
        iconUrl: pendingMod.icon_url,
        categories: pendingMod.categories,
        gameVersions: recommended.game_versions,
        loaders: recommended.loaders
      };

      const nextMap = {
        ...installedMap,
        [inst.id]: [newItem, ...(installedMap[inst.id] ?? [])]
      };
      setInstalledMap(nextMap);
      localStorage.setItem("noxen-instance-content", JSON.stringify(nextMap));
      onToast?.(`${pendingMod.title} (${recommended.version_number}) instalado en ${inst.name}`);
    } catch (err) {
      setInstallError(true);
      setInstallMessage(String(err));
    } finally {
      setInstallingInstanceId(null);
    }
  };

  const activeTypeLabel = contentType ? (CONTENT_TYPES.find(t => t.id === contentType)?.label ?? "Contenido") : "Todos";
  const totalPages = Math.max(1, Math.ceil(totalHits / PAGE_SIZE));
  const startItem = totalHits === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const endItem = Math.min(currentPage * PAGE_SIZE, totalHits);
  const pageNumbers = getPageNumbers(currentPage, totalPages);

  const installModpackVersion = async (mod: ModrinthProject, ver: ProjectVersionItem) => {
    if (installingModpackRef.current || installingModpackId) return;
    installingModpackRef.current = true;
    setInstallingModpackId(mod.project_id);
    setInstallingModpackTitle(mod.title);
    setInstallProgressText(`Instalando ${ver.version_number}...`);
    try {
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      const instanceName = getUniqueInstanceName(mod.title, instances);
      const res = await invoke<ModpackInstallResult>(
        source === "curseforge" ? "install_curseforge_modpack" : "install_modrinth_modpack",
        {
          ...(source === "curseforge" ? { fileId: ver.id, apiKey: cfKey } : { versionId: ver.id }),
          projectId: mod.project_id,
          versionId: ver.id,
          instanceName
        }
      );
      if (mod.icon_url) {
        saveInstanceCustomIcon(res.instance.id, mod.icon_url);
        void invoke("sync_instance_folder_meta", { instanceId: res.instance.id, customIconDataUrl: mod.icon_url }).catch(() => {});
      }
      const storedMods: StoredContentItem[] = res.installed_files.map((fname, idx) => ({
        id: `${res.instance.id}-${idx}-${fname}`,
        name: fname.replace(/\.jar$/i, ""),
        author: mod.title,
        description: "Incluido en el modpack",
        versionLabel: res.instance.version,
        fileName: fname,
        enabled: true,
        type: "mod",
        iconUrl: null
      }));
      const nextMap = { ...installedMap, [res.instance.id]: storedMods };
      setInstalledMap(nextMap);
      localStorage.setItem("noxen-instance-content", JSON.stringify(nextMap));
      upsertModpackMeta(res.instance.id, {
        source,
        projectId: mod.project_id,
        versionId: ver.id,
        versionNumber: ver.version_number,
        mcVersion: res.instance.version,
        loader: res.instance.loader,
        title: mod.title,
        datePublished: ver.date_published,
        iconUrl: mod.icon_url
      });
      window.dispatchEvent(new CustomEvent("noxen-content-updated", { detail: { instanceId: res.instance.id } }));
      onInstancesUpdated?.();
      onToast?.(`Modpack "${res.instance.name}" (${ver.version_number}) instalado`);
    } catch (err) {
      onToast?.(`Error al instalar ${mod.title}: ${String(err)}`);
    } finally {
      installingModpackRef.current = false;
      setInstallingModpackId(null);
      setInstallingModpackTitle("");
      setInstallProgressText("");
    }
  };

  return (
    <>
    {detailProject ? (
      <ProjectDetailView
        project={detailProject}
        source={source}
        contentTypeLabel={activeTypeLabel}
        isModpack={contentType === "modpack"}
        installing={installingModpackId === detailProject.project_id}
        onInstallDefault={() => void handleCardAction(detailProject)}
        onInstallVersion={
          contentType === "modpack"
            ? async ver => { await installModpackVersion(detailProject, ver); }
            : undefined
        }
        onBack={() => setDetailProject(null)}
      />
    ) : (
    <div className="sk-content-shell">
      <div className="sk-content-main" ref={scrollContainerRef}>
        <div className="sk-content-inner">
          {onBack && (
            <button type="button" className="sk-back-link" onClick={onBack}>
              <ArrowLeft size={15} /> Volver
            </button>
          )}

          <header className="sk-content-header">
            <div>
              <h1>Centro de contenido</h1>
              <p>Busca e instala increíbles modpacks, mods y recursos</p>
            </div>
          </header>

          <label className="sk-content-search">
            <Search size={17} />
            <input
              value={query}
              onChange={e => {
                setQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder={`Buscar ${contentType ? activeTypeLabel.toLowerCase() : "todo el contenido"}...`}
            />
            {query && (
              <button
                type="button"
                className="sk-action-icon"
                onClick={() => {
                  setQuery("");
                  setCurrentPage(1);
                }}
                aria-label="Limpiar búsqueda"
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
                  setCurrentPage(1);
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
                  title="Cuadrícula"
                >
                  <LayoutGrid size={15} />
                </button>
                <button
                  type="button"
                  className={viewMode === "list" ? "active" : ""}
                  onClick={() => setViewMode("list")}
                  title="Lista"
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

          {false ? (
            <div className="nx-empty-library">
              <h3>CurseForge</h3>
              <p>
                La integración directa con CurseForge estará disponible próximamente. Cambia a{" "}
                <strong>Modrinth</strong> en el panel derecho para explorar e instalar ahora mismo.
              </p>
              <button
                type="button"
                className="sk-add-btn"
                onClick={() => setSource("modrinth")}
              >
                Usar Modrinth
              </button>
            </div>
          ) : loading ? (
            <div className="mods-loading">
              <LoaderCircle className="mods-spinner" size={26} />
              <span>Buscando en {source === "curseforge" ? "CurseForge" : "Modrinth"}...</span>
            </div>
          ) : mods.length > 0 ? (
            <>
              <div className={`sk-browser-grid ${viewMode}`}>
                {mods.map(mod => {
                  const banner = mod.featured_gallery || mod.gallery?.[0] || null;
                  const isBusyMod =
                    pendingMod?.project_id === mod.project_id && !!installingInstanceId;
                  const isBusyPack = installingModpackId === mod.project_id;
                  const isBusyCard = isBusyMod || isBusyPack;

                  return (
                    <div
                      key={mod.project_id}
                      role="button"
                      tabIndex={0}
                      className="sk-browser-card"
                      onClick={() => setDetailProject(mod)}
                      onKeyDown={e => { if (e.key === "Enter") setDetailProject(mod); }}
                    >
                      <div className="sk-browser-banner">
                        {banner && <img src={banner} alt={mod.title} loading="lazy" />}
                        <span className={`sk-source-pill ${source}`} title={source === "curseforge" ? "CurseForge" : "Modrinth"}>{source === "curseforge" ? <CurseForgeLogo size={13} /> : <ModrinthLogo size={13} />}</span>
                        <div className="sk-browser-icon">
                          {mod.icon_url ? (
                            <img src={mod.icon_url} alt={mod.title} loading="lazy" />
                          ) : (
                            <Package size={20} />
                          )}
                        </div>
                      </div>

                      <div className="sk-browser-body">
                        <div className="sk-browser-top-row">
                          <strong>{mod.title}</strong>
                          <span>
                            <Download size={12} /> {formatDownloads(mod.downloads)}
                          </span>
                        </div>
                        <p className="sk-browser-desc">{mod.description}</p>
                        <div className="sk-browser-footer">
                          <span className="sk-browser-author">
                            <AuthorAvatar author={mod.author} source={source} avatarUrl={mod.author_avatar} />
                            <span className="sk-browser-author-name">{mod.author}</span>
                          </span>
                          <button
                            type="button"
                            className="sk-card-install-pill"
                            disabled={!!installingModpackId && !isBusyPack}
                            onClick={e => {
                              e.stopPropagation();
                              void handleCardAction(mod);
                            }}
                          >
                            {isBusyCard ? (
                              <>
                                <LoaderCircle className="mods-spinner" size={12} /> Instalando...
                              </>
                            ) : (
                              <>
                                <Download size={11} /> Instalar
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="sk-pagination-bar">
                <div className="sk-pagination-info">
                  Mostrando{" "}
                  <strong>
                    {startItem}-{endItem}
                  </strong>{" "}
                  de <strong>{totalHits.toLocaleString("es-CO")}</strong>
                </div>

                <div className="sk-pagination-controls">
                  <button
                    type="button"
                    className="sk-page-btn"
                    disabled={currentPage <= 1}
                    onClick={() => goToPage(currentPage - 1)}
                    aria-label="Página anterior"
                  >
                    <ChevronLeft size={14} />
                  </button>

                  {pageNumbers.map((p, idx) =>
                    p === "..." ? (
                      <span key={`e-${idx}`} className="sk-page-ellipsis">
                        ...
                      </span>
                    ) : (
                      <button
                        key={p}
                        type="button"
                        className={`sk-page-btn ${currentPage === p ? "active" : ""}`}
                        onClick={() => goToPage(p)}
                      >
                        {p}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    className="sk-page-btn"
                    disabled={currentPage >= totalPages}
                    onClick={() => goToPage(currentPage + 1)}
                    aria-label="Página siguiente"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="nx-empty-library">
              <h3>Sin resultados</h3>
              <p>Prueba ajustando los filtros o términos de búsqueda.</p>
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
          <button type="button" className="sk-clear-filters-btn" onClick={clearFilters}>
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
              const isActive = contentType === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isActive}
                  className={`sk-filter-pill ${isActive ? "active" : ""}`}
                  onClick={() => handleContentTypeToggle(item.id)}
                >
                  <Icon size={13} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="sk-filter-section">
          <span className="sk-filter-label">Versión del juego</span>
          <SkSelect
            fullWidth
            searchable
            value={selectedVersion}
            onChange={val => {
              setSelectedVersion(val);
              setCurrentPage(1);
            }}
            options={[
              { value: "", label: "Cualquier versión" },
              ...versionOptions.map(v => ({ value: v, label: v }))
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
                    setCurrentPage(1);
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
                      setCurrentPage(1);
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
                  setCurrentPage(1);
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
            !contentType ? (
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
                        setCurrentPage(1);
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
                      setCurrentPage(1);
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
    )}
      {installingModpackId && (
        <div className="sk-modpack-progress">
          <LoaderCircle className="mods-spinner" size={16} />
          <span>
            {installingModpackTitle}: {installProgressText || "Preparando descarga..."}
          </span>
        </div>
      )}

      {pendingMod && contentType !== "modpack" && (
        <div
          className="sk-modal-backdrop"
          onClick={() => !installingInstanceId && setPendingMod(null)}
        >
          <div className="sk-pick-modal" onClick={e => e.stopPropagation()}>
            <div className="sk-pick-head">
              <div className="sk-pick-title-wrap">
                <div className="sk-pick-mod-icon">
                  {pendingMod.icon_url ? (
                    <img src={pendingMod.icon_url} alt={pendingMod.title} />
                  ) : (
                    <Package size={20} />
                  )}
                </div>
                <div style={{ minWidth: 0 }}>
                  <h2>Instalar &ldquo;{pendingMod.title}&rdquo;</h2>
                  <p>Elige una instancia para instalar automáticamente la versión recomendada</p>
                </div>
              </div>
              <button
                type="button"
                className="sk-modal-close"
                disabled={!!installingInstanceId}
                onClick={() => setPendingMod(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="sk-pick-list">
              {loadingVersions ? (
                <div className="mods-loading" style={{ minHeight: 140 }}>
                  <LoaderCircle className="mods-spinner" size={22} />
                  <span>Comprobando compatibilidad con tus instancias...</span>
                </div>
              ) : instances.length === 0 ? (
                <div className="sk-code-box">No tienes instancias creadas todavía.</div>
              ) : (
                instances.map(inst => {
                  const preset = getPresetMeta(inst.icon_preset);
                  const customImg = customIcons[inst.id];
                  const matchedInInst = matchProjectInItems(pendingMod, installedMap[inst.id] ?? []);
                  const isInstalled = !!matchedInInst;
                  const installedSrc =
                    matchedInInst?.source ||
                    (matchedInInst?.projectId && /^\d+$/.test(matchedInInst.projectId)
                      ? "curseforge"
                      : "modrinth");
                  const { match, reason } = findRecommendedVersion(
                    modVersions,
                    inst,
                    contentType ?? "mod"
                  );
                  const isBusy = installingInstanceId === inst.id;
                  const disabled = isInstalled || !match || !!installingInstanceId;

                  return (
                    <button
                      key={inst.id}
                      type="button"
                      className="sk-pick-row"
                      disabled={disabled}
                      onClick={() => {
                        if (match) void installIntoInstanceAuto(inst, match);
                      }}
                    >
                      <div className="sk-pick-row-left">
                        <div
                          className="sk-pick-inst-icon"
                          style={{ background: preset.bg, color: preset.fg }}
                        >
                          {customImg ? (
                            <img src={customImg} alt={inst.name} />
                          ) : (
                            <span>{preset.short}</span>
                          )}
                        </div>
                        <div className="sk-pick-inst-info">
                          <strong>{inst.name}</strong>
                          <span>
                            {inst.version} · {inst.loader}
                          </span>
                          {reason && (
                            <span className="sk-pick-warn">
                              <AlertTriangle size={12} /> {reason}
                            </span>
                          )}
                        </div>
                      </div>

                      {isBusy ? (
                        <LoaderCircle className="mods-spinner" size={16} />
                      ) : isInstalled ? (
                        <span
                          className="sk-pick-installed"
                          title={
                            installedSrc !== source
                              ? `Instalado desde ${installedSrc === "curseforge" ? "CurseForge" : "Modrinth"}`
                              : "Instalado"
                          }
                        >
                          <Check size={14} />
                          <span>Instalado</span>
                          {installedSrc !== source && (
                            <span
                              className={`sk-installed-src-icon ${installedSrc}`}
                              aria-label={installedSrc === "curseforge" ? "CurseForge" : "Modrinth"}
                            >
                              {installedSrc === "curseforge" ? <CurseForgeLogo /> : <ModrinthLogo />}
                            </span>
                          )}
                        </span>
                      ) : match ? (
                        <span className="sk-pick-action-hint">Instalar {match.version_number}</span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>

            {installMessage && installError && (
              <div className="nx-inline-error">{installMessage}</div>
            )}
          </div>
        </div>
      )}
    </>
  );
}