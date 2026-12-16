import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowLeft,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  GitBranch,
  Hammer,
  Image as ImageIcon,
  Info,
  LoaderCircle,
  Package,
  ScrollText,
  User,
  X
} from "lucide-react";
import { loadUiSettings } from "./settingsStore";
import SkSelect from "./SkSelect";
import "./sk-project-detail.css";
import { ModrinthIcon, CurseForgeIcon } from "./SourceLogos";

export interface ProjectDetailInput {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  categories: string[];
  downloads: number;
  icon_url: string | null;
  gallery: string[];
  featured_gallery: string | null;
  author: string;
}

export interface ProjectVersionItem {
  id: string;
  version_number: string;
  version_type: string;
  game_versions: string[];
  loaders: string[];
  downloads: number;
  date_published: string;
  primary_filename?: string | null;
  changelog?: string;
}

interface Props {
  project: ProjectDetailInput;
  source: "modrinth" | "curseforge";
  contentTypeLabel: string;
  isModpack?: boolean;
  isInstalled?: boolean;
  installedVersionId?: string;
  installing?: boolean;
  onInstallDefault: () => void;
  onInstallVersion?: (ver: ProjectVersionItem) => Promise<void>;
  onBack: () => void;
}

type DetailTab = "resumen" | "galeria" | "versiones";

function formatDownloads(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

function relativeTimeEs(dateStr?: string): string {
  if (!dateStr) return "Reciente";
  const ts = Date.parse(dateStr);
  if (Number.isNaN(ts)) return "Reciente";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  const days = Math.floor(diffSec / 86400);
  if (days === 0) return "hoy";
  if (days === 1) return "ayer";
  if (days < 30) return `hace ${days} días`;
  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? "hace 1 mes" : `hace ${months} meses`;
  const years = Math.floor(months / 12);
  return years === 1 ? "hace 1 año" : `hace ${years} años`;
}

function channelLabelEs(t: string): { label: string; cls: "release" | "beta" | "alpha" } {
  const low = t.toLowerCase();
  if (low === "beta") return { label: "Beta", cls: "beta" };
  if (low === "alpha") return { label: "Alfa", cls: "alpha" };
  return { label: "Lanzamiento", cls: "release" };
}

function renderRichBody(raw: string): string {
  if (!raw.trim()) return "<p>Este proyecto no incluye una descripción extendida.</p>";
  let html = raw
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son\w+="[^"]*"/gi, "");

  const looksHtml = /<(p|div|h[1-6]|ul|ol|li|br|img|a)\b/i.test(html);
  if (!looksHtml) {
    html = html
      .replace(/```([\s\S]*?)```/g, (_m, code) => `<pre><code>${code.replace(/</g, "&lt;")}</code></pre>`)
      .replace(/^### (.*)$/gm, "<h3>$1</h3>")
      .replace(/^## (.*)$/gm, "<h2>$1</h2>")
      .replace(/^# (.*)$/gm, "<h1>$1</h1>")
      .replace(/^> (.*)$/gm, "<blockquote>$1</blockquote>")
      .replace(/^---$/gm, "<hr />")
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/^\s*[-*] (.*)$/gm, "<li>$1</li>")
      .replace(/(<li>[\s\S]*?<\/li>)/g, "<ul>$1</ul>")
      .replace(/<\/ul>\s*<ul>/g, "")
      .replace(/\n{2,}/g, "</p><p>")
      .replace(/\n/g, "<br />");
    html = `<p>${html}</p>`;
  } else {
    html = html
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
      .replace(/<a\s+([^>]*href=)/gi, '<a target="_blank" rel="noreferrer" $1');
  }
  return html;
}

function NeoForgeIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#f97316" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 5l4 3h6l4-3-1 8-6 6-6-6-1-8z" />
    </svg>
  );
}

function QuiltIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#c084fc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <path d="M16.5 13.5v6M13.5 16.5h6" />
    </svg>
  );
}

function LoaderBadge({ loader }: { loader: string }) {
  const low = loader.toLowerCase();
  const icon =
    low === "fabric" ? (
      <ScrollText size={12} color="#eab308" />
    ) : low === "forge" ? (
      <Hammer size={12} color="#3b82f6" />
    ) : low === "neoforge" ? (
      <NeoForgeIcon />
    ) : low === "quilt" ? (
      <QuiltIcon />
    ) : null;
  const label = loader.charAt(0).toUpperCase() + loader.slice(1);
  return (
    <span className="sk-info-chip">
      {icon}
      <span>{label}</span>
    </span>
  );
}

export default function ProjectDetailView({
  project,
  source,
  contentTypeLabel,
  isModpack = false,
  isInstalled = false,
  installedVersionId,
  installing = false,
  onInstallDefault,
  onInstallVersion,
  onBack
}: Props) {
  const [tab, setTab] = useState<DetailTab>("resumen");
  const [bodyHtml, setBodyHtml] = useState("");
  const [gallery, setGallery] = useState<string[]>(project.gallery ?? []);
  const [authorAvatar, setAuthorAvatar] = useState<string | null>(null);
  const [versions, setVersions] = useState<ProjectVersionItem[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(true);
  const [loadingVersions, setLoadingVersions] = useState(true);

  const [verGameFilter, setVerGameFilter] = useState("");
  const [verChannelFilter, setVerChannelFilter] = useState("");
  const [installingVerId, setInstallingVerId] = useState<string | null>(null);

  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [changelogModal, setChangelogModal] = useState<{ title: string; html: string } | null>(null);

  useEffect(() => {
    let active = true;
    const cfKey = loadUiSettings().curseforgeApiKey || null;

    setLoadingDetails(true);
    setLoadingVersions(true);

    const loadDetails = async () => {
      try {
        if (source === "modrinth") {
          const [projRes, avatarRes] = await Promise.all([
            fetch(`https://api.modrinth.com/v2/project/${encodeURIComponent(project.project_id)}`),
            invoke<string | null>("get_modrinth_author_avatar", { username: project.author }).catch(() => null)
          ]);
          if (active && avatarRes) setAuthorAvatar(avatarRes);
          if (active && projRes.ok) {
            const p = await projRes.json();
            setBodyHtml(renderRichBody(String(p.body || project.description || "")));
            const gUrls = Array.isArray(p.gallery)
              ? p.gallery.map((g: { url?: string }) => g?.url).filter((u: unknown): u is string => typeof u === "string")
              : [];
            if (gUrls.length > 0) setGallery(gUrls);
          }
        } else {
          const det = await invoke<{ description_html: string; gallery: string[] }>(
            "get_curseforge_project_details",
            { projectId: project.project_id, apiKey: cfKey }
          );
          if (active) {
            setBodyHtml(renderRichBody(det.description_html || project.description || ""));
            if (det.gallery.length > 0) setGallery(det.gallery);
          }
        }
      } catch {
        if (active) setBodyHtml(renderRichBody(project.description || ""));
      } finally {
        if (active) setLoadingDetails(false);
      }
    };

    const loadVersions = async () => {
      try {
        if (source === "modrinth") {
          const r = await fetch(`https://api.modrinth.com/v2/project/${encodeURIComponent(project.project_id)}/version`);
          if (r.ok && active) {
            const arr = await r.json();
            const mapped: ProjectVersionItem[] = (Array.isArray(arr) ? arr : []).map((v: Record<string, unknown>) => {
              const files = Array.isArray(v.files) ? v.files : [];
              const primary = (files.find((f: Record<string, unknown>) => f?.primary) ?? files[0]) as Record<string, unknown> | undefined;
              return {
                id: String(v.id ?? ""),
                version_number: String(v.version_number ?? ""),
                version_type: String(v.version_type ?? "release"),
                game_versions: Array.isArray(v.game_versions) ? v.game_versions.map(String) : [],
                loaders: Array.isArray(v.loaders) ? v.loaders.map(String) : [],
                downloads: Number(v.downloads ?? 0),
                date_published: String(v.date_published ?? ""),
                primary_filename: primary?.filename ? String(primary.filename) : null,
                changelog: typeof v.changelog === "string" ? v.changelog : ""
              };
            });
            mapped.sort((a, b) => Date.parse(b.date_published) - Date.parse(a.date_published));
            setVersions(mapped);
          }
        } else {
          const list = await invoke<ProjectVersionItem[]>("get_curseforge_versions", {
            projectId: project.project_id,
            apiKey: cfKey
          });
          if (active) {
            list.sort((a, b) => Date.parse(b.date_published) - Date.parse(a.date_published));
            setVersions(list);
          }
        }
      } catch {
        // Ignora errores de red
      } finally {
        if (active) setLoadingVersions(false);
      }
    };

    void loadDetails();
    void loadVersions();
    return () => {
      active = false;
    };
  }, [project.project_id, source]);

  const allGameVersions = useMemo(() => {
    const set = new Set<string>();
    versions.forEach(v => v.game_versions.forEach(g => set.add(g)));
    return Array.from(set);
  }, [versions]);

  const allLoaders = useMemo(() => {
    const set = new Set<string>();
    versions.forEach(v => v.loaders.forEach(l => set.add(l.toLowerCase())));
    return Array.from(set);
  }, [versions]);

  const filteredVersions = useMemo(() => {
    return versions.filter(v => {
      if (verGameFilter && !v.game_versions.includes(verGameFilter)) return false;
      if (verChannelFilter && v.version_type.toLowerCase() !== verChannelFilter) return false;
      return true;
    });
  }, [versions, verGameFilter, verChannelFilter]);

  const latestVer = versions[0];
  const latestCh = channelLabelEs(latestVer?.version_type ?? "release");
  const versionRangeText = useMemo(() => {
    if (allGameVersions.length === 0) return "Todas";
    if (allGameVersions.length === 1) return allGameVersions[0];
    return `${allGameVersions[allGameVersions.length - 1]} - ${allGameVersions[0]}`;
  }, [allGameVersions]);

  const openChangelog = async (v: ProjectVersionItem) => {
    if (v.changelog) {
      setChangelogModal({ title: v.version_number, html: renderRichBody(v.changelog) });
      return;
    }
    if (source === "curseforge") {
      setChangelogModal({ title: v.version_number, html: "<p>Cargando notas de cambios...</p>" });
      try {
        const cfKey = loadUiSettings().curseforgeApiKey || null;
        const html = await invoke<string>("get_curseforge_file_changelog", {
          projectId: project.project_id,
          fileId: v.id,
          apiKey: cfKey
        });
        setChangelogModal({ title: v.version_number, html: renderRichBody(html) });
      } catch {
        setChangelogModal({ title: v.version_number, html: "<p>Sin notas de cambios publicadas.</p>" });
      }
      return;
    }
    setChangelogModal({ title: v.version_number, html: "<p>Sin notas de cambios publicadas para esta versión.</p>" });
  };

  return (
    <div className="sk-content-shell">
      <div className="sk-content-main">
        <div className="sk-content-inner">
          <button type="button" className="sk-back-link" onClick={onBack}>
            <ArrowLeft size={15} /> Volver
          </button>

          <section className="sk-pd-hero">
            <div className="sk-pd-hero-left">
              <div className="sk-pd-icon">
                {project.icon_url ? <img src={project.icon_url} alt={project.title} /> : <Package size={28} />}
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="sk-pd-title-row">
                  <h1>{project.title}</h1>
                  <span className={`sk-pd-src-badge ${source}`} title={source === "curseforge" ? "CurseForge" : "Modrinth"}>
                    {source === "curseforge" ? <CurseForgeIcon size={13} /> : <ModrinthIcon size={13} />}
                  </span>
                </div>
                <p className="sk-pd-desc">{project.description}</p>
                <div className="sk-pd-cats">
                  {(project.categories || []).slice(0, 5).map(cat => (
                    <span className="sk-pd-cat-pill" key={cat}>
                      {cat.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase())}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              className={`sk-pd-install-btn ${isInstalled ? "installed" : ""}`}
              disabled={isInstalled || installing}
              onClick={onInstallDefault}
            >
              {installing ? (
                <>
                  <LoaderCircle size={15} className="mods-spinner" />
                  <span>Instalando...</span>
                </>
              ) : isInstalled ? (
                <>
                  <Check size={15} />
                  <span>Instalado</span>
                </>
              ) : (
                <>
                  <Download size={15} />
                  <span>{isModpack ? "Instalar modpack" : "Instalar"}</span>
                </>
              )}
            </button>
          </section>

          <nav className="sk-pd-tabs">
            <button
              type="button"
              className={`sk-pd-tab ${tab === "resumen" ? "active" : ""}`}
              onClick={() => setTab("resumen")}
            >
              <FileText size={15} />
              <span>Resumen</span>
            </button>
            <button
              type="button"
              className={`sk-pd-tab ${tab === "galeria" ? "active" : ""}`}
              onClick={() => setTab("galeria")}
            >
              <ImageIcon size={15} />
              <span>Galería</span>
            </button>
            <button
              type="button"
              className={`sk-pd-tab ${tab === "versiones" ? "active" : ""}`}
              onClick={() => setTab("versiones")}
            >
              <GitBranch size={15} />
              <span>Versiones</span>
            </button>
          </nav>

          {tab === "resumen" && (
            loadingDetails ? (
              <div className="mods-loading" style={{ minHeight: 200 }}>
                <LoaderCircle className="mods-spinner" size={24} />
                <span>Cargando descripción...</span>
              </div>
            ) : (
              <div className="sk-pd-markdown" dangerouslySetInnerHTML={{ __html: bodyHtml }} />
            )
          )}

          {tab === "galeria" && (
            gallery.length === 0 ? (
              <div className="nx-empty-library">
                <ImageIcon size={28} style={{ opacity: 0.5, marginBottom: 8 }} />
                <h3>Sin imágenes</h3>
                <p>Este proyecto no tiene capturas en su galería.</p>
              </div>
            ) : (
              <div className="sk-pd-gallery-grid">
                {gallery.map((imgUrl, idx) => (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    className="sk-pd-gallery-item"
                    onClick={() => setLightboxIdx(idx)}
                  >
                    <img src={imgUrl} alt={`${project.title} ${idx + 1}`} loading="lazy" />
                  </button>
                ))}
              </div>
            )
          )}

          {tab === "versiones" && (
            <>
              <div className="sk-pd-ver-toolbar">
                <div className="sk-pd-ver-filters">
                  <SkSelect
                    size="sm"
                    searchable
                    minWidth={165}
                    value={verGameFilter}
                    onChange={setVerGameFilter}
                    options={[
                      { value: "", label: "Cualquier versión" },
                      ...allGameVersions.map(gv => ({ value: gv, label: gv }))
                    ]}
                  />
                  <SkSelect
                    size="sm"
                    minWidth={155}
                    value={verChannelFilter}
                    onChange={setVerChannelFilter}
                    options={[
                      { value: "", label: "Cualquier canal" },
                      { value: "release", label: "Lanzamiento" },
                      { value: "beta", label: "Beta" },
                      { value: "alpha", label: "Alfa" }
                    ]}
                  />
                </div>
                <span style={{ fontSize: 12, color: "var(--nx-text-muted)" }}>
                  {filteredVersions.length} versiones
                </span>
              </div>

              {loadingVersions ? (
                <div className="mods-loading" style={{ minHeight: 180 }}>
                  <LoaderCircle className="mods-spinner" size={22} />
                  <span>Cargando versiones...</span>
                </div>
              ) : (
                <div className="sk-pd-ver-table">
                  <div className="sk-pd-ver-head">
                    <span>Versión</span>
                    <span>Canal</span>
                    <span>Fecha</span>
                    <span>Versiones del juego</span>
                    <span>Cargadores</span>
                    <span>Acción</span>
                  </div>
                  {filteredVersions.slice(0, 60).map(v => {
                    const ch = channelLabelEs(v.version_type);
                    const isThisInstalled = installedVersionId === v.id;
                    const busy = installingVerId === v.id;

                    return (
                      <div className="sk-pd-ver-row" key={v.id}>
                        <div className="sk-pd-ver-name" style={{ minWidth: 0 }}>
                          <strong>{v.version_number}</strong>
                          <small>{v.primary_filename || project.title}</small>
                        </div>
                        <span className={`sk-channel-pill ${ch.cls}`}>{ch.label}</span>
                        <span style={{ fontSize: 12, color: "var(--nx-text-muted)" }}>
                          {relativeTimeEs(v.date_published)}
                        </span>
                        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                          {v.game_versions.slice(0, 2).map(gv => (
                            <span className="sk-ver-pill" key={gv}>{gv}</span>
                          ))}
                        </div>
                        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                          {v.loaders.slice(0, 2).map(ld => (
                            <LoaderBadge key={ld} loader={ld} />
                          ))}
                        </div>
                        <div className="sk-pd-ver-actions">
                          <button
                            type="button"
                            className="sk-icon-square"
                            style={{ width: 30, height: 30 }}
                            onClick={() => void openChangelog(v)}
                            title="Ver notas de cambios"
                          >
                            <FileText size={13} />
                          </button>
                          <button
                            type="button"
                            className="sk-icon-square"
                            style={{
                              width: 30,
                              height: 30,
                              color: isThisInstalled ? "#4ade80" : undefined,
                              borderColor: isThisInstalled ? "rgba(74,222,128,0.4)" : undefined
                            }}
                            disabled={isThisInstalled || !!installingVerId}
                            onClick={async () => {
                              if (onInstallVersion) {
                                setInstallingVerId(v.id);
                                try {
                                  await onInstallVersion(v);
                                } finally {
                                  setInstallingVerId(null);
                                }
                              } else {
                                onInstallDefault();
                              }
                            }}
                            title={isThisInstalled ? "Versión instalada" : "Instalar esta versión"}
                          >
                            {busy ? (
                              <LoaderCircle size={13} className="mods-spinner" />
                            ) : isThisInstalled ? (
                              <Check size={13} />
                            ) : (
                              <Download size={13} />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <aside className="sk-info-rail">
        <div className="sk-info-head">
          <Info size={16} />
          <span>Information</span>
        </div>

        <div className="sk-info-block">
          <span className="sk-filter-label">Author</span>
          <div className="sk-info-author">
            <div className="sk-info-avatar">
              {authorAvatar ? <img src={authorAvatar} alt={project.author} /> : <User size={16} />}
            </div>
            <div>
              <strong style={{ fontSize: 13, display: "block" }}>{project.author}</strong>
              <span style={{ fontSize: 11, color: "var(--nx-text-dim)" }}>Creator</span>
            </div>
          </div>
        </div>

        <div className="sk-info-block">
          <span className="sk-filter-label">Details</span>
          <div className="sk-info-kv">
            <span>Source</span>
            <span className="sk-info-chip">{source === "curseforge" ? "CurseForge" : "Modrinth"}</span>
          </div>
          <div className="sk-info-kv">
            <span>Type</span>
            <span className="sk-info-chip">{contentTypeLabel}</span>
          </div>
          <div className="sk-info-kv">
            <span>Downloads</span>
            <strong style={{ fontSize: 12.5 }}>{formatDownloads(project.downloads)}</strong>
          </div>
        </div>

        {latestVer && (
          <div className="sk-info-block">
            <span className="sk-filter-label">Latest Version</span>
            <div className="sk-info-kv">
              <span>Version</span>
              <span className="sk-info-chip" style={{ maxWidth: 165, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {latestVer.version_number}
              </span>
            </div>
            <div className="sk-info-kv">
              <span>Channel</span>
              <span className={`sk-channel-pill ${latestCh.cls}`}>{latestCh.label}</span>
            </div>
            <div className="sk-info-kv">
              <span>Published</span>
              <span style={{ fontSize: 12, color: "var(--nx-text-muted)", display: "inline-flex", alignItems: "center", gap: 5 }}>
                <Calendar size={12} /> {relativeTimeEs(latestVer.date_published)}
              </span>
            </div>
          </div>
        )}

        {allLoaders.length > 0 && (
          <div className="sk-info-block">
            <span className="sk-filter-label">Loaders</span>
            <div className="sk-filter-pills">
              {allLoaders.map(ld => (
                <LoaderBadge key={ld} loader={ld} />
              ))}
            </div>
          </div>
        )}

        <div className="sk-info-block">
          <span className="sk-filter-label">Game Versions</span>
          <div className="sk-info-kv">
            <span>Supports</span>
            <span className="sk-info-chip">{versionRangeText}</span>
          </div>
          <span style={{ fontSize: 11, color: "var(--nx-text-dim)", textAlign: "right" }}>
            {allGameVersions.length} versiones
          </span>
        </div>

        {(project.categories || []).length > 0 && (
          <div className="sk-info-block">
            <span className="sk-filter-label">Categories</span>
            <div className="sk-filter-pills">
              {project.categories.slice(0, 6).map(cat => (
                <span className="sk-pd-cat-pill" key={cat}>
                  {cat.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase())}
                </span>
              ))}
            </div>
          </div>
        )}
      </aside>

      {lightboxIdx !== null && gallery[lightboxIdx] && (
        <div className="sk-modal-backdrop" onClick={() => setLightboxIdx(null)}>
          <div className="sk-shot-lightbox" onClick={e => e.stopPropagation()}>
            <div className="sk-new-inst-head">
              <strong style={{ fontSize: 13 }}>
                {project.title} ({lightboxIdx + 1} / {gallery.length})
              </strong>
              <div className="sk-inline-controls">
                <button
                  type="button"
                  className="sk-icon-square"
                  onClick={() => setLightboxIdx((lightboxIdx - 1 + gallery.length) % gallery.length)}
                >
                  <ChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  className="sk-icon-square"
                  onClick={() => setLightboxIdx((lightboxIdx + 1) % gallery.length)}
                >
                  <ChevronRight size={15} />
                </button>
                <button type="button" className="sk-modal-close" onClick={() => setLightboxIdx(null)}>
                  <X size={15} />
                </button>
              </div>
            </div>
            <img src={gallery[lightboxIdx]} alt={project.title} />
          </div>
        </div>
      )}

      {changelogModal && (
        <div className="sk-modal-backdrop" onClick={() => setChangelogModal(null)}>
          <div className="sk-pick-modal" style={{ width: "min(620px, 100%)" }} onClick={e => e.stopPropagation()}>
            <div className="sk-pick-head">
              <div>
                <h2 style={{ margin: 0, fontSize: 16 }}>Changelog — {changelogModal.title}</h2>
              </div>
              <button type="button" className="sk-modal-close" onClick={() => setChangelogModal(null)}>
                <X size={16} />
              </button>
            </div>
            <div
              className="sk-pd-markdown"
              style={{ maxHeight: 380, overflowY: "auto" }}
              dangerouslySetInnerHTML={{ __html: changelogModal.html }}
            />
          </div>
        </div>
      )}
    </div>
  );
}