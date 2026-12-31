import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Archive,
  ArrowUpRight,
  PackageSearch,
  Bug,
  CheckCircle2,
  Heart,
  LayoutGrid,
  Minus,
  Newspaper,
  Plus,
  RefreshCw,
  Settings,
  Shirt,
  Package,
  Square,
  Camera,
  Users,
  Volume2,
  VolumeX,
  X
} from "lucide-react";
import "./App.css";
import "./sk-shell.css";
import "./settings-modal.css";
import "./update-modal.css";
import "./sk-instances.css";
import "./sk-content.css";
import "./sk-skins.css";
import "./splash.css";
import SplashScreen from "./SplashScreen";
import NoxenLogo from "./NoxenLogo";
import { bootCache, dedupeInstalled, dedupeInstalledMap, runBootPreload, upsertInstalledItem } from "./preloadCache";
import HomePage from "./HomePage";
import InstancesPage, { type InstanceLaunchStatus } from "./InstancesPage";
import InstanceContentBrowser, { InstalledContentItem } from "./InstanceContentBrowser";
import ModsPage from "./ModsPage";
import SettingsModal from "./SettingsModal";
import UpdateModal, { AppUpdateInfo } from "./UpdateModal";
import SkinsPage from "./SkinsPage";
import { extractHeadFromSkin, getActiveAccount, hydrateAccountsFromDisk, isAccountsHydrated, loadAccountsState, removeMicrosoftAccounts, saveAccountsState, upsertMicrosoftAccount } from "./accountsStore";
import { getMsAuthState, subscribeMsAuth, type MsAuthSnapshot } from "./msAuth";
import { getNoxenAuthState, subscribeNoxenAuth, type NoxenAuthSnapshot } from "./noxenAuth";
import { getPresetMeta, hydrateCustomIconsFromDisk, loadCustomIcons, saveInstanceCustomIcon } from "./instanceIcons";
import { hydrateModpackMetaFromDisk } from "./modpackMetaStore";
import { applyAppearanceToDom, loadUiSettings, saveUiSettings } from "./settingsStore";
import { ambientMusic } from "./ambientMusic";
import { APP_VERSION } from "./appVersion";
import { applyPendingSkin } from "./installPrefs";
import "./sk-ultrawide.css";
import NoxenAccountMenu from "./NoxenAccountMenu";
import "./noxen-auth.css";
import FriendsPage from "./FriendsPage";
import { GlobalPublishHost } from "./PublishInstanceModal";
import { GlobalChatHost } from "./FriendChatModal";
import ScreenshotsPage from "./ScreenshotsPage";
import { GlobalSharedDetailHost } from "./SharedInstanceDetailModal";
import SocialNotifier, { AmigosRailBadge, AutoShareSync } from "./SocialNotifier";
import "./noxen-social.css";

type Page = "Home" | "Instancias" | "Mods" | "Skins" | "Amigos" | "Capturas";

interface InstanceSummary {
  id: string;
  name: string;
  version: string;
  loader: string;
  icon_preset?: string;
  play_time_secs?: number;
  last_played_at?: number | null;
}

interface PlaytimeSession {
  instance_id: string;
  started_at: number;
  duration_secs: number;
  date: string;
}

interface PlaytimeStats {
  daily_secs: Record<string, number>;
  sessions: PlaytimeSession[];
}

interface NewsItem {
  id: string;
  title: string;
  date: string;
  imageUrl?: string;
  tag: string;
}

const FALLBACK_NEWS: NewsItem[] = [
  { id: "n1", title: "New on Java Realms: Frankenstein's Map", date: "26 NOV 2026", tag: "REALMS" },
  { id: "n2", title: "Halloween on Realms", date: "29 OCT 2026", tag: "EVENTO" },
  { id: "n3", title: "New on Java Realms: Grinding & Galaxy", date: "27 SEPT 2026", tag: "REALMS" },
  { id: "n4", title: "New on Java Realms: Mischiefs & Secrets", date: "27 AGO 2026", tag: "REALMS" }
];

function NoxenLogoSvg() {
  return <NoxenLogo size={20} variant="badge" />;
}

function PixelFallbackAvatar() {
  return (
    <svg width="38" height="38" viewBox="0 0 8 8" shapeRendering="crispEdges">
      <rect width="8" height="8" fill="#c98e6b" />
      <rect x="0" y="0" width="8" height="2" fill="#4b3222" />
      <rect x="0" y="2" width="1" height="1" fill="#4b3222" />
      <rect x="7" y="2" width="1" height="1" fill="#4b3222" />
      <rect x="1" y="4" width="1" height="1" fill="#ffffff" />
      <rect x="2" y="4" width="1" height="1" fill="#4f46e5" />
      <rect x="5" y="4" width="1" height="1" fill="#4f46e5" />
      <rect x="6" y="4" width="1" height="1" fill="#ffffff" />
      <rect x="3" y="5" width="2" height="1" fill="#9c6144" />
      <rect x="2" y="6" width="4" height="1" fill="#6b3e26" />
    </svg>
  );
}

function SocialIconsBar({
  onMods: _onMods,
  onToast
}: {
  onMods: () => void;
  onToast: (msg: string) => void;
}) {
  return (
    <div className="sk-right-socials" style={{ width: "100%" }}>
      <button
        type="button"
        className="sk-social-btn sk-github-pill"
        onClick={() => {
          void invoke("open_external_url", { url: "https://github.com/NotGerooo/noxen" }).catch(() =>
            onToast("No se pudo abrir GitHub")
          );
        }}
        title="Abrir repositorio oficial en GitHub"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.3-3.4-1.3-.5-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.4 1.1 3 .8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.2-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.4 9.4 0 0 1 5 0c2-1.3 2.8-1 2.8-1 .5 1.4.2 2.5.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.4 4.7-4.6 5 .4.3.7 1 .7 1.9v2.8c0 .3.2.6.7.5A10 10 0 0 0 12 2z" />
        </svg>
        <span>GitHub · Noxen</span>
      </button>
    </div>
  );
}

function App() {
  const [page, setPage] = useState<Page>("Home");
  const [isMaximized, setIsMaximized] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;
    const win = getCurrentWindow();

    const syncMaximized = () => {
      void win.isMaximized().then(max => {
        if (active) setIsMaximized(max);
      }).catch(() => {});
    };

    syncMaximized();
    void win.onResized(() => {
      syncMaximized();
    }).then(fn => {
      if (active) unlisten = fn;
      else fn();
    }).catch(() => {});

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, []);
  const [instance, setInstance] = useState("");
  const [version, setVersion] = useState("");
  const [selectedLoader, setSelectedLoader] = useState("Fabric");
  const [accountsState, setAccountsState] = useState(loadAccountsState);
  const [accountsHydrated, setAccountsHydrated] = useState(() => isAccountsHydrated());
  const activeAccount = getActiveAccount(accountsState);
  const [skinsInitialTab, setSkinsInitialTab] = useState<"skins" | "accounts">("skins");
  const username = activeAccount.username;
  const msPrevPendingRef = useRef(false);
  const msBootSyncedRef = useRef<string | null>(null);
  useEffect(() => {
    let alive = true;
    let latestMs: MsAuthSnapshot | null = null;
    let latestNx: NoxenAuthSnapshot | null = null;
    let u1: (() => void) | null = null;
    let u2: (() => void) | null = null;
    const syncMs = async (ms: MsAuthSnapshot, nx: NoxenAuthSnapshot | null) => {
      if (!alive) return;
      if (ms.status === "authenticated" && ms.ownsGame && ms.profile) {
        const justLogged = msPrevPendingRef.current && !ms.loginPending;
        const linkedMatch = Boolean(nx?.profile?.mc_uuid && nx.profile.mc_uuid.replace(/-/g, "").toLowerCase() === ms.profile.rawUuid.toLowerCase());
        const bootAuto = linkedMatch && msBootSyncedRef.current !== ms.profile.rawUuid;
        if (bootAuto) msBootSyncedRef.current = ms.profile.rawUuid;
        const activate = justLogged || bootAuto;
        await upsertMicrosoftAccount(ms.profile, activate);
        if (alive) setAccountsState(loadAccountsState());
      } else if (ms.status === "signed_out" && !ms.hasSavedSession) {
        msBootSyncedRef.current = null;
        removeMicrosoftAccounts();
        if (alive) setAccountsState(loadAccountsState());
      }
      msPrevPendingRef.current = ms.loginPending;
    };
    void Promise.all([getMsAuthState().catch(() => null), getNoxenAuthState().catch(() => null)]).then(([ms, nx]) => {
      latestMs = ms; latestNx = nx;
      if (ms) void syncMs(ms, nx);
    });
    void subscribeMsAuth(s => { latestMs = s; void syncMs(s, latestNx); }).then(fn => { if (alive) u1 = fn; else fn(); }).catch(() => {});
    void subscribeNoxenAuth(s => { latestNx = s; if (latestMs) void syncMs(latestMs, s); }).then(fn => { if (alive) u2 = fn; else fn(); }).catch(() => {});
    return () => { alive = false; u1?.(); u2?.(); };
  }, []);
  const [instances, setInstances] = useState<InstanceSummary[]>([]);
  const [customIcons, setCustomIcons] = useState<Record<string, string>>(() => loadCustomIcons());
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [launchStatus, setLaunchStatus] = useState<InstanceLaunchStatus | null>(null);
  const cancelRequestedRef = useRef<string | null>(null);
  const [playtimeStats, setPlaytimeStats] = useState<PlaytimeStats>({ daily_secs: {}, sessions: [] });
  const [quickTip, setQuickTip] = useState<{ label: string; top: number; left: number } | null>(null);
  const [uiTip, setUiTip] = useState<{ text: string; left: number; top: number; side: "top" | "bottom"; arrowX: number; wrap: boolean } | null>(null);
  const [layoutMode, setLayoutMode] = useState<"modern" | "classic">(() => loadUiSettings().layoutMode);
  const [musicEnabled, setMusicEnabled] = useState<boolean>(() => loadUiSettings().musicEnabled ?? true);
  const mcRunningRef = useRef(false);
  const [news, setNews] = useState<NewsItem[]>(FALLBACK_NEWS);
  const [toast, setToast] = useState<string | null>(null);
  const [appUpdate, setAppUpdate] = useState<AppUpdateInfo | null>(null);
  const [modNotice, setModNotice] = useState<{
    modName: string;
    modIcon: string | null;
    instanceName: string;
    source: string;
    dependencies: { name: string; iconUrl: string | null; fileName: string }[];
  } | null>(null);

  const refreshPlaytimeAndInstances = () => {
    invoke<PlaytimeStats>("get_playtime_stats")
      .then(setPlaytimeStats)
      .catch(() => {});
    invoke<InstanceSummary[]>("load_instances")
      .then(setInstances)
      .catch(() => {});
  };

  const refreshFolderIcons = () => {
    invoke<Record<string, string>>("get_instance_folder_icons")
      .then(diskIcons => {
        const current = loadCustomIcons();
        let changed = false;
        Object.entries(diskIcons).forEach(([id, url]) => {
          if (url && !current[id]) {
            saveInstanceCustomIcon(id, url);
            changed = true;
          }
        });
        if (changed) setCustomIcons(loadCustomIcons());
        else setCustomIcons(prev => ({ ...diskIcons, ...prev }));
      })
      .catch(() => {});
  };

  useEffect(() => {
    refreshPlaytimeAndInstances();
    const lastIconVer = localStorage.getItem("noxen-last-icon-sync-ver");
    if (lastIconVer !== APP_VERSION) {
      const curStyle = loadUiSettings().appIconStyle ?? "gradient";
      void invoke("sync_windows_app_icons", { style: curStyle, forceRefresh: false })
        .then(() => { localStorage.setItem("noxen-last-icon-sync-ver", APP_VERSION); })
        .catch(() => {});
    }
    void hydrateAccountsFromDisk().then(() => { if (active) { setAccountsState(loadAccountsState()); setAccountsHydrated(true); } });
    void hydrateCustomIconsFromDisk().then(icons => { if (active) { setCustomIcons(icons); refreshFolderIcons(); } });
    void hydrateModpackMetaFromDisk();
    let active = true;
    let mcStopTimer: number | undefined;
    const unlisteners: (() => void)[] = [];
    void listen<{ instanceId: string }>("minecraft-running", event => {
      if (!active) return;
      const id = event.payload?.instanceId;
      if (!id || cancelRequestedRef.current === id) return;
      mcRunningRef.current = true;
      if (mcStopTimer) window.clearTimeout(mcStopTimer);
      ambientMusic.fadeTo(0, 500);
      mcStopTimer = window.setTimeout(() => { if (mcRunningRef.current) ambientMusic.stop(); }, 540);
      setLaunchStatus({ instanceId: id, phase: "running", label: "En ejecución" });
      const curUi = loadUiSettings();
      if (curUi.launchBehavior === "minimize") {
        getCurrentWindow().minimize().catch(() => {});
      } else if (curUi.launchBehavior === "hide") {
        getCurrentWindow().hide().catch(() => {});
      }
    }).then(fn => { if (active) unlisteners.push(fn); else fn(); });
    void listen<{ instanceId: string; code: number | null; crashed: boolean; cancelled?: boolean }>("minecraft-exited", event => {
      if (!active) return;
      const { instanceId, code, crashed, cancelled } = event.payload || {};
      const wasCancelled = Boolean(cancelled) || cancelRequestedRef.current === instanceId;
      if (cancelRequestedRef.current === instanceId) cancelRequestedRef.current = null;
      mcRunningRef.current = false;
      if (mcStopTimer) { window.clearTimeout(mcStopTimer); mcStopTimer = undefined; }
      setLaunchStatus(prev => (prev && prev.instanceId === instanceId ? null : prev));
      if (!wasCancelled && crashed && code !== null && code !== 0) {
        showToast(`La instancia cerró con error (código ${code})`, true);
      }
      const curUi = loadUiSettings();
      if (curUi.musicEnabled && !document.hidden) {
        const vol = (curUi.musicVolume ?? 25) / 100;
        ambientMusic.setVolume(vol);
        if (!ambientMusic.isPlaying()) ambientMusic.start();
        ambientMusic.fadeTo(vol, 1200);
      }
      if (curUi.launchBehavior === "hide" || curUi.launchBehavior === "minimize") {
        const win = getCurrentWindow();
        void win.unminimize().then(() => win.show()).then(() => win.setFocus()).catch(() => {});
      }
      refreshPlaytimeAndInstances();
      window.dispatchEvent(new CustomEvent("noxen-playtime-updated"));
    }).then(fn => { if (active) unlisteners.push(fn); else fn(); });
    void listen("playtime-updated", () => {
      if (!active) return;
      refreshPlaytimeAndInstances();
      window.dispatchEvent(new CustomEvent("noxen-playtime-updated"));
    }).then(fn => { if (active) unlisteners.push(fn); else fn(); });
    return () => {
      active = false;
      if (mcStopTimer) window.clearTimeout(mcStopTimer);
      unlisteners.forEach(fn => fn());
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void invoke<AppUpdateInfo | null>("check_app_update")
        .then(upd => {
          if (upd) setAppUpdate(upd);
        })
        .catch(() => {});
    }, 500);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let activeEl: HTMLElement | null = null;
    let showTimer: number | undefined;
    let mutObs: MutationObserver | null = null;
    let measureCtx: CanvasRenderingContext2D | null = null;

    const measureWidth = (txt: string, wrap: boolean): number => {
      if (wrap) return 280;
      if (!measureCtx) {
        measureCtx = document.createElement("canvas").getContext("2d");
        if (measureCtx) measureCtx.font = "600 11.5px DM Sans, sans-serif";
      }
      const w = measureCtx ? measureCtx.measureText(txt).width : txt.length * 6.8;
      return Math.min(300, Math.max(44, Math.ceil(w) + 26));
    };

    const syncTitleAttr = (el: HTMLElement): string => {
      if (el.tagName.toLowerCase() === "title") return "";
      const raw = el.getAttribute("title");
      if (raw !== null) {
        if (raw.trim()) {
          el.setAttribute("data-nx-tip", raw);
          if (!el.hasAttribute("aria-label")) el.setAttribute("aria-label", raw);
        } else {
          el.removeAttribute("data-nx-tip");
        }
        el.removeAttribute("title");
      }
      return el.getAttribute("data-nx-tip") || "";
    };

    const positionAndShow = (el: HTMLElement, text: string) => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const side: "top" | "bottom" = rect.top < 54 ? "bottom" : "top";
      const top = side === "top" ? rect.top - 9 : rect.bottom + 9;
      const wrap = text.length > 44;
      const approxW = measureWidth(text, wrap);
      const centerX = rect.left + rect.width / 2;
      const left = Math.max(10, Math.min(window.innerWidth - approxW - 10, centerX - approxW / 2));
      const arrowX = Math.max(12, Math.min(approxW - 12, centerX - left));
      setUiTip({ text, left, top, side, arrowX, wrap });
    };

    const clearTip = () => {
      activeEl = null;
      window.clearTimeout(showTimer);
      mutObs?.disconnect();
      mutObs = null;
      setUiTip(null);
    };

    const onMouseOver = (e: MouseEvent) => {
      const rawTarget = e.target;
      if (!(rawTarget instanceof Element)) return;
      const el = rawTarget.closest("[title], [data-nx-tip]") as HTMLElement | null;
      if (!el || el.hasAttribute("data-tooltip") || el.closest("[data-tooltip]") || el.tagName.toLowerCase() === "title") return;
      const text = syncTitleAttr(el);
      if (!text.trim()) return;
      if (activeEl === el) return;
      activeEl = el;
      window.clearTimeout(showTimer);
      mutObs?.disconnect();
      mutObs = new MutationObserver(() => {
        if (!activeEl) return;
        const updated = syncTitleAttr(activeEl);
        if (!updated.trim()) setUiTip(null);
        else positionAndShow(activeEl, updated);
      });
      mutObs.observe(el, { attributes: true, attributeFilter: ["title"] });
      showTimer = window.setTimeout(() => {
        if (activeEl === el && document.body.contains(el)) positionAndShow(el, text);
      }, 210);
    };

    const onMouseOut = (e: MouseEvent) => {
      if (!activeEl) return;
      const related = e.relatedTarget;
      if (related instanceof Node && activeEl.contains(related)) return;
      const still = related instanceof Element ? related.closest("[title], [data-nx-tip]") : null;
      if (still === activeEl) return;
      clearTip();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") clearTip();
    };

    document.addEventListener("mouseover", onMouseOver, true);
    document.addEventListener("mouseout", onMouseOut, true);
    document.addEventListener("mousedown", clearTip, true);
    document.addEventListener("scroll", clearTip, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", clearTip);
    return () => {
      clearTip();
      document.removeEventListener("mouseover", onMouseOver, true);
      document.removeEventListener("mouseout", onMouseOut, true);
      document.removeEventListener("mousedown", clearTip, true);
      document.removeEventListener("scroll", clearTip, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", clearTip);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    let hideTimer: number | undefined;
    listen<{
      modName: string;
      modIcon: string | null;
      instanceName: string;
      source: string;
      dependencies: { name: string; iconUrl: string | null; fileName: string }[];
    }>("mod-installed-notify", event => {
      if (!active) return;
      setModNotice(event.payload);
      window.dispatchEvent(new CustomEvent("noxen-content-updated"));
      if (hideTimer) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        if (active) setModNotice(null);
      }, 6500);
    }).then(fn => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      if (hideTimer) window.clearTimeout(hideTimer);
      unlisten?.();
    };
  }, []);
  const [instanceBrowser, setInstanceBrowser] = useState<{
    instance: InstanceSummary;
    initialKind: InstalledContentItem["type"];
    installedItems: InstalledContentItem[];
  } | null>(null);

  const [requestedInstanceId, setRequestedInstanceId] = useState<string | null>(null);
  const [requestedInstanceNonce, setRequestedInstanceNonce] = useState(0);
  const [requestedLibraryNonce, setRequestedLibraryNonce] = useState(0);
  const [requestedCreateNonce, setRequestedCreateNonce] = useState(0);
  const [splashVisible, setSplashVisible] = useState(true);
  const [splashExiting, setSplashExiting] = useState(false);
  const [splashProgress, setSplashProgress] = useState(18);
  const [splashStatus, setSplashStatus] = useState("Iniciando NOXEN...");

  useEffect(() => {
    if (splashVisible) return;
    let hideTimer: number | undefined;
    const syncMusic = () => {
      const cur = loadUiSettings();
      setMusicEnabled(cur.musicEnabled ?? true);
      const vol = (cur.musicVolume ?? 25) / 100;
      if (cur.musicEnabled && !mcRunningRef.current && !document.hidden) {
        if (hideTimer) { window.clearTimeout(hideTimer); hideTimer = undefined; }
        ambientMusic.setVolume(vol);
        if (!ambientMusic.isPlaying()) ambientMusic.start();
        else ambientMusic.fadeTo(vol, 700);
      } else {
        ambientMusic.fadeTo(0, 400);
        if (hideTimer) window.clearTimeout(hideTimer);
        hideTimer = window.setTimeout(() => {
          const latest = loadUiSettings();
          if (!latest.musicEnabled || mcRunningRef.current || document.hidden) ambientMusic.stop();
        }, 430);
      }
    };
    syncMusic();
    document.addEventListener("visibilitychange", syncMusic);
    window.addEventListener("noxen-settings-updated", syncMusic);
    return () => {
      if (hideTimer) window.clearTimeout(hideTimer);
      document.removeEventListener("visibilitychange", syncMusic);
      window.removeEventListener("noxen-settings-updated", syncMusic);
      ambientMusic.stop();
    };
  }, [splashVisible]);

  const handleToggleMusic = () => {
    const cur = loadUiSettings();
    const next = !(cur.musicEnabled ?? true);
    saveUiSettings({ ...cur, musicEnabled: next });
    setMusicEnabled(next);
    window.dispatchEvent(new CustomEvent("noxen-settings-updated"));
  };

  const showToast = (message: string, force = false) => {
    const ui = loadUiSettings();
    if (!force && !ui.notifyToasts) return;
    setToast(message);
  };

  useEffect(() => {
    const syncAccounts = () => { setAccountsState(loadAccountsState()); setAccountsHydrated(isAccountsHydrated()); };
    window.addEventListener("noxen-accounts-updated", syncAccounts);
    return () => window.removeEventListener("noxen-accounts-updated", syncAccounts);
  }, []);

  useEffect(() => {
    if (!activeAccount.skinDataUrl || !accountsHydrated) return;
    extractHeadFromSkin(activeAccount.skinDataUrl).then(head => {
      if (head && head !== activeAccount.headDataUrl) {
        const st = loadAccountsState();
        saveAccountsState({
          ...st,
          accounts: st.accounts.map(a =>
            a.id === activeAccount.id ? { ...a, headDataUrl: head } : a
          )
        });
      }
    });
  }, [activeAccount.id, activeAccount.skinDataUrl, accountsHydrated]);

  useEffect(() => {
    const syncIcons = () => setCustomIcons(loadCustomIcons());
    window.addEventListener("noxen-icons-updated", syncIcons);
    return () => window.removeEventListener("noxen-icons-updated", syncIcons);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    applyAppearanceToDom(loadUiSettings());
  }, [settingsOpen]);

  const loadMojangNews = async () => {
    try {
      const res = await fetch("https://launchercontent.mojang.com/news.json");
      if (!res.ok) return;
      const data = await res.json();
      const entries = Array.isArray(data?.entries) ? data.entries : [];
      const mapped: NewsItem[] = entries
        .filter((e: Record<string, unknown>) => e?.title)
        .slice(0, 4)
        .map((e: Record<string, unknown>, idx: number) => {
          const newsPageImage = (e.newsPageImage as Record<string, unknown> | undefined)?.url;
          const imgUrl = typeof newsPageImage === "string"
            ? newsPageImage.startsWith("http")
              ? newsPageImage
              : `https://launchercontent.mojang.com${newsPageImage}`
            : undefined;
          return {
            id: String(e.id ?? idx),
            title: String(e.title),
            date: String(e.date ?? "RECIENTE").toUpperCase(),
            imageUrl: imgUrl,
            tag: String(e.category ?? "NEWS").toUpperCase().slice(0, 8)
          };
        });
      if (mapped.length > 0) setNews(mapped);
    } catch {
      // Mantiene noticias locales si no hay red
    }
  };

  useEffect(() => {
    let active = true;
    const bootEl = document.getElementById("nx-boot-splash");
    if (bootEl) bootEl.remove();

    const bootUi = loadUiSettings();
    applyAppearanceToDom(bootUi);
    if (bootUi.startMaximized ?? true) { getCurrentWindow().maximize().catch(() => {}); }
    if (bootUi.musicEnabled ?? true) {
      ambientMusic.setVolume((bootUi.musicVolume ?? 25) / 100);
      ambientMusic.playBootChime();
    }

    const preload = async () => {
      const startedAt = performance.now();
      const newsTask = Promise.race([
        loadMojangNews(),
        new Promise<void>(resolve => window.setTimeout(resolve, 1100))
      ]);
      const skinTask = activeAccount.skinDataUrl && !activeAccount.headDataUrl
        ? extractHeadFromSkin(activeAccount.skinDataUrl).catch(() => null)
        : Promise.resolve(null);

      await runBootPreload({
        selectedName: instance,
        onProgress: (pct, status) => {
          if (!active) return;
          setSplashProgress(pct);
          setSplashStatus(status);
        },
        onInstances: data => {
          if (!active) return;
          setInstances(data);
          const current = data.find(item => item.name === instance) ?? data[0];
          if (current) {
            setInstance(current.name);
            setVersion(`${current.loader} ${current.version}`);
            setSelectedLoader(current.loader);
          }
        },
        extraTasks: [newsTask, skinTask]
      });

      if (!active) return;
      const elapsed = performance.now() - startedAt;
      const minShow = Math.max(0, 2600 - elapsed);
      window.setTimeout(() => {
        if (!active) return;
        setSplashExiting(true);
        window.setTimeout(() => {
          if (active) setSplashVisible(false);
        }, 480);
      }, minShow);
    };

    void preload();
    void applyPendingSkin();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    invoke<InstanceSummary[]>("load_instances")
      .then(data => {
        if (!active) return;
        setInstances(data);
        const current = data.find(item => item.name === instance) ?? data[0];
        if (current) {
          setInstance(current.name);
          setVersion(`${current.loader} ${current.version}`);
          setSelectedLoader(current.loader);
        }
      })
      .catch(error => console.error("Error cargando instancias:", error));
    return () => {
      active = false;
    };
  }, [page]);

  useEffect(() => {
    if (page === "Instancias" && (requestedLibraryNonce > 0 || requestedCreateNonce > 0)) {
      setRequestedLibraryNonce(0);
      setRequestedCreateNonce(0);
    }
  }, [page, requestedLibraryNonce, requestedCreateNonce]);

  const handleCloseInstance = async (inst: InstanceSummary) => {
    const isRunning = launchStatus?.instanceId === inst.id && launchStatus.phase === "running";
    cancelRequestedRef.current = inst.id;
    setLaunchStatus(prev =>
      prev && prev.instanceId === inst.id
        ? { ...prev, label: isRunning ? "Cerrando..." : "Cancelando..." }
        : prev
    );
    try {
      const hadActive = await invoke<boolean>("force_close_instance", { instanceId: inst.id });
      if (!hadActive && !isRunning) {
        if (cancelRequestedRef.current === inst.id) cancelRequestedRef.current = null;
        setLaunchStatus(prev => (prev && prev.instanceId === inst.id ? null : prev));
      }
      showToast(isRunning ? `Cerrando ${inst.name}...` : `Cancelando ${inst.name}...`, true);
    } catch {
      if (cancelRequestedRef.current === inst.id) cancelRequestedRef.current = null;
      setLaunchStatus(prev => (prev && prev.instanceId === inst.id ? null : prev));
    }
  };

  const handlePlayInstance = async (inst: InstanceSummary) => {
    if (launchingId) return;
    if (
      launchStatus &&
      launchStatus.instanceId === inst.id &&
      (launchStatus.phase === "installing" || launchStatus.phase === "launching" || launchStatus.phase === "running")
    ) {
      return;
    }
    if (cancelRequestedRef.current === inst.id) cancelRequestedRef.current = null;
    setLaunchingId(inst.id);
    let unlisten: (() => void) | undefined;

    try {
      unlisten = await listen<string>("install-progress", event => {
        if (cancelRequestedRef.current === inst.id) return;
        const msg = String(event.payload || "").trim();
        if (!msg) return;
        setLaunchStatus(prev =>
          prev && prev.instanceId === inst.id && prev.phase !== "running"
            ? { ...prev, label: msg.length > 34 ? `${msg.slice(0, 34)}...` : msg }
            : prev
        );
      });

      const installed = await invoke<boolean>("instance_installed", {
        version: inst.version,
        loader: inst.loader
      });
      if (cancelRequestedRef.current === inst.id) {
        cancelRequestedRef.current = null;
        setLaunchStatus(prev => (prev && prev.instanceId === inst.id ? null : prev));
        return;
      }

      if (!installed) {
        setLaunchStatus({ instanceId: inst.id, phase: "installing", label: "Instalando..." });
        showToast(`Instalando ${inst.loader} ${inst.version}...`, true);
        await invoke<string>("install_instance", {
          version: inst.version,
          loader: inst.loader,
          instanceId: inst.id
        });
      }
      if (cancelRequestedRef.current === inst.id) {
        cancelRequestedRef.current = null;
        setLaunchStatus(prev => (prev && prev.instanceId === inst.id ? null : prev));
        return;
      }

      setLaunchStatus({ instanceId: inst.id, phase: "launching", label: "Iniciando Minecraft..." });
      showToast(`Iniciando ${inst.name}...`, true);
      const result = await invoke<string>("launch_instance", {
        version: inst.version,
        loader: inst.loader,
        instanceId: inst.id,
        username,
        accountType: activeAccount.type,
        accountUuid: activeAccount.uuid ?? null
      });
      if (cancelRequestedRef.current === inst.id) return;
      setLaunchStatus(prev =>
        prev && prev.instanceId === inst.id && prev.phase === "running"
          ? prev
          : { instanceId: inst.id, phase: "launching", label: "Iniciando..." }
      );
      showToast(result || `Iniciando ${inst.name}...`, true);
    } catch (error) {
      const msg = String(error);
      const cancelled = cancelRequestedRef.current === inst.id || msg.includes("__NOXEN_CANCELLED__");
      if (cancelled) {
        if (cancelRequestedRef.current === inst.id) cancelRequestedRef.current = null;
        setLaunchStatus(prev => (prev && prev.instanceId === inst.id ? null : prev));
      } else {
        setLaunchStatus({ instanceId: inst.id, phase: "error", label: "Error al iniciar" });
        showToast(`Error al iniciar: ${msg}`, true);
        window.setTimeout(() => {
          setLaunchStatus(prev =>
            prev && prev.instanceId === inst.id && prev.phase === "error" ? null : prev
          );
        }, 6000);
      }
    } finally {
      unlisten?.();
      setLaunchingId(null);
    }
  };

  const handleQuickInstanceClick = (item: InstanceSummary) => {
    setInstanceBrowser(null);
    setInstance(item.name);
    setVersion(`${item.loader} ${item.version}`);
    setSelectedLoader(item.loader);
    setRequestedLibraryNonce(0);
    setRequestedCreateNonce(0);
    setRequestedInstanceId(item.id);
    setRequestedInstanceNonce(n => n + 1);
    setPage("Instancias");
  };

  const openLibraryRoot = () => {
    setInstanceBrowser(null);
    setRequestedInstanceId(null);
    setRequestedCreateNonce(0);
    setRequestedLibraryNonce(n => n + 1);
    setPage("Instancias");
  };

  const openCreateInstanceFlow = () => {
    setInstanceBrowser(null);
    setRequestedInstanceId(null);
    setRequestedLibraryNonce(n => n + 1);
    setRequestedCreateNonce(n => n + 1);
    setPage("Instancias");
  };

  const launchArgHandled = useRef(false);
  useEffect(() => {
    if (splashVisible || launchArgHandled.current || instances.length === 0) return;
    launchArgHandled.current = true;
    void invoke<string | null>("get_launch_instance_arg")
      .then(id => {
        if (!id) return;
        const inst = instances.find(i => i.id === id);
        if (inst) void handlePlayInstance(inst);
      })
      .catch(() => {});
  }, [splashVisible, instances]);

  const showRightRail = layoutMode === "modern" && !instanceBrowser && (page === "Home" || page === "Instancias");
  const [reportingDiag, setReportingDiag] = useState(false);

  const handleReportProblem = async () => {
    if (reportingDiag) return;
    setReportingDiag(true);
    try {
      const activeInst = instances.find(i => i.name === instance) ?? instances[0] ?? null;
      const report = await invoke<string>("collect_diagnostic_report", { instanceId: activeInst?.id ?? null });
      let copied = false;
      try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(report); copied = true; } } catch {}
      if (!copied) {
        try {
          const ta = document.createElement("textarea");
          ta.value = report; ta.style.position = "fixed"; ta.style.opacity = "0";
          document.body.appendChild(ta); ta.select(); copied = document.execCommand("copy"); document.body.removeChild(ta);
        } catch {}
      }
      if (!copied) await invoke("copy_text_to_clipboard", { text: report });
      showToast("Diagnóstico técnico copiado al portapapeles", true);
    } catch (err) {
      showToast(`No se pudo generar el diagnóstico: ${String(err)}`, true);
    } finally {
      setReportingDiag(false);
    }
  };

  return (
    <div className={`sk-app ${splashVisible ? (splashExiting ? "boot-entering" : "boot-hidden") : ""}`}>
      {splashVisible && (
        <SplashScreen progress={splashProgress} status={splashStatus} exiting={splashExiting} />
      )}
      <header className="sk-header">
        <div className="sk-header-left" data-tauri-drag-region>
          <div className="sk-logo-mark">
            <NoxenLogoSvg />
          </div>
          <span className="sk-brand-title">Noxen {APP_VERSION}</span>
          <span className="sk-beta-badge">Beta</span>
        </div>

        <div className="sk-header-drag" data-tauri-drag-region />

        <div className="sk-header-right">
          <button
            className="sk-header-btn"
            onClick={handleToggleMusic}
            title={musicEnabled ? "Silenciar música ambient" : "Activar música ambient"}
            aria-label={musicEnabled ? "Silenciar música ambient" : "Activar música ambient"}
            aria-pressed={musicEnabled}
          >
            {musicEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
          <button
            className="sk-header-btn"
            disabled={reportingDiag}
            onClick={() => void handleReportProblem()}
            title="Reportar problema (copiar diagnóstico al portapapeles)"
          >
            <Bug size={14} />
          </button>
          <NoxenAccountMenu onToast={msg => setToast(msg)} />
          <button className="sk-header-btn" onClick={() => { setInstanceBrowser(null); setSkinsInitialTab("accounts"); setPage("Skins"); }}>
            <Heart size={13} />
            <span>{username || "Player"}</span>
          </button>

          <div className="sk-win-controls">
            <button
              className="sk-win-btn"
              onClick={() => getCurrentWindow().minimize().catch(() => {})}
              aria-label="Minimizar"
            >
              <span><Minus size={14} /></span>
            </button>
            <button
              className="sk-win-btn"
              onClick={() => getCurrentWindow().toggleMaximize().catch(() => {})}
              aria-label={isMaximized ? "Restaurar" : "Maximizar"}
              title={isMaximized ? "Restaurar" : "Maximizar"}
            >
              <span>
                {isMaximized ? (
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
                    <path d="M3.5 3.5V1.5h7v7h-2" />
                    <rect x="1.5" y="3.5" width="7" height="7" rx="1" />
                  </svg>
                ) : (
                  <Square size={11} />
                )}
              </span>
            </button>
            <button
              className="sk-win-btn close"
              onClick={() => getCurrentWindow().close().catch(() => {})}
              aria-label="Cerrar"
            >
              <span><X size={14} /></span>
            </button>
          </div>
        </div>
      </header>

      <div className="sk-workspace">
        <aside className="sk-left-rail">
          <button
            className="sk-profile-avatar"
            onClick={() => {
              setInstanceBrowser(null);
              setSkinsInitialTab("accounts");
              setPage("Skins");
            }}
            title={`Cuenta: ${username} (clic para gestionar cuentas)`}
          >
            {activeAccount.headDataUrl ? (
              <img src={activeAccount.headDataUrl} alt={username} />
            ) : (
              <PixelFallbackAvatar />
            )}
          </button>

          <div className="sk-rail-divider" />

          <nav className="sk-rail-nav">
            <button
              className={`sk-rail-item ${page === "Home" ? "active" : ""}`}
              data-tooltip="Inicio"
              onClick={() => { setInstanceBrowser(null); setPage("Home"); }}
            >
              <LayoutGrid size={19} strokeWidth={1.7} />
            </button>
            <button
              className={`sk-rail-item ${page === "Mods" ? "active" : ""}`}
              data-tooltip="Centro de contenido"
              onClick={() => { setInstanceBrowser(null); setPage("Mods"); }}
            >
              <PackageSearch size={19} strokeWidth={1.7} />
            </button>
            <button
              className={`sk-rail-item ${page === "Skins" ? "active" : ""}`}
              data-tooltip="Skins y cuentas"
              onClick={() => {
                setInstanceBrowser(null);
                setSkinsInitialTab("skins");
                setPage("Skins");
              }}
            >
              <Shirt size={19} strokeWidth={1.7} />
            </button>
            <button
              className={`sk-rail-item ${page === "Instancias" ? "active" : ""}`}
              data-tooltip="Biblioteca"
              onClick={openLibraryRoot}
            >
              <Archive size={19} strokeWidth={1.7} />
            </button>
            <button
              className={`sk-rail-item ${page === "Amigos" ? "active" : ""}`}
              style={{ position: "relative" }}
              data-tooltip="Amigos"
              onClick={() => { setInstanceBrowser(null); setPage("Amigos"); }}
            >
              <Users size={19} strokeWidth={1.7} />
              <AmigosRailBadge />
            </button>
            <button
              className={`sk-rail-item ${page === "Capturas" ? "active" : ""}`}
              data-tooltip="Capturas"
              onClick={() => { setInstanceBrowser(null); setPage("Capturas"); }}
            >
              <Camera size={19} strokeWidth={1.7} />
            </button>
          </nav>

          <div className="sk-rail-divider" />

          <button
            className="sk-rail-item"
            data-tooltip="Nueva instancia"
            onClick={openCreateInstanceFlow}
          >
            <Plus size={19} strokeWidth={1.7} />
          </button>

          <div className="sk-rail-divider" />

          <div className="sk-quick-instances" onScroll={() => setQuickTip(null)}>
            {instances.map(item => {
              const customImg = customIcons[item.id];
              const preset = getPresetMeta(item.icon_preset);
              return (
                <button
                  key={item.id}
                  className={`sk-quick-instance ${
                    page === "Instancias" && item.name === instance ? "active" : ""
                  }`}
                  style={
                    customImg
                      ? { padding: 0, overflow: "hidden" }
                      : { background: preset.bg, color: preset.fg }
                  }
                  onMouseEnter={e => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setQuickTip({
                      label: `${item.name} (${item.loader} ${item.version})`,
                      top: r.top + r.height / 2,
                      left: r.right + 12
                    });
                  }}
                  onMouseLeave={() => setQuickTip(null)}
                  onClick={() => {
                    setQuickTip(null);
                    handleQuickInstanceClick(item);
                  }}
                  onDoubleClick={() => {
                    setQuickTip(null);
                    handleQuickInstanceClick(item);
                    void handlePlayInstance(item);
                  }}
                >
                  {customImg ? (
                    <img
                      src={customImg}
                      alt={item.name}
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : preset.svgDataUrl ? (
                    <img
                      src={preset.svgDataUrl}
                      alt={item.name}
                      style={{ width: "78%", height: "78%", objectFit: "contain", imageRendering: "pixelated" }}
                    />
                  ) : (
                    item.name.trim().charAt(0).toUpperCase() || preset.short
                  )}
                </button>
              );
            })}
          </div>

          <div className="sk-rail-bottom">
            <div className="sk-rail-divider" />
            <button
              className={`sk-rail-item ${settingsOpen ? "active" : ""}`}
              data-tooltip="Ajustes"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings size={19} strokeWidth={1.7} />
            </button>
          </div>
        </aside>

        {page === "Mods" ? (
          <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex" }}>
            <ModsPage
              version={version}
              loader={selectedLoader}
              instances={instances}
              onBack={() => setPage("Home")}
              onToast={msg => showToast(msg)}
              onInstancesUpdated={() => {
                bootCache.instances = null;
                refreshPlaytimeAndInstances();
                refreshFolderIcons();
              }}
            />
          </div>
        ) : (
          <>
            {page === "Instancias" && instanceBrowser && (
              <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex" }}>
                <InstanceContentBrowser
                  instance={instanceBrowser.instance}
                  customIcon={customIcons[instanceBrowser.instance.id] ?? null}
                  initialKind={instanceBrowser.initialKind}
                  installedItems={dedupeInstalled(instanceBrowser.installedItems)}
                  onInstalled={newItem => {
                    try {
                      const map = dedupeInstalledMap(JSON.parse(localStorage.getItem("noxen-instance-content") || "{}"));
                      const list = map[instanceBrowser.instance.id] ?? [];
                      map[instanceBrowser.instance.id] = upsertInstalledItem(list, newItem);
                      localStorage.setItem("noxen-instance-content", JSON.stringify(dedupeInstalledMap(map)));
                    } catch {
                      // Ignora fallo de storage
                    }
                    setInstanceBrowser(prev =>
                      prev ? { ...prev, installedItems: upsertInstalledItem(prev.installedItems, newItem) } : prev
                    );
                    window.dispatchEvent(new CustomEvent("noxen-content-updated"));
                  }}
                  onBack={() => setInstanceBrowser(null)}
                  onToast={msg => showToast(msg)}
                />
              </div>
            )}

            <div
              className="sk-center-frame"
              style={page === "Instancias" && instanceBrowser ? { display: "none" } : undefined}
            >
              <main className="sk-center">
                {page === "Home" && (
                  <HomePage
                    username={username}
                    instances={instances}
                    playtimeStats={playtimeStats}
                    onNavigate={target => {
                      if (target === "Ajustes") setSettingsOpen(true);
                      else if (target === "Instancias") openLibraryRoot();
                      else setPage(target);
                    }}
                    onOpenInstance={handleQuickInstanceClick}
                  />
                )}

                {page === "Skins" && (
                  <SkinsPage
                    instances={instances}
                    initialTab={skinsInitialTab}
                    onToast={msg => showToast(msg)}
                  />
                )}

                {page === "Instancias" && (
                  <InstancesPage
                    selectedName={instance}
                    requestedInstanceId={requestedInstanceId}
                    requestedInstanceNonce={requestedInstanceNonce}
                    requestedLibraryNonce={requestedLibraryNonce}
                    requestedCreateNonce={requestedCreateNonce}
                    onSelect={(name, selectedVersion, loader) => {
                      setInstance(name);
                      setVersion(`${loader} ${selectedVersion}`);
                      setSelectedLoader(loader);
                    }}
                    onPlayInstance={handlePlayInstance}
                    onCloseInstance={handleCloseInstance}
                    onToast={msg => showToast(msg)}
                    launchingId={launchingId}
                    launchStatus={launchStatus}
                    onInstancesChange={list => setInstances(list)}
                    onOpenContentBrowser={(inst, initialKind, installedItems) =>
                      setInstanceBrowser({ instance: inst, initialKind, installedItems })
                    }
                  />
                )}
                {page === "Amigos" && (
                  <FriendsPage
                    instances={instances}
                    refreshNonce={0}
                    onOpenPublish={(inst, existing) => window.dispatchEvent(new CustomEvent("noxen-open-publish", { detail: { inst, existing } }))}
                    onInstancesUpdated={() => { bootCache.instances = null; refreshPlaytimeAndInstances(); refreshFolderIcons(); }}
                    onToast={msg => showToast(msg)}
                  />
                )}
                {page === "Capturas" && (
                  <ScreenshotsPage onToast={msg => showToast(msg)} />
                )}
              </main>
            </div>
            <GlobalPublishHost instances={instances} onToast={msg => showToast(msg)} />
            <GlobalChatHost onInstancesUpdated={() => { bootCache.instances = null; refreshPlaytimeAndInstances(); refreshFolderIcons(); }} onToast={msg => showToast(msg)} />
            <GlobalSharedDetailHost onInstancesUpdated={() => { bootCache.instances = null; refreshPlaytimeAndInstances(); refreshFolderIcons(); }} onToast={msg => showToast(msg)} />
            <SocialNotifier onOpenFriends={() => { setInstanceBrowser(null); setPage("Amigos"); }} />
            <AutoShareSync instances={instances} />
          </>
        )}

        {showRightRail && (
          <aside className="sk-right-rail">
            <div className="sk-news-panel">
              <div className="sk-right-heading">
                <div>
                  <Newspaper size={15} />
                  <span>Noticias</span>
                </div>
                <button
                  className="sk-right-refresh"
                  onClick={() => {
                    void loadMojangNews();
                    showToast("Noticias actualizadas");
                  }}
                  title="Actualizar noticias"
                >
                  <RefreshCw size={13} />
                </button>
              </div>

              <div className="sk-news-list">
                {news.map(item => (
                  <div key={item.id} className="sk-news-item">
                    <div className="sk-news-thumb">
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt={item.title} loading="lazy" />
                      ) : (
                        <span>{item.tag}</span>
                      )}
                    </div>
                    <div className="sk-news-copy">
                      <strong>{item.title}</strong>
                      <span>{item.date}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="sk-hub-card">
              <div className="sk-hub-top">
                <div className="sk-hub-brand">
                  <NoxenLogo size={16} variant="mark" />
                  <span>Noxen Hub</span>
                </div>
                <button
                  className="sk-hub-arrow"
                  onClick={() => { setInstanceBrowser(null); setPage("Mods"); }}
                  title="Explorar herramientas y contenido"
                >
                  <ArrowUpRight size={14} />
                </button>
              </div>
              <p>
                Descubre mods, paquetes de recursos, skins y las últimas noticias de Minecraft, todo
                en un solo lugar.
              </p>
            </div>

            <SocialIconsBar
              onMods={() => setPage("Mods")}
              onToast={msg => showToast(msg)}
            />
          </aside>
        )}
      </div>

      {settingsOpen && (
        <SettingsModal
          username={username}
          onChangeUsername={newName => {
            const st = loadAccountsState();
            saveAccountsState({
              ...st,
              accounts: st.accounts.map(a =>
                a.id === activeAccount.id ? { ...a, username: newName } : a
              )
            });
          }}
          onClose={() => {
            const saved = loadUiSettings();
            setLayoutMode(saved.layoutMode);
            setMusicEnabled(saved.musicEnabled ?? true);
            window.dispatchEvent(new CustomEvent("noxen-settings-updated"));
            setSettingsOpen(false);
          }}
          onToast={msg => {
            setLayoutMode(loadUiSettings().layoutMode);
            showToast(msg, true);
          }}
          onUpdateFound={upd => setAppUpdate(upd)}
        />
      )}

      {quickTip && (
        <div
          className="sk-floating-tooltip"
          style={{ top: quickTip.top, left: quickTip.left }}
        >
          {quickTip.label}
        </div>
      )}

      {uiTip && (
        <div
          className={`sk-global-tooltip ${uiTip.side}${uiTip.wrap ? " wrap" : ""}`}
          style={{ left: uiTip.left, top: uiTip.top }}
        >
          <span className="sk-global-tooltip-arrow" style={{ left: uiTip.arrowX }} />
          {uiTip.text}
        </div>
      )}

      {appUpdate && (
        <UpdateModal update={appUpdate} busy={launchingId !== null || (launchStatus !== null && launchStatus.phase !== "error")} onClose={() => setAppUpdate(null)} />
      )}

      {modNotice && (
        <div className="nx-mod-toast" role="status">
          <div className="nx-mod-toast-main">
            <div className="nx-mod-toast-icon">
              {modNotice.modIcon ? (
                <img src={modNotice.modIcon} alt={modNotice.modName} />
              ) : (
                <Package size={18} color="#a1a1aa" />
              )}
            </div>
            <div className="nx-mod-toast-copy">
              <strong>{modNotice.modName}</strong>
              <span>Instalado en {modNotice.instanceName}</span>
            </div>
            <button className="sk-toast-close" onClick={() => setModNotice(null)}>
              <X size={14} />
            </button>
          </div>

          {modNotice.dependencies.length > 0 && (
            <div className="nx-mod-deps-list">
              <span className="nx-mod-deps-label">
                Dependencias instaladas ({modNotice.dependencies.length})
              </span>
              <div className="nx-mod-deps-chips">
                {modNotice.dependencies.map((dep, idx) => (
                  <div key={`${dep.fileName}-${idx}`} className="nx-mod-dep-chip">
                    {dep.iconUrl ? (
                      <img src={dep.iconUrl} alt={dep.name} />
                    ) : (
                      <Package size={14} className="nx-mod-dep-chip-fallback" color="#a1a1aa" />
                    )}
                    <span>{dep.name}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {toast && (
        <div className="sk-toast" role="status">
          <div className="sk-toast-left">
            <CheckCircle2 size={16} />
            <span>{toast}</span>
          </div>
          <button className="sk-toast-close" onClick={() => setToast(null)}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;