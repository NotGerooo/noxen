import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Boxes,
  Check,
  Coffee,
  FolderOpen,
  History,
  Keyboard,
  LayoutGrid,
  Monitor,
  RefreshCw,
  Terminal,
  Trash2,
  Upload,
  Wrench,
  X
} from "lucide-react";
import IconPickerModal from "./IconPickerModal";
import SkSelect from "./SkSelect";
import {
  getInstanceCustomIcon,
  getPresetMeta,
  saveInstanceCustomIcon
} from "./instanceIcons";
import { loadUiSettings } from "./settingsStore";

export interface InstanceItem {
  id: string;
  name: string;
  version: string;
  loader: string;
  java_path?: string | null;
  icon_preset?: string;
  folder_name?: string | null;
  custom_memory_mb?: number | null;
  jvm_args?: string | null;
  custom_window?: boolean;
  window_width?: number | null;
  window_height?: number | null;
  fullscreen?: boolean | null;
  pre_launch_hook?: string | null;
  post_exit_hook?: string | null;
  play_time_secs?: number;
  last_played_at?: number | null;
}

export interface MinecraftVersion {
  id: string;
  version_type: string;
  release_time: string;
}

type InstTab =
  | "general"
  | "install"
  | "window"
  | "controls"
  | "java"
  | "hooks"
  | "inherited";

interface InstanceSettingsModalProps {
  instance: InstanceItem;
  allInstances?: InstanceItem[];
  versions: MinecraftVersion[];
  onSave: (updated: InstanceItem) => void;
  onRepair: (instance: InstanceItem) => void;
  onDelete: (instance: InstanceItem) => void;
  onExport?: (instance: InstanceItem) => void;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

const TABS: { id: InstTab; label: string; subtitle: string; icon: typeof LayoutGrid }[] = [
  { id: "general", label: "General", subtitle: "Nombre, icono y acciones de la instancia", icon: LayoutGrid },
  { id: "install", label: "Instalación", subtitle: "Versión de Minecraft y cargador de mods", icon: Boxes },
  { id: "window", label: "Ventana", subtitle: "Resolución y pantalla completa al iniciar", icon: Monitor },
  { id: "controls", label: "Controles y options.txt", subtitle: "Copia o limpia el perfil de controles de la instancia", icon: Keyboard },
  { id: "java", label: "Java y Memoria", subtitle: "Ejecutable Java, RAM y flags JVM específicos", icon: Coffee },
  { id: "hooks", label: "Launch Hooks", subtitle: "Comandos previos y posteriores al juego", icon: Terminal },
  { id: "inherited", label: "Opciones heredadas", subtitle: "Valores actuales tomados de los ajustes globales", icon: History }
];

export default function InstanceSettingsModal({
  instance,
  allInstances = [],
  versions,
  onSave,
  onRepair,
  onDelete,
  onExport,
  onClose,
  onToast
}: InstanceSettingsModalProps) {
  const globalUi = loadUiSettings();
  const [tab, setTab] = useState<InstTab>("general");
  const [name, setName] = useState(instance.name);
  const [version, setVersion] = useState(instance.version);
  const [loader, setLoader] = useState(instance.loader);
  const [iconPreset, setIconPreset] = useState(instance.icon_preset || "lectern");
  const [customIcon, setCustomIcon] = useState<string | null>(() =>
    getInstanceCustomIcon(instance.id)
  );
  const [iconPickerOpen, setIconPickerOpen] = useState(false);

  const [javaPath, setJavaPath] = useState(instance.java_path ?? "");
  const [useCustomMem, setUseCustomMem] = useState(!!instance.custom_memory_mb);
  const [customMemMb, setCustomMemMb] = useState(instance.custom_memory_mb ?? 4096);
  const [instJvmArgs, setInstJvmArgs] = useState(instance.jvm_args ?? "");
  const [javaResult, setJavaResult] = useState("");

  const [customWindow, setCustomWindow] = useState(!!instance.custom_window);
  const [width, setWidth] = useState(instance.window_width ?? globalUi.defaultWidth ?? 1280);
  const [height, setHeight] = useState(instance.window_height ?? globalUi.defaultHeight ?? 720);
  const [fullscreen, setFullscreen] = useState(instance.fullscreen ?? false);

  const [preHook, setPreHook] = useState(instance.pre_launch_hook ?? "");
  const [postHook, setPostHook] = useState(instance.post_exit_hook ?? "");

  const [hasOptionsTxt, setHasOptionsTxt] = useState(false);
  const [copySourceId, setCopySourceId] = useState("");
  const [globalInfo, setGlobalInfo] = useState<{ memory_mb: number; java_path: string | null; jvm_args: string; default_width: number; default_height: number } | null>(null);

  useEffect(() => {
    invoke<boolean>("get_instance_options_status", { instanceId: instance.id })
      .then(setHasOptionsTxt)
      .catch(() => {});
    invoke<{ memory_mb: number; java_path: string | null; jvm_args: string; default_width: number; default_height: number }>("load_launcher_settings")
      .then(setGlobalInfo)
      .catch(() => {});
  }, [instance.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !iconPickerOpen) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, iconPickerOpen]);

  const validateJava = async () => {
    try {
      const info = javaPath.trim()
        ? await invoke<{ installed: boolean; version: string | null; details: string }>("validate_java", {
            path: javaPath.trim()
          })
        : await invoke<{ installed: boolean; version: string | null; details: string }>("detect_java");
      setJavaResult(
        info.installed ? `Java válido: ${info.version ?? "Detectado"}` : `No válido: ${info.details}`
      );
    } catch (err) {
      setJavaResult(String(err));
    }
  };

  const browseJava = async () => {
    try {
      const picked = await invoke<string | null>("pick_java_executable");
      if (picked) {
        setJavaPath(picked);
        const info = await invoke<{ installed: boolean; version: string | null; details: string }>("validate_java", { path: picked });
        setJavaResult(info.installed ? `Java válido: ${info.version ?? "Detectado"}` : `No válido: ${info.details}`);
      }
    } catch (err) {
      onToast?.(String(err));
    }
  };

  const handleSave = () => {
    const clean = name.trim() || instance.name;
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
      window_width: customWindow ? width : null,
      window_height: customWindow ? height : null,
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

  return (
    <div className="sk-modal-backdrop" onClick={onClose}>
      <div className="sk-settings-modal" onClick={e => e.stopPropagation()}>
        <aside className="sk-modal-sidebar">
          <h2 className="sk-modal-title" style={{ fontSize: 17 }}>
            Ajustes de la instancia
          </h2>

          <nav className="sk-modal-nav">
            {TABS.map(item => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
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
            <span>Minecraft {version}</span>
            <span>{loader}</span>
          </div>
        </aside>

        <section className="sk-modal-main">
          <div className="sk-modal-head">
            <div>
              <h3>{activeMeta.label}</h3>
              <p>{activeMeta.subtitle}</p>
            </div>
            <button type="button" className="sk-modal-close" onClick={onClose}>
              <X size={16} />
            </button>
          </div>

          <div className="sk-modal-body">
            {tab === "general" && (
              <>
                <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>Icono</div>
                    <button
                      type="button"
                      className="sk-inst-avatar sk-inst-avatar-btn"
                      style={{ background: presetMeta.bg, color: presetMeta.fg }}
                      onClick={() => setIconPickerOpen(true)}
                      title="Clic para cambiar o subir icono"
                    >
                      {customIcon ? <img src={customIcon} alt={name} /> : presetMeta.svgDataUrl ? <img src={presetMeta.svgDataUrl} alt={name} /> : <span>{presetMeta.short}</span>}
                    </button>
                  </div>

                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
                      Nombre de la instancia
                    </div>
                    <input
                      className="sk-input"
                      style={{ width: "100%", height: 44 }}
                      value={name}
                      maxLength={35}
                      onChange={e => setName(e.target.value)}
                    />
                  </div>
                </div>

                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
                    Acciones de instancia
                  </div>
                  <p style={{ margin: "0 0 12px", fontSize: 12, color: "var(--nx-text-muted)" }}>
                    Repara, exporta o elimina esta instancia y su carpeta.
                  </p>

                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <button
                      type="button"
                      className="sk-action-row-btn"
                      onClick={() => onRepair(instance)}
                    >
                      <div className="sk-action-badge warn">
                        <Wrench size={18} />
                      </div>
                      <div className="sk-setting-copy">
                        <strong>Reparar instancia</strong>
                        <span>Corregir archivos dañados y descargar elementos faltantes</span>
                      </div>
                    </button>

                    {onExport && (
                      <button
                        type="button"
                        className="sk-action-row-btn"
                        onClick={() => {
                          onClose();
                          onExport(instance);
                        }}
                      >
                        <div className="sk-action-badge" style={{ background: "rgba(var(--nx-accent-rgb), 0.16)", color: "var(--nx-accent)", border: "1px solid var(--nx-accent-border)" }}>
                          <Upload size={18} />
                        </div>
                        <div className="sk-setting-copy">
                          <strong>Exportar instancia (.noxen)</strong>
                          <span>Empaqueta mods, configs, icono y mundos en un archivo .noxen</span>
                        </div>
                      </button>
                    )}

                    <button
                      type="button"
                      className="sk-action-row-btn"
                      onClick={() => {
                        onDelete(instance);
                        onClose();
                      }}
                    >
                      <div className="sk-action-badge danger">
                        <Trash2 size={18} />
                      </div>
                      <div className="sk-setting-copy">
                        <strong>Eliminar instancia</strong>
                        <span>Eliminar permanentemente esta instancia y sus archivos</span>
                      </div>
                    </button>
                  </div>
                </div>
              </>
            )}

            {tab === "install" && (
              <div className="sk-group-card">
                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Versión de Minecraft</strong>
                    <span>Versión base del juego para esta instancia</span>
                  </div>
                  <SkSelect
                    searchable
                    minWidth={170}
                    value={version}
                    onChange={setVersion}
                    options={[
                      ...(!versions.some(v => v.id === version) ? [{ value: version, label: version }] : []),
                      ...versions.map(v => ({ value: v.id, label: v.id }))
                    ]}
                  />
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Cargador de mods</strong>
                    <span>Motor de mods activo en el perfil</span>
                  </div>
                  <SkSelect
                    minWidth={155}
                    value={loader}
                    onChange={setLoader}
                    options={["Vanilla", "Fabric", "NeoForge", "Forge", "Quilt"].map(ld => ({
                      value: ld,
                      label: ld
                    }))}
                  />
                </div>
              </div>
            )}

            {tab === "window" && (
              <div className="sk-group-card">
                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Usar configuración de ventana personalizada</strong>
                    <span>Sobrescribe la resolución global al iniciar esta instancia</span>
                  </div>
                  <button
                    type="button"
                    className={`sk-switch ${customWindow ? "on" : ""}`}
                    onClick={() => setCustomWindow(!customWindow)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Pantalla completa</strong>
                    <span>Inicia esta instancia directamente en modo fullscreen</span>
                  </div>
                  <button
                    type="button"
                    disabled={!customWindow}
                    className={`sk-switch ${fullscreen ? "on" : ""}`}
                    onClick={() => setFullscreen(!fullscreen)}
                  >
                    <span className="sk-switch-thumb" />
                  </button>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Dimensiones</strong>
                    <span>Ancho y alto inicial en píxeles</span>
                  </div>
                  <div className="sk-inline-controls">
                    <input
                      className="sk-input sk-input-sm"
                      type="number"
                      disabled={!customWindow || fullscreen}
                      value={width}
                      onChange={e => setWidth(Number(e.target.value) || 1280)}
                    />
                    <span>×</span>
                    <input
                      className="sk-input sk-input-sm"
                      type="number"
                      disabled={!customWindow || fullscreen}
                      value={height}
                      onChange={e => setHeight(Number(e.target.value) || 720)}
                    />
                  </div>
                </div>
              </div>
            )}

            {tab === "controls" && (
              <div className="sk-group-card">
                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Archivo options.txt de la instancia</strong>
                    <span>{hasOptionsTxt ? "Configuración de teclas y vídeo guardada en la carpeta" : "Aún no se ha generado options.txt (se crea al iniciar)"}</span>
                  </div>
                  <button
                    type="button"
                    className="sk-btn-secondary"
                    onClick={() => {
                      void invoke("open_instance_folder_in_explorer", { instanceId: instance.id, subpath: null }).catch(e => onToast?.(String(e)));
                    }}
                  >
                    <FolderOpen size={13} /> Abrir carpeta
                  </button>
                </div>

                {otherInstances.length > 0 && (
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy">
                      <strong>Importar controles (options.txt) desde otra instancia</strong>
                      <span>Copia teclas, sensibilidad y ajustes gráficos de otra instancia a esta</span>
                    </div>
                    <div className="sk-inline-controls" style={{ width: "100%" }}>
                      <SkSelect
                        fullWidth
                        value={copySourceId || otherInstances[0].id}
                        onChange={setCopySourceId}
                        options={otherInstances.map(i => ({ value: i.id, label: `${i.name} (${i.loader} ${i.version})` }))}
                      />
                      <button
                        type="button"
                        className="sk-btn-secondary"
                        onClick={async () => {
                          const srcId = copySourceId || otherInstances[0].id;
                          try {
                            await invoke("copy_instance_options_txt", { sourceId: srcId, targetId: instance.id });
                            setHasOptionsTxt(true);
                            onToast?.("Controles (options.txt) copiados correctamente");
                          } catch (err) {
                            onToast?.(String(err));
                          }
                        }}
                      >
                        Copiar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === "java" && (
              <>
                <div className="sk-group-card">
                  <div className="sk-setting-row">
                    <div className="sk-setting-copy">
                      <strong>Memoria RAM personalizada</strong>
                      <span>Actívalo para usar una asignación de RAM distinta a la global</span>
                    </div>
                    <button
                      type="button"
                      className={`sk-switch ${useCustomMem ? "on" : ""}`}
                      onClick={() => setUseCustomMem(!useCustomMem)}
                    >
                      <span className="sk-switch-thumb" />
                    </button>
                  </div>

                  {useCustomMem && (
                    <div className="sk-setting-row vertical">
                      <div className="sk-setting-copy">
                        <strong>Memoria asignada ({(customMemMb / 1024).toFixed(1)} GB)</strong>
                        <span>Memoria máxima (-Xmx) para esta instancia</span>
                      </div>
                      <input
                        type="range"
                        min={1024}
                        max={16384}
                        step={512}
                        value={customMemMb}
                        onChange={e => setCustomMemMb(Number(e.target.value))}
                        style={{ width: "100%", accentColor: "var(--nx-accent)" }}
                      />
                    </div>
                  )}
                </div>

                <div className="sk-group-card">
                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy">
                      <strong>Ruta personalizada de java.exe</strong>
                      <span>Déjalo vacío para heredar el Java global de Ajustes</span>
                    </div>
                    <div className="sk-inline-controls">
                      <input
                        className="sk-input"
                        style={{ flex: 1 }}
                        value={javaPath}
                        placeholder="Heredado de Ajustes globales"
                        onChange={e => setJavaPath(e.target.value)}
                      />
                      <button type="button" className="sk-btn-secondary" onClick={() => void browseJava()}>
                        <FolderOpen size={13} /> Examinar
                      </button>
                      <button type="button" className="sk-btn-secondary" onClick={validateJava}>
                        <RefreshCw size={13} /> Validar
                      </button>
                    </div>
                    {javaResult && <div className="sk-code-box">{javaResult}</div>}
                  </div>

                  <div className="sk-setting-row vertical">
                    <div className="sk-setting-copy">
                      <strong>Argumentos JVM personalizados</strong>
                      <span>Déjalo vacío para usar los argumentos JVM globales</span>
                    </div>
                    <input
                      className="sk-input"
                      placeholder={globalInfo?.jvm_args || "-XX:+UseG1GC ..."}
                      value={instJvmArgs}
                      onChange={e => setInstJvmArgs(e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            {tab === "hooks" && (
              <div className="sk-group-card">
                <div className="sk-setting-row vertical">
                  <div className="sk-setting-copy">
                    <strong>Comandos de inicio y cierre (CMD / Shell)</strong>
                    <span>Se ejecutan en la carpeta de esta instancia antes de abrir o al cerrar el juego</span>
                  </div>
                  <input
                    className="sk-input"
                    placeholder="Pre-launch command (opcional)"
                    value={preHook}
                    onChange={e => setPreHook(e.target.value)}
                  />
                  <input
                    className="sk-input"
                    placeholder="Post-exit command (opcional)"
                    value={postHook}
                    onChange={e => setPostHook(e.target.value)}
                  />
                </div>
              </div>
            )}

            {tab === "inherited" && (
              <div className="sk-group-card">
                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Memoria RAM efectiva</strong>
                    <span>{useCustomMem ? "Personalizada en esta instancia" : "Heredada de Ajustes globales"}</span>
                  </div>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--nx-accent)" }}>
                    {((useCustomMem ? customMemMb : globalInfo?.memory_mb ?? 4096) / 1024).toFixed(1)} GB
                  </span>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Java efectivo</strong>
                    <span>{javaPath.trim() ? "Ruta personalizada" : "Global / Automático"}</span>
                  </div>
                  <span style={{ fontSize: 12, color: "var(--nx-text-muted)" }}>
                    {javaPath.trim() || globalInfo?.java_path || "Detección automática"}
                  </span>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Resolución efectiva</strong>
                    <span>{customWindow ? "Personalizada en esta instancia" : "Heredada de Ajustes globales"}</span>
                  </div>
                  <span style={{ fontSize: 12, color: "var(--nx-text-muted)" }}>
                    {(customWindow ? fullscreen : globalUi.startFullscreen)
                      ? "Pantalla completa"
                      : `${customWindow ? width : globalInfo?.default_width ?? 1280} × ${customWindow ? height : globalInfo?.default_height ?? 720}`}
                  </span>
                </div>

                <div className="sk-setting-row">
                  <div className="sk-setting-copy">
                    <strong>Argumentos JVM efectivos</strong>
                    <span>{instJvmArgs.trim() ? "Personalizados" : "Heredados"}</span>
                  </div>
                  <code style={{ fontSize: 11, color: "var(--nx-text-muted)", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {instJvmArgs.trim() || globalInfo?.jvm_args || "-XX:+UseG1GC"}
                  </code>
                </div>
              </div>
            )}
          </div>

          <div className="sk-modal-footer">
            <button type="button" className="sk-cancel-btn" onClick={onClose}>
              Cancelar
            </button>
            <button type="button" className="sk-save-btn" onClick={handleSave}>
              <Check size={15} />
              <span>Guardar cambios</span>
            </button>
          </div>
        </section>
      </div>

      {iconPickerOpen && (
        <IconPickerModal
          initialPreset={iconPreset}
          initialCustomIcon={customIcon}
          onSave={(newPreset, newCustom) => {
            setIconPreset(newPreset);
            setCustomIcon(newCustom);
          }}
          onClose={() => setIconPickerOpen(false)}
        />
      )}
    </div>
  );
}