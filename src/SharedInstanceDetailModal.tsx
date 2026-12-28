import { useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Check, Copy, Download, Globe, Loader2, Lock, Package, Search, ShieldCheck, Users, X } from "lucide-react";
import ModalPortal from "./ModalPortal";
import { getPresetMeta } from "./instanceIcons";
import { dedupeInstalledMap } from "./preloadCache";
import { loadUiSettings } from "./settingsStore";
import { computeSocialAccentFg } from "./PublishInstanceModal";
import { fetchModrinthProjectsLite, getSharedDetailsCached, socialInstallSharedInstance, type ModrinthMetaLite, type SharedInstanceDetails } from "./noxenSocial";

const safeIcon = (u: string | null | undefined): u is string => typeof u === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(u);
const baseName = (p: string) => p.split("/").pop() || p;
const errMsg = (e: unknown) => e instanceof Error ? e.message : String(e);

export function openSharedDetail(sharedId: string) { window.dispatchEvent(new CustomEvent("noxen-open-shared-detail", { detail: sharedId })); }

export function ModIconStack({ sharedId, totalMods }: { sharedId: string; totalMods: number }) {
  const [items, setItems] = useState<{ key: string; icon: string | null; label: string; src: "modrinth" | "curseforge" | "local" }[]>([]);
  useEffect(() => {
    let alive = true;
    void getSharedDetailsCached(sharedId).then(async d => {
      const mods = d.files.filter(f => (f.type || "mod") === "mod").slice(0, 5);
      const mrIds = mods.filter(m => m.source === "modrinth").map(m => m.projectId);
      const meta = mrIds.length ? await fetchModrinthProjectsLite(mrIds) : {};
      if (!alive) return;
      setItems(mods.map(m => ({ key: `${m.source}-${m.fileId}`, icon: m.source === "modrinth" ? (meta[m.projectId]?.icon_url ?? null) : null, label: m.source === "modrinth" ? (meta[m.projectId]?.title || baseName(m.path)) : baseName(m.path), src: m.source })));
    }).catch(() => {});
    return () => { alive = false; };
  }, [sharedId]);
  if (items.length === 0) return totalMods > 0 ? <span className="nx-hf-hint" style={{ fontSize: 11 }}>{totalMods} mods</span> : <span className="nx-hf-hint" style={{ fontSize: 11 }}>Sin mods listados</span>;
  const extra = Math.max(0, totalMods - items.length);
  return (
    <div className="nx-mod-stack" title={`${totalMods} mods en el manifiesto`}>
      {items.map(it => (
        <div key={it.key} className="nx-mod-stack-item" title={it.label}>
          {it.icon ? <img src={it.icon} alt={it.label} loading="lazy" /> : <span>{it.src === "curseforge" ? "CF" : it.src === "local" ? "LC" : it.label.charAt(0).toUpperCase()}</span>}
        </div>
      ))}
      {extra > 0 && <div className="nx-mod-stack-item nx-mod-stack-more">+{extra}</div>}
    </div>
  );
}

export function GlobalSharedDetailHost({ onInstancesUpdated, onToast }: { onInstancesUpdated?: () => void; onToast: (msg: string) => void }) {
  const [sharedId, setSharedId] = useState<string | null>(null);
  const [data, setData] = useState<SharedInstanceDetails | null>(null);
  const [mrMeta, setMrMeta] = useState<Record<string, ModrinthMetaLite>>({});
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "mod" | "resourcepack" | "shader">("all");
  const [installing, setInstalling] = useState(false);
  const [confirmInstall, setConfirmInstall] = useState(false);
  const [installProg, setInstallProg] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [accentFg, setAccentFg] = useState("#ffffff");

  useEffect(() => {
    const onOpen = (e: Event) => { const id = (e as CustomEvent<string>).detail; if (typeof id === "string" && id) setSharedId(id); };
    window.addEventListener("noxen-open-shared-detail", onOpen);
    return () => window.removeEventListener("noxen-open-shared-detail", onOpen);
  }, []);

  useEffect(() => {
    if (!sharedId) return;
    let alive = true; setLoading(true); setErr(null); setData(null); setQuery(""); setKind("all"); setCopied(false); setConfirmInstall(false); setInstallProg(""); setAccentFg(computeSocialAccentFg());
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setSharedId(null); } };
    window.addEventListener("keydown", onKey, true);
    void getSharedDetailsCached(sharedId).then(async d => {
      if (!alive) return; setData(d);
      const mrIds = d.files.filter(f => f.source === "modrinth").map(f => f.projectId);
      if (mrIds.length) { const m = await fetchModrinthProjectsLite(mrIds); if (alive) setMrMeta(m); }
    }).catch(e => { if (alive) setErr(errMsg(e)); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; window.removeEventListener("keydown", onKey, true); };
  }, [sharedId]);

  const files = useMemo(() => {
    if (!data) return []; const q = query.trim().toLowerCase();
    return data.files.filter(f => {
      const t = (f.type || "mod"); if (kind !== "all" && t !== kind) return false;
      const title = f.source === "modrinth" ? (mrMeta[f.projectId]?.title || "") : "";
      return !q || baseName(f.path).toLowerCase().includes(q) || title.toLowerCase().includes(q);
    });
  }, [data, mrMeta, query, kind]);

  if (!sharedId) return null;
  const item = data?.item; const preset = getPresetMeta(item?.icon_preset ?? undefined);
  const VisIcon = item?.visibility === "public" ? Globe : item?.visibility === "friends" ? Users : Lock;
  const localFiles = (data?.files ?? []).filter(f => f.source === "local");
  const fmtMb = (b = 0) => `${(b / 1048576).toFixed(1)} MB`;
  const doInstall = async (confirmed = false) => {
    if (!item) return;
    if (!confirmed && localFiles.length > 0) { setConfirmInstall(true); return; }
    setInstalling(true); setInstallProg("Preparando instalación...");
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<string>("install-progress", ev => { const m = String(ev.payload || "").trim(); if (m) setInstallProg(m); });
      const res = await socialInstallSharedInstance(item.id, null, loadUiSettings().curseforgeApiKey || null);
      if (res.content_metadata?.length) { try { const r = JSON.parse(localStorage.getItem("noxen-instance-content") || "{}"); r[res.instance.id] = res.content_metadata; localStorage.setItem("noxen-instance-content", JSON.stringify(dedupeInstalledMap(r))); window.dispatchEvent(new CustomEvent("noxen-content-updated")); } catch { /* ignore */ } }
      onInstancesUpdated?.(); onToast(res.message); setSharedId(null);
    } catch (e) { onToast(errMsg(e)); } finally { unlisten?.(); setInstallProg(""); setInstalling(false); setConfirmInstall(false); }
  };

  return (
    <ModalPortal><div className="nx-acc-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setSharedId(null); }}>
      <div className="nx-detail-modal" role="dialog" aria-modal="true" style={{ ["--nx-social-accent-fg" as string]: accentFg }}>
        <div className="nx-acc-modal-head">
          <div className="nx-soc-row-main">
            <div className="nx-soc-avatar" style={!safeIcon(item?.icon_data_url) ? { background: preset.bg, color: preset.fg } : undefined}>{safeIcon(item?.icon_data_url) ? <img src={item.icon_data_url} alt={item.name} /> : <span>{preset.short}</span>}</div>
            <div className="nx-soc-row-meta"><strong>{item?.name ?? "Cargando instancia..."}</strong>{item && <span>{item.loader}{data?.loader_version ? ` ${data.loader_version}` : ""} · MC {item.mc_version}{item.owner ? ` · @${item.owner.username}` : ""}</span>}</div>
          </div>
          <button type="button" className="nx-auth-icon-btn" onClick={() => setSharedId(null)} aria-label="Cerrar"><X size={15} /></button>
        </div>
        {loading ? <div className="nx-soc-empty"><Loader2 size={20} className="nx-auth-spin" /><span>Validando manifiesto...</span></div> : err ? <div className="nx-soc-note warn">{err}</div> : data && item && (
          <>
            <div className="nx-soc-badges">
              <span className={`nx-soc-badge vis-${item.visibility}`}><VisIcon size={11} />{item.visibility === "public" ? "Pública" : item.visibility === "friends" ? "Solo amigos" : "Privada"}</span>
              <span className="nx-soc-badge">{data.files.length} archivos · {(data.size_bytes / 1024).toFixed(1)} KB</span>
              <span className="nx-soc-badge"><ShieldCheck size={11} />HTTPS Modrinth/CurseForge</span>
              {localFiles.length > 0 && <span className="nx-soc-badge" style={{ borderColor: "rgba(239,68,68,0.45)", color: "#ef4444" }}>{localFiles.length} locales (Noxen)</span>}
              <button type="button" className="nx-soc-code" onClick={() => { void navigator.clipboard.writeText(item.share_code); setCopied(true); onToast(`Código ${item.share_code} copiado`); window.setTimeout(() => setCopied(false), 1600); }}>{copied ? <Check size={11} /> : <Copy size={11} />}{item.share_code}</button>
            </div>
            <div className="nx-soc-search-bar"><div style={{ position: "relative", flex: 1, minWidth: 160 }}><Search size={14} style={{ position: "absolute", left: 10, top: 11, opacity: 0.55 }} /><input className="sk-input" style={{ width: "100%", height: 36, paddingLeft: 30 }} placeholder="Buscar mod o pack..." value={query} onChange={e => setQuery(e.target.value)} /></div><div className="sk-segmented"><button type="button" className={kind === "all" ? "active" : ""} onClick={() => setKind("all")}>Todos</button><button type="button" className={kind === "mod" ? "active" : ""} onClick={() => setKind("mod")}>Mods</button><button type="button" className={kind === "resourcepack" ? "active" : ""} onClick={() => setKind("resourcepack")}>Packs</button><button type="button" className={kind === "shader" ? "active" : ""} onClick={() => setKind("shader")}>Shaders</button></div></div>
            <div className="nx-detail-list">{files.length === 0 ? <div className="nx-soc-empty"><Package size={20} /><span>Sin elementos para este filtro.</span></div> : files.map(f => { const mr = f.source === "modrinth" ? mrMeta[f.projectId] : undefined; const ttl = mr?.title || baseName(f.path); const isLocal = f.source === "local"; return (<div key={`${f.source}-${f.fileId}`} className="nx-detail-mod-row"><div className="nx-soc-avatar" style={{ width: 34, height: 34, borderRadius: 9, ...(isLocal ? { background: "#101014", color: "#ef4444", border: "1px solid rgba(239,68,68,0.45)" } : {}) }}>{mr?.icon_url ? <img src={mr.icon_url} alt={ttl} loading="lazy" /> : <span style={{ fontSize: 11 }}>{f.source === "curseforge" ? "CF" : isLocal ? "LC" : ttl.charAt(0).toUpperCase()}</span>}</div><div className="nx-soc-row-meta" style={{ flex: 1 }}><strong>{ttl}</strong><span>{mr?.description || (isLocal ? `Mod local · Noxen Storage · ${fmtMb(f.size)}` : `${f.source === "curseforge" ? "CurseForge" : "Modrinth"} · ${baseName(f.path)}`)}</span></div><div className="nx-soc-badges">{f.enabled === false && <span className="nx-soc-badge">Desactivado</span>}<span className="nx-soc-badge" style={isLocal ? { borderColor: "rgba(239,68,68,0.45)", color: "#ef4444" } : undefined}>{f.source === "curseforge" ? "CF" : isLocal ? "LOCAL" : "MR"}</span></div></div>); })}</div>
            {confirmInstall && localFiles.length > 0 && (
              <div style={{ background: "#101014", border: "1px solid rgba(239,68,68,0.45)", borderRadius: 10, padding: 10, display: "flex", flexDirection: "column", gap: 5, maxHeight: 150, overflowY: "auto" }}>
                <strong style={{ fontSize: 12, color: "#ef4444" }}>Esta instancia incluye {localFiles.length} mods locales ({fmtMb(localFiles.reduce((a, m) => a + (m.size ?? 0), 0))})</strong>
                <span style={{ fontSize: 11.5, color: "var(--nx-text-muted)" }}>Se descargarán desde Noxen Storage (verificados por SHA-1). Asegúrate de confiar en el autor.</span>
                {localFiles.map(m => (<div key={m.fileId} style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5 }}><span>{baseName(m.path)}</span><span style={{ color: "var(--nx-text-muted)" }}>{fmtMb(m.size)}</span></div>))}
              </div>
            )}
            {installing && installProg && <div style={{ background: "#101014", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8, padding: "6px 10px", fontSize: 11.5, color: "var(--nx-text-muted)" }}>{installProg}</div>}
            <div className="nx-acc-modal-foot"><button type="button" className="nx-soc-btn" disabled={installing} onClick={() => { if (confirmInstall) setConfirmInstall(false); else setSharedId(null); }}>{confirmInstall ? "Cancelar" : "Cerrar"}</button><button type="button" className="nx-soc-btn primary" disabled={installing} onClick={() => void doInstall(confirmInstall)}>{installing ? <Loader2 size={14} className="nx-auth-spin" /> : <Download size={14} />}<span>{installing ? "Instalando..." : confirmInstall ? "Confirmar e instalar" : "Instalar en 1 clic"}</span></button></div>
          </>
        )}
      </div>
    </div></ModalPortal>
  );
}
