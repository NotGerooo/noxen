import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { AlertCircle, Check, Cpu, Download, FolderOpen, HardDrive, Minus, Music, Pencil, Play, Sliders, Sparkles, Trash2, X, Zap } from "lucide-react";
import NoxenLogo from "./NoxenLogo";
import SkinGreeter, { SkinHeadThumb } from "./SkinGreeter";
import { ACCENT_PRESETS, applySetupAccent, buildPrefsPayload, COSMIC_PRESETS, DEFAULT_INSTALLER_OPTIONS, DOWNLOAD_PRESETS, INSTALL_TIPS, LAUNCH_BEHAVIORS, LOADERS, RAM_PRESETS_GB, SKINS, STEPS, THEME_OPTIONS, validateUsername, type InstallerOptionsState, type StepId } from "./installerOptions";
interface InstallerInfo { mode: "install" | "uninstall"; defaultDir: string; installedDir: string | null; version: string; payloadSizeMb: number; }
interface ProgressEvent { stage: string; percent: number; detail: string; }
type ViewMode = StepId | "installing" | "finished" | "uninstall" | "uninstalling" | "uninstalled";
function SwitchRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (n: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#101015]/85 px-3 py-2 text-left transition hover:border-white/[0.14]">
      <span className="text-[12px] font-medium text-zinc-100">{label}</span>
      <span className="relative flex h-5 w-9 shrink-0 items-center rounded-full border transition" style={{ background: checked ? "var(--nx-accent)" : "rgba(255,255,255,0.08)", borderColor: checked ? "var(--nx-accent)" : "rgba(255,255,255,0.14)", boxShadow: checked ? "0 0 10px var(--nx-accent-glow)" : "none" }}>
        <span className={`h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-[17px]" : "translate-x-[2px]"}`} />
      </span>
    </button>
  );
}
const pillStyle = (on: boolean) => ({ background: on ? "var(--nx-accent-soft)" : "#0d0d12", borderColor: on ? "var(--nx-accent)" : "rgba(255,255,255,0.08)", color: on ? "#ffffff" : "#a1a1aa" });
export default function App() {
  const appWindow = getCurrentWindow();
  const [info, setInfo] = useState<InstallerInfo | null>(null);
  const [view, setView] = useState<ViewMode>("welcome");
  const [options, setOptions] = useState<InstallerOptionsState>(DEFAULT_INSTALLER_OPTIONS);
  const [skipped, setSkipped] = useState<Partial<Record<StepId, boolean>>>({});
  const [backToSum, setBackToSum] = useState(false);
  const [launchOnFinish, setLaunchOnFinish] = useState(true);
  const [uninstalledDir, setUninstalledDir] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tipIdx, setTipIdx] = useState(0);
  const [progress, setProgress] = useState<ProgressEvent>({ stage: "Preparando...", percent: 0, detail: "Iniciando asistente" });
  const stepIdx = useMemo(() => STEPS.findIndex(s => s.id === view), [view]);
  const curStep = stepIdx >= 0 ? STEPS[stepIdx] : null;
  const skinObj = useMemo(() => SKINS.find(s => s.id === options.skinId) ?? SKINS[0], [options.skinId]);
  const nameErr = validateUsername(options.username);
  const safeName = nameErr ? "Player" : options.username.trim();
  const isUninstall = view === "uninstall" || view === "uninstalling" || view === "uninstalled";
  const isBusy = view === "installing" || view === "uninstalling";
  const patch = (p: Partial<InstallerOptionsState>, sid?: StepId) => { setOptions(o => ({ ...o, ...p })); if (sid) setSkipped(s => (s[sid] ? { ...s, [sid]: false } : s)); };
  useEffect(() => { applySetupAccent(options.accentColor); }, [options.accentColor]);
  useEffect(() => { invoke<InstallerInfo>("get_installer_info").then(r => { setInfo(r); setOptions(o => ({ ...o, installDir: r.defaultDir })); if (r.mode === "uninstall") setView("uninstall"); }).catch(e => setErrorMsg(String(e))); }, []);
  useEffect(() => { let alive = true; let un: (() => void) | undefined; listen<ProgressEvent>("install-progress", ev => { if (alive) setProgress(ev.payload); }).then(fn => { if (alive) un = fn; else fn(); }); return () => { alive = false; un?.(); }; }, []);
  useEffect(() => { if (view !== "installing") return; const t = window.setInterval(() => setTipIdx(i => (i + 1) % INSTALL_TIPS.length), 5000); return () => window.clearInterval(t); }, [view]);
  const pickDir = async () => {
    try {
      const sel = await open({ directory: true, multiple: false, defaultPath: options.installDir, title: "Selecciona la carpeta de instalación de Noxen" });
      if (typeof sel === "string" && sel.trim()) patch({ installDir: sel.endsWith("\\Noxen") || sel.endsWith("/Noxen") ? sel : `${sel.replace(/[\\/]+$/, "")}\\Noxen` });
    } catch (e) { setErrorMsg(String(e)); }
  };
  const quick = () => { setErrorMsg(null); setOptions(o => ({ ...DEFAULT_INSTALLER_OPTIONS, installDir: o.installDir || info?.defaultDir || "" })); setSkipped({ profile: true, appearance: true, audioWindow: true, game: true }); setBackToSum(false); setView("summary"); };
  const custom = () => { setErrorMsg(null); setSkipped({}); setBackToSum(false); setView("profile"); };
  const goBack = () => { setErrorMsg(null); if (backToSum) { setBackToSum(false); setView("summary"); return; } if (stepIdx > 0) setView(STEPS[stepIdx - 1].id); };
  const goSkip = () => { if (!curStep?.skippable) return; setErrorMsg(null); setSkipped(s => ({ ...s, [curStep.id]: true })); if (backToSum) { setBackToSum(false); setView("summary"); return; } if (stepIdx < STEPS.length - 1) setView(STEPS[stepIdx + 1].id); };
  const doInstall = async () => {
    if (!options.installDir.trim()) return;
    setErrorMsg(null); setTipIdx(0); setProgress({ stage: "Preparando entorno", percent: 2, detail: "Verificando permisos..." }); setView("installing");
    try { await invoke("start_install", { installDir: options.installDir, createDesktopShortcut: options.createDesktopShortcut, createStartMenuShortcut: options.createStartMenuShortcut, options: { autostart: options.autostart, prefs: buildPrefsPayload(options) } }); setView("finished"); }
    catch (e) { setErrorMsg(String(e)); setView("summary"); }
  };
  const doFinish = async () => { if (launchOnFinish) { try { await invoke("launch_noxen", { installDir: options.installDir }); } catch (e) { setErrorMsg(String(e)); } } else await appWindow.close(); };
  const doUninstall = async () => { setErrorMsg(null); setProgress({ stage: "Desinstalando", percent: 5, detail: "Preparando limpieza..." }); setView("uninstalling"); try { setUninstalledDir(await invoke<string>("start_uninstall")); setView("uninstalled"); } catch (e) { setErrorMsg(String(e)); setView("uninstall"); } };
  const canNext = view === "profile" ? !nameErr : view === "folder" || view === "summary" ? options.installDir.trim().length > 0 : true;
  const goNext = () => {
    if (isBusy || !canNext) return; setErrorMsg(null);
    if (view === "welcome") return custom();
    if (view === "summary") return void doInstall();
    if (view === "finished") return void doFinish();
    if (view === "uninstall") return void doUninstall();
    if (view === "uninstalled") return void invoke("finish_uninstall_and_exit", { installDir: uninstalledDir });
    if (backToSum) { setBackToSum(false); setView("summary"); return; }
    if (stepIdx >= 0 && stepIdx < STEPS.length - 1) setView(STEPS[stepIdx + 1].id);
  };
  const nextRef = useRef(goNext); nextRef.current = goNext;
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key !== "Enter" || (e.target as HTMLElement | null)?.tagName === "BUTTON") return; e.preventDefault(); nextRef.current(); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, []);
  const pvBg = options.theme === "light" ? "#e2e8f0" : options.theme === "dark" ? "#181d2b" : "#07080d";
  const pvCosmic = !options.cosmicBg ? "none" : options.cosmicPreset === "aurora" ? "radial-gradient(circle at 20% 20%, rgba(14,165,233,0.45), transparent 60%), radial-gradient(circle at 85% 85%, rgba(16,185,129,0.4), transparent 60%)" : options.cosmicPreset === "supernova" ? "radial-gradient(circle at 20% 20%, rgba(219,39,119,0.45), transparent 60%), radial-gradient(circle at 85% 85%, rgba(124,58,237,0.42), transparent 60%)" : options.cosmicPreset === "accent" ? "radial-gradient(circle at 25% 25%, rgba(var(--nx-accent-rgb),0.48), transparent 65%), radial-gradient(circle at 85% 85%, rgba(59,130,246,0.35), transparent 60%)" : "radial-gradient(circle at 20% 20%, rgba(37,70,168,0.48), transparent 60%), radial-gradient(circle at 85% 85%, rgba(124,92,255,0.45), transparent 60%)";
  const rows: { label: string; value: string; step: StepId; def?: boolean }[] = [
    { label: "Perfil", value: `${safeName} · ${skinObj.name}`, step: "profile", def: skipped.profile },
    { label: "Carpeta", value: options.installDir || "Por defecto", step: "folder" },
    { label: "Accesos", value: [options.createDesktopShortcut ? "Escritorio" : null, options.createStartMenuShortcut ? "Inicio" : null, options.autostart ? "Autoarranque" : null].filter(Boolean).join(", ") || "Ninguno", step: "folder" },
    { label: "Apariencia", value: `${THEME_OPTIONS.find(t => t.id === options.theme)?.label ?? options.theme} · ${options.accentName} · ${options.layoutMode === "modern" ? "Moderno" : "Clásico"}`, step: "appearance", def: skipped.appearance },
    { label: "Sonido y ventana", value: `${options.musicEnabled ? `Música ${options.musicVolume}%` : "Sin música"} · ${options.startMaximized ? "Maximizado" : "Normal"}`, step: "audioWindow", def: skipped.audioWindow },
    { label: "Juego", value: `${options.memoryGb} GB RAM · ${options.defaultLoader} · ${options.concurrentDownloads} desc.`, step: "game", def: skipped.game }
  ];
  return (
    <div className="h-full w-full p-3">
      <div className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#09090c] shadow-[0_22px_58px_rgba(0,0,0,0.92)]">
        <header data-tauri-drag-region className="flex h-11 shrink-0 items-center justify-between border-b border-white/[0.05] px-4">
          <div data-tauri-drag-region className="flex items-center gap-2.5">
            <NoxenLogo size={20} iconStyle="obsidian" />
            <span data-tauri-drag-region className="text-[12.5px] font-semibold tracking-tight text-zinc-100">Programa de instalación de Noxen</span>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => appWindow.minimize()} className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/[0.07] hover:text-zinc-100" aria-label="Minimizar"><Minus className="h-3.5 w-3.5" /></button>
            <button type="button" disabled={isBusy} onClick={() => appWindow.close()} className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-red-500/20 hover:text-red-400 disabled:pointer-events-none disabled:opacity-40" aria-label="Cerrar"><X className="h-3.5 w-3.5" /></button>
          </div>
        </header>
        <main className="mx-2.5 mb-2.5 mt-2 flex min-h-0 flex-1 overflow-hidden rounded-2xl border border-white/[0.07] bg-[#101014]">
          <SkinGreeter skinUrl={skinObj.url} skinModel={skinObj.model} username={safeName} cosmicBg={options.cosmicBg} badgeText={isUninstall ? "Hasta pronto" : undefined} />
          <section className="flex min-w-0 flex-1 flex-col">
            <div className="nx-scroll flex min-h-0 flex-1 flex-col justify-center overflow-y-auto px-7 py-5">
              {errorMsg && <div className="mb-3 flex items-center gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-[11.5px] text-red-200"><AlertCircle className="h-4 w-4 shrink-0 text-red-400" /><span className="line-clamp-2">{errorMsg}</span></div>}
              <div key={view} className="nx-step-enter flex flex-col gap-3">
                {view === "welcome" && (<>
                  <div><h1 className="font-display text-[30px] font-bold leading-tight text-white">¡Hola!</h1><p className="mt-2 text-[14px] text-zinc-200">Vamos a dejar Noxen a tu gusto.</p><p className="mt-1 text-[12px] text-zinc-500">Tarda menos de un minuto.</p></div>
                  <div className="mt-2 flex flex-col gap-2.5">
                    <button type="button" onClick={quick} className="flex items-center gap-3 rounded-xl px-4 py-3.5 text-left text-white transition hover:brightness-110 active:scale-[0.99]" style={{ background: "var(--nx-accent)", boxShadow: "0 10px 26px var(--nx-accent-glow)" }}><Zap className="h-4 w-4 shrink-0" /><span><span className="block text-[13.5px] font-semibold">Instalación rápida</span><span className="block text-[11px] text-white/75">Valores recomendados y listo</span></span></button>
                    <button type="button" onClick={custom} className="flex items-center gap-3 rounded-xl border border-white/[0.1] bg-[#14141a] px-4 py-3.5 text-left text-zinc-100 transition hover:border-white/[0.2] hover:bg-[#1a1a22] active:scale-[0.99]"><Sliders className="h-4 w-4 shrink-0 text-zinc-400" /><span><span className="block text-[13.5px] font-semibold">Personalizar</span><span className="block text-[11px] text-zinc-400">Nombre, skin, tema y rendimiento</span></span></button>
                  </div>
                </>)}
                {view === "profile" && (<>
                  <div><h1 className="font-display text-[23px] font-bold text-white">¿Cómo te llamas?</h1><p className="mt-0.5 text-[12px] text-zinc-400">Tu nombre y skin aparecerán en el juego.</p></div>
                  <div><input type="text" maxLength={16} value={options.username} onChange={e => patch({ username: e.target.value }, "profile")} placeholder="Player" className="h-10 w-full rounded-xl border bg-[#0d0d12] px-3.5 text-[13px] font-medium text-white outline-none" style={{ borderColor: nameErr ? "rgba(244,63,94,0.65)" : "rgba(255,255,255,0.1)" }} />{nameErr && <p className="mt-1 text-[11px] text-rose-400">{nameErr}</p>}</div>
                  <div><span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Elige tu skin</span><div className="grid grid-cols-3 gap-2">{SKINS.map(sk => { const on = options.skinId === sk.id; return <button key={sk.id} type="button" onClick={() => patch({ skinId: sk.id, skinModel: sk.model }, "profile")} className="flex items-center gap-2 rounded-xl border px-2 py-2 text-left transition" style={{ background: on ? "var(--nx-accent-soft)" : "#0d0d12", borderColor: on ? "var(--nx-accent)" : "rgba(255,255,255,0.08)", boxShadow: on ? "0 0 14px rgba(var(--nx-accent-rgb),0.22)" : "none" }}><SkinHeadThumb url={sk.url} size={28} /><span className="truncate text-[11.5px] font-medium text-zinc-100">{sk.name}</span></button>; })}</div></div>
                </>)}
                {view === "folder" && (<>
                  <div><p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--nx-accent-hover)" }}>¡Hola, {safeName}!</p><h1 className="font-display mt-0.5 text-[23px] font-bold text-white">Carpeta y accesos</h1><p className="mt-0.5 text-[12px] text-zinc-400">Puedes cambiarlo luego en Ajustes.</p></div>
                  <div className="space-y-1.5"><div className="flex items-center justify-between"><label className="text-[11px] font-medium text-zinc-300">Ruta de instalación</label>{info && <span className="inline-flex items-center gap-1 text-[10.5px] text-zinc-500"><HardDrive className="h-3 w-3" /> ~{info.payloadSizeMb} MB</span>}</div><div className="flex gap-2"><input type="text" value={options.installDir} onChange={e => patch({ installDir: e.target.value })} className="h-9 min-w-0 flex-1 rounded-xl border border-white/[0.1] bg-[#0d0d12] px-3 text-[11.5px] text-zinc-200 outline-none focus:border-white/25" /><button type="button" onClick={pickDir} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#16161d] px-3 text-[11.5px] font-medium text-zinc-100 hover:bg-white/[0.08]"><FolderOpen className="h-3.5 w-3.5 text-zinc-400" />Examinar</button></div></div>
                  <div className="space-y-2"><SwitchRow label="Acceso en Escritorio" checked={options.createDesktopShortcut} onChange={v => patch({ createDesktopShortcut: v })} /><SwitchRow label="Menú Inicio" checked={options.createStartMenuShortcut} onChange={v => patch({ createStartMenuShortcut: v })} /><SwitchRow label="Iniciar con Windows" checked={options.autostart} onChange={v => patch({ autostart: v })} /></div>
                </>)}
                {view === "appearance" && (<>
                  <div><p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--nx-accent-hover)" }}>¡Hola, {safeName}!</p><h1 className="font-display mt-0.5 text-[22px] font-bold text-white">Apariencia</h1></div>
                  <div className="grid grid-cols-4 gap-1.5">{THEME_OPTIONS.map(t => <button key={t.id} type="button" onClick={() => patch({ theme: t.id }, "appearance")} className="h-8 rounded-lg border text-[11.5px] font-medium transition" style={pillStyle(options.theme === t.id)}>{t.label}</button>)}</div>
                  <div className="space-y-1.5"><div className="flex justify-between text-[11px]"><span className="font-medium text-zinc-300">Acento</span><span className="text-zinc-500">{options.accentName}</span></div><div className="flex flex-wrap items-center gap-1.5">{ACCENT_PRESETS.map(p => { const on = options.accentColor.toLowerCase() === p.color.toLowerCase(); return <button key={p.color} type="button" title={p.name} onClick={() => patch({ accentColor: p.color, accentName: p.name }, "appearance")} className="h-5 w-5 rounded-full border-2 transition hover:scale-110" style={{ background: p.color, borderColor: on ? "#ffffff" : "rgba(255,255,255,0.16)", boxShadow: on ? `0 0 10px ${p.color}` : "none" }} />; })}<label title="Color libre" className="relative h-5 w-5 cursor-pointer overflow-hidden rounded-full border border-white/25 bg-[conic-gradient(#ef4444,#eab308,#22c55e,#06b6d4,#8b5cf6,#ef4444)]"><input type="color" value={options.accentColor} onChange={e => patch({ accentColor: e.target.value, accentName: "Personalizado" }, "appearance")} className="absolute inset-0 cursor-pointer opacity-0" /></label></div></div>
                  <SwitchRow label="Fondo cósmico" checked={options.cosmicBg} onChange={v => patch({ cosmicBg: v }, "appearance")} />
                  <div className="grid grid-cols-4 gap-1.5">{COSMIC_PRESETS.map(cp => <button key={cp.id} type="button" disabled={!options.cosmicBg} onClick={() => patch({ cosmicPreset: cp.id }, "appearance")} className="rounded-lg border p-1 text-center transition disabled:opacity-35" style={{ borderColor: options.cosmicPreset === cp.id ? "var(--nx-accent)" : "rgba(255,255,255,0.08)", background: "#0d0d12" }}><span className="block h-3.5 w-full rounded" style={{ background: cp.preview }} /><span className="mt-0.5 block text-[10px] text-zinc-300">{cp.label}</span></button>)}</div>
                  <div className="grid grid-cols-2 gap-2">{(["modern", "classic"] as const).map(lm => <button key={lm} type="button" onClick={() => patch({ layoutMode: lm }, "appearance")} className="h-8 rounded-lg border text-[11.5px] font-medium transition" style={pillStyle(options.layoutMode === lm)}>{lm === "modern" ? "Moderno" : "Clásico"}</button>)}</div>
                  <div className="relative flex h-14 items-center gap-2.5 overflow-hidden rounded-xl border border-white/[0.1] p-2" style={{ background: pvBg }}><div className="pointer-events-none absolute inset-0" style={{ background: pvCosmic }} /><div className={`relative z-10 h-full rounded-lg border border-white/15 bg-black/25 ${options.layoutMode === "classic" ? "w-14" : "w-7"}`} /><div className="relative z-10 flex flex-1 items-center justify-between"><span className="inline-flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: options.theme === "light" ? "#0f172a" : "#f4f4f5" }}><Sparkles className="h-3.5 w-3.5" style={{ color: "var(--nx-accent)" }} />Vista previa</span><span className="rounded-md px-2.5 py-0.5 text-[10px] font-semibold text-white" style={{ background: "var(--nx-accent)" }}>Jugar</span></div></div>
                </>)}
                {view === "audioWindow" && (<>
                  <div><p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--nx-accent-hover)" }}>¡Hola, {safeName}!</p><h1 className="font-display mt-0.5 text-[23px] font-bold text-white">Sonido y ventana</h1></div>
                  <SwitchRow label="Música de fondo" checked={options.musicEnabled} onChange={v => patch({ musicEnabled: v }, "audioWindow")} />
                  <div className="rounded-xl border border-white/[0.07] bg-[#0d0d12] px-3.5 py-3"><div className="mb-2 flex justify-between text-[11.5px]"><span className="inline-flex items-center gap-1.5 text-zinc-300"><Music className="h-3.5 w-3.5 text-zinc-400" />Volumen</span><span className="font-mono text-zinc-200">{options.musicVolume}%</span></div><input type="range" min={0} max={100} value={options.musicVolume} disabled={!options.musicEnabled} onChange={e => patch({ musicVolume: Number(e.target.value) }, "audioWindow")} className="nx-slider w-full disabled:opacity-35" /></div>
                  <SwitchRow label="Iniciar maximizado" checked={options.startMaximized} onChange={v => patch({ startMaximized: v }, "audioWindow")} />
                  <div className="space-y-1.5"><span className="block text-[11px] font-medium text-zinc-300">Al abrir Minecraft</span><div className="grid grid-cols-3 gap-2">{LAUNCH_BEHAVIORS.map(b => <button key={b.id} type="button" onClick={() => patch({ launchBehavior: b.id }, "audioWindow")} className="h-9 rounded-xl border text-[11.5px] font-medium transition" style={pillStyle(options.launchBehavior === b.id)}>{b.label}</button>)}</div></div>
                </>)}
                {view === "game" && (<>
                  <div><h1 className="font-display text-[23px] font-bold text-white">Juego</h1><p className="mt-0.5 text-[12px] text-zinc-400">Valores seguros por defecto.</p></div>
                  <div className="rounded-xl border border-white/[0.07] bg-[#0d0d12] px-3.5 py-3"><div className="mb-2 flex justify-between text-[11.5px]"><span className="inline-flex items-center gap-1.5 text-zinc-300"><Cpu className="h-3.5 w-3.5 text-zinc-400" />Memoria RAM</span><span className="font-mono font-semibold text-white">{options.memoryGb} GB</span></div><input type="range" min={2} max={16} step={0.5} value={options.memoryGb} onChange={e => patch({ memoryGb: Number(e.target.value) }, "game")} className="nx-slider w-full" /><div className="mt-2.5 flex gap-1.5">{RAM_PRESETS_GB.map(gb => <button key={gb} type="button" onClick={() => patch({ memoryGb: gb }, "game")} className="h-7 flex-1 rounded-lg border text-[11px] font-medium transition" style={pillStyle(options.memoryGb === gb)}>{gb} GB</button>)}</div></div>
                  <SwitchRow label="Java automático" checked={options.autoManageJava} onChange={v => patch({ autoManageJava: v }, "game")} />
                  <div className="space-y-1.5"><span className="block text-[11px] font-medium text-zinc-300">Cargador por defecto</span><div className="flex flex-wrap gap-1.5">{LOADERS.map(ld => <button key={ld} type="button" onClick={() => patch({ defaultLoader: ld }, "game")} className="h-7 rounded-lg border px-2.5 text-[11px] font-medium transition" style={pillStyle(options.defaultLoader === ld)}>{ld}</button>)}</div></div>
                  <div className="grid grid-cols-2 gap-2"><SwitchRow label="Snapshots" checked={options.showSnapshots} onChange={v => patch({ showSnapshots: v }, "game")} /><div className="flex flex-col justify-center rounded-xl border border-white/[0.07] bg-[#0d0d12] px-2.5 py-1.5"><span className="mb-1 text-[10.5px] text-zinc-400">Descargas paralelas</span><div className="grid grid-cols-4 gap-1">{DOWNLOAD_PRESETS.map(n => <button key={n} type="button" onClick={() => patch({ concurrentDownloads: n }, "game")} className="h-6 rounded border text-[10.5px] font-semibold transition" style={pillStyle(options.concurrentDownloads === n)}>{n}</button>)}</div></div></div>
                </>)}
                {view === "summary" && (<>
                  <div><h1 className="font-display text-[23px] font-bold text-white">Resumen</h1><p className="mt-0.5 text-[12px] text-zinc-400">Revisa tus elecciones antes de instalar.</p></div>
                  <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d12]">{rows.map((r, ri) => <div key={ri} className="flex items-center justify-between gap-2 px-3 py-2"><div className="min-w-0"><div className="flex items-center gap-1.5"><span className="text-[11px] font-semibold text-zinc-200">{r.label}</span>{r.def && <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[9.5px] text-zinc-400">Valor por defecto</span>}</div><p className="truncate text-[11px] text-zinc-400">{r.value}</p></div><button type="button" onClick={() => { setErrorMsg(null); setBackToSum(true); setView(r.step); }} className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-white/[0.09] px-2 text-[10.5px] font-medium text-zinc-300 hover:border-white/20 hover:text-white"><Pencil className="h-2.5 w-2.5" />Editar</button></div>)}</div>
                </>)}
                {view === "installing" && (<div className="space-y-4"><div><p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--nx-accent-hover)" }}>Instalando Noxen</p><h1 className="font-display mt-1 text-[23px] font-bold text-white">{progress.stage}</h1></div><div className="space-y-2"><div className="h-2.5 w-full overflow-hidden rounded-full border border-white/[0.08] bg-[#14141a]"><div className="nx-progress-shimmer h-full rounded-full transition-all duration-200" style={{ width: `${progress.percent}%`, boxShadow: "0 0 12px var(--nx-accent-glow)" }} /></div><div className="flex justify-between text-[11px] text-zinc-400"><span className="max-w-[280px] truncate">{progress.detail}</span><span className="font-mono font-semibold text-white">{progress.percent}%</span></div></div><div className="rounded-xl border border-white/[0.07] bg-[#0d0d12] px-3.5 py-2.5 text-[11.5px] text-zinc-400">{INSTALL_TIPS[tipIdx]}</div></div>)}
                {view === "finished" && (<div className="flex flex-col items-start gap-3.5"><div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400"><Check className="h-6 w-6 stroke-[2.5]" /></div><div><h1 className="font-display text-[25px] font-bold text-white">¡Todo listo, {safeName}!</h1><p className="mt-1 text-[12.5px] text-zinc-400">Noxen ya está instalado en tu equipo.</p></div><div className="w-full space-y-2"><button type="button" role="checkbox" aria-checked={launchOnFinish} onClick={() => setLaunchOnFinish(v => !v)} className="flex w-full items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#0d0d12] px-3.5 py-2.5 text-left"><span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border transition" style={{ background: launchOnFinish ? "var(--nx-accent)" : "#141419", borderColor: launchOnFinish ? "var(--nx-accent)" : "rgba(255,255,255,0.22)" }}>{launchOnFinish && <Check className="h-3 w-3 stroke-[3] text-white" />}</span><span className="text-[12px] font-medium text-zinc-200">Ejecutar Noxen al finalizar</span></button><button type="button" onClick={() => void invoke("open_install_dir", { installDir: options.installDir }).catch(e => setErrorMsg(String(e)))} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.1] bg-[#16161d] px-3.5 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.08]"><FolderOpen className="h-3.5 w-3.5 text-zinc-400" />Abrir carpeta</button></div></div>)}
                {view === "uninstall" && (<div className="space-y-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/15 text-red-400"><Trash2 className="h-5 w-5" /></div><h1 className="font-display text-[24px] font-bold text-white">Desinstalar Noxen</h1><p className="text-[12.5px] leading-relaxed text-zinc-400">Se eliminará el programa, accesos directos y registro de <span className="font-mono text-zinc-200">{info?.installedDir ?? info?.defaultDir}</span>.</p></div>)}
                {view === "uninstalling" && (<div className="space-y-3"><h1 className="font-display text-[22px] font-bold text-white">{progress.stage}</h1><div className="h-2.5 w-full overflow-hidden rounded-full border border-white/[0.08] bg-[#14141a]"><div className="h-full rounded-full bg-red-500 transition-all duration-200" style={{ width: `${progress.percent}%` }} /></div><div className="flex justify-between text-[11px] text-zinc-400"><span className="truncate">{progress.detail}</span><span className="font-mono text-red-400">{progress.percent}%</span></div></div>)}
                {view === "uninstalled" && (<div className="space-y-3"><div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400"><Check className="h-6 w-6" /></div><h1 className="font-display text-[24px] font-bold text-white">Hasta pronto</h1><p className="text-[12.5px] text-zinc-400">Noxen y sus accesos directos han sido eliminados.</p></div>)}
              </div>
            </div>
            {curStep && <div className="flex h-6 shrink-0 items-center justify-center gap-2">{STEPS.map((st, idx) => <span key={st.id} className="group relative flex h-4 items-center"><span className="h-1.5 rounded-full transition-all duration-200" style={{ width: st.id === view ? 20 : 6, background: st.id === view ? "var(--nx-accent)" : idx < stepIdx ? "rgba(var(--nx-accent-rgb),0.55)" : "rgba(255,255,255,0.16)" }} /><span className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded border border-white/10 bg-[#14141a] px-1.5 py-0.5 text-[9.5px] text-zinc-200 opacity-0 transition group-hover:opacity-100">{st.label}</span></span>)}</div>}
            <footer className="relative flex h-[60px] shrink-0 items-center justify-between gap-2 border-t border-white/[0.06] px-5">
              <div className="flex items-center gap-2">
                {curStep && stepIdx > 0 && <button type="button" onClick={goBack} className="h-9 rounded-xl border border-white/[0.12] px-3.5 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.06]">Volver</button>}
                {curStep?.skippable && !backToSum && <button type="button" onClick={goSkip} className="h-9 rounded-xl px-2.5 text-[12px] font-medium text-zinc-400 hover:text-white">Omitir</button>}
              </div>
              <div className="flex items-center gap-2">
                {view !== "finished" && view !== "uninstalled" && <button type="button" disabled={isBusy} onClick={() => appWindow.close()} className="h-9 rounded-xl border border-white/[0.08] bg-[#16161d] px-3.5 text-[12px] font-medium text-zinc-300 hover:bg-white/[0.08] disabled:pointer-events-none disabled:opacity-35">Cancelar</button>}
                {curStep && view !== "welcome" && <button type="button" disabled={!canNext} onClick={goNext} className="inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-[12px] font-semibold text-white transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40" style={{ background: "var(--nx-accent)", boxShadow: "0 6px 20px var(--nx-accent-glow)" }}>{view === "summary" && <Download className="h-3.5 w-3.5" />}{view === "summary" ? "Instalar Noxen" : backToSum ? "Guardar y volver" : "Continuar"}</button>}
                {view === "finished" && <button type="button" onClick={() => void doFinish()} className="inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-[12px] font-semibold text-white transition hover:brightness-110" style={{ background: "var(--nx-accent)", boxShadow: "0 6px 20px var(--nx-accent-glow)" }}><Play className="h-3.5 w-3.5 fill-current" />Finalizar</button>}
                {view === "uninstall" && <button type="button" onClick={() => void doUninstall()} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-4 text-[12px] font-semibold text-white hover:bg-red-500"><Trash2 className="h-3.5 w-3.5" />Desinstalar</button>}
                {view === "uninstalled" && <button type="button" onClick={() => void invoke("finish_uninstall_and_exit", { installDir: uninstalledDir })} className="h-9 rounded-xl border border-white/10 bg-[#18181f] px-4 text-[12px] font-semibold text-white hover:bg-white/15">Cerrar</button>}
              </div>
              <span className="pointer-events-none absolute bottom-1 right-3 font-mono text-[9.5px] text-zinc-600">{info?.version ?? "0.1.3"}</span>
            </footer>
          </section>
        </main>
      </div>
    </div>
  );
}
