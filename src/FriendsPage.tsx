import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, Ban, Check, Copy, Download, ExternalLink, Globe, KeyRound, Loader2, Lock, LogIn, Eye, MessageSquare, Plus, RefreshCw, Search, Share2, Trash2, UserCheck, UserMinus, UserPlus, Users, X } from "lucide-react";
import NoxenLogo from "./NoxenLogo";
import { dedupeInstalledMap } from "./preloadCache";
import { loadCustomIcons } from "./instanceIcons";
import { loadUiSettings } from "./settingsStore";
import { INITIAL_NOXEN_AUTH, getNoxenAuthState, startNoxenLogin, subscribeNoxenAuth, type NoxenAuthSnapshot } from "./noxenAuth";
import { computeSocialAccentFg, type PublishableInstance } from "./PublishInstanceModal";
import AddFriendModal from "./AddFriendModal";
import { FriendChatPanel } from "./FriendChatModal";
import { shrinkIconDataUrl } from "./ScreenshotsPage";
import SkSelect from "./SkSelect";
import { ModIconStack, openSharedDetail } from "./SharedInstanceDetailModal";
import {
  socialAcceptFriendRequest, socialBlockUser, socialDeleteFriendship, socialDeleteSharedInstance,
  socialGetFriendProfile, socialGetOverview, socialGetShareSettings, socialGetUnreadCounts, socialInstallSharedInstance, socialListMyShared,
  socialLookupByCode, socialSetGlobalVisibility, socialSyncAllInstances, socialUnblockUser, socialUpdateSharedVisibility,
  type FriendProfilePayload, type ShareVisibility, type SharedInstanceSummary, type SocialOverview
} from "./noxenSocial";

interface FriendsPageProps {
  instances: PublishableInstance[];
  refreshNonce: number;
  onOpenPublish: (inst: PublishableInstance | null, existing: SharedInstanceSummary | null) => void;
  onInstancesUpdated: () => void;
  onToast: (msg: string) => void;
}

const safeAvatar = (u: string | null | undefined): u is string => typeof u === "string" && u.startsWith("https://");
const safeIcon = (u: string | null | undefined): u is string => typeof u === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(u);
const visLabel = (v: ShareVisibility) => v === "public" ? "Pública" : v === "friends" ? "Solo amigos" : "Privada";
const errMsg = (e: unknown) => e instanceof Error ? e.message : String(e);

function UserAvatar({ url, name, large }: { url: string | null | undefined; name: string; large?: boolean }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  return (
    <div className={`nx-soc-avatar ${large ? "lg" : ""}`}>
      {safeAvatar(url) && !broken ? <img src={url} alt={name} referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : <span>{(name.trim().charAt(0) || "N").toUpperCase()}</span>}
    </div>
  );
}

function VisBadge({ visibility }: { visibility: ShareVisibility }) {
  const Icon = visibility === "public" ? Globe : visibility === "friends" ? Users : Lock;
  return <span className={`nx-soc-badge vis-${visibility}`}><Icon size={11} />{visLabel(visibility)}</span>;
}

export default function FriendsPage({ instances, refreshNonce, onOpenPublish, onInstancesUpdated, onToast }: FriendsPageProps) {
  const [auth, setAuth] = useState<NoxenAuthSnapshot>(INITIAL_NOXEN_AUTH);
  const [tab, setTab] = useState<"friends" | "chats" | "code" | "mine">("friends");
  const [chatFriendId, setChatFriendId] = useState<string | null>(null);
  const [chatFilter, setChatFilter] = useState("");
  const [overview, setOverview] = useState<SocialOverview>({ friends: [], requests: [], blocks: [] });
  const [myShared, setMyShared] = useState<SharedInstanceSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [accentFg, setAccentFg] = useState("#ffffff");
  const [addOpen, setAddOpen] = useState(false);
  const [globalVis, setGlobalVis] = useState<ShareVisibility>("private");
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncErrors, setSyncErrors] = useState<string[]>([]);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [codeText, setCodeText] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeDone, setCodeDone] = useState(false);
  const [codeRes, setCodeRes] = useState<SharedInstanceSummary | null>(null);
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [profile, setProfile] = useState<FriendProfilePayload | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const [manualLinks, setManualLinks] = useState<{ name: string; file_name: string; url: string }[]>([]);

  useEffect(() => {
    let active = true; let unsub: (() => void) | null = null;
    void getNoxenAuthState().then(s => { if (active) setAuth(s); }).catch(() => {});
    void subscribeNoxenAuth(s => { if (active) setAuth(s); }).then(fn => { if (active) unsub = fn; else fn(); }).catch(() => {});
    const syncFg = () => setAccentFg(computeSocialAccentFg()); syncFg();
    window.addEventListener("noxen-settings-updated", syncFg);
    return () => { active = false; if (unsub) unsub(); window.removeEventListener("noxen-settings-updated", syncFg); };
  }, []);

  const canUse = auth.status === "authenticated" && Boolean(auth.profile);

  const loadAll = useCallback(async () => {
    if (!canUse) return;
    setLoading(true);
    try {
      const [ov, mine, gvis, uc] = await Promise.all([socialGetOverview(), socialListMyShared(), socialGetShareSettings(), socialGetUnreadCounts().catch(() => [])]);
      setOverview(ov); setMyShared(mine); setGlobalVis(gvis);
      const m: Record<string, number> = {}; for (const x of uc) m[x.sender_id] = x.unread_count; setUnread(m);
    } catch (e) { onToast(errMsg(e)); }
    finally { setLoading(false); }
  }, [canUse, onToast]);

  useEffect(() => {
    if (!canUse) return;
    void loadAll();
    const onUpd = () => { void loadAll(); };
    window.addEventListener("noxen-social-updated", onUpd);
    window.addEventListener("noxen-unread-updated", onUpd);
    return () => { window.removeEventListener("noxen-social-updated", onUpd); window.removeEventListener("noxen-unread-updated", onUpd); };
  }, [canUse, refreshNonce, loadAll]);

  const copyText = async (txt: string) => {
    try { await navigator.clipboard.writeText(txt); onToast(`Código ${txt} copiado`); }
    catch { onToast("No se pudo copiar el código"); }
  };

  const runAction = async (key: string, fn: () => Promise<void>, okMsg?: string) => {
    setBusyId(key);
    try { await fn(); if (okMsg) onToast(okMsg); await loadAll(); }
    catch (e) { onToast(errMsg(e)); }
    finally { setBusyId(null); }
  };

  const handleGlobalVis = async (v: ShareVisibility) => {
    setBusyId("gvis");
    try {
      const r = await socialSetGlobalVisibility(v);
      setGlobalVis(r.default_visibility);
      onToast(`Global: ${visLabel(r.default_visibility)} (${r.updated_count} actualizadas)`);
      await loadAll();
    } catch (e) { onToast(errMsg(e)); } finally { setBusyId(null); }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true); setSyncErrors([]);
    try {
      const icons = loadCustomIcons();
      let contentMap: Record<string, unknown> = {};
      let sharedMap: Record<string, string> = {};
      try { contentMap = JSON.parse(localStorage.getItem("noxen-instance-content") || "{}"); } catch { contentMap = {}; }
      try { sharedMap = JSON.parse(localStorage.getItem("noxen-shared-map") || "{}"); } catch { sharedMap = {}; }
      const payload = await Promise.all(instances.map(async i => ({ instance_id: i.id, existing_shared_id: sharedMap[i.id] ?? null, custom_icon_data_url: await shrinkIconDataUrl(icons[i.id]), content_metadata: contentMap[i.id] ?? null })));
      const r = await socialSyncAllInstances(payload, loadUiSettings().curseforgeApiKey || null);
      try { localStorage.setItem("noxen-shared-map", JSON.stringify({ ...sharedMap, ...r.mapping })); localStorage.removeItem("noxen-shared-optout"); } catch { /* ignore */ }
      setSyncErrors(r.errors);
      onToast(`Sincronizadas: ${r.synced} (${r.created} nuevas, ${r.updated} actualizadas)`);
      await loadAll();
    } catch (e) { onToast(errMsg(e)); } finally { setSyncingAll(false); }
  };

  const handleCodeLookup = async () => {
    setCodeBusy(true); setCodeErr(null); setCodeDone(false); setCodeRes(null);
    try { setCodeRes(await socialLookupByCode(codeText.trim())); setCodeDone(true); }
    catch (e) { setCodeErr(errMsg(e)); }
    finally { setCodeBusy(false); }
  };

  const openProfile = async (userId: string) => {
    setBusyId(`prof-${userId}`);
    try { setProfile(await socialGetFriendProfile(userId)); }
    catch (e) { onToast(errMsg(e)); }
    finally { setBusyId(null); }
  };

  const handleInstall = async (item: SharedInstanceSummary) => {
    setInstallingId(item.id); setManualLinks([]);
    try {
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      const res = await socialInstallSharedInstance(item.id, null, cfKey);
      if (res.content_metadata && res.content_metadata.length > 0) {
        try {
          const raw = JSON.parse(localStorage.getItem("noxen-instance-content") || "{}");
          raw[res.instance.id] = res.content_metadata;
          localStorage.setItem("noxen-instance-content", JSON.stringify(dedupeInstalledMap(raw)));
          window.dispatchEvent(new CustomEvent("noxen-content-updated"));
        } catch { /* ignore storage error */ }
      }
      if (res.manual_downloads.length > 0) setManualLinks(res.manual_downloads);
      onInstancesUpdated(); onToast(res.message);
    } catch (e) { onToast(errMsg(e)); }
    finally { setInstallingId(null); }
  };

  const incoming = overview.requests.filter(r => r.direction === "incoming");
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0);
  const activeChatFriend = overview.friends.find(f => f.user_id === chatFriendId) ?? overview.friends[0] ?? null;
  const outgoing = overview.requests.filter(r => r.direction === "outgoing");

  const renderSharedCard = (item: SharedInstanceSummary, mine: boolean) => (
    <div key={item.id} className="nx-soc-inst-card">
      <div className="nx-soc-inst-top">
        <div className="nx-soc-avatar">{safeIcon(item.icon_data_url) ? <img src={item.icon_data_url} alt={item.name} /> : <NoxenLogo size={20} variant="badge" />}</div>
        <div className="nx-soc-row-meta">
          <strong>{item.name}</strong>
          <span>{item.loader} {item.mc_version} · {item.mods_count} mods</span>
        </div>
      </div>
      <ModIconStack sharedId={item.id} totalMods={item.mods_count} />
      <div className="nx-soc-badges">
        <VisBadge visibility={item.visibility} />
        {item.owner && <span className="nx-soc-badge">@{item.owner.username}</span>}
        <button type="button" className="nx-soc-code" onClick={() => void copyText(item.share_code)} title="Copiar código"><Copy size={11} />{item.share_code}</button>
      </div>
      {mine ? (
        <div className="nx-soc-row-actions">
          <span className="nx-soc-badge">{item.follows_global ? "Global" : "Excepción"}</span>
          <SkSelect size="sm" minWidth={155} value={item.follows_global ? "global" : item.visibility} disabled={busyId === item.id} onChange={val => void runAction(item.id, async () => { if (val === "global") await socialUpdateSharedVisibility(item.id, globalVis, true); else await socialUpdateSharedVisibility(item.id, val as ShareVisibility, false); }, val === "global" ? "Ahora sigue el ajuste global" : "Excepción aplicada")} options={[{ value: "global", label: `Global (${visLabel(globalVis)})` }, { value: "private", label: "Solo esta: Privada" }, { value: "friends", label: "Solo esta: Solo amigos" }, { value: "public", label: "Solo esta: Pública" }]} />
          <button type="button" className="nx-soc-btn" onClick={() => openSharedDetail(item.id)} title="Ver contenido"><Eye size={13} /></button>
          <button type="button" className="nx-soc-btn" onClick={() => onOpenPublish(instances.find(i => i.name === item.name && i.version === item.mc_version && i.loader === item.loader) ?? null, item)}><RefreshCw size={13} />Actualizar</button>
          {confirmDelId === item.id ? (
            <><button type="button" className="nx-soc-btn danger" disabled={busyId === item.id} onClick={() => void runAction(item.id, async () => { await socialDeleteSharedInstance(item.id); try { const sm = JSON.parse(localStorage.getItem("noxen-shared-map") || "{}") as Record<string, string>; const oo = new Set<string>(JSON.parse(localStorage.getItem("noxen-shared-optout") || "[]")); for (const [lid, sid] of Object.entries(sm)) { if (sid === item.id) { delete sm[lid]; oo.add(lid); } } localStorage.setItem("noxen-shared-map", JSON.stringify(sm)); localStorage.setItem("noxen-shared-optout", JSON.stringify(Array.from(oo))); } catch { /* ignore */ } setConfirmDelId(null); }, "Publicación eliminada")}><Check size={13} />Confirmar</button><button type="button" className="nx-soc-btn" onClick={() => setConfirmDelId(null)}><X size={13} /></button></>
          ) : <button type="button" className="nx-soc-btn danger" onClick={() => setConfirmDelId(item.id)} title="Eliminar publicación"><Trash2 size={13} /></button>}
        </div>
      ) : (
        <div className="nx-soc-row-actions">
          <button type="button" className="nx-soc-btn" style={{ flex: 1 }} onClick={() => openSharedDetail(item.id)}><Eye size={13} /><span>Ver contenido</span></button>
          <button type="button" className="nx-soc-btn primary" style={{ flex: 1 }} disabled={installingId === item.id} onClick={() => void handleInstall(item)}>{installingId === item.id ? <Loader2 size={14} className="nx-auth-spin" /> : <Download size={14} />}<span>{installingId === item.id ? "Instalando..." : "Instalar"}</span></button>
        </div>
      )}
    </div>
  );

  return (
    <div className="nx-soc-page" style={{ ["--nx-social-accent-fg" as string]: accentFg, ["--nx-auth-accent-fg" as string]: accentFg }}>
      <div className="nx-soc-head">
        <div className="nx-soc-title-wrap">
          <NoxenLogo size={26} variant="badge" />
          <div><h1>Amigos y compartir</h1><p>Comparte solo el manifiesto ligero (sin .jar, configs, mundos ni tokens).</p></div>
        </div>
        {canUse && (
          <div className="nx-soc-head-actions">
            <button type="button" className="nx-soc-btn" disabled={loading} onClick={() => void loadAll()}><RefreshCw size={14} className={loading ? "nx-auth-spin" : ""} /><span>Actualizar</span></button>
            <button type="button" className="nx-soc-btn" onClick={() => setAddOpen(true)}><UserPlus size={14} /><span>Añadir amigo</span></button>
            <button type="button" className="nx-soc-btn primary" onClick={() => onOpenPublish(null, null)}><Share2 size={14} /><span>Publicar</span></button>
          </div>
        )}
      </div>
      {!canUse ? (
        <div className="nx-soc-panel"><div className="nx-soc-empty"><NoxenLogo size={34} variant="badge" /><strong>Inicia sesión con tu cuenta Noxen</strong><span>Para agregar amigos, ver perfiles o compartir instancias con código necesitas sesión activa. El modo offline, crear, importar, exportar y jugar siguen igual.</span><button type="button" className="nx-soc-btn primary" disabled={!auth.configured} onClick={() => void startNoxenLogin().catch(e => onToast(errMsg(e)))}><LogIn size={14} /><span>Iniciar sesión con Google</span></button></div></div>
      ) : profile ? (
        <div className="nx-soc-panel">
          <div className="nx-soc-section-head"><button type="button" className="nx-soc-btn" onClick={() => setProfile(null)}><ArrowLeft size={14} /><span>Volver</span></button></div>
          <div className="nx-soc-row">
            <div className="nx-soc-row-main"><UserAvatar url={profile.profile.avatar_url} name={profile.profile.display_name} large /><div className="nx-soc-row-meta"><strong>{profile.profile.display_name}</strong><span>@{profile.profile.username}{profile.profile.mc_username ? ` · MC: ${profile.profile.mc_username}` : ""}</span></div></div>
            <div className="nx-soc-row-actions">
              {profile.profile.is_friend && <><span className="nx-soc-badge vis-friends"><UserCheck size={11} />Amigo</span><button type="button" className="nx-soc-btn primary" onClick={() => { setChatFriendId(profile.profile.id); setProfile(null); setTab("chats"); }}><MessageSquare size={13} />Mensaje</button></>}
              {!profile.profile.is_self && <button type="button" className="nx-soc-btn danger" disabled={busyId === `blk-${profile.profile.id}`} onClick={() => void runAction(`blk-${profile.profile.id}`, async () => { await socialBlockUser(profile.profile.id); setProfile(null); }, "Usuario bloqueado")}><Ban size={13} />Bloquear</button>}
            </div>
          </div>
          <span className="sk-section-label">Instancias visibles ({profile.instances.length})</span>
          {profile.instances.length === 0 ? <div className="nx-soc-empty">Este usuario no tiene instancias visibles para ti.</div> : <div className="nx-soc-grid">{profile.instances.map(it => renderSharedCard(it, false))}</div>}
        </div>
      ) : (
        <>
          <div className="sk-segmented nx-soc-tabs">
            <button type="button" className={tab === "friends" ? "active" : ""} onClick={() => setTab("friends")}><Users size={14} /><span>Amigos ({overview.friends.length}){incoming.length > 0 ? ` · ${incoming.length}` : ""}</span></button>
            <button type="button" className={tab === "chats" ? "active" : ""} onClick={() => setTab("chats")}><MessageSquare size={14} /><span>Chats{totalUnread > 0 ? ` (${totalUnread})` : ""}</span></button>
            <button type="button" className={tab === "code" ? "active" : ""} onClick={() => setTab("code")}><KeyRound size={14} /><span>Código</span></button>
            <button type="button" className={tab === "mine" ? "active" : ""} onClick={() => setTab("mine")}><Share2 size={14} /><span>Mis publicaciones ({myShared.length})</span></button>
          </div>
          {manualLinks.length > 0 && <div className="nx-soc-note">Algunos mods de CurseForge requieren descarga manual:<div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>{manualLinks.map((m, i) => <button key={i} type="button" className="nx-soc-btn" onClick={() => void invoke("open_external_url", { url: m.url }).catch(() => {})}><ExternalLink size={12} />{m.name}</button>)}</div></div>}
          {tab === "friends" && (
            <div className="nx-soc-panel">
              {(incoming.length > 0 || outgoing.length > 0) && (<><span className="sk-section-label">Solicitudes pendientes</span>{incoming.map(r => <div key={r.friendship_id} className="nx-soc-row"><div className="nx-soc-row-main"><UserAvatar url={r.avatar_url} name={r.display_name} /><div className="nx-soc-row-meta"><strong>{r.display_name}</strong><span>@{r.username} · Recibida</span></div></div><div className="nx-soc-row-actions"><button type="button" className="nx-soc-btn primary" disabled={busyId === r.friendship_id} onClick={() => void runAction(r.friendship_id, () => socialAcceptFriendRequest(r.friendship_id), "Solicitud aceptada")}><Check size={13} />Aceptar</button><button type="button" className="nx-soc-btn" disabled={busyId === r.friendship_id} onClick={() => void runAction(r.friendship_id, () => socialDeleteFriendship(r.friendship_id), "Solicitud rechazada")}><X size={13} />Rechazar</button><button type="button" className="nx-soc-btn danger" onClick={() => void runAction(`br-${r.user_id}`, () => socialBlockUser(r.user_id), "Usuario bloqueado")}><Ban size={13} /></button></div></div>)}{outgoing.map(r => <div key={r.friendship_id} className="nx-soc-row"><div className="nx-soc-row-main"><UserAvatar url={r.avatar_url} name={r.display_name} /><div className="nx-soc-row-meta"><strong>{r.display_name}</strong><span>@{r.username} · Enviada</span></div></div><div className="nx-soc-row-actions"><button type="button" className="nx-soc-btn" disabled={busyId === r.friendship_id} onClick={() => void runAction(r.friendship_id, () => socialDeleteFriendship(r.friendship_id), "Solicitud cancelada")}>Cancelar</button></div></div>)}</>)}
              <span className="sk-section-label">Tus amigos ({overview.friends.length})</span>
              {overview.friends.length === 0 ? <div className="nx-soc-empty">Aún no tienes amigos agregados. Pulsa "Añadir amigo" arriba para buscar por usuario exacto.</div> : overview.friends.map(f => <div key={f.friendship_id} className="nx-soc-row"><div className="nx-soc-row-main"><UserAvatar url={f.avatar_url} name={f.display_name} /><div className="nx-soc-row-meta"><strong>{f.display_name}</strong><span>@{f.username} · {f.shared_count} publicaciones visibles</span></div></div><div className="nx-soc-row-actions"><button type="button" className="nx-soc-btn" onClick={() => { setChatFriendId(f.user_id); setTab("chats"); }}><MessageSquare size={13} />Mensaje{(unread[f.user_id] ?? 0) > 0 ? ` (${unread[f.user_id]})` : ""}</button><button type="button" className="nx-soc-btn primary" disabled={busyId === `prof-${f.user_id}`} onClick={() => void openProfile(f.user_id)}>Ver perfil</button><button type="button" className="nx-soc-btn" disabled={busyId === f.friendship_id} onClick={() => void runAction(f.friendship_id, () => socialDeleteFriendship(f.friendship_id), "Amigo eliminado")} title="Eliminar amigo"><UserMinus size={13} /></button><button type="button" className="nx-soc-btn danger" onClick={() => void runAction(`bf-${f.user_id}`, () => socialBlockUser(f.user_id), "Usuario bloqueado")} title="Bloquear"><Ban size={13} /></button></div></div>)}
              {overview.blocks.length > 0 && (<><span className="sk-section-label">Bloqueados ({overview.blocks.length})</span>{overview.blocks.map(b => <div key={b.user_id} className="nx-soc-row"><div className="nx-soc-row-main"><UserAvatar url={b.avatar_url} name={b.display_name} /><div className="nx-soc-row-meta"><strong>{b.display_name}</strong><span>@{b.username}</span></div></div><button type="button" className="nx-soc-btn" disabled={busyId === b.user_id} onClick={() => void runAction(b.user_id, () => socialUnblockUser(b.user_id), "Usuario desbloqueado")}>Desbloquear</button></div>)}</>)}
            </div>
          )}
          {tab === "chats" && (
            overview.friends.length === 0 ? (
              <div className="nx-soc-panel"><div className="nx-soc-empty">Agrega un amigo primero para abrir un chat y enviarle capturas o instancias.</div></div>
            ) : (
              <div className="nx-chats-layout">
                <div className="nx-chats-sidebar">
                  <span className="sk-section-label">Conversaciones ({overview.friends.length})</span>
                  <div style={{ position: "relative" }}><Search size={12} style={{ position: "absolute", left: 9, top: 10, opacity: 0.55 }} /><input className="sk-input" style={{ width: "100%", height: 32, paddingLeft: 27, fontSize: 12 }} placeholder="Filtrar..." value={chatFilter} onChange={e => setChatFilter(e.target.value)} /></div>
                  {overview.friends.filter(f => { const q = chatFilter.trim().toLowerCase(); return !q || f.display_name.toLowerCase().includes(q) || f.username.toLowerCase().includes(q); }).map(f => {
                    const cnt = unread[f.user_id] ?? 0;
                    const active = activeChatFriend?.user_id === f.user_id;
                    return (
                      <button key={f.user_id} type="button" className={`nx-chat-friend-btn ${active ? "active" : ""}`} onClick={() => setChatFriendId(f.user_id)}>
                        <UserAvatar url={f.avatar_url} name={f.display_name} />
                        <div className="nx-soc-row-meta" style={{ flex: 1 }}><strong>{f.display_name}</strong><span>@{f.username}</span></div>
                        {cnt > 0 && <span className="nx-soc-badge vis-public">{cnt > 9 ? "9+" : cnt}</span>}
                      </button>
                    );
                  })}
                </div>
                <div className="nx-chat-panel-inline">
                  {activeChatFriend && <FriendChatPanel target={{ user_id: activeChatFriend.user_id, username: activeChatFriend.username, display_name: activeChatFriend.display_name, avatar_url: activeChatFriend.avatar_url }} onInstancesUpdated={onInstancesUpdated} onToast={onToast} />}
                </div>
              </div>
            )
          )}
          {tab === "code" && (
            <div className="nx-soc-panel">
              <span className="sk-section-label">Instalar por código corto</span>
              <div className="nx-soc-search-bar"><input className="sk-input" style={{ fontFamily: "ui-monospace, Consolas, monospace" }} maxLength={12} placeholder="NOXEN-7K2F9Q" value={codeText} onChange={e => setCodeText(e.target.value.toUpperCase())} onKeyDown={e => { if (e.key === "Enter") void handleCodeLookup(); }} /><button type="button" className="nx-soc-btn primary" disabled={codeBusy || codeText.trim().length < 6} onClick={() => void handleCodeLookup()}>{codeBusy ? <Loader2 size={14} className="nx-auth-spin" /> : <Search size={14} />}<span>Buscar</span></button></div>
              {codeErr && <div className="nx-soc-note warn">{codeErr}</div>}
              {codeDone && !codeRes && <div className="nx-soc-note">No se encontró una instancia visible con ese código. Si es privada o solo para amigos, no tendrás acceso.</div>}
              {codeRes && <div className="nx-soc-grid">{renderSharedCard(codeRes, false)}</div>}
            </div>
          )}
          {tab === "mine" && (
            <div className="nx-soc-panel">
              <span className="sk-section-label">Visibilidad global de tus instancias</span>
              <div className="nx-soc-vis-grid">
                <button type="button" className={`nx-soc-vis-opt ${globalVis === "private" ? "active" : ""}`} disabled={busyId === "gvis"} onClick={() => void handleGlobalVis("private")}><strong><Lock size={13} />Privada</strong><span>Nadie las ve salvo que hagas excepción.</span></button>
                <button type="button" className={`nx-soc-vis-opt ${globalVis === "friends" ? "active" : ""}`} disabled={busyId === "gvis"} onClick={() => void handleGlobalVis("friends")}><strong><Users size={13} />Solo amigos</strong><span>Visible para tus amigos aceptados.</span></button>
                <button type="button" className={`nx-soc-vis-opt ${globalVis === "public" ? "active" : ""}`} disabled={busyId === "gvis"} onClick={() => void handleGlobalVis("public")}><strong><Globe size={13} />Pública</strong><span>Cualquier cuenta Noxen no bloqueada.</span></button>
              </div>
              <div className="nx-soc-section-head" style={{ flexWrap: "wrap" }}><span className="nx-soc-badge">Actual: {visLabel(globalVis)} · Las excepciones individuales se respetan</span><div className="nx-soc-row-actions"><button type="button" className="nx-soc-btn primary" disabled={syncingAll || instances.length === 0} onClick={() => void handleSyncAll()}>{syncingAll ? <Loader2 size={13} className="nx-auth-spin" /> : <RefreshCw size={13} />}<span>{syncingAll ? "Sincronizando..." : "Sincronizar todas"}</span></button><button type="button" className="nx-soc-btn" onClick={() => onOpenPublish(null, null)}><Plus size={13} />Una instancia</button></div></div>
              {syncErrors.length > 0 && <div className="nx-soc-note warn">Algunas instancias no se sincronizaron: {syncErrors.join(" | ")}</div>}
              <span className="sk-section-label">Mis instancias publicadas ({myShared.length})</span>
              {myShared.length === 0 ? <div className="nx-soc-empty">Pulsa "Sincronizar todas" para subir los manifiestos ligeros (máx. 100 KB) con el ajuste global.</div> : <div className="nx-soc-grid">{myShared.map(it => renderSharedCard(it, true))}</div>}
            </div>
          )}
        </>
      )}
      <AddFriendModal open={addOpen} onClose={() => setAddOpen(false)} onChanged={loadAll} onOpenProfile={id => void openProfile(id)} onToast={onToast} />
    </div>
  );
}
