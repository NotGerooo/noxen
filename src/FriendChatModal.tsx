import { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { Check, CheckCheck, Copy, Download, Eye, Image as ImageIcon, Loader2, Package, Send, Trash2, X } from "lucide-react";
import ModalPortal from "./ModalPortal";
import { dedupeInstalledMap } from "./preloadCache";
import { getPresetMeta, loadCustomIcons } from "./instanceIcons";
import { loadUiSettings } from "./settingsStore";
import { getNoxenAuthState } from "./noxenAuth";
import { computeSocialAccentFg, type PublishableInstance } from "./PublishInstanceModal";
import { compressScreenshotToDataUrl, shrinkIconDataUrl } from "./ScreenshotsPage";
import { ModIconStack, openSharedDetail } from "./SharedInstanceDetailModal";
import { listAllScreenshots, socialDeleteMessage, socialInstallSharedInstance, socialListMessages, socialListMyShared, socialMarkMessagesRead, socialPublishInstance, socialSendInstanceMessage, socialSendMessage, socialSendScreenshotMessage, socialSignChatImage, type AllScreenshotItem, type FriendMessage, type SharedInstanceSummary } from "./noxenSocial";

export interface ChatTarget { user_id: string; username: string; display_name: string; avatar_url: string | null; }
interface MyAvatarInfo { id: string; display_name: string; avatar_url: string | null; }
const safeAvatar = (u: string | null | undefined): u is string => typeof u === "string" && u.startsWith("https://");
const safeSigned = (u: string | null | undefined): u is string => typeof u === "string" && (u.startsWith("https://") || u.startsWith("http://127.0.0.1:") || u.startsWith("http://localhost:"));
const safeIcon = (u: string | null | undefined): u is string => typeof u === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(u);
const errMsg = (e: unknown) => { const s = e instanceof Error ? e.message : String(e); return s.includes("msg_type") || s.includes("shared_instance_id") ? "Falta ejecutar supabase/migrations/0005_chats_and_screenshots.sql en Supabase." : s; };
const dayLabel = (iso: string) => { const d = new Date(iso); const now = new Date(); const t = d.toDateString(); if (t === now.toDateString()) return "Hoy"; const y = new Date(now); y.setDate(now.getDate() - 1); if (t === y.toDateString()) return "Ayer"; return d.toLocaleDateString([], { day: "numeric", month: "short" }); };
export function openFriendChat(target: ChatTarget) { window.dispatchEvent(new CustomEvent("noxen-open-chat", { detail: target })); }

function MsgAvatar({ url, name }: { url: string | null | undefined; name: string }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  return <div className="nx-chat-msg-avatar">{safeAvatar(url) && !broken ? <img src={url} alt={name} referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : <span>{(name.trim().charAt(0) || "N").toUpperCase()}</span>}</div>;
}

export function FriendChatPanel({ target, onClose, onInstancesUpdated, onToast }: { target: ChatTarget; onClose?: () => void; onInstancesUpdated?: () => void; onToast: (msg: string) => void }) {
  const [me, setMe] = useState<MyAvatarInfo>({ id: "", display_name: "Yo", avatar_url: null });
  const [msgs, setMsgs] = useState<FriendMessage[]>([]); const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false); const [sending, setSending] = useState(false); const [sendLabel, setSendLabel] = useState("");
  const [err, setErr] = useState<string | null>(null); const [broken, setBroken] = useState(false); const [accentFg, setAccentFg] = useState("#ffffff");
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({}); const [zoomUrl, setZoomUrl] = useState<string | null>(null);
  const [picker, setPicker] = useState<"none" | "shot" | "inst">("none");
  const [shots, setShots] = useState<AllScreenshotItem[]>([]); const [locals, setLocals] = useState<PublishableInstance[]>([]); const [myPubs, setMyPubs] = useState<SharedInstanceSummary[]>([]);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const lastLen = useRef(0); const endRef = useRef<HTMLDivElement | null>(null); const inputRef = useRef<HTMLInputElement | null>(null);

  const loadMsgs = useCallback(async (fid: string, silent: boolean) => {
    if (!silent) setLoading(true);
    try {
      const list = await socialListMessages(fid); setMsgs(list); setErr(null);
      if (list.some(m => m.sender_id === fid && !m.read_at)) { await socialMarkMessagesRead(fid).catch(() => {}); window.dispatchEvent(new CustomEvent("noxen-unread-updated")); }
    } catch (e) { if (!silent) setErr(errMsg(e)); } finally { if (!silent) setLoading(false); }
  }, []);

  useEffect(() => {
    setMsgs([]); setDraft(""); setErr(null); setBroken(false); setPicker("none"); setZoomUrl(null); lastLen.current = 0; setAccentFg(computeSocialAccentFg());
    window.dispatchEvent(new CustomEvent("noxen-active-chat", { detail: target.user_id }));
    void getNoxenAuthState().then(s => { if (s.profile) setMe({ id: s.profile.id, display_name: s.profile.display_name, avatar_url: s.profile.avatar_url }); }).catch(() => {});
    void loadMsgs(target.user_id, false);
    const tm = window.setInterval(() => { void loadMsgs(target.user_id, true); }, 3500);
    const f = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onCfg = () => setAccentFg(computeSocialAccentFg()); window.addEventListener("noxen-settings-updated", onCfg);
    return () => { window.dispatchEvent(new CustomEvent("noxen-active-chat", { detail: null })); window.clearInterval(tm); window.clearTimeout(f); window.removeEventListener("noxen-settings-updated", onCfg); };
  }, [target.user_id, loadMsgs]);

  useEffect(() => {
    for (const m of msgs) {
      if (m.msg_type === "screenshot" && m.attachment_path && !signedUrls[m.attachment_path]) {
        const path = m.attachment_path;
        void socialSignChatImage(path).then(u => { if (safeSigned(u)) setSignedUrls(p => (p[path] ? p : { ...p, [path]: u })); }).catch(() => {});
      }
    }
    if (msgs.length > lastLen.current) endRef.current?.scrollIntoView({ behavior: "smooth" });
    lastLen.current = msgs.length;
  }, [msgs, signedUrls]);

  useEffect(() => {
    if (!zoomUrl) return; const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setZoomUrl(null); } };
    window.addEventListener("keydown", onKey, true); return () => window.removeEventListener("keydown", onKey, true);
  }, [zoomUrl]);

  const openShotPicker = async () => { if (picker === "shot") { setPicker("none"); return; } try { const [s, l] = await Promise.all([listAllScreenshots(), invoke<PublishableInstance[]>("load_instances").catch(() => [])]); setShots(s.slice(0, 18)); setLocals(l); setPicker("shot"); } catch (e) { const m = errMsg(e); setErr(m); onToast(m); } };
  const openInstPicker = async () => { if (picker === "inst") { setPicker("none"); return; } try { const [l, p] = await Promise.all([invoke<PublishableInstance[]>("load_instances"), socialListMyShared().catch(() => [])]); setLocals(l); setMyPubs(p); setPicker("inst"); } catch (e) { const m = errMsg(e); setErr(m); onToast(m); } };
  const handleSend = async () => { const text = draft.trim(); if (!text || sending) return; setSending(true); setSendLabel("Enviando..."); setErr(null); try { const m = await socialSendMessage(target.user_id, text); setMsgs(p => [...p, m]); setDraft(""); } catch (e) { const msg = errMsg(e); setErr(msg); onToast(msg); } finally { setSending(false); setSendLabel(""); } };
  const handleSendShot = async (s: AllScreenshotItem) => { setSending(true); setSendLabel("Subiendo captura..."); setErr(null); try { const url = await compressScreenshotToDataUrl(s.path); const m = await socialSendScreenshotMessage(target.user_id, url, s.name, "Captura"); setMsgs(p => [...p, m]); setPicker("none"); onToast("Captura enviada"); } catch (e) { const msg = errMsg(e); setErr(msg); onToast(msg); } finally { setSending(false); setSendLabel(""); } };
  const handleSendInst = async (inst: PublishableInstance) => {
    setSending(true); setSendLabel(`Preparando ${inst.name}...`); setErr(null);
    try {
      let sm: Record<string, string> = {}; let cm: Record<string, unknown> = {};
      try { sm = JSON.parse(localStorage.getItem("noxen-shared-map") || "{}"); } catch { sm = {}; }
      try { cm = JSON.parse(localStorage.getItem("noxen-instance-content") || "{}"); } catch { cm = {}; }
      const match = myPubs.find(x => x.id === sm[inst.id]) ?? myPubs.find(x => x.name.toLowerCase() === inst.name.toLowerCase() && x.mc_version === inst.version && x.loader === inst.loader);
      let sid = match?.id ?? null;
      const localIcon = loadCustomIcons()[inst.id] ?? null;
      if (!match || match.visibility === "private" || (!match.icon_data_url && Boolean(localIcon))) {
        setSendLabel("Publicando manifiesto...");
        const safeIconOut = await shrinkIconDataUrl(localIcon);
        const pub = await socialPublishInstance({ instanceId: inst.id, visibility: match && match.visibility !== "private" ? match.visibility : "friends", customIconDataUrl: safeIconOut, contentMetadata: cm[inst.id] ?? null, modpackMeta: null, apiKey: loadUiSettings().curseforgeApiKey || null, existingSharedId: sid, followsGlobal: match ? match.follows_global : false });
        sid = pub.item.id; setMyPubs(prev => [pub.item, ...prev.filter(x => x.id !== sid)]);
        try { localStorage.setItem("noxen-shared-map", JSON.stringify({ ...sm, [inst.id]: sid })); } catch { /* ignore */ }
      }
      setSendLabel("Enviando tarjeta...");
      const m = await socialSendInstanceMessage(target.user_id, sid!, `Te comparto ${inst.name}`);
      setMsgs(p => [...p, m]); setPicker("none"); onToast(`Instancia "${inst.name}" enviada`);
    } catch (e) { const msg = errMsg(e); setErr(msg); onToast(msg); } finally { setSending(false); setSendLabel(""); }
  };
  const handleInstallCard = async (it: SharedInstanceSummary) => {
    setInstallingId(it.id);
    try {
      const res = await socialInstallSharedInstance(it.id, null, loadUiSettings().curseforgeApiKey || null);
      if (res.content_metadata?.length) { try { const r = JSON.parse(localStorage.getItem("noxen-instance-content") || "{}"); r[res.instance.id] = res.content_metadata; localStorage.setItem("noxen-instance-content", JSON.stringify(dedupeInstalledMap(r))); window.dispatchEvent(new CustomEvent("noxen-content-updated")); } catch { /* ignore */ } }
      onInstancesUpdated?.(); onToast(res.message);
    } catch (e) { onToast(errMsg(e)); } finally { setInstallingId(null); }
  };
  const handleDel = async (id: string) => { try { await socialDeleteMessage(id); setMsgs(p => p.filter(m => m.id !== id)); } catch (e) { onToast(errMsg(e)); } };
  const customIcons = loadCustomIcons();
  let prevDay = "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, height: "100%", minHeight: 0, ["--nx-social-accent-fg" as string]: accentFg }}>
      <div className="nx-acc-modal-head">
        <div className="nx-soc-row-main"><div className="nx-soc-avatar">{safeAvatar(target.avatar_url) && !broken ? <img src={target.avatar_url} alt={target.display_name} referrerPolicy="no-referrer" onError={() => setBroken(true)} /> : <span>{(target.display_name.trim().charAt(0) || "N").toUpperCase()}</span>}</div><div className="nx-soc-row-meta"><strong>{target.display_name}</strong><span>@{target.username}{sendLabel ? ` · ${sendLabel}` : ""}</span></div></div>
        {onClose && <button type="button" className="nx-auth-icon-btn" onClick={onClose} aria-label="Cerrar chat"><X size={15} /></button>}
      </div>
      {err && <div className="nx-soc-note warn">{err}</div>}
      <div className="nx-chat-list">
        {loading ? <div className="nx-soc-empty"><Loader2 size={18} className="nx-auth-spin" /></div> : msgs.length === 0 ? <div className="nx-soc-empty">Sin mensajes aún. Saluda a @{target.username} o envíale una captura o instancia.</div> : msgs.map(m => {
          const mine = m.sender_id === me.id; const dl = dayLabel(m.created_at); const showDate = dl !== prevDay; prevDay = dl;
          const hhmm = new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const imgUrl = m.attachment_path ? signedUrls[m.attachment_path] : null;
          const inst = m.shared_instance; const preset = getPresetMeta(inst?.icon_preset ?? undefined);
          return (
            <div key={m.id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {showDate && <div className="nx-chat-date-sep">{dl}</div>}
              <div className={`nx-chat-bubble-row ${mine ? "me" : ""}`}>
                {!mine && <MsgAvatar url={target.avatar_url} name={target.display_name} />}
                {mine && <div className="nx-chat-msg-actions"><button type="button" className="nx-chat-del" title="Copiar" onClick={() => { void navigator.clipboard.writeText(m.body); onToast("Mensaje copiado"); }}><Copy size={11} /></button><button type="button" className="nx-chat-del" title="Borrar" onClick={() => void handleDel(m.id)}><Trash2 size={11} /></button></div>}
                {m.msg_type === "instance" ? (
                  inst ? (
                    <div className="nx-chat-inst-card rich">
                      <div className="nx-soc-section-head" style={{ alignItems: "flex-start" }}><div className="nx-soc-inst-top" style={{ flex: 1 }}><div className="nx-soc-avatar" style={!safeIcon(inst.icon_data_url) ? { width: 42, height: 42, background: preset.bg, color: preset.fg } : { width: 42, height: 42 }}>{safeIcon(inst.icon_data_url) ? <img src={inst.icon_data_url} alt={inst.name} /> : <span>{preset.short}</span>}</div><div className="nx-soc-row-meta"><strong>{inst.name}</strong><span>{inst.loader} · MC {inst.mc_version}</span></div></div><span className="nx-chat-meta-inline">{hhmm}{mine && (m.read_at ? <CheckCheck size={12} /> : <Check size={12} />)}</span></div>
                      <div className="nx-soc-section-head"><ModIconStack sharedId={inst.id} totalMods={inst.mods_count} /><button type="button" className="nx-soc-code" style={{ padding: "3px 7px", fontSize: 10.5 }} onClick={() => { void navigator.clipboard.writeText(inst.share_code); onToast(`Código ${inst.share_code} copiado`); }}><Copy size={10} />{inst.share_code}</button></div>
                      <div className="nx-soc-row-actions"><button type="button" className="nx-soc-btn" style={{ height: 30, flex: 1 }} onClick={() => openSharedDetail(inst.id)}><Eye size={13} /><span>Ver contenido</span></button><button type="button" className="nx-soc-btn primary" style={{ height: 30, flex: 1 }} disabled={installingId === inst.id} onClick={() => void handleInstallCard(inst)}>{installingId === inst.id ? <Loader2 size={13} className="nx-auth-spin" /> : <Download size={13} />}<span>Instalar</span></button></div>
                    </div>
                  ) : <div className="nx-chat-bubble nx-chat-bubble-inline"><span>Instancia no disponible (privada o eliminada).</span><span className="nx-chat-meta-inline">{hhmm}</span></div>
                ) : (
                  <div className={`nx-chat-bubble ${m.msg_type === "text" ? "nx-chat-bubble-inline" : ""}`}>
                    {m.msg_type === "screenshot" && (imgUrl ? <img className="nx-chat-img" src={imgUrl} alt={m.attachment_name || "Captura"} onClick={() => setZoomUrl(imgUrl)} /> : <div className="nx-hf-hint" style={{ marginBottom: 4 }}>Cargando captura privada...</div>)}
                    {m.msg_type !== "screenshot" && <span>{m.body}</span>}
                    <span className="nx-chat-meta-inline" style={m.msg_type === "screenshot" ? { marginTop: 2, alignSelf: "flex-end" } : undefined}>{hhmm}{mine && (m.read_at ? <CheckCheck size={12} /> : <Check size={12} />)}</span>
                  </div>
                )}
                {mine && <MsgAvatar url={me.avatar_url} name={me.display_name} />}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      {picker === "shot" && <div className="nx-chat-picker"><span className="nx-acc-label">Enviar captura (privada, máx. 2 MB)</span>{shots.length === 0 ? <span className="nx-hf-hint">No tienes capturas en screenshots/.</span> : <div className="nx-chat-shot-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))" }}>{shots.map(s => { const li = locals.find(x => x.id === s.instance_id); const pr = getPresetMeta(li?.icon_preset); const ci = customIcons[s.instance_id]; return <button key={s.path} type="button" className="nx-chat-shot-thumb" style={{ aspectRatio: "auto", display: "flex", flexDirection: "column", padding: 3, gap: 4, textAlign: "left" }} disabled={sending} title={`${s.instance_name} · ${s.name}`} onClick={() => void handleSendShot(s)}><img src={convertFileSrc(s.path)} alt={s.name} loading="lazy" style={{ aspectRatio: "16 / 10", borderRadius: 6 }} /><div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0, padding: "0 2px 2px" }}><div className="nx-soc-avatar" style={{ width: 16, height: 16, borderRadius: 4, fontSize: 8, background: ci ? undefined : pr.bg, color: ci ? undefined : pr.fg }}>{ci ? <img src={ci} alt="" /> : <span>{pr.short}</span>}</div><span style={{ fontSize: 10, color: "var(--nx-text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.instance_name}</span></div></button>; })}</div>}</div>}
      {picker === "inst" && <div className="nx-chat-picker"><span className="nx-acc-label">Enviar instancia (solo manifiesto máx. 100 KB; si es privada pasa a Solo amigos)</span>{locals.length === 0 ? <span className="nx-hf-hint">No tienes instancias locales.</span> : locals.map(i => { const pr = getPresetMeta(i.icon_preset); const ci = customIcons[i.id]; return <button key={i.id} type="button" className="nx-chat-friend-btn" disabled={sending} onClick={() => void handleSendInst(i)}><div className="nx-soc-avatar" style={!ci ? { width: 30, height: 30, borderRadius: 8, background: pr.bg, color: pr.fg } : { width: 30, height: 30, borderRadius: 8 }}>{ci ? <img src={ci} alt={i.name} /> : <span style={{ fontSize: 10 }}>{pr.short}</span>}</div><div className="nx-soc-row-meta"><strong>{i.name}</strong><span>{i.loader} {i.version}</span></div></button>; })}</div>}
      <div className="nx-chat-foot">
        <button type="button" className="nx-soc-btn" style={{ height: 38, padding: "0 10px" }} title="Enviar captura" disabled={sending} onClick={() => void openShotPicker()}><ImageIcon size={15} /></button>
        <button type="button" className="nx-soc-btn" style={{ height: 38, padding: "0 10px" }} title="Enviar instancia" disabled={sending} onClick={() => void openInstPicker()}><Package size={15} /></button>
        <input ref={inputRef} className="sk-input" maxLength={500} placeholder={`Escribe a @${target.username}...`} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void handleSend(); }} />
        <button type="button" className="nx-soc-btn primary" style={{ height: 38 }} disabled={sending || !draft.trim()} onClick={() => void handleSend()}>{sending ? <Loader2 size={14} className="nx-auth-spin" /> : <Send size={14} />}</button>
      </div>
      {zoomUrl && <ModalPortal><div className="nx-acc-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setZoomUrl(null); }}><img className="nx-shot-lightbox-img" style={{ maxWidth: "92vw", maxHeight: "90vh" }} src={zoomUrl} alt="Captura" /></div></ModalPortal>}
    </div>
  );
}

export function GlobalChatHost({ onInstancesUpdated, onToast }: { onInstancesUpdated?: () => void; onToast: (msg: string) => void }) {
  const [target, setTarget] = useState<ChatTarget | null>(null);
  useEffect(() => { const onOpen = (e: Event) => { const t = (e as CustomEvent<ChatTarget>).detail; if (t?.user_id) setTarget(t); }; window.addEventListener("noxen-open-chat", onOpen); return () => window.removeEventListener("noxen-open-chat", onOpen); }, []);
  useEffect(() => { if (!target) return; const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setTarget(null); }; window.addEventListener("keydown", onKey, true); return () => window.removeEventListener("keydown", onKey, true); }, [target]);
  if (!target) return null;
  return <ModalPortal><div className="nx-acc-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setTarget(null); }}><div className="nx-chat-modal" role="dialog" aria-modal="true"><FriendChatPanel target={target} onClose={() => setTarget(null)} onInstancesUpdated={onInstancesUpdated} onToast={onToast} /></div></div></ModalPortal>;
}
