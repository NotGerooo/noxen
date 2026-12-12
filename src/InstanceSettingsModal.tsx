import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Boxes,
  Check,
  Coffee,
  History,
  Keyboard,
  LayoutGrid,
  Monitor,
  RefreshCw,
  Terminal,
  Trash2,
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

export interface InstanceItem {
  id: string;
  name: string;
  version: string;
  loader: string;
  java_path?: string | null;
  icon_preset?: string;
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
  versions: MinecraftVersion[];
  onSave: (updated: InstanceItem) => void;
  onRepair: (instance: InstanceItem) => void;
  onDelete: (instance: InstanceItem) => void;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

const TABS: { id: InstTab; label: string; subtitle: string; icon: typeof LayoutGrid }[] = [
  { id: "general", label: "General", subtitle: "Nombre, icono y acciones de la instancia", icon: LayoutGrid },
  { id: "install", label: "Instalación", subtitle: "Versión de Minecraft y cargador de mods", icon: Boxes },
  { id: "window", label: "Ventana", subtitle: "Resolución personalizada al iniciar el juego", icon: Monitor },
  { id: "controls", label: "Controles", subtitle: "Atajos rápidos y perfil de entrada", icon: Keyboard },
  { id: "java", label: "Java y Memoria", subtitle: "Ejecutable Java específico para esta instancia", icon: Coffee },
  { id: "hooks", label: "Launch Hooks", subtitle: "Comandos previos y posteriores al juego", icon: Terminal },
  { id: "inherited", label: "Opciones heredadas", subtitle: "Preferencias tomadas de los ajustes globales", icon: History }
];

export default function InstanceSettingsModal({
  instance,
  versions,
  onSave,
  onRepair,
  onDelete,
  onClose,
  onToast
}: InstanceSettingsModalProps) {
  const [tab, setTab] = useState<InstTab>("general");
  const [name, setName] = useState(instance.name);
  const [version, setVersion] = useState(instance.version);
  const [loader, setLoader] = useState(instance.loader);
  const [iconPreset, setIconPreset] = useState(instance.icon_preset || "oak");
  const [customIcon, setCustomIcon] = useState<string | null>(() =>
    getInstanceCustomIcon(instance.id)
  );
  const [iconPickerOpen, setIconPickerOpen] = useState(false);

  const [javaPath, setJavaPath] = useState(instance.java_path ?? "");
  const [javaResult, setJavaResult] = useState("");
  const [customWindow, setCustomWindow] = useState(false);
  const [width, setWidth] = useState(1280);
  const [height, setHeight] = useState(720);
  const [preHook, setPreHook] = useState("");
  const [postHook, setPostHook] = useState("");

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

  const handleSave = () => {
    const clean = name.trim() || instance.name;
    saveInstanceCustomIcon(instance.id, customIcon);
    onSave({
      ...instance,
      name: clean,
      version,
      loader,
      icon_preset: iconPreset,
      java_path: javaPath.trim() || null
    });
    onToast?.("Ajustes de la instancia guardados");
    onClose();
  };

  const activeMeta = TABS.find(t => t.id === tab) ?? TABS[0];
  const presetMeta = getPresetMeta(iconPreset);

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
                      {customIcon ? <img src={customIcon} alt={name} /> : <span>{presetMeta.short}</span>}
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
                    Repara o elimina esta instancia. Estas acciones no se pueden deshacer.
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
                    <strong>Usar resolución personalizada</strong>
                    <span>Sobrescribe las dimensiones globales para esta instancia</span>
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
                    <strong>Dimensiones</strong>
                    <span>Ancho y alto inicial en píxeles</span>
                  </div>
                  <div className="sk-inline-controls">
                    <input
                      className="sk-input sk-input-sm"
                      type="number"
                      disabled={!customWindow}
                      value={width}
                      onChange={e => setWidth(Number(e.target.value) || 1280)}
                    />
                    <span>×</span>
                    <input
                      className="sk-input sk-input-sm"
                      type="number"
                      disabled={!customWindow}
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
                    <strong>Perfil de controles aislado</strong>
                    <span>Conserva options.txt independiente para esta instancia</span>
                  </div>
                  <span style={{ fontSize: 12, color: "var(--nx-accent)" }}>Activo</span>
                </div>
              </div>
            )}

            {tab === "java" && (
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
                    <button type="button" className="sk-btn-secondary" onClick={validateJava}>
                      <RefreshCw size={13} /> Validar
                    </button>
                  </div>
                  {javaResult && <div className="sk-code-box">{javaResult}</div>}
                </div>
              </div>
            )}

            {tab === "hooks" && (
              <div className="sk-group-card">
                <div className="sk-setting-row vertical">
                  <div className="sk-setting-copy">
                    <strong>Comandos de inicio y cierre</strong>
                    <span>Se ejecutan únicamente al lanzar esta instancia</span>
                  </div>
                  <input
                    className="sk-input"
                    placeholder="Pre-launch command"
                    value={preHook}
                    onChange={e => setPreHook(e.target.value)}
                  />
                  <input
                    className="sk-input"
                    placeholder="Post-exit command"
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
                    <strong>Memoria RAM y argumentos JVM</strong>
                    <span>Heredados automáticamente desde Ajustes → Java</span>
                  </div>
                  <span style={{ fontSize: 12, color: "var(--nx-text-muted)" }}>Global</span>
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