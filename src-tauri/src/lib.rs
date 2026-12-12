use serde::{Deserialize, Serialize};
use std::fs;
use sha1::{Digest, Sha1};
use std::process::Command;
use tauri::{AppHandle, Manager, Emitter};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Instance {
    id: String,
    name: String,
    version: String,
    loader: String,
    #[serde(default)]
    java_path: Option<String>,
    #[serde(default)]
    icon_preset: Option<String>,
}

#[derive(Serialize)]
struct JavaInfo {
    installed: bool,
    path: Option<String>,
    version: Option<String>,
    details: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct LauncherSettings {
    #[serde(default = "default_theme")]
    theme: String,
    #[serde(default = "default_memory_mb")]
    memory_mb: u32,
    #[serde(default)]
    java_path: Option<String>,
}

fn default_theme() -> String {
    "pure-black".into()
}

fn default_memory_mb() -> u32 {
    4096
}

fn launcher_settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    Ok(root.join("launcher-settings.json"))
}

#[tauri::command]
fn load_launcher_settings(app: AppHandle) -> Result<LauncherSettings, String> {
    let path = launcher_settings_file(&app)?;

    if !path.exists() {
        let settings = LauncherSettings {
            theme: default_theme(),
            memory_mb: default_memory_mb(),
            java_path: None,
        };

        let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
        fs::write(path, json).map_err(|e| e.to_string())?;
        return Ok(settings);
    }

    let content = fs::read(path).map_err(|e| e.to_string())?;
    let mut settings: LauncherSettings =
        serde_json::from_slice(&content).map_err(|e| e.to_string())?;

    settings.memory_mb = settings.memory_mb.clamp(1024, 8192);

    Ok(settings)
}

#[tauri::command]
fn save_launcher_settings(
    app: AppHandle,
    mut settings: LauncherSettings,
) -> Result<(), String> {
    settings.memory_mb = settings.memory_mb.clamp(1024, 8192);

    settings.theme = match settings.theme.as_str() {
        "graphite" => "graphite".into(),
        _ => "pure-black".into(),
    };

    settings.java_path = settings.java_path
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty());

    let path = launcher_settings_file(&app)?;
    let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_game_directory(app: AppHandle) -> Result<String, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let directory = root.join(".minecraft");

    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;

    Ok(directory.to_string_lossy().to_string())
}
fn instances_file(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let directory = app.path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;

    fs::create_dir_all(&directory)
        .map_err(|e| e.to_string())?;

    Ok(directory.join("instances.json"))
}

#[tauri::command]
fn load_instances(app: AppHandle) -> Result<Vec<Instance>, String> {
    let path = instances_file(&app)?;

    if !path.exists() {
        let defaults = vec![Instance {
            id: "default".into(),
            name: "Survival".into(),
            version: "1.21.10".into(),
            loader: "Fabric".into(),
            java_path: None,
            icon_preset: None,
        }];

        let json = serde_json::to_string_pretty(&defaults)
            .map_err(|e| e.to_string())?;

        fs::write(path, json).map_err(|e| e.to_string())?;
        return Ok(defaults);
    }

    let content = fs::read_to_string(path)
        .map_err(|e| e.to_string())?;

    serde_json::from_str(&content)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_instances(
    app: AppHandle,
    instances: Vec<Instance>,
) -> Result<(), String> {
    let path = instances_file(&app)?;

    let json = serde_json::to_string_pretty(&instances)
        .map_err(|e| e.to_string())?;

    fs::write(path, json).map_err(|e| e.to_string())
}

fn instance_game_directory(minecraft: &Path, instance_id: &str) -> Result<PathBuf, String> {
    if instance_id == "default" {
        return Ok(minecraft.to_path_buf());
    }

    if instance_id.is_empty()
        || !instance_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Identificador de instancia invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lido".into());
    }

    Ok(minecraft.join("instances").join(instance_id))
}
#[tauri::command]
fn detect_java() -> JavaInfo {
    let result = Command::new("where.exe")
        .arg("java")
        .output();

    let output = match result {
        Ok(output) if output.status.success() => output,
        _ => {
            return JavaInfo {
                installed: false,
                path: None,
                version: None,
                details: "No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ Java en el PATH de Windows.".into(),
            };
        }
    };

    let paths = String::from_utf8_lossy(&output.stdout);
    let java_path = match paths.lines().next() {
        Some(path) => path.trim().to_string(),
        None => {
            return JavaInfo {
                installed: false,
                path: None,
                version: None,
                details: "No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ una ruta vÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lida de Java.".into(),
            };
        }
    };

    let version_result = Command::new(&java_path)
        .arg("-version")
        .output();

    match version_result {
        Ok(output) => {
            let details = String::from_utf8_lossy(&output.stderr).to_string();
            let first_line = details.lines().next().unwrap_or("VersiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n desconocida");

            JavaInfo {
                installed: true,
                path: Some(java_path),
                version: Some(first_line.to_string()),
                details,
            }
        }
        Err(error) => JavaInfo {
            installed: false,
            path: Some(java_path),
            version: None,
            details: format!("No se pudo ejecutar Java: {}", error),
        },
    }
}


#[tauri::command]
fn validate_java(path: String) -> Result<JavaInfo, String> {
    let java_path = std::path::PathBuf::from(path.trim());

    if !java_path.exists() || !java_path.is_file() {
        return Err("No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ el ejecutable Java en esa ruta.".into());
    }

    let output = Command::new(&java_path)
        .arg("-version")
        .output()
        .map_err(|e| format!("No se pudo ejecutar Java: {}", e))?;

    let details = String::from_utf8_lossy(&output.stderr).to_string();
    let version = details.lines().next().unwrap_or("VersiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n desconocida");

    Ok(JavaInfo {
        installed: output.status.success(),
        path: Some(java_path.to_string_lossy().to_string()),
        version: Some(version.to_string()),
        details,
    })
}

#[derive(Deserialize)]
struct VersionManifest {
    versions: Vec<ManifestVersion>,
}

#[derive(Deserialize)]
struct ManifestVersion {
    id: String,
    #[serde(rename = "type")]
    version_type: String,
    #[serde(rename = "releaseTime")]
    release_time: String,
}

#[derive(Serialize)]
struct MinecraftVersion {
    id: String,
    version_type: String,
    release_time: String,
}

#[tauri::command]
async fn get_minecraft_versions() -> Result<Vec<MinecraftVersion>, String> {
    let url = "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json";

    let manifest = reqwest::get(url)
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .json::<VersionManifest>()
        .await
        .map_err(|e| e.to_string())?;

    Ok(manifest.versions.into_iter().map(|v| MinecraftVersion {
        id: v.id,
        version_type: v.version_type,
        release_time: v.release_time,
    }).collect())
}

async fn download_file(
    client: reqwest::Client,
    url: String,
    path: PathBuf,
    expected_hash: Option<String>,
) -> Result<(), String> {
    if path.exists() {
        if let Some(expected) = &expected_hash {
            let bytes = fs::read(&path).map_err(|e| e.to_string())?;
            let actual = format!("{:x}", Sha1::digest(&bytes));
            if actual.eq_ignore_ascii_case(expected) {
                return Ok(());
            }
            let _ = fs::remove_file(&path);
        } else {
            return Ok(());
        }
    }

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    let bytes = client.get(&url).send().await
        .map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;

    if let Some(expected) = &expected_hash {
        let actual = format!("{:x}", Sha1::digest(&bytes));
        if !actual.eq_ignore_ascii_case(expected) {
            return Err(format!("VerificaciÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n SHA-1 fallida: {}", path.display()));
        }
    }

    fs::write(path, bytes).map_err(|e| e.to_string())
}

async fn download_batch(
    client: &reqwest::Client,
    app: &AppHandle,
    files: Vec<(String, PathBuf, Option<String>)>,
    label: &str,
) -> Result<(), String> {
    let total = files.len();
    let mut iterator = files.into_iter();
    let mut tasks = tokio::task::JoinSet::new();

    for _ in 0..10 {
        if let Some((url, path, hash)) = iterator.next() {
            let c = client.clone();
            tasks.spawn(async move {
                download_file(c, url, path, hash).await
            });
        }
    }

    let mut completed = 0;

    while let Some(result) = tasks.join_next().await {
        result.map_err(|e| e.to_string())??;
        completed += 1;

        if completed % 20 == 0 || completed == total {
            let _ = app.emit(
                "install-progress",
                format!("{}: {}/{}", label, completed, total)
            );
        }

        if let Some((url, path, hash)) = iterator.next() {
            let c = client.clone();
            tasks.spawn(async move {
                download_file(c, url, path, hash).await
            });
        }
    }

    Ok(())
}

#[tauri::command]
async fn install_vanilla(version: String, app: AppHandle) -> Result<String, String> {
    let client = reqwest::Client::new();
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    fs::create_dir_all(&minecraft).map_err(|e| e.to_string())?;

    let _ = app.emit("install-progress", "Consultando Minecraft...");

    let manifest: serde_json::Value = client
        .get("https://launchermeta.mojang.com/mc/game/version_manifest_v2.json")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let entry = manifest["versions"].as_array()
        .and_then(|v| v.iter().find(|v| v["id"].as_str() == Some(&version)))
        .ok_or("VersiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n no encontrada")?;

    let metadata_url = entry["url"].as_str().ok_or("URL no disponible")?;

    let metadata: serde_json::Value = client.get(metadata_url)
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let version_dir = minecraft.join("versions").join(&version);
    fs::create_dir_all(&version_dir).map_err(|e| e.to_string())?;

    fs::write(
        version_dir.join(format!("{version}.json")),
        serde_json::to_vec_pretty(&metadata).map_err(|e| e.to_string())?
    ).map_err(|e| e.to_string())?;

    let client_info = &metadata["downloads"]["client"];
    let client_url = client_info["url"].as_str().ok_or("Cliente no disponible")?;
    let client_hash = client_info["sha1"].as_str().map(String::from);

    download_file(
        client.clone(),
        client_url.to_string(),
        version_dir.join(format!("{version}.jar")),
        client_hash,
    ).await?;

    let _ = app.emit("install-progress", "Preparando librerÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â­as...");

    let mut library_files = Vec::new();

    if let Some(libraries) = metadata["libraries"].as_array() {
        for library in libraries {
            if let Some(artifact) = library["downloads"]["artifact"].as_object() {
                if let (Some(url), Some(path)) = (
                    artifact.get("url").and_then(|v| v.as_str()),
                    artifact.get("path").and_then(|v| v.as_str())
                ) {
                    let hash = artifact.get("sha1")
                        .and_then(|v| v.as_str()).map(String::from);

                    library_files.push((
                        url.to_string(),
                        minecraft.join("libraries").join(path),
                        hash
                    ));
                }
            }
        }
    }

    download_batch(&client, &app, library_files, "LibrerÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â­as").await?;

    let _ = app.emit("install-progress", "Preparando recursos...");

    let asset_index = &metadata["assetIndex"];
    let index_id = asset_index["id"].as_str().ok_or("ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Ândice no disponible")?;
    let index_url = asset_index["url"].as_str().ok_or("URL del ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â­ndice no disponible")?;

    let index_path = minecraft.join("assets").join("indexes")
        .join(format!("{index_id}.json"));

    download_file(
        client.clone(),
        index_url.to_string(),
        index_path.clone(),
        asset_index["sha1"].as_str().map(String::from),
    ).await?;

    let index: serde_json::Value = serde_json::from_slice(
        &fs::read(&index_path).map_err(|e| e.to_string())?
    ).map_err(|e| e.to_string())?;

    let mut asset_files = Vec::new();

    if let Some(objects) = index["objects"].as_object() {
        for object in objects.values() {
            let hash = object["hash"].as_str().ok_or("Recurso invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lido")?;
            if hash.len() != 40 {
                continue;
            }

            let url = format!(
                "https://resources.download.minecraft.net/{}/{}",
                &hash[..2], hash
            );

            asset_files.push((
                url,
                minecraft.join("assets").join("objects")
                    .join(&hash[..2]).join(hash),
                Some(hash.to_string())
            ));
        }
    }

    download_batch(&client, &app, asset_files, "Recursos").await?;

    let _ = app.emit("install-progress", "Descarga completada");
    Ok(format!("Minecraft {} descargado correctamente", version))
}

#[tauri::command]
async fn install_instance(
    version: String,
    loader: String,
    app: AppHandle,
) -> Result<String, String> {
    let loader = loader.to_lowercase();

    if loader == "vanilla" {
        return install_vanilla(version, app).await;
    }

    let client = reqwest::Client::new();
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let installers = minecraft.join(".noxen-installers");

    fs::create_dir_all(&installers).map_err(|e| e.to_string())?;

    // Asegurar que la versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n base de Minecraft estÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â© instalada.
    let base_dir = minecraft.join("versions").join(&version);
    let base_json = base_dir.join(format!("{version}.json"));
    let base_jar = base_dir.join(format!("{version}.jar"));

    if !base_json.exists() || !base_jar.exists() {
        install_vanilla(version.clone(), app.clone()).await?;
    }

    let _ = app.emit("install-progress", format!("Buscando instalador de {}...", loader));

    let (url, filename, fabric) = match loader.as_str() {
        "fabric" => {
            let data: serde_json::Value = client
                .get("https://meta.fabricmc.net/v2/versions/installer")
                .send().await.map_err(|e| e.to_string())?
                .error_for_status().map_err(|e| e.to_string())?
                .json().await.map_err(|e| e.to_string())?;

            let installer = data.as_array()
                .and_then(|v| v.iter().find(|x| x["stable"].as_bool() == Some(true))
                    .or_else(|| v.first()))
                .ok_or("No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ una versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n del instalador Fabric")?;

            let iv = installer["version"].as_str()
                .ok_or("VersiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n del instalador Fabric invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lida")?;

            (
                format!("https://maven.fabricmc.net/net/fabricmc/fabric-installer/{iv}/fabric-installer-{iv}.jar"),
                "fabric-installer.jar".to_string(),
                true
            )
        }

        "forge" => {
            let data: serde_json::Value = client
                .get("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json")
                .send().await.map_err(|e| e.to_string())?
                .error_for_status().map_err(|e| e.to_string())?
                .json().await.map_err(|e| e.to_string())?;

            let promos = data["promos"].as_object()
                .ok_or("No se pudieron consultar las versiones de Forge")?;

            let recommended = format!("{version}-recommended");
            let latest = format!("{version}-latest");

            let build = promos.get(&recommended)
                .or_else(|| promos.get(&latest))
                .and_then(|v| v.as_str())
                .ok_or("Forge todavÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â­a no ofrece un instalador compatible con esta versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n de Minecraft")?;

            let full = format!("{version}-{build}");

            (
                format!("https://maven.minecraftforge.net/net/minecraftforge/forge/{full}/forge-{full}-installer.jar"),
                "forge-installer.jar".to_string(),
                false
            )
        }

        "neoforge" => {
            let prefix = version.strip_prefix("1.").unwrap_or(&version);

            let data: serde_json::Value = client
                .get("https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge")
                .send().await.map_err(|e| e.to_string())?
                .error_for_status().map_err(|e| e.to_string())?
                .json().await.map_err(|e| e.to_string())?;

            let versions = data.as_array()
                .or_else(|| data["versions"].as_array())
                .ok_or("No se pudieron consultar las versiones de NeoForge")?;

            let neo_version = versions.iter()
                .filter_map(|v| v.as_str())
                .filter(|v| v.starts_with(&format!("{prefix}.")))
                .last()
                .ok_or("No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ una versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n NeoForge compatible")?;

            (
                format!("https://maven.neoforged.net/releases/net/neoforged/neoforge/{neo_version}/neoforge-{neo_version}-installer.jar"),
                "neoforge-installer.jar".to_string(),
                false
            )
        }

        _ => return Err(format!("Cargador desconocido: {loader}"))
    };

    let installer_path = installers.join(filename);

    let _ = app.emit("install-progress", "Descargando instalador oficial...");

    download_file(
        client,
        url,
        installer_path.clone(),
        None
    ).await?;

    let _ = app.emit("install-progress", "Ejecutando instalador...");

    let java = if let Some(detected_path) = detect_java().path {
        PathBuf::from(detected_path)
    } else {
        PathBuf::from("java")
    };

    let mut command = std::process::Command::new(java);
    command.arg("-jar").arg(&installer_path);

    if fabric {
        command
            .arg("client")
            .arg("-dir")
            .arg(&minecraft)
            .arg("-mcversion")
            .arg(&version)
            .arg("-noprofile");
    } else {
        command
            .arg("--installClient")
            .arg(&minecraft);
    }

    let output = command.output().map_err(|e| {
        format!("No se pudo ejecutar Java: {e}")
    })?;

    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr);
        let details = if error.trim().is_empty() {
            String::from_utf8_lossy(&output.stdout).to_string()
        } else {
            error.to_string()
        };

        return Err(format!("FallÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ la instalaciÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n de {loader}: {details}"));
    }

    let _ = app.emit("install-progress", "InstalaciÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n completada");

    Ok(format!("{loader} para Minecraft {version} instalado correctamente"))
}
fn library_allowed(library: &serde_json::Value) -> bool {
    let Some(rules) = library["rules"].as_array() else {
        return true;
    };

    let mut allowed = false;

    for rule in rules {
        let os = rule["os"]["name"].as_str();

        if os.is_some() && os != Some("windows") {
            continue;
        }

        match rule["action"].as_str().unwrap_or("") {
            "allow" => allowed = true,
            "disallow" => allowed = false,
            _ => {}
        }
    }

    allowed
}

fn maven_path(coordinate: &str) -> Result<String, String> {
    let coordinate = coordinate.split('@').next().unwrap_or(coordinate);
    let parts: Vec<&str> = coordinate.split(':').collect();

    if parts.len() < 3 {
        return Err(format!("Coordenada Maven invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lida: {coordinate}"));
    }

    let group = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    let classifier = parts.get(3).map(|v| format!("-{v}")).unwrap_or_default();

    Ok(format!(
        "{group}/{artifact}/{version}/{artifact}-{version}{classifier}.jar"
    ))
}

fn extract_natives(jars: &[PathBuf], destination: &Path) -> Result<(), String> {
    fs::create_dir_all(destination).map_err(|e| e.to_string())?;

    for jar in jars {
        if !jar.exists() {
            continue;
        }

        let file = fs::File::open(jar).map_err(|e| e.to_string())?;
        let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;

        for index in 0..archive.len() {
            let mut entry = archive.by_index(index).map_err(|e| e.to_string())?;

            let Some(relative) = entry.enclosed_name() else {
                continue;
            };

            if entry.is_dir() || relative.starts_with("META-INF") {
                continue;
            }

            let output = destination.join(relative);

            if let Some(parent) = output.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }

            let mut bytes = Vec::new();
            std::io::Read::read_to_end(&mut entry, &mut bytes)
                .map_err(|e| e.to_string())?;

            fs::write(output, bytes).map_err(|e| e.to_string())?;
        }
    }

    Ok(())
}

fn argument_allowed(argument: &serde_json::Value) -> bool {
    let Some(rules) = argument["rules"].as_array() else {
        return true;
    };

    let mut allowed = false;

    for rule in rules {
        let os = rule["os"]["name"].as_str();

        if os.is_some() && os != Some("windows") {
            continue;
        }

        if let Some(features) = rule["features"].as_object() {
            let matches = features.values().all(|value| value.as_bool() == Some(false));

            if !matches {
                continue;
            }
        }

        match rule["action"].as_str().unwrap_or("") {
            "allow" => allowed = true,
            "disallow" => allowed = false,
            _ => {}
        }
    }

    allowed
}
fn collect_arguments(value: &serde_json::Value, output: &mut Vec<String>) {
    let Some(arguments) = value.as_array() else {
        return;
    };

    for argument in arguments {
        if let Some(text) = argument.as_str() {
            output.push(text.to_string());
            continue;
        }

        if !argument_allowed(argument) {
            continue;
        }

        let value = &argument["value"];

        if let Some(text) = value.as_str() {
            output.push(text.to_string());
        } else if let Some(values) = value.as_array() {
            for item in values {
                if let Some(text) = item.as_str() {
                    output.push(text.to_string());
                }
            }
        }
    }
}

fn offline_uuid(username: &str) -> String {
    let input = format!("OfflinePlayer:{username}");
    let digest = md5::compute(input.as_bytes());
    let mut bytes = digest.0;

    bytes[6] = (bytes[6] & 0x0f) | 0x30;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0], bytes[1], bytes[2], bytes[3],
        bytes[4], bytes[5], bytes[6], bytes[7],
        bytes[8], bytes[9], bytes[10], bytes[11],
        bytes[12], bytes[13], bytes[14], bytes[15]
    )
}

#[tauri::command]
fn instance_installed(
    version: String,
    loader: String,
    app: AppHandle,
) -> Result<bool, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let versions = minecraft.join("versions");

    if loader.eq_ignore_ascii_case("vanilla") {
        let json = versions.join(&version).join(format!("{version}.json"));
        return Ok(json.exists());
    }

    if !versions.exists() {
        return Ok(false);
    }

    let prefix = format!("{}-loader-", loader.to_lowercase());

    for entry in fs::read_dir(versions).map_err(|e| e.to_string())?.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();

        if name.starts_with(&prefix) && name.ends_with(&format!("-{version}")) {
            let json = entry.path().join(format!("{name}.json"));
            if json.exists() {
                return Ok(true);
            }
        }
    }

    Ok(false)
}
#[tauri::command]
async fn launch_instance(
    version: String,
    loader: String,
    username: String,
    instance_id: String,
    app: AppHandle,
) -> Result<String, String> {
    let username = username.trim().to_string();

    if username.is_empty()
        || username.len() > 16
        || !username.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err("Nombre invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lido. Usa entre 1 y 16 letras, nÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Âºmeros o guiones bajos.".into());
    }

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_directory = instance_game_directory(&minecraft, &instance_id)?;
    let launcher_settings = load_launcher_settings(app.clone())?;
    fs::create_dir_all(&game_directory).map_err(|e| e.to_string())?;

    let profile_id = if loader.eq_ignore_ascii_case("vanilla") {
        version.clone()
    } else {
        let entries = fs::read_dir(minecraft.join("versions"))
            .map_err(|e| e.to_string())?;

        let prefix = format!("{}-loader-", loader.to_lowercase());
        let mut found = None;

        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();

            if name.starts_with(&prefix) && name.ends_with(&format!("-{version}")) {
                found = Some(name);
                break;
            }
        }

        found.ok_or("No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ el perfil instalado. InstÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lalo primero.")?
    };

    let profile_dir = minecraft.join("versions").join(&profile_id);
    let profile_json = profile_dir.join(format!("{profile_id}.json"));

    if !profile_json.exists() {
        return Err("No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ el JSON de la versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n.".into());
    }

    let profile: serde_json::Value = serde_json::from_slice(
        &fs::read(&profile_json).map_err(|e| e.to_string())?
    ).map_err(|e| e.to_string())?;

    let base_id = profile["inheritsFrom"]
        .as_str()
        .unwrap_or(&version)
        .to_string();

    let base_dir = minecraft.join("versions").join(&base_id);
    let base_json_path = base_dir.join(format!("{base_id}.json"));
    let base_jar = base_dir.join(format!("{base_id}.jar"));

    if !base_json_path.exists() || !base_jar.exists() {
        return Err("Falta Minecraft base. Instala la versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n primero.".into());
    }

    let base: serde_json::Value = serde_json::from_slice(
        &fs::read(&base_json_path).map_err(|e| e.to_string())?
    ).map_err(|e| e.to_string())?;

    let client = reqwest::Client::new();
    let mut libraries = Vec::new();

    if let Some(items) = base["libraries"].as_array() {
        libraries.extend(items.iter().cloned());
    }

    if let Some(items) = profile["libraries"].as_array() {
        libraries.extend(items.iter().cloned());
    }

    let mut classpath = Vec::new();
    let mut native_jars = Vec::new();
    let mut downloads = Vec::new();

    for library in &libraries {
        if !library_allowed(library) {
            continue;
        }

        let name = library["name"].as_str().unwrap_or("");
        let is_native = name.contains(":natives-windows");
        let artifact = &library["downloads"]["artifact"];

        let (path, url, hash) = if artifact.is_object() {
            let relative = artifact["path"].as_str()
                .ok_or("Ruta de librerÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â­a invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lida")?;
            let url = artifact["url"].as_str()
                .ok_or("URL de librerÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â­a invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lida")?;

            (
                relative.to_string(),
                url.to_string(),
                artifact["sha1"].as_str().map(String::from)
            )
        } else {
            let relative = maven_path(name)?;
            let base_url = library["url"].as_str()
                .unwrap_or("https://libraries.minecraft.net/");

            (
                relative.clone(),
                format!("{}{}", base_url, relative),
                None
            )
        };

        let file_path = minecraft.join("libraries").join(&path);

        downloads.push((url, file_path.clone(), hash));

        if is_native {
            native_jars.push(file_path);
        } else {
            classpath.push(file_path);
        }
    }

    let _ = app.emit("install-progress", "Comprobando dependencias...");
    download_batch(&client, &app, downloads, "Dependencias").await?;

    let natives_dir = profile_dir.join("natives");
    extract_natives(&native_jars, &natives_dir.join("java"))?;

    classpath.push(base_jar);

    let classpath_string = classpath.iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(";");

    let assets_dir = minecraft.join("assets");
    let asset_index = base["assetIndex"]["id"].as_str().unwrap_or("");

    let main_class = profile["mainClass"].as_str()
        .or_else(|| base["mainClass"].as_str())
        .ok_or("No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ la clase principal")?;

    let mut jvm_args = Vec::new();
    collect_arguments(&base["arguments"]["jvm"], &mut jvm_args);
    collect_arguments(&profile["arguments"]["jvm"], &mut jvm_args);
    jvm_args.retain(|arg| {
        let lower = arg.to_ascii_lowercase();
        !lower.starts_with("-xmx") && !lower.starts_with("-xms")
    });

    jvm_args.push("-Xms512M".to_string());
    jvm_args.push(format!("-Xmx{}M", launcher_settings.memory_mb));

    let mut game_args = Vec::new();
    collect_arguments(&base["arguments"]["game"], &mut game_args);
    collect_arguments(&profile["arguments"]["game"], &mut game_args);

    let replacements: Vec<(String, String)> = vec![
        ("${auth_player_name}".into(), username.clone()),
        ("${version_name}".into(), profile_id.clone()),
        ("${game_directory}".into(), game_directory.to_string_lossy().to_string()),
        ("${assets_root}".into(), assets_dir.to_string_lossy().to_string()),
        ("${assets_index_name}".into(), asset_index.to_string()),
        ("${auth_uuid}".into(), offline_uuid(&username)),
        ("${auth_access_token}".into(), "0".into()),
        ("${clientid}".into(), "".into()),
        ("${auth_xuid}".into(), "".into()),
        ("${version_type}".into(), "release".into()),
        ("${natives_directory}".into(), natives_dir.to_string_lossy().to_string()),
        ("${classpath}".into(), classpath_string.clone()),
        ("${launcher_name}".into(), "NOXEN".into()),
        ("${launcher_version}".into(), "0.1.0".into()),
    ];

    let replace = |argument: String| {
        let mut result = argument;
        for (key, value) in &replacements {
            result = result.replace(key, value);
        }
        result
    };

    let mut jvm_args: Vec<String> = jvm_args.into_iter().map(replace).collect();
    if let Ok((agent_jar, asm_jar, bridge_jar)) = ensure_noxen_skin_agent(&minecraft) {
        let local_skin_dir = game_directory.join("CustomSkinLoader").join("LocalSkin");
        jvm_args.push(format!("-Xbootclasspath/a:{}", bridge_jar.to_string_lossy()));
        jvm_args.push(format!("-javaagent:{}", agent_jar.to_string_lossy()));
        jvm_args.push(format!("-Dnoxen.asmJar={}", asm_jar.to_string_lossy()));
        jvm_args.push(format!("-Dnoxen.skinDir={}", local_skin_dir.to_string_lossy()));
    }", bridge_jar.to_string_lossy()));
        jvm_args.push(format!("-javaagent:{}", agent_jar.to_string_lossy()));
        jvm_args.push(format!("-Dnoxen.asmJar={}", asm_jar.to_string_lossy()));
        jvm_args.push(format!("-Dnoxen.skinDir={}", local_skin_dir.to_string_lossy()));
    }", agent_jar.to_string_lossy()));
        jvm_args.push(format!("-Dnoxen.agentJar={}", agent_jar.to_string_lossy()));
        jvm_args.push(format!("-Dnoxen.asmJar={}", asm_jar.to_string_lossy()));
        jvm_args.push(format!("-Dnoxen.skinDir={}", local_skin_dir.to_string_lossy()));
    }
    let game_args: Vec<String> = game_args.into_iter().map(replace).collect();

    let java = if let Some(custom_path) = launcher_settings.java_path.as_deref() {
        let custom = PathBuf::from(custom_path);

        if !custom.exists() || !custom.is_file() {
            return Err("La ruta de Java configurada no existe. CorrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â­gela en Ajustes.".into());
        }

        custom
    } else if let Some(detected_path) = detect_java().path {
        PathBuf::from(detected_path)
    } else {
        PathBuf::from("java")
    };

    let mut command = Command::new(java);
    command.args(jvm_args);
    command.arg(main_class);
    command.args(game_args);
    command.current_dir(&game_directory);

    sync_global_skin_to_instance(&minecraft, &game_directory, &username);
    let _ = app.emit("install-progress", "Iniciando Minecraft...");

    command.spawn().map_err(|e| format!("No se pudo iniciar Minecraft: {e}"))?;

    Ok(format!("Minecraft se estÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡ iniciando con el usuario {username}."))
}

#[derive(Serialize)]
struct ModrinthProject {
    project_id: String,
    slug: String,
    title: String,
    description: String,
    categories: Vec<String>,
    downloads: u64,
    icon_url: Option<String>,
    gallery: Vec<String>,
    featured_gallery: Option<String>,
    author: String,
}

#[tauri::command]
async fn search_modrinth_mods(
    project_type: Option<String>,
    query: String,
    versions: Vec<String>,
    loaders: Vec<String>,
    categories: Vec<String>,
    environments: Vec<String>,
    open_source: bool,
    exclusions: Vec<String>,
    sort_index: String,
) -> Result<Vec<ModrinthProject>, String> {
    let ptype = match project_type.as_deref() { Some("modpack") => "modpack", Some("resourcepack") => "resourcepack", Some("datapack") => "datapack", Some("shader") => "shader", _ => "mod" };
    let mut facets: Vec<Vec<String>> = vec![vec![format!("project_type:{}", ptype)]];

    if !versions.is_empty() {
        facets.push(versions.iter().map(|v| format!("versions:{}", v)).collect());
    }

    if !loaders.is_empty() {
        facets.push(loaders.iter().map(|v| format!("categories:{}", v)).collect());
    }

    if !categories.is_empty() {
        facets.push(categories.iter().map(|v| format!("categories:{}", v)).collect());
    }

    if !environments.is_empty() {
        facets.push(environments.iter().map(|v| format!("environment:{}", v)).collect());
    }

    if open_source {
        facets.push(vec!["open_source:true".to_string()]);
    }

    let allowed_exclusions = [
        "ai_content",
        "ai_functionality",
        "advertisements",
        "epilepsy_triggers",
        "system_interactions",
        "telemetry",
        "paid_features",
        "archived",
    ];

    for exclusion in exclusions {
        if allowed_exclusions.contains(&exclusion.as_str()) {
            facets.push(vec![format!("disclosure_types!={}", exclusion)]);
        }
    }

    let facets = serde_json::to_string(&facets).map_err(|e| e.to_string())?;

    let index = match sort_index.as_str() {
        "downloads" => "downloads",
        "follows" => "follows",
        "newest" => "newest",
        "updated" => "updated",
        _ => "relevance",
    };

    let client = reqwest::Client::new();

    let response: serde_json::Value = client
        .get("https://api.modrinth.com/v2/search")
        .query(&[
            ("query", query.as_str()),
            ("facets", facets.as_str()),
            ("limit", "30"),
            ("index", index),
        ])
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let hits = response["hits"]
        .as_array()
        .ok_or("Respuesta invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lida de Modrinth")?;

    let projects = hits.iter().map(|item| ModrinthProject {
        project_id: item["project_id"].as_str().unwrap_or_default().to_string(),
        slug: item["slug"].as_str().unwrap_or_default().to_string(),
        title: item["title"].as_str().unwrap_or_default().to_string(),
        description: item["description"].as_str().unwrap_or_default().to_string(),
        categories: item["categories"].as_array()
            .map(|values| values.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect())
            .unwrap_or_default(),
        downloads: item["downloads"].as_u64().unwrap_or(0),
        icon_url: item["icon_url"].as_str().map(String::from),
        gallery: item["gallery"].as_array()
            .map(|values| values.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect())
            .unwrap_or_default(),
        featured_gallery: item["featured_gallery"].as_str().map(String::from),
        author: item["author"].as_str().unwrap_or("Desconocido").to_string(),
    }).collect();

    Ok(projects)
}
#[derive(Serialize)]
struct ModrinthSearchResponse {
    hits: Vec<ModrinthProject>,
    total_hits: u64,
}

#[tauri::command]
async fn search_modrinth_paged(
    project_type: Option<String>,
    query: String,
    versions: Vec<String>,
    loaders: Vec<String>,
    categories: Vec<String>,
    sort_index: String,
    offset: Option<u32>,
    limit: Option<u32>,
) -> Result<ModrinthSearchResponse, String> {
    let ptype = match project_type.as_deref() {
        Some("modpack") => "modpack",
        Some("resourcepack") => "resourcepack",
        Some("datapack") => "datapack",
        Some("shader") => "shader",
        _ => "mod",
    };

    let mut facets: Vec<Vec<String>> = vec![vec![format!("project_type:{}", ptype)]];
    if !versions.is_empty() {
        facets.push(versions.iter().map(|v| format!("versions:{}", v)).collect());
    }
    if !loaders.is_empty() {
        facets.push(loaders.iter().map(|v| format!("categories:{}", v)).collect());
    }
    if !categories.is_empty() {
        facets.push(categories.iter().map(|v| format!("categories:{}", v)).collect());
    }

    let facets_json = serde_json::to_string(&facets).map_err(|e| e.to_string())?;
    let index = match sort_index.as_str() {
        "downloads" => "downloads",
        "follows" => "follows",
        "newest" => "newest",
        "updated" => "updated",
        _ => "relevance",
    };

    let limit_str = limit.unwrap_or(21).clamp(1, 50).to_string();
    let offset_str = offset.unwrap_or(0).to_string();

    let client = reqwest::Client::new();
    let response: serde_json::Value = client
        .get("https://api.modrinth.com/v2/search")
        .query(&[
            ("query", query.as_str()),
            ("facets", facets_json.as_str()),
            ("limit", limit_str.as_str()),
            ("offset", offset_str.as_str()),
            ("index", index),
        ])
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let hits_arr = response["hits"]
        .as_array()
        .ok_or("Respuesta invÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¡lida de Modrinth")?;

    let hits = hits_arr.iter().map(|item| ModrinthProject {
        project_id: item["project_id"].as_str().unwrap_or_default().to_string(),
        slug: item["slug"].as_str().unwrap_or_default().to_string(),
        title: item["title"].as_str().unwrap_or_default().to_string(),
        description: item["description"].as_str().unwrap_or_default().to_string(),
        categories: item["categories"].as_array()
            .map(|values| values.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default(),
        downloads: item["downloads"].as_u64().unwrap_or(0),
        icon_url: item["icon_url"].as_str().map(String::from),
        gallery: item["gallery"].as_array()
            .map(|values| values.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default(),
        featured_gallery: item["featured_gallery"].as_str().map(String::from),
        author: item["author"].as_str().unwrap_or("Desconocido").to_string(),
    }).collect();

    let total_hits = response["total_hits"].as_u64().unwrap_or(0);

    Ok(ModrinthSearchResponse { hits, total_hits })
}
#[derive(Serialize)]
struct ModrinthVersionInfo {
    id: String,
    version_number: String,
    version_type: String,
    game_versions: Vec<String>,
    loaders: Vec<String>,
    downloads: u64,
    date_published: String,
    primary_filename: Option<String>,
}

#[tauri::command]
async fn get_modrinth_versions(
    project_id: String,
) -> Result<Vec<ModrinthVersionInfo>, String> {
    if project_id.is_empty()
        || !project_id.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("Identificador de proyecto invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lido".into());
    }

    let client = reqwest::Client::new();
    let url = format!("https://api.modrinth.com/v2/project/{}/version", project_id);

    let response: serde_json::Value = client
        .get(&url)
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let entries = response.as_array()
        .ok_or("Respuesta de versiones invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â‚¬Å¾Ã‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Â¦Ãƒâ€šÃ‚Â¡ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lida")?;

    let versions = entries.iter().map(|item| ModrinthVersionInfo {
        id: item["id"].as_str().unwrap_or_default().to_string(),
        version_number: item["version_number"].as_str().unwrap_or("Desconocida").to_string(),
        version_type: item["version_type"].as_str().unwrap_or("release").to_string(),
        game_versions: item["game_versions"].as_array()
            .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default(),
        loaders: item["loaders"].as_array()
            .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default(),
        downloads: item["downloads"].as_u64().unwrap_or(0),
        date_published: item["date_published"].as_str().unwrap_or_default().to_string(),
        primary_filename: item["files"].as_array().and_then(|fs| fs.iter().find(|f| f["primary"].as_bool() == Some(true)).or_else(|| fs.first())).and_then(|f| f["filename"].as_str()).map(String::from),
    }).collect();

    Ok(versions)
}

#[tauri::command]
async fn install_modrinth_mod(
    project_id: String,
    version_id: String,
    instance_id: String,
    content_type: Option<String>,
    app: AppHandle,
) -> Result<String, String> {
    if project_id.is_empty()
        || !project_id.chars().all(|c| c.is_ascii_alphanumeric())
        || version_id.is_empty()
        || !version_id.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("Identificador de proyecto o versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lido".into());
    }

    let instances = load_instances(app.clone())?;
    let instance = instances.iter()
        .find(|item| item.id == instance_id)
        .ok_or("No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ la instancia seleccionada")?;

    let ctype = content_type.as_deref().unwrap_or("mod");
    let loader = instance.loader.to_lowercase();

    if ctype == "mod" && !["fabric", "forge", "neoforge", "quilt"].contains(&loader.as_str()) {
        return Err("Esta instancia necesita Fabric, Forge, NeoForge o Quilt para instalar mods.".into());
    }

    let client = reqwest::Client::new();
    let url = format!("https://api.modrinth.com/v2/version/{}", version_id);

    let version_data: serde_json::Value = client
        .get(&url)
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    if version_data["project_id"].as_str() != Some(project_id.as_str()) {
        return Err("La versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n no pertenece a este proyecto.".into());
    }

    let files = version_data["files"].as_array()
        .ok_or("La versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n no tiene archivos descargables")?;

    let file = files.iter()
        .find(|f| f["primary"].as_bool() == Some(true))
        .or_else(|| files.first())
        .ok_or("No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ el archivo")?;

    let filename = file["filename"].as_str()
        .ok_or("Nombre de archivo invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lido")?;

    let lower_name = filename.to_ascii_lowercase();
    let valid_ext = if ctype == "mod" {
        lower_name.ends_with(".jar")
    } else {
        lower_name.ends_with(".zip") || lower_name.ends_with(".jar")
    };

    if !valid_ext
        || filename.contains('/')
        || filename.contains('\\')
        || !filename.chars().all(|c| c.is_ascii_alphanumeric() || "._-+() ".contains(c))
    {
        return Err("El archivo seleccionado no es compatible".into());
    }

    let download_url = file["url"].as_str()
        .ok_or("URL de descarga invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lida")?;

    if !download_url.starts_with("https://") {
        return Err("La URL de descarga no es segura".into());
    }

    let bytes = client.get(download_url)
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_directory = instance_game_directory(&minecraft, &instance_id)?;
    let target_subdir = match ctype {
        "resourcepack" => "resourcepacks",
        "shader" => "shaderpacks",
        "datapack" => "datapacks",
        _ => "mods",
    };
    let target_directory = game_directory.join(target_subdir);

    fs::create_dir_all(&target_directory).map_err(|e| e.to_string())?;
    fs::write(target_directory.join(filename), &bytes).map_err(|e| e.to_string())?;

    Ok(format!("{} instalado en {}.", filename, instance.name))
}

#[derive(Serialize)]
struct ModpackInstallResult {
    instance: Instance,
    installed_files: Vec<String>,
    message: String,
}

#[tauri::command]
async fn install_modrinth_modpack(
    project_id: String,
    version_id: String,
    instance_name: String,
    app: AppHandle,
) -> Result<ModpackInstallResult, String> {
    if project_id.is_empty()
        || !project_id.chars().all(|c| c.is_ascii_alphanumeric())
        || version_id.is_empty()
        || !version_id.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("Identificador de modpack o versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lido".into());
    }

    let client = reqwest::Client::new();
    let _ = app.emit("install-progress", "Consultando versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n del modpack...");

    let version_data: serde_json::Value = client
        .get(&format!("https://api.modrinth.com/v2/version/{}", version_id))
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    if version_data["project_id"].as_str() != Some(project_id.as_str()) {
        return Err("La versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n no pertenece a este modpack.".into());
    }

    let files = version_data["files"].as_array()
        .ok_or("El modpack no contiene archivos descargables")?;

    let file = files.iter()
        .find(|f| f["primary"].as_bool() == Some(true))
        .or_else(|| files.first())
        .ok_or("No se encontrÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³ el archivo .mrpack")?;

    let download_url = file["url"].as_str()
        .ok_or("URL de descarga invÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¡lida")?;

    if !download_url.starts_with("https://") {
        return Err("La URL de descarga no es segura".into());
    }

    let _ = app.emit("install-progress", "Descargando paquete .mrpack...");
    let bytes = client.get(download_url)
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;

    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(&bytes))
        .map_err(|e| format!("No se pudo leer el archivo .mrpack: {}", e))?;

    let index_value: serde_json::Value = {
        let mut index_file = archive
            .by_name("modrinth.index.json")
            .map_err(|_| "El archivo .mrpack no contiene modrinth.index.json".to_string())?;
        let mut raw = Vec::new();
        std::io::Read::read_to_end(&mut index_file, &mut raw).map_err(|e| e.to_string())?;
        serde_json::from_slice(&raw).map_err(|e| e.to_string())?
    };

    let deps = &index_value["dependencies"];
    let mc_version = deps["minecraft"]
        .as_str()
        .ok_or("El modpack no especifica versiÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Â ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â³n de Minecraft")?
        .to_string();

    let loader = if deps["fabric-loader"].is_string() {
        "Fabric"
    } else if deps["neoforge"].is_string() {
        "NeoForge"
    } else if deps["forge"].is_string() {
        "Forge"
    } else if deps["quilt-loader"].is_string() {
        "Quilt"
    } else {
        "Vanilla"
    }.to_string();

    let clean_name = if instance_name.trim().is_empty() {
        index_value["name"].as_str().unwrap_or("Modpack").trim().to_string()
    } else {
        instance_name.trim().to_string()
    };

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let safe_slug: String = project_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect();
    let instance_id = format!("mp-{}-{}", safe_slug, ts);

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_directory = instance_game_directory(&minecraft, &instance_id)?;
    fs::create_dir_all(&game_directory).map_err(|e| e.to_string())?;

    let mut download_queue = Vec::new();
    let mut installed_files = Vec::new();

    if let Some(pack_files) = index_value["files"].as_array() {
        for item in pack_files {
            if item["env"]["client"].as_str() == Some("unsupported") {
                continue;
            }
            let Some(rel_str) = item["path"].as_str() else { continue; };
            let rel_path = Path::new(rel_str);
            let is_safe = !rel_path.is_absolute()
                && rel_path.components().all(|c| matches!(c, std::path::Component::Normal(_)));
            if !is_safe {
                continue;
            }

            let Some(url_str) = item["downloads"].as_array().and_then(|d| d.first()).and_then(|u| u.as_str()) else {
                continue;
            };
            if !url_str.starts_with("https://") {
                continue;
            }

            let sha1_hash = item["hashes"]["sha1"].as_str().map(String::from);
            if let Some(fname) = rel_path.file_name().and_then(|n| n.to_str()) {
                if fname.ends_with(".jar") {
                    installed_files.push(fname.to_string());
                }
            }
            download_queue.push((url_str.to_string(), game_directory.join(rel_path), sha1_hash));
        }
    }

    if !download_queue.is_empty() {
        let _ = app.emit("install-progress", format!("Descargando {} archivos del modpack...", download_queue.len()));
        download_batch(&client, &app, download_queue, "Modpack").await?;
    }

    let _ = app.emit("install-progress", "Extrayendo configuraciones (overrides)...");
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(enclosed) = entry.enclosed_name() else { continue; };
        let rel = if let Ok(p) = enclosed.strip_prefix("overrides") {
            p.to_path_buf()
        } else if let Ok(p) = enclosed.strip_prefix("client-overrides") {
            p.to_path_buf()
        } else {
            continue;
        };
        if rel.as_os_str().is_empty() {
            continue;
        }
        let dest = game_directory.join(&rel);
        if entry.is_dir() {
            fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        } else {
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut out = Vec::new();
            std::io::Read::read_to_end(&mut entry, &mut out).map_err(|e| e.to_string())?;
            fs::write(dest, out).map_err(|e| e.to_string())?;
        }
    }

    let new_instance = Instance {
        id: instance_id,
        name: clean_name.clone(),
        version: mc_version.clone(),
        loader: loader.clone(),
        java_path: None,
        icon_preset: Some("amethyst".into()),
    };

    let mut instances = load_instances(app.clone())?;
    instances.push(new_instance.clone());
    save_instances(app.clone(), instances)?;

    let _ = app.emit("install-progress", "Modpack instalado");
    Ok(ModpackInstallResult {
        instance: new_instance,
        installed_files,
        message: format!("Modpack {} ({} {}) instalado como nueva instancia.", clean_name, loader, mc_version),
    })
}
#[tauri::command]
async fn get_modrinth_author_avatar(
    username: String,
) -> Result<Option<String>, String> {
    if username.is_empty()
        || !username.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Ok(None);
    }

    let client = reqwest::Client::new();
    let url = format!("https://api.modrinth.com/v2/user/{}", username);

    let response = client
        .get(&url)
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?;

    if response.status().as_u16() == 404 {
        return Ok(None);
    }

    let data: serde_json::Value = response
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    Ok(data["avatar_url"].as_str().map(String::from))
}
fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((input.len() + 2) / 3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 { TABLE[((triple >> 6) & 0x3F) as usize] as char } else { '=' });
        out.push(if chunk.len() > 2 { TABLE[(triple & 0x3F) as usize] as char } else { '=' });
    }
    out
}

fn resolve_safe_subpath(base: &Path, sub: &str) -> Result<PathBuf, String> {
    let trimmed = sub.trim().trim_matches(|c| c == '/' || c == '\\');
    if trimmed.is_empty() {
        return Ok(base.to_path_buf());
    }
    let rel = Path::new(trimmed);
    if rel.is_absolute()
        || !rel.components().all(|c| matches!(c, std::path::Component::Normal(_)))
    {
        return Err("Ruta relativa no permitida".into());
    }
    Ok(base.join(rel))
}

fn dir_size_bytes(path: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(path) else { return 0; };
    let mut total = 0u64;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            total = total.saturating_add(dir_size_bytes(&p));
        } else if let Ok(meta) = entry.metadata() {
            total = total.saturating_add(meta.len());
        }
    }
    total
}

#[derive(Serialize)]
struct WorldInfo {
    name: String,
    icon_data_url: Option<String>,
    modified_secs: u64,
    size_bytes: u64,
}

#[tauri::command]
fn list_instance_worlds(instance_id: String, app: AppHandle) -> Result<Vec<WorldInfo>, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    let saves_dir = game_dir.join("saves");
    if !saves_dir.exists() {
        return Ok(Vec::new());
    }

    let mut worlds = Vec::new();
    for entry in fs::read_dir(&saves_dir).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let icon_path = path.join("icon.png");
        let icon_data_url = if icon_path.exists() {
            fs::read(&icon_path)
                .ok()
                .filter(|b| b.len() < 2_000_000)
                .map(|b| format!("data:image/png;base64,{}", encode_base64(&b)))
        } else {
            None
        };
        let modified_secs = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        worlds.push(WorldInfo {
            name,
            icon_data_url,
            modified_secs,
            size_bytes: dir_size_bytes(&path),
        });
    }
    worlds.sort_by(|a, b| b.modified_secs.cmp(&a.modified_secs));
    Ok(worlds)
}

#[derive(Serialize)]
struct ScreenshotInfo {
    name: String,
    data_url: String,
    modified_secs: u64,
}

#[tauri::command]
fn list_instance_screenshots(instance_id: String, app: AppHandle) -> Result<Vec<ScreenshotInfo>, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    let shots_dir = game_dir.join("screenshots");
    if !shots_dir.exists() {
        return Ok(Vec::new());
    }

    let mut items = Vec::new();
    for entry in fs::read_dir(&shots_dir).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let lower = name.to_ascii_lowercase();
        let mime = if lower.ends_with(".png") {
            "image/png"
        } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
            "image/jpeg"
        } else {
            continue;
        };
        let Ok(bytes) = fs::read(&path) else { continue; };
        if bytes.len() > 8_000_000 {
            continue;
        }
        let modified_secs = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        items.push(ScreenshotInfo {
            name,
            data_url: format!("data:{};base64,{}", mime, encode_base64(&bytes)),
            modified_secs,
        });
    }
    items.sort_by(|a, b| b.modified_secs.cmp(&a.modified_secs));
    Ok(items)
}

#[derive(Serialize)]
struct FileEntryInfo {
    name: String,
    is_dir: bool,
    size_bytes: u64,
    modified_secs: u64,
}

#[tauri::command]
fn list_instance_files(
    instance_id: String,
    subpath: String,
    app: AppHandle,
) -> Result<Vec<FileEntryInfo>, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    fs::create_dir_all(&game_dir).map_err(|e| e.to_string())?;
    let target = resolve_safe_subpath(&game_dir, &subpath)?;
    if !target.exists() {
        return Ok(Vec::new());
    }

    let mut entries = Vec::new();
    for entry in fs::read_dir(&target).map_err(|e| e.to_string())?.flatten() {
        let meta = entry.metadata().ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        let size_bytes = if is_dir { 0 } else { meta.as_ref().map(|m| m.len()).unwrap_or(0) };
        let modified_secs = meta
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        entries.push(FileEntryInfo {
            name: entry.file_name().to_string_lossy().to_string(),
            is_dir,
            size_bytes,
            modified_secs,
        });
    }
    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(entries)
}

#[tauri::command]
fn delete_instance_entry(
    instance_id: String,
    relative_path: String,
    app: AppHandle,
) -> Result<(), String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    let target = resolve_safe_subpath(&game_dir, &relative_path)?;
    if target == game_dir {
        return Err("No puedes eliminar la carpeta raÃƒÆ’Ã‚Â­z de la instancia".into());
    }
    if target.is_dir() {
        fs::remove_dir_all(&target).map_err(|e| e.to_string())?;
    } else if target.exists() {
        fs::remove_file(&target).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn read_instance_log(instance_id: String, app: AppHandle) -> Result<String, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    let log_path = game_dir.join("logs").join("latest.log");
    if !log_path.exists() {
        return Ok(String::new());
    }
    let content = fs::read_to_string(&log_path).map_err(|e| e.to_string())?;
    let lines: Vec<&str> = content.lines().collect();
    let start = lines.len().saturating_sub(350);
    Ok(lines[start..].join("\n"))
}

#[derive(Serialize)]
struct DiskModInfo {
    file_name: String,
    content_type: String,
    enabled: bool,
    sha1: Option<String>,
}

#[tauri::command]
fn sync_instance_mods(instance_id: String, app: AppHandle) -> Result<Vec<DiskModInfo>, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    let subdirs = [
        ("mods", "mod"),
        ("resourcepacks", "resourcepack"),
        ("shaderpacks", "shader"),
        ("datapacks", "datapack"),
    ];
    let mut results = Vec::new();
    for (dir_name, kind) in subdirs {
        let dir_path = game_dir.join(dir_name);
        if !dir_path.exists() {
            continue;
        }
        for entry in fs::read_dir(&dir_path).map_err(|e| e.to_string())?.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let fname = entry.file_name().to_string_lossy().to_string();
            let lower = fname.to_ascii_lowercase();
            let enabled = !lower.ends_with(".disabled");
            if lower.ends_with(".jar")
                || lower.ends_with(".zip")
                || lower.ends_with(".jar.disabled")
                || lower.ends_with(".zip.disabled")
            {
                let sha1 = entry.metadata().ok()
                    .filter(|m| m.len() <= 67_108_864)
                    .and_then(|_| fs::read(&path).ok())
                    .map(|b| format!("{:x}", Sha1::digest(&b)));
                results.push(DiskModInfo {
                    file_name: fname,
                    content_type: kind.to_string(),
                    enabled,
                    sha1,
                });
            }
        }
    }
    Ok(results)
}
#[tauri::command]
fn toggle_instance_mod_file(
    instance_id: String,
    content_type: String,
    file_name: String,
    enable: bool,
    app: AppHandle,
) -> Result<String, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    let subdir = match content_type.as_str() {
        "resourcepack" => "resourcepacks",
        "shader" => "shaderpacks",
        "datapack" => "datapacks",
        _ => "mods",
    };
    let dir = game_dir.join(subdir);
    let current_path = resolve_safe_subpath(&dir, &file_name)?;
    let base_name = file_name.strip_suffix(".disabled").unwrap_or(&file_name);
    let new_name = if enable {
        base_name.to_string()
    } else {
        format!("{}.disabled", base_name)
    };
    let new_path = resolve_safe_subpath(&dir, &new_name)?;
    if current_path.exists() && current_path != new_path {
        fs::rename(&current_path, &new_path).map_err(|e| e.to_string())?;
    }
    Ok(new_name)
}
fn decode_base64_data(input: &str) -> Result<Vec<u8>, String> {
    let clean = input
        .split(',')
        .last()
        .unwrap_or(input)
        .trim();
    let mut out = Vec::with_capacity(clean.len() * 3 / 4);
    let mut val = 0u32;
    let mut valb = -8i32;

    for b in clean.bytes() {
        if b.is_ascii_whitespace() {
            continue;
        }
        if b == b'=' {
            break;
        }
        let d = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return Err("Base64 inválido".into()),
        };
        val = (val << 6) + d as u32;
        valb += 6;
        if valb >= 0 {
            out.push(((val >> valb) & 0xFF) as u8);
            valb -= 8;
        }
    }
    Ok(out)
}

fn ensure_csl_config(game_dir: &Path) -> Result<(), String> {
    let csl_dir = game_dir.join("CustomSkinLoader");
    fs::create_dir_all(csl_dir.join("LocalSkin").join("skins")).map_err(|e| e.to_string())?;
    fs::create_dir_all(csl_dir.join("LocalSkin").join("capes")).map_err(|e| e.to_string())?;
    let cfg_path = csl_dir.join("CustomSkinLoader.json");
    if !cfg_path.exists() {
        let cfg = serde_json::json!({
            "version": "14.20",
            "enableDynamicSkull": true,
            "enableTransparentSkin": true,
            "enableCape": true,
            "loadlist": [
                { "name": "LocalSkin", "type": "LocalSkin" },
                { "name": "Mojang", "type": "MojangAPI" },
                { "name": "LittleSkin", "type": "CustomSkinAPIPlus", "root": "https://littleskin.cn/csl/" },
                { "name": "ElyBy", "type": "ElyByAPI" }
            ]
        });
        fs::write(cfg_path, serde_json::to_vec_pretty(&cfg).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

const NOXEN_SKIN_AGENT_JAR: &[u8] = include_bytes!("../resources/noxen-skin-agent.jar");
const NOXEN_ASM_JAR: &[u8] = include_bytes!("../resources/noxen-asm.jar");
const NOXEN_BRIDGE_JAR: &[u8] = include_bytes!("../resources/noxen-bridge.jar");

fn ensure_noxen_skin_agent(minecraft: &Path) -> Result<(PathBuf, PathBuf, PathBuf), String> {
    let runtime_dir = minecraft.join(".noxen-runtime");
    fs::create_dir_all(&runtime_dir).map_err(|e| e.to_string())?;
    let agent_path = runtime_dir.join("noxen-skin-agent.jar");
    let asm_path = runtime_dir.join("noxen-asm.jar");
    let bridge_path = runtime_dir.join("noxen-bridge.jar");

    if !agent_path.exists() || fs::metadata(&agent_path).map(|m| m.len() != NOXEN_SKIN_AGENT_JAR.len() as u64).unwrap_or(true) {
        fs::write(&agent_path, NOXEN_SKIN_AGENT_JAR).map_err(|e| e.to_string())?;
    }
    if !asm_path.exists() || fs::metadata(&asm_path).map(|m| m.len() != NOXEN_ASM_JAR.len() as u64).unwrap_or(true) {
        fs::write(&asm_path, NOXEN_ASM_JAR).map_err(|e| e.to_string())?;
    }
    if !bridge_path.exists() || fs::metadata(&bridge_path).map(|m| m.len() != NOXEN_BRIDGE_JAR.len() as u64).unwrap_or(true) {
        fs::write(&bridge_path, NOXEN_BRIDGE_JAR).map_err(|e| e.to_string())?;
    }
    Ok((agent_path, asm_path, bridge_path))
}
    if !asm_path.exists() || fs::metadata(&asm_path).map(|m| m.len() != NOXEN_ASM_JAR.len() as u64).unwrap_or(true) {
        fs::write(&asm_path, NOXEN_ASM_JAR).map_err(|e| e.to_string())?;
    }
    if !bridge_path.exists() || fs::metadata(&bridge_path).map(|m| m.len() != NOXEN_BRIDGE_JAR.len() as u64).unwrap_or(true) {
        fs::write(&bridge_path, NOXEN_BRIDGE_JAR).map_err(|e| e.to_string())?;
    }
    Ok((agent_path, asm_path, bridge_path))
}
    if !asm_path.exists() || fs::metadata(&asm_path).map(|m| m.len() != NOXEN_ASM_JAR.len() as u64).unwrap_or(true) {
        fs::write(&asm_path, NOXEN_ASM_JAR).map_err(|e| e.to_string())?;
    }
    Ok(agent_path)
}

fn sync_global_skin_to_instance(minecraft: &Path, game_dir: &Path, username: &str) {
    let global_skins = minecraft.join("CustomSkinLoader").join("LocalSkin").join("skins");
    let global_capes = minecraft.join("CustomSkinLoader").join("LocalSkin").join("capes");
    let fname = format!("{}.png", username);
    let meta_name = format!("{}.meta.json", username);
    let src_skin = global_skins.join(&fname);
    let src_meta = global_skins.join(&meta_name);
    let src_cape = global_capes.join(&fname);
    if !src_skin.exists() && !src_cape.exists() {
        return;
    }
    if ensure_csl_config(game_dir).is_err() {
        return;
    }
    let dst_skin = game_dir.join("CustomSkinLoader").join("LocalSkin").join("skins").join(&fname);
    let dst_meta = game_dir.join("CustomSkinLoader").join("LocalSkin").join("skins").join(&meta_name);
    let dst_cape = game_dir.join("CustomSkinLoader").join("LocalSkin").join("capes").join(&fname);
    if src_skin.exists() && src_skin != dst_skin {
        let _ = fs::copy(&src_skin, &dst_skin);
    }
    if src_meta.exists() && src_meta != dst_meta {
        let _ = fs::copy(&src_meta, &dst_meta);
    }
    if src_cape.exists() && src_cape != dst_cape {
        let _ = fs::copy(&src_cape, &dst_cape);
    } else if !src_cape.exists() && dst_cape.exists() && src_cape != dst_cape {
        let _ = fs::remove_file(&dst_cape);
    }
}

#[tauri::command]
fn save_offline_skin_files(
    username: String,
    skin_data_url: Option<String>,
    cape_data_url: Option<String>,
    model: Option<String>,
    instance_ids: Vec<String>,
    app: AppHandle,
) -> Result<String, String> {
    let clean_user = username.trim();
    if clean_user.is_empty()
        || clean_user.len() > 16
        || !clean_user.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err("Nombre de usuario inválido".into());
    }

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    ensure_csl_config(&minecraft)?;

    let fname = format!("{}.png", clean_user);
    let meta_name = format!("{}.meta.json", clean_user);
    let global_skin = minecraft.join("CustomSkinLoader").join("LocalSkin").join("skins").join(&fname);
    let global_meta = minecraft.join("CustomSkinLoader").join("LocalSkin").join("skins").join(&meta_name);
    let global_cape = minecraft.join("CustomSkinLoader").join("LocalSkin").join("capes").join(&fname);

    if let Some(skin) = skin_data_url {
        let bytes = decode_base64_data(&skin)?;
        fs::write(&global_skin, &bytes).map_err(|e| e.to_string())?;
    }
    let model_str = if model.as_deref() == Some("slim") { "slim" } else { "default" };
    let _ = fs::write(&global_meta, format!("{{\"model\":\"{}\"}}", model_str));

    if let Some(cape) = cape_data_url {
        if cape.trim().is_empty() {
            if global_cape.exists() {
                let _ = fs::remove_file(&global_cape);
            }
        } else {
            let bytes = decode_base64_data(&cape)?;
            fs::write(&global_cape, &bytes).map_err(|e| e.to_string())?;
        }
    } else if global_cape.exists() {
        let _ = fs::remove_file(&global_cape);
    }

    for inst_id in instance_ids {
        if let Ok(game_dir) = instance_game_directory(&minecraft, &inst_id) {
            sync_global_skin_to_instance(&minecraft, &game_dir, clean_user);
        }
    }

    Ok(format!("Skin sincronizada para {}", clean_user))
}

#[tauri::command]
async fn fetch_texture_data_url(url: String) -> Result<String, String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("URL no válida".into());
    }
    let client = reqwest::Client::new();
    let bytes = client
        .get(&url)
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;
    Ok(format!("data:image/png;base64,{}", encode_base64(&bytes)))
}

#[derive(Serialize)]
struct FetchedPlayerSkin {
    skin_data_url: String,
    cape_data_url: Option<String>,
    slim: bool,
}

#[tauri::command]
async fn fetch_mc_player_skin(username: String) -> Result<FetchedPlayerSkin, String> {
    let clean = username.trim();
    if clean.is_empty() || !clean.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("Nick de Minecraft inválido".into());
    }
    let client = reqwest::Client::new();
    let profile: serde_json::Value = client
        .get(&format!("https://api.ashcon.app/mojang/v2/user/{}", clean))
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|_| "No se encontró el jugador en Mojang".to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let skin_url = profile["textures"]["skin"]["url"]
        .as_str()
        .ok_or("El jugador no tiene skin pública")?;
    let slim = profile["textures"]["slim"].as_bool().unwrap_or(false);
    let skin_data_url = fetch_texture_data_url(skin_url.to_string()).await?;

    let cape_data_url = if let Some(cape_url) = profile["textures"]["cape"]["url"].as_str() {
        fetch_texture_data_url(cape_url.to_string()).await.ok()
    } else {
        None
    };

    Ok(FetchedPlayerSkin {
        skin_data_url,
        cape_data_url,
        slim,
    })
}
fn cf_base_url(api_key: &Option<String>) -> &'static str {
    match api_key {
        Some(k) if !k.trim().is_empty() => "https://api.curseforge.com/v1",
        _ => "https://api.curse.tools/v1/cf",
    }
}

fn cf_apply_auth(req: reqwest::RequestBuilder, api_key: &Option<String>) -> reqwest::RequestBuilder {
    let req = req.header("User-Agent", "NOXEN/0.1.0").header("Accept", "application/json");
    if let Some(k) = api_key {
        if !k.trim().is_empty() {
            return req.header("x-api-key", k.trim());
        }
    }
    req
}

fn cf_fallback_cdn_url(file_id: u64, filename: &str) -> String {
    format!("https://edge.forgecdn.net/files/{}/{}/{}", file_id / 1000, file_id % 1000, filename)
}

#[tauri::command]
async fn search_curseforge_paged(
    project_type: Option<String>,
    query: String,
    versions: Vec<String>,
    loaders: Vec<String>,
    sort_index: String,
    offset: Option<u32>,
    limit: Option<u32>,
    api_key: Option<String>,
) -> Result<ModrinthSearchResponse, String> {
    let class_id = match project_type.as_deref() {
        Some("modpack") => "4471",
        Some("resourcepack") => "12",
        Some("shader") => "6552",
        Some("datapack") => "6945",
        _ => "6",
    };

    let sort_field = match sort_index.as_str() {
        "downloads" => "6",
        "updated" => "3",
        "newest" => "11",
        "follows" => "2",
        _ => "2",
    };

    let mut params: Vec<(&str, String)> = vec![
        ("gameId", "432".into()),
        ("classId", class_id.into()),
        ("sortField", sort_field.into()),
        ("sortOrder", "desc".into()),
        ("index", offset.unwrap_or(0).to_string()),
        ("pageSize", limit.unwrap_or(21).clamp(1, 50).to_string()),
    ];

    if !query.trim().is_empty() {
        params.push(("searchFilter", query.trim().to_string()));
    }
    if let Some(v) = versions.first() {
        if !v.trim().is_empty() {
            params.push(("gameVersion", v.trim().to_string()));
        }
    }
    if let Some(ld) = loaders.first() {
        let cf_loader = match ld.to_lowercase().as_str() {
            "forge" => Some("1"),
            "fabric" => Some("4"),
            "quilt" => Some("5"),
            "neoforge" => Some("6"),
            _ => None,
        };
        if let Some(code) = cf_loader {
            params.push(("modLoaderType", code.into()));
        }
    }

    let client = reqwest::Client::new();
    let url = format!("{}/mods/search", cf_base_url(&api_key));
    let response: serde_json::Value = cf_apply_auth(client.get(&url).query(&params), &api_key)
        .send().await.map_err(|e| format!("Error conectando con CurseForge: {}", e))?
        .error_for_status().map_err(|e| format!("CurseForge devolvió error ({}). Puedes probar Modrinth o añadir tu API key en Ajustes.", e))?
        .json().await.map_err(|e| e.to_string())?;

    let data = response["data"].as_array().ok_or("Respuesta inválida de CurseForge")?;
    let hits = data.iter().map(|item| {
        let screenshots = item["screenshots"].as_array()
            .map(|arr| arr.iter().filter_map(|s| s["thumbnailUrl"].as_str().or_else(|| s["url"].as_str()).map(String::from)).collect::<Vec<_>>())
            .unwrap_or_default();
        let author = item["authors"].as_array()
            .and_then(|a| a.first())
            .and_then(|a| a["name"].as_str())
            .unwrap_or("CurseForge")
            .to_string();
        let cats = item["categories"].as_array()
            .map(|arr| arr.iter().filter_map(|c| c["name"].as_str().map(String::from)).collect())
            .unwrap_or_default();

        ModrinthProject {
            project_id: item["id"].as_u64().unwrap_or(0).to_string(),
            slug: item["slug"].as_str().unwrap_or_default().to_string(),
            title: item["name"].as_str().unwrap_or("Proyecto").to_string(),
            description: item["summary"].as_str().unwrap_or_default().to_string(),
            categories: cats,
            downloads: item["downloadCount"].as_f64().unwrap_or(0.0) as u64,
            icon_url: item["logo"]["thumbnailUrl"].as_str().or_else(|| item["logo"]["url"].as_str()).map(String::from),
            featured_gallery: screenshots.first().cloned(),
            gallery: screenshots,
            author,
        }
    }).collect();

    let total_hits = response["pagination"]["totalCount"].as_u64().unwrap_or(0);
    Ok(ModrinthSearchResponse { hits, total_hits })
}

#[tauri::command]
async fn get_curseforge_versions(
    project_id: String,
    api_key: Option<String>,
) -> Result<Vec<ModrinthVersionInfo>, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID de proyecto CurseForge inválido".into());
    }

    let client = reqwest::Client::new();
    let url = format!("{}/mods/{}/files", cf_base_url(&api_key), project_id);
    let response: serde_json::Value = cf_apply_auth(client.get(&url).query(&[("pageSize", "50")]), &api_key)
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let entries = response["data"].as_array().ok_or("Sin archivos disponibles en CurseForge")?;
    let versions = entries.iter().map(|item| {
        let mut game_versions = Vec::new();
        let mut loaders = Vec::new();
        if let Some(gvs) = item["gameVersions"].as_array() {
            for gv in gvs.iter().filter_map(|x| x.as_str()) {
                let lower = gv.to_lowercase();
                if matches!(lower.as_str(), "fabric" | "forge" | "neoforge" | "quilt") {
                    loaders.push(lower);
                } else if gv.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
                    game_versions.push(gv.to_string());
                }
            }
        }
        let vtype = match item["releaseType"].as_u64().unwrap_or(1) {
            2 => "beta",
            3 => "alpha",
            _ => "release",
        }.to_string();

        ModrinthVersionInfo {
            id: item["id"].as_u64().unwrap_or(0).to_string(),
            version_number: item["displayName"].as_str()
                .or_else(|| item["fileName"].as_str())
                .unwrap_or("Desconocida")
                .to_string(),
            version_type: vtype,
            game_versions,
            loaders,
            downloads: item["downloadCount"].as_u64().unwrap_or(0),
            date_published: item["fileDate"].as_str().unwrap_or_default().to_string(),
            primary_filename: item["fileName"].as_str().map(String::from),
        }
    }).collect();

    Ok(versions)
}

#[tauri::command]
async fn install_curseforge_file(
    project_id: String,
    file_id: String,
    instance_id: String,
    content_type: Option<String>,
    api_key: Option<String>,
    app: AppHandle,
) -> Result<String, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit())
        || file_id.is_empty() || !file_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Identificador de CurseForge inválido".into());
    }

    let instances = load_instances(app.clone())?;
    let instance = instances.iter().find(|i| i.id == instance_id)
        .ok_or("No se encontró la instancia seleccionada")?;

    let ctype = content_type.as_deref().unwrap_or("mod");
    if ctype == "mod" && !["fabric", "forge", "neoforge", "quilt"].contains(&instance.loader.to_lowercase().as_str()) {
        return Err("Esta instancia necesita Fabric, Forge, NeoForge o Quilt para instalar mods.".into());
    }

    let client = reqwest::Client::new();
    let url = format!("{}/mods/{}/files/{}", cf_base_url(&api_key), project_id, file_id);
    let resp: serde_json::Value = cf_apply_auth(client.get(&url), &api_key)
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let file_data = &resp["data"];
    let filename = file_data["fileName"].as_str().ok_or("Nombre de archivo inválido")?;
    if filename.contains('/') || filename.contains('\\') {
        return Err("Nombre de archivo no seguro".into());
    }

    let fid_num: u64 = file_id.parse().map_err(|_| "ID de archivo inválido")?;
    let download_url = file_data["downloadUrl"].as_str()
        .map(String::from)
        .unwrap_or_else(|| cf_fallback_cdn_url(fid_num, filename));

    let bytes = client.get(&download_url)
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|_| "El autor desactivó las descargas externas en CurseForge para este archivo.".to_string())?
        .bytes().await.map_err(|e| e.to_string())?;

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_directory = instance_game_directory(&minecraft, &instance_id)?;
    let target_subdir = match ctype {
        "resourcepack" => "resourcepacks",
        "shader" => "shaderpacks",
        "datapack" => "datapacks",
        _ => "mods",
    };
    let target_dir = game_directory.join(target_subdir);
    fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
    fs::write(target_dir.join(filename), &bytes).map_err(|e| e.to_string())?;

    Ok(format!("{} instalado en {}.", filename, instance.name))
}

#[tauri::command]
async fn install_curseforge_modpack(
    project_id: String,
    file_id: String,
    instance_name: String,
    api_key: Option<String>,
    app: AppHandle,
) -> Result<ModpackInstallResult, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit())
        || file_id.is_empty() || !file_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID de modpack CurseForge inválido".into());
    }

    let client = reqwest::Client::new();
    let _ = app.emit("install-progress", "Consultando archivo de CurseForge...");
    let file_url = format!("{}/mods/{}/files/{}", cf_base_url(&api_key), project_id, file_id);
    let resp: serde_json::Value = cf_apply_auth(client.get(&file_url), &api_key)
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let file_data = &resp["data"];
    let zip_name = file_data["fileName"].as_str().unwrap_or("modpack.zip");
    let fid_num: u64 = file_id.parse().map_err(|_| "ID inválido")?;
    let download_url = file_data["downloadUrl"].as_str()
        .map(String::from)
        .unwrap_or_else(|| cf_fallback_cdn_url(fid_num, zip_name));

    let _ = app.emit("install-progress", "Descargando paquete CurseForge (.zip)...");
    let bytes = client.get(&download_url)
        .header("User-Agent", "NOXEN/0.1.0")
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;

    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(&bytes))
        .map_err(|e| format!("No se pudo abrir el .zip del modpack: {}", e))?;

    let manifest: serde_json::Value = {
        let mut mf = archive.by_name("manifest.json")
            .map_err(|_| "El modpack no contiene manifest.json".to_string())?;
        let mut raw = Vec::new();
        std::io::Read::read_to_end(&mut mf, &mut raw).map_err(|e| e.to_string())?;
        serde_json::from_slice(&raw).map_err(|e| e.to_string())?
    };

    let mc_version = manifest["minecraft"]["version"].as_str()
        .ok_or("No se encontró versión de Minecraft en manifest.json")?
        .to_string();

    let loader_id = manifest["minecraft"]["modLoaders"].as_array()
        .and_then(|arr| arr.first())
        .and_then(|m| m["id"].as_str())
        .unwrap_or("vanilla")
        .to_lowercase();

    let loader = if loader_id.starts_with("fabric") {
        "Fabric"
    } else if loader_id.starts_with("neoforge") {
        "NeoForge"
    } else if loader_id.starts_with("forge") {
        "Forge"
    } else if loader_id.starts_with("quilt") {
        "Quilt"
    } else {
        "Vanilla"
    }.to_string();

    let clean_name = if instance_name.trim().is_empty() {
        manifest["name"].as_str().unwrap_or("Modpack CurseForge").trim().to_string()
    } else {
        instance_name.trim().to_string()
    };

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let instance_id = format!("cf-{}-{}", project_id, ts);

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_directory = instance_game_directory(&minecraft, &instance_id)?;
    let mods_dir = game_directory.join("mods");
    fs::create_dir_all(&mods_dir).map_err(|e| e.to_string())?;

    let file_ids: Vec<u64> = manifest["files"].as_array()
        .map(|arr| arr.iter().filter_map(|f| f["fileID"].as_u64()).collect())
        .unwrap_or_default();

    let mut download_queue = Vec::new();
    let mut installed_files = Vec::new();

    if !file_ids.is_empty() {
        let _ = app.emit("install-progress", format!("Resolviendo {} mods de CurseForge...", file_ids.len()));
        let batch_url = format!("{}/mods/files", cf_base_url(&api_key));
        let batch_resp: serde_json::Value = cf_apply_auth(
            client.post(&batch_url).json(&serde_json::json!({ "fileIds": file_ids })),
            &api_key,
        )
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

        if let Some(items) = batch_resp["data"].as_array() {
            for f in items {
                let Some(fname) = f["fileName"].as_str() else { continue; };
                if fname.contains('/') || fname.contains('\\') {
                    continue;
                }
                let Some(fid) = f["id"].as_u64() else { continue; };
                let dl = f["downloadUrl"].as_str()
                    .map(String::from)
                    .unwrap_or_else(|| cf_fallback_cdn_url(fid, fname));
                if fname.ends_with(".jar") {
                    installed_files.push(fname.to_string());
                }
                download_queue.push((dl, mods_dir.join(fname), None));
            }
        }
    }

    if !download_queue.is_empty() {
        let _ = app.emit("install-progress", format!("Descargando {} mods...", download_queue.len()));
        download_batch(&client, &app, download_queue, "CurseForge").await?;
    }

    let overrides_prefix = manifest["overrides"].as_str().unwrap_or("overrides").trim_matches('/');
    let _ = app.emit("install-progress", "Extrayendo overrides...");
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(enclosed) = entry.enclosed_name() else { continue; };
        let Ok(rel) = enclosed.strip_prefix(overrides_prefix) else { continue; };
        if rel.as_os_str().is_empty() {
            continue;
        }
        let dest = game_directory.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        } else {
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut out = Vec::new();
            std::io::Read::read_to_end(&mut entry, &mut out).map_err(|e| e.to_string())?;
            fs::write(dest, out).map_err(|e| e.to_string())?;
        }
    }

    let new_instance = Instance {
        id: instance_id,
        name: clean_name.clone(),
        version: mc_version.clone(),
        loader: loader.clone(),
        java_path: None,
        icon_preset: Some("gold".into()),
    };

    let mut instances = load_instances(app.clone())?;
    instances.push(new_instance.clone());
    save_instances(app.clone(), instances)?;

    let _ = app.emit("install-progress", "Modpack instalado");
    Ok(ModpackInstallResult {
        instance: new_instance,
        installed_files,
        message: format!("Modpack {} ({} {}) instalado desde CurseForge.", clean_name, loader, mc_version),
    })
}
#[tauri::command]
async fn update_modpack_instance(
    instance_id: String,
    source: String,
    project_id: String,
    version_id: String,
    api_key: Option<String>,
    app: AppHandle,
) -> Result<ModpackInstallResult, String> {
    let instances_list = load_instances(app.clone())?;
    let current_inst = instances_list
        .iter()
        .find(|i| i.id == instance_id)
        .ok_or("No se encontró la instancia del modpack")?
        .clone();

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_directory = instance_game_directory(&minecraft, &instance_id)?;
    let mods_dir = game_directory.join("mods");
    let client = reqwest::Client::new();

    let (mc_version, loader, installed_files) = if source == "curseforge" {
        if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit())
            || version_id.is_empty() || !version_id.chars().all(|c| c.is_ascii_digit()) {
            return Err("ID de modpack CurseForge inválido".into());
        }
        let _ = app.emit("install-progress", "Consultando actualización en CurseForge...");
        let file_url = format!("{}/mods/{}/files/{}", cf_base_url(&api_key), project_id, version_id);
        let resp: serde_json::Value = cf_apply_auth(client.get(&file_url), &api_key)
            .send().await.map_err(|e| e.to_string())?
            .error_for_status().map_err(|e| e.to_string())?
            .json().await.map_err(|e| e.to_string())?;

        let file_data = &resp["data"];
        let zip_name = file_data["fileName"].as_str().unwrap_or("modpack.zip");
        let fid_num: u64 = version_id.parse().map_err(|_| "ID inválido")?;
        let download_url = file_data["downloadUrl"].as_str()
            .map(String::from)
            .unwrap_or_else(|| cf_fallback_cdn_url(fid_num, zip_name));

        let _ = app.emit("install-progress", "Descargando nueva versión del modpack...");
        let bytes = client.get(&download_url)
            .header("User-Agent", "NOXEN/0.1.0")
            .send().await.map_err(|e| e.to_string())?
            .error_for_status().map_err(|e| e.to_string())?
            .bytes().await.map_err(|e| e.to_string())?;

        let mut archive = zip::ZipArchive::new(std::io::Cursor::new(&bytes))
            .map_err(|e| format!("No se pudo abrir el .zip del modpack: {}", e))?;

        let manifest: serde_json::Value = {
            let mut mf = archive.by_name("manifest.json")
                .map_err(|_| "El modpack no contiene manifest.json".to_string())?;
            let mut raw = Vec::new();
            std::io::Read::read_to_end(&mut mf, &mut raw).map_err(|e| e.to_string())?;
            serde_json::from_slice(&raw).map_err(|e| e.to_string())?
        };

        let mc_ver = manifest["minecraft"]["version"].as_str()
            .ok_or("No se encontró versión de Minecraft en manifest.json")?
            .to_string();
        let loader_id = manifest["minecraft"]["modLoaders"].as_array()
            .and_then(|arr| arr.first())
            .and_then(|m| m["id"].as_str())
            .unwrap_or("vanilla")
            .to_lowercase();
        let ld = if loader_id.starts_with("fabric") { "Fabric" }
            else if loader_id.starts_with("neoforge") { "NeoForge" }
            else if loader_id.starts_with("forge") { "Forge" }
            else if loader_id.starts_with("quilt") { "Quilt" }
            else { "Vanilla" }.to_string();

        let file_ids: Vec<u64> = manifest["files"].as_array()
            .map(|arr| arr.iter().filter_map(|f| f["fileID"].as_u64()).collect())
            .unwrap_or_default();

        let mut download_queue = Vec::new();
        let mut new_files = Vec::new();

        if !file_ids.is_empty() {
            let _ = app.emit("install-progress", format!("Resolviendo {} mods del modpack...", file_ids.len()));
            let batch_url = format!("{}/mods/files", cf_base_url(&api_key));
            let batch_resp: serde_json::Value = cf_apply_auth(
                client.post(&batch_url).json(&serde_json::json!({ "fileIds": file_ids })),
                &api_key,
            )
            .send().await.map_err(|e| e.to_string())?
            .error_for_status().map_err(|e| e.to_string())?
            .json().await.map_err(|e| e.to_string())?;

            if let Some(items) = batch_resp["data"].as_array() {
                for f in items {
                    let Some(fname) = f["fileName"].as_str() else { continue; };
                    if fname.contains('/') || fname.contains('\\') { continue; }
                    let Some(fid) = f["id"].as_u64() else { continue; };
                    let dl = f["downloadUrl"].as_str()
                        .map(String::from)
                        .unwrap_or_else(|| cf_fallback_cdn_url(fid, fname));
                    if fname.ends_with(".jar") { new_files.push(fname.to_string()); }
                    download_queue.push((dl, mods_dir.join(fname), None));
                }
            }
        }

        if mods_dir.exists() { let _ = fs::remove_dir_all(&mods_dir); }
        fs::create_dir_all(&mods_dir).map_err(|e| e.to_string())?;

        if !download_queue.is_empty() {
            let _ = app.emit("install-progress", format!("Descargando {} mods...", download_queue.len()));
            download_batch(&client, &app, download_queue, "CurseForge").await?;
        }

        let overrides_prefix = manifest["overrides"].as_str().unwrap_or("overrides").trim_matches('/');
        let _ = app.emit("install-progress", "Actualizando configuraciones...");
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
            let Some(enclosed) = entry.enclosed_name() else { continue; };
            let Ok(rel) = enclosed.strip_prefix(overrides_prefix) else { continue; };
            if rel.as_os_str().is_empty() { continue; }
            let dest = game_directory.join(rel);
            if entry.is_dir() {
                fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
            } else {
                if let Some(parent) = dest.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
                let mut out = Vec::new();
                std::io::Read::read_to_end(&mut entry, &mut out).map_err(|e| e.to_string())?;
                fs::write(dest, out).map_err(|e| e.to_string())?;
            }
        }

        (mc_ver, ld, new_files)
    } else {
        if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_alphanumeric())
            || version_id.is_empty() || !version_id.chars().all(|c| c.is_ascii_alphanumeric()) {
            return Err("Identificador de modpack o versión inválido".into());
        }
        let _ = app.emit("install-progress", "Consultando actualización en Modrinth...");
        let version_data: serde_json::Value = client
            .get(&format!("https://api.modrinth.com/v2/version/{}", version_id))
            .header("User-Agent", "NOXEN/0.1.0")
            .send().await.map_err(|e| e.to_string())?
            .error_for_status().map_err(|e| e.to_string())?
            .json().await.map_err(|e| e.to_string())?;

        if version_data["project_id"].as_str() != Some(project_id.as_str()) {
            return Err("La versión no pertenece a este modpack.".into());
        }
        let files = version_data["files"].as_array().ok_or("El modpack no contiene archivos")?;
        let file = files.iter().find(|f| f["primary"].as_bool() == Some(true)).or_else(|| files.first())
            .ok_or("No se encontró el archivo .mrpack")?;
        let download_url = file["url"].as_str().ok_or("URL de descarga inválida")?;
        if !download_url.starts_with("https://") { return Err("La URL no es segura".into()); }

        let _ = app.emit("install-progress", "Descargando paquete .mrpack...");
        let bytes = client.get(download_url)
            .header("User-Agent", "NOXEN/0.1.0")
            .send().await.map_err(|e| e.to_string())?
            .error_for_status().map_err(|e| e.to_string())?
            .bytes().await.map_err(|e| e.to_string())?;

        let mut archive = zip::ZipArchive::new(std::io::Cursor::new(&bytes))
            .map_err(|e| format!("No se pudo leer el archivo .mrpack: {}", e))?;

        let index_value: serde_json::Value = {
            let mut index_file = archive.by_name("modrinth.index.json")
                .map_err(|_| "El archivo .mrpack no contiene modrinth.index.json".to_string())?;
            let mut raw = Vec::new();
            std::io::Read::read_to_end(&mut index_file, &mut raw).map_err(|e| e.to_string())?;
            serde_json::from_slice(&raw).map_err(|e| e.to_string())?
        };

        let deps = &index_value["dependencies"];
        let mc_ver = deps["minecraft"].as_str().ok_or("Falta versión de Minecraft")?.to_string();
        let ld = if deps["fabric-loader"].is_string() { "Fabric" }
            else if deps["neoforge"].is_string() { "NeoForge" }
            else if deps["forge"].is_string() { "Forge" }
            else if deps["quilt-loader"].is_string() { "Quilt" }
            else { "Vanilla" }.to_string();

        let mut download_queue = Vec::new();
        let mut new_files = Vec::new();
        if let Some(pack_files) = index_value["files"].as_array() {
            for item in pack_files {
                if item["env"]["client"].as_str() == Some("unsupported") { continue; }
                let Some(rel_str) = item["path"].as_str() else { continue; };
                let rel_path = Path::new(rel_str);
                let is_safe = !rel_path.is_absolute()
                    && rel_path.components().all(|c| matches!(c, std::path::Component::Normal(_)));
                if !is_safe { continue; }
                let Some(url_str) = item["downloads"].as_array().and_then(|d| d.first()).and_then(|u| u.as_str()) else { continue; };
                if !url_str.starts_with("https://") { continue; }
                let sha1_hash = item["hashes"]["sha1"].as_str().map(String::from);
                if let Some(fname) = rel_path.file_name().and_then(|n| n.to_str()) {
                    if fname.ends_with(".jar") { new_files.push(fname.to_string()); }
                }
                download_queue.push((url_str.to_string(), game_directory.join(rel_path), sha1_hash));
            }
        }

        if mods_dir.exists() { let _ = fs::remove_dir_all(&mods_dir); }
        fs::create_dir_all(&mods_dir).map_err(|e| e.to_string())?;

        if !download_queue.is_empty() {
            let _ = app.emit("install-progress", format!("Descargando {} archivos del modpack...", download_queue.len()));
            download_batch(&client, &app, download_queue, "Modpack").await?;
        }

        let _ = app.emit("install-progress", "Actualizando configuraciones...");
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
            let Some(enclosed) = entry.enclosed_name() else { continue; };
            let rel = if let Ok(p) = enclosed.strip_prefix("overrides") { p.to_path_buf() }
                else if let Ok(p) = enclosed.strip_prefix("client-overrides") { p.to_path_buf() }
                else { continue; };
            if rel.as_os_str().is_empty() { continue; }
            let dest = game_directory.join(&rel);
            if entry.is_dir() {
                fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
            } else {
                if let Some(parent) = dest.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
                let mut out = Vec::new();
                std::io::Read::read_to_end(&mut entry, &mut out).map_err(|e| e.to_string())?;
                fs::write(dest, out).map_err(|e| e.to_string())?;
            }
        }

        (mc_ver, ld, new_files)
    };

    let mut instances = load_instances(app.clone())?;
    let mut updated_inst = None;
    for inst in &mut instances {
        if inst.id == instance_id {
            inst.version = mc_version.clone();
            inst.loader = loader.clone();
            updated_inst = Some(inst.clone());
            break;
        }
    }
    let target_inst = updated_inst.unwrap_or(Instance {
        id: instance_id,
        name: current_inst.name.clone(),
        version: mc_version.clone(),
        loader: loader.clone(),
        java_path: current_inst.java_path,
        icon_preset: current_inst.icon_preset,
    });
    save_instances(app.clone(), instances)?;

    let _ = app.emit("install-progress", "Modpack actualizado");
    Ok(ModpackInstallResult {
        instance: target_inst.clone(),
        installed_files,
        message: format!("Modpack {} actualizado a {} {}.", target_inst.name, loader, mc_version),
    })
}

#[derive(Serialize)]
struct CurseForgeProjectDetails {
    description_html: String,
    gallery: Vec<String>,
}

#[tauri::command]
async fn get_curseforge_project_details(
    project_id: String,
    api_key: Option<String>,
) -> Result<CurseForgeProjectDetails, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID de CurseForge inválido".into());
    }
    let client = reqwest::Client::new();
    let base = cf_base_url(&api_key);
    let mod_res = cf_apply_auth(client.get(&format!("{}/mods/{}", base, project_id)), &api_key).send().await;
    let desc_res = cf_apply_auth(client.get(&format!("{}/mods/{}/description", base, project_id)), &api_key).send().await;
    let mut gallery = Vec::new();
    if let Ok(r) = mod_res {
        if let Ok(v) = r.json::<serde_json::Value>().await {
            if let Some(arr) = v["data"]["screenshots"].as_array() {
                for s in arr {
                    if let Some(u) = s["url"].as_str().or_else(|| s["thumbnailUrl"].as_str()) {
                        gallery.push(u.to_string());
                    }
                }
            }
        }
    }
    let mut description_html = String::new();
    if let Ok(r) = desc_res {
        if let Ok(v) = r.json::<serde_json::Value>().await {
            description_html = v["data"].as_str().unwrap_or_default().to_string();
        }
    }
    Ok(CurseForgeProjectDetails { description_html, gallery })
}

#[tauri::command]
async fn get_curseforge_file_changelog(
    project_id: String,
    file_id: String,
    api_key: Option<String>,
) -> Result<String, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit())
        || file_id.is_empty() || !file_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID inválido".into());
    }
    let client = reqwest::Client::new();
    let url = format!("{}/mods/{}/files/{}/changelog", cf_base_url(&api_key), project_id, file_id);
    let v: serde_json::Value = cf_apply_auth(client.get(&url), &api_key)
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;
    Ok(v["data"].as_str().unwrap_or("Sin notas de cambios.").to_string())
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
                        load_launcher_settings,
            save_launcher_settings,
            get_game_directory,            load_instances,
            save_instances,
            detect_java,
            validate_java,
            get_minecraft_versions,
            install_vanilla,
            install_instance,
            instance_installed,
            launch_instance,
            search_modrinth_mods,
            search_modrinth_paged,
            get_modrinth_versions,
            install_modrinth_mod,
            install_modrinth_modpack,
            get_modrinth_author_avatar,
            list_instance_worlds,
            list_instance_screenshots,
            list_instance_files,
            delete_instance_entry,
            read_instance_log,
            sync_instance_mods,
            toggle_instance_mod_file,
            save_offline_skin_files,
            fetch_texture_data_url,
            fetch_mc_player_skin,
            search_curseforge_paged,
            get_curseforge_versions,
            install_curseforge_file,
            install_curseforge_modpack,
            get_curseforge_project_details,
            get_curseforge_file_changelog,
            update_modpack_instance
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}































