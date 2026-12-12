import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openPath } from "@tauri-apps/plugin-opener";
import {
  CheckCircle2, Copy, FolderOpen, Gamepad2,
  HardDrive, MemoryStick, Monitor, Save, ShieldCheck
} from "lucide-react";

type LauncherSettings = {
  theme: string;
  memory_mb: number;
  java_path: string | null;
};

type JavaInfo = {
  installed: boolean;
  path: string | null;
  version: string | null;
  details: string;
};

const DEFAULT_SETTINGS: LauncherSettings = {
  theme: "pure-black",
  memory_mb: 4096,
  java_path: null
};

export default function SettingsPage({ username }: { username: string }) {
  const [settings, setSettings] = useState<LauncherSettings>(DEFAULT_SETTINGS);
  const [javaPath, setJavaPath] = useState("");
  const [javaInfo, setJavaInfo] = useState<JavaInfo | null>(null);
  const [directory, setDirectory] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    const loadSettings = async () => {
      try {
        const [loadedSettings, gameDirectory] = await Promise.all([
          invoke<LauncherSettings>("load_launcher_settings"),
          invoke<string>("get_game_directory")
        ]);

        if (!active) return;

        setSettings(loadedSettings);
        setJavaPath(loadedSettings.java_path ?? "");
        setDirectory(gameDirectory);

        let java: JavaInfo;

        if (loadedSettings.java_path) {
          java = await invoke<JavaInfo>("validate_java", {
            path: loadedSettings.java_path
          }).catch(() => invoke<JavaInfo>("detect_java"));
        } else {
          java = await invoke<JavaInfo>("detect_java");
        }

        if (active) setJavaInfo(java);
      } catch (err) {
        if (active) setError(String(err));
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadSettings();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  const updateSetting = <K extends keyof LauncherSettings>(
    key: K,
    value: LauncherSettings[K]
  ) => {
    setSettings(current => ({ ...current, [key]: value }));
    setFeedback("");
  };

  const saveSettings = async () => {
    setSaving(true);
    setFeedback("");
    setError("");

    const payload: LauncherSettings = {
      ...settings,
      java_path: javaPath.trim() || null
    };

    try {
      await invoke("save_launcher_settings", { settings: payload });
      setSettings(payload);
      setFeedback("Cambios guardados correctamente.");
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  const validateJava = async () => {
    setValidating(true);
    setError("");
    setFeedback("");

    try {
      const result = javaPath.trim()
        ? await invoke<JavaInfo>("validate_java", { path: javaPath.trim() })
        : await invoke<JavaInfo>("detect_java");

      setJavaInfo(result);
      setFeedback(
        result.installed
          ? "Java comprobado correctamente."
          : "No se encontró una instalación válida de Java."
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setValidating(false);
    }
  };

  const openDirectory = async () => {
    try {
      await openPath(directory);
    } catch (err) {
      setError(String(err));
    }
  };

  const copyDirectory = async () => {
    try {
      await navigator.clipboard.writeText(directory);
      setFeedback("Directorio copiado.");
    } catch {
      setError("No se pudo copiar el directorio.");
    }
  };

  const memoryGB = settings.memory_mb / 1024;

  return (
    <div className="subpage">
      <div className="eyebrow">PERSONALIZACIÓN</div>
      <h1>Ajustes.</h1>
      <p className="muted">Configura el comportamiento de NOXEN.</p>

      <div className="settings-dashboard">
        <div className="settings-save-status">
          <span className="settings-live-dot" />
          {loading ? "Cargando configuración..." : "Configuración de NOXEN"}
        </div>

        <div className="settings-grid">
          <section className="settings-card">
            <div className="settings-card-heading">
              <div className="settings-card-icon"><Monitor size={19} /></div>
              <div>
                <h3>Apariencia</h3>
                <p>Personaliza el aspecto del launcher.</p>
              </div>
            </div>

            <label className="settings-field">
              <span>Tema de interfaz</span>
              <select
                value={settings.theme}
                onChange={event => updateSetting("theme", event.target.value)}
                disabled={loading}
              >
                <option value="pure-black">Pure Black</option>
                <option value="graphite">Graphite</option>
              </select>
            </label>

            <p className="settings-help">
              El cambio se aplica inmediatamente. Guarda para conservarlo.
            </p>
          </section>

          <section className="settings-card">
            <div className="settings-card-heading">
              <div className="settings-card-icon"><MemoryStick size={19} /></div>
              <div>
                <h3>Memoria RAM</h3>
                <p>Memoria asignada al iniciar Minecraft.</p>
              </div>
            </div>

            <div className="settings-ram-value">
              <strong>{memoryGB.toLocaleString("es-CO")} GB</strong>
              <span>Memoria asignada</span>
            </div>

            <input
              className="settings-ram-slider"
              type="range"
              min="2048"
              max="8192"
              step="512"
              value={settings.memory_mb}
              onChange={event =>
                updateSetting("memory_mb", Number(event.target.value))
              }
              disabled={loading}
            />

            <div className="settings-ram-labels">
              <span>2 GB</span>
              <span>8 GB</span>
            </div>

            <div className="settings-presets">
              {[4096, 6144, 8192].map(value => (
                <button
                  key={value}
                  type="button"
                  className={settings.memory_mb === value ? "active" : ""}
                  onClick={() => updateSetting("memory_mb", value)}
                  disabled={loading}
                >
                  {value / 1024} GB
                </button>
              ))}
            </div>

            <p className="settings-help">
              Ajusta la memoria según el tamaño de tus modpacks.
            </p>
          </section>

          <section className="settings-card settings-wide-card">
            <div className="settings-card-heading">
              <div className="settings-card-icon"><HardDrive size={19} /></div>
              <div>
                <h3>Entorno Java</h3>
                <p>Selecciona el ejecutable que utilizará Minecraft.</p>
              </div>
              {javaInfo?.installed && (
                <CheckCircle2 size={18} className="settings-status-good" />
              )}
            </div>

            <div className="settings-java-detected">
              <span>Detección actual</span>
              <strong>
                {javaInfo?.installed ? "Java detectado" : "Java no confirmado"}
              </strong>
              <code>{javaInfo?.version ?? javaInfo?.details ?? "Comprobando..."}</code>
              {javaInfo?.path && <code>{javaInfo.path}</code>}
            </div>

            <label className="settings-field">
              <span>Ruta personalizada de java.exe</span>
              <input
                type="text"
                value={javaPath}
                onChange={event => {
                  setJavaPath(event.target.value);
                  setFeedback("");
                }}
                placeholder="Vacío para usar la detección automática"
                disabled={loading}
              />
            </label>

            <p className="settings-help">
              Déjalo vacío para que NOXEN detecte Java automáticamente.
            </p>

            <div className="settings-actions">
              <button
                className="settings-secondary-button"
                type="button"
                onClick={validateJava}
                disabled={loading || validating}
              >
                {validating ? "Comprobando..." : "Comprobar Java"}
              </button>
            </div>
          </section>

          <section className="settings-card settings-wide-card">
            <div className="settings-card-heading">
              <div className="settings-card-icon"><FolderOpen size={19} /></div>
              <div>
                <h3>Directorio de Minecraft</h3>
                <p>Ubicación de las versiones, mods y archivos del juego.</p>
              </div>
            </div>

            <div className="settings-directory">
              <code>{directory || "Cargando directorio..."}</code>
            </div>

            <div className="settings-actions">
              <button
                className="settings-secondary-button"
                type="button"
                onClick={copyDirectory}
                disabled={!directory}
              >
                <Copy size={15} /> Copiar ruta
              </button>
              <button
                className="settings-secondary-button"
                type="button"
                onClick={openDirectory}
                disabled={!directory}
              >
                <FolderOpen size={15} /> Abrir carpeta
              </button>
            </div>
          </section>

          <section className="settings-card settings-wide-card">
            <div className="settings-card-heading">
              <div className="settings-card-icon"><ShieldCheck size={19} /></div>
              <div>
                <h3>Cuenta</h3>
                <p>Perfil utilizado para iniciar Minecraft.</p>
              </div>
            </div>

            <div className="settings-account">
              <div className="settings-card-icon"><Gamepad2 size={20} /></div>
              <div>
                <strong>{username || "Player"}</strong>
                <span>Cuenta local · Sin autenticación Microsoft</span>
              </div>
            </div>
          </section>
        </div>

        {(feedback || error) && (
          <p className="settings-feedback">
            {error || feedback}
          </p>
        )}

        <div className="settings-actions">
          <button
            className="settings-primary-button"
            type="button"
            onClick={saveSettings}
            disabled={loading || saving}
          >
            <Save size={16} />
            {saving ? "Guardando..." : "Guardar cambios"}
          </button>
        </div>
      </div>
    </div>
  );
}
