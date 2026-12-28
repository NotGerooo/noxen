import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpCircle,
  Box,
  Boxes,
  CheckSquare,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Gamepad2,
  Globe,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Image,
  Keyboard,
  Layers,
  LoaderCircle,
  MoreVertical,
  Package,
  Palette,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  TriangleAlert,
  Upload,
  X
} from "lucide-react";
import ConfirmModal from "./ConfirmModal";
import CreateInstanceModal, { type ImportedInstanceResult } from "./CreateInstanceModal";
import SkSelect from "./SkSelect";
import IconPickerModal from "./IconPickerModal";
import InstanceContentBrowser, { InstalledContentItem } from "./InstanceContentBrowser";
import ProjectDetailView, { type ProjectDetailInput, type ProjectVersionItem } from "./ProjectDetailView";
import InstanceSettingsModal, {
  InstanceItem,
  MinecraftVersion
} from "./InstanceSettingsModal";
import InstanceTabsContent from "./InstanceTabsContent";
import KeybindsPanel from "./KeybindsPanel";
import {
  getPresetMeta,
  hydrateCustomIconsFromDisk,
  loadCustomIcons,
  saveInstanceCustomIcon
} from "./instanceIcons";
import {
  type InstanceModpackMeta,
  hydrateModpackMetaFromDisk,
  loadModpackMetaMap,
  saveModpackMetaMap
} from "./modpackMetaStore";
import { loadUiSettings } from "./settingsStore";
import { bootCache, dedupeInstalled, dedupeInstalledMap, installedItemKey, upsertInstalledItem } from "./preloadCache"; import ModFoldersSection from "./ModFoldersSection"; import ModFolderModal from "./ModFolderModal"; import LibraryView from "./LibraryView";
import ModalPortal from "./ModalPortal";
import { CurseForgeIcon, ModrinthIcon, SourceCornerBadge } from "./SourceLogos";
import { scoreLocalSmartItem } from "./smartSearch"; import {   type AvailableUpdate, type DiskModInfo, type ModFolderCategory, type ModFolderItem,   type ModpackUpdateInfo, type ModVersion, type SearchResultLite,   MOD_FOLDERS_STORAGE_KEY, MOD_ORDER_STORAGE_KEY, FOLDER_CATEGORIES, detectAutoModCategory, isClearLibraryMod, normalizeModDepId,   formatLastPlayed, formatPlaytime,   loadModFoldersMap, loadModOrderMap, normalizeModFileKey, saveModFoldersMap, saveModOrderMap } from "./modFoldersTypes";

export type InstanceLaunchStatus = {
  instanceId: string;
  phase: "installing" | "launching" | "running" | "error";
  label: string;
};

type Props = {
  selectedName: string;
  requestedInstanceId?: string | null;
  requestedInstanceNonce?: number;
  requestedLibraryNonce?: number;
  requestedCreateNonce?: number;
  onSelect: (name: string, version: string, loader: string) => void;
  onPlayInstance?: (inst: InstanceItem) => void;
  onCloseInstance?: (inst: InstanceItem) => void;
  onToast?: (msg: string) => void;
  launchingId?: string | null;
  launchStatus?: InstanceLaunchStatus | null;
  onInstancesChange?: (list: InstanceItem[]) => void;
  onOpenContentBrowser?: (
    inst: InstanceItem,
    initialKind: InstalledContentItem["type"],
    installedItems: InstalledContentItem[]
  ) => void;
};

type ViewMode = "grid" | "list";
type SortMode = "lastPlayed" | "name" | "version";
type InstanceTabId = "Contenido" | "Mundos" | "Galería" | "Archivos" | "Consola" | "Keybinds";

interface TabPrefs {
  order: InstanceTabId[];
  visible: Record<InstanceTabId, boolean>;
  favorite: InstanceTabId;
}

const DEFAULT_ORDER: InstanceTabId[] = ["Contenido", "Mundos", "Galería", "Archivos", "Consola", "Keybinds"];

const DEFAULT_TAB_PREFS: TabPrefs = {
  order: DEFAULT_ORDER,
  visible: {
    Contenido: true,
    Mundos: true,
    "Galería": true,
    Archivos: true,
    Consola: false,
    Keybinds: true
  },
  favorite: "Contenido"
};

const TAB_ICONS: Record<InstanceTabId, typeof Layers> = {
  Contenido: Layers,
  Mundos: Globe,
  "Galería": Image,
  Archivos: Folder,
  Consola: Terminal,
  Keybinds: Keyboard
};

function normalizeTabPrefs(raw: unknown): TabPrefs {
  if (!raw || typeof raw !== "object") return DEFAULT_TAB_PREFS;
  const obj = raw as { order?: unknown; visible?: Record<string, boolean>; favorite?: unknown };
  const validOrder = Array.isArray(obj.order)
    ? obj.order.filter((id): id is InstanceTabId => typeof id === "string" && DEFAULT_ORDER.includes(id as InstanceTabId))
    : [];
  const mergedOrder: InstanceTabId[] = [...validOrder];
  DEFAULT_ORDER.forEach(id => {
    if (!mergedOrder.includes(id)) mergedOrder.push(id);
  });
  const fav = typeof obj.favorite === "string" && DEFAULT_ORDER.includes(obj.favorite as InstanceTabId)
    ? (obj.favorite as InstanceTabId)
    : "Contenido";
  return {
    order: mergedOrder,
    visible: { ...DEFAULT_TAB_PREFS.visible, ...(obj.visible || {}) },
    favorite: fav
  };
}

function loadTabPrefs(): TabPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem("noxen-instance-tabs") || "null");
    return normalizeTabPrefs(raw);
  } catch {
    return DEFAULT_TAB_PREFS;
  }
}

function getContentSubdir(type: InstalledContentItem["type"]): string {
  if (type === "resourcepack") return "resourcepacks";
  if (type === "shader") return "shaderpacks";
  if (type === "datapack") return "datapacks";
  return "mods";
}

function isModVersionCompatible(
  v: Pick<ModVersion, "game_versions" | "loaders">,
  inst: InstanceItem,
  contentType: InstalledContentItem["type"]
): boolean {
  if (!v.game_versions.includes(inst.version)) return false;
  if (contentType !== "mod") return true;
  const instLoader = inst.loader.toLowerCase();
  if (instLoader === "vanilla") return false;
  const vLoaders = v.loaders.map(l => l.toLowerCase());
  return vLoaders.includes(instLoader) || (instLoader === "quilt" && vLoaders.includes("fabric"));
}

function getItemCompatibility(
  item: InstalledContentItem,
  inst: InstanceItem
): { incompatible: boolean; reason: string } {
  const instLoader = inst.loader.toLowerCase();
  const itemLoaders = (item.loaders ?? []).map(l => l.toLowerCase());
  const itemGameVersions = item.gameVersions ?? [];

  if (item.type === "mod") {
    if (instLoader === "vanilla") {
      return {
        incompatible: true,
        reason: "La instancia usa Vanilla y no soporta mods"
      };
    }

    const loaderOk =
      itemLoaders.length === 0 ||
      itemLoaders.includes(instLoader) ||
      (instLoader === "quilt" && itemLoaders.includes("fabric"));

    const verOk =
      itemGameVersions.length === 0 || itemGameVersions.includes(inst.version);

    if (!loaderOk && !verOk) {
      return {
        incompatible: true,
        reason: `Para ${item.loaders?.join("/")} · MC ${itemGameVersions.slice(0, 2).join(", ")}`
      };
    }
    if (!loaderOk) {
      return {
        incompatible: true,
        reason: `Loader incorrecto (${item.loaders?.join("/")}, requiere ${inst.loader})`
      };
    }
    if (!verOk) {
      return {
        incompatible: true,
        reason: `Para MC ${itemGameVersions.slice(0, 2).join(", ")} (requiere ${inst.version})`
      };
    }
  } else if (itemGameVersions.length > 0 && !itemGameVersions.includes(inst.version)) {
    return {
      incompatible: true,
      reason: `Para MC ${itemGameVersions.slice(0, 2).join(", ")} (requiere ${inst.version})`
    };
  }

  return { incompatible: false, reason: "" };
}

function normalizeMatchKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isManagedModpackInstance(inst: InstanceItem, map: Record<string, InstanceModpackMeta>): boolean {
  return !!map[inst.id] || inst.id.startsWith("mp-") || inst.id.startsWith("cf-");
}

function formatSourceLabel(src: "modrinth" | "curseforge"): string {
  return src === "curseforge" ? "CurseForge" : "Modrinth";
}

function getItemSource(item: InstalledContentItem): "modrinth" | "curseforge" | null {
  if (item.source === "curseforge" || item.source === "modrinth") return item.source;
  if (item.projectId) return /^\d+$/.test(item.projectId) ? "curseforge" : "modrinth";
  if (item.curseforgeId) return "curseforge";
  return null;
}



export default function InstancesPage({
  selectedName,
  requestedInstanceId,
  requestedInstanceNonce,
  requestedLibraryNonce,
  requestedCreateNonce,
  onSelect,
  onPlayInstance,
  onCloseInstance,
  onToast,
  launchingId,
  launchStatus,
  onInstancesChange,
  onOpenContentBrowser
}: Props) {
  const [confirmCloseInst, setConfirmCloseInst] = useState<InstanceItem | null>(null);
  const requestCloseInstance = (inst: InstanceItem) => {
    if (launchStatus?.instanceId === inst.id && launchStatus.phase === "running") {
      setConfirmCloseInst(inst);
    } else {
      onCloseInstance?.(inst);
    }
  };
  const closeConfirmModal = confirmCloseInst ? (
    <ModalPortal>
      <ConfirmModal
        open={true}
        title="Forzar cierre"
        message={`"${confirmCloseInst.name}" está en ejecución. Forzar el cierre puede hacerte perder progreso no guardado. ¿Continuar?`}
        confirmLabel="Cerrar"
        cancelLabel="Cancelar"
        danger
        onCancel={() => setConfirmCloseInst(null)}
        onConfirm={() => {
          const target = confirmCloseInst;
          setConfirmCloseInst(null);
          onCloseInstance?.(target);
        }}
      />
    </ModalPortal>
  ) : null;
  const [instances, setInstances] = useState<InstanceItem[]>(() => bootCache.instances ?? []);
  const [loaded, setLoaded] = useState(() => !!bootCache.instances);
  const [error, setError] = useState("");
  const [versions, setVersions] = useState<MinecraftVersion[]>(() => bootCache.versions ?? []);
  const [versionsLoading, setVersionsLoading] = useState(() => !bootCache.versions);
  const [customIcons, setCustomIcons] = useState<Record<string, string>>(() => loadCustomIcons());

  const [query, setQuery] = useState("");
  const [view, setView] = useState<ViewMode>("grid");
  const [sort, setSort] = useState<SortMode>("lastPlayed");
  const [showForm, setShowForm] = useState(false);
  const [createModalMode, setCreateModalMode] = useState<"create" | "import">("create");
  const [exportModalInst, setExportModalInst] = useState<InstanceItem | null>(null);
  const [exportName, setExportName] = useState("");
  const [exportIncludeSaves, setExportIncludeSaves] = useState(true);
  const [exportIncludeShots, setExportIncludeShots] = useState(false);
  const [exportFullMode, setExportFullMode] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importReport, setImportReport] = useState<ImportedInstanceResult | null>(null);
  const [confirmDeleteInst, setConfirmDeleteInst] = useState<InstanceItem | null>(null);

  const [activeInstanceId, setActiveInstanceId] = useState<string | null>(
    requestedInstanceId ?? null
  );
  const [settingsModalInstance, setSettingsModalInstance] = useState<InstanceItem | null>(null);
  const [iconPickerForInstance, setIconPickerForInstance] = useState<InstanceItem | null>(null);

  const [tabPrefs, setTabPrefs] = useState<TabPrefs>(loadTabPrefs);
  const [instanceTab, setInstanceTab] = useState<InstanceTabId>(tabPrefs.favorite);
  const [tabsPopoverOpen, setTabsPopoverOpen] = useState(false);
  const [draggedTab, setDraggedTab] = useState<InstanceTabId | null>(null);
  const [dragOverTab, setDragOverTab] = useState<InstanceTabId | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [editingHeroName, setEditingHeroName] = useState(false);
  const [heroNameDraft, setHeroNameDraft] = useState("");

  const [browsingStore, setBrowsingStore] = useState(false);
  const [detailItem, setDetailItem] = useState<InstalledContentItem | null>(null);
  const [detailResolved, setDetailResolved] = useState<{
    project: ProjectDetailInput;
    source: "modrinth" | "curseforge";
    installedVersionId?: string;
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailLocalFallback, setDetailLocalFallback] = useState(false);
  const detailSeqRef = useRef(0);

  const closeModDetail = useCallback(() => {
    detailSeqRef.current += 1;
    setDetailItem(null);
    setDetailResolved(null);
    setDetailLoading(false);
    setDetailLocalFallback(false);
  }, []);

  const openModDetail = useCallback((item: InstalledContentItem) => {
    const reqId = ++detailSeqRef.current;
    setDetailItem(item);
    setDetailResolved(null);
    setDetailLocalFallback(false);

    const inferredSrc: "modrinth" | "curseforge" =
      item.source ||
      (item.curseforgeId ? "curseforge" : item.projectId && /^\d+$/.test(item.projectId) ? "curseforge" : "modrinth");
    const directId =
      inferredSrc === "curseforge"
        ? item.curseforgeId || item.projectId || ""
        : item.projectId || "";

    if (directId) {
      setDetailLoading(false);
      setDetailResolved({
        source: inferredSrc,
        installedVersionId: item.versionId,
        project: {
          project_id: directId,
          slug: item.slug || "",
          title: item.name,
          description: item.description || "",
          categories: item.categories ?? [],
          downloads: 0,
          icon_url: item.iconUrl ?? null,
          gallery: [],
          featured_gallery: null,
          author: item.author || (inferredSrc === "curseforge" ? "CurseForge" : "Modrinth")
        }
      });
      return;
    }

    if (!item.sha1) {
      setDetailLoading(false);
      setDetailLocalFallback(true);
      return;
    }

    setDetailLoading(true);
    const sha1 = item.sha1;
    void (async () => {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 8000);
      try {
        const verResp = await fetch(
          `https://api.modrinth.com/v2/version_file/${encodeURIComponent(sha1)}?algorithm=sha1`,
          { signal: ctrl.signal }
        );
        if (!verResp.ok) throw new Error("not-found");
        const verJson = (await verResp.json()) as { id?: string; project_id?: string };
        if (!verJson?.project_id) throw new Error("no-project");
        const projResp = await fetch(
          `https://api.modrinth.com/v2/project/${encodeURIComponent(verJson.project_id)}`,
          { signal: ctrl.signal }
        );
        if (!projResp.ok) throw new Error("proj-not-found");
        const proj = (await projResp.json()) as {
          id?: string;
          slug?: string;
          title?: string;
          description?: string;
          categories?: string[];
          additional_categories?: string[];
          downloads?: number;
          icon_url?: string | null;
          gallery?: Array<{ url?: string; featured?: boolean }>;
        };
        if (reqId !== detailSeqRef.current) return;
        const rawGallery = Array.isArray(proj.gallery) ? proj.gallery : [];
        const galleryUrls = rawGallery.map(g => (typeof g?.url === "string" ? g.url : "")).filter(Boolean);
        const featured =
          rawGallery.find(g => g && g.featured && typeof g.url === "string")?.url ??
          galleryUrls[0] ??
          null;
        const mergedCats = Array.from(new Set([...(proj.categories ?? []), ...(proj.additional_categories ?? [])]));
        setDetailResolved({
          source: "modrinth",
          installedVersionId: verJson.id || item.versionId,
          project: {
            project_id: proj.id || verJson.project_id,
            slug: proj.slug || item.slug || "",
            title: proj.title || item.name,
            description: proj.description || item.description || "",
            categories: mergedCats.length > 0 ? mergedCats : (item.categories ?? []),
            downloads: Number(proj.downloads || 0),
            icon_url: proj.icon_url ?? item.iconUrl ?? null,
            gallery: galleryUrls,
            featured_gallery: featured,
            author: item.author && item.author !== "Local" ? item.author : "Modrinth"
          }
        });
      } catch {
        if (reqId === detailSeqRef.current) setDetailLocalFallback(true);
      } finally {
        window.clearTimeout(timer);
        if (reqId === detailSeqRef.current) setDetailLoading(false);
      }
    })();
  }, []);
  const [contentSearch, setContentSearch] = useState("");
  const contentSearchRef = useRef<HTMLInputElement>(null);
  const [dismissedCompatMap, setDismissedCompatMap] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem("noxen-dismissed-compat-banners") || "{}"); } catch { return {}; }
  });
  const dismissCompatBanner = (instId: string, sig: string) => {
    setDismissedCompatMap(prev => {
      const next = { ...prev, [instId]: sig };
      try { localStorage.setItem("noxen-dismissed-compat-banners", JSON.stringify(next)); } catch {}
      return next;
    });
  };
  const [contentTypeFilter, setContentTypeFilter] =
    useState<InstalledContentItem["type"]>("mod");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [modFoldersMap, setModFoldersMap] = useState<Record<string, ModFolderItem[]>>(() => loadModFoldersMap());   const [modOrderMap, setModOrderMap] = useState<Record<string, string[]>>(() => loadModOrderMap());
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [folderNameDraft, setFolderNameDraft] = useState("");
  const [folderCategoryDraft, setFolderCategoryDraft] = useState<ModFolderCategory>("performance");
  const [folderDescDraft, setFolderDescDraft] = useState("");
  const [folderTargetKeys, setFolderTargetKeys] = useState<string[]>([]);
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState<ModFolderItem | null>(null);   const [bulkToggling, setBulkToggling] = useState(false);   const [depDeletePrompt, setDepDeletePrompt] = useState<{     targets: InstalledContentItem[];     dependents: InstalledContentItem[];     clearBulk: boolean;   } | null>(null);

  const [versionModalItem, setVersionModalItem] = useState<InstalledContentItem | null>(null);   const [versionModalSource, setVersionModalSource] = useState<"modrinth" | "curseforge">("modrinth");
  const [itemVersions, setItemVersions] = useState<ModVersion[]>([]);
  const [loadingItemVersions, setLoadingItemVersions] = useState(false);
  const [switchingVersionId, setSwitchingVersionId] = useState<string | null>(null);
  const [showAllVersionsInModal, setShowAllVersionsInModal] = useState(false);
  const [enrichingIcons, setEnrichingIcons] = useState(false);
  const [refreshingMods, setRefreshingMods] = useState(false);
  const [updatesMap, setUpdatesMap] = useState<Record<string, AvailableUpdate>>(() => (requestedInstanceId ? bootCache.updatesByInstance[requestedInstanceId] ?? {} : {}));
  const [updatingItemIds, setUpdatingItemIds] = useState<Record<string, boolean>>({});
  const [updatingAll, setUpdatingAll] = useState(false);
  const [modpackMetaMap, setModpackMetaMap] = useState<Record<string, InstanceModpackMeta>>(() => loadModpackMetaMap());
  const [modpackUpdate, setModpackUpdate] = useState<ModpackUpdateInfo | null>(null);
  const [updatingModpack, setUpdatingModpack] = useState(false);

  const [installedByInstance, setInstalledByInstance] = useState<
    Record<string, InstalledContentItem[]>
  >(() => {
    try {
      return dedupeInstalledMap(JSON.parse(localStorage.getItem("noxen-instance-content") || "{}"));
    } catch {
      return {};
    }
  });

  const enrichedNamesRef = useRef<Set<string>>(new Set());
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const tabsPopoverRef = useRef<HTMLDivElement | null>(null);
  const tabsBtnRef = useRef<HTMLButtonElement | null>(null);
  const checkSeqRef = useRef(0);
  const refreshSeqRef = useRef(0);
  const activeInstanceIdRef = useRef<string | null>(activeInstanceId);   const installedByInstanceRef = useRef(installedByInstance);   installedByInstanceRef.current = installedByInstance;
  const skipNextSaveRef = useRef(true);
  const diskInstancesLoadedRef = useRef(false);   const modFoldersUserEditedRef = useRef(false);   const modOrderUserEditedRef = useRef(false);   const modOrderMapRef = useRef(modOrderMap);   modOrderMapRef.current = modOrderMap;
  activeInstanceIdRef.current = activeInstanceId;
  const tabsHydratedRef = useRef(false);
  const tabPrefsUserEditedRef = useRef(false);
  const applyTabPrefs = (nextOrUpdater: TabPrefs | ((prev: TabPrefs) => TabPrefs)) => {
    tabPrefsUserEditedRef.current = true;
    setTabPrefs(nextOrUpdater);
  };

  useEffect(() => {
    try { localStorage.setItem("noxen-instance-tabs", JSON.stringify(tabPrefs)); } catch {}
    if (tabsHydratedRef.current || tabPrefsUserEditedRef.current) {
      void invoke("save_instance_tabs", { dataJson: JSON.stringify(tabPrefs) }).catch(() => {});
    }
  }, [tabPrefs]);

  useEffect(() => {
    if (!moreMenuOpen && !tabsPopoverOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (moreMenuOpen && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
      if (
        tabsPopoverOpen &&
        tabsPopoverRef.current &&
        !tabsPopoverRef.current.contains(target) &&
        !tabsBtnRef.current?.contains(target)
      ) {
        setTabsPopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreMenuOpen(false);
        setTabsPopoverOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [moreMenuOpen, tabsPopoverOpen]);

  useEffect(() => {
    if (!draggedTab) return;
    const onUp = () => {
      setDraggedTab(null);
      setDragOverTab(null);
    };
    window.addEventListener("mouseup", onUp);
    return () => window.removeEventListener("mouseup", onUp);
  }, [draggedTab]);

  const moveTabStep = (id: InstanceTabId, delta: -1 | 1) => {
    applyTabPrefs(prev => {
      const order = [...prev.order];
      const idx = order.indexOf(id);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= order.length) return prev;
      const [item] = order.splice(idx, 1);
      order.splice(nextIdx, 0, item);
      return { ...prev, order };
    });
  };

  useEffect(() => {
    const syncIcons = () => setCustomIcons(loadCustomIcons());
    window.addEventListener("noxen-icons-updated", syncIcons);
    return () => window.removeEventListener("noxen-icons-updated", syncIcons);
  }, []);

  useEffect(() => {
    if (requestedInstanceId) {
      setActiveInstanceId(requestedInstanceId);
      setInstanceTab(tabPrefs.favorite);
      setBrowsingStore(false);
      setMoreMenuOpen(false);
      setTabsPopoverOpen(false);
    }
  }, [requestedInstanceId, requestedInstanceNonce]);

  useEffect(() => {
    if (requestedLibraryNonce && !requestedInstanceId) {
      setActiveInstanceId(null);
      setBrowsingStore(false);
    }
  }, [requestedLibraryNonce, requestedInstanceId]);

  useEffect(() => {
    if (requestedCreateNonce) {
      setCreateModalMode("create");
      setShowForm(true);
    }
  }, [requestedCreateNonce]);

  useEffect(() => {
    closeModDetail();
  }, [activeInstanceId, closeModDetail]);

  useEffect(() => {
    localStorage.setItem("noxen-instance-content", JSON.stringify(dedupeInstalledMap(installedByInstance)));
  }, [installedByInstance]);

  useEffect(() => {
    const syncContent = () => {
      try {
        setInstalledByInstance(dedupeInstalledMap(JSON.parse(localStorage.getItem("noxen-instance-content") || "{}")));
      } catch {
        // Ignora errores de lectura
      }
    };
    const onContentUpdated = (ev: Event) => {
      syncContent();
      setModpackMetaMap(loadModpackMetaMap());
      void refreshLibraryFromDisk(true);
      const detailId = (ev as CustomEvent<{ instanceId?: string }>)?.detail?.instanceId;
      const targetId = detailId || activeInstanceIdRef.current;
      if (targetId) void syncAndEnrichMods(targetId, false);
    };
    const onModpackMetaUpdated = () => setModpackMetaMap(loadModpackMetaMap());
    window.addEventListener("noxen-content-updated", onContentUpdated);
    window.addEventListener("noxen-modpack-meta-updated", onModpackMetaUpdated);
    return () => {
      window.removeEventListener("noxen-content-updated", onContentUpdated);
      window.removeEventListener("noxen-modpack-meta-updated", onModpackMetaUpdated);
    };
  }, []);

  const refreshInstancesPlaytimeOnly = async () => {
    try {
      const data = await invoke<InstanceItem[]>("load_instances");
      bootCache.instances = data;
      diskInstancesLoadedRef.current = true;
      skipNextSaveRef.current = true;
      setInstances(data);
      setLoaded(true);
    } catch {}
  };

  const refreshLibraryFromDisk = async (silent = true) => {
    try {
      const [data, diskIcons] = await Promise.all([
        invoke<InstanceItem[]>("load_instances"),
        invoke<Record<string, string>>("get_instance_folder_icons").catch(() => ({} as Record<string, string>))
      ]);
      const currentIcons = loadCustomIcons();
      Object.entries(diskIcons).forEach(([id, url]) => {
        if (url && !currentIcons[id]) saveInstanceCustomIcon(id, url);
      });
      data.forEach(inst => {
        if (inst.id !== "default" && currentIcons[inst.id] && !diskIcons[inst.id]) {
          void invoke("sync_instance_folder_meta", { instanceId: inst.id, customIconDataUrl: currentIcons[inst.id] }).catch(() => {});
        }
      });
      setCustomIcons(loadCustomIcons());
      bootCache.instances = data;
      diskInstancesLoadedRef.current = true;
      skipNextSaveRef.current = true;
      setInstances(data);
      setLoaded(true);
      if (!silent) onToast?.(`Biblioteca actualizada (${data.length} instancias)`);
    } catch (err) {
      if (!silent) setError(`No se pudieron cargar las instancias: ${String(err)}`);
    }
  };

  useEffect(() => {
    void invoke<string>("load_mod_folders").then(raw => {
      if (modFoldersUserEditedRef.current) return;
      if (!raw || raw.trim() === "{}" || raw.trim() === "") {
        const lsFolders = loadModFoldersMap();
        if (Object.keys(lsFolders).length > 0) saveModFoldersMap(lsFolders);
        return;
      }
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        setModFoldersMap(prev => {
          if (modFoldersUserEditedRef.current) return prev;
          const merged = { ...prev, ...parsed };
          try { localStorage.setItem(MOD_FOLDERS_STORAGE_KEY, JSON.stringify(merged)); } catch {}
          return merged;
        });
      }
    }).catch(() => {});
    void invoke<string>("load_mod_order").then(raw => {
      if (modOrderUserEditedRef.current) return;
      if (!raw || raw.trim() === "{}" || raw.trim() === "") {
        const lsOrder = loadModOrderMap();
        if (Object.keys(lsOrder).length > 0) saveModOrderMap(lsOrder);
        return;
      }
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        setModOrderMap(prev => {
          if (modOrderUserEditedRef.current) return prev;
          const merged = { ...prev, ...parsed };
          try { localStorage.setItem(MOD_ORDER_STORAGE_KEY, JSON.stringify(merged)); } catch {}
          return merged;
        });
      }
    }).catch(() => {});
    void invoke<string>("load_instance_tabs").then(raw => {
      if (tabPrefsUserEditedRef.current) { tabsHydratedRef.current = true; return; }
      if (raw && raw.trim() !== "") {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          const hydrated: TabPrefs = normalizeTabPrefs(parsed);
          tabsHydratedRef.current = true;
          setTabPrefs(hydrated);
          try { localStorage.setItem("noxen-instance-tabs", JSON.stringify(hydrated)); } catch {}
          return;
        }
      }
      tabsHydratedRef.current = true;
      const lsTabs = localStorage.getItem("noxen-instance-tabs");
      if (lsTabs) void invoke("save_instance_tabs", { dataJson: lsTabs }).catch(() => {});
    }).catch(() => { tabsHydratedRef.current = true; });
    void hydrateCustomIconsFromDisk().then(icons => setCustomIcons(icons));
    void hydrateModpackMetaFromDisk().then(mp => setModpackMetaMap(mp));
    void refreshLibraryFromDisk(true);
    const onFocus = () => { void refreshLibraryFromDisk(true); };
    const onPlaytime = () => { void refreshInstancesPlaytimeOnly(); };
    window.addEventListener("focus", onFocus);
    window.addEventListener("noxen-playtime-updated", onPlaytime);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("noxen-playtime-updated", onPlaytime);
    };
  }, []);

  useEffect(() => {
    if (bootCache.versions) return;
    let active = true;
    setVersionsLoading(true);
    invoke<MinecraftVersion[]>("get_minecraft_versions")
      .then(data => {
        if (active) setVersions(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setVersionsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    bootCache.instances = instances;
    onInstancesChange?.(instances);
    if (!diskInstancesLoadedRef.current || skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    invoke("save_instances", { instances }).catch(err =>
      setError(`No se pudieron guardar los cambios: ${String(err)}`)
    );
  }, [instances, loaded]);

  const commitHeroRename = async () => {
    if (!activeInstance) {
      setEditingHeroName(false);
      return;
    }
    const clean = heroNameDraft.trim();
    setEditingHeroName(false);
    if (!clean || clean === activeInstance.name) return;
    if (instances.some(i => i.id !== activeInstance.id && i.name.toLowerCase() === clean.toLowerCase())) {
      onToast?.("Ya existe una instancia con ese nombre");
      return;
    }
    try {
      const renamed = await invoke<InstanceItem>("rename_instance_directory", {
        instanceId: activeInstance.id,
        newName: clean
      });
      const finalInst: InstanceItem = { ...activeInstance, name: renamed.name, folder_name: renamed.folder_name };
      setInstances(prev => prev.map(i => (i.id === finalInst.id ? finalInst : i)));
      onSelect(finalInst.name, finalInst.version, finalInst.loader);
      void invoke("sync_instance_folder_meta", {
        instanceId: finalInst.id,
        customIconDataUrl: customIcons[finalInst.id] ?? null
      }).catch(() => {});
      onToast?.(`Instancia y carpeta renombradas a "${finalInst.name}"`);
    } catch (err) {
      onToast?.(String(err));
    }
  };

  const activeInstance = useMemo(
    () => instances.find(item => item.id === activeInstanceId) ?? null,
    [instances, activeInstanceId]
  );

  const checkModpackUpdate = async (inst: InstanceItem) => {
    let meta = modpackMetaMap[inst.id];
    const cfKey = loadUiSettings().curseforgeApiKey || null;

    if (!meta && inst.id.startsWith("cf-")) {
      const m = inst.id.match(/^cf-(\d+)-/);
      if (m) {
        meta = {
          source: "curseforge",
          projectId: m[1],
          versionId: "",
          versionNumber: inst.version,
          mcVersion: inst.version,
          loader: inst.loader,
          title: inst.name
        };
      }
    } else if (!meta && inst.id.startsWith("mp-")) {
      const m = inst.id.match(/^mp-([a-zA-Z0-9]+)-/);
      const prefix = m?.[1] || "";
      try {
        const sr = await invoke<SearchResultLite>("search_modrinth_paged", {
          projectType: "modpack",
          query: inst.name,
          versions: [],
          loaders: [],
          categories: [],
          sortIndex: "relevance",
          offset: 0,
          limit: 8
        });
        const hit =
          sr.hits.find(h => prefix && h.project_id.startsWith(prefix)) ||
          sr.hits.find(h => normalizeMatchKey(h.title) === normalizeMatchKey(inst.name));
        if (hit) {
          meta = {
            source: "modrinth",
            projectId: hit.project_id,
            versionId: "",
            versionNumber: inst.version,
            mcVersion: inst.version,
            loader: inst.loader,
            title: hit.title
          };
        }
      } catch {}
    }

    if (!meta) {
      setModpackUpdate(null);
      return 0;
    }

    if (!modpackMetaMap[inst.id]) {
      setModpackMetaMap(prev => {
        const next = { ...prev, [inst.id]: meta! };
        saveModpackMetaMap(next);
        return next;
      });
    }

    try {
      const versionsList =
        meta.source === "curseforge"
          ? await invoke<ModVersion[]>("get_curseforge_versions", {
              projectId: meta.projectId,
              apiKey: cfKey
            })
          : await invoke<ModVersion[]>("get_modrinth_versions", {
              projectId: meta.projectId
            });

      const sorted = [...versionsList].sort(
        (a, b) => Date.parse(b.date_published || "") - Date.parse(a.date_published || "")
      );
      const latest = sorted.find(v => v.version_type === "release") ?? sorted[0];
      if (!latest) {
        setModpackUpdate(null);
        return 0;
      }

      const instTs = meta.datePublished ? Date.parse(meta.datePublished) : 0;
      const latestTs = Date.parse(latest.date_published || "");
      const latestMc = latest.game_versions[0] || inst.version;
      const hasNewerMc =
        latest.game_versions.length > 0 &&
        !latest.game_versions.includes(inst.version) &&
        latestMc.localeCompare(inst.version, undefined, { numeric: true }) > 0;
      const isDifferentId = !!meta.versionId && latest.id !== meta.versionId;
      const isNewerByDate = !meta.versionId && (hasNewerMc || (instTs > 0 && latestTs > instTs + 60_000));

      if (isDifferentId || isNewerByDate || hasNewerMc) {
        setModpackUpdate({
          source: meta.source,
          projectId: meta.projectId,
          versionId: latest.id,
          versionNumber: latest.version_number,
          mcVersion: latestMc,
          loaders: latest.loaders,
          datePublished: latest.date_published
        });
        return 1;
      }
      setModpackUpdate(null);
      return 0;
    } catch {
      setModpackUpdate(null);
      return 0;
    }
  };

  const applyModpackUpdate = async () => {
    if (!activeInstance || !modpackUpdate || updatingModpack) return;
    setUpdatingModpack(true);
    try {
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      const res = await invoke<{
        instance: InstanceItem;
        installed_files: string[];
        message: string;
      }>("update_modpack_instance", {
        instanceId: activeInstance.id,
        source: modpackUpdate.source,
        projectId: modpackUpdate.projectId,
        versionId: modpackUpdate.versionId,
        apiKey: cfKey
      });
      await refreshLibraryFromDisk(true);

      setInstances(prev =>
        prev.map(i =>
          i.id === activeInstance.id
            ? { ...i, version: res.instance.version, loader: res.instance.loader }
            : i
        )
      );
      onSelect(res.instance.name, res.instance.version, res.instance.loader);

      setModpackMetaMap(prev => {
        const current = prev[activeInstance.id];
        const next = {
          ...prev,
          [activeInstance.id]: {
            source: modpackUpdate.source,
            projectId: modpackUpdate.projectId,
            versionId: modpackUpdate.versionId,
            versionNumber: modpackUpdate.versionNumber,
            mcVersion: res.instance.version,
            loader: res.instance.loader,
            title: current?.title || res.instance.name,
            datePublished: modpackUpdate.datePublished,
            iconUrl: current?.iconUrl
          }
        };
        saveModpackMetaMap(next);
        return next;
      });

      const freshMods: InstalledContentItem[] = res.installed_files.map((fname, idx) => ({
        id: `${activeInstance.id}-${idx}-${fname}`,
        name: fname.replace(/\.jar$/i, ""),
        author: activeInstance.name,
        description: "Incluido en el modpack",
        versionLabel: res.instance.version,
        fileName: fname,
        enabled: true,
        type: "mod",
        source: modpackUpdate.source,
        iconUrl: null
      }));
      setInstalledByInstance(prev => ({ ...prev, [activeInstance.id]: freshMods }));
      setModpackUpdate(null);
      setUpdatesMap({});
      void syncAndEnrichMods(activeInstance.id, true);
      onToast?.(res.message);
    } catch (err) {
      onToast?.(`Error actualizando modpack: ${String(err)}`);
    } finally {
      setUpdatingModpack(false);
    }
  };

  const checkModUpdates = async (inst: InstanceItem, list: InstalledContentItem[]) => {
    const seq = ++checkSeqRef.current;
    const isCurrent = () => seq === checkSeqRef.current && activeInstanceIdRef.current === inst.id;
    if (isManagedModpackInstance(inst, modpackMetaMap)) {
      bootCache.updatesByInstance[inst.id] = {};
      if (isCurrent()) setUpdatesMap({});
      return await checkModpackUpdate(inst);
    }
    if (isCurrent()) setModpackUpdate(null);
    const typeItems = list.filter(it => it.type === contentTypeFilter);
    const modItemsWithHash = typeItems.filter(it => !!it.sha1);
    if (typeItems.length === 0 || (contentTypeFilter === "mod" && inst.loader.toLowerCase() === "vanilla")) {
      bootCache.updatesByInstance[inst.id] = {};
      if (isCurrent()) setUpdatesMap({});
      return 0;
    }

    const loaders =
      contentTypeFilter === "mod"
        ? inst.loader.toLowerCase() === "quilt" ? ["quilt", "fabric"] : [inst.loader.toLowerCase()]
        : contentTypeFilter === "shader" ? ["iris", "optifine"]
        : contentTypeFilter === "datapack" ? ["datapack"] : ["minecraft"];

    const nextUpdates: Record<string, AvailableUpdate> = {};
    const publishLive = () => {
      bootCache.updatesByInstance[inst.id] = { ...nextUpdates };
      if (isCurrent()) {
        setUpdatesMap({ ...nextUpdates });
      }
    };

    const runModrinthCheck = async () => {
      if (modItemsWithHash.length > 0) {
        try {
          const res = await fetch("https://api.modrinth.com/v2/version_files/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ hashes: modItemsWithHash.map(m => m.sha1), algorithm: "sha1", loaders, game_versions: [inst.version] })
          });
          if (res.ok) {
            const data = (await res.json()) as Record<string, {
              id?: string; project_id?: string; version_number?: string; date_published?: string;
              game_versions?: string[]; loaders?: string[];
              files?: { filename?: string; primary?: boolean; hashes?: { sha1?: string } }[];
            }>;
            modItemsWithHash.forEach(item => {
              if (!item.sha1) return;
              const latest = data[item.sha1];
              if (!latest?.id || !latest.version_number) return;
              const primaryFile = latest.files?.find(f => f.primary) ?? latest.files?.[0];
              const newSha1 = primaryFile?.hashes?.sha1 ?? "";
              if (latest.id !== item.versionId && (!newSha1 || newSha1.toLowerCase() !== item.sha1.toLowerCase())) {
                const candidateTs = Date.parse(latest.date_published || "");
                const existingTs = nextUpdates[item.id]?.datePublished ? Date.parse(nextUpdates[item.id].datePublished || "") : 0;
                if (!nextUpdates[item.id] || candidateTs > existingTs) {
                  nextUpdates[item.id] = {
                    projectId: latest.project_id || (item.projectId && !/^\d+$/.test(item.projectId) ? item.projectId : ""),
                    versionId: latest.id,
                    versionNumber: latest.version_number,
                    fileName: primaryFile?.filename || item.fileName,
                    sha1: newSha1,
                    source: "modrinth",
                    datePublished: latest.date_published,
                    gameVersions: latest.game_versions,
                    loaders: latest.loaders
                  };
                }
              }
            });
            publishLive();
          }
        } catch {}
      }

      const mrTargets = typeItems.slice(0, 40);
      for (let idx = 0; idx < mrTargets.length; idx += 8) {
        await Promise.all(mrTargets.slice(idx, idx + 8).map(async item => {
          const incompat = getItemCompatibility(item, inst).incompatible;
          if (nextUpdates[item.id] && !incompat) return;
          let mrPid = item.projectId && !/^\d+$/.test(item.projectId) ? item.projectId : undefined;
          if (!mrPid && (item.source === "curseforge" || incompat)) {
            try {
              const sr = await invoke<SearchResultLite>("search_modrinth_paged", {
                projectType: item.type, query: item.slug || item.name, versions: [inst.version],
                loaders: item.type === "mod" ? loaders : [], categories: [], sortIndex: "relevance", offset: 0, limit: 8
              });
              const key = normalizeMatchKey(item.slug || item.name);
              mrPid = sr.hits.find(h => normalizeMatchKey(h.slug) === key || normalizeMatchKey(h.title) === key)?.project_id;
            } catch {}
          }
          if (!mrPid || nextUpdates[item.id]) return;
          try {
            const vs = await invoke<ModVersion[]>("get_modrinth_versions", { projectId: mrPid });
            const match = [...vs].sort((a, b) => Date.parse(b.date_published || "") - Date.parse(a.date_published || ""))
              .find(v => isModVersionCompatible(v, inst, item.type));
            if (match && match.id !== item.versionId) {
              const baseFile = item.fileName.replace(/\.disabled$/i, "").toLowerCase();
              const mFile = (match.primary_filename || `${item.slug || item.name}-${match.version_number}.jar`).toLowerCase();
              const instTs = item.datePublished ? Date.parse(item.datePublished) : 0;
              const matchTs = Date.parse(match.date_published || "");
              const existingTs = nextUpdates[item.id]?.datePublished ? Date.parse(nextUpdates[item.id].datePublished || "") : 0;
              if (mFile !== baseFile && (incompat || !instTs || matchTs > instTs + 60_000) && (!nextUpdates[item.id] || matchTs > existingTs + 60_000)) {
                nextUpdates[item.id] = {
                  projectId: mrPid, versionId: match.id, versionNumber: match.version_number,
                  fileName: match.primary_filename || `${item.slug || item.name}-${match.version_number}.jar`,
                  sha1: "", source: "modrinth", datePublished: match.date_published,
                  gameVersions: match.game_versions, loaders: match.loaders
                };
              }
            }
          } catch {}
        }));
        publishLive();
      }
    };

    const cfKey = loadUiSettings().curseforgeApiKey || null;
    const foundCf: Record<string, string> = {};
    const runCurseForgeCheck = async () => {
      const cfTargets = [...typeItems.slice(0, 40)].sort((a, b) => {
        const aKnown = a.curseforgeId || (a.source === "curseforge" ? "1" : "");
        const bKnown = b.curseforgeId || (b.source === "curseforge" ? "1" : "");
        return (bKnown ? 1 : 0) - (aKnown ? 1 : 0);
      });

      for (let idx = 0; idx < cfTargets.length; idx += 8) {
        await Promise.all(cfTargets.slice(idx, idx + 8).map(async item => {
          let cfPid = item.curseforgeId || (item.source === "curseforge" && item.projectId && /^\d+$/.test(item.projectId) ? item.projectId : undefined);
          if (!cfPid) {
            try {
              const sr = await invoke<SearchResultLite>("search_curseforge_paged", {
                projectType: item.type, query: item.name, versions: [inst.version],
                loaders: item.type === "mod" ? loaders : [], sortIndex: "relevance", offset: 0, limit: 10, apiKey: cfKey
              });
              const key = normalizeMatchKey(item.slug || item.name);
              const nameKey = normalizeMatchKey(item.name);
              const hit = sr.hits.find(h => {
                const hs = normalizeMatchKey(h.slug), ht = normalizeMatchKey(h.title);
                return hs === key || ht === key || hs === nameKey || ht === nameKey;
              });
              if (hit) { cfPid = hit.project_id; foundCf[item.id] = cfPid; }
            } catch {}
          }
          if (!cfPid) return;
          try {
            const cfVs = await invoke<ModVersion[]>("get_curseforge_versions", { projectId: cfPid, apiKey: cfKey });
            const cfMatch = [...cfVs].sort((a, b) => Date.parse(b.date_published || "") - Date.parse(a.date_published || ""))
              .find(v => isModVersionCompatible(v, inst, item.type));
            if (!cfMatch || cfMatch.id === item.versionId) return;
            const baseFile = item.fileName.replace(/\.disabled$/i, "").toLowerCase();
            const cfFile = (cfMatch.primary_filename || `${item.slug || item.name}-${cfMatch.version_number}.jar`).toLowerCase();
            if (cfFile === baseFile) return;
            const incompat = getItemCompatibility(item, inst).incompatible;
            const cfTs = Date.parse(cfMatch.date_published || "");
            const instTs = item.datePublished ? Date.parse(item.datePublished) : 0;
            const mrUpd = nextUpdates[item.id];
            const mrTs = mrUpd?.datePublished ? Date.parse(mrUpd.datePublished) : 0;
            if ((incompat || !instTs || cfTs > instTs + 60_000) && (!mrUpd || cfTs > mrTs + 60_000)) {
              nextUpdates[item.id] = {
                projectId: cfPid, versionId: cfMatch.id, versionNumber: cfMatch.version_number,
                fileName: cfMatch.primary_filename || `${item.slug || item.name}-${cfMatch.version_number}.jar`,
                sha1: "", source: "curseforge", datePublished: cfMatch.date_published,
                gameVersions: cfMatch.game_versions, loaders: cfMatch.loaders
              };
            }
          } catch {}
        }));
        publishLive();
      }
    };

    await Promise.all([runModrinthCheck(), runCurseForgeCheck()]);

    if (isCurrent()) {
      publishLive();
      if (Object.keys(foundCf).length > 0) {
        setInstalledByInstance(prev => ({
          ...prev,
          [inst.id]: (prev[inst.id] ?? []).map(it => foundCf[it.id] ? { ...it, curseforgeId: foundCf[it.id] } : it)
        }));
      }
    }
    return Object.keys(nextUpdates).length;
  };

  const syncAndEnrichMods = async (instId: string, forceRefresh = false) => {
    const t0 = performance.now();
    const rSeq = forceRefresh ? ++refreshSeqRef.current : refreshSeqRef.current;
    let spinnerStopped = !forceRefresh;
    if (forceRefresh) {
      setRefreshingMods(true);
      enrichedNamesRef.current.clear();
    }

    try {
      const diskMods = await invoke<DiskModInfo[]>("sync_instance_mods", { instanceId: instId });
      const diskMs = Math.round(performance.now() - t0);
      const current = dedupeInstalled(installedByInstanceRef.current[instId] ?? []);
      const byBaseFile = new Map<string, InstalledContentItem>();
      const byPrefix = new Map<string, InstalledContentItem>();

      current.forEach(it => {
        const itemKey = installedItemKey(it);
        if (!byBaseFile.has(itemKey)) byBaseFile.set(itemKey, it);
        const keyPrefix = (it.slug || it.name).toLowerCase().replace(/[^a-z0-9]/g, "");
        if (keyPrefix) {
          const typedPrefix = `${it.type}:${keyPrefix}`;
          if (!byPrefix.has(typedPrefix)) byPrefix.set(typedPrefix, it);
        }
      });

      const merged: InstalledContentItem[] = [];
      const usedIds = new Set<string>();
      const renamedKeys: { type: InstalledContentItem["type"]; oldFile: string; newFile: string }[] = [];

      diskMods.forEach(dm => {
        const base = dm.file_name.replace(/\.disabled$/i, "").toLowerCase();
        const itemKey = `${dm.content_type}:${base}`;
        const baseCandidate = byBaseFile.get(itemKey);
        let existing = baseCandidate && !usedIds.has(baseCandidate.id) ? baseCandidate : undefined;
        if (!existing) {
          const cleanBase = base.replace(/\.(jar|zip)$/i, "").replace(/[^a-z0-9]/g, "");
          for (const [typedPfx, candidate] of byPrefix.entries()) {
            const sep = typedPfx.indexOf(":");
            const candType = typedPfx.slice(0, sep);
            const pfx = typedPfx.slice(sep + 1);
            if (candType === dm.content_type && !usedIds.has(candidate.id) && pfx.length >= 3 && cleanBase.startsWith(pfx)) {
              existing = candidate;
              break;
            }
          }
        }
        if (existing) {
          usedIds.add(existing.id);
          if (normalizeModFileKey(existing.fileName) !== normalizeModFileKey(dm.file_name)) {
            renamedKeys.push({ type: dm.content_type, oldFile: existing.fileName, newFile: dm.file_name });
          }
          const shaChanged = !!dm.sha1 && !!existing.sha1 && dm.sha1 !== existing.sha1;
          merged.push({
            ...existing, fileName: dm.file_name, enabled: dm.enabled, sha1: dm.sha1 || existing.sha1,
            modId: dm.mod_id ?? existing.modId,
            providesIds: dm.provides_ids && dm.provides_ids.length > 0 ? dm.provides_ids : existing.providesIds,
            dependsOnIds: dm.depends_on_ids ?? existing.dependsOnIds,
            isLibraryMod: dm.is_library_mod ?? existing.isLibraryMod,
            versionId: shaChanged ? undefined : existing.versionId,
            gameVersions: shaChanged ? undefined : existing.gameVersions,
            loaders: shaChanged ? undefined : existing.loaders,
            requiredProjectIds: shaChanged ? undefined : existing.requiredProjectIds,
            iconUrl: existing.iconUrl
          });
        } else {
          const cleanName = base.replace(/\.(jar|zip)$/i, "");
          merged.push({
            id: `${instId}-${base}`, name: cleanName, author: "Local", versionLabel: "Local",
            fileName: dm.file_name, enabled: dm.enabled, type: dm.content_type, iconUrl: null, sha1: dm.sha1,
            modId: dm.mod_id ?? null, providesIds: dm.provides_ids ?? [], dependsOnIds: dm.depends_on_ids ?? [], isLibraryMod: !!dm.is_library_mod
          });
        }
      });
      renamedKeys.forEach(r => replaceModKeyInFolders(instId, r.type, r.oldFile, r.newFile));
      const applySavedOrder = (arr: InstalledContentItem[]) => sortListByOrderMap(arr, instId, modOrderMapRef.current);
      const uniqueMerged = dedupeInstalled(merged);
      let updatedSnapshot = diskMods.length > 0 ? applySavedOrder(uniqueMerged) : applySavedOrder(current);
      if (diskMods.length > 0) {
        setInstalledByInstance(prev => {
          const liveCurrent = dedupeInstalled(prev[instId] ?? current);
          const livePos = new Map<string, number>();
          liveCurrent.forEach((it, idx) => livePos.set(installedItemKey(it), idx));
          const reordered = [...uniqueMerged].sort((a, b) => {
            const ia = livePos.get(installedItemKey(a));
            const ib = livePos.get(installedItemKey(b));
            if (ia !== undefined && ib !== undefined) return ia - ib;
            if (ia !== undefined) return -1; if (ib !== undefined) return 1; return 0;
          });
          return { ...prev, [instId]: applySavedOrder(dedupeInstalled(reordered)) };
        });
      }

      const tMr0 = performance.now();
      const missingIcons = updatedSnapshot.filter(it => !!it.sha1 && (forceRefresh || !it.iconUrl || !it.projectId || it.author === "Local" || it.description === "Incluido en el modpack" || !it.slug || it.categories === undefined || it.requiredProjectIds === undefined));
      if (missingIcons.length > 0) {
        const hashes = Array.from(new Set(missingIcons.map(it => it.sha1 as string)));
        const verByHash: Record<string, { id?: string; project_id?: string; version_number?: string; dependencies?: { project_id?: string | null; dependency_type?: string }[] }> = {};
        let verBatchOk = false;
        const verChunks: string[][] = [];
        for (let i = 0; i < hashes.length; i += 80) verChunks.push(hashes.slice(i, i + 80));
        await Promise.all(verChunks.map(async chunk => {
          const ctrl = new AbortController();
          const tm = window.setTimeout(() => ctrl.abort(), 8000);
          try {
            const resp = await fetch("https://api.modrinth.com/v2/version_files", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ hashes: chunk, algorithm: "sha1" }),
              signal: ctrl.signal
            });
            if (resp.ok) {
              verBatchOk = true;
              const json = (await resp.json()) as Record<string, { id?: string; project_id?: string; version_number?: string; dependencies?: { project_id?: string | null; dependency_type?: string }[] }>;
              if (json && typeof json === "object") Object.assign(verByHash, json);
            }
          } catch {} finally { window.clearTimeout(tm); }
        }));
        const projIds = Array.from(new Set(Object.values(verByHash).map(v => v?.project_id).filter((id): id is string => !!id)));
        const projById: Record<string, { id: string; slug?: string; title?: string; description?: string; icon_url?: string | null; categories?: string[] }> = {};
        const projChunks: string[][] = [];
        for (let i = 0; i < projIds.length; i += 80) projChunks.push(projIds.slice(i, i + 80));
        await Promise.all(projChunks.map(async chunk => {
          const ctrl = new AbortController();
          const tm = window.setTimeout(() => ctrl.abort(), 8000);
          try {
            const resp = await fetch(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`, { signal: ctrl.signal });
            if (resp.ok) {
              const arr = (await resp.json()) as Array<{ id?: string; slug?: string; title?: string; description?: string; icon_url?: string | null; categories?: string[]; additional_categories?: string[] }>;
              if (Array.isArray(arr)) {
                arr.forEach(p => {
                  if (p?.id) {
                    const cats = Array.from(new Set([...(p.categories ?? []), ...(p.additional_categories ?? [])]));
                    projById[p.id] = { id: p.id, slug: p.slug, title: p.title, description: p.description, icon_url: p.icon_url, categories: cats };
                  }
                });
              }
            }
          } catch {} finally { window.clearTimeout(tm); }
        }));
        if (verBatchOk || Object.keys(projById).length > 0 || Object.keys(verByHash).length > 0) {
          const queriedHashes = new Set(hashes);
          updatedSnapshot = updatedSnapshot.map(it => {
            const v = it.sha1 ? verByHash[it.sha1] : undefined;
            if (!v) {
              if (verBatchOk && it.sha1 && queriedHashes.has(it.sha1)) {
                return { ...it, categories: it.categories ?? [], requiredProjectIds: it.requiredProjectIds ?? [] };
              }
              return it;
            }
            const p = v.project_id ? projById[v.project_id] : undefined;
            const reqPids = Array.isArray(v.dependencies)
              ? v.dependencies.filter(d => d?.dependency_type === "required" && typeof d.project_id === "string" && d.project_id).map(d => d.project_id as string)
              : it.requiredProjectIds;
            return {
              ...it,
              projectId: it.projectId || v.project_id,
              versionId: it.versionId || v.id,
              versionLabel: (it.versionLabel === "Local" || !it.versionLabel) && v.version_number ? v.version_number : it.versionLabel,
              slug: it.slug || p?.slug,
              name: (it.author === "Local" || it.name === it.fileName.replace(/\.(jar|zip)(\.disabled)?$/i, "")) && p?.title ? p.title : it.name,
              description: (!it.description || it.description === "Incluido en el modpack") && p?.description ? p.description : it.description,
              iconUrl: p?.icon_url || it.iconUrl || null,
              source: it.source || ("modrinth" as const),
              categories: p?.categories ?? it.categories ?? [],
              requiredProjectIds: reqPids ?? []
            };
          });
          const enrichedById = new Map(updatedSnapshot.map(it => [it.id, it]));
          setInstalledByInstance(prev => {
            const liveList = prev[instId] ?? updatedSnapshot;
            const mergedLive = liveList.map(it => enrichedById.get(it.id) ?? it);
            return { ...prev, [instId]: sortListByOrderMap(mergedLive, instId, modOrderMapRef.current) };
          });
        }
      }

      const mrMs = Math.round(performance.now() - tMr0);
      const iconsMs = Math.round(performance.now() - t0);
      console.info(`[NOXEN] syncAndEnrichMods(${instId}, force=${forceRefresh}) disco=${diskMs}ms modrinth=${mrMs}ms total_spinner=${iconsMs}ms items=${diskMods.length}`);
      if (forceRefresh && rSeq === refreshSeqRef.current) {
        setRefreshingMods(false);
        spinnerStopped = true;
      }

      if (activeInstanceIdRef.current !== instId) return;
      let targetInst = instances.find(i => i.id === instId);
      if (!targetInst) {
        try {
          const freshList = await invoke<InstanceItem[]>("load_instances");
          targetInst = freshList.find(i => i.id === instId);
        } catch {}
      }
      if (targetInst && activeInstanceIdRef.current === instId) {
        const snapshotCopy = updatedSnapshot;
        const tUpd0 = performance.now();
        void checkModUpdates(targetInst, snapshotCopy).then(count => {
          console.info(`[NOXEN] checkModUpdates(${instId}) bg=${Math.round(performance.now() - tUpd0)}ms updates=${count}`);
          if (forceRefresh && activeInstanceIdRef.current === instId) {
            onToast?.(
              count > 0
                ? `Contenido actualizado · ${count} versiones correctas/actualizaciones disponibles`
                : "Contenido e iconos actualizados · Todo al día"
            );
          }
        }).catch(() => {});
      }
    } catch {
      // Ignora si aún no existe la carpeta
    } finally {
      if (forceRefresh && !spinnerStopped && rSeq === refreshSeqRef.current) {
        setRefreshingMods(false);
      }
    }
  };

  const applySingleUpdate = async (item: InstalledContentItem, update: AvailableUpdate, resyncAfter = true) => {
    const pid = update.source === "curseforge"
      ? update.projectId || item.curseforgeId || item.projectId
      : update.projectId || item.projectId;
    if (!activeInstance || !pid) return false;
    setUpdatingItemIds(prev => ({ ...prev, [item.id]: true }));
    try {
      if (update.source === "curseforge") {
        await invoke<string>("install_curseforge_file", {
          projectId: pid, fileId: update.versionId, instanceId: activeInstance.id,
          contentType: item.type, apiKey: loadUiSettings().curseforgeApiKey || null
        });
      } else {
        await invoke<string>("install_modrinth_mod", {
          projectId: pid, versionId: update.versionId, instanceId: activeInstance.id, contentType: item.type
        });
      }
      if (item.fileName && item.fileName.toLowerCase() !== update.fileName.toLowerCase()) {
        await invoke("delete_instance_entry", {
          instanceId: activeInstance.id,
          relativePath: `${getContentSubdir(item.type)}/${item.fileName}`
        }).catch(() => {});
      }
      setInstalledByInstance(prev => ({
        ...prev,
        [activeInstance.id]: (prev[activeInstance.id] ?? []).map(it =>
          it.id === item.id
            ? {
                ...it,
                projectId: update.source === "modrinth" ? pid : it.projectId,
                curseforgeId: update.source === "curseforge" ? pid : it.curseforgeId,
                source: update.source,
                datePublished: update.datePublished || it.datePublished,
                versionId: update.versionId,
                versionLabel: update.versionNumber,
                fileName: update.fileName,
                enabled: true,
                sha1: update.sha1 || undefined,
                gameVersions: update.gameVersions ?? [activeInstance.version],
                loaders: update.loaders ?? [activeInstance.loader.toLowerCase()]
              }
            : it
        )
      }));
      replaceModKeyInFolders(activeInstance.id, item.type, item.fileName, update.fileName);
      setUpdatesMap(prev => { const n = { ...prev }; delete n[item.id]; return n; });
      if (resyncAfter) {
        void syncAndEnrichMods(activeInstance.id, false);
        onToast?.(`${item.name} actualizado desde ${formatSourceLabel(update.source)} a ${update.versionNumber} y archivo anterior eliminado`);
      }
      return true;
    } catch (err) {
      onToast?.(String(err));
      return false;
    } finally {
      setUpdatingItemIds(prev => ({ ...prev, [item.id]: false }));
    }
  };

  const applyAllUpdates = async () => {
    if (!activeInstance || updatingAll) return;
    const entries = (installedByInstance[activeInstance.id] ?? [])
      .filter(it => it.type === contentTypeFilter)
      .map(it => [it, updatesMap[it.id]] as const)
      .filter((p): p is [InstalledContentItem, AvailableUpdate] => !!p[1] && !!(p[1].projectId || p[0].projectId || p[0].curseforgeId));
    if (entries.length === 0) return;
    setUpdatingAll(true);
    let done = 0;
    for (const [item, upd] of entries) { if (await applySingleUpdate(item, upd, false)) done++; }
    setUpdatingAll(false);
    await syncAndEnrichMods(activeInstance.id, false);
    if (done > 0) onToast?.(done === 1 ? "1 mod corregido y archivo anterior eliminado" : `${done} mods corregidos y archivos anteriores eliminados`);
  };

  useEffect(() => {
    if (!activeInstanceId) return;
    void syncAndEnrichMods(activeInstanceId);
  }, [activeInstanceId]);

  const activeItemsList = activeInstanceId ? installedByInstance[activeInstanceId] ?? [] : [];
  const activeItemsSignature = useMemo(
    () =>
      activeItemsList
        .filter(it => it.type === contentTypeFilter)
        .map(it => `${it.id}:${it.sha1 || ""}:${it.versionId || ""}:${it.projectId || ""}`)
        .join("|"),
    [activeItemsList, contentTypeFilter]
  );

  useEffect(() => {
    if (!activeInstance) return;
    const timer = window.setTimeout(() => {
      void checkModUpdates(activeInstance, installedByInstance[activeInstance.id] ?? []);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    activeInstance?.id,
    activeInstance?.version,
    activeInstance?.loader,
    contentTypeFilter,
    activeItemsSignature
  ]);

  useEffect(() => {
    if (!activeInstanceId) return;
    const list = installedByInstance[activeInstanceId] ?? [];
    const missing = list.filter(it => {
      const cacheKey = `${activeInstanceId}:${it.id}:${it.sha1 || ""}`;
      if (enrichedNamesRef.current.has(cacheKey)) return false;
      const needsIcon = !it.iconUrl;
      const needsMetaFromHash =
        !!it.sha1 && (!it.versionId || !it.gameVersions || !it.loaders);
      return needsIcon || needsMetaFromHash;
    });
    if (missing.length === 0) return;

    let active = true;
    const shouldShowSpinner = missing.some(it => !it.iconUrl);
    if (shouldShowSpinner) setEnrichingIcons(true);

    const fetchIcons = async () => {
      missing.forEach(it =>
        enrichedNamesRef.current.add(`${activeInstanceId}:${it.id}:${it.sha1 || ""}`)
      );

      const hashes = missing.map(m => m.sha1).filter((h): h is string => !!h);
      const resolvedByHash = new Map<
        string,
        {
          projectId: string;
          versionId: string;
          versionNumber: string;
          gameVersions: string[];
          loaders: string[];
        }
      >();

      if (hashes.length > 0) {
        try {
          const vRes = await fetch("https://api.modrinth.com/v2/version_files", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ hashes, algorithm: "sha1" })
          });
          if (vRes.ok) {
            const vMap = (await vRes.json()) as Record<
              string,
              {
                id?: string;
                project_id?: string;
                version_number?: string;
                game_versions?: string[];
                loaders?: string[];
              }
            >;
            Object.entries(vMap).forEach(([hash, ver]) => {
              if (ver?.project_id) {
                resolvedByHash.set(hash, {
                  projectId: ver.project_id,
                  versionId: ver.id || "",
                  versionNumber: ver.version_number || "",
                  gameVersions: Array.isArray(ver.game_versions) ? ver.game_versions : [],
                  loaders: Array.isArray(ver.loaders) ? ver.loaders : []
                });
              }
            });
          }
        } catch {
          // Continúa con fallback
        }
      }

      const projectIds = Array.from(
        new Set([
          ...missing.filter(m => !m.iconUrl && m.projectId).map(m => m.projectId as string),
          ...Array.from(resolvedByHash.values()).map(v => v.projectId)
        ])
      );

      const projectsMap = new Map<
        string,
        { id: string; slug: string; title: string; description: string; icon_url: string | null }
      >();

      if (projectIds.length > 0) {
        try {
          const pRes = await fetch(
            `https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(projectIds))}`
          );
          if (pRes.ok) {
            const pArr = await pRes.json();
            if (Array.isArray(pArr)) {
              pArr.forEach(p => {
                if (p?.id) projectsMap.set(p.id, p);
              });
            }
          }
        } catch {
          // Continúa con fallback
        }
      }

      if (!active) return;

      if (resolvedByHash.size > 0 || projectsMap.size > 0) {
        setInstalledByInstance(prev => ({
          ...prev,
          [activeInstanceId]: (prev[activeInstanceId] ?? []).map(it => {
            const hashInfo = it.sha1 ? resolvedByHash.get(it.sha1) : undefined;
            const pid = it.projectId || hashInfo?.projectId;
            const proj = pid ? projectsMap.get(pid) : undefined;
            if (!hashInfo && !proj) return it;
            return {
              ...it,
              projectId: proj?.id || pid || it.projectId,
              versionId: hashInfo?.versionId || it.versionId,
              slug: proj?.slug || it.slug,
              name: proj?.title || it.name,
              versionLabel: hashInfo?.versionNumber || it.versionLabel,
              gameVersions:
                hashInfo && hashInfo.gameVersions.length > 0
                  ? hashInfo.gameVersions
                  : it.gameVersions,
              loaders:
                hashInfo && hashInfo.loaders.length > 0 ? hashInfo.loaders : it.loaders,
              iconUrl: proj?.icon_url || it.iconUrl,
              description: proj?.description || it.description
            };
          })
        }));
      }

      const stillMissing = missing.filter(it => {
        if (it.iconUrl) return false;
        const hashInfo = it.sha1 ? resolvedByHash.get(it.sha1) : undefined;
        const pid = it.projectId || hashInfo?.projectId;
        return !pid || !projectsMap.get(pid)?.icon_url;
      });

      for (const item of stillMissing.slice(0, 15)) {
        const cleanQuery = item.name
          .replace(/\.(jar|zip|disabled)$/gi, "")
          .replace(/[-_+](mc|fabric|forge|neoforge|quilt|universal|client|common).*$/i, "")
          .replace(/[-_+]\d.*$/, "")
          .replace(/[-_+]+/g, " ")
          .trim();
        if (cleanQuery.length < 2) continue;

        try {
          const res = await fetch(
            `https://api.modrinth.com/v2/search?query=${encodeURIComponent(cleanQuery)}&limit=1`
          );
          if (!res.ok) continue;
          const data = await res.json();
          const hit = data?.hits?.[0];
          if (!active || !hit) continue;
          setInstalledByInstance(prev => ({
            ...prev,
            [activeInstanceId]: (prev[activeInstanceId] ?? []).map(it =>
              it.id === item.id
                ? {
                    ...it,
                    projectId: it.projectId || hit.project_id,
                    slug: it.slug || hit.slug,
                    name: it.author === "Local" ? hit.title : it.name,
                    iconUrl: hit.icon_url || it.iconUrl,
                    description: it.description || hit.description
                  }
                : it
            )
          }));
        } catch {
          // Ignora error puntual
        }
      }
    };

    void fetchIcons().finally(() => {
      if (active) setEnrichingIcons(false);
    });
    return () => {
      active = false;
      setEnrichingIcons(false);
    };
  }, [activeInstanceId, installedByInstance]);

  const visibleInstances = useMemo(() => {
    const search = query.trim().toLowerCase();
    const result = instances.filter(item =>
      `${item.name} ${item.version} ${item.loader}`.toLowerCase().includes(search)
    );
    if (sort === "name") result.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "version") {
      result.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
    }
    return result;
  }, [instances, query, sort]);

  const handleCreateInstance = async (payload: {
    name: string;
    version: string;
    loader: string;
    iconPreset: string;
    customIconDataUrl: string | null;
    launchAfterCreate: boolean;
  }) => {
    if (instances.some(item => item.name.toLowerCase() === payload.name.toLowerCase())) {
      onToast?.("Ya existe una instancia con ese nombre");
      return;
    }

    const baseInstance: InstanceItem = {
      id: crypto.randomUUID(),
      name: payload.name,
      version: payload.version,
      loader: payload.loader,
      java_path: null,
      icon_preset: payload.iconPreset
    };

    let newInstance = baseInstance;
    try {
      newInstance = await invoke<InstanceItem>("ensure_instance_directory", { instance: baseInstance });
    } catch {}

    if (payload.customIconDataUrl) {
      saveInstanceCustomIcon(newInstance.id, payload.customIconDataUrl);
    }

    void invoke("sync_instance_folder_meta", { instanceId: newInstance.id, customIconDataUrl: payload.customIconDataUrl }).catch(() => {});
    setInstances(current => [...current, newInstance]);
    onSelect(newInstance.name, newInstance.version, newInstance.loader);
    setActiveInstanceId(newInstance.id);
    setInstanceTab(tabPrefs.favorite);
    setBrowsingStore(false);
    setShowForm(false);
    onToast?.(`Instancia "${newInstance.name}" creada`);

    if (payload.launchAfterCreate) {
      onPlayInstance?.(newInstance);
    }
  };

  const handleImportedInstance = (res: ImportedInstanceResult, launchAfter: boolean) => {
    const inst = res.instance;
    if (res.custom_icon_data_url) {
      saveInstanceCustomIcon(inst.id, res.custom_icon_data_url);
    }
    if (Array.isArray(res.content_metadata) && res.content_metadata.length > 0) {
      setInstalledByInstance(prev => ({ ...prev, [inst.id]: res.content_metadata as unknown as InstalledContentItem[] }));
    } else if (res.installed_files.length > 0) {
      const items: InstalledContentItem[] = res.installed_files.map((fname, idx) => ({
        id: `${inst.id}-${idx}-${fname}`,
        name: fname.replace(/\.jar$/i, ""),
        author: "Local",
        versionLabel: inst.version,
        fileName: fname,
        enabled: true,
        type: "mod",
        iconUrl: null
      }));
      setInstalledByInstance(prev => ({ ...prev, [inst.id]: items }));
    }
    if (res.modpack_meta) {
      setModpackMetaMap(prev => {
        const next = { ...prev, [inst.id]: res.modpack_meta as unknown as InstanceModpackMeta };
        saveModpackMetaMap(next);
        return next;
      });
    }
    setInstances(current => [...current, inst]);
    onSelect(inst.name, inst.version, inst.loader);
    setActiveInstanceId(inst.id);
    setInstanceTab(tabPrefs.favorite);
    setBrowsingStore(false);
    const hasIssues = Boolean((res.failed_files && res.failed_files.length > 0) || (res.manual_downloads && res.manual_downloads.length > 0));
    if (hasIssues) setImportReport(res);
    if (launchAfter && !hasIssues) onPlayInstance?.(inst);
  };

  const resizeIcon128 = async (dataUrl: string | null): Promise<string | null> => {
    if (!dataUrl) return null;
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = document.createElement("img");
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("img"));
        el.src = dataUrl;
      });
      const maxDim = Math.max(img.width, img.height, 1);
      const scale = maxDim > 128 ? 128 / maxDim : 1;
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return dataUrl;
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL("image/png");
    } catch {
      return dataUrl;
    }
  };

  const runExportNoxen = async () => {
    if (!exportModalInst || exporting) return;
    setExporting(true);
    try {
      const outPath = await invoke<string | null>("pick_export_noxen_path", {
        defaultName: exportModalInst.name
      });
      if (!outPath) {
        setExporting(false);
        return;
      }
      const scaledIcon = await resizeIcon128(customIcons[exportModalInst.id] ?? null);
      const msg = await invoke<string>("export_instance_noxen", {
        instanceId: exportModalInst.id,
        outputPath: outPath,
        exportName: exportName.trim() || exportModalInst.name,
        iconPreset: exportModalInst.icon_preset ?? null,
        includeSaves: exportIncludeSaves,
        includeScreenshots: exportIncludeShots,
        customIconDataUrl: scaledIcon,
        contentMetadata: installedByInstance[exportModalInst.id] ?? [],
        modpackMeta: modpackMetaMap[exportModalInst.id] ?? null,
        fullMode: exportFullMode,
        apiKey: loadUiSettings().curseforgeApiKey || null
      });
      setExportModalInst(null);
      setExportFullMode(false);
      onToast?.(msg);
    } catch (err) {
      onToast?.(`Error al exportar: ${String(err)}`);
    } finally {
      setExporting(false);
    }
  };

  const deleteInstance = (instance: InstanceItem) => {
    setConfirmDeleteInst(instance);
  };

  const confirmDeleteNow = () => {
    const instance = confirmDeleteInst;
    setConfirmDeleteInst(null);
    if (!instance) return;
    void invoke("delete_instance_directory", { instanceId: instance.id }).catch(() => {});
    const updated = instances.filter(item => item.id !== instance.id);
    setInstances(updated);
    if (activeInstanceId === instance.id) setActiveInstanceId(null);
    if (selectedName === instance.name) {
      if (updated[0]) {
        onSelect(updated[0].name, updated[0].version, updated[0].loader);
      } else {
        onSelect("", "", "Fabric");
      }
    }
    onToast?.(`Instancia "${instance.name}" eliminada`);
  };

  const repairInstance = async (instance: InstanceItem) => {
    onToast?.(`Verificando archivos de ${instance.name}...`);
    try {
      await invoke<string>("install_instance", {
        version: instance.version,
        loader: instance.loader
      });
      onToast?.(`Instancia "${instance.name}" reparada`);
    } catch (err) {
      onToast?.(`Error al reparar: ${String(err)}`);
    }
  };

  const openInstanceFolder = async (inst: InstanceItem) => {
    try {
      await invoke("open_instance_folder_in_explorer", { instanceId: inst.id, subpath: null });
    } catch (err) {
      onToast?.(String(err));
    }
  };

  const duplicateInstance = async (inst: InstanceItem) => {
    const newId = crypto.randomUUID();
    const copyName = `${inst.name} (Copia)`;
    let cloned: InstanceItem = { ...inst, id: newId, name: copyName };
    try {
      cloned = await invoke<InstanceItem>("duplicate_instance_directory", {
        sourceId: inst.id,
        newId,
        newName: copyName
      });
    } catch {}
    const customImg = customIcons[inst.id];
    if (customImg) saveInstanceCustomIcon(newId, customImg);

    const clonedItems = (installedByInstance[inst.id] ?? []).map(it => ({
      ...it,
      id: `${it.id}-copy-${Date.now()}`
    }));
    setInstalledByInstance(prev => ({ ...prev, [newId]: clonedItems }));
    setInstances(prev => [...prev, cloned]);
    onToast?.(`Instancia duplicada como "${copyName}"`);
  };

  const openChangeModVersion = async (item: InstalledContentItem, forcedSource?: "modrinth" | "curseforge") => {
    const targetSrc = forcedSource ?? getItemSource(item) ?? "modrinth";
    setShowAllVersionsInModal(false);
    setVersionModalSource(targetSrc);
    setVersionModalItem(item);
    setItemVersions([]);
    setLoadingItemVersions(true);
    try {
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      let pid = item.projectId && !/^\d+$/.test(item.projectId) ? item.projectId : undefined;
      let cfId = item.curseforgeId || (item.projectId && /^\d+$/.test(item.projectId) ? item.projectId : undefined);
      let vid = item.versionId, vnum = item.versionLabel, gvs = item.gameVersions, lds = item.loaders;

      if (targetSrc === "modrinth" && (!vid || !pid) && item.sha1) {
        try {
          const hr = await fetch(`https://api.modrinth.com/v2/version_file/${encodeURIComponent(item.sha1)}?algorithm=sha1`);
          if (hr.ok) {
            const vd = (await hr.json()) as { id?: string; project_id?: string; version_number?: string; game_versions?: string[]; loaders?: string[] };
            vid = vd.id || vid; pid = vd.project_id || pid; vnum = vd.version_number || vnum;
            if (Array.isArray(vd.game_versions)) gvs = vd.game_versions;
            if (Array.isArray(vd.loaders)) lds = vd.loaders;
          }
        } catch {}
      }

      if (targetSrc === "curseforge") {
        if (!cfId) {
          const sr = await invoke<SearchResultLite>("search_curseforge_paged", {
            projectType: item.type, query: item.name, versions: [], loaders: [], sortIndex: "relevance", offset: 0, limit: 8, apiKey: cfKey
          });
          const k = normalizeMatchKey(item.slug || item.name);
          const nk = normalizeMatchKey(item.name);
          cfId = (sr.hits.find(h => normalizeMatchKey(h.slug) === k || normalizeMatchKey(h.title) === nk) ?? sr.hits[0])?.project_id;
        }
        if (!cfId) throw new Error("No se encontró el proyecto en CurseForge.");
        const cfVs = await invoke<ModVersion[]>("get_curseforge_versions", { projectId: cfId, apiKey: cfKey });
        const sorted = [...cfVs].map(v => ({ ...v, source: "curseforge" as const })).sort((a, b) => Date.parse(b.date_published || "") - Date.parse(a.date_published || ""));
        setVersionModalItem(prev => prev ? { ...prev, curseforgeId: cfId, versionId: vid, versionLabel: vnum, gameVersions: gvs, loaders: lds } : prev);
        setItemVersions(sorted);
        return;
      }

      if (!pid) {
        const sr = await invoke<SearchResultLite>("search_modrinth_paged", {
          projectType: item.type, query: item.name, versions: [], loaders: [], categories: [], sortIndex: "relevance", offset: 0, limit: 6
        });
        const k = normalizeMatchKey(item.slug || item.name);
        const nk = normalizeMatchKey(item.name);
        pid = (sr.hits.find(h => normalizeMatchKey(h.slug) === k || normalizeMatchKey(h.title) === nk) ?? sr.hits[0])?.project_id;
      }
      if (!pid) throw new Error("No se encontró el proyecto en Modrinth.");

      const vs = await invoke<ModVersion[]>("get_modrinth_versions", { projectId: pid });
      const sorted = [...vs].map(v => ({ ...v, source: "modrinth" as const })).sort((a, b) => Date.parse(b.date_published || "") - Date.parse(a.date_published || ""));
      setVersionModalItem(prev => prev ? { ...prev, projectId: pid, curseforgeId: cfId || prev.curseforgeId, versionId: vid, versionLabel: vnum, gameVersions: gvs, loaders: lds } : prev);
      setItemVersions(sorted);
    } catch (err) {
      onToast?.(String(err));
      if (!forcedSource) setVersionModalItem(null);
    } finally {
      setLoadingItemVersions(false);
    }
  };

  const switchItemToVersion = async (targetVer: ModVersion) => {
    if (!activeInstance || !versionModalItem || switchingVersionId) return;
    const targetSrc = targetVer.source || versionModalSource;
    const pid = targetSrc === "curseforge"
      ? (versionModalItem.curseforgeId || (versionModalItem.projectId && /^\d+$/.test(versionModalItem.projectId) ? versionModalItem.projectId : undefined))
      : (versionModalItem.projectId && !/^\d+$/.test(versionModalItem.projectId) ? versionModalItem.projectId : undefined);
    if (!pid) return;
    setSwitchingVersionId(targetVer.id);
    try {
      if (targetSrc === "curseforge") {
        await invoke<string>("install_curseforge_file", {
          projectId: pid, fileId: targetVer.id, instanceId: activeInstance.id,
          contentType: versionModalItem.type, apiKey: loadUiSettings().curseforgeApiKey || null
        });
      } else {
        await invoke<string>("install_modrinth_mod", {
          projectId: pid, versionId: targetVer.id, instanceId: activeInstance.id, contentType: versionModalItem.type
        });
      }
      const newFname = targetVer.primary_filename || `${versionModalItem.slug || versionModalItem.name}-${targetVer.version_number}.jar`;
      if (versionModalItem.fileName && versionModalItem.fileName.toLowerCase() !== newFname.toLowerCase()) {
        await invoke("delete_instance_entry", {
          instanceId: activeInstance.id,
          relativePath: `${getContentSubdir(versionModalItem.type)}/${versionModalItem.fileName}`
        }).catch(() => {});
      }
      setInstalledByInstance(prev => {
        const nextList = (prev[activeInstance.id] ?? []).map(it =>
          it.id === versionModalItem.id
            ? {
                ...it,
                projectId: pid,
                curseforgeId: targetSrc === "curseforge" ? pid : undefined,
                source: targetSrc,
                datePublished: targetVer.date_published,
                versionId: targetVer.id,
                versionLabel: targetVer.version_number,
                fileName: newFname,
                enabled: true,
                sha1: undefined,
                gameVersions: targetVer.game_versions,
                loaders: targetVer.loaders
              }
            : it
        );
        const next = { ...prev, [activeInstance.id]: nextList };
        installedByInstanceRef.current = next;
        return next;
      });
      replaceModKeyInFolders(activeInstance.id, versionModalItem.type, versionModalItem.fileName, newFname);
      setUpdatesMap(prev => { const n = { ...prev }; delete n[versionModalItem.id]; return n; });
      void syncAndEnrichMods(activeInstance.id, false);
      onToast?.(`${versionModalItem.name} cambiado a ${targetVer.version_number} (archivo anterior eliminado)`);
      setVersionModalItem(null);
    } catch (err) {
      onToast?.(String(err));
    } finally {
      setSwitchingVersionId(null);
    }
  };

  const toggleInstalledItem = async (item: InstalledContentItem) => {
    if (!activeInstance) return;
    const nextEnabled = !item.enabled;
    let updatedFile = item.fileName;
    try {
      updatedFile = await invoke<string>("toggle_instance_mod_file", {
        instanceId: activeInstance.id,
        contentType: item.type,
        fileName: item.fileName,
        enable: nextEnabled
      });
    } catch {
      // Mantiene toggle en estado si el archivo aún no existe
    }

    setInstalledByInstance(prev => ({
      ...prev,
      [activeInstance.id]: (prev[activeInstance.id] ?? []).map(it =>
        it.id === item.id ? { ...it, enabled: nextEnabled, fileName: updatedFile } : it
      )
    }));
  };

  const removeInstalledItem = async (item: InstalledContentItem) => {
    if (!activeInstance) return;
    const subdir = getContentSubdir(item.type);
    try {
      await invoke("delete_instance_entry", {
        instanceId: activeInstance.id,
        relativePath: `${subdir}/${item.fileName}`
      });
    } catch {
      // Continúa limpiando lista
    }

    setInstalledByInstance(prev => ({
      ...prev,
      [activeInstance.id]: (prev[activeInstance.id] ?? []).filter(it => it.id !== item.id)
    }));
  };

  const modDepAnalysis = useMemo(() => {
    const list = (activeInstanceId ? installedByInstance[activeInstanceId] ?? [] : []).filter(it => it.type === "mod");
    const byProvidedId = new Map<string, InstalledContentItem[]>();
    const byProjectId = new Map<string, InstalledContentItem[]>();
    const addMap = (map: Map<string, InstalledContentItem[]>, key: string, item: InstalledContentItem) => {
      if (!key) return;
      const arr = map.get(key) ?? [];
      if (!arr.some(x => x.id === item.id)) arr.push(item);
      map.set(key, arr);
    };
    for (const m of list) {
      if (m.modId) addMap(byProvidedId, normalizeModDepId(m.modId), m);
      (m.providesIds ?? []).forEach(pid => addMap(byProvidedId, normalizeModDepId(pid), m));
      if (m.projectId) addMap(byProjectId, m.projectId.toLowerCase(), m);
    }
    const dependentsByItemId = new Map<string, InstalledContentItem[]>();
    for (const consumer of list) {
      const addConsumer = (provider: InstalledContentItem) => {
        if (provider.id === consumer.id) return;
        const arr = dependentsByItemId.get(provider.id) ?? [];
        if (!arr.some(x => x.id === consumer.id)) arr.push(consumer);
        dependentsByItemId.set(provider.id, arr);
      };
      (consumer.dependsOnIds ?? []).forEach(depId => {
        const providers = byProvidedId.get(normalizeModDepId(depId));
        if (providers) providers.forEach(addConsumer);
      });
      (consumer.requiredProjectIds ?? []).forEach(reqPid => {
        const providers = byProjectId.get(reqPid.toLowerCase());
        if (providers) providers.forEach(addConsumer);
      });
    }
    const unusedLibMap: Record<string, boolean> = {};
    for (const m of list) {
      if (!m.enabled || !isClearLibraryMod(m)) continue;
      const deps = dependentsByItemId.get(m.id) ?? [];
      const activeDeps = deps.filter(d => d.enabled);
      if (activeDeps.length === 0) unusedLibMap[m.id] = true;
    }
    return { dependentsByItemId, unusedLibMap };
  }, [activeInstanceId, installedByInstance]);

  const requestRemoveInstalledItems = (targets: InstalledContentItem[], clearBulk = false) => {
    if (targets.length === 0) return;
    const targetIds = new Set(targets.map(t => t.id));
    const depSet = new Map<string, InstalledContentItem>();
    for (const t of targets) {
      if (t.type !== "mod") continue;
      const deps = modDepAnalysis.dependentsByItemId.get(t.id) ?? [];
      for (const d of deps) {
        if (!targetIds.has(d.id)) depSet.set(d.id, d);
      }
    }
    const dependents = Array.from(depSet.values());
    if (dependents.length > 0) {
      setDepDeletePrompt({ targets, dependents, clearBulk });
      return;
    }
    targets.forEach(t => void removeInstalledItem(t));
    if (clearBulk) { setSelectedItemIds([]); setSelectMode(false); }
  };

  const currentFolderScopeKey = activeInstance ? `${activeInstance.id}::${contentTypeFilter}` : "";

  const sortListByOrderMap = (list: InstalledContentItem[], instId: string, orderMap: Record<string, string[]>): InstalledContentItem[] => {
    const orderByType = new Map<string, Map<string, number>>();
    (["mod", "resourcepack", "shader", "datapack"] as const).forEach(tp => {
      const arr = orderMap[`${instId}::${tp}`];
      if (arr && arr.length > 0) {
        const m = new Map<string, number>();
        arr.forEach((k, idx) => { if (!m.has(k)) m.set(k, idx); });
        orderByType.set(tp, m);
      }
    });
    if (orderByType.size === 0) return list;
    return list
      .map((item, origIdx) => ({ item, origIdx }))
      .sort((a, b) => {
        if (a.item.type === b.item.type) {
          const m = orderByType.get(a.item.type);
          if (m) {
            const ia = m.get(normalizeModFileKey(a.item.fileName));
            const ib = m.get(normalizeModFileKey(b.item.fileName));
            if (ia !== undefined && ib !== undefined) return ia - ib;
            if (ia !== undefined) return -1;
            if (ib !== undefined) return 1;
          }
        }
        return a.origIdx - b.origIdx;
      })
      .map(x => x.item);
  };

  const updateLooseOrderForCurrentScope = (nextKeys: string[]) => {
    if (!currentFolderScopeKey) return;
    modOrderUserEditedRef.current = true;
    setModOrderMap(prev => {
      const nextMap = { ...prev, [currentFolderScopeKey]: nextKeys };
      modOrderMapRef.current = nextMap;
      saveModOrderMap(nextMap);
      return nextMap;
    });
  };

  const updateFoldersForCurrentScope = (updater: (prev: ModFolderItem[]) => ModFolderItem[]) => {
    if (!currentFolderScopeKey) return;
    modFoldersUserEditedRef.current = true;
    setModFoldersMap(prev => {
      const nextList = updater(prev[currentFolderScopeKey] ?? []);
      const nextMap = { ...prev, [currentFolderScopeKey]: nextList };
      saveModFoldersMap(nextMap);
      return nextMap;
    });
  };

  const openCreateFolderModal = (targetItems: InstalledContentItem[]) => {
    setEditingFolderId(null);
    setFolderNameDraft("");
    setFolderCategoryDraft("performance");
    setFolderDescDraft("");
    setFolderTargetKeys(targetItems.map(it => normalizeModFileKey(it.fileName)));
    setFolderModalOpen(true);
  };

  const openEditFolderModal = (folder: ModFolderItem) => {
    setEditingFolderId(folder.id);
    setFolderNameDraft(folder.name);
    setFolderCategoryDraft(folder.category);
    setFolderDescDraft(folder.description);
    setFolderTargetKeys(folder.itemKeys);
    setFolderModalOpen(true);
  };

  const saveFolderModal = () => {
    const catMeta = FOLDER_CATEGORIES.find(c => c.id === folderCategoryDraft) ?? FOLDER_CATEGORIES[0];
    const finalName = folderNameDraft.trim() || catMeta.label;
    const finalDesc = folderDescDraft.trim() || catMeta.desc;
    if (editingFolderId) {
      updateFoldersForCurrentScope(list =>
        list.map(f =>
          f.id === editingFolderId
            ? { ...f, name: finalName, category: folderCategoryDraft, description: finalDesc }
            : f
        )
      );
      onToast?.(`Carpeta "${finalName}" actualizada`);
    } else {
      const newKeySet = new Set(folderTargetKeys);
      const created: ModFolderItem = {
        id: `fld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: finalName,
        category: folderCategoryDraft,
        description: finalDesc,
        collapsed: false,
        itemKeys: folderTargetKeys
      };
      updateFoldersForCurrentScope(list => [
        created,
        ...list
          .map(f => ({ ...f, itemKeys: f.itemKeys.filter(k => !newKeySet.has(k)) }))
          .filter(f => f.itemKeys.length > 0)
      ]);
      setSelectedItemIds([]);
      setSelectMode(false);
      onToast?.(`Carpeta "${finalName}" creada (${folderTargetKeys.length} mods)`);
    }
    setFolderModalOpen(false);
  };

  const addSelectionToExistingFolder = (folderId: string, targetItems: InstalledContentItem[]) => {
    const addKeys = targetItems.map(it => normalizeModFileKey(it.fileName));
    const addSet = new Set(addKeys);
    updateFoldersForCurrentScope(list =>
      list
        .map(f => {
          if (f.id === folderId) {
            const merged = [...f.itemKeys];
            addKeys.forEach(k => { if (!merged.includes(k)) merged.push(k); });
            return { ...f, collapsed: false, itemKeys: merged };
          }
          return { ...f, itemKeys: f.itemKeys.filter(k => !addSet.has(k)) };
        })
        .filter(f => f.itemKeys.length > 0)
    );
    setSelectedItemIds([]);
    setSelectMode(false);
    onToast?.("Mods movidos a la carpeta");
  };

  const toggleFolderCollapsed = (folderId: string) => {
    updateFoldersForCurrentScope(list =>
      list.map(f => (f.id === folderId ? { ...f, collapsed: !f.collapsed } : f))
    );
  };

  const moveFolderOrder = (folderId: string, dir: -1 | 1) => {
    updateFoldersForCurrentScope(list => {
      const idx = list.findIndex(f => f.id === folderId);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= list.length) return list;
      const copy = [...list];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const moveItemInFolder = (folderId: string, itemKey: string, dir: -1 | 1) => {
    updateFoldersForCurrentScope(list =>
      list.map(f => {
        if (f.id !== folderId) return f;
        const idx = f.itemKeys.indexOf(itemKey);
        const nextIdx = idx + dir;
        if (idx < 0 || nextIdx < 0 || nextIdx >= f.itemKeys.length) return f;
        const keys = [...f.itemKeys];
        const [moved] = keys.splice(idx, 1);
        keys.splice(nextIdx, 0, moved);
        return { ...f, itemKeys: keys };
      })
    );
  };

  const removeItemFromFolder = (folderId: string, itemKey: string) => {
    updateFoldersForCurrentScope(list =>
      list
        .map(f => (f.id === folderId ? { ...f, itemKeys: f.itemKeys.filter(k => k !== itemKey) } : f))
        .filter(f => f.itemKeys.length > 0)
    );
  };

  const ungroupFolder = (folderId: string) => {
    updateFoldersForCurrentScope(list => list.filter(f => f.id !== folderId));
    onToast?.("Carpeta desagrupada");
  };

  const toggleFolderItems = async (targetEnabled: boolean, folderItems: InstalledContentItem[]) => {
    if (!activeInstance) return;
    const toToggle = folderItems.filter(it => it.enabled !== targetEnabled);
    if (toToggle.length === 0) return;
    const updatedFiles = new Map<string, string>();
    for (const it of toToggle) {
      let updatedFile = it.fileName;
      try {
        updatedFile = await invoke<string>("toggle_instance_mod_file", {
          instanceId: activeInstance.id,
          contentType: it.type,
          fileName: it.fileName,
          enable: targetEnabled
        });
      } catch {}
      updatedFiles.set(it.id, updatedFile);
    }
    setInstalledByInstance(prev => ({
      ...prev,
      [activeInstance.id]: (prev[activeInstance.id] ?? []).map(it => {
        const nf = updatedFiles.get(it.id);
        return nf !== undefined ? { ...it, enabled: targetEnabled, fileName: nf } : it;
      })
    }));
  };

  const autoOrganizeModFolders = (looseItems: InstalledContentItem[]) => {
    if (looseItems.length === 0) {
      onToast?.("Todos los elementos ya estan en carpetas");
      return;
    }
    const grouped = new Map<ModFolderCategory, string[]>();
    looseItems.forEach(it => {
      const cat = detectAutoModCategory(it);
      const arr = grouped.get(cat) ?? [];
      arr.push(normalizeModFileKey(it.fileName));
      grouped.set(cat, arr);
    });
    updateFoldersForCurrentScope(prevList => {
      const next = prevList.map(f => ({ ...f, itemKeys: [...f.itemKeys] }));
      grouped.forEach((keys, catId) => {
        const existing = next.find(f => f.category === catId);
        if (existing) {
          keys.forEach(k => { if (!existing.itemKeys.includes(k)) existing.itemKeys.push(k); });
        } else {
          const meta = FOLDER_CATEGORIES.find(c => c.id === catId) ?? FOLDER_CATEGORIES[0];
          next.push({
            id: `fld-${catId}-${Date.now()}`,
            name: meta.label,
            category: catId,
            description: meta.desc,
            collapsed: false,
            itemKeys: keys
          });
        }
      });
      return next;
    });
    onToast?.("Elementos organizados automaticamente en carpetas");
  };

  const replaceModKeyInFolders = (instId: string, contentType: InstalledContentItem["type"], oldFileName: string, newFileName: string) => {
    const oldKey = normalizeModFileKey(oldFileName);
    const newKey = normalizeModFileKey(newFileName);
    if (!oldKey || !newKey || oldKey === newKey) return;
    const scopeKey = `${instId}::${contentType}`;
    setModFoldersMap(prev => {
      const list = prev[scopeKey];
      if (!list || list.length === 0) return prev;
      let changed = false;
      const nextList = list.map(folder => {
        if (!folder.itemKeys.includes(oldKey)) return folder;
        changed = true;
        const replaced: string[] = [];
        folder.itemKeys.forEach(k => {
          const target = k === oldKey ? newKey : k;
          if (!replaced.includes(target)) replaced.push(target);
        });
        return { ...folder, itemKeys: replaced };
      });
      if (!changed) return prev;
      modFoldersUserEditedRef.current = true;
      const nextMap = { ...prev, [scopeKey]: nextList };
      saveModFoldersMap(nextMap);
      return nextMap;
    });
    setModOrderMap(prev => {
      const arr = prev[scopeKey];
      if (!arr || !arr.includes(oldKey)) return prev;
      const replaced: string[] = [];
      arr.forEach(k => {
        const target = k === oldKey ? newKey : k;
        if (!replaced.includes(target)) replaced.push(target);
      });
      modOrderUserEditedRef.current = true;
      const nextMap = { ...prev, [scopeKey]: replaced };
      modOrderMapRef.current = nextMap;
      saveModOrderMap(nextMap);
      return nextMap;
    });
  };

  const bulkToggleSelected = async (targetEnabled: boolean) => {
    if (!activeInstance || bulkToggling) return;
    const allInstItems = installedByInstance[activeInstance.id] ?? [];
    const targets = allInstItems.filter(it => selectedItemIds.includes(it.id) && it.enabled !== targetEnabled);
    if (targets.length === 0) {
      onToast?.(targetEnabled ? "Los elementos seleccionados ya estan activados" : "Los elementos seleccionados ya estan desactivados");
      return;
    }
    setBulkToggling(true);
    try {
      const updatedFiles = new Map<string, string>();
      for (const it of targets) {
        let updatedFile = it.fileName;
        try {
          updatedFile = await invoke<string>("toggle_instance_mod_file", {
            instanceId: activeInstance.id, contentType: it.type, fileName: it.fileName, enable: targetEnabled
          });
        } catch {}
        updatedFiles.set(it.id, updatedFile);
      }
      setInstalledByInstance(prev => ({
        ...prev,
        [activeInstance.id]: (prev[activeInstance.id] ?? []).map(it => {
          const nf = updatedFiles.get(it.id);
          return nf !== undefined ? { ...it, enabled: targetEnabled, fileName: nf } : it;
        })
      }));
      onToast?.(`${updatedFiles.size} elemento(s) ${targetEnabled ? "activados" : "desactivados"}`);
    } finally {
      setBulkToggling(false);
    }
  };

  const handleOpenModExternalPage = async (item: InstalledContentItem) => {
    const kind = item.type;
    const itemSource = getItemSource(item);
    let url = "";
    if (itemSource === "curseforge") {
      const cfCat = kind === "resourcepack" ? "texture-packs" : kind === "shader" ? "shaders" : kind === "datapack" ? "data-packs" : "mc-mods";
      const cfId = item.curseforgeId ? String(item.curseforgeId) : (item.projectId && /^\d+$/.test(item.projectId) ? item.projectId : "");
      if (item.slug && !/\s/.test(item.slug)) url = `https://www.curseforge.com/minecraft/${cfCat}/${encodeURIComponent(item.slug)}`;
      else if (cfId) url = `https://www.curseforge.com/projects/${cfId}`;
      else url = `https://www.curseforge.com/minecraft/search?class=${cfCat}&search=${encodeURIComponent(item.name)}`;
    } else {
      const mrCat = kind === "resourcepack" ? "resourcepack" : kind === "shader" ? "shader" : kind === "datapack" ? "datapack" : "mod";
      const mrId = (item.slug && !/\s/.test(item.slug)) ? item.slug : (item.projectId && !/^\d+$/.test(item.projectId) ? item.projectId : "");
      if (mrId) {
        url = `https://modrinth.com/${mrCat}/${encodeURIComponent(mrId)}`;
      } else {
        if (item.sha1) {
          const ctrl = new AbortController();
          const timer = window.setTimeout(() => ctrl.abort(), 3500);
          try {
            const hr = await fetch(`https://api.modrinth.com/v2/version_file/${encodeURIComponent(item.sha1)}?algorithm=sha1`, { signal: ctrl.signal });
            if (hr.ok) {
              const vd = (await hr.json()) as { project_id?: string };
              if (vd?.project_id) {
                url = `https://modrinth.com/${mrCat}/${encodeURIComponent(vd.project_id)}`;
                if (activeInstanceId) {
                  setInstalledByInstance(prev => ({
                    ...prev,
                    [activeInstanceId]: (prev[activeInstanceId] ?? []).map(it => it.id === item.id ? { ...it, projectId: it.projectId || vd.project_id, source: it.source || "modrinth" } : it)
                  }));
                }
              }
            }
          } catch {} finally { window.clearTimeout(timer); }
        }
        if (!url) {
          const sCtrl = new AbortController();
          const sTimer = window.setTimeout(() => sCtrl.abort(), 3500);
          try {
            const res = await fetch(`https://api.modrinth.com/v2/search?query=${encodeURIComponent(item.name)}&limit=1`, { signal: sCtrl.signal });
            if (res.ok) {
              const data = await res.json();
              const hit = Array.isArray(data?.hits) ? data.hits[0] : null;
              const found = hit?.slug || hit?.project_id;
              if (found) url = `https://modrinth.com/${mrCat}/${encodeURIComponent(found)}`;
            }
          } catch {} finally { window.clearTimeout(sTimer); }
        }
        if (!url) url = `https://modrinth.com/${mrCat}s?q=${encodeURIComponent(item.name)}`;
      }
    }
    void invoke("open_external_url", { url }).catch(() => onToast?.("No se pudo abrir la pagina del mod"));
  };

  const handleDropModToFolder = (itemKey: string, _sourceFolderId: string | null, targetFolderId: string, targetItemKey?: string, insertAfter = false) => {
    if (!itemKey || !targetFolderId) return;
    updateFoldersForCurrentScope(list => list.map(folder => {
      if (folder.id === targetFolderId) {
        const keys = folder.itemKeys.filter(k => k !== itemKey);
        if (targetItemKey && targetItemKey !== itemKey) {
          const tIdx = keys.indexOf(targetItemKey);
          if (tIdx >= 0) keys.splice(insertAfter ? tIdx + 1 : tIdx, 0, itemKey); else keys.push(itemKey);
        } else { keys.push(itemKey); }
        return { ...folder, collapsed: false, itemKeys: keys };
      }
      return { ...folder, itemKeys: folder.itemKeys.filter(k => k !== itemKey) };
    }).filter(folder => folder.itemKeys.length > 0));
  };

  const handleReorderLooseMod = (itemKey: string, targetItemKey: string, insertAfter: boolean) => {
    if (!activeInstance || !itemKey || !targetItemKey || itemKey === targetItemKey) return;
    const currentList = installedByInstance[activeInstance.id] ?? [];
    const list = [...sortListByOrderMap(currentList, activeInstance.id, modOrderMapRef.current)];
    const fromIdx = list.findIndex(it => it.type === contentTypeFilter && normalizeModFileKey(it.fileName) === itemKey);
    if (fromIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    const toIdx = list.findIndex(it => it.type === contentTypeFilter && normalizeModFileKey(it.fileName) === targetItemKey);
    if (toIdx < 0) return;
    list.splice(insertAfter ? toIdx + 1 : toIdx, 0, moved);
    const orderedKeys = list.filter(it => it.type === contentTypeFilter).map(it => normalizeModFileKey(it.fileName));
    updateLooseOrderForCurrentScope(orderedKeys);
    setInstalledByInstance(prev => {
      const next = dedupeInstalledMap({ ...prev, [activeInstance.id]: dedupeInstalled(list) });
      try { localStorage.setItem("noxen-instance-content", JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const handleDropModToLoose = (itemKey: string, sourceFolderId: string, targetLooseKey?: string, insertAfter = false) => {
    if (!itemKey || !sourceFolderId) return;
    updateFoldersForCurrentScope(list => list.map(f => f.id === sourceFolderId ? { ...f, itemKeys: f.itemKeys.filter(k => k !== itemKey) } : f).filter(f => f.itemKeys.length > 0));
    if (targetLooseKey) handleReorderLooseMod(itemKey, targetLooseKey, insertAfter);
  };

  const handleReorderFolder = (draggedFolderId: string, targetFolderId: string, insertAfter: boolean) => {
    if (!draggedFolderId || !targetFolderId || draggedFolderId === targetFolderId) return;
    updateFoldersForCurrentScope(list => {
      const fromIdx = list.findIndex(f => f.id === draggedFolderId);
      if (fromIdx < 0) return list;
      const copy = [...list];
      const [moved] = copy.splice(fromIdx, 1);
      const toIdx = copy.findIndex(f => f.id === targetFolderId);
      if (toIdx < 0) return list;
      copy.splice(insertAfter ? toIdx + 1 : toIdx, 0, moved);
      return copy;
    });
  };

  const itemRowHandlersRef = useRef({ applyUpdate: applySingleUpdate, openVersion: openChangeModVersion, openExternal: handleOpenModExternalPage, toggleEnabled: toggleInstalledItem, removeItem: (item: InstalledContentItem) => requestRemoveInstalledItems([item], false), moveInFolder: moveItemInFolder, removeFromFolder: removeItemFromFolder });
  itemRowHandlersRef.current = { applyUpdate: applySingleUpdate, openVersion: openChangeModVersion, openExternal: handleOpenModExternalPage, toggleEnabled: toggleInstalledItem, removeItem: (item: InstalledContentItem) => requestRemoveInstalledItems([item], false), moveInFolder: moveItemInFolder, removeFromFolder: removeItemFromFolder };
  const stableToggleSelect = useCallback((itemId: string) => { setSelectedItemIds(old => old.includes(itemId) ? old.filter(x => x !== itemId) : [...old, itemId]); }, []);
  const stableApplyUpdate = useCallback((item: InstalledContentItem, upd: AvailableUpdate) => { void itemRowHandlersRef.current.applyUpdate(item, upd); }, []);
  const stableOpenVersion = useCallback((item: InstalledContentItem) => { void itemRowHandlersRef.current.openVersion(item); }, []);
  const stableOpenExternal = useCallback((item: InstalledContentItem) => { void itemRowHandlersRef.current.openExternal(item); }, []);
  const stableToggleEnabled = useCallback((item: InstalledContentItem) => { void itemRowHandlersRef.current.toggleEnabled(item); }, []);
  const stableRemoveItem = useCallback((item: InstalledContentItem) => { void itemRowHandlersRef.current.removeItem(item); }, []);
  const stableMoveInFolder = useCallback((folderId: string, itemKey: string, dir: -1 | 1) => { itemRowHandlersRef.current.moveInFolder(folderId, itemKey, dir); }, []);
  const stableRemoveFromFolder = useCallback((folderId: string, itemKey: string) => { itemRowHandlersRef.current.removeFromFolder(folderId, itemKey); }, []);

  const reorderTab = (fromTab: InstanceTabId, toTab: InstanceTabId) => {
    if (fromTab === toTab) return;
    applyTabPrefs(prev => {
      const next = [...prev.order];
      const fromIdx = next.indexOf(fromTab);
      const toIdx = next.indexOf(toTab);
      if (fromIdx === -1 || toIdx === -1) return prev;
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, fromTab);
      return { ...prev, order: next };
    });
  };

  const renderInstanceAvatar = (inst: InstanceItem, className: string) => {
    const customImg = customIcons[inst.id];
    const preset = getPresetMeta(inst.icon_preset);
    return (
      <div
        className={className}
        style={
          customImg
            ? { padding: 0, overflow: "hidden", background: "transparent" }
            : { background: preset.bg, color: preset.fg }
        }
      >
        {customImg ? (
          <img src={customImg} alt={inst.name} style={{ width: "100%", height: "100%", objectFit: "cover", imageRendering: "auto" }} />
        ) : preset.svgDataUrl ? (
          <img src={preset.svgDataUrl} alt={inst.name} />
        ) : (
          <span>{preset.short}</span>
        )}
      </div>
    );
  };

  if (!loaded && !error) {
    return (
      <div className="subpage nx-instances-loading">
        <div className="nx-loading-mark">
          <Gamepad2 size={24} />
        </div>
        <p>Cargando tu biblioteca...</p>
      </div>
    );
  }

  if (activeInstance && browsingStore) {
    return (
      <InstanceContentBrowser
        instance={activeInstance}
        customIcon={customIcons[activeInstance.id] ?? null}
        initialKind={contentTypeFilter}
        installedItems={dedupeInstalled(installedByInstance[activeInstance.id] ?? [])}
        onInstalled={newItem => {
          setInstalledByInstance(prev => ({
            ...prev,
            [activeInstance.id]: upsertInstalledItem(prev[activeInstance.id] ?? [], newItem)
          }));
        }}
        onBack={() => setBrowsingStore(false)}
        onToast={onToast}
      />
    );
  }

  if (activeInstance && detailItem) {
    const detailKindLabel =
      detailItem.type === "resourcepack"
        ? "Paquete de recursos"
        : detailItem.type === "shader"
        ? "Shader"
        : detailItem.type === "datapack"
        ? "Paquete de datos"
        : "Mod";

    if (detailLoading) {
      return (
        <div className="sk-local-mod-detail">
          <button type="button" className="sk-back-link" onClick={closeModDetail}>
            <ArrowLeft size={15} /> Volver
          </button>
          <div className="mods-loading" style={{ minHeight: 280 }}>
            <LoaderCircle className="mods-spinner" size={24} />
            <span>Buscando información del proyecto...</span>
          </div>
        </div>
      );
    }

    if (detailResolved) {
      return (
        <ProjectDetailView
          project={detailResolved.project}
          source={detailResolved.source}
          contentTypeLabel={detailKindLabel}
          isInstalled={true}
          installedVersionId={detailResolved.installedVersionId}
          onInstallDefault={() => {}}
          onInstallVersion={async (ver: ProjectVersionItem) => {
            const cfKey = loadUiSettings().curseforgeApiKey || null;
            if (detailResolved.source === "curseforge") {
              await invoke<string>("install_curseforge_file", {
                projectId: detailResolved.project.project_id,
                fileId: ver.id,
                instanceId: activeInstance.id,
                contentType: detailItem.type,
                apiKey: cfKey
              });
            } else {
              await invoke<string>("install_modrinth_mod", {
                projectId: detailResolved.project.project_id,
                versionId: ver.id,
                instanceId: activeInstance.id,
                contentType: detailItem.type
              });
            }
            const updatedItem: InstalledContentItem = {
              ...detailItem,
              projectId: detailResolved.project.project_id,
              curseforgeId: detailResolved.source === "curseforge" ? detailResolved.project.project_id : detailItem.curseforgeId,
              versionId: ver.id,
              source: detailResolved.source,
              versionLabel: ver.version_number,
              fileName: ver.primary_filename || detailItem.fileName,
              datePublished: ver.date_published,
              gameVersions: ver.game_versions,
              loaders: ver.loaders
            };
            setInstalledByInstance(prev => ({
              ...prev,
              [activeInstance.id]: upsertInstalledItem(prev[activeInstance.id] ?? [], updatedItem)
            }));
            setDetailItem(updatedItem);
            setDetailResolved(prev => (prev ? { ...prev, installedVersionId: ver.id } : prev));
            onToast?.(`${detailItem.name} (${ver.version_number}) instalado en ${activeInstance.name}`);
          }}
          onBack={closeModDetail}
        />
      );
    }

    if (detailLocalFallback) {
      return (
        <div className="sk-local-mod-detail">
          <button type="button" className="sk-back-link" onClick={closeModDetail}>
            <ArrowLeft size={15} /> Volver
          </button>
          <div className="sk-local-mod-card">
            <div className="sk-local-mod-head">
              <div className="sk-local-mod-icon">
                {detailItem.iconUrl ? <img src={detailItem.iconUrl} alt={detailItem.name} /> : <Package size={24} />}
              </div>
              <div>
                <h1>{detailItem.name}</h1>
                <p>Archivo local sin proyecto remoto asociado</p>
              </div>
            </div>
            <div className="sk-local-mod-grid">
              <div className="sk-local-mod-field">
                <span>Nombre</span>
                <strong>{detailItem.name}</strong>
              </div>
              <div className="sk-local-mod-field">
                <span>Archivo</span>
                <code>{detailItem.fileName}</code>
              </div>
              <div className="sk-local-mod-field">
                <span>SHA-1</span>
                <code>{detailItem.sha1 || "No disponible"}</code>
              </div>
              <div className="sk-local-mod-field">
                <span>Estado</span>
                <strong>{detailItem.enabled ? "Activado" : "Desactivado"}</strong>
              </div>
            </div>
          </div>
        </div>
      );
    }
  }

  if (activeInstance) {
    const items = dedupeInstalled(installedByInstance[activeInstance.id] ?? []);
    const counts = {
      mod: items.filter(i => i.type === "mod").length,
      resourcepack: items.filter(i => i.type === "resourcepack").length,
      shader: items.filter(i => i.type === "shader").length,
      datapack: items.filter(i => i.type === "datapack").length
    };
    const itemsInCategory = sortListByOrderMap(items.filter(it => it.type === contentTypeFilter), activeInstance.id, modOrderMap);
    const filteredItems = dedupeInstalled(
      contentSearch.trim()
        ? itemsInCategory
            .map(it => ({ it, score: scoreLocalSmartItem(it, contentSearch) }))
            .filter(x => x.score > 0)
            .sort((a, b) => b.score - a.score)
            .map(x => x.it)
        : itemsInCategory
    );

    const incompatibleItems = itemsInCategory.filter(
      it => getItemCompatibility(it, activeInstance).incompatible
    );
    const outdatedItems = itemsInCategory.filter(
      it => !getItemCompatibility(it, activeInstance).incompatible && !!updatesMap[it.id]
    );
    const fixableItems = itemsInCategory.filter(
      it => !!updatesMap[it.id] && !!(updatesMap[it.id]?.projectId || it.projectId || it.curseforgeId)
    );
    const affectedBannerItems = [...incompatibleItems, ...outdatedItems];
    const stackedBannerItems = affectedBannerItems.slice(0, 5);
    const extraBannerCount = Math.max(0, affectedBannerItems.length - stackedBannerItems.length);
    const compatBannerSig = affectedBannerItems
      .map(it => `${it.id}@${it.versionLabel || ""}->${updatesMap[it.id]?.versionNumber || ""}`)
      .sort()
      .join("|");
    const showCompatBanner = affectedBannerItems.length > 0 && dismissedCompatMap[activeInstance.id] !== compatBannerSig;
    const isWarningBanner = incompatibleItems.length > 0;
    const updateSources = Array.from(new Set(fixableItems.map(it => updatesMap[it.id]?.source).filter((s): s is "modrinth" | "curseforge" => !!s)));
    const sourcesSummary = updateSources.length === 2 ? "Modrinth y CurseForge" : updateSources[0] ? formatSourceLabel(updateSources[0]) : "";

    const activeModpackMeta = modpackMetaMap[activeInstance.id];
    const isModpackInst = isManagedModpackInstance(activeInstance, modpackMetaMap);
    const activeLaunch = launchStatus?.instanceId === activeInstance.id ? launchStatus : null;
    const isBusy = launchingId === activeInstance.id || (!!activeLaunch && activeLaunch.phase !== "error");
    const presetMeta = getPresetMeta(activeInstance.icon_preset);
    const customImg = customIcons[activeInstance.id];

    return (
      <div className="sk-inst-page">
        <button type="button" className="sk-back-link" onClick={() => setActiveInstanceId(null)}>
          <ArrowLeft size={15} /> Volver
        </button>

        <section className="sk-inst-hero">
          <div className="sk-inst-hero-top">
            <div className="sk-inst-hero-left">
              <button
                type="button"
                className="sk-inst-avatar sk-inst-avatar-btn"
                style={
                  customImg
                    ? { padding: 0, overflow: "hidden", background: "transparent" }
                    : { background: presetMeta.bg, color: presetMeta.fg }
                }
                onClick={() => setIconPickerForInstance(activeInstance)}
                title="Clic para cambiar icono o subir imagen"
              >
                {customImg ? (
                  <img src={customImg} alt={activeInstance.name} style={{ width: "100%", height: "100%", objectFit: "cover", imageRendering: "auto" }} />
                ) : presetMeta.svgDataUrl ? (
                  <img src={presetMeta.svgDataUrl} alt={activeInstance.name} />
                ) : (
                  <span>{presetMeta.short}</span>
                )}
              </button>
              <div>
                <div className="sk-inst-badges">
                  {isModpackInst && (
                    <span className="sk-modpack-tag" title="Instancia gestionada como Modpack">
                      <Boxes size={12} />
                      <span>
                        Modpack · {formatSourceLabel(activeModpackMeta?.source || (activeInstance.id.startsWith("cf-") ? "curseforge" : "modrinth"))}
                      </span>
                    </span>
                  )}
                  <span className="sk-inst-loader-pill">
                    <strong>{activeInstance.loader}</strong>
                    <span>|</span>
                    <span>MC {activeInstance.version}</span>
                  </span>
                </div>
                {editingHeroName ? (
                  <input
                    className="sk-inst-hero-title-input"
                    value={heroNameDraft}
                    maxLength={35}
                    autoFocus
                    onFocus={e => e.currentTarget.select()}
                    onChange={e => setHeroNameDraft(e.target.value)}
                    onBlur={() => void commitHeroRename()}
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void commitHeroRename();
                      } else if (e.key === "Escape") {
                        setEditingHeroName(false);
                      }
                    }}
                  />
                ) : (
                  <h1
                    className="sk-inst-hero-title sk-inst-hero-title-editable"
                    title="Clic para renombrar instancia y su carpeta"
                    onClick={() => {
                      setHeroNameDraft(activeInstance.name);
                      setEditingHeroName(true);
                    }}
                  >
                    <span>{activeInstance.name}</span>
                    <Edit3 size={15} className="sk-hero-edit-hint" />
                  </h1>
                )}
              </div>
            </div>

            <div className="sk-play-actions">
              <button
                type="button"
                className="sk-play-cta"
                disabled={isBusy}
                onClick={() => {
                  onSelect(activeInstance.name, activeInstance.version, activeInstance.loader);
                  onPlayInstance?.(activeInstance);
                }}
              >
                <Play size={16} fill="currentColor" />
                <span>{activeLaunch?.phase === "running" ? "En ejecución" : activeLaunch?.phase === "installing" ? "Instalando..." : isBusy ? "Iniciando..." : "Jugar"}</span>
              </button>
              {isBusy && (
                <button
                  type="button"
                  className="sk-close-cta"
                  disabled={activeLaunch?.label === "Cerrando..." || activeLaunch?.label === "Cancelando..."}
                  onClick={() => requestCloseInstance(activeInstance)}
                  title={activeLaunch?.phase === "running" ? "Forzar cierre del juego" : "Cancelar inicio"}
                >
                  <X size={15} />
                  <span>Cerrar</span>
                </button>
              )}
            </div>
          </div>
          {closeConfirmModal}

          <div className="sk-inst-stats-bar">
            <div className="sk-inst-stat-cell">
              <span>Status</span>
              {(() => {
                const st = activeLaunch;
                if (st) {
                  return (
                    <strong className={`sk-status-val ${st.phase}`}>
                      <i className="sk-status-dot" aria-hidden="true" />
                      {st.label}
                    </strong>
                  );
                }
                if (isBusy) {
                  return (
                    <strong className="sk-status-val launching">
                      <i className="sk-status-dot" aria-hidden="true" />
                      Iniciando...
                    </strong>
                  );
                }
                return <strong>Listo para jugar</strong>;
              })()}
            </div>
            <div className="sk-inst-stat-cell">
              <span>Última vez jugado</span>
              <strong>{formatLastPlayed(activeInstance.last_played_at)}</strong>
            </div>
            <div className="sk-inst-stat-cell">
              <span>Tiempo de juego</span>
              <strong>{formatPlaytime(activeInstance.play_time_secs)}</strong>
            </div>
            <button
              type="button"
              className="sk-inst-action-cell"
              onClick={() => setSettingsModalInstance(activeInstance)}
            >
              <Settings size={15} />
              <span>Ajustes de la instancia</span>
            </button>

            <div ref={moreMenuRef} className="sk-popover-anchor" style={{ display: "flex" }}>
              <button
                type="button"
                className="sk-inst-action-cell"
                style={{ width: "100%", color: moreMenuOpen ? "var(--nx-accent)" : undefined }}
                onClick={() => {
                  setMoreMenuOpen(v => !v);
                  setTabsPopoverOpen(false);
                }}
              >
                <MoreVertical size={15} />
                <span>Más</span>
              </button>

              {moreMenuOpen && (
                <div className="sk-popover-menu">
                  <button
                    type="button"
                    className="sk-popover-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      void openInstanceFolder(activeInstance);
                    }}
                  >
                    <FolderOpen size={15} /> Abrir carpeta
                  </button>
                  <button
                    type="button"
                    className="sk-popover-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      duplicateInstance(activeInstance);
                    }}
                  >
                    <Copy size={15} /> Duplicar
                  </button>
                  <button
                    type="button"
                    className="sk-popover-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setExportName(activeInstance.name);
                      setExportModalInst(activeInstance);
                    }}
                  >
                    <Upload size={15} /> Exportar
                  </button>
                  <button
                    type="button"
                    className="sk-popover-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      void invoke<string>("create_instance_shortcut", { instanceId: activeInstance.id }).then(msg => onToast?.(msg)).catch(err => onToast?.(String(err)));
                    }}
                  >
                    <ExternalLink size={15} /> Crear acceso directo
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="sk-inst-tabs-row sk-popover-anchor">
          <nav className="sk-inst-tabs">
            {tabPrefs.order
              .filter(id => tabPrefs.visible[id])
              .map(id => {
                const Icon = TAB_ICONS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className={`sk-inst-tab ${instanceTab === id ? "active" : ""}`}
                    onClick={() => setInstanceTab(id)}
                  >
                    <Icon size={15} />
                    <span>{id}</span>
                  </button>
                );
              })}
          </nav>

          <button
            ref={tabsBtnRef}
            type="button"
            className="sk-icon-square"
            style={{
              width: 30,
              height: 30,
              color: tabsPopoverOpen ? "var(--nx-accent)" : undefined
            }}
            onClick={() => {
              setTabsPopoverOpen(v => !v);
              setMoreMenuOpen(false);
            }}
            title="Personalizar pestañas"
          >
            <SlidersHorizontal size={14} />
          </button>

          {tabsPopoverOpen && (
            <div ref={tabsPopoverRef} className="sk-tabs-popover">
              <h4>Personalizar pestañas</h4>
              {tabPrefs.order.map((id, idx) => {
                const Icon = TAB_ICONS[id];
                const isVis = tabPrefs.visible[id];
                const isFav = tabPrefs.favorite === id;
                return (
                  <div
                    key={id}
                    onMouseEnter={() => {
                      if (draggedTab && draggedTab !== id) {
                        setDragOverTab(id);
                        reorderTab(draggedTab, id);
                      }
                    }}
                    className={`sk-tabs-pop-row ${!isVis ? "dim" : ""} ${
                      dragOverTab === id && draggedTab !== id ? "drag-over" : ""
                    }`}
                  >
                    <div
                      className="sk-tabs-pop-left"
                      style={{ cursor: "grab", userSelect: "none" }}
                      onMouseDown={e => {
                        e.preventDefault();
                        setDraggedTab(id);
                      }}
                      title="Arrastra para reordenar"
                    >
                      <GripVertical size={13} style={{ color: "var(--nx-text-dim)" }} />
                      <Icon size={14} />
                      <span>{id}</span>
                    </div>
                    <div className="sk-tabs-pop-right">
                      <button
                        type="button"
                        className="sk-action-icon"
                        disabled={idx === 0}
                        onClick={() => moveTabStep(id, -1)}
                        title="Subir"
                      >
                        <ChevronUp size={13} />
                      </button>
                      <button
                        type="button"
                        className="sk-action-icon"
                        disabled={idx === tabPrefs.order.length - 1}
                        onClick={() => moveTabStep(id, 1)}
                        title="Bajar"
                      >
                        <ChevronDown size={13} />
                      </button>
                      <button
                        type="button"
                        className="sk-action-icon"
                        onClick={() => applyTabPrefs(p => ({ ...p, favorite: id }))}
                        title="Pestaña predeterminada"
                      >
                        <Star
                          size={14}
                          color={isFav ? "var(--nx-accent)" : "currentColor"}
                          fill={isFav ? "var(--nx-accent)" : "none"}
                        />
                      </button>
                      <button
                        type="button"
                        className="sk-action-icon"
                        disabled={id === "Contenido"}
                        onClick={() =>
                          applyTabPrefs(p => ({
                            ...p,
                            visible: { ...p.visible, [id]: !p.visible[id] }
                          }))
                        }
                        title={isVis ? "Ocultar pestaña" : "Mostrar pestaña"}
                      >
                        {isVis ? <Eye size={14} /> : <EyeOff size={14} />}
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="sk-tabs-pop-foot">
                <button
                  type="button"
                  className="sk-tabs-reset-btn"
                  onClick={() => applyTabPrefs(DEFAULT_TAB_PREFS)}
                >
                  <RotateCcw size={12} /> Restaurar predeterminados
                </button>
                <button
                  type="button"
                  className="sk-add-btn"
                  style={{ height: 28, fontSize: 12 }}
                  onClick={() => setTabsPopoverOpen(false)}
                >
                  Hecho
                </button>
              </div>
            </div>
          )}
        </div>

        {instanceTab === "Contenido" && (
          <>
            <div className="sk-content-bar">
              <div className="sk-subpills">
                <button
                  type="button"
                  className={`sk-icon-square ${selectMode ? "active" : ""}`}
                  onClick={() => {
                    setSelectMode(v => !v);
                    setSelectedItemIds([]);
                  }}
                  title="Selección múltiple"
                >
                  <CheckSquare size={14} />
                </button>

                <div className="sk-subpills-group">
                  {(
                    [
                      ["mod", "Mods", Box, counts.mod],
                      ["resourcepack", "Paquetes de recursos", Palette, counts.resourcepack],
                      ["shader", "Shaders", Sparkles, counts.shader],
                      ["datapack", "Paquetes de datos", Package, counts.datapack]
                    ] as const
                  ).map(([typeKey, label, Icon, badge]) => (
                    <button
                      key={typeKey}
                      type="button"
                      className={`sk-subpill ${contentTypeFilter === typeKey ? "active" : ""}`}
                      onClick={() => {
                        setContentTypeFilter(typeKey);
                      }}
                    >
                      <Icon size={13} />
                      <span>{label}</span>
                      {badge > 0 && <small>{badge}</small>}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sk-content-controls">
                <label className="sk-inline-search">
                  <Search size={14} />
                  <input
                    ref={contentSearchRef}
                    value={contentSearch}
                    onChange={e => setContentSearch(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Escape" && contentSearch) {
                        e.preventDefault();
                        e.stopPropagation();
                        setContentSearch("");
                        contentSearchRef.current?.focus();
                      }
                    }}
                    placeholder="Buscar mods instalados..."
                  />
                  {contentSearch && (
                    <button
                      type="button"
                      className="sk-inline-search-clear"
                      aria-label="Limpiar búsqueda"
                      title="Limpiar (Esc)"
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => {
                        setContentSearch("");
                        contentSearchRef.current?.focus();
                      }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </label>

                {!isModpackInst && Object.keys(updatesMap).length > 0 && (
                  <button
                    type="button"
                    className="sk-update-all-btn"
                    disabled={updatingAll}
                    onClick={() => void applyAllUpdates()}
                  >
                    <ArrowUpCircle size={15} className={updatingAll ? "mods-spinner" : ""} />
                    <span>
                      {updatingAll
                        ? "Actualizando..."
                        : `Actualizar todo (${Object.keys(updatesMap).length})`}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  className="sk-icon-square"
                  onClick={() => {
                    const scopeKey = `${activeInstance.id}::${contentTypeFilter}`;
                    const usedKeys = new Set((modFoldersMap[scopeKey] ?? []).flatMap(f => f.itemKeys));
                    const loose = itemsInCategory.filter(it => !usedKeys.has(normalizeModFileKey(it.fileName)));
                    autoOrganizeModFolders(loose);
                  }}
                  title="Auto-agrupar mods sueltos en carpetas por categoria"
                >
                  <Sparkles size={14} />
                </button>

                <button
                  type="button"
                  className="sk-icon-square"
                  disabled={refreshingMods}
                  onClick={() => {
                    setContentSearch("");
                    void syncAndEnrichMods(activeInstance.id, true);
                  }}
                  title="Refrescar mods, iconos y buscar actualizaciones"
                >
                  <RefreshCw size={14} className={refreshingMods ? "mods-spinner" : ""} />
                </button>

                <button
                  type="button"
                  className="sk-add-btn"
                  onClick={() => {
                    if (onOpenContentBrowser) {
                      onOpenContentBrowser(activeInstance, contentTypeFilter, items);
                    } else {
                      setBrowsingStore(true);
                    }
                  }}
                >
                  <Plus size={14} /> Añadir
                </button>
              </div>
            </div>
            {isModpackInst && modpackUpdate && (
              <div className="sk-compat-banner modpack">
                <div className="sk-compat-banner-left">
                  <div className="sk-compat-stack-wrap">
                    <div className="sk-compat-icon-stack">
                      <div className="sk-compat-stack-item" style={{ zIndex: 1 }}>
                        {customImg ? (
                          <img src={customImg} alt={activeInstance.name} />
                        ) : (
                          <Boxes size={16} />
                        )}
                      </div>
                    </div>
                    <span className="sk-compat-stack-badge" style={{ background: "var(--nx-accent)", color: "#fff" }}>
                      <ArrowUpCircle size={10} />
                    </span>
                  </div>

                  <div className="sk-compat-banner-copy">
                    <strong>
                      Actualización completa del modpack disponible ({formatSourceLabel(modpackUpdate.source)})
                    </strong>
                    <span>
                      Nueva versión: {modpackUpdate.versionNumber} · MC {modpackUpdate.mcVersion} (actual: {activeInstance.version}). Se actualizará todo el paquete completo sin perder tus mundos.
                    </span>
                  </div>
                </div>

                <div className="sk-compat-banner-actions">
                  <button
                    type="button"
                    className="sk-compat-fix-btn"
                    disabled={updatingModpack}
                    onClick={() => void applyModpackUpdate()}
                  >
                    {updatingModpack ? (
                      <LoaderCircle size={14} className="mods-spinner" />
                    ) : (
                      <ArrowUpCircle size={15} />
                    )}
                    <span>
                      {updatingModpack ? "Actualizando modpack..." : "Actualizar modpack completo"}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {isModpackInst && !modpackUpdate && contentTypeFilter === "mod" && (
              <div className="sk-modpack-lock-note">
                <span>
                  Modpack protegido: las actualizaciones individuales están desactivadas para evitar dañar compatibilidades.
                </span>
              </div>
            )}

            {!isModpackInst && showCompatBanner && (
              <div className={`sk-compat-banner ${isWarningBanner ? "warning" : "outdated"}`}>
                <div className="sk-compat-banner-left">
                  <div className="sk-compat-stack-wrap">
                    <div className="sk-compat-icon-stack" aria-label="Mods afectados">
                      {stackedBannerItems.map((it, idx) => (
                        <div
                          key={it.id}
                          className={`sk-compat-stack-item ${getItemCompatibility(it, activeInstance).incompatible ? "incompat" : ""}`}
                          style={{ zIndex: idx + 1 }}
                          title={it.name}
                        >
                          {it.iconUrl ? <img src={it.iconUrl} alt={it.name} /> : <Package size={16} />}
                        </div>
                      ))}
                      {extraBannerCount > 0 && (
                        <div className="sk-compat-stack-more" style={{ zIndex: stackedBannerItems.length + 1 }}>
                          +{extraBannerCount}
                        </div>
                      )}
                    </div>
                    <span className="sk-compat-stack-badge" aria-hidden="true">
                      {isWarningBanner ? <TriangleAlert size={10} /> : <ArrowUpCircle size={10} />}
                    </span>
                  </div>

                  <div className="sk-compat-banner-copy">
                    <strong>
                      {isWarningBanner
                        ? incompatibleItems.length === 1
                          ? `Mod incompatible o en versión incorrecta: ${incompatibleItems[0].name}`
                          : `${incompatibleItems.length} mods incompatibles con ${activeInstance.loader} ${activeInstance.version}`
                        : outdatedItems.length === 1
                        ? `Hay una versión más reciente de ${formatSourceLabel(updatesMap[outdatedItems[0].id]?.source || "modrinth")} para ${outdatedItems[0].name}`
                        : `${outdatedItems.length} mods tienen una versión más reciente (${sourcesSummary})`}
                    </strong>
                    <span>
                      {isWarningBanner
                        ? incompatibleItems.length === 1
                          ? `${getItemCompatibility(incompatibleItems[0], activeInstance).reason}.${updatesMap[incompatibleItems[0].id] ? ` Versión compatible en ${formatSourceLabel(updatesMap[incompatibleItems[0].id].source)} (${updatesMap[incompatibleItems[0].id].versionNumber}).` : ""}${outdatedItems.length > 0 ? ` Además hay ${outdatedItems.length} con versión más reciente (${sourcesSummary}).` : ""}`
                          : `${incompatibleItems.slice(0, 3).map(i => i.name).join(", ")}${incompatibleItems.length > 3 ? ` y ${incompatibleItems.length - 3} más` : ""} no coinciden con ${activeInstance.loader} ${activeInstance.version}.${outdatedItems.length > 0 ? ` También hay ${outdatedItems.length} por actualizar (${sourcesSummary}).` : ""}`
                        : outdatedItems.length === 1
                        ? `${outdatedItems[0].versionLabel} → ${updatesMap[outdatedItems[0].id]?.versionNumber} desde ${formatSourceLabel(updatesMap[outdatedItems[0].id]?.source || "modrinth")}.`
                        : outdatedItems.slice(0, 3).map(i => `${i.name} (${formatSourceLabel(updatesMap[i.id]?.source || "modrinth")})`).join(", ")}
                    </span>
                  </div>
                </div>

                <div className="sk-compat-banner-actions">
                  {fixableItems.length > 0 ? (
                    <button
                      type="button"
                      className="sk-compat-fix-btn"
                      disabled={updatingAll}
                      onClick={() => void applyAllUpdates()}
                    >
                      {updatingAll ? <LoaderCircle size={14} className="mods-spinner" /> : <ArrowUpCircle size={15} />}
                      <span>{updatingAll ? "Instalando y limpiando..." : "Instalar versión correcta y borrar la anterior"}</span>
                      {fixableItems.length > 1 && !updatingAll && <span className="sk-compat-fix-badge">{fixableItems.length}</span>}
                    </button>
                  ) : incompatibleItems.length === 1 ? (
                    <button
                      type="button"
                      className="sk-compat-fix-btn"
                      onClick={() => void openChangeModVersion(incompatibleItems[0])}
                    >
                      <ArrowLeftRight size={14} /><span>Elegir versión manualmente</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="sk-compat-dismiss-btn"
                    aria-label="Ignorar aviso"
                    title="Ignorar aviso hasta que cambien los mods afectados"
                    onClick={() => dismissCompatBanner(activeInstance.id, compatBannerSig)}
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
            )}

            {selectMode && (
              <div className="sk-bulk-bar">
                <div className="sk-bulk-left">
                  <button
                    type="button"
                    className="sk-bulk-btn"
                    onClick={() => {
                      const allVisibleSelected = filteredItems.length > 0 && filteredItems.every(it => selectedItemIds.includes(it.id));
                      if (allVisibleSelected) {
                        setSelectedItemIds([]);
                      } else {
                        setSelectedItemIds(filteredItems.map(it => it.id));
                      }
                    }}
                  >
                    {filteredItems.length > 0 && filteredItems.every(it => selectedItemIds.includes(it.id)) ? "Deseleccionar" : "Seleccionar todo"}
                  </button>
                  <span className="sk-bulk-count">
                    {selectedItemIds.length > 0 ? `${selectedItemIds.length} seleccionados` : "Selecciona elementos de la lista"}
                  </span>
                </div>
                <div className="sk-bulk-actions">
                  <button type="button" className="sk-bulk-btn" disabled={selectedItemIds.length === 0 || bulkToggling} onClick={() => void bulkToggleSelected(true)} title="Activar los elementos seleccionados"><Eye size={13} /> Activar</button>
                  <button type="button" className="sk-bulk-btn" disabled={selectedItemIds.length === 0 || bulkToggling} onClick={() => void bulkToggleSelected(false)} title="Desactivar los elementos seleccionados"><EyeOff size={13} /> Desactivar</button>
                  <button
                    type="button"
                    className="sk-bulk-btn accent"
                    disabled={selectedItemIds.length === 0}
                    onClick={() => {
                      const targets = items.filter(it => selectedItemIds.includes(it.id));
                      openCreateFolderModal(targets);
                    }}
                  >
                    <Folder size={13} /> Crear carpeta ({selectedItemIds.length})
                  </button>
                  {(modFoldersMap[`${activeInstance.id}::${contentTypeFilter}`] ?? []).length > 0 && selectedItemIds.length > 0 && (
                    <SkSelect
                      minWidth={170}
                      value=""
                      placeholder="Mover a carpeta..."
                      options={(modFoldersMap[`${activeInstance.id}::${contentTypeFilter}`] ?? []).map(f => ({
                        value: f.id,
                        label: `Mover a: ${f.name}`
                      }))}
                      onChange={folderId => {
                        if (!folderId) return;
                        const targets = items.filter(it => selectedItemIds.includes(it.id));
                        addSelectionToExistingFolder(folderId, targets);
                      }}
                    />
                  )}
                  <button
                    type="button"
                    className="sk-bulk-btn danger"
                    disabled={selectedItemIds.length === 0}
                    onClick={() => {
                      const targets = items.filter(it => selectedItemIds.includes(it.id));
                      requestRemoveInstalledItems(targets, true);
                    }}
                  >
                    <Trash2 size={13} /> Eliminar ({selectedItemIds.length})
                  </button>
                  <button
                    type="button"
                    className="sk-bulk-btn"
                    onClick={() => {
                      setSelectMode(false);
                      setSelectedItemIds([]);
                    }}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            <ModalPortal><ModFolderModal               open={folderModalOpen}               editingFolderId={editingFolderId}               folderNameDraft={folderNameDraft}               folderCategoryDraft={folderCategoryDraft}               folderDescDraft={folderDescDraft}               targetCount={folderTargetKeys.length}               onChangeName={setFolderNameDraft}               onChangeCategory={(cat, defDesc) => { setFolderCategoryDraft(cat); if (!folderDescDraft.trim()) setFolderDescDraft(defDesc); }}               onChangeDesc={setFolderDescDraft}               onSave={saveFolderModal}               onClose={() => setFolderModalOpen(false)}             />
            </ModalPortal>             {confirmDeleteFolder && (<ModalPortal>
              <div className="sk-modal-backdrop" onClick={() => setConfirmDeleteFolder(null)}>
                <div className="sk-new-inst-modal" style={{ width: "min(440px, 100%)" }} onClick={e => e.stopPropagation()}>
                  <div className="sk-new-inst-head">
                    <h2>Eliminar carpeta y sus mods</h2>
                    <button type="button" className="sk-modal-close" onClick={() => setConfirmDeleteFolder(null)}>
                      <X size={16} />
                    </button>
                  </div>
                  <p style={{ margin: 0, fontSize: 13, color: "var(--nx-text-muted)", lineHeight: 1.5 }}>
                    Se eliminaran permanentemente del disco los mods dentro de <strong>{confirmDeleteFolder.name}</strong>. Si solo quieres quitar el grupo sin borrar archivos, usa Desagrupar.
                  </p>
                  <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                    <button type="button" className="sk-btn-secondary" onClick={() => { ungroupFolder(confirmDeleteFolder.id); setConfirmDeleteFolder(null); }}>
                      Solo desagrupar
                    </button>
                    <button
                      type="button"
                      className="sk-danger-btn"
                      style={{ height: 34, padding: "0 14px", borderRadius: 8, border: 0, fontSize: 12.5, fontWeight: 700 }}
                      onClick={() => {
                        const keySet = new Set(confirmDeleteFolder.itemKeys);
                        itemsInCategory.filter(it => keySet.has(normalizeModFileKey(it.fileName))).forEach(it => void removeInstalledItem(it));
                        updateFoldersForCurrentScope(list => list.filter(f => f.id !== confirmDeleteFolder.id));
                        setConfirmDeleteFolder(null);
                        onToast?.("Carpeta y mods eliminados");
                      }}
                    >
                      Eliminar todo
                    </button>
                  </div>
                </div>
              </div>
            </ModalPortal>)}

            <div className="sk-mod-list">               {filteredItems.length > 0 ? (                 <ModFoldersSection                   activeInstance={activeInstance}                   isModpackInst={isModpackInst}                   filteredItems={filteredItems}                   folderList={modFoldersMap[currentFolderScopeKey] ?? []}                   contentSearch={contentSearch}                   selectMode={selectMode}                   selectedItemIds={selectedItemIds}                   unusedLibraryMap={modDepAnalysis.unusedLibMap}
                  updatesMap={updatesMap}                   updatingItemIds={updatingItemIds}                   updatingAll={updatingAll}                   refreshingMods={refreshingMods}                   enrichingIcons={enrichingIcons}                   getItemCompat={getItemCompatibility}                   onToggleSelect={stableToggleSelect}                   onApplyUpdate={stableApplyUpdate}                   onOpenChangeVersion={stableOpenVersion}                   onOpenExternalPage={stableOpenExternal}                   onOpenModDetail={openModDetail}                   onToggleEnabled={stableToggleEnabled}                   onRemoveItem={stableRemoveItem}                   onMoveInFolder={stableMoveInFolder}                   onRemoveFromFolder={stableRemoveFromFolder}                   onToggleFolderCollapsed={toggleFolderCollapsed}                   onMoveFolderOrder={moveFolderOrder}                   onEditFolder={openEditFolderModal}                   onUngroupFolder={ungroupFolder}                   onToggleFolderItems={toggleFolderItems}                   onRequestDeleteFolder={setConfirmDeleteFolder}                   onDropModToFolder={handleDropModToFolder}                   onDropModToLoose={handleDropModToLoose}                   onReorderLooseMod={handleReorderLooseMod}                   onReorderFolder={handleReorderFolder}                 />               ) : (                 <div className="nx-empty-library">                   <p>No hay elementos instalados en esta categoría todavía.</p>                   <button type="button" className="sk-add-btn" onClick={() => { if (onOpenContentBrowser) onOpenContentBrowser(activeInstance, contentTypeFilter, items); else setBrowsingStore(true); }}>                     <Download size={14} /> Añadir contenido                   </button>                 </div>               )}             </div>           </>         )}         {instanceTab === "Keybinds" && (
          <KeybindsPanel instance={activeInstance} onToast={onToast} />
        )}

        {instanceTab !== "Contenido" && instanceTab !== "Keybinds" && (
          <InstanceTabsContent
            instanceId={activeInstance.id}
            tab={instanceTab}
            onToast={onToast}
          />
        )}

        {depDeletePrompt && (<ModalPortal>
          <div className="sk-modal-backdrop" onClick={() => setDepDeletePrompt(null)}>
            <div className="sk-pick-modal" onClick={e => e.stopPropagation()}>
              <div className="sk-pick-head">
                <div className="sk-pick-title-wrap">
                  <div className="sk-pick-mod-icon-wrap">
                    <div className="sk-pick-mod-icon">
                      {depDeletePrompt.targets[0]?.iconUrl ? (
                        <img src={depDeletePrompt.targets[0].iconUrl} alt={depDeletePrompt.targets[0].name} />
                      ) : (
                        <Package size={20} />
                      )}
                    </div>
                    {(() => {
                      const first = depDeletePrompt.targets[0];
                      const depSrc = first ? getItemSource(first) : null;
                      return depSrc ? <SourceCornerBadge source={depSrc} /> : null;
                    })()}
                  </div>
                  <div>
                    <h2>
                      {depDeletePrompt.targets.length === 1
                        ? `¿Eliminar ${depDeletePrompt.targets[0].name}?`
                        : `¿Eliminar ${depDeletePrompt.targets.length} mods seleccionados?`}
                    </h2>
                    <p>
                      Este mod es una dependencia necesaria · {activeInstance.loader} {activeInstance.version}
                    </p>
                  </div>
                </div>
                <button type="button" className="sk-modal-close" onClick={() => setDepDeletePrompt(null)}>
                  <X size={16} />
                </button>
              </div>

              <div className="sk-modal-incompat-alert">
                <TriangleAlert size={15} />
                <span>
                  <strong>
                    {depDeletePrompt.targets.length === 1
                      ? depDeletePrompt.targets[0].name
                      : `${depDeletePrompt.targets.length} elementos seleccionados`}
                  </strong>{" "}es necesario para{" "}
                  {depDeletePrompt.dependents.length === 1 ? (
                    <strong>{depDeletePrompt.dependents[0].name}</strong>
                  ) : (
                    <>
                      <strong>{depDeletePrompt.dependents.length} mods</strong> ({" "}
                      {depDeletePrompt.dependents.slice(0, 3).map(d => d.name).join(", ")}
                      {depDeletePrompt.dependents.length > 3 ? ` y ${depDeletePrompt.dependents.length - 3} más` : ""})
                    </>
                  )}. Si lo eliminas, esos mods podrían fallar o impedir que el juego inicie. ¿Seguro que lo quieres eliminar?
                </span>
              </div>

              <div className="sk-pick-list">
                {depDeletePrompt.dependents.map(dep => (
                  <div key={dep.id} className="sk-pick-row sk-dep-req-row">
                    <div className="sk-pick-row-left">
                      <div className="sk-pick-inst-icon" style={{ background: "var(--nx-surface)", borderRadius: 9 }}>
                        {dep.iconUrl ? <img src={dep.iconUrl} alt={dep.name} /> : <Package size={16} />}
                      </div>
                      <div className="sk-pick-inst-info">
                        <strong>{dep.name}</strong>
                        <span>
                          {dep.versionLabel} · {dep.fileName}
                          {!dep.enabled ? " (desactivado)" : ""}
                        </span>
                      </div>
                    </div>
                    <span className="sk-dep-req-badge">Requiere este mod</span>
                  </div>
                ))}
              </div>

              <div className="sk-dep-modal-foot">
                <button type="button" className="sk-btn-secondary" onClick={() => setDepDeletePrompt(null)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="sk-dep-danger-confirm"
                  onClick={() => {
                    const { targets, clearBulk } = depDeletePrompt;
                    setDepDeletePrompt(null);
                    targets.forEach(t => void removeInstalledItem(t));
                    if (clearBulk) { setSelectedItemIds([]); setSelectMode(false); }
                    onToast?.(targets.length === 1 ? `${targets[0].name} eliminado` : `${targets.length} elementos eliminados`);
                  }}
                >
                  Eliminar de todos modos
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>)}

        {versionModalItem && (<ModalPortal>
          <div
            className="sk-modal-backdrop"
            onClick={() => !switchingVersionId && setVersionModalItem(null)}
          >
            <div className="sk-pick-modal" onClick={e => e.stopPropagation()}>
              <div className="sk-pick-head">
                <div className="sk-pick-title-wrap">
                  <div className="sk-pick-mod-icon-wrap">
                    <div className="sk-pick-mod-icon">
                      {versionModalItem.iconUrl ? (
                        <img src={versionModalItem.iconUrl} alt={versionModalItem.name} />
                      ) : (
                        <Package size={20} />
                      )}
                    </div>
                    <SourceCornerBadge source={versionModalSource} />
                  </div>
                  <div>
                    <h2>Cambiar versión de {versionModalItem.name}</h2>
                    <p>
                      Archivo instalado: {versionModalItem.fileName} · {activeInstance.loader}{" "}
                      {activeInstance.version}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="sk-modal-close"
                  disabled={!!switchingVersionId}
                  onClick={() => setVersionModalItem(null)}
                >
                  <X size={16} />
                </button>
              </div>

              {(() => {
                const modalCompat = getItemCompatibility(versionModalItem, activeInstance);
                if (!modalCompat.incompatible) return null;
                return (
                  <div className="sk-modal-incompat-alert">
                    <TriangleAlert size={15} />
                    <span>
                      El archivo instalado (<strong>{versionModalItem.fileName}</strong>) es
                      incompatible con {activeInstance.loader} {activeInstance.version}:{" "}
                      {modalCompat.reason}. Selecciona una versión compatible para reemplazarlo y
                      borrar el anterior.
                    </span>
                  </div>
                );
              })()}

              <div className="sk-source-switch" style={{ width: "fit-content", minWidth: 230 }}>
                <button type="button" className={`src-mr ${versionModalSource === "modrinth" ? "active" : ""}`} disabled={!!switchingVersionId} onClick={() => { if (versionModalSource !== "modrinth") void openChangeModVersion(versionModalItem, "modrinth"); }}>
                  <ModrinthIcon size={13} /><span>Modrinth</span>
                </button>
                <button type="button" className={`src-cf ${versionModalSource === "curseforge" ? "active" : ""}`} disabled={!!switchingVersionId} onClick={() => { if (versionModalSource !== "curseforge") void openChangeModVersion(versionModalItem, "curseforge"); }}>
                  <CurseForgeIcon size={13} /><span>CurseForge</span>
                </button>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontSize: 12,
                  color: "var(--nx-text-muted)"
                }}
              >
                <span>
                  {showAllVersionsInModal
                    ? `Mostrando todas (${itemVersions.length})`
                    : `Compatibles con ${activeInstance.loader} ${activeInstance.version}`}
                </span>
                <label className="sk-field-subtoggle" style={{ cursor: "pointer" }}>
                  <span>Mostrar todas las versiones</span>
                  <button
                    type="button"
                    className={`sk-switch ${showAllVersionsInModal ? "on" : ""}`}
                    style={{ transform: "scale(0.84)" }}
                    onClick={() => setShowAllVersionsInModal(v => !v)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </label>
              </div>

              <div className="sk-pick-list">
                {loadingItemVersions ? (
                  <div className="mods-loading" style={{ minHeight: 140 }}>
                    <LoaderCircle className="mods-spinner" size={22} />
                    <span>Cargando versiones de {versionModalSource === "curseforge" ? "CurseForge" : "Modrinth"}...</span>
                  </div>
                ) : (() => {
                  const baseInstalledFile = versionModalItem.fileName
                    .replace(/\.disabled$/i, "")
                    .toLowerCase();
                  const hasKnownVersionIdInList =
                    !!versionModalItem.versionId &&
                    itemVersions.some(iv => iv.id === versionModalItem.versionId);

                  const isCurrentVersionFn = (v: ModVersion) =>
                    hasKnownVersionIdInList
                      ? v.id === versionModalItem.versionId
                      : !!v.primary_filename &&
                        v.primary_filename.toLowerCase() === baseInstalledFile;

                  const filteredList = showAllVersionsInModal
                    ? itemVersions
                    : itemVersions.filter(v =>
                        isModVersionCompatible(v, activeInstance, versionModalItem.type)
                      );

                  const sliced = filteredList.slice(0, 60);
                  const currentOutsideSlice = showAllVersionsInModal
                    ? itemVersions.find(
                        v => isCurrentVersionFn(v) && !sliced.some(s => s.id === v.id)
                      )
                    : undefined;
                  const displayList = currentOutsideSlice ? [currentOutsideSlice, ...sliced] : sliced;

                  if (displayList.length === 0) {
                    return (
                      <div className="sk-code-box">
                        No hay versiones exactas para {activeInstance.loader}{" "}
                        {activeInstance.version}. Activa &ldquo;Mostrar todas las versiones&rdquo;
                        arriba para ver las demás.
                      </div>
                    );
                  }

                  return displayList.map(v => {
                    const isCompat = isModVersionCompatible(
                      v,
                      activeInstance,
                      versionModalItem.type
                    );
                    const isCurrent = isCurrentVersionFn(v);
                    const busy = switchingVersionId === v.id;

                    const loaderMismatch =
                      versionModalItem.type === "mod" &&
                      !v.loaders.map(l => l.toLowerCase()).includes(activeInstance.loader.toLowerCase()) &&
                      !(
                        activeInstance.loader.toLowerCase() === "quilt" &&
                        v.loaders.map(l => l.toLowerCase()).includes("fabric")
                      );
                    const mcMismatch = !v.game_versions.includes(activeInstance.version);
                    const incompatReasons: string[] = [];
                    if (mcMismatch) incompatReasons.push(`sin MC ${activeInstance.version}`);
                    if (loaderMismatch) incompatReasons.push(`sin ${activeInstance.loader}`);

                    return (
                      <button
                        key={v.id}
                        type="button"
                        className={`sk-pick-row ${!isCompat ? "incompatible" : ""}`}
                        disabled={isCurrent || !!switchingVersionId}
                        onClick={() => void switchItemToVersion(v)}
                      >
                        <div className="sk-pick-inst-info">
                          <strong>
                            {v.version_number}{" "}
                            <span className="sk-mod-ver-pill">{v.version_type}</span>
                          </strong>
                          <span>
                            {v.primary_filename ? `${v.primary_filename} · ` : ""}
                            MC: {v.game_versions.slice(0, 3).join(", ")} · {v.loaders.join(", ")}
                          </span>
                          {!isCompat && (
                            <span className="sk-pick-warn">
                              <TriangleAlert size={12} /> Incompatible ({incompatReasons.join(" · ")})
                            </span>
                          )}
                        </div>
                        {busy ? (
                          <LoaderCircle className="mods-spinner" size={16} />
                        ) : isCurrent ? (
                          <span className="sk-pick-installed">Actual</span>
                        ) : (
                          <span
                            className={`sk-pick-action-hint ${!isCompat ? "warn" : ""}`}
                          >
                            {isCompat ? "Instalar" : "Forzar"}
                          </span>
                        )}
                      </button>
                    );
                  });
                })()}
              </div>
            </div>
          </div>
          </ModalPortal>
        )}

        {iconPickerForInstance && (<ModalPortal>
          <IconPickerModal
            initialPreset={iconPickerForInstance.icon_preset}
            initialCustomIcon={customIcons[iconPickerForInstance.id] ?? null}
            onSave={(newPreset, newCustom) => {
              saveInstanceCustomIcon(iconPickerForInstance.id, newCustom);
              void invoke("sync_instance_folder_meta", { instanceId: iconPickerForInstance.id, customIconDataUrl: newCustom }).catch(() => {});
              setInstances(prev =>
                prev.map(i =>
                  i.id === iconPickerForInstance.id ? { ...i, icon_preset: newPreset } : i
                )
              );
              onToast?.("Icono de la instancia actualizado");
            }}
            onClose={() => setIconPickerForInstance(null)}
          /></ModalPortal>
        )}

        {settingsModalInstance && (
          <ModalPortal>
          <InstanceSettingsModal
            allInstances={instances}
            instance={settingsModalInstance}
            versions={versions}
            onSave={async updated => {
              let finalInst = updated;
              const prevInst = instances.find(i => i.id === updated.id);
              if (prevInst && (prevInst.name !== updated.name || !prevInst.folder_name)) {
                try {
                  const renamed = await invoke<InstanceItem>("rename_instance_directory", {
                    instanceId: updated.id,
                    newName: updated.name
                  });
                  finalInst = { ...updated, name: renamed.name, folder_name: renamed.folder_name };
                } catch (err) {
                  onToast?.(String(err));
                }
              }
              setInstances(prev => prev.map(i => (i.id === finalInst.id ? finalInst : i)));
              void invoke("sync_instance_folder_meta", { instanceId: finalInst.id, customIconDataUrl: customIcons[finalInst.id] ?? null }).catch(() => {});
              onSelect(finalInst.name, finalInst.version, finalInst.loader);
            }}
            onRepair={repairInstance}
            onDelete={deleteInstance}
            onExport={inst => { setExportName(inst.name); setExportModalInst(inst); }}
            onClose={() => setSettingsModalInstance(null)}
            onToast={onToast}
          />
          </ModalPortal>
        )}
      <ModalPortal>
      <ConfirmModal
        open={!!confirmDeleteInst}
        title="Eliminar instancia"
        message={`¿Eliminar "${confirmDeleteInst?.name ?? ""}" y todos sus archivos de tu biblioteca? Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar instancia"
        onCancel={() => setConfirmDeleteInst(null)}
        onConfirm={confirmDeleteNow}
      />
      </ModalPortal>

      {importReport && (<ModalPortal>
        <div className="sk-modal-backdrop" onClick={() => setImportReport(null)}>
          <div className="sk-new-inst-modal sk-new-inst-min" style={{ background: "#09090c", border: "1px solid #1f1f26", maxWidth: 560 }} onClick={e => e.stopPropagation()}>
            <div className="sk-new-inst-head">
              <h2>Resumen de importación (.noxen)</h2>
              <button type="button" className="sk-modal-close" onClick={() => setImportReport(null)}>
                <X size={16} />
              </button>
            </div>
            {(importReport.manual_downloads?.length ?? 0) > 0 && (
              <div className="sk-group-card" style={{ background: "#101014", marginBottom: 12, padding: 12 }}>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, color: "#ef4444" }}>
                  Descarga manual requerida ({importReport.manual_downloads?.length})
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 180, overflowY: "auto" }}>
                  {importReport.manual_downloads?.map((m, i) => (
                    <div key={`${m.file_name}-${i}`} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 12, padding: "6px 8px", background: "#09090c", borderRadius: 6 }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name} ({m.file_name})</span>
                      <a href={m.url} target="_blank" rel="noreferrer" style={{ color: "#ef4444", fontWeight: 600, textDecoration: "none", flexShrink: 0 }}>
                        Descargar
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {(importReport.failed_files?.length ?? 0) > 0 && (
              <div className="sk-group-card" style={{ background: "#101014", marginBottom: 12, padding: 12 }}>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8, color: "#ef4444" }}>
                  Mods fallidos tras reintentos ({importReport.failed_files?.length})
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 180, overflowY: "auto" }}>
                  {importReport.failed_files?.map((f, i) => (
                    <div key={`${f.path}-${i}`} style={{ fontSize: 12, padding: "6px 8px", background: "#09090c", borderRadius: 6 }}>
                      <div style={{ fontWeight: 600 }}>{f.name}</div>
                      <div style={{ color: "var(--nx-text-dim)", fontSize: 11 }}>{f.path} — {f.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="sk-new-inst-foot">
              <span style={{ fontSize: 11.5, color: "var(--nx-text-dim)" }}>Instancia creada correctamente</span>
              <button type="button" className="sk-save-btn" style={{ height: 34, background: "#ef4444" }} onClick={() => setImportReport(null)}>
                Entendido
              </button>
            </div>
          </div>
        </div>
      </ModalPortal>)}
      {exportModalInst && (<ModalPortal>
        <div className="sk-modal-backdrop" onClick={() => !exporting && setExportModalInst(null)}>
          <div className="sk-new-inst-modal sk-new-inst-min" onClick={e => e.stopPropagation()}>
            <div className="sk-new-inst-head">
              <h2>Exportar "{exportModalInst.name}" (.noxen)</h2>
              <button type="button" className="sk-modal-close" disabled={exporting} onClick={() => setExportModalInst(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="sk-create-identity-grid" style={{ alignItems: "center" }}>
              <div
                className="sk-min-avatar"
                style={{ width: 58, height: 58, borderRadius: 13, background: getPresetMeta(exportModalInst.icon_preset).bg, color: getPresetMeta(exportModalInst.icon_preset).fg }}
              >
                {customIcons[exportModalInst.id] ? (
                  <img src={customIcons[exportModalInst.id]} alt={exportModalInst.name} />
                ) : getPresetMeta(exportModalInst.icon_preset).svgDataUrl ? (
                  <img src={getPresetMeta(exportModalInst.icon_preset).svgDataUrl} alt={exportModalInst.name} />
                ) : (
                  <span>{getPresetMeta(exportModalInst.icon_preset).short}</span>
                )}
              </div>
              <div className="sk-field-group" style={{ marginBottom: 0, flex: 1 }}>
                <div className="sk-field-label-row">
                  <span>Nombre en el paquete (.noxen)</span>
                  <span style={{ color: "var(--nx-text-dim)", fontWeight: 500 }}>{exportModalInst.loader} {exportModalInst.version}</span>
                </div>
                <input
                  className="sk-input"
                  style={{ height: 40 }}
                  maxLength={35}
                  value={exportName}
                  onChange={e => setExportName(e.target.value)}
                  placeholder={exportModalInst.name}
                />
              </div>
            </div>
            <div className="sk-group-card">
              <div className="sk-setting-row">
                <div className="sk-setting-copy">
                  <strong>Incluir mundos (saves)</strong>
                  <span>Exporta tus partidas guardadas dentro del paquete</span>
                </div>
                <button type="button" className={`sk-switch ${exportIncludeSaves ? "on" : ""}`} onClick={() => setExportIncludeSaves(v => !v)}>
                  <span className="sk-switch-thumb" />
                </button>
              </div>
              <div className="sk-setting-row">
                <div className="sk-setting-copy">
                  <strong>Incluir capturas de pantalla</strong>
                  <span>Añade la carpeta screenshots al archivo .noxen</span>
                </div>
                <button type="button" className={`sk-switch ${exportIncludeShots ? "on" : ""}`} onClick={() => setExportIncludeShots(v => !v)}>
                  <span className="sk-switch-thumb" />
                </button>
              </div>
              <div className="sk-setting-row">
                <div className="sk-setting-copy">
                  <strong>Modo completo (incluye los mods)</strong>
                  <span>Empaqueta todos los .jar y packs dentro del archivo .noxen</span>
                </div>
                <input
                  type="checkbox"
                  checked={exportFullMode}
                  disabled={exporting}
                  onChange={e => setExportFullMode(e.target.checked)}
                  style={{ width: 17, height: 17, accentColor: "#ef4444", cursor: "pointer" }}
                />
              </div>
            </div>
            <div className="sk-new-inst-foot">
              <span style={{ fontSize: 11.5, color: "var(--nx-text-dim)" }}>Formato oficial NOXEN</span>
              <div className="sk-inline-controls">
                <button type="button" className="sk-cancel-btn" style={{ height: 36 }} disabled={exporting} onClick={() => setExportModalInst(null)}>
                  Cancelar
                </button>
                <button type="button" className="sk-save-btn" style={{ height: 36, display: "inline-flex", alignItems: "center", gap: 6 }} disabled={exporting} onClick={() => void runExportNoxen()}>
                  {exporting ? <LoaderCircle size={14} className="mods-spinner" /> : <Upload size={14} />}
                  <span>{exporting ? "Empaquetando..." : "Exportar .noxen"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </ModalPortal>)}
      </div>
    );
  }

  return (     <div className="sk-inst-page">       <LibraryView         visibleInstances={visibleInstances}         selectedName={selectedName}         query={query}         sort={sort}         view={view}         error={error}         launchingId={launchingId}         launchStatus={launchStatus}         onQueryChange={setQuery}         onSortChange={setSort}         onViewChange={setView}         onRefreshLibrary={() => void refreshLibraryFromDisk(false)}         onOpenCreateModal={mode => { setCreateModalMode(mode); setShowForm(true); }}         onOpenInstance={inst => { onSelect(inst.name, inst.version, inst.loader); setActiveInstanceId(inst.id); setInstanceTab(tabPrefs.favorite); setBrowsingStore(false); }}         onPlayInstance={inst => { onSelect(inst.name, inst.version, inst.loader); onPlayInstance?.(inst); }}         onCloseInstance={requestCloseInstance}         onOpenSettings={inst => setSettingsModalInstance(inst)}         renderInstanceAvatar={renderInstanceAvatar}       />{closeConfirmModal}       {showForm && (<ModalPortal>
        <CreateInstanceModal
          versions={versions}
          versionsLoading={versionsLoading}
          defaultLoader={loadUiSettings().defaultLoader || "Vanilla"}
          initialShowSnapshots={loadUiSettings().showSnapshots}
          initialMode={createModalMode}
          onCreate={handleCreateInstance}
          onImported={handleImportedInstance}
          onToast={onToast}
          onClose={() => setShowForm(false)}
        /></ModalPortal>
      )}

      {settingsModalInstance && (<ModalPortal>
        <InstanceSettingsModal
            allInstances={instances}
          instance={settingsModalInstance}
          versions={versions}
          onSave={async updated => {
              let finalInst = updated;
              const prevInst = instances.find(i => i.id === updated.id);
              if (prevInst && (prevInst.name !== updated.name || !prevInst.folder_name)) {
                try {
                  const renamed = await invoke<InstanceItem>("rename_instance_directory", {
                    instanceId: updated.id,
                    newName: updated.name
                  });
                  finalInst = { ...updated, name: renamed.name, folder_name: renamed.folder_name };
                } catch (err) {
                  onToast?.(String(err));
                }
              }
              setInstances(prev => prev.map(i => (i.id === finalInst.id ? finalInst : i)));
              void invoke("sync_instance_folder_meta", { instanceId: finalInst.id, customIconDataUrl: customIcons[finalInst.id] ?? null }).catch(() => {});
              onSelect(finalInst.name, finalInst.version, finalInst.loader);
            }}
            onRepair={repairInstance}
            onDelete={deleteInstance}
            onExport={inst => { setExportName(inst.name); setExportModalInst(inst); }}
          onClose={() => setSettingsModalInstance(null)}
          onToast={onToast}
        />
      </ModalPortal>)}
      <ModalPortal>
      <ConfirmModal
        open={!!confirmDeleteInst}
        title="Eliminar instancia"
        message={`¿Eliminar "${confirmDeleteInst?.name ?? ""}" y todos sus archivos de tu biblioteca? Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar instancia"
        onCancel={() => setConfirmDeleteInst(null)}
        onConfirm={confirmDeleteNow}
      />
      </ModalPortal>

      {exportModalInst && (<ModalPortal>
        <div className="sk-modal-backdrop" onClick={() => !exporting && setExportModalInst(null)}>
          <div className="sk-new-inst-modal sk-new-inst-min" onClick={e => e.stopPropagation()}>
            <div className="sk-new-inst-head">
              <h2>Exportar "{exportModalInst.name}" (.noxen)</h2>
              <button type="button" className="sk-modal-close" disabled={exporting} onClick={() => setExportModalInst(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="sk-create-identity-grid" style={{ alignItems: "center" }}>
              <div
                className="sk-min-avatar"
                style={{ width: 58, height: 58, borderRadius: 13, background: getPresetMeta(exportModalInst.icon_preset).bg, color: getPresetMeta(exportModalInst.icon_preset).fg }}
              >
                {customIcons[exportModalInst.id] ? (
                  <img src={customIcons[exportModalInst.id]} alt={exportModalInst.name} />
                ) : getPresetMeta(exportModalInst.icon_preset).svgDataUrl ? (
                  <img src={getPresetMeta(exportModalInst.icon_preset).svgDataUrl} alt={exportModalInst.name} />
                ) : (
                  <span>{getPresetMeta(exportModalInst.icon_preset).short}</span>
                )}
              </div>
              <div className="sk-field-group" style={{ marginBottom: 0, flex: 1 }}>
                <div className="sk-field-label-row">
                  <span>Nombre en el paquete (.noxen)</span>
                  <span style={{ color: "var(--nx-text-dim)", fontWeight: 500 }}>{exportModalInst.loader} {exportModalInst.version}</span>
                </div>
                <input
                  className="sk-input"
                  style={{ height: 40 }}
                  maxLength={35}
                  value={exportName}
                  onChange={e => setExportName(e.target.value)}
                  placeholder={exportModalInst.name}
                />
              </div>
            </div>
            <div className="sk-group-card">
              <div className="sk-setting-row">
                <div className="sk-setting-copy">
                  <strong>Incluir mundos (saves)</strong>
                  <span>Exporta tus partidas guardadas dentro del paquete</span>
                </div>
                <button type="button" className={`sk-switch ${exportIncludeSaves ? "on" : ""}`} onClick={() => setExportIncludeSaves(v => !v)}>
                  <span className="sk-switch-thumb" />
                </button>
              </div>
              <div className="sk-setting-row">
                <div className="sk-setting-copy">
                  <strong>Incluir capturas de pantalla</strong>
                  <span>Añade la carpeta screenshots al archivo .noxen</span>
                </div>
                <button type="button" className={`sk-switch ${exportIncludeShots ? "on" : ""}`} onClick={() => setExportIncludeShots(v => !v)}>
                  <span className="sk-switch-thumb" />
                </button>
              </div>
              <div className="sk-setting-row">
                <div className="sk-setting-copy">
                  <strong>Modo completo (incluye los mods)</strong>
                  <span>Empaqueta todos los .jar y packs dentro del archivo .noxen</span>
                </div>
                <input
                  type="checkbox"
                  checked={exportFullMode}
                  disabled={exporting}
                  onChange={e => setExportFullMode(e.target.checked)}
                  style={{ width: 17, height: 17, accentColor: "#ef4444", cursor: "pointer" }}
                />
              </div>
            </div>
            <div className="sk-new-inst-foot">
              <span style={{ fontSize: 11.5, color: "var(--nx-text-dim)" }}>Formato oficial NOXEN</span>
              <div className="sk-inline-controls">
                <button type="button" className="sk-cancel-btn" style={{ height: 36 }} disabled={exporting} onClick={() => setExportModalInst(null)}>
                  Cancelar
                </button>
                <button type="button" className="sk-save-btn" style={{ height: 36, display: "inline-flex", alignItems: "center", gap: 6 }} disabled={exporting} onClick={() => void runExportNoxen()}>
                  {exporting ? <LoaderCircle size={14} className="mods-spinner" /> : <Upload size={14} />}
                  <span>{exporting ? "Empaquetando..." : "Exportar .noxen"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </ModalPortal>)}
    </div>
  );
}