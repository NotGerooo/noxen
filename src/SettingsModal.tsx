import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import NoxenLogo from "./NoxenLogo";
import type { AppUpdateInfo } from "./UpdateModal";
import {
  Bell, Check, CheckCircle2, Coffee, Copy, ExternalLink, FileText,
  FolderOpen, HardDrive, Info, Palette, Pipette, RefreshCw,
  RotateCcw, Settings, SlidersHorizontal, Trash2, X
} from "lucide-react";
import {
  type AppIconStyle,
  ACCENT_PRESETS, COSMIC_PRESETS, DEFAULT_UI_SETTINGS, UiSettings,
  applyAppearanceToDom, loadUiSettings, resolveEffectiveTheme, saveUiSettings
} from "./settingsStore";
import { bootCache } from "./preloadCache";
import SkSelect from "./SkSelect";
import { APP_VERSION } from "./appVersion";
import { ambientMusic } from "./ambientMusic";

type SettingsTab = "general" | "appearance" | "java" | "defaults" | "storage" | "notifications" | "about";

interface LauncherSettings {
  theme: string;
  memory_mb: number;
  java_path: string | null;
  jvm_args?: string;
  concurrent_downloads?: number;
  auto_manage_java?: boolean;
  default_width?: number;
  default_height?: number;
  start_fullscreen?: boolean;
  pre_launch_hook?: string;
  post_exit_hook?: string;
  verify_integrity?: boolean;
  hide_username_in_logs?: boolean;
}

interface JavaInfo { installed: boolean; path: string | null; version: string | null; details: string; }

interface SettingsModalProps {
  username: string;
  onChangeUsername: (name: string) => void;
  onClose: () => void;
  onToast: (message: string) => void;
  onUpdateFound?: (update: AppUpdateInfo) => void;
}

const TABS: { id: SettingsTab; label: string; subtitle: string; icon: typeof Settings }[] = [
  { id: "general", label: "General", subtitle: "Perfil, comportamiento al iniciar y descargas", icon: Settings },
  { id: "appearance", label: "Apariencia", subtitle: "Tema, color acento, diseño y fondo cósmico", icon: Palette },
  { id: "java", label: "Java y RAM", subtitle: "Entorno de ejecución, memoria y argumentos JVM", icon: Coffee },
  { id: "defaults", label: "Juego y Ventana", subtitle: "Resolución, pantalla completa, loader y hooks", icon: SlidersHorizontal },
  { id: "storage", label: "Almacenamiento", subtitle: "Carpeta de datos, caché e integridad de archivos", icon: HardDrive },
  { id: "notifications", label: "Avisos y Privacidad", subtitle: "Notificaciones del launcher y protección en consola", icon: Bell },
  { id: "about", label: "Acerca de", subtitle: "Versión, diagnóstico técnico y actualizaciones", icon: Info }
];

const RES_PRESETS = [
  { label: "720p", w: 1280, h: 720 },
  { label: "900p", w: 1600, h: 900 },
  { label: "1080p", w: 1920, h: 1080 },
  { label: "1440p", w: 2560, h: 1440 }
];

export default function SettingsModal({
  username, onChangeUsername, onClose, onToast, onUpdateFound
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>("general");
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

  useEffect(() => {
    invoke<boolean>("is_uninstaller_available").then(setUninstallerAvailable).catch(() => setUninstallerAvailable(false));
  }, []);

  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      try {
        const [loaded, dir] = await Promise.all([
          invoke<LauncherSettings>("load_launcher_settings"),
          invoke<string>("get_game_directory")
        ]);
        if (!active) return;
        setMemoryMb(loaded.memory_mb || 4096);
        setJavaPath(loaded.java_path ?? "");
        setDirectory(dir);
        setUi(prev => ({
          ...prev,
          jvmArgs: loaded.jvm_args ?? prev.jvmArgs,
          concurrentDownloads: loaded.concurrent_downloads ?? prev.concurrentDownloads,
          autoManageJava: loaded.auto_manage_java ?? prev.autoManageJava,
          defaultWidth: loaded.default_width ?? prev.defaultWidth,
          defaultHeight: loaded.default_height ?? prev.defaultHeight,
          startFullscreen: loaded.start_fullscreen ?? prev.startFullscreen,
          preLaunchHook: loaded.pre_launch_hook ?? prev.preLaunchHook,
          postExitHook: loaded.post_exit_hook ?? prev.postExitHook,
          verifyIntegrity: loaded.verify_integrity ?? prev.verifyIntegrity,
          hideUsernameInLogs: loaded.hide_username_in_logs ?? prev.hideUsernameInLogs
        }));
        setDirty(false);
        const java = loaded.java_path
          ? await invoke<JavaInfo>("validate_java", { path: loaded.java_path }).catch(() => invoke<JavaInfo>("detect_java"))
          : await invoke<JavaInfo>("detect_java");
        if (active) setJavaInfo(java);
      } catch (err) { console.error(err); }
    };
    void loadAll();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    applyAppearanceToDom(ui);
    setHexDraft(ui.accentColor.toUpperCase());
  }, [ui]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const updateUi = <K extends keyof UiSettings>(key: K, value: UiSettings[K]) => {
    setDirty(true);
    setUi(prev => ({ ...prev, [key]: value }));
  };

  const copyTextSafe = async (txt: string) => {
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(txt); return true; }
    } catch {}
    try { await invoke("copy_text_to_clipboard", { text: txt }); return true; } catch { return false; }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const clampedW = Math.max(640, Math.min(7680, Math.round(ui.defaultWidth || 1280)));
      const clampedH = Math.max(480, Math.min(4320, Math.round(ui.defaultHeight || 720)));
      const normalizedUi: UiSettings = { ...ui, defaultWidth: clampedW, defaultHeight: clampedH };
      const effective = resolveEffectiveTheme(normalizedUi.theme);
      const backendTheme = effective === "dark" ? "graphite" : "pure-black";
      await invoke("save_launcher_settings", {
        settings: {
          theme: backendTheme,
          memory_mb: memoryMb,
          java_path: javaPath.trim() || null,
          jvm_args: normalizedUi.jvmArgs,
          concurrent_downloads: normalizedUi.concurrentDownloads,
          auto_manage_java: normalizedUi.autoManageJava,
          default_width: clampedW,
          default_height: clampedH,
          start_fullscreen: normalizedUi.startFullscreen,
          pre_launch_hook: normalizedUi.preLaunchHook,
          post_exit_hook: normalizedUi.postExitHook,
          verify_integrity: normalizedUi.verifyIntegrity,
          hide_username_in_logs: normalizedUi.hideUsernameInLogs
        }
      });
      setUi(normalizedUi);
      saveUiSettings(normalizedUi);
      applyAppearanceToDom(normalizedUi);
      const cleanName = localUsername.replace(/[^a-zA-Z0-9_]/g, "").trim() || "Player";
      setLocalUsername(cleanName);
      onChangeUsername(cleanName);
      setDirty(false);
      window.dispatchEvent(new CustomEvent("noxen-settings-updated"));       window.dispatchEvent(new CustomEvent("noxen-icon-style-updated"));       void invoke("sync_windows_app_icons", { style: normalizedUi.appIconStyle ?? "gradient", forceRefresh: false }).catch(() => {});
      onToast("Ajustes guardados y aplicados");
    } catch (err) {
      onToast(`Error al guardar: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleResetAppearance = () => {
    setDirty(true);
    setUi(prev => ({
      ...prev,
      theme: DEFAULT_UI_SETTINGS.theme,
      accentColor: DEFAULT_UI_SETTINGS.accentColor,
      accentName: DEFAULT_UI_SETTINGS.accentName,
      accentStrength: DEFAULT_UI_SETTINGS.accentStrength,
      widgetTransparency: DEFAULT_UI_SETTINGS.widgetTransparency,
      layoutMode: DEFAULT_UI_SETTINGS.layoutMode,
      cosmicBg: DEFAULT_UI_SETTINGS.cosmicBg,
      cosmicPreset: DEFAULT_UI_SETTINGS.cosmicPreset,
      cosmicIntensity: DEFAULT_UI_SETTINGS.cosmicIntensity
    }));
    onToast("Apariencia restablecida (pulsa Guardar cambios para confirmar)");
  };

  const checkJava = async () => {
    setValidating(true);
    try {
      const info = javaPath.trim()
        ? await invoke<JavaInfo>("validate_java", { path: javaPath.trim() })
        : await invoke<JavaInfo>("detect_java");
      setJavaInfo(info);
      onToast(info.installed ? "Java verificado correctamente" : "No se encontró Java válido");
    } catch (err) { onToast(String(err)); } finally { setValidating(false); }
  };

  const browseJava = async () => {
    try {
      const picked = await invoke<string | null>("pick_java_executable");
      if (picked) {
        setJavaPath(picked); setDirty(true);
        const info = await invoke<JavaInfo>("validate_java", { path: picked });
        setJavaInfo(info);
        onToast(info.installed ? "Java seleccionado y validado" : "El archivo seleccionado no es un Java válido");
      }
    } catch (err) { onToast(String(err)); }
  };

  const clearCache = () => {
    const keys = Object.keys(localStorage).filter(
      k => k.startsWith("noxen-cache") || k.startsWith("modrinth-") || k.startsWith("noxen-mc-") || k === "noxen-official-textures-v2"
    );
    keys.forEach(k => localStorage.removeItem(k));
    bootCache.versions = null;
    bootCache.updatesByInstance = {};
    onToast(`Caché temporal limpiada (${keys.length} entradas)`);
  };

  const checkUpdatesFromGithub = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const upd = await invoke<AppUpdateInfo | null>("check_app_update");
      if (upd) { onClose(); onUpdateFound?.(upd); }
      else onToast("Ya tienes la última versión de Noxen instalada");
    } catch { onToast("No se pudo consultar GitHub en este momento"); } finally { setCheckingUpdate(false); }
  };

  const handleSyncWindowsIcons = async (targetStyle?: AppIconStyle, forceRefresh = true) => {
    if (syncingIcons) return;
    const useStyle = targetStyle ?? ui.appIconStyle ?? "gradient";
    setSyncingIcons(true);
    try {
      const msg = await invoke<string>("sync_windows_app_icons", { style: useStyle, forceRefresh });
      saveUiSettings({ ...loadUiSettings(), appIconStyle: useStyle });
      localStorage.setItem("noxen-last-icon-sync-ver", APP_VERSION);
      window.dispatchEvent(new CustomEvent("noxen-icon-style-updated"));
      onToast(msg);
    } catch (err) { onToast(String(err)); } finally { setSyncingIcons(false); }
  };

  const handleCopyDiag = async () => {
    if (copyingDiag) return;
    setCopyingDiag(true);
    try {
      const report = await invoke<string>("collect_diagnostic_report", { instanceId: null });
      if (await copyTextSafe(report)) onToast("Diagnóstico técnico copiado al portapapeles");
      else onToast("No se pudo copiar al portapapeles");
    } catch (err) { onToast(String(err)); } finally { setCopyingDiag(false); }
  };

  const activeTabMeta = TABS.find(t => t.id === tab) ?? TABS[0];
  const previewBg = resolveEffectiveTheme(ui.theme) === "light" ? "#eef0f6" : resolveEffectiveTheme(ui.theme) === "dark" ? "#161822" : "#07070a";

  return (
    <div className="sk-modal-backdrop" onClick={onClose}>
      <div className="sk-settings-modal" onClick={e => e.stopPropagation()}>
        <aside className="sk-modal-sidebar">
          <h2 className="sk-modal-title">Ajustes</h2>
          <nav className="sk-modal-nav">
            {TABS.map(item => {
              const Icon = item.icon;
              return (
                <button key={item.id} type="button" className={`sk-modal-nav-item ${tab === item.id ? "active" : ""}`} onClick={() => setTab(item.id)}>
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="sk-modal-sysinfo">
            <span>Noxen {APP_VERSION} Beta</span>
            <span>Tauri v2 · Desktop</span>
          </div>
        </aside>

        <section className="sk-modal-main">
          <div className="sk-modal-head">
            <div><h3>{activeTabMeta.label}</h3><p>{activeTabMeta.subtitle}</p></div>
            <button type="button" className="sk-modal-close" onClick={onClose} aria-label="Cerrar ajustes"><X size={16} /></button>
          </div>

          <div className="sk-modal-body">
            {tab === "general" && (
              <>
                <span className="sk-section-label">Perfil local</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Nombre de jugador</strong><span>Se usa en el perfil local y al iniciar tus instancias</span></div>
                    <input className="sk-input" style={{ width: 190 }} value={localUsername} maxLength={16} onChange={e => { setDirty(true); setLocalUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, "")); }} />
                  </div>
                </div>

                <span className="sk-section-label">Ventana y comportamiento</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Iniciar maximizado</strong><span>Abre la ventana de Noxen maximizada al arrancar</span></div>
                    <button type="button" className={`sk-switch ${ui.startMaximized ?? true ? "on" : ""}`} onClick={() => updateUi("startMaximized", !(ui.startMaximized ?? true))}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Al iniciar Minecraft</strong><span>Minimiza u oculta el launcher y lo restaura al cerrar el juego</span></div>
                    <SkSelect minWidth={210} value={ui.launchBehavior} onChange={val => updateUi("launchBehavior", val as UiSettings["launchBehavior"])} options={[{ value: "minimize", label: "Minimizar launcher" }, { value: "hide", label: "Ocultar en segundo plano" }, { value: "keep", label: "Mantener abierto" }]} />
                  </div>
                </div>

                <span className="sk-section-label">Audio</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Música de fondo</strong><span>Pads ambient suaves en el menú del launcher</span></div>
                    <button type="button" className={`sk-switch ${ui.musicEnabled ? "on" : ""}`} onClick={() => { const next = !ui.musicEnabled; updateUi("musicEnabled", next); if (next) { ambientMusic.start(); ambientMusic.fadeTo((ui.musicVolume ?? 25) / 100, 600); } else { ambientMusic.fadeTo(0, 450); } }}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Volumen de música ({Math.round(ui.musicVolume ?? 25)}%)</strong><span>Ajusta el nivel de la música ambient en vivo</span></div>
                    <input type="range" min={0} max={100} step={1} value={ui.musicVolume ?? 25} onChange={e => { const vol = Number(e.target.value); updateUi("musicVolume", vol); if (ui.musicEnabled) { if (!ambientMusic.isPlaying() && vol > 0) ambientMusic.start(); ambientMusic.setVolume(vol / 100); } }} style={{ accentColor: ui.accentColor, width: "100%" }} />
                  </div>
                </div>

                <span className="sk-section-label">Descargas y fuentes</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Descargas paralelas</strong><span>Hilos simultáneos al descargar librerías y modpacks</span></div>
                    <SkSelect minWidth={210} value={String(ui.concurrentDownloads)} onChange={val => updateUi("concurrentDownloads", Number(val))} options={[{ value: "4", label: "4 hilos" }, { value: "8", label: "8 hilos (Recomendado)" }, { value: "12", label: "12 hilos" }, { value: "16", label: "16 hilos" }]} />
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Mostrar versiones Snapshot</strong><span>Incluye snapshots semanales al crear instancias</span></div>
                    <button type="button" className={`sk-switch ${ui.showSnapshots ? "on" : ""}`} onClick={() => updateUi("showSnapshots", !ui.showSnapshots)}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Clave API de CurseForge (opcional)</strong><span>Déjalo vacío para usar el proxy público automático</span></div>
                    <input className="sk-input" type="password" style={{ width: 210 }} placeholder="Opcional ($2a$10$...)" value={ui.curseforgeApiKey ?? ""} onChange={e => updateUi("curseforgeApiKey", e.target.value)} />
                  </div>
                </div>
              </>
            )}

            {tab === "appearance" && (
              <>
                <div className={`sk-preview-stage ${ui.cosmicBg ? "cosmic" : ""}`} style={{ ["--prev-bg" as string]: previewBg, ["--prev-glow" as string]: `${ui.accentColor}38` }}>
                  <div className="sk-preview-rail"><div className="sk-preview-dot" style={{ background: ui.accentColor }} /><div className="sk-preview-dot muted" /><div className="sk-preview-dot muted" /></div>
                  <div className="sk-preview-center"><div className="sk-preview-bar" style={{ width: "55%" }} /><div className="sk-preview-bar" style={{ width: "32%", opacity: 0.5 }} /><div className="sk-preview-cards"><span /><span /><span /></div></div>
                  {ui.layoutMode === "modern" && <div className="sk-preview-right"><div className="sk-preview-bar" style={{ width: "70%" }} /><div className="sk-preview-bar" style={{ width: "90%", opacity: 0.35 }} /><div className="sk-preview-bar" style={{ width: "60%", opacity: 0.35 }} /></div>}
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Tema</strong><span>{ui.theme === "system" ? "Sigue la configuración de tu sistema" : `Modo ${ui.theme.toUpperCase()} activo`}</span></div>
                    <div className="sk-theme-grid">
                      {([{ id: "system", label: "Sistema" }, { id: "light", label: "Claro" }, { id: "dark", label: "Oscuro" }, { id: "oled", label: "OLED" }] as const).map(item => (
                        <button key={item.id} type="button" className={`sk-theme-tile ${ui.theme === item.id ? "active" : ""}`} onClick={() => updateUi("theme", item.id)}><div className={`sk-theme-thumb ${item.id}`}>{item.id === "system" && (<svg className="sk-theme-system-svg" viewBox="0 0 64 40" preserveAspectRatio="none" aria-hidden="true"><defs><clipPath id="nx-theme-sys-clip"><rect x="0" y="0" width="64" height="40" rx="6" ry="6" /></clipPath></defs><g clipPath="url(#nx-theme-sys-clip)"><rect x="0" y="0" width="64" height="40" fill="#000000" /><polygon points="0,0 64,0 0,40" fill="#ffffff" /></g></svg>)}</div><span>{item.label}</span></button>
                      ))}
                    </div>
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Acento de color</strong><span>{ui.accentName} ({ui.accentColor.toUpperCase()})</span></div>
                    <div className="sk-accent-row">
                      {ACCENT_PRESETS.map(preset => (<button key={preset.color} type="button" className={`sk-accent-swatch ${ui.accentColor.toLowerCase() === preset.color ? "active" : ""}`} style={{ background: preset.color }} title={preset.name} onClick={() => { updateUi("accentColor", preset.color); updateUi("accentName", preset.name); }} />))}
                      <label className="sk-accent-custom" title="Selector libre de color"><Pipette size={12} /><input type="color" value={ui.accentColor} onChange={e => { updateUi("accentColor", e.target.value); updateUi("accentName", "Personalizado"); }} /></label>
                      <input className="sk-input" style={{ width: 86, height: 28, fontSize: 11.5, fontFamily: "Consolas, monospace", padding: "0 8px" }} maxLength={7} value={hexDraft} onChange={e => { const raw = e.target.value.toUpperCase(); const v = raw.startsWith("#") ? raw : `#${raw}`; if (/^#[0-9A-F]{0,6}$/.test(v)) { setHexDraft(v); if (v.length === 7) { updateUi("accentColor", v.toLowerCase()); updateUi("accentName", "Personalizado"); } } }} title="Código HEX personalizado" />
                    </div>
                  </div>
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Fuerza del acento ({ui.accentStrength ?? 120}%)</strong><span>Refuerza el brillo, bordes y contraste del color acento</span></div>
                    <input type="range" min={65} max={160} step={5} value={ui.accentStrength ?? 120} onChange={e => updateUi("accentStrength", Number(e.target.value))} style={{ accentColor: ui.accentColor, width: "100%" }} />
                  </div>
                </div>

                <span className="sk-section-label">Ícono de la aplicación y Windows</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row vertical">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                      <div className="sk-setting-copy"><strong>Estilo del ícono de NOXEN</strong><span>Se aplica a la app, barra de tareas, menú Inicio, escritorio y bandeja</span></div>
                      <button type="button" className="sk-btn-secondary" disabled={syncingIcons} onClick={() => void handleSyncWindowsIcons(ui.appIconStyle ?? "gradient", true)}><RefreshCw size={13} /> {syncingIcons ? "Actualizando..." : "Actualizar iconos en Windows"}</button>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
                      {([{ id: "gradient", label: "Oficial", desc: "Morado / Azul" }, { id: "obsidian", label: "Obsidiana", desc: "Oscuro neutro" }, { id: "light", label: "Nieve", desc: "Claro minimalista" }] as const).map(opt => (
                        <button key={opt.id} type="button" className={`sk-action-row-btn ${(ui.appIconStyle ?? "gradient") === opt.id ? "active" : ""}`} style={{ padding: "10px 12px", borderColor: (ui.appIconStyle ?? "gradient") === opt.id ? "var(--nx-accent)" : undefined, background: (ui.appIconStyle ?? "gradient") === opt.id ? "var(--nx-accent-soft)" : undefined }} onClick={() => { updateUi("appIconStyle", opt.id); void handleSyncWindowsIcons(opt.id, true); }}>
                          <NoxenLogo size={28} iconStyle={opt.id} />
                          <div className="sk-setting-copy"><strong>{opt.label}</strong><span>{opt.desc}</span></div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Diseño</strong><span>Dos barras laterales o vista limpia clásica</span></div>
                    <div className="sk-segmented">
                      <button type="button" className={ui.layoutMode === "modern" ? "active" : ""} onClick={() => updateUi("layoutMode", "modern")}>Moderno</button>
                      <button type="button" className={ui.layoutMode === "classic" ? "active" : ""} onClick={() => updateUi("layoutMode", "classic")}>Clásico</button>
                    </div>
                  </div>
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Transparencia de los widgets ({ui.widgetTransparency ?? 16}%)</strong><span>Ajusta qué tan translúcidos son los paneles y tarjetas</span></div>
                    <input type="range" min={0} max={65} step={5} value={ui.widgetTransparency ?? 16} onChange={e => updateUi("widgetTransparency", Number(e.target.value))} style={{ accentColor: ui.accentColor, width: "100%" }} />
                  </div>
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Fondo cósmico</strong><span>Mostrar efectos de gradiente cósmico brillante</span></div>
                    <button type="button" className={`sk-switch ${ui.cosmicBg ? "on" : ""}`} onClick={() => updateUi("cosmicBg", !ui.cosmicBg)}><span className="sk-switch-thumb" /></button>
                  </div>
                  {ui.cosmicBg && (
                    <>
                      <div className="sk-setting-row">
                        <div className="sk-setting-copy"><strong>Estilo de nebulosa</strong><span>Paleta de luz que atraviesa los paneles</span></div>
                        <div className="sk-segmented">
                          {COSMIC_PRESETS.map(p => (<button type="button" key={p.id} className={ui.cosmicPreset === p.id ? "active" : ""} onClick={() => updateUi("cosmicPreset", p.id)}><span style={{ width: 10, height: 10, borderRadius: "50%", background: p.preview }} /><span>{p.label}</span></button>))}
                        </div>
                      </div>
                      <div className="sk-setting-row vertical">
                        <div className="sk-setting-copy"><strong>Brillo cósmico ({ui.cosmicIntensity}%)</strong><span>Controla la intensidad y luminosidad del fondo</span></div>
                        <input type="range" min={20} max={180} step={5} value={ui.cosmicIntensity} onChange={e => updateUi("cosmicIntensity", Number(e.target.value))} style={{ accentColor: ui.accentColor, width: "100%" }} />
                      </div>
                    </>
                  )}
                </div>
              </>
            )}

            {tab === "java" && (
              <>
                <span className="sk-section-label">Memoria y selección automática</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Selección automática de Java</strong><span>Usa Java 25 si los mods o el perfil lo requieren, Java 21 para 1.20.5+/26.x, Java 17 para 1.18-1.20.4 y Java 8 para antiguas</span></div>
                    <button type="button" className={`sk-switch ${ui.autoManageJava ? "on" : ""}`} onClick={() => updateUi("autoManageJava", !ui.autoManageJava)}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Memoria RAM asignada ({(memoryMb / 1024).toFixed(1)} GB)</strong><span>Memoria máxima (-Xmx) asignada al proceso de Minecraft</span></div>
                    <input type="range" min={1024} max={16384} step={512} value={memoryMb} onChange={e => { setDirty(true); setMemoryMb(Number(e.target.value)); }} style={{ accentColor: ui.accentColor, width: "100%" }} />
                    <div className="sk-ram-presets">{[2048, 4096, 6144, 8192, 12288, 16384].map(val => (<button type="button" key={val} className={memoryMb === val ? "active" : ""} onClick={() => { setDirty(true); setMemoryMb(val); }}>{val / 1024} GB</button>))}</div>
                  </div>
                </div>

                <span className="sk-section-label">Ejecutable y argumentos JVM</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Ruta del ejecutable Java</strong><span>Déjalo vacío para usar el Java detectado automáticamente</span></div>
                    <div className="sk-inline-controls">
                      <input className="sk-input" style={{ flex: 1, minWidth: 200 }} value={javaPath} placeholder="Detección automática del sistema" onChange={e => { setDirty(true); setJavaPath(e.target.value); }} />
                      <button type="button" className="sk-btn-secondary" onClick={() => void browseJava()}><FolderOpen size={13} /> Examinar</button>
                      <button type="button" className="sk-btn-secondary" onClick={() => void checkJava()} disabled={validating}><RefreshCw size={13} /> {validating ? "Validando..." : "Comprobar"}</button>
                    </div>
                    <div className="sk-code-box">
                      {javaInfo?.installed ? (<><CheckCircle2 size={13} style={{ display: "inline", marginRight: 6, color: "#4ade80" }} />{javaInfo.version} — {javaInfo.path}</>) : (javaInfo?.details ?? "Comprobando entorno Java...")}
                    </div>
                  </div>
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Argumentos JVM predeterminados</strong><span>Flags aplicados al lanzar cualquier instancia sin override propio</span></div>
                    <input className="sk-input" value={ui.jvmArgs} onChange={e => updateUi("jvmArgs", e.target.value)} />
                  </div>
                </div>
              </>
            )}

            {tab === "defaults" && (
              <>
                <span className="sk-section-label">Ventana del juego</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Iniciar en pantalla completa</strong><span>Lanza Minecraft en fullscreen real (actualiza --fullscreen y options.txt)</span></div>
                    <button type="button" className={`sk-switch ${ui.startFullscreen ? "on" : ""}`} onClick={() => updateUi("startFullscreen", !ui.startFullscreen)}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row vertical">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                      <div className="sk-setting-copy"><strong>Resolución en modo ventana</strong><span>Dimensiones enviadas al juego cuando pantalla completa está desactivada</span></div>
                      <div className="sk-inline-controls">
                        <input className="sk-input sk-input-sm" type="number" min={640} max={7680} disabled={ui.startFullscreen} value={ui.defaultWidth} onChange={e => updateUi("defaultWidth", Number(e.target.value) || 1280)} />
                        <span>×</span>
                        <input className="sk-input sk-input-sm" type="number" min={480} max={4320} disabled={ui.startFullscreen} value={ui.defaultHeight} onChange={e => updateUi("defaultHeight", Number(e.target.value) || 720)} />
                      </div>
                    </div>
                    <div className="sk-ram-presets">
                      {RES_PRESETS.map(rp => (<button type="button" key={rp.label} disabled={ui.startFullscreen} className={!ui.startFullscreen && ui.defaultWidth === rp.w && ui.defaultHeight === rp.h ? "active" : ""} onClick={() => { updateUi("defaultWidth", rp.w); updateUi("defaultHeight", rp.h); }}>{rp.label} ({rp.w}×{rp.h})</button>))}
                    </div>
                  </div>
                </div>

                <span className="sk-section-label">Creación de instancias y hooks</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Cargador predeterminado</strong><span>Mod loader preseleccionado al crear una nueva instancia</span></div>
                    <SkSelect minWidth={155} value={ui.defaultLoader} onChange={val => updateUi("defaultLoader", val)} options={["Fabric", "Vanilla", "Forge", "NeoForge", "Quilt"].map(ld => ({ value: ld, label: ld }))} />
                  </div>
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Launch Hooks globales</strong><span>Comandos ejecutados antes de abrir y al cerrar Minecraft (CMD / Shell)</span></div>
                    <input className="sk-input" placeholder="Pre-launch command (opcional)" value={ui.preLaunchHook} onChange={e => updateUi("preLaunchHook", e.target.value)} />
                    <input className="sk-input" placeholder="Post-exit command (opcional)" value={ui.postExitHook} onChange={e => updateUi("postExitHook", e.target.value)} />
                  </div>
                </div>
              </>
            )}

            {tab === "storage" && (
              <>
                <span className="sk-section-label">Ubicación de datos</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Directorio raíz de datos</strong><span>Ubicación donde se almacenan instancias, mundos, mods y assets</span></div>
                    <div className="sk-code-box">{directory || "Cargando..."}</div>
                    <div className="sk-inline-controls">
                      <button type="button" className="sk-btn-secondary" onClick={() => { void invoke("open_folder_in_explorer", { path: directory }).catch(err => onToast(String(err))); }} disabled={!directory}><FolderOpen size={14} /> Abrir carpeta</button>
                      <button type="button" className="sk-btn-secondary" onClick={async () => { if (await copyTextSafe(directory)) onToast("Ruta copiada al portapapeles"); else onToast("No se pudo copiar"); }} disabled={!directory}><Copy size={14} /> Copiar ruta</button>
                    </div>
                  </div>
                </div>

                <span className="sk-section-label">Integridad y limpieza</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Verificar integridad al iniciar</strong><span>Comprueba hashes SHA-1 de librerías antes de lanzar el juego</span></div>
                    <button type="button" className={`sk-switch ${ui.verifyIntegrity ? "on" : ""}`} onClick={() => updateUi("verifyIntegrity", !ui.verifyIntegrity)}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Limpiar caché temporal</strong><span>Libera datos temporales de búsquedas, versiones y texturas en caché</span></div>
                    <button type="button" className="sk-btn-secondary" onClick={clearCache}><Trash2 size={14} /> Limpiar caché</button>
                  </div>
                </div>
              </>
            )}

            {tab === "notifications" && (
              <>
                <span className="sk-section-label">Notificaciones</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Avisos en la aplicación</strong><span>Muestra notificaciones flotantes en la esquina inferior derecha</span></div>
                    <button type="button" className={`sk-switch ${ui.notifyToasts ? "on" : ""}`} onClick={() => updateUi("notifyToasts", !ui.notifyToasts)}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Alertas de descargas completadas</strong><span>Avisa al finalizar la instalación de mods o modpacks</span></div>
                    <button type="button" className={`sk-switch ${ui.notifyDownloads ? "on" : ""}`} onClick={() => updateUi("notifyDownloads", !ui.notifyDownloads)}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Avisos de actualización del launcher</strong><span>Muestra una notificación cuando hay nueva versión en GitHub</span></div>
                    <button type="button" className={`sk-switch ${ui.notifyUpdates ? "on" : ""}`} onClick={() => updateUi("notifyUpdates", !ui.notifyUpdates)}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Alertas de cierre inesperado</strong><span>Muestra un aviso si Minecraft se cierra con código de error</span></div>
                    <button type="button" className={`sk-switch ${ui.notifyCrash ? "on" : ""}`} onClick={() => updateUi("notifyCrash", !ui.notifyCrash)}><span className="sk-switch-thumb" /></button>
                  </div>
                </div>

                <span className="sk-section-label">Privacidad y registros</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Ocultar usuario del sistema en registros</strong><span>Redacta tu usuario de Windows en Consola (latest.log) y en el diagnóstico técnico</span></div>
                    <button type="button" className={`sk-switch ${ui.hideUsernameInLogs ? "on" : ""}`} onClick={() => updateUi("hideUsernameInLogs", !ui.hideUsernameInLogs)}><span className="sk-switch-thumb" /></button>
                  </div>
                </div>
              </>
            )}

            {tab === "about" && (
              <>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-inline-controls">
                      <div className="sk-logo-mark" style={{ width: 40, height: 40 }}><NoxenLogo size={36} variant="badge" /></div>
                      <div className="sk-setting-copy"><strong>Noxen Launcher {APP_VERSION} Beta</strong><span>Construido con Tauri v2 + React 19 + TypeScript</span></div>
                    </div>
                    <div className="sk-inline-controls"><button type="button" className="sk-btn-secondary" disabled={syncingIcons} onClick={() => void handleSyncWindowsIcons(ui.appIconStyle ?? "gradient", true)}><RefreshCw size={13} /> {syncingIcons ? "Actualizando..." : "Actualizar iconos"}</button><button type="button" className="sk-btn-secondary" disabled={checkingUpdate} onClick={() => void checkUpdatesFromGithub()}>{checkingUpdate ? "Comprobando..." : "Buscar actualizaciones"}</button></div>
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Soporte y diagnóstico</strong><span>Copia un informe técnico con versión, Java, instancias y latest.log</span></div>
                    <div className="sk-inline-controls">
                      <button type="button" className="sk-btn-secondary" disabled={copyingDiag} onClick={() => void handleCopyDiag()}><FileText size={14} /> {copyingDiag ? "Generando..." : "Copiar diagnóstico"}</button>
                      <button type="button" className="sk-btn-secondary" onClick={() => { void invoke("open_external_url", { url: "https://github.com/NotGerooo/noxen" }).catch(() => onToast("No se pudo abrir GitHub")); }}><ExternalLink size={14} /> GitHub</button>
                    </div>
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Integraciones nativas</strong><span>Modrinth API v2 · CurseForge · Agente Universal de Skins · Empaquetado .noxen</span></div>
                    <span style={{ fontSize: 12, fontWeight: 600, color: "#4ade80" }}>Activo</span>
                  </div>
                </div>

                <div className="sk-group-card" style={{ borderColor: "rgba(239, 68, 68, 0.25)" }}>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Desinstalar Noxen</strong>
                      <span>{uninstallerAvailable ? "Elimina el programa, accesos directos y registro en Windows" : "Disponible cuando Noxen está instalado mediante Noxen-Setup.exe"}</span>
                    </div>
                    {!confirmUninstall ? (
                      <button type="button" className="sk-btn-secondary" style={{ borderColor: "rgba(239, 68, 68, 0.35)", color: "#f87171", background: "rgba(239, 68, 68, 0.1)" }} disabled={!uninstallerAvailable} onClick={() => setConfirmUninstall(true)}><Trash2 size={14} /> Desinstalar</button>
                    ) : (
                      <div className="sk-inline-controls">
                        <button type="button" className="sk-btn-secondary" onClick={() => setConfirmUninstall(false)}>Cancelar</button>
                        <button type="button" className="sk-btn-secondary" style={{ borderColor: "#ef4444", background: "#dc2626", color: "#ffffff" }} onClick={() => { void invoke("launch_uninstaller").catch(err => onToast(String(err))); }}>Confirmar</button>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="sk-modal-footer">
            <div className="sk-modal-footer-left">
              {tab === "appearance" && (
                <button type="button" className="sk-btn-secondary" onClick={handleResetAppearance}><RotateCcw size={13} /> Restablecer apariencia</button>
              )}
              {dirty && <span className="sk-unsaved-badge">Cambios sin guardar</span>}
            </div>
            <div className="sk-modal-footer-right">
              <button type="button" className="sk-cancel-btn" onClick={onClose}>Cerrar</button>
              <button type="button" className="sk-save-btn" onClick={() => void handleSave()} disabled={saving}><Check size={15} /><span>{saving ? "Guardando..." : "Guardar cambios"}</span></button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
