import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { ExternalLink, Loader2, LogIn, LogOut, RefreshCw, ShieldCheck, WifiOff, X } from "lucide-react";
import NoxenLogo from "./NoxenLogo";
import {
  INITIAL_NOXEN_AUTH,
  type NoxenAuthSnapshot,
  cancelNoxenLogin,
  getNoxenAuthState,
  logoutNoxenAccount,
  refreshNoxenSession,
  startNoxenLogin,
  subscribeNoxenAuth,
} from "./noxenAuth";

function computeAccentFg(): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--nx-accent-rgb").trim();
  const parts = raw.split(",").map(s => Number(s.trim()));
  if (parts.length !== 3 || parts.some(n => Number.isNaN(n))) return "#ffffff";
  const [r, g, b] = parts.map(v => {
    const c = Math.max(0, Math.min(255, v)) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.28 ? "#11131a" : "#ffffff";
}

function isSafeAvatar(url: string | null | undefined): url is string {
  return typeof url === "string" && url.startsWith("https://");
}

export default function NoxenAccountMenu({ onToast }: { onToast: (msg: string) => void }) {
  const [auth, setAuth] = useState<NoxenAuthSnapshot>(INITIAL_NOXEN_AUTH);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [accentFg, setAccentFg] = useState("#ffffff");
  const [pos, setPos] = useState<{ top: number; right: number }>({ top: 48, right: 12 });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);

  const syncPos = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 8, right: Math.max(10, window.innerWidth - r.right) });
  };

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | null = null;
    void getNoxenAuthState().then(s => { if (active) setAuth(s); }).catch(() => {});
    void subscribeNoxenAuth(s => { if (active) { setAuth(s); setAvatarBroken(false); } }).then(fn => {
      if (active) unlisten = fn; else fn();
    }).catch(() => {});
    const syncFg = () => setAccentFg(computeAccentFg());
    syncFg();
    window.addEventListener("noxen-settings-updated", syncFg);
    return () => { active = false; if (unlisten) unlisten(); window.removeEventListener("noxen-settings-updated", syncFg); };
  }, []);

  useEffect(() => {
    if (!open) return;
    syncPos();
    setAccentFg(computeAccentFg());
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onResize = () => syncPos();
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const run = async (fn: () => Promise<NoxenAuthSnapshot>, okMsg?: string) => {
    setBusy(true);
    try { setAuth(await fn()); if (okMsg) onToast(okMsg); }
    catch (err) { onToast(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  const openWebProfile = () => {
    void invoke("open_external_url", { url: "https://noxenlauncher.pages.dev/#cuenta" })
      .catch(() => onToast("No se pudo abrir la pagina de cuenta Noxen"));
    setOpen(false);
  };

  const p = auth.profile;
  const isSigned = auth.status === "authenticated" || auth.status === "offline_saved" || Boolean(p);
  const showImg = isSafeAvatar(p?.avatar_url) && !avatarBroken;
  const statusLabel = auth.status === "authenticated" ? "Sesion activa" : auth.status === "offline_saved" ? "Guardada (sin conexion)" : auth.status === "checking" ? "Verificando..." : auth.loginPending ? "Esperando navegador..." : "Sin sesion";

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`sk-header-btn nx-auth-trigger ${open ? "open" : ""}`}
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={p ? `Cuenta Noxen: ${p.display_name} (@${p.username})` : "Cuenta Noxen"}
      >
        {showImg ? <img className="nx-auth-trigger-avatar" src={p?.avatar_url ?? ""} alt="" referrerPolicy="no-referrer" onError={() => setAvatarBroken(true)} /> : <NoxenLogo size={14} variant="badge" />}
        <span className="nx-auth-trigger-label">{p ? p.username : "Noxen"}</span>
        {auth.status === "offline_saved" && <WifiOff size={12} className="nx-auth-offline-ico" />}
        {auth.loginPending && <Loader2 size={12} className="nx-auth-spin" />}
      </button>
      {open && createPortal(
        <div ref={popRef} className="nx-auth-popover" role="menu" style={{ top: pos.top, right: pos.right, ["--nx-auth-accent-fg" as string]: accentFg }}>
          <div className="nx-auth-pop-head">
            <div className="nx-auth-brand">
              <NoxenLogo size={18} variant="badge" />
              <span>Cuenta Noxen</span>
            </div>
            <button type="button" className="nx-auth-icon-btn" onClick={() => setOpen(false)} aria-label="Cerrar menu"><X size={14} /></button>
          </div>
          {isSigned && p ? (
            <div className="nx-auth-profile-card">
              <div className="nx-auth-avatar-lg">
                {showImg ? <img src={p?.avatar_url ?? ""} alt={p.display_name} referrerPolicy="no-referrer" onError={() => setAvatarBroken(true)} /> : <NoxenLogo size={24} variant="badge" />}
              </div>
              <div className="nx-auth-profile-meta">
                <strong>{p.display_name}</strong>
                <span>@{p.username}</span>
                <small className={`nx-auth-status ${auth.status}`}>
                  {auth.status === "offline_saved" ? <WifiOff size={11} /> : <ShieldCheck size={11} />}
                  {statusLabel}
                </small>
              </div>
            </div>
          ) : (
            <p className="nx-auth-desc">
              Inicia sesion en tu navegador para sincronizar tu perfil Noxen. El modo offline sigue funcionando igual.
            </p>
          )}
          {!auth.configured && <div className="nx-auth-note">Falta configurar la URL y clave publica de Supabase en <code>noxen_auth.rs</code>.</div>}
          {auth.error && <div className="nx-auth-note warn">{auth.error}</div>}
          <div className="nx-auth-actions">
            {!isSigned && !auth.loginPending && (
              <button type="button" className="nx-auth-btn primary" disabled={busy || !auth.configured} onClick={() => void run(startNoxenLogin, "Abriendo navegador para iniciar sesion...")}>
                {busy ? <Loader2 size={14} className="nx-auth-spin" /> : <LogIn size={14} />}
                <span>Iniciar sesion con Google</span>
              </button>
            )}
            {auth.loginPending && (
              <button type="button" className="nx-auth-btn" disabled={busy} onClick={() => void run(cancelNoxenLogin)}>
                <Loader2 size={14} className="nx-auth-spin" />
                <span>Esperando... (Cancelar)</span>
              </button>
            )}
            {isSigned && (
              <>
                <button type="button" className="nx-auth-btn" disabled={busy} onClick={() => void run(refreshNoxenSession, "Sesion actualizada")}>
                  {busy ? <Loader2 size={14} className="nx-auth-spin" /> : <RefreshCw size={14} />}
                  <span>Actualizar perfil</span>
                </button>
                <button type="button" className="nx-auth-btn" onClick={openWebProfile}>
                  <ExternalLink size={14} />
                  <span>Gestionar cuenta en la web</span>
                </button>
                <button type="button" className="nx-auth-btn danger" disabled={busy} onClick={() => { void run(logoutNoxenAccount, "Sesion Noxen cerrada"); setOpen(false); }}>
                  <LogOut size={14} />
                  <span>Cerrar sesion</span>
                </button>
              </>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
