import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Ban, Check, Code2, Download, LogOut, Menu, Music, Package, Palette, Shield, ShieldCheck, SlidersHorizontal, Sparkles, User, X } from "lucide-react";
import NoxenLogo from "./NoxenLogo";
import { GitHubMark } from "./components";
import { FALLBACK_RELEASE, fetchReleases, formatMb, GITHUB_REPO_URL, type NoxenRelease } from "./githubReleases";
import DownloadPage from "./pages/DownloadPage";
import VersionsPage from "./pages/VersionsPage";
import GuidePage from "./pages/GuidePage";
import type { User as AuthUser } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import { consumeAuthReturnHash, getMyProfile, readAndCleanOAuthParams, signOutAccount, type Profile } from "./lib/accountService";
import AboutPage from "./pages/AboutPage";
import AccountPage from "./pages/AccountPage";
import PrivacyPage from "./pages/PrivacyPage";

type PageId = "inicio" | "descargar" | "versiones" | "guia" | "acerca" | "cuenta" | "privacidad";
const VALID_PAGES: PageId[] = ["inicio", "descargar", "versiones", "guia", "acerca", "cuenta", "privacidad"];
const FEATURES = [
  { icon: SlidersHorizontal, title: "Filtros estilo Modrinth", desc: "Incluye y excluye categorías en Modrinth con lógica AND/!= y navega CurseForge con sus iconos reales." },
  { icon: Music, title: "Música ambient y arranque PS", desc: "Pads C418 espaciales generados con Web Audio API y swell de carga en Cmaj9. Se pausa sola al jugar." },
  { icon: Sparkles, title: "Instalador por pasos", desc: "Asistente OLED de 760×620 que configura tu perfil, skin, tema, RAM y accesos desde el primer minuto." },
  { icon: ShieldCheck, title: "Updates con SHA-256", desc: "Detecta versiones nuevas en GitHub Releases y verifica criptográficamente cada binario antes de instalar." },
  { icon: Package, title: "Mods y modpacks sin líos", desc: "Fabric, Forge, NeoForge, Quilt y Vanilla con Java automático e importación directa de .mrpack y .noxen." },
  { icon: Palette, title: "Diseño OLED personalizable", desc: "Temas OLED, Oscuro, Claro y Sistema, 11 acentos + selector libre, fondo cósmico y diseño Moderno/Clásico." }
];

function parseHash(): PageId {
  const h = window.location.hash.replace(/^#/, "").toLowerCase();
  if (h === "funciones") return "inicio";
  return (VALID_PAGES as string[]).includes(h) ? (h as PageId) : "inicio";
}

function LauncherPreview({ latestTag }: { latestTag: string }) {
  const [hasShot, setHasShot] = useState(true);
  return (
    <div className="nx-float relative mx-auto w-full max-w-[960px] rounded-2xl border border-white/[0.1] bg-[#0b0b10]/90 p-2 shadow-[0_32px_90px_rgba(0,0,0,0.78)] backdrop-blur-xl">
      <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#09090c]">
        <div className="flex h-9 items-center justify-between border-b border-white/[0.06] bg-[#0c0c11] px-3.5">
          <div className="flex items-center gap-2">
            <NoxenLogo size={16} iconStyle="obsidian" />
            <span className="text-[11.5px] font-semibold text-zinc-200">Noxen {latestTag.replace(/^v/i, "")}</span>
            <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9.5px] font-semibold text-violet-300">Beta</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="flex h-4 items-end gap-[2px]" aria-hidden="true">
              <span className="nx-eq-bar h-2 w-[2px] rounded-full bg-violet-400" style={{ ["--dur" as string]: "1.1s" }} />
              <span className="nx-eq-bar h-3.5 w-[2px] rounded-full bg-sky-400" style={{ ["--dur" as string]: "0.9s", ["--del" as string]: "0.2s" }} />
              <span className="nx-eq-bar h-2.5 w-[2px] rounded-full bg-violet-400" style={{ ["--dur" as string]: "1.3s", ["--del" as string]: "0.4s" }} />
            </span>
            <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
            <span className="h-2.5 w-2.5 rounded-full bg-red-500/60" />
          </div>
        </div>
        {hasShot ? (
          <img src="/preview.png" alt="Vista previa de Noxen Launcher" onError={() => setHasShot(false)} className="block w-full object-cover" />
        ) : (
          <div className="grid min-h-[295px] grid-cols-[54px_1fr_210px] gap-2.5 bg-[#09090c] p-2.5 max-md:grid-cols-1">
            <div className="hidden flex-col items-center gap-3 rounded-xl border border-white/[0.06] bg-[#101014] py-3 md:flex">
              <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-violet-500 to-sky-400" />
              <div className="h-px w-6 bg-white/10" />
              <div className="h-6 w-6 rounded-lg bg-violet-500/25 ring-1 ring-violet-400/50" />
              <div className="h-6 w-6 rounded-lg bg-white/[0.06]" />
              <div className="h-6 w-6 rounded-lg bg-white/[0.06]" />
              <div className="mt-auto h-6 w-6 rounded-lg bg-white/[0.06]" />
            </div>
            <div className="relative overflow-hidden rounded-xl border border-white/[0.06] bg-[#101014] p-5 text-left">
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_65%_at_18%_15%,rgba(124,58,237,0.32),transparent_65%),radial-gradient(ellipse_60%_55%_at_88%_90%,rgba(56,189,248,0.22),transparent_70%)]" />
              <div className="relative z-10 flex h-full flex-col justify-between gap-5">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-violet-300">Instancia lista</p>
                  <h3 className="font-display mt-1 text-[22px] font-bold text-white">Survival Fabric 1.21.4</h3>
                  <p className="mt-1 text-[12px] text-zinc-400">68 mods sincronizados · Java 21 automático · 6 GB RAM</p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-lg border border-white/[0.07] bg-black/30 p-2.5"><span className="block text-[10px] text-zinc-500">Modrinth</span><span className="mt-0.5 block text-[12px] font-semibold text-emerald-400">Conectado</span></div>
                  <div className="rounded-lg border border-white/[0.07] bg-black/30 p-2.5"><span className="block text-[10px] text-zinc-500">CurseForge</span><span className="mt-0.5 block text-[12px] font-semibold text-orange-400">Iconos reales</span></div>
                  <div className="rounded-lg border border-white/[0.07] bg-black/30 p-2.5"><span className="block text-[10px] text-zinc-500">Ambient</span><span className="mt-0.5 block text-[12px] font-semibold text-sky-300">C418 / PS</span></div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-sky-500 px-4 py-2 text-[12px] font-semibold text-white shadow-[0_8px_22px_rgba(124,58,237,0.35)]">Jugar ahora</span>
                  <span className="text-[11px] text-zinc-500">Captura en noxen-web/public/preview.png</span>
                </div>
              </div>
            </div>
            <div className="hidden flex-col gap-2 rounded-xl border border-white/[0.06] bg-[#101014] p-3 md:flex">
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Categorías</span>
              <div className="flex items-center justify-between rounded-lg border border-emerald-400/30 bg-[#15151a] px-2.5 py-1.5 text-[11.5px] font-semibold text-white"><span>Optimization</span><Check size={12} className="text-emerald-400" /></div>
              <div className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] text-zinc-400"><span>Adventure</span><span className="flex gap-1 opacity-45"><Check size={11} /><Ban size={11} /></span></div>
              <div className="flex items-center justify-between rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11.5px] text-rose-300 line-through"><span>Cursed</span><Ban size={12} className="text-rose-400" /></div>
              <div className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] text-zinc-400"><span>Technology</span><span className="flex gap-1 opacity-45"><Check size={11} /><Ban size={11} /></span></div>
              <div className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] text-zinc-400"><span>Worldgen</span><span className="flex gap-1 opacity-45"><Check size={11} /><Ban size={11} /></span></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState<PageId>(() => parseHash());
  const [mobileMenu, setMobileMenu] = useState(false);
  const [releases, setReleases] = useState<NoxenRelease[]>([FALLBACK_RELEASE]);
  const [loadingRel, setLoadingRel] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [accountMenu, setAccountMenu] = useState(false);
  const [navAvatarBroken, setNavAvatarBroken] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const client = supabase;
    if (!client) { setAuthLoading(false); return; }
    let alive = true;
    const loadProfile = async (u: AuthUser | null) => {
      if (!u) { if (alive) { setProfile(null); setNavAvatarBroken(false); } return; }
      try { const p = await getMyProfile(u); if (alive) { setProfile(p); setNavAvatarBroken(false); } } catch {}
    };
    void client.auth.getSession().then(({ data, error }) => {
      if (!alive) return;
      const ret = consumeAuthReturnHash();
      const oauth = readAndCleanOAuthParams(ret);
      if (oauth.errorMessage) setOauthError(oauth.errorMessage);
      else if (error) setOauthError(error.message);
      if (oauth.hadOAuth || ret) setPage(ret === "privacidad" ? "privacidad" : "cuenta");
      const u = data.session?.user ?? null;
      setAuthUser(u);
      void loadProfile(u);
      setAuthLoading(false);
    });
    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      if (!alive) return;
      const u = session?.user ?? null;
      setAuthUser(u);
      void loadProfile(u);
      setAuthLoading(false);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!accountMenu && !mobileMenu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setAccountMenu(false); setMobileMenu(false); } };
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (accountMenu && accountMenuRef.current && !accountMenuRef.current.contains(target)) setAccountMenu(false);
      if (mobileMenu && headerRef.current && !headerRef.current.contains(target)) setMobileMenu(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("mousedown", onDown); };
  }, [accountMenu, mobileMenu]);

  useEffect(() => {
    const onHash = () => setPage(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    let alive = true;
    fetchReleases().then(list => { if (alive) setReleases(list); }).catch(() => {}).finally(() => { if (alive) setLoadingRel(false); });
    return () => { alive = false; };
  }, []);

  const navigate = (next: PageId, scrollTarget?: string) => {
    setPage(next); setMobileMenu(false); setAccountMenu(false);
    const targetHash = scrollTarget || next;
    if (window.location.hash !== `#${targetHash}`) window.history.pushState(null, "", `#${targetHash}`);
    window.setTimeout(() => {
      if (scrollTarget) { document.getElementById(scrollTarget)?.scrollIntoView({ behavior: "smooth" }); }
      else window.scrollTo({ top: 0, behavior: "smooth" });
    }, 20);
  };

  const latest = releases[0] ?? FALLBACK_RELEASE;
  const sumDownloads = releases.reduce((acc, r) => acc + r.totalDownloads, 0);
  const directSetupUrl = latest.setupAsset?.url ?? latest.htmlUrl;
  const navBtn = (id: PageId, label: string) => (
    <button type="button" onClick={() => navigate(id)} className={`cursor-pointer text-[13px] font-medium transition ${page === id ? "text-white" : "text-zinc-400 hover:text-white"}`}>{label}</button>
  );

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-[#09090c] text-[#f4f4f5]">
      <div className="nx-cosmic-bg pointer-events-none fixed inset-0 z-0" />
      <div className="nx-grid-lines pointer-events-none fixed inset-0 z-0" />
      <header ref={headerRef} className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#09090c]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <button type="button" onClick={() => navigate("inicio")} className="flex cursor-pointer items-center gap-2.5">
            <NoxenLogo size={26} iconStyle="obsidian" />
            <span className="font-display text-[15px] font-bold tracking-tight text-white">Noxen</span>
            <span className="rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-400">Launcher</span>
          </button>
          <nav className="hidden items-center gap-7 md:flex">
            {navBtn("inicio", "Inicio")}
            <button type="button" onClick={() => navigate("inicio", "funciones")} className="cursor-pointer text-[13px] font-medium text-zinc-400 transition hover:text-white">Funciones</button>
            {navBtn("versiones", "Versiones")}
            {navBtn("guia", "Guía")}
            {navBtn("acerca", "Acerca de")}
            <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-zinc-400 transition hover:text-white"><GitHubMark size={15} />GitHub</a>
          </nav>
          <div className="flex items-center gap-2">
            {authUser ? (
              <div ref={accountMenuRef} className="relative">
                <button type="button" onClick={() => setAccountMenu(v => !v)} className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border bg-[#101014] px-2.5 text-[12.5px] font-medium text-zinc-200 transition hover:border-violet-400/45 hover:text-white ${profile?.role === "admin" ? "border-violet-400/35" : "border-white/10"}`} aria-expanded={accountMenu}>
                  {profile?.avatar_url && !navAvatarBroken ? <img src={profile.avatar_url} alt="" onError={() => setNavAvatarBroken(true)} className="h-5 w-5 rounded-md object-cover" /> : <User size={14} className="text-zinc-400" />}
                  <span className="hidden max-w-[96px] truncate sm:inline">{profile ? profile.username : "Cuenta"}</span>
                </button>
                {accountMenu && (
                  <div className="absolute right-0 mt-2 w-52 rounded-xl border border-white/10 bg-[#101014] p-1.5 shadow-2xl">
                    {profile && (<div className="border-b border-white/[0.07] px-3 py-2"><div className="flex items-center gap-1.5"><p className="truncate text-[12.5px] font-semibold text-white">{profile.display_name}</p>{profile.role === "admin" && <span className="shrink-0 rounded-full border border-violet-400/40 bg-violet-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-violet-200">Admin</span>}</div><p className="truncate text-[11px] text-zinc-400">@{profile.username}</p></div>)}
                    <button type="button" onClick={() => navigate("cuenta")} className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-[12.5px] text-zinc-200 hover:bg-white/[0.07]"><User size={14} /> Mi cuenta</button>
                    <button type="button" onClick={() => navigate("privacidad")} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-[12.5px] text-zinc-200 hover:bg-white/[0.07]"><Shield size={14} /> Privacidad</button>
                    <button type="button" onClick={() => { setAccountMenu(false); void signOutAccount().catch(() => {}); }} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-[12.5px] text-zinc-300 hover:bg-rose-500/10 hover:text-rose-200"><LogOut size={14} /> Cerrar sesion</button>
                  </div>
                )}
              </div>
            ) : (
              <button type="button" onClick={() => navigate("cuenta")} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-[#101014] px-3 text-[12.5px] font-medium text-zinc-200 transition hover:border-white/25 hover:text-white"><User size={14} /><span className="hidden sm:inline">Cuenta</span></button>
            )}
            <button type="button" onClick={() => navigate("descargar")} className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-sky-500 px-4 text-[12.5px] font-semibold text-white shadow-[0_6px_22px_rgba(124,58,237,0.35)] transition hover:brightness-110">
              <Download size={14} />Descargar
            </button>
            <button type="button" onClick={() => setMobileMenu(v => !v)} className="grid h-9 w-9 cursor-pointer place-items-center rounded-xl border border-white/10 text-zinc-300 md:hidden" aria-label="Menú">
              {mobileMenu ? <X size={16} /> : <Menu size={16} />}
            </button>
          </div>
        </div>
        {mobileMenu && (
          <div className="flex flex-col gap-3 border-t border-white/[0.06] bg-[#09090c]/95 px-5 py-4 md:hidden">
            <button type="button" onClick={() => navigate("inicio")} className="text-left text-[14px] text-zinc-200">Inicio</button>
            <button type="button" onClick={() => navigate("descargar")} className="text-left text-[14px] text-zinc-200">Descargar</button>
            <button type="button" onClick={() => navigate("versiones")} className="text-left text-[14px] text-zinc-200">Versiones</button>
            <button type="button" onClick={() => navigate("guia")} className="text-left text-[14px] text-zinc-200">Guía y demo</button>
            <button type="button" onClick={() => navigate("acerca")} className="text-left text-[14px] text-zinc-200">Acerca de / Open Source</button>
            <button type="button" onClick={() => navigate("cuenta")} className="text-left text-[14px] text-zinc-200">Cuenta Noxen</button>
            <button type="button" onClick={() => navigate("privacidad")} className="text-left text-[14px] text-zinc-200">Privacidad</button>
          </div>
        )}
      </header>

      <main className="relative z-10 flex-1">
        {page === "inicio" && (
          <div className="nx-page-enter">
            <section className="mx-auto max-w-6xl px-5 pb-14 pt-14 text-center md:pt-20">
              <button type="button" onClick={() => navigate("versiones")} className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-violet-400/25 bg-violet-500/10 px-3.5 py-1 text-[12px] font-medium text-violet-200 transition hover:border-violet-400/45">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
                <span>{latest.name} · Open Source · Windows 10/11</span>
                <ArrowUpRight size={13} className="opacity-70" />
              </button>
              <h1 className="font-display mx-auto mt-6 max-w-4xl text-[42px] font-bold leading-[1.04] tracking-tight text-white md:text-[66px]">
                No es otro launcher.<br />
                <span className="bg-gradient-to-r from-violet-400 via-sky-300 to-violet-300 bg-clip-text text-transparent">Es Noxen.</span>
              </h1>
              <p className="mx-auto mt-5 max-w-2xl text-[15px] leading-relaxed text-zinc-400 md:text-[17px]">
                Rápido en Rust, 100% open source, filtros estilo Modrinth y CurseForge, instalador moderno por pasos y música ambient generada por código. Gratis y sin anuncios.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <a href={directSetupUrl} className="inline-flex h-12 items-center gap-2.5 rounded-2xl bg-gradient-to-r from-violet-600 to-sky-500 px-7 text-[14px] font-semibold text-white shadow-[0_14px_40px_rgba(124,58,237,0.42)] transition hover:brightness-110 active:scale-[0.98]">
                  <Download size={17} />
                  <span>Descargar para Windows</span>
                  {latest.setupAsset && formatMb(latest.setupAsset.size) && <span className="rounded-md bg-black/25 px-1.5 py-0.5 text-[11px] font-medium text-white/90">{formatMb(latest.setupAsset.size)}</span>}
                </a>
                <button type="button" onClick={() => navigate("descargar")} className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-2xl border border-white/[0.12] bg-[#101014]/90 px-6 text-[14px] font-semibold text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.06]">
                  <span>Otras descargas</span>
                </button>
                <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.02] px-5 text-[14px] font-medium text-zinc-300 transition hover:border-white/20 hover:text-white">
                  <GitHubMark /><span>GitHub</span>
                </a>
              </div>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[12px] text-zinc-400">
                <span className="inline-flex items-center gap-1.5"><Code2 size={14} className="text-violet-400" />100% Open Source</span>
                <span className="inline-flex items-center gap-1.5"><ShieldCheck size={14} className="text-emerald-400" />SHA-256 verificable</span>
                <span>{latest.tag}</span>
                {sumDownloads > 0 && <span>{sumDownloads.toLocaleString("es-CO")} descargas totales</span>}
              </div>
              <div className="mt-14"><LauncherPreview latestTag={latest.tag} /></div>
            </section>
            <section id="funciones" className="mx-auto max-w-6xl px-5 py-16">
              <div className="mb-10 max-w-2xl">
                <span className="text-[11px] font-bold uppercase tracking-widest text-violet-400">Funciones</span>
                <h2 className="font-display mt-2 text-[30px] font-bold tracking-tight text-white md:text-[38px]">Pensado hasta el último detalle.</h2>
                <p className="mt-2 text-[14.5px] text-zinc-400">Construido con Tauri v2, Rust y React 19 para abrir rápido y consumir poco.</p>
              </div>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {FEATURES.map(f => { const Icon = f.icon; return (<article key={f.title} className="group rounded-2xl border border-white/[0.07] bg-[#101014]/85 p-6 transition hover:border-violet-400/35 hover:bg-[#131319]"><div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-violet-500/12 text-violet-300 transition group-hover:scale-105 group-hover:text-sky-300"><Icon size={19} /></div><h3 className="font-display text-[17px] font-semibold text-white">{f.title}</h3><p className="mt-2 text-[13.5px] leading-relaxed text-zinc-400">{f.desc}</p></article>); })}
              </div>
            </section>
            <section className="mx-auto max-w-6xl px-5 pb-20">
              <div className="grid gap-4 md:grid-cols-3">
                <button type="button" onClick={() => navigate("versiones")} className="cursor-pointer rounded-2xl border border-white/[0.08] bg-[#101014]/85 p-5 text-left transition hover:border-sky-400/40"><span className="text-[11px] font-bold uppercase tracking-wider text-sky-400">Historial</span><strong className="font-display mt-1 block text-[17px] text-white">Ver versiones y notas →</strong><span className="mt-1 block text-[12.5px] text-zinc-400">Changelogs completos y SHA-256 de cada lanzamiento.</span></button>
                <button type="button" onClick={() => navigate("guia")} className="cursor-pointer rounded-2xl border border-white/[0.08] bg-[#101014]/85 p-5 text-left transition hover:border-violet-400/40"><span className="text-[11px] font-bold uppercase tracking-wider text-violet-400">Interactivo</span><strong className="font-display mt-1 block text-[17px] text-white">Guía y demo de filtros →</strong><span className="mt-1 block text-[12.5px] text-zinc-400">Prueba los filtros Modrinth aquí mismo y lee las FAQ.</span></button>
                <button type="button" onClick={() => navigate("acerca")} className="cursor-pointer rounded-2xl border border-white/[0.08] bg-[#101014]/85 p-5 text-left transition hover:border-emerald-400/40"><span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">Open Source</span><strong className="font-display mt-1 block text-[17px] text-white">Hecho por NotGerooo →</strong><span className="mt-1 block text-[12.5px] text-zinc-400">Código abierto, arquitectura y próximos planes.</span></button>
              </div>
            </section>
          </div>
        )}
        {page === "descargar" && <DownloadPage latest={latest} onOpenVersions={() => navigate("versiones")} onOpenAbout={() => navigate("acerca")} />}
        {page === "versiones" && <VersionsPage releases={releases} loading={loadingRel} />}
        {page === "guia" && <GuidePage onGoDownload={() => navigate("descargar")} />}
        {page === "acerca" && <AboutPage onGoDownload={() => navigate("descargar")} onGoVersions={() => navigate("versiones")} />}
        {page === "cuenta" && <AccountPage user={authUser} profile={profile} authLoading={authLoading} configured={isSupabaseConfigured} oauthError={oauthError} onClearOAuthError={() => setOauthError(null)} onProfileUpdated={p => { setProfile(p); setNavAvatarBroken(false); }} onAccountDeleted={() => { setAuthUser(null); setProfile(null); setAccountMenu(false); navigate("inicio"); }} onOpenPrivacy={() => navigate("privacidad")} />}
        {page === "privacidad" && <PrivacyPage onGoAccount={() => navigate("cuenta")} onGoHome={() => navigate("inicio")} />}
      </main>

      <footer className="relative z-10 border-t border-white/[0.06] bg-[#07070a]/85">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-[12.5px] text-zinc-500">
          <div className="flex items-center gap-3">
            <NoxenLogo size={22} iconStyle="obsidian" />
            <div>
              <p className="font-medium text-zinc-200">Noxen Launcher · Hecho por NotGerooo · Open Source</p>
              <p className="text-[11.5px] text-zinc-500">Proyecto independiente, no afiliado con Mojang AB ni Microsoft.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => navigate("inicio")} className="cursor-pointer transition hover:text-white">Inicio</button>
            <button type="button" onClick={() => navigate("descargar")} className="cursor-pointer transition hover:text-white">Descargar</button>
            <button type="button" onClick={() => navigate("versiones")} className="cursor-pointer transition hover:text-white">Versiones</button>
            <button type="button" onClick={() => navigate("guia")} className="cursor-pointer transition hover:text-white">Guía</button>
            <button type="button" onClick={() => navigate("acerca")} className="cursor-pointer transition hover:text-white">Acerca de</button>
            <button type="button" onClick={() => navigate("cuenta")} className="cursor-pointer transition hover:text-white">Cuenta</button>
            <button type="button" onClick={() => navigate("privacidad")} className="cursor-pointer transition hover:text-white">Privacidad</button>
            <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="transition hover:text-white">GitHub</a>
            <a href={`${GITHUB_REPO_URL}/issues`} target="_blank" rel="noreferrer" className="transition hover:text-white">Soporte</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
