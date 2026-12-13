import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import NoxenLogo from "./NoxenLogo";
import { openPath } from "@tauri-apps/plugin-opener";
import {
  Bell,
  Check,
  CheckCircle2,
  Coffee,
  Copy,
  FolderOpen,
  HardDrive,
  Info,
  Palette,
  Pipette,
  RefreshCw,
  Settings,
  Shield,
  SlidersHorizontal,
  Trash2,
  X
} from "lucide-react";
import {
  ACCENT_PRESETS,
  COSMIC_PRESETS,
  UiSettings,
  applyAppearanceToDom,
  loadUiSettings,
  resolveEffectiveTheme,
  saveUiSettings
} from "./settingsStore";
import SkSelect from "./SkSelect";

type SettingsTab =
  | "general"
  | "appearance"
  | "java"
  | "storage"
  | "defaults"
  | "privacy"
  | "notifications"
  | "about";

interface LauncherSettings {
  theme: string;
  memory_mb: number;
  java_path: string | null;
}

interface JavaInfo {
  installed: boolean;
  path: string | null;
  version: string | null;
  details: string;
}

interface SettingsModalProps {
  username: string;
  onChangeUsername: (name: string) => void;
  onClose: () => void;
  onToast: (message: string) => void;
}

const TABS: { id: SettingsTab; label: string; subtitle: string; icon: typeof Settings }[] = [
  { id: "general", label: "General", subtitle: "Perfil, idioma y comportamiento de lanzamiento", icon: Settings },
  { id: "appearance", label: "Apariencia", subtitle: "Personaliza el aspecto de tu aplicación", icon: Palette },
  { id: "java", label: "Java", subtitle: "Entorno de ejecución, memoria y argumentos JVM", icon: Coffee },
  { id: "storage", label: "Almacenamiento", subtitle: "Rutas de juego, caché e integridad de archivos", icon: HardDrive },
  { id: "defaults", label: "Opciones predeterminadas", subtitle: "Valores base al crear nuevas instancias", icon: SlidersHorizontal },
  { id: "privacy", label: "Privacidad", subtitle: "Seguridad de mods, presencia y registros", icon: Shield },
  { id: "notifications", label: "Notificaciones", subtitle: "Alertas de descargas, actualizaciones y errores", icon: Bell },
  { id: "about", label: "Acerca de", subtitle: "Información de versión y plataforma", icon: Info }
];

export default function SettingsModal({
  username,
  onChangeUsername,
  onClose,
  onToast
}: SettingsModalProps) {
  const [tab, setTab] = useState<SettingsTab>("appearance");
  const [ui, setUi] = useState<UiSettings>(() => loadUiSettings());
  const [hexDraft, setHexDraft] = useState(() => loadUiSettings().accentColor.toUpperCase());
  const [localUsername, setLocalUsername] = useState(username);
  const [memoryMb, setMemoryMb] = useState(4096);
  const [javaPath, setJavaPath] = useState("");
  const [javaInfo, setJavaInfo] = useState<JavaInfo | null>(null);
  const [directory, setDirectory] = useState("");
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);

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

        const java = loaded.java_path
          ? await invoke<JavaInfo>("validate_java", { path: loaded.java_path }).catch(() =>
              invoke<JavaInfo>("detect_java")
            )
          : await invoke<JavaInfo>("detect_java");
        if (active) setJavaInfo(java);
      } catch (err) {
        console.error(err);
      }
    };
    void loadAll();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    applyAppearanceToDom(ui);
    setHexDraft(ui.accentColor.toUpperCase());
  }, [ui]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const updateUi = <K extends keyof UiSettings>(key: K, value: UiSettings[K]) => {
    setUi(prev => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const effective = resolveEffectiveTheme(ui.theme);
      const backendTheme = effective === "dark" ? "graphite" : "pure-black";
      await invoke("save_launcher_settings", {
        settings: {
          theme: backendTheme,
          memory_mb: memoryMb,
          java_path: javaPath.trim() || null
        }
      });
      saveUiSettings(ui);
      applyAppearanceToDom(ui);
      const cleanName = localUsername.replace(/[^a-zA-Z0-9_]/g, "").trim() || "Player";
      onChangeUsername(cleanName);
      onToast("Ajustes guardados");
    } catch (err) {
      onToast(`Error al guardar: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const checkJava = async () => {
    setValidating(true);
    try {
      const info = javaPath.trim()
        ? await invoke<JavaInfo>("validate_java", { path: javaPath.trim() })
        : await invoke<JavaInfo>("detect_java");
      setJavaInfo(info);
      onToast(info.installed ? "Java verificado correctamente" : "No se encontró Java válido");
    } catch (err) {
      onToast(String(err));
    } finally {
      setValidating(false);
    }
  };

  const clearCache = () => {
    const keys = Object.keys(localStorage).filter(
      k => k.startsWith("noxen-cache") || k.startsWith("modrinth-")
    );
    keys.forEach(k => localStorage.removeItem(k));
    onToast("Caché temporal limpiada");
  };

  const activeTabMeta = TABS.find(t => t.id === tab) ?? TABS[0];
  const previewBg =
    resolveEffectiveTheme(ui.theme) === "light"
      ? "#eef0f6"
      : resolveEffectiveTheme(ui.theme) === "dark"
      ? "#161822"
      : "#07070a";

  return (
    <div className="sk-modal-backdrop" onClick={onClose}>
      <div className="sk-settings-modal" onClick={e => e.stopPropagation()}>
        <aside className="sk-modal-sidebar">
          <h2 className="sk-modal-title">Ajustes</h2>

          <nav className="sk-modal-nav">
            {TABS.map(item => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  className={`sk-modal-nav-item ${tab === item.id ? "active" : ""}`}
                  onClick={() => setTab(item.id)}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="sk-modal-sysinfo">
            <span>Noxen 0.1.0 Beta</span>
            <span>Windows 11</span>
          </div>
        </aside>

        <section className="sk-modal-main">
          <div className="sk-modal-head">
            <div>
              <h3>{activeTabMeta.label}</h3>
              <p>{activeTabMeta.subtitle}</p>
            </div>
            <button className="sk-modal-close" onClick={onClose} aria-label="Cerrar ajustes">
              <X size={16} />
            </button>
          </div>

          <div className="sk-modal-body">
            {tab === "general" && (
              <>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Nombre de jugador</strong>
                      <span>Se usa en el perfil local y al iniciar tus instancias</span>
                    </div>
                    <input
                      className="sk-input"
                      style={{ width: 190 }}
                      value={localUsername}
                      maxLength={16}
                      onChange={e => setLocalUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ""))}
                    />
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Idioma</strong>
                      <span>Idioma principal de la interfaz de Noxen</span>
                    </div>
                    <SkSelect
                      minWidth={165}
                      value={ui.language}
                      onChange={val => updateUi("language", val)}
                      options={[
                        { value: "es", label: "Español" },
                        { value: "en", label: "English" },
                        { value: "pt", label: "Português" }
                      ]}
                    />
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Canal de actualizaciones</strong>
                      <span>Recibe versiones estables o compilaciones beta anticipadas</span>
                    </div>
                    <div className="sk-segmented">
                      <button
                        className={ui.updateChannel === "stable" ? "active" : ""}
                        onClick={() => updateUi("updateChannel", "stable")}
                      >
                        Estable
                      </button>
                      <button
                        className={ui.updateChannel === "beta" ? "active" : ""}
                        onClick={() => updateUi("updateChannel", "beta")}
                      >
                        Beta
                      </button>
                    </div>
                  </div>
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Iniciar maximizado</strong>
                      <span>Abre la ventana de Noxen en pantalla maximizada al iniciar</span>
                    </div>
                    <button
                      className={`sk-switch ${ui.startMaximized ?? true ? "on" : ""}`}
                      onClick={() => updateUi("startMaximized", !(ui.startMaximized ?? true))}
                    >
                      <span className="sk-switch-thumb" />
                    </button>
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Al iniciar Minecraft</strong>
                      <span>Qué hace el launcher cuando el juego arranca</span>
                    </div>
                    <SkSelect
                      minWidth={210}
                      value={ui.launchBehavior}
                      onChange={val => updateUi("launchBehavior", val as UiSettings["launchBehavior"])}
                      options={[
                        { value: "minimize", label: "Minimizar launcher" },
                        { value: "hide", label: "Ocultar en segundo plano" },
                        { value: "keep", label: "Mantener abierto" }
                      ]}
                    />
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Descargas paralelas</strong>
                      <span>Hilos simultáneos para acelerar librerías y modpacks</span>
                    </div>
                    <SkSelect
                      minWidth={210}
                      value={String(ui.concurrentDownloads)}
                      onChange={val => updateUi("concurrentDownloads", Number(val))}
                      options={[
                        { value: "4", label: "4 hilos" },
                        { value: "8", label: "8 hilos (Recomendado)" },
                        { value: "12", label: "12 hilos" },
                        { value: "16", label: "16 hilos" }
                      ]}
                    />
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Mostrar versiones Snapshot</strong>
                      <span>Incluye snapshots semanales y versiones experimentales</span>
                    </div>
                    <button
                      className={`sk-switch ${ui.showSnapshots ? "on" : ""}`}
                      onClick={() => updateUi("showSnapshots", !ui.showSnapshots)}
                    >
                      <span className="sk-switch-thumb" />
                    </button>
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Clave API de CurseForge (opcional)</strong>
                      <span>Déjalo vacío para usar el proxy público automático sin clave</span>
                    </div>
                    <input
                      className="sk-input"
                      type="password"
                      style={{ width: 210 }}
                      placeholder="Opcional ($2a$10$...)"
                      value={ui.curseforgeApiKey ?? ""}
                      onChange={e => updateUi("curseforgeApiKey", e.target.value)}
                    />
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Aceleración por hardware</strong>
                      <span>Usa la GPU para suavizar animaciones y desenfoques</span>
                    </div>
                    <button
                      className={`sk-switch ${ui.hardwareAcceleration ? "on" : ""}`}
                      onClick={() => updateUi("hardwareAcceleration", !ui.hardwareAcceleration)}
                    >
                      <span className="sk-switch-thumb" />
                    </button>
                  </div>
                </div>
              </>
            )}

            {tab === "appearance" && (
              <>
                <div
                  className={`sk-preview-stage ${ui.cosmicBg ? "cosmic" : ""}`}
                  style={{
                    ["--prev-bg" as string]: previewBg,
                    ["--prev-glow" as string]: `${ui.accentColor}38`
                  }}
                >
                  <div className="sk-preview-rail">
                    <div className="sk-preview-dot" style={{ background: ui.accentColor }} />
                    <div className="sk-preview-dot muted" />
                    <div className="sk-preview-dot muted" />
                  </div>
                  <div className="sk-preview-center">
                    <div className="sk-preview-bar" style={{ width: "55%" }} />
                    <div className="sk-preview-bar" style={{ width: "32%", opacity: 0.5 }} />
                    <div className="sk-preview-cards">
                      <span />
                      <span />
                      <span />
                    </div>
                  </div>
                  {ui.layoutMode === "modern" && (
                    <div className="sk-preview-right">
                      <div className="sk-preview-bar" style={{ width: "70%" }} />
                      <div className="sk-preview-bar" style={{ width: "90%", opacity: 0.35 }} />
                      <div className="sk-preview-bar" style={{ width: "60%", opacity: 0.35 }} />
                    </div>
                  )}
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Theme</strong>
                      <span>
                        {ui.theme === "system"
                          ? "Sigue la configuración de tu sistema"
                          : `Modo ${ui.theme.toUpperCase()} activo`}
                      </span>
                    </div>
                    <div className="sk-theme-grid">
                      {(
                        [
                          { id: "system", label: "Sistema" },
                          { id: "light", label: "Claro" },
                          { id: "dark", label: "Oscuro" },
                          { id: "oled", label: "OLED" }
                        ] as const
                      ).map(item => (
                        <button
                          key={item.id}
                          className={`sk-theme-tile ${ui.theme === item.id ? "active" : ""}`}
                          onClick={() => updateUi("theme", item.id)}
                        >
                          <div className={`sk-theme-thumb ${item.id}`} />
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Acento de color</strong>
                      <span>{ui.accentName} ({ui.accentColor.toUpperCase()})</span>
                    </div>
                    <div className="sk-accent-row">
                      {ACCENT_PRESETS.map(preset => (
                        <button
                          key={preset.color}
                          className={`sk-accent-swatch ${
                            ui.accentColor.toLowerCase() === preset.color ? "active" : ""
                          }`}
                          style={{ background: preset.color }}
                          title={preset.name}
                          onClick={() => {
                            updateUi("accentColor", preset.color);
                            updateUi("accentName", preset.name);
                          }}
                        />
                      ))}
                      <label className="sk-accent-custom" title="Selector libre de color">
                        <Pipette size={12} />
                        <input
                          type="color"
                          value={ui.accentColor}
                          onChange={e => {
                            updateUi("accentColor", e.target.value);
                            updateUi("accentName", "Personalizado");
                          }}
                        />
                      </label>
                      <input
                        className="sk-input"
                        style={{ width: 86, height: 28, fontSize: 11.5, fontFamily: "Consolas, monospace", padding: "0 8px" }}
                        maxLength={7}
                        value={hexDraft}
                        onChange={e => {
                          const raw = e.target.value.toUpperCase();
                          const v = raw.startsWith("#") ? raw : `#${raw}`;
                          if (/^#[0-9A-F]{0,6}$/.test(v)) {
                            setHexDraft(v);
                            if (v.length === 7) {
                              updateUi("accentColor", v.toLowerCase());
                              updateUi("accentName", "Personalizado");
                            }
                          }
                        }}
                        title="Código HEX personalizado"
                      />
                    </div>
                  </div>

                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy">
                      <strong>Fuerza del acento ({ui.accentStrength ?? 120}%)</strong>
                      <span>Refuerza el brillo, bordes y contraste del color acento en toda la UI</span>
                    </div>
                    <input
                      type="range"
                      min={65}
                      max={160}
                      step={5}
                      value={ui.accentStrength ?? 120}
                      onChange={e => updateUi("accentStrength", Number(e.target.value))}
                      style={{ accentColor: ui.accentColor, width: "100%" }}
                    />
                  </div>
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Diseño</strong>
                      <span>Dos barras laterales, navegación compacta con iconos</span>
                    </div>
                    <div className="sk-segmented">
                      <button
                        className={ui.layoutMode === "modern" ? "active" : ""}
                        onClick={() => updateUi("layoutMode", "modern")}
                      >
                        Moderno
                      </button>
                      <button
                        className={ui.layoutMode === "classic" ? "active" : ""}
                        onClick={() => updateUi("layoutMode", "classic")}
                      >
                        Clásico
                      </button>
                    </div>
                  </div>

                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy">
                      <strong>Transparencia de los widgets ({ui.widgetTransparency ?? 16}%)</strong>
                      <span>Ajusta qué tan translúcidos son los paneles y tarjetas sobre el fondo</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={65}
                      step={5}
                      value={ui.widgetTransparency ?? 16}
                      onChange={e => updateUi("widgetTransparency", Number(e.target.value))}
                      style={{ accentColor: ui.accentColor, width: "100%" }}
                    />
                  </div>
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Fondo cósmico</strong>
                      <span>Mostrar efectos de gradiente cósmico brillante en el fondo</span>
                    </div>
                    <button
                      className={`sk-switch ${ui.cosmicBg ? "on" : ""}`}
                      onClick={() => updateUi("cosmicBg", !ui.cosmicBg)}
                    >
                      <span className="sk-switch-thumb" />
                    </button>
                  </div>

                  {ui.cosmicBg && (
                    <>
                      <div className="sk-setting-row">
                        <div className="sk-setting-copy">
                          <strong>Estilo de nebulosa</strong>
                          <span>Paleta de luz que atraviesa los paneles flotantes</span>
                        </div>
                        <div className="sk-segmented">
                          {COSMIC_PRESETS.map(p => (
                            <button
                              key={p.id}
                              className={ui.cosmicPreset === p.id ? "active" : ""}
                              onClick={() => updateUi("cosmicPreset", p.id)}
                            >
                              <span
                                style={{
                                  width: 10,
                                  height: 10,
                                  borderRadius: "50%",
                                  background: p.preview
                                }}
                              />
                              <span>{p.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="sk-setting-row vertical">
                        <div className="sk-setting-copy">
                          <strong>Brillo cósmico ({ui.cosmicIntensity}%)</strong>
                          <span>Controla la intensidad y luminosidad del fondo</span>
                        </div>
                        <input
                          type="range"
                          min={20}
                          max={180}
                          step={5}
                          value={ui.cosmicIntensity}
                          onChange={e => updateUi("cosmicIntensity", Number(e.target.value))}
                          style={{ accentColor: ui.accentColor, width: "100%" }}
                        />
                      </div>
                    </>
                  )}
                </div>
              </>
            )}

            {tab === "java" && (
              <>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Gestión automática de Java</strong>
                      <span>Selecciona la versión óptima de Java según la versión de Minecraft</span>
                    </div>
                    <button
                      className={`sk-switch ${ui.autoManageJava ? "on" : ""}`}
                      onClick={() => updateUi("autoManageJava", !ui.autoManageJava)}
                    >
                      <span className="sk-switch-thumb" />
                    </button>
                  </div>

                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy">
                      <strong>Memoria RAM asignada ({(memoryMb / 1024).toFixed(1)} GB)</strong>
                      <span>Memoria máxima (-Xmx) asignada al proceso de Minecraft</span>
                    </div>
                    <input
                      type="range"
                      min={1024}
                      max={16384}
                      step={512}
                      value={memoryMb}
                      onChange={e => setMemoryMb(Number(e.target.value))}
                      style={{ accentColor: ui.accentColor, width: "100%" }}
                    />
                    <div className="sk-ram-presets">
                      {[2048, 4096, 6144, 8192, 12288].map(val => (
                        <button
                          key={val}
                          className={memoryMb === val ? "active" : ""}
                          onClick={() => setMemoryMb(val)}
                        >
                          {val / 1024} GB
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy">
                      <strong>Ruta del ejecutable Java</strong>
                      <span>Déjalo vacío para usar el Java detectado automáticamente</span>
                    </div>
                    <div className="sk-inline-controls">
                      <input
                        className="sk-input"
                        style={{ flex: 1, minWidth: 220 }}
                        value={javaPath}
                        placeholder="Detección automática del sistema"
                        onChange={e => setJavaPath(e.target.value)}
                      />
                      <button
                        className="sk-btn-secondary"
                        onClick={checkJava}
                        disabled={validating}
                      >
                        <RefreshCw size={13} />
                        {validating ? "Validando..." : "Comprobar"}
                      </button>
                    </div>
                    <div className="sk-code-box">
                      {javaInfo?.installed ? (
                        <>
                          <CheckCircle2
                            size={13}
                            style={{ display: "inline", marginRight: 6, color: "#4ade80" }}
                          />
                          {javaInfo.version} — {javaInfo.path}
                        </>
                      ) : (
                        javaInfo?.details ?? "Comprobando entorno Java..."
                      )}
                    </div>
                  </div>

                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy">
                      <strong>Argumentos JVM predeterminados</strong>
                      <span>Banderas adicionales para optimización de garbage collector</span>
                    </div>
                    <input
                      className="sk-input"
                      value={ui.jvmArgs}
                      onChange={e => updateUi("jvmArgs", e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            {tab === "storage" && (
              <>
                <div className="sk-group-card">
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy">
                      <strong>Directorio raíz de datos</strong>
                      <span>Ubicación donde se almacenan instancias, mundos, mods y assets</span>
                    </div>
                    <div className="sk-code-box">{directory || "Cargando..."}</div>
                    <div className="sk-inline-controls">
                      <button
                        className="sk-btn-secondary"
                        onClick={() => openPath(directory)}
                        disabled={!directory}
                      >
                        <FolderOpen size={14} /> Abrir carpeta
                      </button>
                      <button
                        className="sk-btn-secondary"
                        onClick={async () => {
                          await navigator.clipboard.writeText(directory);
                          onToast("Ruta copiada al portapapeles");
                        }}
                        disabled={!directory}
                      >
                        <Copy size={14} /> Copiar ruta
                      </button>
                    </div>
                  </div>
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Aislamiento por instancia</strong>
                      <span>Separa carpetas de mods, configs y mundos entre cada instancia</span>
                    </div>
                    <button
                      className={`sk-switch ${ui.separateInstanceDirs ? "on" : ""}`}
                      onClick={() => updateUi("separateInstanceDirs", !ui.separateInstanceDirs)}
                    >
                      <span className="sk-switch-thumb" />
                    </button>
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Verificar integridad al iniciar</strong>
                      <span>Comprueba hashes de librerías antes de lanzar el juego</span>
                    </div>
                    <button
                      className={`sk-switch ${ui.verifyIntegrity ? "on" : ""}`}
                      onClick={() => updateUi("verifyIntegrity", !ui.verifyIntegrity)}
                    >
                      <span className="sk-switch-thumb" />
                    </button>
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Limpiar caché de contenido</strong>
                      <span>Libera datos temporales de búsquedas en Modrinth</span>
                    </div>
                    <button className="sk-btn-secondary" onClick={clearCache}>
                      <Trash2 size={14} /> Limpiar caché
                    </button>
                  </div>
                </div>
              </>
            )}

            {tab === "defaults" && (
              <>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Resolución de ventana</strong>
                      <span>Dimensiones iniciales del juego en modo ventana</span>
                    </div>
                    <div className="sk-inline-controls">
                      <input
                        className="sk-input sk-input-sm"
                        type="number"
                        value={ui.defaultWidth}
                        onChange={e => updateUi("defaultWidth", Number(e.target.value) || 1280)}
                      />
                      <span>×</span>
                      <input
                        className="sk-input sk-input-sm"
                        type="number"
                        value={ui.defaultHeight}
                        onChange={e => updateUi("defaultHeight", Number(e.target.value) || 720)}
                      />
                    </div>
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Iniciar en pantalla completa</strong>
                      <span>Lanza nuevas instancias en fullscreen automáticamente</span>
                    </div>
                    <button
                      className={`sk-switch ${ui.startFullscreen ? "on" : ""}`}
                      onClick={() => updateUi("startFullscreen", !ui.startFullscreen)}
                    >
                      <span className="sk-switch-thumb" />
                    </button>
                  </div>

                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Cargador predeterminado</strong>
                      <span>Mod loader preseleccionado al crear una nueva instancia</span>
                    </div>
                    <SkSelect
                      minWidth={155}
                      value={ui.defaultLoader}
                      onChange={val => updateUi("defaultLoader", val)}
                      options={["Fabric", "Vanilla", "Forge", "NeoForge", "Quilt"].map(ld => ({
                        value: ld,
                        label: ld
                      }))}
                    />
                  </div>
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy">
                      <strong>Launch Hooks globales</strong>
                      <span>Comandos opcionales antes de iniciar y al cerrar el juego</span>
                    </div>
                    <input
                      className="sk-input"
                      placeholder="Pre-launch command (opcional)"
                      value={ui.preLaunchHook}
                      onChange={e => updateUi("preLaunchHook", e.target.value)}
                    />
                    <input
                      className="sk-input"
                      placeholder="Post-exit command (opcional)"
                      value={ui.postExitHook}
                      onChange={e => updateUi("postExitHook", e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            {tab === "privacy" && (
              <div className="sk-group-card">
                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Discord Rich Presence</strong>
                    <span>Muestra en Discord la instancia y versión que estás jugando</span>
                  </div>
                  <button
                    className={`sk-switch ${ui.discordRpc ? "on" : ""}`}
                    onClick={() => updateUi("discordRpc", !ui.discordRpc)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Escáner de seguridad de mods</strong>
                    <span>Verifica firmas y hashes SHA-512 antes de instalar archivos .jar</span>
                  </div>
                  <button
                    className={`sk-switch ${ui.modSecurityScan ? "on" : ""}`}
                    onClick={() => updateUi("modSecurityScan", !ui.modSecurityScan)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Ocultar nombre en registros</strong>
                    <span>Redacta tu nombre de usuario en logs compartidos y diagnósticos</span>
                  </div>
                  <button
                    className={`sk-switch ${ui.hideUsernameInLogs ? "on" : ""}`}
                    onClick={() => updateUi("hideUsernameInLogs", !ui.hideUsernameInLogs)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Reportes de errores anónimos</strong>
                    <span>Ayuda a mejorar la estabilidad enviando trazas sin datos personales</span>
                  </div>
                  <button
                    className={`sk-switch ${ui.anonymousTelemetry ? "on" : ""}`}
                    onClick={() => updateUi("anonymousTelemetry", !ui.anonymousTelemetry)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </div>
              </div>
            )}

            {tab === "notifications" && (
              <div className="sk-group-card">
                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Notificaciones en la aplicación</strong>
                    <span>Muestra avisos flotantes en la esquina inferior derecha</span>
                  </div>
                  <button
                    className={`sk-switch ${ui.notifyToasts ? "on" : ""}`}
                    onClick={() => updateUi("notifyToasts", !ui.notifyToasts)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Descargas completadas</strong>
                    <span>Avisa cuando una instancia o modpack termine de instalarse</span>
                  </div>
                  <button
                    className={`sk-switch ${ui.notifyDownloads ? "on" : ""}`}
                    onClick={() => updateUi("notifyDownloads", !ui.notifyDownloads)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Actualizaciones de mods</strong>
                    <span>Indica cuando haya nuevas versiones disponibles en Modrinth</span>
                  </div>
                  <button
                    className={`sk-switch ${ui.notifyUpdates ? "on" : ""}`}
                    onClick={() => updateUi("notifyUpdates", !ui.notifyUpdates)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Alertas de cierre inesperado</strong>
                    <span>Muestra un resumen si Minecraft finaliza con un código de error</span>
                  </div>
                  <button
                    className={`sk-switch ${ui.notifyCrash ? "on" : ""}`}
                    onClick={() => updateUi("notifyCrash", !ui.notifyCrash)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </div>
              </div>
            )}

            {tab === "about" && (
              <div className="sk-group-card">
                <div className="sk-setting-row">
                  <div className="sk-inline-controls">
                    <div className="sk-logo-mark" style={{ width: 40, height: 40 }}>
                      <NoxenLogo size={36} variant="badge" />
                    </div>
                    <div className="sk-setting-copy">
                      <strong>Noxen Launcher 0.1.0 Beta</strong>
                      <span>Construido con Tauri v2 + React 19 + TypeScript</span>
                    </div>
                  </div>
                  <button
                    className="sk-btn-secondary"
                    onClick={() => onToast("Estás en la versión más reciente (0.1.0 Beta)")}
                  >
                    Buscar actualizaciones
                  </button>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Integraciones nativas</strong>
                    <span>Modrinth API v2 · Gestión local de instancias · Java Runtime</span>
                  </div>
                  <span style={{ fontSize: 12, color: "var(--nx-text-muted)" }}>Activo</span>
                </div>
              </div>
            )}
          </div>

          <div className="sk-modal-footer">
            <button className="sk-save-btn" onClick={handleSave} disabled={saving}>
              <Check size={15} />
              <span>{saving ? "Guardando..." : "Guardar cambios"}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}