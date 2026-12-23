import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Boxes, Check, Coffee, FolderOpen, History, Keyboard, LayoutGrid,
  Monitor, RefreshCw, Terminal, Trash2, Upload, Wrench, X
} from "lucide-react";
import IconPickerModal from "./IconPickerModal";
import SkSelect from "./SkSelect";
import { getInstanceCustomIcon, getPresetMeta, saveInstanceCustomIcon } from "./instanceIcons";
import { loadUiSettings } from "./settingsStore";

export interface InstanceItem {
  id: string; name: string; version: string; loader: string;
  java_path?: string | null; icon_preset?: string; folder_name?: string | null;
  custom_memory_mb?: number | null; jvm_args?: string | null;
  custom_window?: boolean; window_width?: number | null; window_height?: number | null; fullscreen?: boolean | null;
  pre_launch_hook?: string | null; post_exit_hook?: string | null;
  play_time_secs?: number; last_played_at?: number | null;
}

export interface MinecraftVersion { id: string; version_type: string; release_time: string; }

type InstTab = "general" | "install" | "window" | "controls" | "java" | "hooks" | "inherited";

interface GlobalLauncherInfo {
  memory_mb: number; java_path: string | null; jvm_args: string;
  default_width: number; default_height: number; start_fullscreen?: boolean;
  auto_manage_java?: boolean; pre_launch_hook?: string; post_exit_hook?: string;
}

interface InstanceSettingsModalProps {
  instance: InstanceItem; allInstances?: InstanceItem[]; versions: MinecraftVersion[];
  onSave: (updated: InstanceItem) => void; onRepair: (instance: InstanceItem) => void;
  onDelete: (instance: InstanceItem) => void; onExport?: (instance: InstanceItem) => void;
  onClose: () => void; onToast?: (msg: string) => void;
}

const TABS: { id: InstTab; label: string; subtitle: string; icon: typeof LayoutGrid }[] = [
  { id: "general", label: "General", subtitle: "Nombre, icono y acciones de la instancia", icon: LayoutGrid },
  { id: "install", label: "Instalación", subtitle: "Versión de Minecraft y cargador de mods", icon: Boxes },
  { id: "window", label: "Ventana", subtitle: "Resolución y pantalla completa al iniciar", icon: Monitor },
  { id: "controls", label: "Controles y options.txt", subtitle: "Copia o restablece el perfil de controles de la instancia", icon: Keyboard },
  { id: "java", label: "Java y Memoria", subtitle: "Ejecutable Java, RAM y flags JVM específicos", icon: Coffee },
  { id: "hooks", label: "Launch Hooks", subtitle: "Comandos previos y posteriores al juego", icon: Terminal },
  { id: "inherited", label: "Opciones heredadas", subtitle: "Valores efectivos actuales aplicados al lanzar", icon: History }
];

const RES_PRESETS = [
  { label: "720p", w: 1280, h: 720 },
  { label: "900p", w: 1600, h: 900 },
  { label: "1080p", w: 1920, h: 1080 },
  { label: "1440p", w: 2560, h: 1440 }
];

export default function InstanceSettingsModal({
  instance, allInstances = [], versions, onSave, onRepair, onDelete, onExport, onClose, onToast
}: InstanceSettingsModalProps) {
  const globalUi = loadUiSettings();
  const [tab, setTab] = useState<InstTab>("general");
  const [name, setName] = useState(instance.name);
  const [version, setVersion] = useState(instance.version);
  const [loader, setLoader] = useState(instance.loader);
  const [iconPreset, setIconPreset] = useState(instance.icon_preset || "lectern");
  const [customIcon, setCustomIcon] = useState<string | null>(() => getInstanceCustomIcon(instance.id));
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [repairing, setRepairing] = useState(false);

  const [javaPath, setJavaPath] = useState(instance.java_path ?? "");
  const [useCustomMem, setUseCustomMem] = useState(!!instance.custom_memory_mb);
  const [customMemMb, setCustomMemMb] = useState(instance.custom_memory_mb ?? 4096);
  const [instJvmArgs, setInstJvmArgs] = useState(instance.jvm_args ?? "");
  const [javaResult, setJavaResult] = useState("");
  const [validatingJava, setValidatingJava] = useState(false);

  const [customWindow, setCustomWindow] = useState(!!instance.custom_window);
  const [width, setWidth] = useState(instance.window_width ?? globalUi.defaultWidth ?? 1280);
  const [height, setHeight] = useState(instance.window_height ?? globalUi.defaultHeight ?? 720);
  const [fullscreen, setFullscreen] = useState(instance.fullscreen ?? false);

  const [preHook, setPreHook] = useState(instance.pre_launch_hook ?? "");
  const [postHook, setPostHook] = useState(instance.post_exit_hook ?? "");

  const [hasOptionsTxt, setHasOptionsTxt] = useState(false);
  const [copySourceId, setCopySourceId] = useState("");
  const [globalInfo, setGlobalInfo] = useState<GlobalLauncherInfo | null>(null);

  useEffect(() => {
    invoke<boolean>("get_instance_options_status", { instanceId: instance.id }).then(setHasOptionsTxt).catch(() => {});
    invoke<GlobalLauncherInfo>("load_launcher_settings").then(setGlobalInfo).catch(() => {});
  }, [instance.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !iconPickerOpen) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, iconPickerOpen]);

  const validateJava = async () => {
    setValidatingJava(true);
    try {
      const info = javaPath.trim()
        ? await invoke<{ installed: boolean; version: string | null; details: string }>("validate_java", { path: javaPath.trim() })
        : await invoke<{ installed: boolean; version: string | null; details: string }>("detect_java");
      setJavaResult(info.installed ? `Java válido: ${info.version ?? "Detectado"}` : `No válido: ${info.details}`);
    } catch (err) { setJavaResult(String(err)); } finally { setValidatingJava(false); }
  };

  const browseJava = async () => {
    try {
      const picked = await invoke<string | null>("pick_java_executable");
      if (picked) {
        setJavaPath(picked);
        const info = await invoke<{ installed: boolean; version: string | null; details: string }>("validate_java", { path: picked });
        setJavaResult(info.installed ? `Java válido: ${info.version ?? "Detectado"}` : `No válido: ${info.details}`);
      }
    } catch (err) { onToast?.(String(err)); }
  };

  const handleSave = () => {
    const clean = name.trim() || instance.name;
    const clampedW = Math.max(640, Math.min(7680, Math.round(width || 1280)));
    const clampedH = Math.max(480, Math.min(4320, Math.round(height || 720)));
    saveInstanceCustomIcon(instance.id, customIcon);
    onSave({
      ...instance,
      name: clean,
      version,
      loader,
      icon_preset: iconPreset,
      java_path: javaPath.trim() || null,
      custom_memory_mb: useCustomMem ? customMemMb : null,
      jvm_args: instJvmArgs.trim() || null,
      custom_window: customWindow,
      window_width: customWindow ? clampedW : null,
      window_height: customWindow ? clampedH : null,
      fullscreen: customWindow ? fullscreen : null,
      pre_launch_hook: preHook.trim() || null,
      post_exit_hook: postHook.trim() || null
    });
    onToast?.("Ajustes de la instancia guardados");
    onClose();
  };

  const activeMeta = TABS.find(t => t.id === tab) ?? TABS[0];
  const presetMeta = getPresetMeta(iconPreset);
  const otherInstances = allInstances.filter(i => i.id !== instance.id);
  const globalFullscreen = globalInfo?.start_fullscreen ?? globalUi.startFullscreen;
  const globalW = globalInfo?.default_width ?? globalUi.defaultWidth ?? 1280;
  const globalH = globalInfo?.default_height ?? globalUi.defaultHeight ?? 720;
  const effectiveFullscreen = customWindow ? fullscreen : globalFullscreen;

  return (
    <div className="sk-modal-backdrop" onClick={onClose}>
      <div className="sk-settings-modal" onClick={e => e.stopPropagation()}>
        <aside className="sk-modal-sidebar">
          <h2 className="sk-modal-title" style={{ fontSize: 17 }}>Ajustes de la instancia</h2>
          <nav className="sk-modal-nav">
            {TABS.map(item => {
              const Icon = item.icon;
              return (
                <button key={item.id} type="button" className={`sk-modal-nav-item ${tab === item.id ? "active" : ""}`} onClick={() => setTab(item.id)}>
                  <Icon size={16} /><span>{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="sk-modal-sysinfo"><span>Minecraft {version}</span><span>{loader}</span></div>
        </aside>

        <section className="sk-modal-main">
          <div className="sk-modal-head">
            <div><h3>{activeMeta.label}</h3><p>{activeMeta.subtitle}</p></div>
            <button type="button" className="sk-modal-close" onClick={onClose}><X size={16} /></button>
          </div>

          <div className="sk-modal-body">
            {tab === "general" && (
              <>
                <span className="sk-section-label">Identidad</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row" style={{ alignItems: "center" }}>
                    <button type="button" className="sk-inst-avatar sk-inst-avatar-btn" style={{ background: presetMeta.bg, color: presetMeta.fg }} onClick={() => setIconPickerOpen(true)} title="Clic para cambiar o subir icono">
                      {customIcon ? <img src={customIcon} alt={name} /> : presetMeta.svgDataUrl ? <img src={presetMeta.svgDataUrl} alt={name} /> : <span>{presetMeta.short}</span>}
                    </button>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--nx-text-muted)" }}>Nombre de la instancia</div>
                      <input className="sk-input" style={{ width: "100%", height: 42 }} value={name} maxLength={35} onChange={e => setName(e.target.value)} />
                    </div>
                  </div>
                </div>

                <span className="sk-section-label">Acciones de instancia</span>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <button type="button" className="sk-action-row-btn" disabled={repairing} onClick={() => { setRepairing(true); Promise.resolve(onRepair(instance)).finally(() => setRepairing(false)); }}>
                    <div className="sk-action-badge warn"><Wrench size={18} /></div>
                    <div className="sk-setting-copy"><strong>{repairing ? "Reparando instancia..." : "Reparar instancia"}</strong><span>Verifica e instala archivos base y librerías faltantes</span></div>
                  </button>
                  {onExport && (
                    <button type="button" className="sk-action-row-btn" onClick={() => { onClose(); onExport(instance); }}>
                      <div className="sk-action-badge" style={{ background: "rgba(var(--nx-accent-rgb), 0.16)", color: "var(--nx-accent)", border: "1px solid var(--nx-accent-border)" }}><Upload size={18} /></div>
                      <div className="sk-setting-copy"><strong>Exportar instancia (.noxen)</strong><span>Empaqueta mods, configs, icono y mundos en un archivo .noxen</span></div>
                    </button>
                  )}
                  <button type="button" className="sk-action-row-btn" onClick={() => { onClose(); window.dispatchEvent(new CustomEvent("noxen-open-publish", { detail: { inst: instance, existing: null } })); }}>
                    <div className="sk-action-badge" style={{ background: "rgba(var(--nx-accent-rgb), 0.16)", color: "var(--nx-accent)", border: "1px solid var(--nx-accent-border)" }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.59 13.51 6.83 3.98" /><path d="m15.41 6.51-6.82 3.98" /></svg></div>
                    <div className="sk-setting-copy"><strong>Publicar / compartir instancia</strong><span>Sube solo el manifiesto ligero (máx. 100 KB) para amigos o por código</span></div>
                  </button>
                  <button type="button" className="sk-action-row-btn" onClick={() => { onDelete(instance); onClose(); }}>
                    <div className="sk-action-badge danger"><Trash2 size={18} /></div>
                    <div className="sk-setting-copy"><strong>Eliminar instancia</strong><span>Eliminar permanentemente esta instancia y sus archivos</span></div>
                  </button>
                </div>
              </>
            )}

            {tab === "install" && (
              <div className="sk-group-card">
                <div className="sk-setting-row">
                  <div className="sk-setting-copy"><strong>Versión de Minecraft</strong><span>Versión base del juego para esta instancia</span></div>
                  <SkSelect searchable minWidth={170} value={version} onChange={setVersion} options={[...(!versions.some(v => v.id === version) ? [{ value: version, label: version }] : []), ...versions.map(v => ({ value: v.id, label: v.id }))]} />
                </div>
                <div className="sk-setting-row">
                  <div className="sk-setting-copy"><strong>Cargador de mods</strong><span>Motor de mods activo en el perfil</span></div>
                  <SkSelect minWidth={155} value={loader} onChange={setLoader} options={["Vanilla", "Fabric", "NeoForge", "Forge", "Quilt"].map(ld => ({ value: ld, label: ld }))} />
                </div>
              </div>
            )}

            {tab === "window" && (
              <>
                <div className="sk-info-banner">
                  <Monitor size={15} style={{ flexShrink: 0, color: "var(--nx-accent)" }} />
                  <span>{customWindow ? <>Usando configuración <strong>personalizada</strong> para esta instancia.</> : <>Heredando ajuste global: <strong>{globalFullscreen ? "Pantalla completa" : `${globalW} × ${globalH} (Ventana)`}</strong>.</>}</span>
                </div>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Usar configuración de ventana personalizada</strong><span>Actívalo para sobrescribir la resolución y pantalla completa global</span></div>
                    <button type="button" className={`sk-switch ${customWindow ? "on" : ""}`} onClick={() => setCustomWindow(!customWindow)}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Pantalla completa</strong><span>Inicia esta instancia en fullscreen real (--fullscreen y options.txt)</span></div>
                    <button type="button" disabled={!customWindow} className={`sk-switch ${fullscreen ? "on" : ""}`} onClick={() => setFullscreen(!fullscreen)}><span className="sk-switch-thumb" /></button>
                  </div>
                  <div className="sk-setting-row vertical">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                      <div className="sk-setting-copy"><strong>Dimensiones en ventana</strong><span>Ancho y alto inicial en píxeles</span></div>
                      <div className="sk-inline-controls">
                        <input className="sk-input sk-input-sm" type="number" min={640} max={7680} disabled={!customWindow || fullscreen} value={width} onChange={e => setWidth(Number(e.target.value) || 1280)} />
                        <span>×</span>
                        <input className="sk-input sk-input-sm" type="number" min={480} max={4320} disabled={!customWindow || fullscreen} value={height} onChange={e => setHeight(Number(e.target.value) || 720)} />
                      </div>
                    </div>
                    <div className="sk-ram-presets">
                      {RES_PRESETS.map(rp => (<button type="button" key={rp.label} disabled={!customWindow || fullscreen} className={customWindow && !fullscreen && width === rp.w && height === rp.h ? "active" : ""} onClick={() => { setWidth(rp.w); setHeight(rp.h); }}>{rp.label} ({rp.w}×{rp.h})</button>))}
                    </div>
                  </div>
                </div>
              </>
            )}

            {tab === "controls" && (
              <div className="sk-group-card">
                <div className="sk-setting-row">
                  <div className="sk-setting-copy"><strong>Archivo options.txt</strong><span>{hasOptionsTxt ? "Configuración de teclas y vídeo guardada en la instancia" : "Aún no se ha generado options.txt (se crea al iniciar)"}</span></div>
                  <div className="sk-inline-controls">
                    <button type="button" className="sk-btn-secondary" onClick={() => { void invoke("open_instance_folder_in_explorer", { instanceId: instance.id, subpath: null }).catch(e => onToast?.(String(e))); }}><FolderOpen size={13} /> Abrir carpeta</button>
                    <button type="button" className="sk-btn-secondary" disabled={!hasOptionsTxt} onClick={async () => { try { await invoke("delete_instance_entry", { instanceId: instance.id, relativePath: "options.txt" }); setHasOptionsTxt(false); onToast?.("options.txt restablecido"); } catch (err) { onToast?.(String(err)); } }}><Trash2 size={13} /> Restablecer</button>
                  </div>
                </div>
                {otherInstances.length > 0 && (
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Importar controles (options.txt) desde otra instancia</strong><span>Copia teclas, sensibilidad y ajustes gráficos de otra instancia a esta</span></div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <SkSelect fullWidth value={copySourceId || otherInstances[0].id} onChange={setCopySourceId} options={otherInstances.map(i => ({ value: i.id, label: `${i.name} (${i.loader} ${i.version})` }))} />
                      </div>
                      <button type="button" className="sk-btn-secondary" style={{ flexShrink: 0 }} onClick={async () => { const srcId = copySourceId || otherInstances[0].id; try { await invoke("copy_instance_options_txt", { sourceId: srcId, targetId: instance.id }); setHasOptionsTxt(true); onToast?.("Controles (options.txt) copiados correctamente"); } catch (err) { onToast?.(String(err)); } }}>Copiar</button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === "java" && (
              <>
                <span className="sk-section-label">Memoria RAM</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy"><strong>Memoria RAM personalizada</strong><span>Actívalo para usar una asignación de RAM distinta a la global</span></div>
                    <button type="button" className={`sk-switch ${useCustomMem ? "on" : ""}`} onClick={() => setUseCustomMem(!useCustomMem)}><span className="sk-switch-thumb" /></button>
                  </div>
                  {useCustomMem && (
                    <div className="sk-setting-row vertical">
                      <div className="sk-setting-copy"><strong>Memoria asignada ({(customMemMb / 1024).toFixed(1)} GB)</strong><span>Memoria máxima (-Xmx) para esta instancia</span></div>
                      <input type="range" min={1024} max={16384} step={512} value={customMemMb} onChange={e => setCustomMemMb(Number(e.target.value))} style={{ width: "100%", accentColor: "var(--nx-accent)" }} />
                      <div className="sk-ram-presets">{[2048, 4096, 6144, 8192, 12288, 16384].map(val => (<button type="button" key={val} className={customMemMb === val ? "active" : ""} onClick={() => setCustomMemMb(val)}>{val / 1024} GB</button>))}</div>
                    </div>
                  )}
                </div>

                <span className="sk-section-label">Ejecutable y JVM</span>
                <div className="sk-group-card">
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Ruta personalizada de java.exe</strong><span>Déjalo vacío para heredar el Java global de Ajustes</span></div>
                    <div className="sk-inline-controls">
                      <input className="sk-input" style={{ flex: 1, minWidth: 180 }} value={javaPath} placeholder="Heredado de Ajustes globales" onChange={e => setJavaPath(e.target.value)} />
                      <button type="button" className="sk-btn-secondary" onClick={() => void browseJava()}><FolderOpen size={13} /> Examinar</button>
                      <button type="button" className="sk-btn-secondary" disabled={validatingJava} onClick={() => void validateJava()}><RefreshCw size={13} /> {validatingJava ? "Validando..." : "Validar"}</button>
                    </div>
                    {javaResult && <div className="sk-code-box">{javaResult}</div>}
                  </div>
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy"><strong>Argumentos JVM personalizados</strong><span>Déjalo vacío para usar los argumentos JVM globales</span></div>
                    <input className="sk-input" placeholder={globalInfo?.jvm_args || "-XX:+UseG1GC ..."} value={instJvmArgs} onChange={e => setInstJvmArgs(e.target.value)} />
                  </div>
                </div>
              </>
            )}

            {tab === "hooks" && (
              <div className="sk-group-card">
                <div className="sk-setting-row vertical">
                  <div className="sk-setting-copy"><strong>Comandos de inicio y cierre (CMD / Shell)</strong><span>Se ejecutan en la carpeta de esta instancia antes de abrir o al cerrar el juego</span></div>
                  <input className="sk-input" placeholder="Pre-launch command (opcional)" value={preHook} onChange={e => setPreHook(e.target.value)} />
                  <input className="sk-input" placeholder="Post-exit command (opcional)" value={postHook} onChange={e => setPostHook(e.target.value)} />
                </div>
              </div>
            )}

            {tab === "inherited" && (
              <div className="sk-group-card">
                <div className="sk-setting-row">
                  <div className="sk-setting-copy"><strong>Memoria RAM efectiva</strong><span>{useCustomMem ? "Personalizada en esta instancia" : "Heredada de Ajustes globales"}</span></div>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--nx-accent)" }}>{((useCustomMem ? customMemMb : globalInfo?.memory_mb ?? 4096) / 1024).toFixed(1)} GB</span>
                </div>
                <div className="sk-setting-row">
                  <div className="sk-setting-copy"><strong>Java efectivo</strong><span>{javaPath.trim() ? "Ruta personalizada" : (globalInfo?.auto_manage_java ?? true) ? "Gestión automática por versión MC" : "Global / Detección del sistema"}</span></div>
                  <span style={{ fontSize: 12, color: "var(--nx-text-muted)" }}>{javaPath.trim() || globalInfo?.java_path || "Automático"}</span>
                </div>
                <div className="sk-setting-row">
                  <div className="sk-setting-copy"><strong>Modo de ventana efectivo</strong><span>{customWindow ? "Personalizado en esta instancia" : "Heredado de Ajustes globales"}</span></div>
                  <span style={{ fontSize: 12, fontWeight: 600, color: effectiveFullscreen ? "var(--nx-accent)" : "var(--nx-text-muted)" }}>{effectiveFullscreen ? "Pantalla completa" : `${customWindow ? width : globalW} × ${customWindow ? height : globalH}`}</span>
                </div>
                <div className="sk-setting-row">
                  <div className="sk-setting-copy"><strong>Argumentos JVM efectivos</strong><span>{instJvmArgs.trim() ? "Personalizados" : "Heredados"}</span></div>
                  <code style={{ fontSize: 11, color: "var(--nx-text-muted)", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{instJvmArgs.trim() || globalInfo?.jvm_args || "-XX:+UseG1GC"}</code>
                </div>
                <div className="sk-setting-row">
                  <div className="sk-setting-copy"><strong>Hooks efectivos</strong><span>{(preHook.trim() || postHook.trim()) ? "Personalizados en esta instancia" : "Heredados de Ajustes globales"}</span></div>
                  <span style={{ fontSize: 12, color: "var(--nx-text-muted)" }}>{(preHook.trim() || globalInfo?.pre_launch_hook || postHook.trim() || globalInfo?.post_exit_hook) ? "Configurados" : "Ninguno"}</span>
                </div>
              </div>
            )}
          </div>

          <div className="sk-modal-footer">
            <div className="sk-modal-footer-right">
              <button type="button" className="sk-cancel-btn" onClick={onClose}>Cancelar</button>
              <button type="button" className="sk-save-btn" onClick={handleSave}><Check size={15} /><span>Guardar cambios</span></button>
            </div>
          </div>
        </section>
      </div>

      {iconPickerOpen && (
        <IconPickerModal
          initialPreset={iconPreset}
          initialCustomIcon={customIcon}
          onSave={(newPreset, newCustom) => { setIconPreset(newPreset); setCustomIcon(newCustom); }}
          onClose={() => setIconPickerOpen(false)}
        />
      )}
    </div>
  );
}
