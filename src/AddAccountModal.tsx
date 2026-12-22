import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Download, ExternalLink, Loader2, LogIn, LogOut, RefreshCw, ShieldCheck, Upload, UserPlus, WifiOff, X } from "lucide-react";
import ModalPortal from "./ModalPortal";
import NoxenLogo from "./NoxenLogo";
import { extractHeadFromSkin } from "./accountsStore";
import { DEFAULT_SKINS, buildFallbackSteveDataUrl } from "./defaultSkins";
import { type NoxenAuthSnapshot, cancelNoxenLogin, logoutNoxenAccount, refreshNoxenSession, startNoxenLogin } from "./noxenAuth";
import { type MsAuthSnapshot, cancelMsLogin, logoutMsAccount, refreshMsSession, startMsLogin } from "./msAuth";
const MS_ICON = <svg width="14" height="14" viewBox="0 0 21 21" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022" /><rect x="11" y="1" width="9" height="9" fill="#7fba00" /><rect x="1" y="11" width="9" height="9" fill="#00a4ef" /><rect x="11" y="11" width="9" height="9" fill="#ffb900" /></svg>;

export interface CreateOfflineAccountInput {
  username: string;
  skinDataUrl: string;
  headDataUrl: string;
  model: "default" | "slim";
}

interface AddAccountModalProps {
  open: boolean;
  initialTab?: "offline" | "noxen" | "microsoft";
  existingUsernames: string[];
  officialSkins: Record<string, string>;
  thumbs3d: Record<string, string>;
  auth: NoxenAuthSnapshot;
  msAuth: MsAuthSnapshot;
  onClose: () => void;
  onCreateOffline: (input: CreateOfflineAccountInput) => Promise<void> | void;
  onAuthAction: (fn: () => Promise<NoxenAuthSnapshot>, okMsg?: string) => Promise<void>;
  onMsAction: (fn: () => Promise<MsAuthSnapshot>, okMsg?: string) => Promise<void>;
  onOpenWebProfile: () => void;
  onToast?: (msg: string) => void;
}

function computeAccentFg(): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--nx-accent-rgb").trim();
  const parts = raw.split(",").map(s => Number(s.trim()));
  if (parts.length !== 3 || parts.some(n => Number.isNaN(n))) return "#ffffff";
  const [r, g, b] = parts.map(v => {
    const c = Math.max(0, Math.min(255, v)) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.28 ? "#11131a" : "#ffffff";
}

function isSafeAvatar(url: string | null | undefined): url is string {
  return typeof url === "string" && url.startsWith("https://");
}

export default function AddAccountModal({
  open, initialTab = "offline", existingUsernames, officialSkins, thumbs3d, auth, msAuth,
  onClose, onCreateOffline, onAuthAction, onMsAction, onOpenWebProfile, onToast,
}: AddAccountModalProps) {
  const [tab, setTab] = useState<"offline" | "noxen" | "microsoft">(initialTab);
  const [username, setUsername] = useState("");
  const [model, setModel] = useState<"default" | "slim">("default");
  const [skinUrl, setSkinUrl] = useState("");
  const [headUrl, setHeadUrl] = useState("");
  const [skinLabel, setSkinLabel] = useState("Steve");
  const [importNick, setImportNick] = useState("");
  const [importing, setImporting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [accentFg, setAccentFg] = useState("#ffffff");
  const nameRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setUsername("");
    setModel("default");
    setImportNick("");
    setFormErr(null);
    setAvatarBroken(false);
    setAccentFg(computeAccentFg());
    const initialSkin = officialSkins.steve || buildFallbackSteveDataUrl();
    setSkinUrl(initialSkin);
    setHeadUrl(initialSkin);
    setSkinLabel("Steve");
    const t = window.setTimeout(() => { if (initialTab === "offline") nameRef.current?.focus(); }, 20);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onCfg = () => setAccentFg(computeAccentFg());
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("noxen-settings-updated", onCfg);
    return () => { window.clearTimeout(t); window.removeEventListener("keydown", onKey, true); window.removeEventListener("noxen-settings-updated", onCfg); };
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || !skinUrl) return;
    let alive = true;
    void extractHeadFromSkin(skinUrl).then(h => { if (alive && h) setHeadUrl(h); }).catch(() => {});
    return () => { alive = false; };
  }, [open, skinUrl]);

  if (!open) return null;

  const handleUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.type !== "image/png" && !file.name.toLowerCase().endsWith(".png")) {
      setFormErr("Selecciona una imagen PNG válida."); return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") { setSkinUrl(reader.result); setSkinLabel(file.name.replace(/\.png$/i, "")); setFormErr(null); }
    };
    reader.readAsDataURL(file);
  };

  const handleImportNick = async () => {
    const nick = importNick.replace(/[^a-zA-Z0-9_]/g, "").trim();
    if (!nick) return;
    setImporting(true); setFormErr(null);
    try {
      const res = await invoke<{ skin_data_url: string; cape_data_url: string | null; slim: boolean }>("fetch_mc_player_skin", { username: nick });
      setSkinUrl(res.skin_data_url);
      setModel(res.slim ? "slim" : "default");
      setSkinLabel(nick);
      if (!username.trim()) setUsername(nick.slice(0, 16));
      setImportNick("");
      onToast?.(`Skin de "${nick}" lista para la cuenta`);
    } catch (err) { setFormErr(String(err)); }
    finally { setImporting(false); }
  };

  const handleSubmit = async () => {
    const clean = username.replace(/[^a-zA-Z0-9_]/g, "").trim();
    if (!clean) { setFormErr("Escribe un nombre de jugador."); nameRef.current?.focus(); return; }
    if (existingUsernames.some(u => u.toLowerCase() === clean.toLowerCase())) {
      setFormErr("Ya existe una cuenta con ese nombre."); nameRef.current?.focus(); return;
    }
    setCreating(true); setFormErr(null);
    try {
      const finalSkin = skinUrl || officialSkins.steve || buildFallbackSteveDataUrl();
      const finalHead = headUrl || await extractHeadFromSkin(finalSkin).catch(() => finalSkin);
      await onCreateOffline({ username: clean, skinDataUrl: finalSkin, headDataUrl: finalHead, model });
      onClose();
    } catch (err) { setFormErr(String(err)); }
    finally { setCreating(false); }
  };

  const p = auth.profile;
  const isSigned = auth.status === "authenticated" || auth.status === "offline_saved" || Boolean(p);
  const showImg = isSafeAvatar(p?.avatar_url) && !avatarBroken;
  const statusLabel = auth.status === "authenticated" ? "Sesión activa" : auth.status === "offline_saved" ? "Guardada (sin conexión)" : auth.status === "checking" ? "Verificando..." : auth.loginPending ? "Esperando navegador..." : "Sin sesión";
  const presetList = DEFAULT_SKINS.filter(def => Boolean(officialSkins[def.id]));

  return (
    <ModalPortal>
      <div className="nx-acc-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="nx-acc-modal" role="dialog" aria-modal="true" aria-label="Añadir cuenta" style={{ ["--nx-auth-accent-fg" as string]: accentFg }}>
          <div className="nx-acc-modal-head">
            <div className="nx-auth-brand"><NoxenLogo size={18} variant="badge" /><span>Añadir cuenta</span></div>
            <button type="button" className="nx-auth-icon-btn" onClick={onClose} aria-label="Cerrar"><X size={15} /></button>
          </div>
          <div className="sk-segmented nx-acc-modal-tabs three">
            <button type="button" className={tab === "offline" ? "active" : ""} onClick={() => setTab("offline")}><UserPlus size={14} /><span>Offline</span></button>
            <button type="button" className={tab === "microsoft" ? "active" : ""} onClick={() => setTab("microsoft")}>{MS_ICON}<span>Microsoft</span></button>
            <button type="button" className={tab === "noxen" ? "active" : ""} onClick={() => setTab("noxen")}><NoxenLogo size={14} variant="badge" /><span>Noxen</span></button>
          </div>
          {tab === "offline" ? (
            <div className="nx-acc-modal-body">
              <div className="nx-acc-preview-row">
                <div className="nx-acc-preview-head">{headUrl ? <img src={headUrl} alt={skinLabel} /> : <NoxenLogo size={24} variant="badge" />}</div>
                <div className="nx-acc-preview-fields">
                  <label className="nx-acc-label" htmlFor="nx-new-acc-name">Nombre de jugador</label>
                  <input id="nx-new-acc-name" ref={nameRef} className="sk-input" maxLength={16} placeholder="Ej. Steve_Pro" value={username} onChange={e => { setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, "")); setFormErr(null); }} onKeyDown={e => { if (e.key === "Enter") void handleSubmit(); }} />
                  <div className="nx-acc-model-row">
                    <span className="nx-acc-label">Skin: {skinLabel}</span>
                    <div className="nx-acc-model-btns">
                      <button type="button" className={`sk-cape-pill ${model === "default" ? "active" : ""}`} onClick={() => setModel("default")}>Clásico</button>
                      <button type="button" className={`sk-cape-pill ${model === "slim" ? "active" : ""}`} onClick={() => setModel("slim")}>Slim</button>
                    </div>
                  </div>
                </div>
              </div>
              <div className="nx-acc-skin-tools">
                <label className="nx-auth-btn nx-acc-upload-lbl">
                  <Upload size={14} /><span>Subir .png</span>
                  <input type="file" accept="image/png" onChange={handleUpload} />
                </label>
                <input className="sk-input" style={{ flex: 1, minWidth: 0, height: 36 }} placeholder="Importar nick..." value={importNick} onChange={e => setImportNick(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void handleImportNick(); }} />
                <button type="button" className="sk-icon-square" style={{ width: 36, height: 36 }} disabled={importing || !importNick.trim()} onClick={() => void handleImportNick()} title="Importar skin por nick">
                  {importing ? <Loader2 size={14} className="nx-auth-spin" /> : <Download size={14} />}
                </button>
              </div>
              {presetList.length > 0 && (
                <div className="nx-acc-presets-grid">
                  {presetList.map(def => {
                    const active = skinUrl === officialSkins[def.id];
                    const thumb = thumbs3d[def.id];
                    return (
                      <button key={def.id} type="button" className={`nx-acc-preset-item ${active ? "active" : ""}`} onClick={() => { setSkinUrl(officialSkins[def.id]); setModel(def.model); setSkinLabel(def.name); }}>
                        {thumb ? <img src={thumb} alt={def.name} /> : <span className="nx-acc-preset-fallback">{def.name.charAt(0)}</span>}
                        <span>{def.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {formErr && <div className="nx-auth-note warn">{formErr}</div>}
              <div className="nx-acc-modal-foot">
                <button type="button" className="nx-auth-btn" onClick={onClose}>Cancelar</button>
                <button type="button" className="nx-auth-btn primary" disabled={creating} onClick={() => void handleSubmit()}>
                  {creating ? <Loader2 size={14} className="nx-auth-spin" /> : <UserPlus size={14} />}
                  <span>Crear cuenta</span>
                </button>
              </div>
            </div>
          ) : tab === "microsoft" ? (
            <div className="nx-acc-modal-body">
              {msAuth.status === "authenticated" && msAuth.ownsGame && msAuth.profile ? (
                <div className="nx-auth-profile-card">
                  <div className="nx-auth-avatar-lg">{MS_ICON}</div>
                  <div className="nx-auth-profile-meta">
                    <strong>{msAuth.profile.username}</strong>
                    <span>UUID: {msAuth.profile.uuid.slice(0, 8)}...{msAuth.profile.uuid.slice(-4)}</span>
                    <small className="nx-auth-status authenticated"><ShieldCheck size={11} />Minecraft Java verificado</small>
                  </div>
                </div>
              ) : (
                <p className="nx-auth-desc">Inicia sesion con tu cuenta Microsoft en el navegador (PKCE + Xbox Live). Los tokens se guardan solo en este PC.</p>
              )}
              {!msAuth.configured && <div className="nx-auth-note">Falta configurar <code>NOXEN_MS_CLIENT_ID</code> con tu Application ID de Azure aprobado en aka.ms/mce-reviewappid.</div>}
              {msAuth.error && <div className="nx-auth-note warn">{msAuth.error}</div>}
              {msAuth.errorCode === "app_not_approved" && (
                <button type="button" className="nx-auth-btn" onClick={() => void invoke("open_external_url", { url: "https://aka.ms/mce-reviewappid" }).catch(() => {})}><ExternalLink size={14} /><span>Abrir formulario aka.ms/mce-reviewappid</span></button>
              )}
              <div className="nx-auth-actions">
                {msAuth.status !== "authenticated" && !msAuth.loginPending && (
                  <button type="button" className="nx-auth-btn primary" disabled={!msAuth.configured} onClick={() => void onMsAction(startMsLogin, "Abriendo navegador para iniciar sesion con Microsoft...")}>{MS_ICON}<span>Iniciar sesion con Microsoft</span></button>
                )}
                {msAuth.loginPending && (
                  <button type="button" className="nx-auth-btn" onClick={() => void onMsAction(cancelMsLogin)}><Loader2 size={14} className="nx-auth-spin" /><span>Esperando Microsoft... (Cancelar)</span></button>
                )}
                {msAuth.status === "authenticated" && (
                  <>
                    <button type="button" className="nx-auth-btn" onClick={() => void onMsAction(refreshMsSession, "Perfil Microsoft actualizado")}><RefreshCw size={14} /><span>Actualizar perfil</span></button>
                    <button type="button" className="nx-auth-btn danger" onClick={() => void onMsAction(logoutMsAccount, "Sesion Microsoft cerrada en este PC")}><LogOut size={14} /><span>Cerrar sesion en este PC</span></button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="nx-acc-modal-body">
              {isSigned && p ? (
                <div className="nx-auth-profile-card">
                  <div className="nx-auth-avatar-lg">{showImg ? <img src={p?.avatar_url ?? ""} alt={p.display_name} referrerPolicy="no-referrer" onError={() => setAvatarBroken(true)} /> : <NoxenLogo size={24} variant="badge" />}</div>
                  <div className="nx-auth-profile-meta">
                    <strong>{p.display_name}</strong><span>@{p.username}</span>
                    <small className={`nx-auth-status ${auth.status}`}>{auth.status === "offline_saved" ? <WifiOff size={11} /> : <ShieldCheck size={11} />}{statusLabel}</small>
                  </div>
                </div>
              ) : (
                <p className="nx-auth-desc">Inicia sesion con tu cuenta Noxen en el navegador. El regreso es automatico y la sesion se guarda en el Administrador de credenciales de Windows.</p>
              )}
              {!auth.configured && <div className="nx-auth-note">Falta configurar la URL y clave publica de Supabase en <code>noxen_auth.rs</code>.</div>}
              {auth.error && <div className="nx-auth-note warn">{auth.error}</div>}
              <div className="nx-auth-actions">
                {!isSigned && !auth.loginPending && (
                  <button type="button" className="nx-auth-btn primary" disabled={!auth.configured} onClick={() => void onAuthAction(startNoxenLogin, "Abriendo navegador para iniciar sesion...")}><LogIn size={14} /><span>Iniciar sesión con Google</span></button>
                )}
                {auth.loginPending && (
                  <button type="button" className="nx-auth-btn" onClick={() => void onAuthAction(cancelNoxenLogin)}><Loader2 size={14} className="nx-auth-spin" /><span>Esperando navegador... (Cancelar)</span></button>
                )}
                {isSigned && (
                  <>
                    <button type="button" className="nx-auth-btn" onClick={() => void onAuthAction(refreshNoxenSession, "Sesión actualizada")}><RefreshCw size={14} /><span>Actualizar perfil</span></button>
                    <button type="button" className="nx-auth-btn" onClick={onOpenWebProfile}><ExternalLink size={14} /><span>Gestionar cuenta en la web</span></button>
                    <button type="button" className="nx-auth-btn danger" onClick={() => void onAuthAction(logoutNoxenAccount, "Sesión Noxen cerrada")}><LogOut size={14} /><span>Cerrar sesión</span></button>
                  </>
                )}
              </div>
              <p className="nx-auth-desc" style={{ fontSize: 11 }}>Tu perfil Noxen guarda solo nombre y UUID informativos cuando vinculas Microsoft.</p>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
