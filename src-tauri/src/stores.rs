#![allow(unused_imports)]
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager};
use crate::models::*;
use crate::utils::*;

#[tauri::command]
pub fn load_launcher_settings(app: AppHandle) -> Result<LauncherSettings, String> {
    let path = launcher_settings_file(&app)?;
    if !path.exists() {
        let settings = LauncherSettings::default();
        let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
        fs::write(path, json).map_err(|e| e.to_string())?;
        return Ok(settings);
    }
    let content = fs::read(path).map_err(|e| e.to_string())?;
    let mut settings: LauncherSettings =
        serde_json::from_slice(&content).map_err(|e| e.to_string())?;
    settings.memory_mb = settings.memory_mb.clamp(1024, 32768);
    settings.concurrent_downloads = settings.concurrent_downloads.clamp(1, 24);
    settings.default_width = settings.default_width.clamp(640, 7680);
    settings.default_height = settings.default_height.clamp(480, 4320);
    Ok(settings)
}

#[tauri::command]
pub fn save_launcher_settings(
    app: AppHandle,
    mut settings: LauncherSettings,
) -> Result<(), String> {
    settings.memory_mb = settings.memory_mb.clamp(1024, 32768);
    settings.concurrent_downloads = settings.concurrent_downloads.clamp(1, 24);
    settings.default_width = settings.default_width.clamp(640, 7680);
    settings.default_height = settings.default_height.clamp(480, 4320);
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
pub fn get_game_directory(app: AppHandle) -> Result<String, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let directory = root.join(".minecraft");

    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;

    Ok(directory.to_string_lossy().to_string())
}

#[tauri::command]
pub fn load_mod_folders(app: AppHandle) -> Result<String, String> {
    let path = mod_folders_file(&app)?;
    if !path.exists() {
        return Ok("{}".into());
    }
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_mod_folders(data_json: String, app: AppHandle) -> Result<(), String> {
    let path = mod_folders_file(&app)?;
    fs::write(&path, data_json).map_err(|e| e.to_string())
}

#[tauri::command] pub fn load_accounts_store(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_accounts.json") }

#[tauri::command] pub fn save_accounts_store(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_accounts.json", data_json) }

#[tauri::command] pub fn load_instance_tabs(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_instance_tabs.json") }

#[tauri::command] pub fn save_instance_tabs(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_instance_tabs.json", data_json) }

#[tauri::command] pub fn load_modpack_meta(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_instance_modpack.json") }

#[tauri::command] pub fn save_modpack_meta(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_instance_modpack.json", data_json) }

#[tauri::command] pub fn load_keybind_combos(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_keybind_combos.json") }

#[tauri::command] pub fn save_keybind_combos(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_keybind_combos.json", data_json) }

#[tauri::command] pub fn load_custom_icons(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_custom_icons.json") }

#[tauri::command] pub fn save_custom_icons(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_custom_icons.json", data_json) }

#[tauri::command] pub fn load_mod_order(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_mod_order.json") }  #[tauri::command] pub fn save_mod_order(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_mod_order.json", data_json) }
