import { useEffect, useRef, useState } from "react";
import { Ban, Loader2, Search, UserPlus, X } from "lucide-react";
import ModalPortal from "./ModalPortal";
import NoxenLogo from "./NoxenLogo";
import { computeSocialAccentFg } from "./PublishInstanceModal";
import { socialBlockUser, socialSearchUser, socialSendFriendRequest, socialUnblockUser, type SocialUserCard } from "./noxenSocial";

const safeAvatar = (u: string | null | undefined): u is string => typeof u === "string" && u.startsWith("https://");
const errMsg = (e: unknown) => e instanceof Error ? e.message : String(e);

interface AddFriendModalProps { open: boolean; onClose: () => void; onChanged: () => Promise<void> | void; onOpenProfile: (userId: string) => void; onToast: (msg: string) => void; }

export default function AddFriendModal({ open, onClose, onChanged, onOpenProfile, onToast }: AddFriendModalProps) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [done, setDone] = useState(false);
  const [res, setRes] = useState<SocialUserCard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState(false);
  const [accentFg, setAccentFg] = useState("#ffffff");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery(""); setDone(false); setRes(null); setErr(null); setBroken(false); setAccentFg(computeSocialAccentFg());
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onCfg = () => setAccentFg(computeSocialAccentFg());
    window.addEventListener("keydown", onKey, true); window.addEventListener("noxen-settings-updated", onCfg);
    return () => { window.clearTimeout(t); window.removeEventListener("keydown", onKey, true); window.removeEventListener("noxen-settings-updated", onCfg); };
  }, [open, onClose]);

  if (!open) return null;
  const doSearch = async () => {
    setSearching(true); setErr(null); setDone(false); setRes(null); setBroken(false);
    try { setRes(await socialSearchUser(query.trim())); setDone(true); }
    catch (e) { setErr(errMsg(e)); } finally { setSearching(false); }
  };
  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true); setErr(null);
    try { await fn(); onToast(ok); await onChanged(); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <ModalPortal>
      <div className="nx-acc-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="nx-acc-modal" role="dialog" aria-modal="true" aria-label="Añadir amigo" style={{ ["--nx-social-accent-fg" as string]: accentFg, ["--nx-auth-accent-fg" as string]: accentFg }}>
          <div className="nx-acc-modal-head">
            <div className="nx-auth-brand"><NoxenLogo size={18} variant="badge" /><span>Añadir amigo</span></div>
            <button type="button" className="nx-auth-icon-btn" onClick={onClose} aria-label="Cerrar"><X size={15} /></button>
          </div>
          <p className="nx-auth-desc">Busca por nombre de usuario exacto (3 a 20 caracteres). Los usuarios que te bloquearon no aparecen.</p>
          <div className="nx-soc-search-bar">
            <input ref={inputRef} className="sk-input" maxLength={20} placeholder="Ej. amigo_test" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && query.trim().length >= 3) void doSearch(); }} />
            <button type="button" className="nx-soc-btn primary" disabled={searching || query.trim().length < 3} onClick={() => void doSearch()}>{searching ? <Loader2 size={14} className="nx-auth-spin" /> : <Search size={14} />}<span>Buscar</span></button>
          </div>
          {err && <div className="nx-soc-note warn">{err}</div>}
          {done && !res && <div className="nx-soc-note">No se encontró ese usuario exacto.</div>}
          {res && (
            <div className="nx-soc-row">
              <div className="nx-soc-row-main">
                <div className="nx-soc-avatar">{safeAvatar(res.avatar_url) && !broken ? <img src={res.avatar_url} alt={res.display_name} referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : <span>{(res.display_name.trim().charAt(0) || "N").toUpperCase()}</span>}</div>
                <div className="nx-soc-row-meta"><strong>{res.display_name}</strong><span>@{res.username}{res.mc_username ? ` · MC: ${res.mc_username}` : ""}</span></div>
              </div>
              <div className="nx-soc-row-actions">
                {res.relation === "self" ? <span className="nx-soc-badge">Tú</span> : res.relation === "blocked_by_me" ? <button type="button" className="nx-soc-btn" disabled={busy} onClick={() => void run(async () => { await socialUnblockUser(res.id); setRes(null); }, "Usuario desbloqueado")}>Desbloquear</button> : res.relation === "friend" ? <button type="button" className="nx-soc-btn primary" onClick={() => { onOpenProfile(res.id); onClose(); }}>Ver perfil</button> : res.relation === "pending_out" ? <span className="nx-soc-badge">Solicitud enviada</span> : res.relation === "pending_in" ? <span className="nx-soc-badge">Te envió solicitud</span> : <button type="button" className="nx-soc-btn primary" disabled={busy} onClick={() => void run(async () => { await socialSendFriendRequest(res.id); setRes({ ...res, relation: "pending_out" }); }, "Solicitud enviada")}><UserPlus size={13} />Enviar solicitud</button>}
                {res.relation !== "self" && res.relation !== "blocked_by_me" && <button type="button" className="nx-soc-btn danger" disabled={busy} onClick={() => void run(async () => { await socialBlockUser(res.id); setRes(null); }, "Usuario bloqueado")}><Ban size={13} />Bloquear</button>}
              </div>
            </div>
          )}
          <div className="nx-soc-section-head" style={{ justifyContent: "flex-end" }}><button type="button" className="nx-soc-btn" onClick={onClose}>Cerrar</button></div>
        </div>
      </div>
    </ModalPortal>
  );
}
