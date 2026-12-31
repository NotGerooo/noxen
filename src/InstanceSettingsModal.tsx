import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Boxes, Coffee, Eye, FolderOpen, Keyboard, LayoutGrid, Volume2,
  Monitor, RefreshCw, Terminal, Trash2, Upload, Wrench
} from "lucide-react";
import IconPickerModal from "./IconPickerModal";
import {
  SettingsNavGroup, SettingsPanel, SettingsRow, SettingsSelect,
  SettingsShell, SettingsSlider, SettingsSubheader, SettingsSwitch
} from "./SettingsPrimitives";
import { getInstanceCustomIcon, getPresetMeta, saveInstanceCustomIcon } from "./instanceIcons";
import { loadUiSettings } from "./settingsStore";
import GameOptionsGraphics from "./GameOptionsGraphics";
import GameOptionsAudio from "./GameOptionsAudio";
import { buildChangedOptions, entriesToMap, type InstanceOptionsPayload } from "./optionsTxtHelpers";

export interface InstanceItem {
  id: string; name: string; version: string; loader: string;
  java_path?: string | null; icon_preset?: string; folder_name?: string | null;
  custom_memory_mb?: number | null; jvm_args?: string | null;
  custom_window?: boolean; window_width?: number | null; window_height?: number | null; fullscreen?: boolean | null;
  pre_launch_hook?: string | null; post_exit_hook?: string | null;
  play_time_secs?: number; last_played_at?: number | null;
}

export interface MinecraftVersion { id: string; version_type: string; release_time: string; }

type InstTab = "general" | "install" | "window" | "graphics" | "audio" | "controls" | "java" | "hooks";
type GroupKey = "instance" | "game" | "gameOpts" | "advanced";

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

const TAB_META: Record<InstTab, { label: string; subtitle: string }> = {
  general: { label: "General", subtitle: "Nombre, icono y acciones de mantenimiento" },
  install: { label: "Instalación", subtitle: "Versión de Minecraft y cargador de mods" },
  window: { label: "Ventana", subtitle: "Resolución y pantalla completa al iniciar" },
  graphics: { label: "Gráficos", subtitle: "Cambia el aspecto del juego y su fluidez" },
  audio: { label: "Música y sonido", subtitle: "Ajusta el volumen de cada categoría de audio" },
  controls: { label: "Controles y options.txt", subtitle: "Copia o restablece teclas y ajustes del juego" },
  java: { label: "Java y Memoria", subtitle: "Ejecutable Java, RAM y flags JVM específicos" },
  hooks: { label: "Launch Hooks", subtitle: "Comandos previos y posteriores al juego" }
};

const RES_PRESETS = [
  { label: "720p", w: 1280, h: 720 },
  { label: "900p", w: 1600, h: 900 },
  { label: "1080p", w: 1920, h: 1080 },
  { label: "1440p", w: 2560, h: 1440 }
];
const RAM_PRESETS = [2048, 4096, 6144, 8192, 12288, 16384].map(v => ({ label: `${v / 1024} GB`, value: v }));

export default function InstanceSettingsModal({
  instance, allInstances = [], versions, onSave, onRepair, onDelete, onExport, onClose, onToast
}: InstanceSettingsModalProps) {
  const globalUi = loadUiSettings();
  const initW = instance.window_width ?? globalUi.defaultWidth ?? 1280;
  const initH = instance.window_height ?? globalUi.defaultHeight ?? 720;
  const initFs = instance.fullscreen ?? false;
  const initMem = instance.custom_memory_mb ?? 4096;

  const [tab, setTab] = useState<InstTab>("general");
  const [openGroups, setOpenGroups] = useState<Record<GroupKey, boolean>>({ instance: true, game: true, gameOpts: true, advanced: true });
  const [name, setName] = useState(instance.name);
  const [version, setVersion] = useState(instance.version);
  const [loader, setLoader] = useState(instance.loader);
  const [iconPreset, setIconPreset] = useState(instance.icon_preset || "lectern");
  const [customIcon, setCustomIcon] = useState<string | null>(() => getInstanceCustomIcon(instance.id));
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [javaPath, setJavaPath] = useState(instance.java_path ?? "");
  const [useCustomMem, setUseCustomMem] = useState(!!instance.custom_memory_mb);
  const [customMemMb, setCustomMemMb] = useState(initMem);
  const [instJvmArgs, setInstJvmArgs] = useState(instance.jvm_args ?? "");
  const [javaResult, setJavaResult] = useState("");
  const [validatingJava, setValidatingJava] = useState(false);
  const [customWindow, setCustomWindow] = useState(!!instance.custom_window);
  const [width, setWidth] = useState(initW);
  const [height, setHeight] = useState(initH);
  const [fullscreen, setFullscreen] = useState(initFs);
  const [preHook, setPreHook] = useState(instance.pre_launch_hook ?? "");
  const [postHook, setPostHook] = useState(instance.post_exit_hook ?? "");
  const [hasOptionsTxt, setHasOptionsTxt] = useState(false);
  const [copySourceId, setCopySourceId] = useState("");
  const [globalInfo, setGlobalInfo] = useState<GlobalLauncherInfo | null>(null);
  const [optExists, setOptExists] = useState(false);
  const [optRunning, setOptRunning] = useState(false);
  const [optOrig, setOptOrig] = useState<Record<string, string>>({});
  const [optDraft, setOptDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    invoke<boolean>("get_instance_options_status", { instanceId: instance.id }).then(setHasOptionsTxt).catch(() => {});
    invoke<GlobalLauncherInfo>("load_launcher_settings").then(setGlobalInfo).catch(() => {});
    invoke<InstanceOptionsPayload>("read_instance_options", { instanceId: instance.id }).then(p => { setOptExists(p.exists); setOptRunning(p.is_running); setOptOrig(entriesToMap(p.entries)); setOptDraft({}); }).catch(() => {});
  }, [instance.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !iconPickerOpen) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, iconPickerOpen]);

  const toggleGroup = (k: GroupKey) => setOpenGroups(prev => ({ ...prev, [k]: !prev[k] }));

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

  const setOptVal = (k: string, v: string) => setOptDraft(prev => prev[k] === v ? prev : ({ ...prev, [k]: v }));
  const clearOptVal = (k: string) => setOptDraft(prev => { const n = { ...prev }; delete n[k]; return n; });
  const optChanges = buildChangedOptions(optOrig, optDraft);
  const handleSave = async () => {
    if (optChanges.length > 0 && !optRunning) {
      try { await invoke("save_instance_options", { instanceId: instance.id, changes: optChanges }); }
      catch (err) { onToast?.(String(err)); return; }
    }
    const clean = name.trim() || instance.name;
    const clampedW = Math.max(640, Math.min(7680, Math.round(width || 1280)));
    const clampedH = Math.max(480, Math.min(4320, Math.round(height || 720)));
    saveInstanceCustomIcon(instance.id, customIcon);
    onSave({
      ...instance, name: clean, version, loader, icon_preset: iconPreset,
      java_path: javaPath.trim() || null, custom_memory_mb: useCustomMem ? customMemMb : null,
      jvm_args: instJvmArgs.trim() || null, custom_window: customWindow,
      window_width: customWindow ? clampedW : null, window_height: customWindow ? clampedH : null,
      fullscreen: customWindow ? fullscreen : null,
      pre_launch_hook: preHook.trim() || null, post_exit_hook: postHook.trim() || null
    });
    onToast?.("Ajustes de la instancia guardados");
    onClose();
  };

  const activeMeta = TAB_META[tab];
  const presetMeta = getPresetMeta(iconPreset);
  const otherInstances = allInstances.filter(i => i.id !== instance.id);
  const globalFullscreen = globalInfo?.start_fullscreen ?? globalUi.startFullscreen;
  const globalW = globalInfo?.default_width ?? globalUi.defaultWidth ?? 1280;
  const globalH = globalInfo?.default_height ?? globalUi.defaultHeight ?? 720;
  const hasChanges =
    name !== instance.name || version !== instance.version || loader !== instance.loader ||
    iconPreset !== (instance.icon_preset || "lectern") || javaPath !== (instance.java_path ?? "") ||
    useCustomMem !== !!instance.custom_memory_mb || customMemMb !== initMem ||
    instJvmArgs !== (instance.jvm_args ?? "") || customWindow !== !!instance.custom_window ||
    width !== initW || height !== initH || fullscreen !== initFs ||
    preHook !== (instance.pre_launch_hook ?? "") || postHook !== (instance.post_exit_hook ?? "") || optChanges.length > 0;

  return (
    <>
      <SettingsShell
        sidebarTitle="Ajustes de la instancia"
        sidebarMeta={`${instance.name}`}
        sidebarNav={
          <>
            <SettingsNavGroup label="Instancia" icon={<LayoutGrid size={13} />} expanded={openGroups.instance} onToggle={() => toggleGroup("instance")} activeId={tab} onSelect={id => setTab(id as InstTab)} items={[{ id: "general", label: "General", icon: <LayoutGrid size={15} /> }, { id: "install", label: "Instalación", icon: <Boxes size={15} /> }]} />
            <SettingsNavGroup label="Juego" icon={<Monitor size={13} />} expanded={openGroups.game} onToggle={() => toggleGroup("game")} activeId={tab} onSelect={id => setTab(id as InstTab)} items={[{ id: "window", label: "Ventana", icon: <Monitor size={15} /> }, { id: "controls", label: "Controles", icon: <Keyboard size={15} /> }]} />
            <SettingsNavGroup label="Ajustes del juego" icon={<Eye size={13} />} expanded={openGroups.gameOpts} onToggle={() => toggleGroup("gameOpts")} activeId={tab} onSelect={id => setTab(id as InstTab)} items={[{ id: "graphics", label: "Gráficos", icon: <Eye size={15} /> }, { id: "audio", label: "Música y sonido", icon: <Volume2 size={15} /> }]} />
            <SettingsNavGroup label="Avanzado" icon={<Coffee size={13} />} expanded={openGroups.advanced} onToggle={() => toggleGroup("advanced")} activeId={tab} onSelect={id => setTab(id as InstTab)} items={[{ id: "java", label: "Java y Memoria", icon: <Coffee size={15} /> }, { id: "hooks", label: "Launch Hooks", icon: <Terminal size={15} /> }]} />
          </>
        }
        sidebarFooter={<><span>Minecraft {version}</span><span>{loader}</span></>}
        title={activeMeta.label}
        description={activeMeta.subtitle}
        onClose={onClose}
        onSave={() => void handleSave()}
        footerLeft={hasChanges ? <span className="sk-unsaved-badge">Cambios sin guardar</span> : undefined}
      >
        {tab === "general" && (
          <SettingsPanel>
            <SettingsSubheader label="Identidad" />
            <SettingsRow title="Icono y nombre" description="Identifica la instancia en tu biblioteca" modified={name !== instance.name} onReset={() => setName(instance.name)}>
              <div className="sk-inline-controls" style={{ flexWrap: "nowrap" }}>
                <button type="button" className="sk-inst-avatar sk-inst-avatar-btn" style={{ width: 42, height: 42, borderRadius: 10, background: presetMeta.bg, color: presetMeta.fg }} onClick={() => setIconPickerOpen(true)} title="Clic para cambiar o subir icono">
                  {customIcon ? <img src={customIcon} alt={name} /> : presetMeta.svgDataUrl ? <img src={presetMeta.svgDataUrl} alt={name} /> : <span>{presetMeta.short}</span>}
                </button>
                <input className="sk-input" style={{ width: 210 }} value={name} maxLength={35} onChange={e => setName(e.target.value)} />
              </div>
            </SettingsRow>
            <SettingsSubheader label="Acciones de instancia" />
            <SettingsRow title={repairing ? "Reparando instancia..." : "Reparar instancia"} description="Verifica e instala archivos base y librerías faltantes">
              <button type="button" className="sk-btn-secondary" disabled={repairing} onClick={() => { setRepairing(true); Promise.resolve(onRepair(instance)).finally(() => setRepairing(false)); }}><Wrench size={14} /> Reparar</button>
            </SettingsRow>
            {onExport && (
              <SettingsRow title="Exportar instancia (.noxen)" description="Empaqueta mods, configs, icono y mundos en un archivo .noxen">
                <button type="button" className="sk-btn-secondary" onClick={() => { onClose(); onExport(instance); }}><Upload size={14} /> Exportar</button>
              </SettingsRow>
            )}
            <SettingsRow title="Publicar / compartir instancia" description="Sube solo el manifiesto ligero (máx. 100 KB) para amigos o por código">
              <button type="button" className="sk-btn-secondary" onClick={() => { onClose(); window.dispatchEvent(new CustomEvent("noxen-open-publish", { detail: { inst: instance, existing: null } })); }}>Compartir</button>
            </SettingsRow>
            <SettingsRow title="Eliminar instancia" description="Eliminar permanentemente esta instancia y sus archivos">
              <button type="button" className="sk-btn-secondary" style={{ borderColor: "rgba(239, 68, 68, 0.35)", color: "#f87171", background: "rgba(239, 68, 68, 0.1)" }} onClick={() => { onDelete(instance); onClose(); }}><Trash2 size={14} /> Eliminar</button>
            </SettingsRow>
          </SettingsPanel>
        )}
        {tab === "install" && (
          <SettingsPanel>
            <SettingsRow title="Versión de Minecraft" description="Versión base del juego para esta instancia" modified={version !== instance.version} onReset={() => setVersion(instance.version)}>
              <SettingsSelect searchable minWidth={180} value={version} onChange={setVersion} options={[...(!versions.some(v => v.id === version) ? [{ value: version, label: version }] : []), ...versions.map(v => ({ value: v.id, label: v.id }))]} />
            </SettingsRow>
            <SettingsRow title="Cargador de mods" description="Motor de mods activo en el perfil" modified={loader !== instance.loader} onReset={() => setLoader(instance.loader)}>
              <SettingsSelect minWidth={165} value={loader} onChange={setLoader} options={["Vanilla", "Fabric", "NeoForge", "Forge", "Quilt"].map(ld => ({ value: ld, label: ld }))} />
            </SettingsRow>
          </SettingsPanel>
        )}
        {tab === "window" && (
          <>
            <div className="sk-info-banner">
              <Monitor size={15} style={{ flexShrink: 0, color: "var(--nx-accent)" }} />
              <span>{customWindow ? <>Usando configuración <strong>personalizada</strong> para esta instancia.</> : <>Heredando ajuste global: <strong>{globalFullscreen ? "Pantalla completa" : `${globalW} × ${globalH} (Ventana)`}</strong>.</>}</span>
            </div>
            <SettingsPanel>
              <SettingsRow title="Usar configuración de ventana personalizada" description="Sobrescribe la resolución y pantalla completa global" modified={customWindow !== !!instance.custom_window} onReset={() => setCustomWindow(!!instance.custom_window)}>
                <SettingsSwitch checked={customWindow} onChange={setCustomWindow} label="Usar configuración de ventana personalizada" />
              </SettingsRow>
              <SettingsRow title="Pantalla completa" description="Inicia esta instancia en fullscreen real (--fullscreen y options.txt)" modified={fullscreen !== initFs} onReset={() => setFullscreen(initFs)}>
                <SettingsSwitch checked={fullscreen} onChange={setFullscreen} disabled={!customWindow} label="Pantalla completa" />
              </SettingsRow>
              <SettingsRow title="Dimensiones en ventana" description="Ancho y alto inicial en píxeles" vertical modified={width !== initW || height !== initH} onReset={() => { setWidth(initW); setHeight(initH); }}>
                <div className="sk-inline-controls">
                  <input className="sk-input sk-input-sm" type="number" min={640} max={7680} disabled={!customWindow || fullscreen} value={width} onChange={e => setWidth(Number(e.target.value) || 1280)} />
                  <span>×</span>
                  <input className="sk-input sk-input-sm" type="number" min={480} max={4320} disabled={!customWindow || fullscreen} value={height} onChange={e => setHeight(Number(e.target.value) || 720)} />
                </div>
                <div className="sk-ram-presets">
                  {RES_PRESETS.map(rp => (<button type="button" key={rp.label} disabled={!customWindow || fullscreen} className={customWindow && !fullscreen && width === rp.w && height === rp.h ? "active" : ""} onClick={() => { setWidth(rp.w); setHeight(rp.h); }}>{rp.label} ({rp.w}×{rp.h})</button>))}
                </div>
              </SettingsRow>
            </SettingsPanel>
          </>
        )}
        {tab === "graphics" && (
          <GameOptionsGraphics mcVersion={version} optionsExists={optExists} isRunning={optRunning} original={optOrig} overrides={optDraft} onSet={setOptVal} onClear={clearOptVal} />
        )}
        {tab === "audio" && (
          <GameOptionsAudio optionsExists={optExists} isRunning={optRunning} original={optOrig} overrides={optDraft} onSet={setOptVal} onClear={clearOptVal} />
        )}
        {tab === "controls" && (
          <SettingsPanel>
            <SettingsRow title="Archivo options.txt" description={hasOptionsTxt ? "Configuración de teclas y vídeo guardada en la instancia" : "Aún no se ha generado options.txt (se crea al iniciar)"}>
              <div className="sk-inline-controls">
                <button type="button" className="sk-btn-secondary" onClick={() => { void invoke("open_instance_folder_in_explorer", { instanceId: instance.id, subpath: null }).catch(e => onToast?.(String(e))); }}><FolderOpen size={13} /> Abrir carpeta</button>
                <button type="button" className="sk-btn-secondary" disabled={!hasOptionsTxt} onClick={async () => { try { await invoke("delete_instance_entry", { instanceId: instance.id, relativePath: "options.txt" }); setHasOptionsTxt(false); onToast?.("options.txt restablecido"); } catch (err) { onToast?.(String(err)); } }}><Trash2 size={13} /> Restablecer</button>
              </div>
            </SettingsRow>
            {otherInstances.length > 0 && (
              <SettingsRow title="Importar controles desde otra instancia" description="Copia teclas, sensibilidad y ajustes gráficos de otra instancia a esta" vertical>
                <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <SettingsSelect fullWidth value={copySourceId || otherInstances[0].id} onChange={setCopySourceId} options={otherInstances.map(i => ({ value: i.id, label: `${i.name} (${i.loader} ${i.version})` }))} />
                  </div>
                  <button type="button" className="sk-btn-secondary" style={{ flexShrink: 0 }} onClick={async () => { const srcId = copySourceId || otherInstances[0].id; try { await invoke("copy_instance_options_txt", { sourceId: srcId, targetId: instance.id }); setHasOptionsTxt(true); onToast?.("Controles (options.txt) copiados correctamente"); } catch (err) { onToast?.(String(err)); } }}>Copiar</button>
                </div>
              </SettingsRow>
            )}
          </SettingsPanel>
        )}
        {tab === "java" && (
          <SettingsPanel>
            <SettingsSubheader label="Memoria RAM" />
            <SettingsRow title="Memoria RAM personalizada" description="Actívalo para usar una asignación de RAM distinta a la global" modified={useCustomMem !== !!instance.custom_memory_mb} onReset={() => setUseCustomMem(!!instance.custom_memory_mb)}>
              <SettingsSwitch checked={useCustomMem} onChange={setUseCustomMem} label="Memoria RAM personalizada" />
            </SettingsRow>
            {useCustomMem && (
              <SettingsRow title="Memoria máxima (-Xmx)" description="Memoria asignada a esta instancia" vertical modified={customMemMb !== initMem} onReset={() => setCustomMemMb(initMem)}>
                <SettingsSlider value={customMemMb} min={1024} max={16384} step={512} onChange={setCustomMemMb} formatValue={v => `${(v / 1024).toFixed(1)} GB`} presets={RAM_PRESETS} />
              </SettingsRow>
            )}
            <SettingsSubheader label="Ejecutable y JVM" />
            <SettingsRow title="Ruta personalizada de java.exe" description="Déjalo vacío para usar el Java global de Ajustes" vertical modified={javaPath !== (instance.java_path ?? "")} onReset={() => setJavaPath(instance.java_path ?? "")}>
              <div className="sk-inline-controls" style={{ width: "100%" }}>
                <input className="sk-input" style={{ flex: 1, minWidth: 180 }} value={javaPath} placeholder="Ajuste global / Automático" onChange={e => setJavaPath(e.target.value)} />
                <button type="button" className="sk-btn-secondary" onClick={() => void browseJava()}><FolderOpen size={13} /> Examinar</button>
                <button type="button" className="sk-btn-secondary" disabled={validatingJava} onClick={() => void validateJava()}><RefreshCw size={13} /> {validatingJava ? "Validando..." : "Validar"}</button>
              </div>
              {javaResult && <div className="sk-code-box">{javaResult}</div>}
            </SettingsRow>
            <SettingsRow title="Argumentos JVM personalizados" description="Déjalo vacío para usar los argumentos JVM globales" vertical modified={instJvmArgs !== (instance.jvm_args ?? "")} onReset={() => setInstJvmArgs(instance.jvm_args ?? "")}>
              <input className="sk-input" placeholder={globalInfo?.jvm_args || "-XX:+UseG1GC ..."} value={instJvmArgs} onChange={e => setInstJvmArgs(e.target.value)} />
            </SettingsRow>
          </SettingsPanel>
        )}
        {tab === "hooks" && (
          <SettingsPanel>
            <SettingsRow title="Pre-launch command" description="Se ejecuta en la carpeta de la instancia antes de abrir Minecraft" vertical modified={preHook !== (instance.pre_launch_hook ?? "")} onReset={() => setPreHook(instance.pre_launch_hook ?? "")}>
              <input className="sk-input" placeholder="Comando previo (opcional)" value={preHook} onChange={e => setPreHook(e.target.value)} />
            </SettingsRow>
            <SettingsRow title="Post-exit command" description="Se ejecuta en la carpeta de la instancia al cerrar Minecraft" vertical modified={postHook !== (instance.post_exit_hook ?? "")} onReset={() => setPostHook(instance.post_exit_hook ?? "")}>
              <input className="sk-input" placeholder="Comando posterior (opcional)" value={postHook} onChange={e => setPostHook(e.target.value)} />
            </SettingsRow>
          </SettingsPanel>
        )}
      </SettingsShell>
      {iconPickerOpen && (
        <IconPickerModal initialPreset={iconPreset} initialCustomIcon={customIcon} onSave={(newPreset, newCustom) => { setIconPreset(newPreset); setCustomIcon(newCustom); }} onClose={() => setIconPickerOpen(false)} />
      )}
    </>
  );
}
