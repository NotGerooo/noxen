import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  IdleAnimation,
  RunningAnimation,
  SkinViewer,
  WalkingAnimation
} from "skinview3d";
import {
  Check,
  Download,
  Edit3,
  LoaderCircle,
  Plus,
  RotateCw,
  ShieldCheck,
  Shirt,
  ExternalLink,
  LogIn,
  LogOut,
  RefreshCw,
  Trash2,
  Upload,
  UserPlus,
  Users,
  WifiOff,
  X
} from "lucide-react";
import {
  AccountsState,
  MinecraftAccount,
  extractHeadFromSkin,
  getActiveAccount,
  loadAccountsState,
  hydrateAccountsFromDisk,
  saveAccountsState,
  syncAccountToDisk
} from "./accountsStore";
import {
  DEFAULT_CAPES,
  DEFAULT_SKINS,
  buildFallbackSteveDataUrl,
  loadOfficialDefaultTextures,
  renderOfficial3DThumbnails
} from "./defaultSkins";
import { removeMicrosoftAccounts, upsertMicrosoftAccount } from "./accountsStore";
import NoxenLogo from "./NoxenLogo";
import ModalPortal from "./ModalPortal";
import AddAccountModal, { type CreateOfflineAccountInput } from "./AddAccountModal";
import { INITIAL_NOXEN_AUTH, type NoxenAuthSnapshot, cancelNoxenLogin, getNoxenAuthState, linkCurrentMicrosoftToNoxen, logoutNoxenAccount, refreshNoxenSession, startNoxenLogin, subscribeNoxenAuth, unlinkNoxenMicrosoft } from "./noxenAuth";
import { INITIAL_MS_AUTH, type MsAuthSnapshot, applyWebSkinToMs, cancelMsLogin, getMsAuthState, refreshMsSession, startMsLogin, subscribeMsAuth } from "./msAuth";
function renderSkinFrontPreview(dataUrl: string, variant: "classic" | "slim"): Promise<string> {
  return new Promise(resolve => {
    const img = new window.Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = 16; c.height = 32;
      const ctx = c.getContext("2d"); if (!ctx) { resolve(dataUrl); return; }
      ctx.imageSmoothingEnabled = false;
      const arm = variant === "slim" ? 3 : 4; const old = img.height < 64;
      ctx.drawImage(img, 8, 8, 8, 8, 4, 0, 8, 8); ctx.drawImage(img, 40, 8, 8, 8, 4, 0, 8, 8);
      ctx.drawImage(img, 20, 20, 8, 12, 4, 8, 8, 12);
      ctx.drawImage(img, 44, 20, arm, 12, 4 - arm, 8, arm, 12);
      ctx.drawImage(img, old ? 44 : 36, old ? 20 : 52, arm, 12, 12, 8, arm, 12);
      ctx.drawImage(img, 4, 20, 4, 12, 4, 20, 4, 12);
      ctx.drawImage(img, old ? 4 : 20, old ? 20 : 52, 4, 12, 8, 20, 4, 12);
      resolve(c.toDataURL("image/png"));
    };
    img.onerror = () => resolve(dataUrl); img.src = dataUrl;
  });
}

interface InstanceSummary {
  id: string;
  name: string;
  version: string;
  loader: string;
}

interface SkinsPageProps {
  instances: InstanceSummary[];
  initialTab?: "skins" | "accounts";
  onToast?: (msg: string) => void;
}

type AnimType = "idle" | "walk" | "run";

export default function SkinsPage({
  instances,
  initialTab = "skins",
  onToast
}: SkinsPageProps) {
  const [subTab, setSubTab] = useState<"skins" | "accounts">(initialTab);
  const [accountsState, setAccountsState] = useState<AccountsState>(loadAccountsState);
  const activeAccount = getActiveAccount(accountsState);
  useEffect(() => {
    const sync = () => setAccountsState(loadAccountsState());
    window.addEventListener("noxen-accounts-updated", sync);
    void hydrateAccountsFromDisk().then(sync);
    return () => window.removeEventListener("noxen-accounts-updated", sync);
  }, []);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<SkinViewer | null>(null);

  const [anim, setAnim] = useState<AnimType>("idle");
  const [autoRotate, setAutoRotate] = useState(true);
  const [backEquip, setBackEquip] = useState<"cape" | "elytra">("cape");

  const [officialSkins, setOfficialSkins] = useState<Record<string, string>>({});
  const [officialCapes, setOfficialCapes] = useState<Record<string, string>>({});
  const [thumbs3d, setThumbs3d] = useState<Record<string, string>>({});
  const [loadingOfficial, setLoadingOfficial] = useState(true);

  const [importNick, setImportNick] = useState("");
  const [importing, setImporting] = useState(false);

  const [noxenAuth, setNoxenAuth] = useState<NoxenAuthSnapshot>(INITIAL_NOXEN_AUTH);
  const [msAuth, setMsAuth] = useState<MsAuthSnapshot>(INITIAL_MS_AUTH);
  const [noxenBusy, setNoxenBusy] = useState(false);
  const [noxenAvatarBroken, setNoxenAvatarBroken] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalTab, setAddModalTab] = useState<"offline" | "noxen" | "microsoft">("offline");
  const [webSkinPreview, setWebSkinPreview] = useState<string | null>(null);
  const [confirmWebSkinOpen, setConfirmWebSkinOpen] = useState(false);
  const [applyingWebSkin, setApplyingWebSkin] = useState(false);
  const [webSkinError, setWebSkinError] = useState<string | null>(null);
  const [noxenAccentFg, setNoxenAccentFg] = useState("#ffffff");
  useEffect(() => {
    let alive = true; let unsub: (() => void) | null = null;
    const calcFg = () => {
      const parts = getComputedStyle(document.documentElement).getPropertyValue("--nx-accent-rgb").trim().split(",").map(s => Number(s.trim()));
      if (parts.length !== 3 || parts.some(n => Number.isNaN(n))) { setNoxenAccentFg("#ffffff"); return; }
      const [r, g, b] = parts.map(v => { const c = Math.max(0, Math.min(255, v)) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
      setNoxenAccentFg(0.2126 * r + 0.7152 * g + 0.0722 * b > 0.28 ? "#11131a" : "#ffffff");
    };
    calcFg();
    let unsubMs: (() => void) | null = null;
    void getNoxenAuthState().then(s => { if (alive) setNoxenAuth(s); }).catch(() => {});
    void getMsAuthState().then(s => { if (alive) setMsAuth(s); }).catch(() => {});
    void subscribeNoxenAuth(s => { if (alive) { setNoxenAuth(s); setNoxenAvatarBroken(false); } }).then(fn => { if (alive) unsub = fn; else fn(); }).catch(() => {});
    void subscribeMsAuth(s => { if (alive) setMsAuth(s); }).then(fn => { if (alive) unsubMs = fn; else fn(); }).catch(() => {});
    window.addEventListener("noxen-settings-updated", calcFg);
    return () => { alive = false; if (unsub) unsub(); if (unsubMs) unsubMs(); window.removeEventListener("noxen-settings-updated", calcFg); };
  }, []);
  useEffect(() => {
    const url = noxenAuth.profile?.mc_skin_url;
    const variant = noxenAuth.profile?.mc_skin_variant === "slim" ? "slim" : "classic";
    if (!url) { setWebSkinPreview(null); return; }
    let alive = true;
    void invoke<string>("fetch_texture_data_url", { url }).then(d => renderSkinFrontPreview(d, variant)).then(p => { if (alive) setWebSkinPreview(p); }).catch(() => { if (alive) setWebSkinPreview(null); });
    return () => { alive = false; };
  }, [noxenAuth.profile?.mc_skin_url, noxenAuth.profile?.mc_skin_variant]);
  useEffect(() => {
    if (!confirmWebSkinOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !applyingWebSkin) setConfirmWebSkinOpen(false); };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [confirmWebSkinOpen, applyingWebSkin]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    let active = true;
    setLoadingOfficial(true);
    loadOfficialDefaultTextures()
      .then(async ({ skins, capes }) => {
        if (!active) return;
        setOfficialSkins(skins);
        setOfficialCapes(capes);

        const fallback = buildFallbackSteveDataUrl();
        if (skins.steve && activeAccount.skinDataUrl === fallback) {
          const head = await extractHeadFromSkin(skins.steve);
          if (active) updateActiveAccount({ skinDataUrl: skins.steve, headDataUrl: head }, true);
        }

        const rendered = await renderOfficial3DThumbnails(skins);
        if (active) setThumbs3d(rendered);
      })
      .finally(() => {
        if (active) setLoadingOfficial(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!activeAccount.skinDataUrl) return;
    extractHeadFromSkin(activeAccount.skinDataUrl).then(head => {
      if (head && head !== activeAccount.headDataUrl) {
        updateActiveAccount({ headDataUrl: head }, false);
      }
    });
  }, [activeAccount.id]);

  useEffect(() => {
    if (subTab !== "skins" || !canvasRef.current) return;
    const viewer = new SkinViewer({
      canvas: canvasRef.current,
      width: 340,
      height: 340,
      pixelRatio: Math.max(2, window.devicePixelRatio || 2),
      zoom: 0.88
    });
    viewer.autoRotate = autoRotate;
    viewer.autoRotateSpeed = 0.55;
    viewerRef.current = viewer;

    return () => {
      viewer.dispose();
      viewerRef.current = null;
    };
  }, [subTab]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    void viewer.loadSkin(activeAccount.skinDataUrl, { model: activeAccount.model });
    if (activeAccount.capeDataUrl) {
      void viewer.loadCape(activeAccount.capeDataUrl, { backEquipment: backEquip });
    } else {
      viewer.resetCape();
    }
  }, [activeAccount.skinDataUrl, activeAccount.model, activeAccount.capeDataUrl, backEquip, subTab]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    viewer.autoRotate = autoRotate;
    if (anim === "idle") viewer.animation = new IdleAnimation();
    else if (anim === "walk") viewer.animation = new WalkingAnimation();
    else viewer.animation = new RunningAnimation();
  }, [anim, autoRotate, subTab]);

  const updateAccounts = (next: AccountsState, syncDisk = true) => {
    setAccountsState(next);
    saveAccountsState(next);
    if (syncDisk) {
      const current = getActiveAccount(next);
      void syncAccountToDisk(current, instances.map(i => i.id));
    }
  };

  const updateActiveAccount = (patch: Partial<MinecraftAccount>, syncDisk = true) => {
    const next: AccountsState = {
      ...accountsState,
      accounts: accountsState.accounts.map(acc =>
        acc.id === activeAccount.id ? { ...acc, ...patch } : acc
      )
    };
    updateAccounts(next, syncDisk);
  };

  const applySkinTexture = async (skinDataUrl: string, model: "default" | "slim", label?: string) => {
    const headDataUrl = await extractHeadFromSkin(skinDataUrl);
    updateActiveAccount({ skinDataUrl, headDataUrl, model });
    if (label) onToast?.(`Skin equipada: ${label}`);
  };

  const handleUploadSkin = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      await applySkinTexture(String(reader.result), activeAccount.model, file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleUploadCape = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      updateActiveAccount({ capeId: "custom", capeDataUrl: String(reader.result) });
      onToast?.(`Capa equipada: ${file.name}`);
    };
    reader.readAsDataURL(file);
  };

  const handleImportByNick = async () => {
    const nick = importNick.trim();
    if (!nick || importing) return;
    setImporting(true);
    try {
      const res = await invoke<{ skin_data_url: string; cape_data_url: string | null; slim: boolean }>(
        "fetch_mc_player_skin",
        { username: nick }
      );
      const headDataUrl = await extractHeadFromSkin(res.skin_data_url);
      updateActiveAccount({
        skinDataUrl: res.skin_data_url,
        headDataUrl,
        model: res.slim ? "slim" : "default",
        capeId: res.cape_data_url ? "imported" : activeAccount.capeId,
        capeDataUrl: res.cape_data_url ?? activeAccount.capeDataUrl
      });
      setImportNick("");
      onToast?.(`Skin de "${nick}" importada`);
    } catch (err) {
      onToast?.(String(err));
    } finally {
      setImporting(false);
    }
  };

  const runNoxenAction = async (fn: () => Promise<NoxenAuthSnapshot>, okMsg?: string) => {
    setNoxenBusy(true);
    try { setNoxenAuth(await fn()); if (okMsg) onToast?.(okMsg); }
    catch (err) { onToast?.(err instanceof Error ? err.message : String(err)); }
    finally { setNoxenBusy(false); }
  };
  const runMsAction = async (fn: () => Promise<MsAuthSnapshot>, okMsg?: string) => {
    setNoxenBusy(true);
    try {
      const snap = await fn(); setMsAuth(snap);
      if (snap.status === "authenticated" && snap.ownsGame && snap.profile) {
        setAccountsState(await upsertMicrosoftAccount(snap.profile, true));
        void getNoxenAuthState().then(setNoxenAuth).catch(() => {});
      } else if (snap.status === "signed_out" && !snap.hasSavedSession) {
        setAccountsState(removeMicrosoftAccounts());
      }
      if (okMsg) onToast?.(okMsg);
    } catch (err) { onToast?.(err instanceof Error ? err.message : String(err)); } finally { setNoxenBusy(false); }
  };
  const handleApplyWebSkin = async () => {
    const url = noxenAuth.profile?.mc_skin_url;
    if (!url || applyingWebSkin) return;
    const variant = noxenAuth.profile?.mc_skin_variant === "slim" ? "slim" : "classic";
    setApplyingWebSkin(true); setWebSkinError(null);
    try {
      const snap = await applyWebSkinToMs(url, variant); setMsAuth(snap);
      if (snap.profile) setAccountsState(await upsertMicrosoftAccount(snap.profile, false));
      setConfirmWebSkinOpen(false); onToast?.("Skin de Noxen Web aplicada a tu cuenta Microsoft");
    } catch (err) { setWebSkinError(err instanceof Error ? err.message : String(err)); } finally { setApplyingWebSkin(false); }
  };
  const openNoxenWeb = () => {
    void invoke("open_external_url", { url: "https://noxenlauncher.pages.dev/#cuenta" }).catch(() => onToast?.("No se pudo abrir la página de cuenta Noxen"));
  };
  const handleCreateOfflineAccount = (input: CreateOfflineAccountInput) => {
    const id = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `acc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const created: MinecraftAccount = { id, username: input.username, type: "offline", skinDataUrl: input.skinDataUrl, headDataUrl: input.headDataUrl, model: input.model, capeId: null, capeDataUrl: null, createdAt: Date.now() };
    setAccountsState(prev => {
      const next: AccountsState = { activeAccountId: created.id, accounts: [...prev.accounts, created] };
      saveAccountsState(next);
      void syncAccountToDisk(created, instances.map(i => i.id));
      return next;
    });
    onToast?.(`Cuenta "${input.username}" creada y activada`);
  };
  const availableCapes = DEFAULT_CAPES.filter(c => !!officialCapes[c.id]);

  return (
    <div className="sk-skins-page" style={{ ["--nx-auth-accent-fg" as string]: noxenAccentFg }}>
      <header className="sk-skins-topbar">
        <div className="sk-skins-title-wrap">
          <h1>{subTab === "skins" ? "Skins" : "Cuentas"}</h1>
          <span className="sk-active-user-pill">
            <img src={activeAccount.headDataUrl || activeAccount.skinDataUrl} alt={activeAccount.username} />
            <span>{activeAccount.username}</span>
          </span>
        </div>

        <div className="sk-skins-top-actions">
          {activeAccount.type === "microsoft" ? (
            <button type="button" className="sk-sync-pill-btn" onClick={() => void runMsAction(refreshMsSession, "Perfil Microsoft actualizado")} title="Cuenta Microsoft oficial verificada">
              <ShieldCheck size={14} /><span>Microsoft Oficial</span>
            </button>
          ) : (
            <button type="button" className="sk-sync-pill-btn" onClick={async () => { await syncAccountToDisk(activeAccount, instances.map(i => i.id)); onToast?.(`Skin y capa de ${activeAccount.username} sincronizadas`); }} title="Motor Universal Offline activo (Vanilla, Fabric, Forge, NeoForge). Clic para sincronizar.">
              <ShieldCheck size={14} /><span>Offline Sync</span>
            </button>
          )}

          <div className="sk-segmented">
            <button
              type="button"
              className={subTab === "skins" ? "active" : ""}
              onClick={() => setSubTab("skins")}
            >
              <Shirt size={14} />
              <span>Skins</span>
            </button>
            <button
              type="button"
              className={subTab === "accounts" ? "active" : ""}
              onClick={() => setSubTab("accounts")}
            >
              <Users size={14} />
              <span>Cuentas ({accountsState.accounts.length})</span>
            </button>
          </div>
        </div>
      </header>

      {subTab === "skins" ? (
        <div className="sk-skins-grid">
          <div className="sk-skin-col">
            <div className="sk-skin-stage">
              <canvas ref={canvasRef} />
              <div className="sk-stage-dock">
                {(
                  [
                    ["idle", "Quieto"],
                    ["walk", "Caminar"],
                    ["run", "Correr"]
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={anim === id ? "active" : ""}
                    onClick={() => setAnim(id)}
                  >
                    {label}
                  </button>
                ))}
                <span className="sk-stage-dock-sep" />
                <button
                  type="button"
                  className={activeAccount.model === "default" ? "active" : ""}
                  onClick={() => updateActiveAccount({ model: "default" })}
                >
                  Clásico
                </button>
                <button
                  type="button"
                  className={activeAccount.model === "slim" ? "active" : ""}
                  onClick={() => updateActiveAccount({ model: "slim" })}
                >
                  Slim
                </button>
                <span className="sk-stage-dock-sep" />
                <button
                  type="button"
                  className={autoRotate ? "active" : ""}
                  onClick={() => setAutoRotate(v => !v)}
                  title="Rotación automática"
                >
                  <RotateCw size={12} />
                </button>
              </div>
            </div>

            <div className="sk-skin-actions-row">
              <label className="sk-upload-btn">
                <Upload size={14} />
                <span>Subir .png</span>
                <input type="file" accept="image/png" onChange={handleUploadSkin} />
              </label>

              <input
                className="sk-input"
                style={{ flex: 1, minWidth: 0, height: 36 }}
                placeholder="Importar nick..."
                value={importNick}
                onChange={e => setImportNick(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") void handleImportByNick();
                }}
              />
              <button
                type="button"
                className="sk-icon-square"
                style={{ width: 36, height: 36 }}
                disabled={importing || !importNick.trim()}
                onClick={() => void handleImportByNick()}
                title="Importar desde Mojang"
              >
                {importing ? <LoaderCircle className="mods-spinner" size={14} /> : <Download size={14} />}
              </button>
            </div>

            <div className="sk-cape-box">
              <div className="sk-cape-head">
                <span>Capa</span>
                {activeAccount.capeDataUrl && (
                  <div style={{ display: "flex", gap: 4 }}>
                    <button
                      type="button"
                      className={`sk-cape-pill ${backEquip === "cape" ? "active" : ""}`}
                      style={{ height: 22, padding: "0 8px", fontSize: 10.5 }}
                      onClick={() => setBackEquip("cape")}
                    >
                      Capa
                    </button>
                    <button
                      type="button"
                      className={`sk-cape-pill ${backEquip === "elytra" ? "active" : ""}`}
                      style={{ height: 22, padding: "0 8px", fontSize: 10.5 }}
                      onClick={() => setBackEquip("elytra")}
                    >
                      Elytra
                    </button>
                  </div>
                )}
              </div>

              <div className="sk-cape-list">
                <button
                  type="button"
                  className={`sk-cape-pill ${!activeAccount.capeDataUrl ? "active" : ""}`}
                  onClick={() => updateActiveAccount({ capeId: null, capeDataUrl: null })}
                >
                  Ninguna
                </button>
                {availableCapes.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    className={`sk-cape-pill ${activeAccount.capeId === c.id ? "active" : ""}`}
                    onClick={() => {
                      updateActiveAccount({ capeId: c.id, capeDataUrl: officialCapes[c.id] });
                      onToast?.(`Capa "${c.name}" equipada`);
                    }}
                  >
                    <span className="sk-cape-dot" style={{ background: c.color }} />
                    <span>{c.name}</span>
                  </button>
                ))}
                <label className="sk-cape-pill" style={{ cursor: "pointer", position: "relative" }}>
                  <Upload size={11} />
                  <span>Subir</span>
                  <input
                    type="file"
                    accept="image/png"
                    onChange={handleUploadCape}
                    style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="sk-presets-panel">
            {noxenAuth.profile?.mc_skin_url && (
              <div className="nx-web-skin-card">
                <div className="nx-web-skin-left">
                  <div className="nx-web-skin-thumb">{webSkinPreview ? <img src={webSkinPreview} alt="Skin web" /> : <Shirt size={18} />}</div>
                  <div className="nx-auth-profile-meta">
                    <strong>Skin lista en Noxen Web</strong>
                    <span>Modelo: {noxenAuth.profile.mc_skin_variant === "slim" ? "Delgado (Slim)" : "Clasico"}</span>
                  </div>
                </div>
                {msAuth.status === "authenticated" && msAuth.ownsGame ? (
                  <button type="button" className="nx-auth-btn primary nx-acc-inline-btn" onClick={() => { setWebSkinError(null); setConfirmWebSkinOpen(true); }}><Upload size={14} /><span>Aplicar a Microsoft</span></button>
                ) : (
                  <button type="button" className="nx-auth-btn nx-acc-inline-btn" onClick={() => { setAddModalTab("microsoft"); setAddModalOpen(true); }}><LogIn size={14} /><span>Conectar Microsoft</span></button>
                )}
              </div>
            )}
            <div className="sk-presets-head">
              <strong>Skins por defecto</strong>
              <span>Clic para equipar</span>
            </div>

            {loadingOfficial && Object.keys(thumbs3d).length === 0 ? (
              <div className="mods-loading" style={{ minHeight: 280 }}>
                <LoaderCircle className="mods-spinner" size={24} />
                <span>Cargando modelos 3D...</span>
              </div>
            ) : Object.keys(thumbs3d).length === 0 ? (
              <div className="nx-empty-library">
                <p>Sin conexión para descargar presets. Puedes subir un .png a la izquierda.</p>
              </div>
            ) : (
              <div className="sk-presets-grid">
                {DEFAULT_SKINS.filter(def => !!officialSkins[def.id]).map(def => {
                  const isActive = activeAccount.skinDataUrl === officialSkins[def.id];
                  const thumb = thumbs3d[def.id];
                  return (
                    <button
                      key={def.id}
                      type="button"
                      className={`sk-preset-tile ${isActive ? "active" : ""}`}
                      onClick={() => void applySkinTexture(officialSkins[def.id], def.model, def.name)}
                    >
                      {thumb ? (
                        <img src={thumb} alt={def.name} />
                      ) : (
                        <LoaderCircle className="mods-spinner" size={18} />
                      )}
                      <span>{def.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {(() => {
            const np = noxenAuth.profile;
            const signed = noxenAuth.status === "authenticated" || noxenAuth.status === "offline_saved" || Boolean(np);
            const hasImg = Boolean(np?.avatar_url && np.avatar_url.startsWith("https://") && !noxenAvatarBroken);
            const st = noxenAuth.status === "authenticated" ? "Sesión activa" : noxenAuth.status === "offline_saved" ? "Guardada (sin conexión)" : noxenAuth.status === "checking" ? "Verificando..." : noxenAuth.loginPending ? "Esperando navegador..." : "Sin sesión";
            return (
              <section className="nx-acc-noxen-card" style={{ ["--nx-auth-accent-fg" as string]: noxenAccentFg }}>
                <div className="nx-acc-noxen-left">
                  <div className="nx-auth-avatar-lg">{hasImg ? <img src={np?.avatar_url ?? ""} alt={np?.display_name ?? "Noxen"} referrerPolicy="no-referrer" onError={() => setNoxenAvatarBroken(true)} /> : <NoxenLogo size={24} variant="badge" />}</div>
                  <div className="nx-auth-profile-meta">
                    <strong>{signed && np ? np.display_name : "Cuenta Noxen"}</strong>
                    <span>{signed && np ? `@${np.username}` : "Inicia sesion en tu navegador con regreso automatico por noxen://"}</span>
                    {signed && np?.mc_username && <small className="nx-acc-tag-official">MC vinculado (informativo): {np.mc_username} <button type="button" className="nx-auth-icon-btn" style={{ width: 18, height: 18 }} disabled={noxenBusy} onClick={() => void runNoxenAction(unlinkNoxenMicrosoft, "Vinculacion quitada de Noxen")} title="Desvincular"><X size={11} /></button></small>}
                    {signed && !np?.mc_uuid && msAuth.status === "authenticated" && msAuth.ownsGame && <button type="button" className="nx-auth-btn nx-acc-inline-btn" style={{ marginTop: 4, height: 26, fontSize: 11 }} disabled={noxenBusy} onClick={() => void runNoxenAction(linkCurrentMicrosoftToNoxen, "Minecraft vinculado a tu perfil Noxen")}>Vincular {msAuth.profile?.username} a Noxen</button>}
                    <small className={`nx-auth-status ${noxenAuth.status}`}>{noxenAuth.status === "offline_saved" ? <WifiOff size={11} /> : <ShieldCheck size={11} />}{st}</small>
                  </div>
                </div>
                <div className="nx-acc-noxen-actions">
                  {!signed && !noxenAuth.loginPending && (<button type="button" className="nx-auth-btn primary nx-acc-inline-btn" disabled={noxenBusy || !noxenAuth.configured} onClick={() => void runNoxenAction(startNoxenLogin, "Abriendo navegador...")}><LogIn size={14} /><span>Iniciar sesión</span></button>)}
                  {noxenAuth.loginPending && (<button type="button" className="nx-auth-btn nx-acc-inline-btn" disabled={noxenBusy} onClick={() => void runNoxenAction(cancelNoxenLogin)}><LoaderCircle className="mods-spinner" size={14} /><span>Cancelar</span></button>)}
                  {signed && (<>
                    <button type="button" className="sk-icon-square" style={{ width: 34, height: 34 }} disabled={noxenBusy} onClick={() => void runNoxenAction(refreshNoxenSession, "Perfil actualizado")} title="Actualizar perfil"><RefreshCw size={14} /></button>
                    <button type="button" className="sk-icon-square" style={{ width: 34, height: 34 }} onClick={openNoxenWeb} title="Gestionar cuenta en la web"><ExternalLink size={14} /></button>
                    <button type="button" className="nx-auth-btn danger nx-acc-inline-btn" disabled={noxenBusy} onClick={() => void runNoxenAction(logoutNoxenAccount, "Sesión Noxen cerrada")}><LogOut size={14} /><span>Cerrar sesión</span></button>
                  </>)}
                </div>
              </section>
            );
          })()}
          {noxenAuth.profile?.mc_uuid && (msAuth.status !== "authenticated" || msAuth.profile?.rawUuid.toLowerCase() !== noxenAuth.profile.mc_uuid.replace(/-/g, "").toLowerCase()) && (
            <div className="nx-acc-ms-banner">
              <div className="nx-auth-profile-meta">
                <strong>Cuenta Microsoft vinculada: {noxenAuth.profile.mc_username || "Minecraft"}</strong>
                <span>En este PC inicia sesion una vez con Microsoft para activarla automaticamente.</span>
              </div>
              {msAuth.loginPending ? (
                <button type="button" className="nx-auth-btn nx-acc-inline-btn" disabled={noxenBusy} onClick={() => void runMsAction(cancelMsLogin)}><LoaderCircle className="mods-spinner" size={14} /><span>Cancelar</span></button>
              ) : (
                <button type="button" className="nx-auth-btn primary nx-acc-inline-btn" disabled={noxenBusy || !msAuth.configured} onClick={() => void runMsAction(startMsLogin, "Abriendo Microsoft en tu navegador...")}><LogIn size={14} /><span>Iniciar con Microsoft</span></button>
              )}
            </div>
          )}
          {msAuth.error && <div className="nx-auth-note warn">{msAuth.error}</div>}
          <div className="sk-acc-create-bar nx-acc-toolbar">
            <div className="nx-acc-toolbar-copy"><UserPlus size={16} color="var(--nx-accent)" /><span>Cuentas de juego ({accountsState.accounts.length})</span></div>
            <div className="nx-acc-toolbar-btns">
              <button type="button" className="nx-auth-btn nx-acc-inline-btn" onClick={() => { setAddModalTab("microsoft"); setAddModalOpen(true); }}><ShieldCheck size={14} /><span>Microsoft</span></button>
              <button type="button" className="nx-auth-btn nx-acc-inline-btn" onClick={() => { setAddModalTab("noxen"); setAddModalOpen(true); }}><NoxenLogo size={14} variant="badge" /><span>Noxen</span></button>
              <button type="button" className="sk-add-btn" onClick={() => { setAddModalTab("offline"); setAddModalOpen(true); }}><Plus size={14} /> Añadir cuenta</button>
            </div>
          </div>
          <AddAccountModal open={addModalOpen} initialTab={addModalTab} existingUsernames={accountsState.accounts.map(a => a.username)} officialSkins={officialSkins} thumbs3d={thumbs3d} auth={noxenAuth} msAuth={msAuth} onClose={() => setAddModalOpen(false)} onCreateOffline={handleCreateOfflineAccount} onAuthAction={runNoxenAction} onMsAction={runMsAction} onOpenWebProfile={openNoxenWeb} onToast={onToast} />
          <div className="sk-acc-list">
            {accountsState.accounts.map(acc => {
              const isCurrent = acc.id === activeAccount.id;
              const isEditing = editingId === acc.id;

              return (
                <div className={`sk-acc-row ${isCurrent ? "active" : ""}`} key={acc.id}>
                  <div className="sk-acc-left">
                    <div className="sk-acc-head">
                      <img src={acc.headDataUrl || acc.skinDataUrl} alt={acc.username} />
                    </div>
                    <div>
                      {isEditing ? (
                        <div className="sk-inline-controls">
                          <input
                            className="sk-input"
                            style={{ height: 30 }}
                            maxLength={16}
                            value={editingName}
                            onChange={e =>
                              setEditingName(e.target.value.replace(/[^a-zA-Z0-9_]/g, ""))
                            }
                          />
                          <button
                            type="button"
                            className="sk-add-btn"
                            style={{ height: 30 }}
                            onClick={() => {
                              const clean = editingName.trim();
                              if (clean) {
                                updateAccounts({
                                  ...accountsState,
                                  accounts: accountsState.accounts.map(a =>
                                    a.id === acc.id ? { ...a, username: clean } : a
                                  )
                                });
                                onToast?.(`Cuenta renombrada a "${clean}"`);
                              }
                              setEditingId(null);
                            }}
                          >
                            <Check size={13} />
                          </button>
                        </div>
                      ) : (
                        <>
                          <strong style={{ fontSize: 13.5, display: "block" }}>{acc.username}</strong>
                          <span style={{ fontSize: 11.5, color: "var(--nx-text-muted)" }}>
                            {acc.type === "microsoft" ? "Microsoft \u00b7 Oficial" : "Offline"} {"\u00b7"} {acc.model === "slim" ? "Slim" : "Clasico"}
                            {acc.capeDataUrl ? " · Capa" : ""}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="sk-inline-controls">
                    {!isCurrent ? (
                      <button
                        type="button"
                        className="sk-add-btn"
                        style={{ height: 32 }}
                        onClick={() => {
                          updateAccounts({ ...accountsState, activeAccountId: acc.id });
                          onToast?.(`Cuenta activa: ${acc.username}`);
                        }}
                      >
                        Usar
                      </button>
                    ) : (
                      <span className="sk-installed-badge" style={{ marginRight: 6 }}>
                        <Check size={13} /> Activa
                      </span>
                    )}
                    <button
                      type="button"
                      className="sk-icon-square"
                      style={{ width: 32, height: 32 }}
                      onClick={() => {
                        updateAccounts({ ...accountsState, activeAccountId: acc.id }, false);
                        setSubTab("skins");
                      }}
                      title="Editar skin"
                    >
                      <Shirt size={14} />
                    </button>
                    {acc.type !== "microsoft" && (<>
                    <button
                      type="button"
                      className="sk-icon-square"
                      style={{ width: 32, height: 32 }}
                      onClick={() => {
                        setEditingId(acc.id);
                        setEditingName(acc.username);
                      }}
                      title="Renombrar"
                    >
                      <Edit3 size={14} />
                    </button>
                    {accountsState.accounts.length > 1 && (
                      <button
                        type="button"
                        className="sk-icon-square"
                        style={{ width: 32, height: 32, color: "#f87171" }}
                        onClick={() => {
                          const rest = accountsState.accounts.filter(a => a.id !== acc.id);
                          const nextActive =
                            acc.id === activeAccount.id ? rest[0].id : activeAccount.id;
                          updateAccounts({ activeAccountId: nextActive, accounts: rest });
                          onToast?.(`Cuenta "${acc.username}" eliminada`);
                        }}
                        title="Eliminar"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    </>)}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {confirmWebSkinOpen && noxenAuth.profile?.mc_skin_url && (
        <ModalPortal>
          <div className="nx-acc-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !applyingWebSkin) setConfirmWebSkinOpen(false); }}>
            <div className="nx-acc-modal" role="dialog" aria-modal="true" aria-label="Confirmar skin oficial" style={{ ["--nx-auth-accent-fg" as string]: noxenAccentFg }}>
              <div className="nx-acc-modal-head">
                <div className="nx-auth-brand"><NoxenLogo size={18} variant="badge" /><span>Aplicar skin a Microsoft</span></div>
                <button type="button" className="nx-auth-icon-btn" disabled={applyingWebSkin} onClick={() => setConfirmWebSkinOpen(false)} aria-label="Cerrar"><X size={15} /></button>
              </div>
              <div className="nx-acc-preview-row">
                <div className="nx-web-skin-thumb">{webSkinPreview ? <img src={webSkinPreview} alt="Vista previa" /> : <Shirt size={20} />}</div>
                <div className="nx-auth-profile-meta">
                  <strong>{msAuth.profile?.username || "Cuenta Microsoft"}</strong>
                  <span>Modelo: {noxenAuth.profile.mc_skin_variant === "slim" ? "Delgado (Slim)" : "Clasico"}</span>
                </div>
              </div>
              <p className="nx-auth-desc">Esta accion subira la skin guardada en Noxen Web a tu cuenta oficial de Minecraft mediante la API de Mojang/Microsoft.</p>
              {webSkinError && <div className="nx-auth-note warn">{webSkinError}</div>}
              <div className="nx-acc-modal-foot">
                <button type="button" className="nx-auth-btn" disabled={applyingWebSkin} onClick={() => setConfirmWebSkinOpen(false)}>Cancelar</button>
                <button type="button" className="nx-auth-btn primary" disabled={applyingWebSkin} onClick={() => void handleApplyWebSkin()}>
                  {applyingWebSkin ? <LoaderCircle className="mods-spinner" size={14} /> : <Check size={14} />}
                  <span>{applyingWebSkin ? "Aplicando..." : "Confirmar y aplicar"}</span>
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}