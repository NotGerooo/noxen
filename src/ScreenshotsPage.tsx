import { useCallback, useEffect, useMemo, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { Camera, FolderOpen, Loader2, RefreshCw, Search, Send, X } from "lucide-react";
import ModalPortal from "./ModalPortal";
import SkSelect from "./SkSelect";
import { getPresetMeta, loadCustomIcons } from "./instanceIcons";
import { getNoxenAuthState } from "./noxenAuth";
import { openFriendChat } from "./FriendChatModal";
import { computeSocialAccentFg } from "./PublishInstanceModal";
import { listAllScreenshots, readScreenshotDataUrl, socialGetOverview, socialSendScreenshotMessage, type AllScreenshotItem, type FriendItem } from "./noxenSocial";

interface InstLite { id: string; name: string; version: string; loader: string; icon_preset?: string; }
const errMsg = (e: unknown) => e instanceof Error ? e.message : String(e);
const parentDir = (p: string) => p.replace(/[\\/][^\\/]+$/, "");

export async function shrinkIconDataUrl(src: string | null | undefined): Promise<string | null> {
  if (!src || !/^data:image\/(png|jpeg|webp);base64,/.test(src)) return null;
  if (src.length <= 26_000) return src;
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      for (const dim of [96, 64]) {
        const c = document.createElement("canvas"); c.width = dim; c.height = dim;
        const ctx = c.getContext("2d"); if (!ctx) continue;
        ctx.drawImage(img, 0, 0, dim, dim);
        for (const q of [0.85, 0.72]) {
          const w = c.toDataURL("image/webp", q);
          if (w.startsWith("data:image/webp;base64,") && w.length <= 26_500) { resolve(w); return; }
          const j = c.toDataURL("image/jpeg", q);
          if (j.length <= 26_500) { resolve(j); return; }
        }
      }
      resolve(null);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function compressScreenshotToDataUrl(path: string): Promise<string> {
  const src = await readScreenshotDataUrl(path);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxD = 1600; const scale = Math.min(1, maxD / Math.max(img.width, img.height, 1));
      const w = Math.max(1, Math.round(img.width * scale)); const h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const ctx = c.getContext("2d"); if (!ctx) { reject(new Error("Canvas no disponible.")); return; }
      ctx.drawImage(img, 0, 0, w, h);
      let out = c.toDataURL("image/jpeg", 0.85);
      if (out.length > 2_400_000) out = c.toDataURL("image/jpeg", 0.7);
      resolve(out);
    };
    img.onerror = () => reject(new Error("No se pudo procesar la captura."));
    img.src = src;
  });
}

function InstAvatar({ id, preset, customIcons, size = 24 }: { id: string; preset?: string; customIcons: Record<string, string>; size?: number }) {
  const img = customIcons[id]; const pr = getPresetMeta(preset);
  const rad = Math.max(6, Math.round(size * 0.28));
  return (
    <div className="nx-soc-avatar" style={{ width: size, height: size, borderRadius: rad, background: img ? undefined : pr.bg, color: img ? undefined : pr.fg, fontSize: Math.max(9, Math.round(size * 0.42)) }}>
      {img ? <img src={img} alt="" /> : <span>{pr.short}</span>}
    </div>
  );
}

export default function ScreenshotsPage({ onToast }: { onToast: (msg: string) => void }) {
  const [items, setItems] = useState<AllScreenshotItem[]>([]);
  const [insts, setInsts] = useState<InstLite[]>([]);
  const [customIcons, setCustomIcons] = useState<Record<string, string>>(() => loadCustomIcons());
  const [loading, setLoading] = useState(true);
  const [filterInst, setFilterInst] = useState("all");
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState<AllScreenshotItem | null>(null);
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [showSend, setShowSend] = useState(false);
  const [sendingTo, setSendingTo] = useState<string | null>(null);
  const [accentFg, setAccentFg] = useState("#ffffff");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [shotsRes, instRes] = await Promise.all([listAllScreenshots(), invoke<InstLite[]>("load_instances").catch(() => [])]);
      setItems(shotsRes); setInsts(instRes); setCustomIcons(loadCustomIcons());
    } catch (e) { onToast(errMsg(e)); } finally { setLoading(false); }
  }, [onToast]);

  useEffect(() => {
    void load(); const onCfg = () => setAccentFg(computeSocialAccentFg()); onCfg();
    const onIco = () => setCustomIcons(loadCustomIcons());
    window.addEventListener("noxen-settings-updated", onCfg); window.addEventListener("noxen-icons-updated", onIco);
    return () => { window.removeEventListener("noxen-settings-updated", onCfg); window.removeEventListener("noxen-icons-updated", onIco); };
  }, [load]);

  useEffect(() => {
    if (!preview) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setPreview(null); setShowSend(false); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [preview]);

  const instMap = useMemo(() => { const m = new Map<string, InstLite>(); for (const i of insts) m.set(i.id, i); return m; }, [insts]);
  const instOpts = useMemo(() => {
    const m = new Map<string, string>(); for (const s of items) m.set(s.instance_id, s.instance_name);
    return Array.from(m.entries());
  }, [items]);
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = items.filter(s => (filterInst === "all" || s.instance_id === filterInst) && (!q || s.name.toLowerCase().includes(q) || s.instance_name.toLowerCase().includes(q)));
    const map = new Map<string, { id: string; name: string; latest: number; shots: AllScreenshotItem[] }>();
    for (const s of filtered) {
      const g = map.get(s.instance_id) ?? { id: s.instance_id, name: s.instance_name, latest: 0, shots: [] };
      g.shots.push(s); if (s.modified_secs > g.latest) g.latest = s.modified_secs; map.set(s.instance_id, g);
    }
    return Array.from(map.values()).sort((a, b) => b.latest - a.latest);
  }, [items, filterInst, query]);

  const openSendPicker = async () => {
    const auth = await getNoxenAuthState().catch(() => null);
    if (!auth || auth.status !== "authenticated") { onToast("Inicia sesión con tu cuenta Noxen para enviar capturas."); return; }
    try { setFriends((await socialGetOverview()).friends); setShowSend(v => !v); } catch (e) { onToast(errMsg(e)); }
  };
  const sendToFriend = async (f: FriendItem) => {
    if (!preview) return; setSendingTo(f.user_id);
    try {
      const dataUrl = await compressScreenshotToDataUrl(preview.path);
      await socialSendScreenshotMessage(f.user_id, dataUrl, preview.name, "Captura");
      onToast(`Captura enviada a @${f.username}`); setShowSend(false); setPreview(null);
      openFriendChat({ user_id: f.user_id, username: f.username, display_name: f.display_name, avatar_url: f.avatar_url });
    } catch (e) { onToast(errMsg(e)); } finally { setSendingTo(null); }
  };

  const prevInst = preview ? instMap.get(preview.instance_id) : undefined;
  return (
    <div className="nx-soc-page" style={{ ["--nx-social-accent-fg" as string]: accentFg, ["--nx-auth-accent-fg" as string]: accentFg }}>
      <div className="nx-soc-head">
        <div className="nx-soc-title-wrap"><Camera size={24} /><div><h1>Capturas de pantalla</h1><p>{items.length} capturas en {instOpts.length} {instOpts.length === 1 ? "instancia" : "instancias"}.</p></div></div>
        <button type="button" className="nx-soc-btn" disabled={loading} onClick={() => void load()}><RefreshCw size={14} className={loading ? "nx-auth-spin" : ""} /><span>Actualizar</span></button>
      </div>
      <div className="nx-soc-panel">
        <div className="nx-soc-search-bar">
          <SkSelect minWidth={210} searchable={instOpts.length >= 6} value={filterInst} onChange={setFilterInst} options={[{ value: "all", label: `Todas las instancias (${items.length})` }, ...instOpts.map(([id, name]) => ({ value: id, label: name }))]} />
          <div style={{ position: "relative", flex: 1, minWidth: 180 }}><Search size={14} style={{ position: "absolute", left: 11, top: 12, opacity: 0.55 }} /><input className="sk-input" style={{ width: "100%", height: 38, paddingLeft: 32 }} placeholder="Buscar por nombre o instancia..." value={query} onChange={e => setQuery(e.target.value)} /></div>
        </div>
        {loading ? <div className="nx-soc-empty"><Loader2 size={20} className="nx-auth-spin" /></div> : groups.length === 0 ? <div className="nx-soc-empty">No hay capturas guardadas todavía. Pulsa F2 dentro de Minecraft para tomar una.</div> : (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {groups.map(g => {
              const meta = instMap.get(g.id);
              return (
                <section key={g.id} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div className="nx-soc-section-head" style={{ paddingBottom: 6, borderBottom: "1px solid var(--nx-border)" }}>
                    <div className="nx-soc-row-main"><InstAvatar id={g.id} preset={meta?.icon_preset} customIcons={customIcons} size={30} /><div className="nx-soc-row-meta"><strong>{g.name}</strong><span>{meta ? `${meta.loader} ${meta.version} · ` : ""}{g.shots.length} {g.shots.length === 1 ? "captura" : "capturas"}</span></div></div>
                    <button type="button" className="nx-soc-btn" style={{ height: 30 }} onClick={() => void invoke("open_folder_in_explorer", { path: parentDir(g.shots[0].path) }).catch(e => onToast(errMsg(e)))}><FolderOpen size={13} />Carpeta</button>
                  </div>
                  <div className="nx-shots-grid">{g.shots.map(s => <button key={s.path} type="button" className="nx-shot-card" onClick={() => { setPreview(s); setShowSend(false); }}><img src={convertFileSrc(s.path)} alt={s.name} loading="lazy" decoding="async" /><div className="nx-shot-card-meta" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><InstAvatar id={s.instance_id} preset={meta?.icon_preset} customIcons={customIcons} size={22} /><div style={{ minWidth: 0, display: "flex", flexDirection: "column" }}><strong>{s.name}</strong><span>{s.instance_name}</span></div></div></button>)}</div>
                </section>
              );
            })}
          </div>
        )}
      </div>
      {preview && <ModalPortal><div className="nx-acc-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) { setPreview(null); setShowSend(false); } }}><div className="nx-shot-lightbox" role="dialog" aria-modal="true" style={{ ["--nx-social-accent-fg" as string]: accentFg }}><div className="nx-acc-modal-head"><div className="nx-soc-row-main"><InstAvatar id={preview.instance_id} preset={prevInst?.icon_preset} customIcons={customIcons} size={34} /><div className="nx-soc-row-meta"><strong>{preview.name}</strong><span>{preview.instance_name}{prevInst ? ` · ${prevInst.loader} ${prevInst.version}` : ""}</span></div></div><button type="button" className="nx-auth-icon-btn" onClick={() => { setPreview(null); setShowSend(false); }}><X size={15} /></button></div><img className="nx-shot-lightbox-img" src={convertFileSrc(preview.path)} alt={preview.name} /><div className="nx-soc-section-head" style={{ flexWrap: "wrap" }}><button type="button" className="nx-soc-btn" onClick={() => void invoke("open_folder_in_explorer", { path: parentDir(preview.path) }).catch(e => onToast(errMsg(e)))}><FolderOpen size={14} />Abrir carpeta</button><button type="button" className="nx-soc-btn primary" onClick={() => void openSendPicker()}><Send size={14} />Enviar a un amigo</button></div>{showSend && <div className="nx-chat-picker">{friends.length === 0 ? <span className="nx-hf-hint">Agrega un amigo primero para enviarle capturas.</span> : friends.map(f => <button key={f.user_id} type="button" className="nx-chat-friend-btn" disabled={sendingTo === f.user_id} onClick={() => void sendToFriend(f)}><div className="nx-soc-avatar" style={{ width: 30, height: 30, borderRadius: 8 }}>{(f.display_name.trim().charAt(0) || "N").toUpperCase()}</div><div className="nx-soc-row-meta"><strong>{f.display_name}</strong><span>@{f.username}</span></div>{sendingTo === f.user_id && <Loader2 size={14} className="nx-auth-spin" />}</button>)}</div>}</div></div></ModalPortal>}
    </div>
  );
}
