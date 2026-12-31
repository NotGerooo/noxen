import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import NoxenLogo from "./NoxenLogo";
import type { AppUpdateInfo } from "./UpdateModal";
import {
  Bell, CheckCircle2, Coffee, Copy, ExternalLink, Eye, FileText, FolderOpen, Keyboard, Volume2,
  HardDrive, Info, Palette, Pipette, RefreshCw, RotateCcw, Settings, SlidersHorizontal, Trash2
} from "lucide-react";
import {
  type AppIconStyle, ACCENT_PRESETS, COSMIC_PRESETS, DEFAULT_UI_SETTINGS, UiSettings,
  applyAppearanceToDom, loadUiSettings, resolveEffectiveTheme, saveUiSettings
} from "./settingsStore";
import { bootCache } from "./preloadCache";
import {
  SettingsNavGroup, SettingsPanel, SettingsRow, SettingsSelect,
  SettingsShell, SettingsSlider, SettingsSubheader, SettingsSwitch
} from "./SettingsPrimitives";
import { APP_VERSION } from "./appVersion";
import { ambientMusic } from "./ambientMusic";
import GameOptionsGraphics from "./GameOptionsGraphics";
import GameOptionsAudio from "./GameOptionsAudio";
import GameOptionsControls from "./GameOptionsControls";
import { entriesToMap, type OptionsEntry } from "./optionsTxtHelpers";

type SettingsTab = "general" | "appearance" | "java" | "defaults" | "gameGraphics" | "gameAudio" | "gameControls" | "storage" | "notifications" | "about";
type GroupKey = "launcher" | "runtime" | "gameOpts" | "system";

interface LauncherSettings {
  theme: string; memory_mb: number; java_path: string | null; jvm_args?: string;
  concurrent_downloads?: number; auto_manage_java?: boolean; default_width?: number;
  default_height?: number; start_fullscreen?: boolean; pre_launch_hook?: string;
  post_exit_hook?: string; verify_integrity?: boolean; hide_username_in_logs?: boolean;
}
interface JavaInfo { installed: boolean; path: string | null; version: string | null; details: string; }
interface SettingsModalProps { username: string; onChangeUsername: (name: string) => void; onClose: () => void; onToast: (message: string) => void; onUpdateFound?: (update: AppUpdateInfo) => void; }

const TAB_META: Record<SettingsTab, { label: string; subtitle: string }> = {
  general: { label: "General", subtitle: "Perfil, comportamiento al iniciar y descargas" },
  appearance: { label: "Apariencia", subtitle: "Tema, acento, diseño y fondo cósmico" },
  java: { label: "Java y RAM", subtitle: "Entorno de ejecución, memoria y argumentos JVM" },
  defaults: { label: "Juego y Ventana", subtitle: "Resolución, pantalla completa, loader y hooks" },
  gameGraphics: { label: "Gráficos", subtitle: "Preferencias globales aplicadas solo a instancias nuevas" },
  gameAudio: { label: "Música y sonido", subtitle: "Volúmenes globales aplicados solo a instancias nuevas" },
  gameControls: { label: "Controles", subtitle: "Ratón y teclas globales para instancias nuevas" },
  storage: { label: "Almacenamiento", subtitle: "Carpeta de datos, caché e integridad" },
  notifications: { label: "Avisos y Privacidad", subtitle: "Notificaciones del launcher y protección en consola" },
  about: { label: "Acerca de", subtitle: "Versión, diagnóstico técnico y actualizaciones" }
};
const RES_PRESETS = [{ label: "720p", w: 1280, h: 720 }, { label: "900p", w: 1600, h: 900 }, { label: "1080p", w: 1920, h: 1080 }, { label: "1440p", w: 2560, h: 1440 }];
const RAM_PRESETS = [2048, 4096, 6144, 8192, 12288, 16384].map(v => ({ label: `${v / 1024} GB`, value: v }));

export default function SettingsModal({ username, onChangeUsername, onClose, onToast, onUpdateFound }: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>("general");
  const [openGroups, setOpenGroups] = useState<Record<GroupKey, boolean>>({ launcher: true, runtime: true, gameOpts: true, system: true });
  const [ui, setUi] = useState<UiSettings>(() => loadUiSettings());
  const [hexDraft, setHexDraft] = useState(() => loadUiSettings().accentColor.toUpperCase());
  const [localUsername, setLocalUsername] = useState(username);
  const [memoryMb, setMemoryMb] = useState(4096);
  const [javaPath, setJavaPath] = useState("");
  const [javaInfo, setJavaInfo] = useState<JavaInfo | null>(null);
  const [directory, setDirectory] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [validating, setValidating] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [copyingDiag, setCopyingDiag] = useState(false);
  const [syncingIcons, setSyncingIcons] = useState(false);
  const [uninstallerAvailable, setUninstallerAvailable] = useState(false);
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const [globalOptDraft, setGlobalOptDraft] = useState<Record<string, string>>({});
  const [keyListening, setKeyListening] = useState(false);

  useEffect(() => { invoke<boolean>("is_uninstaller_available").then(setUninstallerAvailable).catch(() => setUninstallerAvailable(false)); }, []);
  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      try {
        const [loaded, dir, gOpts] = await Promise.all([invoke<LauncherSettings>("load_launcher_settings"), invoke<string>("get_game_directory"), invoke<OptionsEntry[]>("load_global_game_options").catch(() => [] as OptionsEntry[])]);
        if (!active) return;
        setMemoryMb(loaded.memory_mb || 4096);
        setJavaPath(loaded.java_path ?? "");
        setDirectory(dir); setGlobalOptDraft(entriesToMap(gOpts));
        setUi(prev => ({
          ...prev, jvmArgs: loaded.jvm_args ?? prev.jvmArgs, concurrentDownloads: loaded.concurrent_downloads ?? prev.concurrentDownloads,
          autoManageJava: loaded.auto_manage_java ?? prev.autoManageJava, defaultWidth: loaded.default_width ?? prev.defaultWidth,
          defaultHeight: loaded.default_height ?? prev.defaultHeight, startFullscreen: loaded.start_fullscreen ?? prev.startFullscreen,
          preLaunchHook: loaded.pre_launch_hook ?? prev.preLaunchHook, postExitHook: loaded.post_exit_hook ?? prev.postExitHook,
          verifyIntegrity: loaded.verify_integrity ?? prev.verifyIntegrity, hideUsernameInLogs: loaded.hide_username_in_logs ?? prev.hideUsernameInLogs
        }));
        setDirty(false);
        const java = loaded.java_path ? await invoke<JavaInfo>("validate_java", { path: loaded.java_path }).catch(() => invoke<JavaInfo>("detect_java")) : await invoke<JavaInfo>("detect_java");
        if (active) setJavaInfo(java);
      } catch (err) { console.error(err); }
    };
    void loadAll();
    return () => { active = false; };
  }, []);
  useEffect(() => { applyAppearanceToDom(ui); setHexDraft(ui.accentColor.toUpperCase()); }, [ui]);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !keyListening) onClose(); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [onClose, keyListening]);

  const toggleGroup = (k: GroupKey) => setOpenGroups(prev => ({ ...prev, [k]: !prev[k] }));
  const updateUi = <K extends keyof UiSettings>(key: K, value: UiSettings[K]) => { setDirty(true); setUi(prev => ({ ...prev, [key]: value })); };
  const resetUiKey = <K extends keyof UiSettings>(key: K) => updateUi(key, DEFAULT_UI_SETTINGS[key]);
  const setGlobalOpt = (k: string, v: string) => { setDirty(true); setGlobalOptDraft(prev => prev[k] === v ? prev : ({ ...prev, [k]: v })); };
  const clearGlobalOpt = (k: string) => { setDirty(true); setGlobalOptDraft(prev => { const n = { ...prev }; delete n[k]; return n; }); };
  const copyTextSafe = async (txt: string) => { try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(txt); return true; } } catch {} try { await invoke("copy_text_to_clipboard", { text: txt }); return true; } catch { return false; } };

  const handleSave = async () => {
    setSaving(true);
    try {
      const clampedW = Math.max(640, Math.min(7680, Math.round(ui.defaultWidth || 1280)));
      const clampedH = Math.max(480, Math.min(4320, Math.round(ui.defaultHeight || 720)));
      const normalizedUi: UiSettings = { ...ui, defaultWidth: clampedW, defaultHeight: clampedH };
      const effective = resolveEffectiveTheme(normalizedUi.theme);
      const backendTheme = effective === "dark" ? "graphite" : "pure-black";
      await invoke("save_global_game_options", { entries: Object.entries(globalOptDraft).map(([key, value]) => ({ key, value })) });
      await invoke("save_launcher_settings", { settings: { theme: backendTheme, memory_mb: memoryMb, java_path: javaPath.trim() || null, jvm_args: normalizedUi.jvmArgs, concurrent_downloads: normalizedUi.concurrentDownloads, auto_manage_java: normalizedUi.autoManageJava, default_width: clampedW, default_height: clampedH, start_fullscreen: normalizedUi.startFullscreen, pre_launch_hook: normalizedUi.preLaunchHook, post_exit_hook: normalizedUi.postExitHook, verify_integrity: normalizedUi.verifyIntegrity, hide_username_in_logs: normalizedUi.hideUsernameInLogs } });
      setUi(normalizedUi); saveUiSettings(normalizedUi); applyAppearanceToDom(normalizedUi);
      const cleanName = localUsername.replace(/[^a-zA-Z0-9_]/g, "").trim() || "Player";
      setLocalUsername(cleanName); onChangeUsername(cleanName); setDirty(false);
      window.dispatchEvent(new CustomEvent("noxen-settings-updated")); window.dispatchEvent(new CustomEvent("noxen-icon-style-updated"));
      void invoke("sync_windows_app_icons", { style: normalizedUi.appIconStyle ?? "gradient", forceRefresh: false }).catch(() => {});
      onToast("Ajustes guardados y aplicados");
    } catch (err) { onToast(`Error al guardar: ${String(err)}`); } finally { setSaving(false); }
  };
  const handleResetAppearance = () => {
    setDirty(true);
    setUi(prev => ({ ...prev, theme: DEFAULT_UI_SETTINGS.theme, accentColor: DEFAULT_UI_SETTINGS.accentColor, accentName: DEFAULT_UI_SETTINGS.accentName, accentStrength: DEFAULT_UI_SETTINGS.accentStrength, widgetTransparency: DEFAULT_UI_SETTINGS.widgetTransparency, layoutMode: DEFAULT_UI_SETTINGS.layoutMode, cosmicBg: DEFAULT_UI_SETTINGS.cosmicBg, cosmicPreset: DEFAULT_UI_SETTINGS.cosmicPreset, cosmicIntensity: DEFAULT_UI_SETTINGS.cosmicIntensity }));
    onToast("Apariencia restablecida (pulsa Guardar cambios para confirmar)");
  };
  const checkJava = async () => {
    setValidating(true);
    try { const info = javaPath.trim() ? await invoke<JavaInfo>("validate_java", { path: javaPath.trim() }) : await invoke<JavaInfo>("detect_java"); setJavaInfo(info); onToast(info.installed ? "Java verificado correctamente" : "No se encontró Java válido"); }
    catch (err) { onToast(String(err)); } finally { setValidating(false); }
  };
  const browseJava = async () => {
    try { const picked = await invoke<string | null>("pick_java_executable"); if (picked) { setJavaPath(picked); setDirty(true); const info = await invoke<JavaInfo>("validate_java", { path: picked }); setJavaInfo(info); onToast(info.installed ? "Java seleccionado y validado" : "El archivo seleccionado no es un Java válido"); } }
    catch (err) { onToast(String(err)); }
  };
  const clearCache = () => {
    const keys = Object.keys(localStorage).filter(k => k.startsWith("noxen-cache") || k.startsWith("modrinth-") || k.startsWith("noxen-mc-") || k === "noxen-official-textures-v2");
    keys.forEach(k => localStorage.removeItem(k)); bootCache.versions = null; bootCache.updatesByInstance = {};
    onToast(`Caché temporal limpiada (${keys.length} entradas)`);
  };
  const checkUpdatesFromGithub = async () => {
    if (checkingUpdate) return; setCheckingUpdate(true);
    try { const upd = await invoke<AppUpdateInfo | null>("check_app_update"); if (upd) { onClose(); onUpdateFound?.(upd); } else onToast("Ya tienes la última versión de Noxen instalada"); }
    catch { onToast("No se pudo consultar GitHub en este momento"); } finally { setCheckingUpdate(false); }
  };
  const handleSyncWindowsIcons = async (targetStyle?: AppIconStyle, forceRefresh = true) => {
    if (syncingIcons) return; const useStyle = targetStyle ?? ui.appIconStyle ?? "gradient"; setSyncingIcons(true);
    try { const msg = await invoke<string>("sync_windows_app_icons", { style: useStyle, forceRefresh }); saveUiSettings({ ...loadUiSettings(), appIconStyle: useStyle }); localStorage.setItem("noxen-last-icon-sync-ver", APP_VERSION); window.dispatchEvent(new CustomEvent("noxen-icon-style-updated")); onToast(msg); }
    catch (err) { onToast(String(err)); } finally { setSyncingIcons(false); }
  };
  const handleCopyDiag = async () => {
    if (copyingDiag) return; setCopyingDiag(true);
    try { const report = await invoke<string>("collect_diagnostic_report", { instanceId: null }); onToast((await copyTextSafe(report)) ? "Diagnóstico técnico copiado al portapapeles" : "No se pudo copiar al portapapeles"); }
    catch (err) { onToast(String(err)); } finally { setCopyingDiag(false); }
  };

  const activeMeta = TAB_META[tab];
  const effTheme = resolveEffectiveTheme(ui.theme);
  const previewBg = effTheme === "light" ? "#eef0f6" : effTheme === "dark" ? "#161822" : "#07070a";
  const def = DEFAULT_UI_SETTINGS;

  return (
    <SettingsShell
      sidebarTitle="Ajustes"
      sidebarMeta="Preferencias globales"
      sidebarNav={
        <>
          <SettingsNavGroup label="Launcher" icon={<Settings size={13} />} expanded={openGroups.launcher} onToggle={() => toggleGroup("launcher")} activeId={tab} onSelect={id => setTab(id as SettingsTab)} items={[{ id: "general", label: "General", icon: <Settings size={15} /> }, { id: "appearance", label: "Apariencia", icon: <Palette size={15} /> }]} />
          <SettingsNavGroup label="Ejecución" icon={<Coffee size={13} />} expanded={openGroups.runtime} onToggle={() => toggleGroup("runtime")} activeId={tab} onSelect={id => setTab(id as SettingsTab)} items={[{ id: "java", label: "Java y RAM", icon: <Coffee size={15} /> }, { id: "defaults", label: "Juego y Ventana", icon: <SlidersHorizontal size={15} /> }]} />
          <SettingsNavGroup label="Ajustes del juego" icon={<Eye size={13} />} expanded={openGroups.gameOpts} onToggle={() => toggleGroup("gameOpts")} activeId={tab} onSelect={id => setTab(id as SettingsTab)} items={[{ id: "gameGraphics", label: "Gráficos", icon: <Eye size={15} /> }, { id: "gameAudio", label: "Música y sonido", icon: <Volume2 size={15} /> }, { id: "gameControls", label: "Controles", icon: <Keyboard size={15} /> }]} />
          <SettingsNavGroup label="Sistema" icon={<HardDrive size={13} />} expanded={openGroups.system} onToggle={() => toggleGroup("system")} activeId={tab} onSelect={id => setTab(id as SettingsTab)} items={[{ id: "storage", label: "Almacenamiento", icon: <HardDrive size={15} /> }, { id: "notifications", label: "Avisos y Privacidad", icon: <Bell size={15} /> }, { id: "about", label: "Acerca de", icon: <Info size={15} /> }]} />
        </>
      }
      sidebarFooter={<><span>Noxen {APP_VERSION} Beta</span><span>Tauri v2 · Desktop</span></>}
      title={activeMeta.label} description={activeMeta.subtitle} onClose={onClose}
      onSave={() => void handleSave()} saving={saving} cancelLabel="Cancelar"
      footerLeft={<>{tab === "appearance" && <button type="button" className="sk-btn-secondary" onClick={handleResetAppearance}><RotateCcw size={13} /> Restablecer apariencia</button>}{dirty && <span className="sk-unsaved-badge">Cambios sin guardar</span>}</>}
    >
      {tab === "general" && (
        <SettingsPanel>
          <SettingsSubheader label="Perfil local" />
          <SettingsRow title="Nombre de jugador" description="Se usa en el perfil local y al iniciar tus instancias" modified={localUsername !== username} onReset={() => setLocalUsername(username)}>
            <input className="sk-input" style={{ width: 190 }} value={localUsername} maxLength={16} onChange={e => { setDirty(true); setLocalUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, "")); }} />
          </SettingsRow>
          <SettingsSubheader label="Ventana y comportamiento" />
          <SettingsRow title="Iniciar maximizado" description="Abre la ventana de Noxen maximizada al arrancar" modified={(ui.startMaximized ?? true) !== (def.startMaximized ?? true)} onReset={() => resetUiKey("startMaximized")}>
            <SettingsSwitch checked={ui.startMaximized ?? true} onChange={v => updateUi("startMaximized", v)} label="Iniciar maximizado" />
          </SettingsRow>
          <SettingsRow title="Al iniciar Minecraft" description="Minimiza u oculta el launcher y lo restaura al cerrar el juego" modified={ui.launchBehavior !== def.launchBehavior} onReset={() => resetUiKey("launchBehavior")}>
            <SettingsSelect minWidth={210} value={ui.launchBehavior} onChange={val => updateUi("launchBehavior", val as UiSettings["launchBehavior"])} options={[{ value: "minimize", label: "Minimizar launcher" }, { value: "hide", label: "Ocultar en segundo plano" }, { value: "keep", label: "Mantener abierto" }]} />
          </SettingsRow>
          <SettingsSubheader label="Audio" />
          <SettingsRow title="Música de fondo" description="Pads ambient suaves en el menú del launcher" modified={ui.musicEnabled !== def.musicEnabled} onReset={() => { const next = !!def.musicEnabled; updateUi("musicEnabled", next); if (next) { ambientMusic.start(); ambientMusic.fadeTo((ui.musicVolume ?? 25) / 100, 600); } else { ambientMusic.fadeTo(0, 450); } }}>
            <SettingsSwitch checked={!!ui.musicEnabled} onChange={next => { updateUi("musicEnabled", next); if (next) { ambientMusic.start(); ambientMusic.fadeTo((ui.musicVolume ?? 25) / 100, 600); } else { ambientMusic.fadeTo(0, 450); } }} label="Música de fondo" />
          </SettingsRow>
          <SettingsRow title="Volumen de música" description="Ajusta el nivel de la música ambient en vivo" vertical modified={(ui.musicVolume ?? 25) !== (def.musicVolume ?? 25)} onReset={() => { const v = def.musicVolume ?? 25; updateUi("musicVolume", v); if (ui.musicEnabled) ambientMusic.setVolume(v / 100); }}>
            <SettingsSlider value={ui.musicVolume ?? 25} min={0} max={100} step={1} formatValue={v => `${Math.round(v)}%`} onChange={vol => { updateUi("musicVolume", vol); if (ui.musicEnabled) { if (!ambientMusic.isPlaying() && vol > 0) ambientMusic.start(); ambientMusic.setVolume(vol / 100); } }} />
          </SettingsRow>
          <SettingsSubheader label="Descargas y fuentes" />
          <SettingsRow title="Descargas paralelas" description="Hilos simultáneos al descargar librerías y modpacks" modified={ui.concurrentDownloads !== def.concurrentDownloads} onReset={() => resetUiKey("concurrentDownloads")}>
            <SettingsSelect minWidth={210} value={String(ui.concurrentDownloads)} onChange={val => updateUi("concurrentDownloads", Number(val))} options={[{ value: "4", label: "4 hilos" }, { value: "8", label: "8 hilos (Recomendado)" }, { value: "12", label: "12 hilos" }, { value: "16", label: "16 hilos" }]} />
          </SettingsRow>
          <SettingsRow title="Mostrar versiones Snapshot" description="Incluye snapshots semanales al crear instancias" modified={ui.showSnapshots !== def.showSnapshots} onReset={() => resetUiKey("showSnapshots")}>
            <SettingsSwitch checked={ui.showSnapshots} onChange={v => updateUi("showSnapshots", v)} label="Mostrar versiones Snapshot" />
          </SettingsRow>
          <SettingsRow title="Clave API de CurseForge (opcional)" description="Déjalo vacío para usar el proxy público automático" modified={!!(ui.curseforgeApiKey && ui.curseforgeApiKey !== (def.curseforgeApiKey ?? ""))} onReset={() => resetUiKey("curseforgeApiKey")}>
            <input className="sk-input" type="password" style={{ width: 210 }} placeholder="Opcional ($2a$10$...)" value={ui.curseforgeApiKey ?? ""} onChange={e => updateUi("curseforgeApiKey", e.target.value)} />
          </SettingsRow>
        </SettingsPanel>
      )}
      {tab === "appearance" && (
        <>
          <div className={`sk-preview-stage ${ui.cosmicBg ? "cosmic" : ""}`} style={{ ["--prev-bg" as string]: previewBg, ["--prev-glow" as string]: `${ui.accentColor}38` }}>
            <div className="sk-preview-rail"><div className="sk-preview-dot" style={{ background: ui.accentColor }} /><div className="sk-preview-dot muted" /><div className="sk-preview-dot muted" /></div>
            <div className="sk-preview-center"><div className="sk-preview-bar" style={{ width: "55%" }} /><div className="sk-preview-bar" style={{ width: "32%", opacity: 0.5 }} /><div className="sk-preview-cards"><span /><span /><span /></div></div>
            {ui.layoutMode === "modern" && <div className="sk-preview-right"><div className="sk-preview-bar" style={{ width: "70%" }} /><div className="sk-preview-bar" style={{ width: "90%", opacity: 0.35 }} /><div className="sk-preview-bar" style={{ width: "60%", opacity: 0.35 }} /></div>}
          </div>
          <SettingsPanel>
            <SettingsSubheader label="Tema y color" />
            <SettingsRow title="Tema" description={ui.theme === "system" ? "Sigue la configuración de tu sistema" : `Modo ${ui.theme.toUpperCase()} activo`} modified={ui.theme !== def.theme} onReset={() => resetUiKey("theme")}>
              <div className="sk-theme-grid">
                {([{ id: "system", label: "Sistema" }, { id: "light", label: "Claro" }, { id: "dark", label: "Oscuro" }, { id: "oled", label: "OLED" }] as const).map(item => (
                  <button key={item.id} type="button" className={`sk-theme-tile ${ui.theme === item.id ? "active" : ""}`} onClick={() => updateUi("theme", item.id)}><div className={`sk-theme-thumb ${item.id}`}>{item.id === "system" && (<svg className="sk-theme-system-svg" viewBox="0 0 64 40" preserveAspectRatio="none" aria-hidden="true"><defs><clipPath id="nx-theme-sys-clip"><rect x="0" y="0" width="64" height="40" rx="6" ry="6" /></clipPath></defs><g clipPath="url(#nx-theme-sys-clip)"><rect x="0" y="0" width="64" height="40" fill="#000000" /><polygon points="0,0 64,0 0,40" fill="#ffffff" /></g></svg>)}</div><span>{item.label}</span></button>
                ))}
              </div>
            </SettingsRow>
            <SettingsRow title="Acento de color" description={`${ui.accentName} (${ui.accentColor.toUpperCase()})`} modified={ui.accentColor.toLowerCase() !== def.accentColor.toLowerCase()} onReset={() => { updateUi("accentColor", def.accentColor); updateUi("accentName", def.accentName); }}>
              <div className="sk-accent-row">
                {ACCENT_PRESETS.map(preset => (<button key={preset.color} type="button" className={`sk-accent-swatch ${ui.accentColor.toLowerCase() === preset.color ? "active" : ""}`} style={{ background: preset.color }} title={preset.name} onClick={() => { updateUi("accentColor", preset.color); updateUi("accentName", preset.name); }} />))}
                <label className="sk-accent-custom" title="Selector libre de color"><Pipette size={12} /><input type="color" value={ui.accentColor} onChange={e => { updateUi("accentColor", e.target.value); updateUi("accentName", "Personalizado"); }} /></label>
                <input className="sk-input" style={{ width: 86, height: 28, fontSize: 11.5, fontFamily: "Consolas, monospace", padding: "0 8px" }} maxLength={7} value={hexDraft} onChange={e => { const raw = e.target.value.toUpperCase(); const v = raw.startsWith("#") ? raw : `#${raw}`; if (/^#[0-9A-F]{0,6}$/.test(v)) { setHexDraft(v); if (v.length === 7) { updateUi("accentColor", v.toLowerCase()); updateUi("accentName", "Personalizado"); } } }} title="Código HEX personalizado" />
              </div>
            </SettingsRow>
            <SettingsRow title="Fuerza del acento" description="Refuerza el brillo, bordes y contraste del color acento" vertical modified={(ui.accentStrength ?? 120) !== (def.accentStrength ?? 120)} onReset={() => resetUiKey("accentStrength")}>
              <SettingsSlider value={ui.accentStrength ?? 120} min={65} max={160} step={5} formatValue={v => `${v}%`} onChange={v => updateUi("accentStrength", v)} />
            </SettingsRow>
            <SettingsSubheader label="Interfaz e icono de Windows" />
            <SettingsRow title="Diseño" description="Dos barras laterales o vista limpia clásica" modified={ui.layoutMode !== def.layoutMode} onReset={() => resetUiKey("layoutMode")}>
              <div className="sk-segmented">
                <button type="button" className={ui.layoutMode === "modern" ? "active" : ""} onClick={() => updateUi("layoutMode", "modern")}>Moderno</button>
                <button type="button" className={ui.layoutMode === "classic" ? "active" : ""} onClick={() => updateUi("layoutMode", "classic")}>Clásico</button>
              </div>
            </SettingsRow>
            <SettingsRow title="Transparencia de los widgets" description="Ajusta qué tan translúcidos son los paneles y tarjetas" vertical modified={(ui.widgetTransparency ?? 16) !== (def.widgetTransparency ?? 16)} onReset={() => resetUiKey("widgetTransparency")}>
              <SettingsSlider value={ui.widgetTransparency ?? 16} min={0} max={65} step={5} formatValue={v => `${v}%`} onChange={v => updateUi("widgetTransparency", v)} />
            </SettingsRow>
            <SettingsRow title="Estilo del ícono de NOXEN" description="Se aplica a la app, barra de tareas, menú Inicio, escritorio y bandeja" vertical>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                {([{ id: "gradient", label: "Oficial", desc: "Morado / Azul" }, { id: "obsidian", label: "Obsidiana", desc: "Oscuro neutro" }, { id: "light", label: "Nieve", desc: "Claro minimalista" }] as const).map(opt => (
                  <button key={opt.id} type="button" className={`sk-action-row-btn ${(ui.appIconStyle ?? "gradient") === opt.id ? "active" : ""}`} style={{ padding: "8px 10px", borderColor: (ui.appIconStyle ?? "gradient") === opt.id ? "var(--nx-accent)" : undefined, background: (ui.appIconStyle ?? "gradient") === opt.id ? "var(--nx-accent-soft)" : undefined }} onClick={() => { updateUi("appIconStyle", opt.id); void handleSyncWindowsIcons(opt.id, true); }}><NoxenLogo size={26} iconStyle={opt.id} /><div className="nx-cfg-row-copy"><strong>{opt.label}</strong><span>{opt.desc}</span></div></button>
                ))}
              </div>
              <div><button type="button" className="sk-btn-secondary" disabled={syncingIcons} onClick={() => void handleSyncWindowsIcons(ui.appIconStyle ?? "gradient", true)}><RefreshCw size={13} /> {syncingIcons ? "Actualizando..." : "Actualizar iconos en Windows"}</button></div>
            </SettingsRow>
            <SettingsSubheader label="Fondo cósmico" />
            <SettingsRow title="Fondo cósmico" description="Mostrar efectos de gradiente cósmico brillante" modified={ui.cosmicBg !== def.cosmicBg} onReset={() => resetUiKey("cosmicBg")}>
              <SettingsSwitch checked={ui.cosmicBg} onChange={v => updateUi("cosmicBg", v)} label="Fondo cósmico" />
            </SettingsRow>
            {ui.cosmicBg && (
              <>
                <SettingsRow title="Estilo de nebulosa" description="Paleta de luz que atraviesa los paneles" modified={ui.cosmicPreset !== def.cosmicPreset} onReset={() => resetUiKey("cosmicPreset")}>
                  <div className="sk-segmented">
                    {COSMIC_PRESETS.map(p => (<button type="button" key={p.id} className={ui.cosmicPreset === p.id ? "active" : ""} onClick={() => updateUi("cosmicPreset", p.id)}><span style={{ width: 10, height: 10, borderRadius: "50%", background: p.preview }} /><span>{p.label}</span></button>))}
                  </div>
                </SettingsRow>
                <SettingsRow title="Brillo cósmico" description="Controla la intensidad y luminosidad del fondo" vertical modified={ui.cosmicIntensity !== def.cosmicIntensity} onReset={() => resetUiKey("cosmicIntensity")}>
                  <SettingsSlider value={ui.cosmicIntensity} min={20} max={180} step={5} formatValue={v => `${v}%`} onChange={v => updateUi("cosmicIntensity", v)} />
                </SettingsRow>
              </>
            )}
          </SettingsPanel>
        </>
      )}
      {tab === "java" && (
        <SettingsPanel>
          <SettingsSubheader label="Memoria y selección automática" />
          <SettingsRow title="Selección automática de Java" description="Java 25 si los mods lo requieren, 21 para 1.20.5+/26.x, 17 para 1.18-1.20.4 y 8 para antiguas" modified={ui.autoManageJava !== def.autoManageJava} onReset={() => resetUiKey("autoManageJava")}>
            <SettingsSwitch checked={ui.autoManageJava} onChange={v => updateUi("autoManageJava", v)} label="Selección automática de Java" />
          </SettingsRow>
          <SettingsRow title="Memoria RAM asignada" description="Memoria máxima (-Xmx) asignada al proceso de Minecraft" vertical modified={memoryMb !== 4096} onReset={() => { setDirty(true); setMemoryMb(4096); }}>
            <SettingsSlider value={memoryMb} min={1024} max={16384} step={512} formatValue={v => `${(v / 1024).toFixed(1)} GB`} presets={RAM_PRESETS} onChange={v => { setDirty(true); setMemoryMb(v); }} />
          </SettingsRow>
          <SettingsSubheader label="Ejecutable y argumentos JVM" />
          <SettingsRow title="Ruta del ejecutable Java" description="Déjalo vacío para usar el Java detectado automáticamente" vertical modified={javaPath.trim() !== ""} onReset={() => { setDirty(true); setJavaPath(""); }}>
            <div className="sk-inline-controls" style={{ width: "100%" }}>
              <input className="sk-input" style={{ flex: 1, minWidth: 200 }} value={javaPath} placeholder="Detección automática del sistema" onChange={e => { setDirty(true); setJavaPath(e.target.value); }} />
              <button type="button" className="sk-btn-secondary" onClick={() => void browseJava()}><FolderOpen size={13} /> Examinar</button>
              <button type="button" className="sk-btn-secondary" onClick={() => void checkJava()} disabled={validating}><RefreshCw size={13} /> {validating ? "Validando..." : "Comprobar"}</button>
            </div>
            <div className="sk-code-box">{javaInfo?.installed ? (<><CheckCircle2 size={13} style={{ display: "inline", marginRight: 6, color: "#4ade80" }} />{javaInfo.version} — {javaInfo.path}</>) : (javaInfo?.details ?? "Comprobando entorno Java...")}</div>
          </SettingsRow>
          <SettingsRow title="Argumentos JVM predeterminados" description="Flags aplicados al lanzar cualquier instancia sin override propio" vertical modified={ui.jvmArgs !== def.jvmArgs} onReset={() => resetUiKey("jvmArgs")}>
            <input className="sk-input" value={ui.jvmArgs} onChange={e => updateUi("jvmArgs", e.target.value)} />
          </SettingsRow>
        </SettingsPanel>
      )}
      {tab === "defaults" && (
        <SettingsPanel>
          <SettingsSubheader label="Ventana del juego" />
          <SettingsRow title="Iniciar en pantalla completa" description="Lanza Minecraft en fullscreen real (actualiza --fullscreen y options.txt)" modified={ui.startFullscreen !== def.startFullscreen} onReset={() => resetUiKey("startFullscreen")}>
            <SettingsSwitch checked={ui.startFullscreen} onChange={v => updateUi("startFullscreen", v)} label="Iniciar en pantalla completa" />
          </SettingsRow>
          <SettingsRow title="Resolución en modo ventana" description="Dimensiones enviadas al juego cuando pantalla completa está desactivada" vertical modified={ui.defaultWidth !== def.defaultWidth || ui.defaultHeight !== def.defaultHeight} onReset={() => { updateUi("defaultWidth", def.defaultWidth); updateUi("defaultHeight", def.defaultHeight); }}>
            <div className="sk-inline-controls">
              <input className="sk-input sk-input-sm" type="number" min={640} max={7680} disabled={ui.startFullscreen} value={ui.defaultWidth} onChange={e => updateUi("defaultWidth", Number(e.target.value) || 1280)} />
              <span>×</span>
              <input className="sk-input sk-input-sm" type="number" min={480} max={4320} disabled={ui.startFullscreen} value={ui.defaultHeight} onChange={e => updateUi("defaultHeight", Number(e.target.value) || 720)} />
            </div>
            <div className="sk-ram-presets">
              {RES_PRESETS.map(rp => (<button type="button" key={rp.label} disabled={ui.startFullscreen} className={!ui.startFullscreen && ui.defaultWidth === rp.w && ui.defaultHeight === rp.h ? "active" : ""} onClick={() => { updateUi("defaultWidth", rp.w); updateUi("defaultHeight", rp.h); }}>{rp.label} ({rp.w}×{rp.h})</button>))}
            </div>
          </SettingsRow>
          <SettingsSubheader label="Creación de instancias y hooks" />
          <SettingsRow title="Cargador predeterminado" description="Mod loader preseleccionado al crear una nueva instancia" modified={ui.defaultLoader !== def.defaultLoader} onReset={() => resetUiKey("defaultLoader")}>
            <SettingsSelect minWidth={160} value={ui.defaultLoader} onChange={val => updateUi("defaultLoader", val)} options={["Fabric", "Vanilla", "Forge", "NeoForge", "Quilt"].map(ld => ({ value: ld, label: ld }))} />
          </SettingsRow>
          <SettingsRow title="Launch Hooks globales" description="Comandos ejecutados antes de abrir y al cerrar Minecraft (CMD / Shell)" vertical modified={ui.preLaunchHook !== def.preLaunchHook || ui.postExitHook !== def.postExitHook} onReset={() => { updateUi("preLaunchHook", def.preLaunchHook); updateUi("postExitHook", def.postExitHook); }}>
            <input className="sk-input" placeholder="Pre-launch command (opcional)" value={ui.preLaunchHook} onChange={e => updateUi("preLaunchHook", e.target.value)} />
            <input className="sk-input" placeholder="Post-exit command (opcional)" value={ui.postExitHook} onChange={e => updateUi("postExitHook", e.target.value)} />
          </SettingsRow>
        </SettingsPanel>
      )}
      {tab === "storage" && (
        <SettingsPanel>
          <SettingsSubheader label="Ubicación de datos" />
          <SettingsRow title="Directorio raíz de datos" description="Ubicación donde se almacenan instancias, mundos, mods y assets" vertical>
            <div className="sk-code-box">{directory || "Cargando..."}</div>
            <div className="sk-inline-controls">
              <button type="button" className="sk-btn-secondary" onClick={() => { void invoke("open_folder_in_explorer", { path: directory }).catch(err => onToast(String(err))); }} disabled={!directory}><FolderOpen size={14} /> Abrir carpeta</button>
              <button type="button" className="sk-btn-secondary" onClick={async () => { onToast((await copyTextSafe(directory)) ? "Ruta copiada al portapapeles" : "No se pudo copiar"); }} disabled={!directory}><Copy size={14} /> Copiar ruta</button>
            </div>
          </SettingsRow>
          <SettingsSubheader label="Integridad y limpieza" />
          <SettingsRow title="Verificar integridad al iniciar" description="Comprueba hashes SHA-1 de librerías antes de lanzar el juego" modified={ui.verifyIntegrity !== def.verifyIntegrity} onReset={() => resetUiKey("verifyIntegrity")}>
            <SettingsSwitch checked={ui.verifyIntegrity} onChange={v => updateUi("verifyIntegrity", v)} label="Verificar integridad al iniciar" />
          </SettingsRow>
          <SettingsRow title="Limpiar caché temporal" description="Libera datos temporales de búsquedas, versiones y texturas en caché">
            <button type="button" className="sk-btn-secondary" onClick={clearCache}><Trash2 size={14} /> Limpiar caché</button>
          </SettingsRow>
        </SettingsPanel>
      )}
      {tab === "notifications" && (
        <SettingsPanel>
          <SettingsSubheader label="Notificaciones" />
          <SettingsRow title="Avisos en la aplicación" description="Muestra notificaciones flotantes en la esquina inferior derecha" modified={ui.notifyToasts !== def.notifyToasts} onReset={() => resetUiKey("notifyToasts")}>
            <SettingsSwitch checked={ui.notifyToasts} onChange={v => updateUi("notifyToasts", v)} label="Avisos en la aplicación" />
          </SettingsRow>
          <SettingsRow title="Alertas de descargas completadas" description="Avisa al finalizar la instalación de mods o modpacks" modified={ui.notifyDownloads !== def.notifyDownloads} onReset={() => resetUiKey("notifyDownloads")}>
            <SettingsSwitch checked={ui.notifyDownloads} onChange={v => updateUi("notifyDownloads", v)} label="Alertas de descargas completadas" />
          </SettingsRow>
          <SettingsRow title="Avisos de actualización del launcher" description="Muestra una notificación cuando hay nueva versión en GitHub" modified={ui.notifyUpdates !== def.notifyUpdates} onReset={() => resetUiKey("notifyUpdates")}>
            <SettingsSwitch checked={ui.notifyUpdates} onChange={v => updateUi("notifyUpdates", v)} label="Avisos de actualización del launcher" />
          </SettingsRow>
          <SettingsRow title="Alertas de cierre inesperado" description="Muestra un aviso si Minecraft se cierra con código de error" modified={ui.notifyCrash !== def.notifyCrash} onReset={() => resetUiKey("notifyCrash")}>
            <SettingsSwitch checked={ui.notifyCrash} onChange={v => updateUi("notifyCrash", v)} label="Alertas de cierre inesperado" />
          </SettingsRow>
          <SettingsSubheader label="Privacidad y registros" />
          <SettingsRow title="Ocultar usuario del sistema en registros" description="Redacta tu usuario de Windows en Consola (latest.log) y en el diagnóstico técnico" modified={ui.hideUsernameInLogs !== def.hideUsernameInLogs} onReset={() => resetUiKey("hideUsernameInLogs")}>
            <SettingsSwitch checked={ui.hideUsernameInLogs} onChange={v => updateUi("hideUsernameInLogs", v)} label="Ocultar usuario del sistema en registros" />
          </SettingsRow>
        </SettingsPanel>
      )}
      {tab === "gameGraphics" && (<><div className="sk-info-banner"><span>Solo se guardan y aplican las opciones que modifiques. Se usan únicamente al crear o importar instancias nuevas (no toca las existentes).</span></div><GameOptionsGraphics mcVersion="1.21.4" optionsExists={true} isRunning={false} original={{}} overrides={globalOptDraft} onSet={setGlobalOpt} onClear={clearGlobalOpt} /></>)}
      {tab === "gameAudio" && (<><div className="sk-info-banner"><span>Solo se guardan y aplican las categorías que modifiques a instancias nuevas o faltantes en importadas.</span></div><GameOptionsAudio optionsExists={true} isRunning={false} original={{}} overrides={globalOptDraft} onSet={setGlobalOpt} onClear={clearGlobalOpt} /></>)}
      {tab === "gameControls" && (<GameOptionsControls instanceId="" mcVersion="1.21.4" optionsExists={true} isRunning={false} original={{}} overrides={globalOptDraft} otherInstances={[]} globalMode={true} onSet={setGlobalOpt} onClear={clearGlobalOpt} onReload={() => {}} onListeningChange={setKeyListening} onToast={onToast} />)}
      {tab === "about" && (
        <SettingsPanel>
          <SettingsRow title={`Noxen Launcher ${APP_VERSION} Beta`} description="Construido con Tauri v2 + React 19 + TypeScript">
            <div className="sk-inline-controls">
              <NoxenLogo size={26} variant="badge" />
              <button type="button" className="sk-btn-secondary" disabled={syncingIcons} onClick={() => void handleSyncWindowsIcons(ui.appIconStyle ?? "gradient", true)}><RefreshCw size={13} /> {syncingIcons ? "Actualizando..." : "Actualizar iconos"}</button>
              <button type="button" className="sk-btn-secondary" disabled={checkingUpdate} onClick={() => void checkUpdatesFromGithub()}>{checkingUpdate ? "Comprobando..." : "Buscar actualizaciones"}</button>
            </div>
          </SettingsRow>
          <SettingsRow title="Soporte y diagnóstico" description="Copia un informe técnico con versión, Java, instancias y latest.log">
            <div className="sk-inline-controls">
              <button type="button" className="sk-btn-secondary" disabled={copyingDiag} onClick={() => void handleCopyDiag()}><FileText size={14} /> {copyingDiag ? "Generando..." : "Copiar diagnóstico"}</button>
              <button type="button" className="sk-btn-secondary" onClick={() => { void invoke("open_external_url", { url: "https://github.com/NotGerooo/noxen" }).catch(() => onToast("No se pudo abrir GitHub")); }}><ExternalLink size={14} /> GitHub</button>
            </div>
          </SettingsRow>
          <SettingsRow title="Integraciones nativas" description="Modrinth API v2 · CurseForge · Agente Universal de Skins · Empaquetado .noxen">
            <span style={{ fontSize: 12, fontWeight: 600, color: "#4ade80" }}>Activo</span>
          </SettingsRow>
          <SettingsSubheader label="Desinstalación" />
          <SettingsRow title="Desinstalar Noxen" description={uninstallerAvailable ? "Elimina el programa, accesos directos y registro en Windows" : "Disponible cuando Noxen está instalado mediante Noxen-Setup.exe"}>
            {!confirmUninstall ? (
              <button type="button" className="sk-btn-secondary" style={{ borderColor: "rgba(239, 68, 68, 0.35)", color: "#f87171", background: "rgba(239, 68, 68, 0.1)" }} disabled={!uninstallerAvailable} onClick={() => setConfirmUninstall(true)}><Trash2 size={14} /> Desinstalar</button>
            ) : (
              <div className="sk-inline-controls">
                <button type="button" className="sk-btn-secondary" onClick={() => setConfirmUninstall(false)}>Cancelar</button>
                <button type="button" className="sk-btn-secondary" style={{ borderColor: "#ef4444", background: "#dc2626", color: "#ffffff" }} onClick={() => { void invoke("launch_uninstaller").catch(err => onToast(String(err))); }}>Confirmar</button>
              </div>
            )}
          </SettingsRow>
        </SettingsPanel>
      )}
    </SettingsShell>
  );
}
