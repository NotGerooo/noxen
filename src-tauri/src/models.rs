#![allow(unused_imports)]
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Instance {
    pub id: String,
    pub name: String,
    pub version: String,
    pub loader: String,
    #[serde(default)]
    pub java_path: Option<String>,
    #[serde(default)]
    pub icon_preset: Option<String>,
    #[serde(default)]
    pub folder_name: Option<String>,
    #[serde(default)]
    pub custom_memory_mb: Option<u32>,
    #[serde(default)]
    pub jvm_args: Option<String>,
    #[serde(default)]
    pub custom_window: bool,
    #[serde(default)]
    pub window_width: Option<u32>,
    #[serde(default)]
    pub window_height: Option<u32>,
    #[serde(default)]
    pub fullscreen: Option<bool>,
    #[serde(default)]
    pub pre_launch_hook: Option<String>,
    #[serde(default)]
    pub post_exit_hook: Option<String>,
    #[serde(default)]
    pub play_time_secs: u64,
    #[serde(default)]
    pub last_played_at: Option<u64>,
}

#[derive(Serialize)]
pub struct JavaInfo {
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub details: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LauncherSettings {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_memory_mb")]
    pub memory_mb: u32,
    #[serde(default)]
    pub java_path: Option<String>,
    #[serde(default = "default_jvm_args")]
    pub jvm_args: String,
    #[serde(default = "default_concurrent_downloads")]
    pub concurrent_downloads: u32,
    #[serde(default = "default_true")]
    pub auto_manage_java: bool,
    #[serde(default = "default_win_width")]
    pub default_width: u32,
    #[serde(default = "default_win_height")]
    pub default_height: u32,
    #[serde(default)]
    pub start_fullscreen: bool,
    #[serde(default)]
    pub pre_launch_hook: String,
    #[serde(default)]
    pub post_exit_hook: String,
    #[serde(default = "default_true")]
    pub verify_integrity: bool,
    #[serde(default)]
    pub hide_username_in_logs: bool,
}

pub(crate) fn default_theme() -> String { "pure-black".into() }

pub(crate) fn default_memory_mb() -> u32 { 4096 }

pub(crate) fn default_jvm_args() -> String { "-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions".into() }

pub(crate) fn default_concurrent_downloads() -> u32 { 8 }

pub(crate) fn default_true() -> bool { true }

pub(crate) fn default_win_width() -> u32 { 1280 }

pub(crate) fn default_win_height() -> u32 { 720 }

impl Default for LauncherSettings {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            memory_mb: default_memory_mb(),
            java_path: None,
            jvm_args: default_jvm_args(),
            concurrent_downloads: default_concurrent_downloads(),
            auto_manage_java: true,
            default_width: default_win_width(),
            default_height: default_win_height(),
            start_fullscreen: false,
            pre_launch_hook: String::new(),
            post_exit_hook: String::new(),
            verify_integrity: true,
            hide_username_in_logs: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaytimeSession {
    pub instance_id: String,
    pub started_at: u64,
    pub duration_secs: u64,
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct PlaytimeData {
    #[serde(default)]
    pub daily_secs: std::collections::HashMap<String, u64>,
    #[serde(default)]
    pub sessions: Vec<PlaytimeSession>,
}

#[derive(Deserialize)]
pub struct VersionManifest {
    pub versions: Vec<ManifestVersion>,
}

#[derive(Deserialize)]
pub struct ManifestVersion {
    pub id: String,
    #[serde(rename = "type")]
    pub version_type: String,
    #[serde(rename = "releaseTime")]
    pub release_time: String,
}

#[derive(Serialize)]
pub struct MinecraftVersion {
    pub id: String,
    pub version_type: String,
    pub release_time: String,
}

#[derive(Serialize)]
pub struct ModrinthProject {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub categories: Vec<String>,
    pub downloads: u64,
    pub icon_url: Option<String>,
    pub gallery: Vec<String>,
    pub featured_gallery: Option<String>,
    pub author: String,
    pub author_avatar: Option<String>,
}

#[derive(Serialize)]
pub struct ModrinthSearchResponse {
    pub hits: Vec<ModrinthProject>,
    pub total_hits: u64,
}

#[derive(Serialize)]
pub struct ModrinthVersionInfo {
    pub id: String,
    pub version_number: String,
    pub version_type: String,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub downloads: u64,
    pub date_published: String,
    pub primary_filename: Option<String>,
    pub sha1: Option<String>,
    pub file_fingerprint: Option<u64>,
}

#[derive(Serialize)]
pub struct ModpackInstallResult {
    pub instance: Instance,
    pub installed_files: Vec<String>,
    pub message: String,
}

#[derive(Serialize)]
pub struct WorldInfo {
    pub name: String,
    pub icon_data_url: Option<String>,
    pub modified_secs: u64,
    pub size_bytes: u64,
}

#[derive(Serialize)]
pub struct ScreenshotInfo {
    pub name: String,
    pub path: String,
    pub modified_secs: u64,
}

#[derive(Serialize)]
pub struct FileEntryInfo {
    pub name: String,
    pub is_dir: bool,
    pub size_bytes: u64,
    pub modified_secs: u64,
}

#[derive(Serialize)]
pub struct DiskModInfo {
    pub file_name: String,
    pub content_type: String,
    pub enabled: bool,
    pub sha1: Option<String>,
    pub mod_id: Option<String>,
    pub provides_ids: Vec<String>,
    pub depends_on_ids: Vec<String>,
    pub is_library_mod: bool,
}

pub(crate) const NOXEN_SKIN_AGENT_JAR: &[u8] = include_bytes!("../resources/noxen-skin-agent.jar");

pub(crate) const NOXEN_ASM_JAR: &[u8] = include_bytes!("../resources/noxen-asm.jar");

pub(crate) const NOXEN_BRIDGE_JAR: &[u8] = include_bytes!("../resources/noxen-bridge.jar");

#[derive(Serialize)]
pub struct FetchedPlayerSkin {
    pub skin_data_url: String,
    pub cape_data_url: Option<String>,
    pub slim: bool,
}

#[derive(Serialize)]
pub struct CurseForgeProjectDetails {
    pub description_html: String,
    pub gallery: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CurseForgeCategory {
    pub id: u32,
    pub name: String,
    pub slug: String,
    pub icon_url: Option<String>,
}

#[derive(Serialize)]
pub struct ImportInspection {
    pub path: String,
    pub is_dir: bool,
    pub format: String,
    pub format_label: String,
    pub suggested_name: String,
    pub mc_version: String,
    pub loader: String,
    pub mods_count: usize,
    pub has_saves: bool,
    pub icon_preset: Option<String>,
    pub custom_icon_data_url: Option<String>,
    pub needs_version_confirm: bool,
}

#[derive(Serialize, Clone)]
pub struct ImportFailedItem {
    pub name: String,
    pub path: String,
    pub reason: String,
}

#[derive(Serialize, Clone)]
pub struct ImportManualItem {
    pub name: String,
    pub file_name: String,
    pub url: String,
}

#[derive(Serialize)]
pub struct ImportedInstanceResult {
    pub instance: Instance,
    pub installed_files: Vec<String>,
    pub content_metadata: Option<serde_json::Value>,
    pub modpack_meta: Option<serde_json::Value>,
    pub custom_icon_data_url: Option<String>,
    pub message: String,
    pub failed_files: Vec<ImportFailedItem>,
    pub manual_downloads: Vec<ImportManualItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeybindEntry {
    pub key_id: String,
    pub code: String,
    #[serde(default)]
    pub modifier: Option<String>,
}

#[derive(Serialize)]
pub struct InstanceKeybindsPayload {
    pub options_exists: bool,
    pub entries: Vec<KeybindEntry>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledDepNotice {
    pub name: String,
    pub icon_url: Option<String>,
    pub file_name: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModInstalledNotice {
    pub mod_name: String,
    pub mod_icon: Option<String>,
    pub instance_name: String,
    pub source: String,
    pub dependencies: Vec<InstalledDepNotice>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub release_name: String,
    pub notes: String,
    pub download_url: String,
    pub asset_name: String,
    pub asset_size_mb: f64,
    pub is_direct_binary: bool,
    pub sha256_url: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateProgress {
    pub stage: String,
    pub percent: u8,
    pub downloaded_mb: f64,
    pub total_mb: f64,
}
