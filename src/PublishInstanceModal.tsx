import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Check, Copy, Globe, Loader2, Lock, Share2, Users, X } from "lucide-react";
import ModalPortal from "./ModalPortal";
import SkSelect from "./SkSelect";
import NoxenLogo from "./NoxenLogo";
import { loadCustomIcons } from "./instanceIcons";
import { loadUiSettings } from "./settingsStore";
import { shrinkIconDataUrl } from "./ScreenshotsPage";
import { socialGetShareSettings, socialPreviewPublish, socialPublishInstance, type PublishPreviewResult, type PublishResult, type ShareVisibility, type SharedInstanceSummary } from "./noxenSocial";

export interface PublishableInstance { id: string; name: string; version: string; loader: string; icon_preset?: string; }

interface PublishInstanceModalProps {
  open: boolean;
  instances: PublishableInstance[];
  initialInstance: PublishableInstance | null;
  existingItem?: SharedInstanceSummary | null;
  onClose: () => void;
  onPublished?: (res: PublishResult) => void;
  onToast: (msg: string) => void;
}

export function computeSocialAccentFg(): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue("--nx-accent-rgb").trim();
  const parts = raw.split(",").map(s => Number(s.trim()));
  if (parts.length !== 3 || parts.some(n => Number.isNaN(n))) return "#ffffff";
  const [r, g, b] = parts.map(v => { const c = Math.max(0, Math.min(255, v)) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.26 ? "#11131a" : "#ffffff";
}

export default function PublishInstanceModal({ open, instances, initialInstance, existingItem, onClose, onPublished, onToast }: PublishInstanceModalProps) {
  const [selectedId, setSelectedId] = useState("");
  const [visibility, setVisibility] = useState<ShareVisibility>("private");
  const [globalVis, setGlobalVis] = useState<ShareVisibility>("private");
  const [followsGlobal, setFollowsGlobal] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<PublishResult | null>(null);
  const [preview, setPreview] = useState<PublishPreviewResult | null>(null);
  const [uploadProg, setUploadProg] = useState<{ done: number; total: number; fileName: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [accentFg, setAccentFg] = useState("#ffffff");

  useEffect(() => {
    if (!open) return;
    setSelectedId(initialInstance?.id ?? instances[0]?.id ?? "");
    const fg = existingItem ? existingItem.follows_global : true;
    setFollowsGlobal(fg); setVisibility(existingItem?.visibility ?? "private");
    let alive = true;
    void socialGetShareSettings().then(v => { if (alive) { setGlobalVis(v); if (!existingItem) setVisibility(v); } }).catch(() => {});
    setErr(null); setResult(null); setCopied(false); setPreview(null); setUploadProg(null);
    setAccentFg(computeSocialAccentFg());
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onCfg = () => setAccentFg(computeSocialAccentFg());
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("noxen-settings-updated", onCfg);
    return () => { alive = false; window.removeEventListener("keydown", onKey, true); window.removeEventListener("noxen-settings-updated", onCfg); };
  }, [open, initialInstance, existingItem]);

  if (!open) return null;
  const current = instances.find(i => i.id === selectedId) ?? initialInstance;
  const icons = loadCustomIcons();
  const customIcon = current ? (icons[current.id] ?? null) : null;

  const fmtMb = (b: number) => `${(b / 1048576).toFixed(1)} MB`;
  const readMeta = () => {
    if (!current) return null;
    try { const map = JSON.parse(localStorage.getItem("noxen-instance-content") || "{}"); return map[current.id] ?? null; } catch { return null; }
  };
  const runPublish = async () => {
    if (!current) { setErr("Selecciona una instancia."); return; }
    setBusy(true); setErr(null); setUploadProg(null);
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<{ phase?: string; done?: number; total?: number; fileName?: string }>("social-local-progress", ev => {
        const p = ev.payload;
        if (p && typeof p.total === "number") setUploadProg({ done: p.done ?? 0, total: p.total, fileName: p.fileName ?? "" });
      });
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      const safeIconOut = await shrinkIconDataUrl(customIcon);
      const res = await socialPublishInstance({
        instanceId: current.id,
        visibility,
        customIconDataUrl: safeIconOut,
        contentMetadata: readMeta(),
        modpackMeta: null,
        apiKey: cfKey,
        existingSharedId: existingItem?.id ?? null,
        followsGlobal
      });
      try { const sm = JSON.parse(localStorage.getItem("noxen-shared-map") || "{}"); sm[current.id] = res.item.id; localStorage.setItem("noxen-shared-map", JSON.stringify(sm)); } catch { /* ignore */ }
      setPreview(null); setResult(res);
      onPublished?.(res);
      onToast(existingItem ? "Publicación actualizada" : `Instancia publicada: ${res.item.share_code}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      unlisten?.(); setUploadProg(null); setBusy(false);
    }
  };
  const handlePublish = async () => {
    if (!current) { setErr("Selecciona una instancia."); return; }
    if (preview) { await runPublish(); return; }
    setBusy(true); setErr(null);
    try {
      const cfKey = loadUiSettings().curseforgeApiKey || null;
      const pv = await socialPreviewPublish({ instanceId: current.id, contentMetadata: readMeta(), modpackMeta: null, apiKey: cfKey });
      if (pv.local_mods.length > 0 || pv.oversized_mods.length > 0) {
        setPreview(pv); setBusy(false); return;
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false); return;
    }
    await runPublish();
  };

  const copyCode = async () => {
    if (!result) return;
    try { await navigator.clipboard.writeText(result.item.share_code); setCopied(true); onToast("Código copiado al portapapeles"); window.setTimeout(() => setCopied(false), 1800); }
    catch { onToast("No se pudo copiar el código"); }
  };

  return (
    <ModalPortal>
      <div className="nx-acc-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="nx-acc-modal" role="dialog" aria-modal="true" aria-label="Publicar instancia" style={{ ["--nx-social-accent-fg" as string]: accentFg, ["--nx-auth-accent-fg" as string]: accentFg }}>
          <div className="nx-acc-modal-head">
            <div className="nx-auth-brand"><NoxenLogo size={18} variant="badge" /><span>{existingItem ? "Actualizar publicación" : "Publicar y compartir"}</span></div>
            <button type="button" className="nx-auth-icon-btn" onClick={onClose} aria-label="Cerrar"><X size={15} /></button>
          </div>
          {!initialInstance && !existingItem && instances.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="nx-acc-label">Instancia</span>
              <SkSelect fullWidth searchable={instances.length >= 6} value={selectedId} onChange={id => { setSelectedId(id); setPreview(null); setResult(null); setErr(null); }} options={instances.map(i => ({ value: i.id, label: `${i.name} (${i.loader} ${i.version})` }))} />
            </div>
          )}
          {current ? (
            <div className="nx-soc-row">
              <div className="nx-soc-row-main">
                <div className="nx-soc-avatar">{customIcon ? <img src={customIcon} alt={current.name} /> : <NoxenLogo size={20} variant="badge" />}</div>
                <div className="nx-soc-row-meta"><strong>{current.name}</strong><span>{current.loader} {current.version}</span></div>
              </div>
            </div>
          ) : <div className="nx-soc-note warn">No hay instancias creadas todavía.</div>}
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            <div className="nx-soc-section-head"><span className="nx-acc-label">Visibilidad</span><button type="button" className="nx-soc-btn" style={{ height: 28, fontSize: 11 }} onClick={() => { const next = !followsGlobal; setFollowsGlobal(next); if (next) setVisibility(globalVis); }}>{followsGlobal ? `Global (${globalVis === "public" ? "Pública" : globalVis === "friends" ? "Solo amigos" : "Privada"})` : "Excepción individual"}</button></div>
            <div className="nx-soc-vis-grid">
              <button type="button" className={`nx-soc-vis-opt ${visibility === "private" ? "active" : ""}`} onClick={() => { setFollowsGlobal(false); setVisibility("private"); }}><strong><Lock size={13} />Privada</strong><span>Solo tú la ves, aunque alguien tenga el código.</span></button>
              <button type="button" className={`nx-soc-vis-opt ${visibility === "friends" ? "active" : ""}`} onClick={() => { setFollowsGlobal(false); setVisibility("friends"); }}><strong><Users size={13} />Solo amigos</strong><span>Visible únicamente para tus amigos aceptados.</span></button>
              <button type="button" className={`nx-soc-vis-opt ${visibility === "public" ? "active" : ""}`} onClick={() => { setFollowsGlobal(false); setVisibility("public"); }}><strong><Globe size={13} />Pública</strong><span>Cualquier cuenta Noxen no bloqueada puede verla.</span></button>
            </div>
          </div>
          <div className="nx-soc-note">Los mods de Modrinth/CurseForge se descargan de su origen. Solo los mods/*.jar locales (hasta 50 MB) se suben al almacenamiento privado de Noxen. Nunca se suben configs, mundos, servers.dat, rutas ni tokens.</div>
          {preview && (
            <div style={{ background: "#101014", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 10, padding: 10, display: "flex", flexDirection: "column", gap: 6, maxHeight: 200, overflowY: "auto" }}>
              <strong style={{ fontSize: 12 }}>Confirmar mods locales ({preview.local_mods.length} por subir · {fmtMb(preview.local_mods.reduce((a, m) => a + m.size, 0))})</strong>
              {preview.local_mods.map(m => (
                <div key={m.sha1 + m.path} style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "var(--nx-text-muted)" }}>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.file_name}</span>
                  <span style={{ flexShrink: 0, marginLeft: 8 }}>{fmtMb(m.size)}</span>
                </div>
              ))}
              {preview.oversized_mods.length > 0 && (
                <div style={{ marginTop: 4, borderTop: "1px solid rgba(239,68,68,0.28)", paddingTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
                  <strong style={{ fontSize: 11.5, color: "#ef4444" }}>Exceden 50 MB (no se subirán):</strong>
                  {preview.oversized_mods.map(m => (
                    <div key={m.path} style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#ef4444" }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.file_name}</span>
                      <span style={{ flexShrink: 0, marginLeft: 8 }}>{fmtMb(m.size)}</span>
                    </div>
                  ))}
                </div>
              )}
              {preview.skipped_other_local.length > 0 && (
                <span style={{ fontSize: 11, color: "var(--nx-text-muted)" }}>Otros locales omitidos (no son mods/*.jar): {preview.skipped_other_local.length}</span>
              )}
            </div>
          )}
          {uploadProg && (
            <div style={{ background: "#101014", border: "1px solid rgba(239,68,68,0.35)", borderRadius: 8, padding: 8, display: "flex", flexDirection: "column", gap: 5 }}>
              <span style={{ fontSize: 11.5 }}>Subiendo {uploadProg.done}/{uploadProg.total}: {uploadProg.fileName}</span>
              <div style={{ height: 4, borderRadius: 4, background: "#09090c", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${uploadProg.total ? Math.round((uploadProg.done / uploadProg.total) * 100) : 0}%`, background: "#ef4444" }} />
              </div>
            </div>
          )}
          {err && <div className="nx-soc-note warn">{err}</div>}
          {result && (
            <div className="nx-soc-code-box">
              <div className="nx-soc-row-meta">
                <strong>Código: <span className="nx-soc-code">{result.item.share_code}</span></strong>
                <span>{result.linked_mods} vinculados · {result.local_uploaded + result.local_reused} locales ({result.local_uploaded} subidos) · {(result.size_bytes / 1024).toFixed(1)} KB{result.oversized_files.length > 0 ? ` · ${result.oversized_files.length} >50 MB omitidos` : ""}{result.icon_dropped ? " · icono reducido" : ""}</span>
              </div>
              <button type="button" className="nx-soc-btn" onClick={() => void copyCode()}>{copied ? <Check size={14} /> : <Copy size={14} />}<span>{copied ? "Copiado" : "Copiar"}</span></button>
            </div>
          )}
          <div className="nx-acc-modal-foot">
            <button type="button" className="nx-soc-btn" disabled={busy} onClick={() => { if (preview) setPreview(null); else onClose(); }}>{preview ? "Cancelar" : "Cerrar"}</button>
            <button type="button" className="nx-soc-btn primary" disabled={busy || !current} onClick={() => void handlePublish()}>
              {busy ? <Loader2 size={14} className="nx-auth-spin" /> : <Share2 size={14} />}
              <span>{busy ? (uploadProg ? `Subiendo ${uploadProg.done}/${uploadProg.total}...` : "Verificando...") : preview ? "Confirmar y publicar" : existingItem ? "Actualizar manifiesto" : "Publicar instancia"}</span>
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

export function GlobalPublishHost({ instances, onToast }: { instances: PublishableInstance[]; onToast: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [inst, setInst] = useState<PublishableInstance | null>(null);
  const [existing, setExisting] = useState<SharedInstanceSummary | null>(null);
  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent<{ inst?: PublishableInstance | null; existing?: SharedInstanceSummary | null }>).detail;
      setInst(d?.inst ?? null); setExisting(d?.existing ?? null); setOpen(true);
    };
    window.addEventListener("noxen-open-publish", handler);
    return () => window.removeEventListener("noxen-open-publish", handler);
  }, []);
  return (
    <PublishInstanceModal
      open={open}
      instances={instances}
      initialInstance={inst}
      existingItem={existing}
      onClose={() => setOpen(false)}
      onPublished={() => window.dispatchEvent(new CustomEvent("noxen-social-updated"))}
      onToast={onToast}
    />
  );
}
