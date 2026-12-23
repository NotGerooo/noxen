import { useEffect, useMemo, useState } from "react";
import { Archive, ChevronRight, Clock, Download, Plus, User, Users } from "lucide-react";
import { getPresetMeta, hydrateCustomIconsFromDisk, loadCustomIcons } from "./instanceIcons";
import { getNoxenAuthState, startNoxenLogin, subscribeNoxenAuth } from "./noxenAuth";
import { socialGetOverview, socialGetUnreadCounts, type FriendItem } from "./noxenSocial";
import { openFriendChat } from "./FriendChatModal";
import { computeSocialAccentFg } from "./PublishInstanceModal";

type Page = "Home" | "Instancias" | "Mods" | "Ajustes" | "Amigos";

interface InstanceSummary {
  id: string;
  name: string;
  version: string;
  loader: string;
  icon_preset?: string;
  play_time_secs?: number;
  last_played_at?: number | null;
}

interface PlaytimeStats {
  daily_secs: Record<string, number>;
  sessions: { instance_id: string; started_at: number; duration_secs: number; date: string }[];
}

interface HomePageProps {
  username: string;
  instances: InstanceSummary[];
  playtimeStats?: PlaytimeStats;
  onNavigate: (page: Page) => void;
  onOpenInstance: (inst: InstanceSummary) => void;
}

interface FeaturedProject {
  id: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  iconUrl: string;
  bannerUrl: string;
}

const HOME_MODPACKS_CACHE_KEY = "noxen-home-modpacks-v1";
const ROTATE_MS = 7500;

const GREETING_TEMPLATES = [
  (name: string) => ({
    title: `Los diamantes no se minan solos, ${name}`,
    sub: "Mantén el ritmo"
  }),
  (name: string) => ({
    title: `Phantoms en camino, ojo, ${name}`,
    sub: "Hora estelar, botín estelar"
  }),
  (name: string) => ({
    title: `Todo listo para el Nether, ${name}`,
    sub: "Tu próxima aventura te espera"
  })
];

function ModrinthBadgeSvg() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a10 10 0 1 0 10 10" />
      <path d="M12 6a6 6 0 1 0 6 6" />
      <path d="M15.5 8.5 19 5" />
    </svg>
  );
}

function formatDownloads(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

function formatPlaytime(secs?: number): string {
  const total = Math.max(0, Math.floor(secs ?? 0));
  if (total === 0) return "0m";
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours === 0) return `${mins}m`;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

function getLast7Days(): { label: string; isToday: boolean; dateKey: string }[] {
  const names = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  const result: { label: string; isToday: boolean; dateKey: string }[] = [];
  const today = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    result.push({
      label: i === 0 ? "Hoy" : names[d.getDay()],
      isToday: i === 0,
      dateKey: `${yyyy}-${mm}-${dd}`
    });
  }
  return result;
}

function loadCachedModpacks(): FeaturedProject[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HOME_MODPACKS_CACHE_KEY) || "null");
    if (!Array.isArray(raw?.items)) return [];
    return (raw.items as FeaturedProject[]).filter(
      p => typeof p?.bannerUrl === "string" && p.bannerUrl.startsWith("https://")
    );
  } catch {
    return [];
  }
}

export default function HomePage({
  username,
  instances,
  playtimeStats,
  onNavigate,
  onOpenInstance
}: HomePageProps) {
  const [pool, setPool] = useState<FeaturedProject[]>(() => loadCachedModpacks());
  const [pageIdx, setPageIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const weekDays = useMemo(() => getLast7Days(), []);
  const [customIcons, setCustomIcons] = useState<Record<string, string>>(() => loadCustomIcons());
  const [signedIn, setSignedIn] = useState(false);
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [accentFg, setAccentFg] = useState("#ffffff");
  useEffect(() => {
    let active = true; let unsub: (() => void) | null = null;
    const refresh = () => {
      void Promise.all([socialGetOverview(), socialGetUnreadCounts().catch(() => [])]).then(([ov, uc]) => {
        if (!active) return; setFriends(ov.friends);
        const m: Record<string, number> = {}; for (const x of uc) m[x.sender_id] = x.unread_count; setUnread(m);
      }).catch(() => {});
    };
    const syncAuth = (st: string, hasProf: boolean) => { const okA = st === "authenticated" && hasProf; if (active) { setSignedIn(okA); if (okA) refresh(); else { setFriends([]); setUnread({}); } } };
    void getNoxenAuthState().then(s => syncAuth(s.status, Boolean(s.profile))).catch(() => {});
    void subscribeNoxenAuth(s => syncAuth(s.status, Boolean(s.profile))).then(fn => { if (active) unsub = fn; else fn(); }).catch(() => {});
    const onCfg = () => setAccentFg(computeSocialAccentFg()); onCfg();
    const onRef = () => { if (signedIn) refresh(); };
    window.addEventListener("noxen-settings-updated", onCfg); window.addEventListener("noxen-social-updated", onRef); window.addEventListener("noxen-unread-updated", onRef);
    const tm = window.setInterval(() => { if (signedIn) refresh(); }, 12000);
    return () => { active = false; if (unsub) unsub(); window.clearInterval(tm); window.removeEventListener("noxen-settings-updated", onCfg); window.removeEventListener("noxen-social-updated", onRef); window.removeEventListener("noxen-unread-updated", onRef); };
  }, [signedIn]);
  useEffect(() => {
    setCustomIcons(loadCustomIcons());
    const syncIcons = () => setCustomIcons(loadCustomIcons());
    window.addEventListener("noxen-icons-updated", syncIcons);
    void hydrateCustomIconsFromDisk();
    return () => window.removeEventListener("noxen-icons-updated", syncIcons);
  }, [instances]);

  const greeting = useMemo(() => {
    const idx = new Date().getHours() % GREETING_TEMPLATES.length;
    return GREETING_TEMPLATES[idx](username || "Player");
  }, [username]);

  useEffect(() => {
    let active = true;
    const url =
      'https://api.modrinth.com/v2/search?facets=[["project_type:modpack"]]&index=downloads&limit=42';

    fetch(url)
      .then(res => {
        if (!res.ok) throw new Error("Modrinth request failed");
        return res.json();
      })
      .then(data => {
        if (!active || !Array.isArray(data?.hits)) return;
        const mapped: FeaturedProject[] = (data.hits as Record<string, unknown>[])
          .map(hit => {
            const gallery = Array.isArray(hit.gallery) ? hit.gallery : [];
            const banner = String(hit.featured_gallery ?? gallery[0] ?? "").trim();
            return {
              id: String(hit.project_id ?? ""),
              title: String(hit.title ?? "Modpack"),
              description: String(hit.description ?? ""),
              author: String(hit.author ?? "Comunidad"),
              downloads: Number(hit.downloads ?? 0),
              iconUrl: String(hit.icon_url ?? "").trim(),
              bannerUrl: banner
            };
          })
          .filter(
            p =>
              p.id &&
              p.bannerUrl.startsWith("https://") &&
              p.iconUrl.startsWith("https://")
          );

        if (mapped.length === 0) return;
        const usableCount = Math.floor(mapped.length / 3) * 3 || Math.min(3, mapped.length);
        const trimmed = mapped.slice(0, usableCount);
        setPool(trimmed);
        setPageIdx(0);

        trimmed.slice(0, 9).forEach(p => {
          const img = new Image();
          img.src = p.bannerUrl;
        });

        try {
          localStorage.setItem(
            HOME_MODPACKS_CACHE_KEY,
            JSON.stringify({ ts: Date.now(), items: trimmed })
          );
        } catch {
          // Ignora límite de almacenamiento
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const totalPages = Math.max(1, Math.ceil(pool.length / 3));

  useEffect(() => {
    if (paused || totalPages <= 1) return;
    const timer = window.setInterval(() => {
      setPageIdx(prev => (prev + 1) % totalPages);
    }, ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [paused, totalPages]);

  const visibleFeatured = useMemo(() => {
    if (pool.length === 0) return [];
    const safePage = pageIdx % totalPages;
    const start = safePage * 3;
    return pool.slice(start, start + 3);
  }, [pool, pageIdx, totalPages]);

  const dotCount = Math.min(6, totalPages);

  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0);
  return (
    <div className="sk-home nx-home-compact" style={{ ["--nx-social-accent-fg" as string]: accentFg }}>
      <div className="sk-home-header">
        <div>
          <h1>{greeting.title}</h1>
          <p>{greeting.sub}</p>
        </div>

        <button className="sk-library-cta" onClick={() => onNavigate("Instancias")}>
          <Archive size={18} />
          <div>
            <strong>Explorar biblioteca</strong>
            <span>Explorar tus instancias</span>
          </div>
        </button>
      </div>

      <div className="nx-home-friends-bar">
        <span className="nx-hf-label"><Users size={15} /><span>Amigos{totalUnread > 0 ? ` (${totalUnread})` : ""}</span></span>
        <span className="nx-hf-sep" />
        {!signedIn ? (
          <><span className="nx-hf-hint" style={{ flex: 1 }}>Inicia sesión con tu cuenta Noxen para ver amigos y mensajes.</span><button type="button" className="nx-soc-btn primary" style={{ height: 30 }} onClick={() => void startNoxenLogin().catch(() => {})}>Iniciar sesión</button></>
        ) : (
          <>
            <div className="nx-hf-strip">
              {friends.map(f => {
                const cnt = unread[f.user_id] ?? 0;
                const hasImg = typeof f.avatar_url === "string" && f.avatar_url.startsWith("https://");
                return (
                  <button key={f.user_id} type="button" className="nx-hf-avatar-btn" title={`${f.display_name} (@${f.username}) - abrir chat`} onClick={() => openFriendChat({ user_id: f.user_id, username: f.username, display_name: f.display_name, avatar_url: f.avatar_url })}>
                    {hasImg ? <img src={f.avatar_url ?? ""} alt={f.display_name} referrerPolicy="no-referrer" /> : <span>{(f.display_name.trim().charAt(0) || "N").toUpperCase()}</span>}
                    {cnt > 0 && <span className="nx-hf-dot">{cnt > 9 ? "9+" : cnt}</span>}
                  </button>
                );
              })}
              <button type="button" className="nx-hf-avatar-btn nx-hf-plus" title="Añadir o ver amigos" onClick={() => onNavigate("Amigos")}><Plus size={15} /></button>
              {friends.length === 0 && <span className="nx-hf-hint">Agrega amigos para chatear y compartir instancias</span>}
            </div>
            <button type="button" className="nx-soc-btn" style={{ height: 30 }} onClick={() => onNavigate("Amigos")}>Ver todos</button>
          </>
        )}
      </div>

      <section
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="nx-section-row">
          <h2 className="sk-section-title">Modpacks destacados</h2>
          {totalPages > 1 && (
            <div className="nx-rot-dots" aria-label="Rotación de modpacks">
              {Array.from({ length: dotCount }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  className={`nx-rot-dot ${pageIdx % dotCount === i ? "active" : ""}`}
                  onClick={() => setPageIdx(i)}
                  title={`Grupo ${i + 1}`}
                />
              ))}
            </div>
          )}
        </div>

        <div className="sk-content-grid">
          {visibleFeatured.map(project => (
            <button
              key={`${pageIdx}-${project.id}`}
              className="sk-content-card nx-card-enter"
              onClick={() => onNavigate("Mods")}
            >
              <div className="sk-content-banner">
                <img src={project.bannerUrl} alt={project.title} />
                <span className="sk-source-pill">
                  <ModrinthBadgeSvg />
                </span>
                <div className="sk-content-icon">
                  <img src={project.iconUrl} alt={project.title} />
                </div>
              </div>

              <div className="sk-content-body">
                <h3>{project.title}</h3>
                <p>{project.description}</p>
                <div className="sk-content-footer">
                  <span>
                    <User size={12} /> {project.author}
                  </span>
                  <span>
                    <Download size={12} /> {formatDownloads(project.downloads)}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      <div className="sk-bottom-grid">
        <section>
          <h2 className="sk-section-title">Tus instancias recientes</h2>
          <div className="sk-recent-list">
            {[...instances]
              .sort((a, b) => (b.last_played_at ?? 0) - (a.last_played_at ?? 0))
              .slice(0, 4)
              .map(inst => {
                const preset = getPresetMeta(inst.icon_preset);
                const customImg = customIcons[inst.id];
                return (
                  <button
                    key={inst.id}
                    className="sk-recent-row"
                    onClick={() => onOpenInstance(inst)}
                  >
                    <div
                      className="sk-recent-icon"
                      style={{ background: preset.bg, color: preset.fg }}
                    >
                      {customImg ? (
                        <img src={customImg} alt={inst.name} />
                      ) : (
                        <span>{preset.short}</span>
                      )}
                    </div>

                    <div className="sk-recent-info">
                      <div className="sk-recent-top">
                        <strong>{inst.name}</strong>
                        <span className={`sk-loader-badge ${inst.loader.toLowerCase()}`}>
                          {inst.loader}
                        </span>
                      </div>
                      <div className="sk-recent-meta">
                        <span className="sk-ver-pill">{inst.version}</span>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                          <Clock size={11} /> {formatPlaytime(inst.play_time_secs)}
                        </span>
                      </div>
                    </div>

                    <span className="sk-recent-open">
                      Abrir <ChevronRight size={14} />
                    </span>
                  </button>
                );
              })}
          </div>
        </section>

        {(() => {
          const daily = playtimeStats?.daily_secs ?? {};
          const dayKeys = new Set(weekDays.map(d => d.dateKey));
          const daySecs = weekDays.map(d => daily[d.dateKey] ?? 0);
          const total7dSecs = daySecs.reduce((acc, v) => acc + v, 0);
          const maxDaySecs = Math.max(1, ...daySecs);
          const daysPlayed = daySecs.filter(v => v > 0).length;
          const recentSessions = (playtimeStats?.sessions ?? []).filter(s => dayKeys.has(s.date));
          const avgSecs = recentSessions.length > 0
            ? Math.round(recentSessions.reduce((a, s) => a + s.duration_secs, 0) / recentSessions.length)
            : 0;
          const longestSecs = recentSessions.reduce((m, s) => Math.max(m, s.duration_secs), 0);
          return (
            <section className="sk-playtime-wrap">
              <h2 className="sk-section-title">Tu tiempo de juego</h2>
              <div className="sk-playtime-card">
                <div className="sk-playtime-total">
                  <strong>{formatPlaytime(total7dSecs)}</strong>
                  <span>Últimos 7 días</span>
                </div>

                <div className="sk-playtime-chart">
                  {total7dSecs === 0 && (
                    <div className="sk-playtime-empty-pill">Aún sin tiempo de juego</div>
                  )}
                  <div className="sk-chart-bars">
                    {weekDays.map((day, idx) => {
                      const secs = daySecs[idx];
                      const barH = secs > 0 ? `${Math.max(12, Math.round((secs / maxDaySecs) * 100))}%` : "4px";
                      return (
                        <div
                          key={day.dateKey}
                          className={`sk-chart-col ${day.isToday ? "today" : ""}`}
                          title={`${day.label}: ${formatPlaytime(secs)}`}
                        >
                          <div className="sk-chart-bar-track">
                            <div className="sk-chart-bar" style={{ height: barH }} />
                          </div>
                          <span>{day.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="sk-playtime-stats">
                  <div className="sk-playtime-stat">
                    <strong>{formatPlaytime(avgSecs)}</strong>
                    <span>Sesión promedio</span>
                  </div>
                  <div className="sk-playtime-stat">
                    <strong>{formatPlaytime(longestSecs)}</strong>
                    <span>Sesión más larga</span>
                  </div>
                  <div className="sk-playtime-stat">
                    <strong>{daysPlayed} de 7</strong>
                    <span>Días jugados</span>
                  </div>
                </div>
              </div>
            </section>
          );
        })()}
      </div>
    </div>
  );
}