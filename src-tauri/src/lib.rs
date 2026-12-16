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
    #[serde(default)]
    folder_name: Option<String>,
    #[serde(default)]
    custom_memory_mb: Option<u32>,
    #[serde(default)]
    jvm_args: Option<String>,
    #[serde(default)]
    custom_window: bool,
    #[serde(default)]
    window_width: Option<u32>,
    #[serde(default)]
    window_height: Option<u32>,
    #[serde(default)]
    fullscreen: Option<bool>,
    #[serde(default)]
    pre_launch_hook: Option<String>,
    #[serde(default)]
    post_exit_hook: Option<String>,
    #[serde(default)]
    play_time_secs: u64,
    #[serde(default)]
    last_played_at: Option<u64>,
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
    #[serde(default = "default_jvm_args")]
    jvm_args: String,
    #[serde(default = "default_concurrent_downloads")]
    concurrent_downloads: u32,
    #[serde(default = "default_true")]
    auto_manage_java: bool,
    #[serde(default = "default_win_width")]
    default_width: u32,
    #[serde(default = "default_win_height")]
    default_height: u32,
    #[serde(default)]
    start_fullscreen: bool,
    #[serde(default)]
    pre_launch_hook: String,
    #[serde(default)]
    post_exit_hook: String,
    #[serde(default = "default_true")]
    verify_integrity: bool,
    #[serde(default)]
    hide_username_in_logs: bool,
}

fn default_theme() -> String { "pure-black".into() }
fn default_memory_mb() -> u32 { 4096 }
fn default_jvm_args() -> String { "-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions".into() }
fn default_concurrent_downloads() -> u32 { 8 }
fn default_true() -> bool { true }
fn default_win_width() -> u32 { 1280 }
fn default_win_height() -> u32 { 720 }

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

fn launcher_settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    Ok(root.join("launcher-settings.json"))
}

#[tauri::command]
fn load_launcher_settings(app: AppHandle) -> Result<LauncherSettings, String> {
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
fn save_launcher_settings(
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

fn extract_mc_ver_hint(s: &str) -> Option<String> {
    for tok in s.split(|c: char| !c.is_ascii_alphanumeric() && c != '.') {
        let parts: Vec<&str> = tok.split('.').collect();
        if (parts.len() == 2 || parts.len() == 3)
            && parts.iter().all(|p| !p.is_empty() && p.chars().all(|ch| ch.is_ascii_digit()))
        {
            if let Ok(major) = parts[0].parse::<u32>() {
                if major == 1 || major >= 26 {
                    return Some(tok.to_string());
                }
            }
        }
    }
    None
}

fn detect_loader_from_mods_dir(mods_dir: &Path) -> (Option<String>, Option<String>) {
    let Ok(entries) = fs::read_dir(mods_dir) else { return (None, None); };
    let mut loader: Option<String> = None;
    let mut mc_ver: Option<String> = None;
    for entry in entries.flatten().take(12) {
        let path = entry.path();
        if !path.is_file() { continue; }
        let fname = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if !fname.ends_with(".jar") { continue; }
        let Ok(f) = fs::File::open(&path) else { continue; };
        let Ok(mut jar) = zip::ZipArchive::new(f) else { continue; };
        if let Ok(mut fm) = jar.by_name("fabric.mod.json") {
            loader.get_or_insert_with(|| "Fabric".into());
            let mut raw = Vec::new();
            if std::io::Read::read_to_end(&mut fm, &mut raw).is_ok() {
                if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&raw) {
                    if let Some(mc) = v["depends"]["minecraft"].as_str().and_then(extract_mc_ver_hint) {
                        mc_ver.get_or_insert(mc);
                    }
                }
            }
        } else if jar.by_name("quilt.mod.json").is_ok() {
            loader.get_or_insert_with(|| "Quilt".into());
        } else if jar.by_name("META-INF/neoforge.mods.toml").is_ok() {
            loader.get_or_insert_with(|| "NeoForge".into());
        } else if jar.by_name("META-INF/mods.toml").is_ok() {
            loader.get_or_insert_with(|| "Forge".into());
        }
        if loader.is_some() && mc_ver.is_some() { break; }
    }
    (loader, mc_ver)
}

fn detect_folder_instance_meta(dir: &Path) -> (String, String, String, Option<String>) {
    let dir_name = dir.file_name().and_then(|s| s.to_str()).unwrap_or("Instancia").to_string();
    let noxen_meta = dir.join("noxen.instance.json");
    if noxen_meta.exists() {
        if let Ok(raw) = fs::read(&noxen_meta) {
            if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&raw) {
                let name = v["name"].as_str().unwrap_or(&dir_name).trim().to_string();
                let ver = v["version"].as_str().unwrap_or("1.21.4").to_string();
                let ld = v["loader"].as_str().unwrap_or("Vanilla").to_string();
                let preset = v["icon_preset"].as_str().map(String::from);
                return (if name.is_empty() { dir_name } else { name }, ver, ld, preset);
            }
        }
    }

    let mmc_pack = dir.join("mmc-pack.json");
    if mmc_pack.exists() {
        if let Ok(raw) = fs::read(&mmc_pack) {
            let (ver, ld) = parse_mmc_pack_json(&raw).unwrap_or(("1.21.4".into(), "Vanilla".into()));
            let cfg_name = fs::read(dir.join("instance.cfg")).ok().and_then(|b| parse_instance_cfg_name(&b));
            return (cfg_name.unwrap_or(dir_name), ver, ld, Some("lectern".into()));
        }
    }

    let mc_root = if dir.join(".minecraft").is_dir() && !dir.join("mods").is_dir() {
        dir.join(".minecraft")
    } else if dir.join("minecraft").is_dir() && !dir.join("mods").is_dir() {
        dir.join("minecraft")
    } else {
        dir.to_path_buf()
    };

    let mut loader: Option<String> = None;
    let mut mc_ver: Option<String> = None;

    if let Ok(entries) = fs::read_dir(mc_root.join(".fabric").join("remappedJars")) {
        for e in entries.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if n.starts_with("minecraft-") {
                loader = Some("Fabric".into());
                mc_ver = extract_mc_ver_hint(&n);
                if mc_ver.is_some() { break; }
            }
        }
    }

    if loader.is_none() || mc_ver.is_none() {
        let (mod_ld, mod_ver) = detect_loader_from_mods_dir(&mc_root.join("mods"));
        if loader.is_none() { loader = mod_ld; }
        if mc_ver.is_none() { mc_ver = mod_ver; }
    }

    if mc_ver.is_none() {
        if let Ok(log_txt) = fs::read_to_string(mc_root.join("logs").join("latest.log")) {
            for line in log_txt.lines().take(35) {
                if line.contains("Loading Minecraft") || line.contains("Minecraft Version") {
                    if let Some(v) = extract_mc_ver_hint(line) {
                        mc_ver = Some(v);
                        break;
                    }
                }
            }
        }
    }

    (
        dir_name,
        mc_ver.unwrap_or_else(|| "1.21.4".into()),
        loader.unwrap_or_else(|| "Vanilla".into()),
        Some("lectern".into()),
    )
}

#[tauri::command]
fn load_instances(app: AppHandle) -> Result<Vec<Instance>, String> {
    let path = instances_file(&app)?;
    let mut list: Vec<Instance> = if !path.exists() {
        let defaults: Vec<Instance> = Vec::new();
        let json = serde_json::to_string_pretty(&defaults).map_err(|e| e.to_string())?;
        fs::write(&path, json).map_err(|e| e.to_string())?;
        defaults
    } else {
        let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        serde_json::from_str(&content).map_err(|e| e.to_string())?
    };

    if let Ok(root) = app.path().app_data_dir() {
        let minecraft = root.join(".minecraft");
        let instances_root = minecraft.join("instances");
        let mut migrated = false;
        for inst in list.iter_mut() {
            if inst.id == "default" { continue; }
            if inst.folder_name.is_none() {
                let legacy_dir = instances_root.join(&inst.id);
                let new_folder = unique_folder_name(
                    &minecraft,
                    &inst.name,
                    if legacy_dir.exists() { Some(&legacy_dir) } else { None }
                );
                let new_dir = instances_root.join(&new_folder);
                if legacy_dir.exists() && legacy_dir != new_dir {
                    let _ = fs::create_dir_all(&instances_root);
                    if fs::rename(&legacy_dir, &new_dir).is_ok() {
                        inst.folder_name = Some(new_folder);
                        migrated = true;
                    }
                } else {
                    inst.folder_name = Some(new_folder);
                    migrated = true;
                }
            }
        }
        if migrated {
            if let Ok(json) = serde_json::to_string_pretty(&list) {
                let _ = fs::write(&path, json);
            }
        }
    }

    if let Ok(root) = app.path().app_data_dir() {
        let instances_root = root.join(".minecraft").join("instances");
        if instances_root.is_dir() {
            let mut changed = false;
            if let Ok(entries) = fs::read_dir(&instances_root) {
                for entry in entries.flatten() {
                    let p = entry.path();
                    if !p.is_dir() { continue; }
                    let dir_name = entry.file_name().to_string_lossy().to_string();
                    if dir_name.starts_with('.') || dir_name.ends_with(".__renametmp") || p.join(".noxen-installing").exists() {
                        continue;
                    }
                    if (dir_name.starts_with("mp-") || dir_name.starts_with("cf-")) && !p.join("noxen.instance.json").exists() {
                        continue;
                    }

                    let already_tracked = list.iter().any(|inst| {
                        inst.id.eq_ignore_ascii_case(&dir_name)
                            || inst.folder_name.as_deref().map(|f| f.eq_ignore_ascii_case(&dir_name)).unwrap_or(false)
                            || sanitize_folder_name(&inst.name).eq_ignore_ascii_case(&dir_name)
                    });
                    if already_tracked { continue; }

                    let (d_name, d_ver, d_loader, d_preset) = detect_folder_instance_meta(&p);
                    let slug: String = dir_name
                        .chars()
                        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
                        .collect();
                    let base_id = format!("dir-{}", if slug.is_empty() { "inst" } else { &slug });
                    let mut new_id = base_id.clone();
                    let mut k = 2usize;
                    while list.iter().any(|i| i.id == new_id) {
                        new_id = format!("{}_{}", base_id, k);
                        k += 1;
                    }

                    list.push(Instance {
                        id: new_id,
                        name: d_name,
                        version: d_ver,
                        loader: d_loader,
                        java_path: None,
                        icon_preset: d_preset,
                        folder_name: Some(dir_name),
        custom_memory_mb: None,
        jvm_args: None,
        custom_window: false,
        window_width: None,
        window_height: None,
        fullscreen: None,
        pre_launch_hook: None,
        post_exit_hook: None,
                        play_time_secs: 0,
                        last_played_at: None,
                    });
                    changed = true;
                }
            }
            let before_clean = list.len();
            list.retain(|inst| {
                let is_ghost = (inst.id.starts_with("dir-mp-") || inst.id.starts_with("dir-cf-"))
                    && (inst.name.starts_with("mp-") || inst.name.starts_with("cf-"));
                if !is_ghost { return true; }
                let dir = inst.folder_name.as_deref()
                    .map(|f| instances_root.join(sanitize_folder_name(f)))
                    .unwrap_or_else(|| instances_root.join(&inst.id));
                let has_mods = dir.join("mods").is_dir() && fs::read_dir(dir.join("mods")).map(|mut d| d.next().is_some()).unwrap_or(false);
                let has_meta = dir.join("noxen.instance.json").is_file();
                if !has_mods && !has_meta {
                    if dir.is_dir() { let _ = fs::remove_dir_all(&dir); }
                    return false;
                }
                true
            });
            if list.len() != before_clean { changed = true; }
            let mut seen_folders: std::collections::HashSet<String> = std::collections::HashSet::new();
            for inst in &list {
                if !inst.id.starts_with("dir-") {
                    if let Some(ref f) = inst.folder_name {
                        seen_folders.insert(f.to_ascii_lowercase());
                    } else if inst.id != "default" {
                        seen_folders.insert(sanitize_folder_name(&inst.name).to_ascii_lowercase());
                    }
                }
            }
            let before_dedup = list.len();
            list.retain(|inst| {
                if inst.id.starts_with("dir-") {
                    let f = inst.folder_name.as_deref()
                        .map(|s| s.to_ascii_lowercase())
                        .unwrap_or_else(|| sanitize_folder_name(&inst.name).to_ascii_lowercase());
                    if seen_folders.contains(&f) { return false; }
                    seen_folders.insert(f);
                }
                true
            });
            if list.len() != before_dedup { changed = true; }
            if changed {
                if let Ok(json) = serde_json::to_string_pretty(&list) {
                    let _ = fs::write(&path, json);
                }
            }
        }
    }

    Ok(list)
}

#[tauri::command]
fn save_instances(
    app: AppHandle,
    mut instances: Vec<Instance>,
) -> Result<(), String> {
    let path = instances_file(&app)?;
    if path.exists() {
        if let Ok(content) = fs::read_to_string(&path) {
            if let Ok(existing) = serde_json::from_str::<Vec<Instance>>(&content) {
                let mut disk_map: std::collections::HashMap<String, (u64, Option<u64>)> = std::collections::HashMap::new();
                for item in existing {
                    disk_map.insert(item.id, (item.play_time_secs, item.last_played_at));
                }
                for inst in instances.iter_mut() {
                    if let Some((disk_secs, disk_last)) = disk_map.get(&inst.id) {
                        if *disk_secs > inst.play_time_secs {
                            inst.play_time_secs = *disk_secs;
                        }
                        inst.last_played_at = match (inst.last_played_at, *disk_last) {
                            (Some(a), Some(b)) => Some(a.max(b)),
                            (Some(a), None) => Some(a),
                            (None, Some(b)) => Some(b),
                            (None, None) => None,
                        };
                    }
                }
            }
        }
    }

    let json = serde_json::to_string_pretty(&instances)
        .map_err(|e| e.to_string())?;

    fs::write(path, json).map_err(|e| e.to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PlaytimeSession {
    instance_id: String,
    started_at: u64,
    duration_secs: u64,
    date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct PlaytimeData {
    #[serde(default)]
    daily_secs: std::collections::HashMap<String, u64>,
    #[serde(default)]
    sessions: Vec<PlaytimeSession>,
}

fn unix_now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn local_date_string() -> String {
    #[cfg(target_os = "windows")]
    {
        #[repr(C)]
        struct SystemTimeWin {
            w_year: u16,
            w_month: u16,
            w_day_of_week: u16,
            w_day: u16,
            w_hour: u16,
            w_minute: u16,
            w_second: u16,
            w_milliseconds: u16,
        }
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GetLocalTime(lp_system_time: *mut SystemTimeWin);
        }
        let mut st = SystemTimeWin {
            w_year: 0, w_month: 0, w_day_of_week: 0, w_day: 0,
            w_hour: 0, w_minute: 0, w_second: 0, w_milliseconds: 0,
        };
        unsafe { GetLocalTime(&mut st); }
        return format!("{:04}-{:02}-{:02}", st.w_year, st.w_month, st.w_day);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let days = (unix_now_secs() / 86400) as i64;
        let z = days + 719468;
        let era = if z >= 0 { z } else { z - 146096 } / 146097;
        let doe = (z - era * 146097) as u64;
        let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
        let y = (yoe as i64) + era * 400;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let d = doy - (153 * mp + 2) / 5 + 1;
        let m = if mp < 10 { mp + 3 } else { mp - 9 };
        let year = y + if m <= 2 { 1 } else { 0 };
        format!("{:04}-{:02}-{:02}", year, m, d)
    }
}

fn mod_folders_file(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let dir = root.join(".minecraft");
    let _ = fs::create_dir_all(&dir);
    Ok(dir.join("noxen_mod_folders.json"))
}

#[tauri::command]
fn load_mod_folders(app: AppHandle) -> Result<String, String> {
    let path = mod_folders_file(&app)?;
    if !path.exists() {
        return Ok("{}".into());
    }
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_mod_folders(data_json: String, app: AppHandle) -> Result<(), String> {
    let path = mod_folders_file(&app)?;
    fs::write(&path, data_json).map_err(|e| e.to_string())
}

fn noxen_json_file(app: &AppHandle, filename: &str) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let dir = root.join(".minecraft");
    let _ = fs::create_dir_all(&dir);
    Ok(dir.join(filename))
}
fn read_noxen_json_store(app: &AppHandle, filename: &str) -> Result<String, String> {
    let path = noxen_json_file(app, filename)?;
    if !path.exists() { return Ok(String::new()); }
    fs::read_to_string(&path).map_err(|e| e.to_string())
}
fn write_noxen_json_store(app: &AppHandle, filename: &str, data_json: String) -> Result<(), String> {
    let path = noxen_json_file(app, filename)?;
    fs::write(&path, data_json).map_err(|e| e.to_string())
}
#[tauri::command] fn load_accounts_store(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_accounts.json") }
#[tauri::command] fn save_accounts_store(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_accounts.json", data_json) }
#[tauri::command] fn load_instance_tabs(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_instance_tabs.json") }
#[tauri::command] fn save_instance_tabs(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_instance_tabs.json", data_json) }
#[tauri::command] fn load_modpack_meta(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_instance_modpack.json") }
#[tauri::command] fn save_modpack_meta(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_instance_modpack.json", data_json) }
#[tauri::command] fn load_keybind_combos(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_keybind_combos.json") }
#[tauri::command] fn save_keybind_combos(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_keybind_combos.json", data_json) }
#[tauri::command] fn load_custom_icons(app: AppHandle) -> Result<String, String> { read_noxen_json_store(&app, "noxen_custom_icons.json") }
#[tauri::command] fn save_custom_icons(data_json: String, app: AppHandle) -> Result<(), String> { write_noxen_json_store(&app, "noxen_custom_icons.json", data_json) }

fn playtime_file(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let dir = root.join(".minecraft");
    let _ = fs::create_dir_all(&dir);
    Ok(dir.join("noxen_playtime.json"))
}

#[tauri::command]
fn get_playtime_stats(app: AppHandle) -> Result<PlaytimeData, String> {
    let path = playtime_file(&app)?;
    if !path.exists() {
        return Ok(PlaytimeData::default());
    }
    let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    Ok(serde_json::from_str::<PlaytimeData>(&raw).unwrap_or_default())
}

fn flush_instance_playtime(app: &AppHandle, instance_id: &str, add_secs: u64) {
    let now_ts = unix_now_secs();
    if let Ok(mut list) = load_instances(app.clone()) {
        let mut changed = false;
        for inst in list.iter_mut() {
            if inst.id == instance_id {
                if add_secs > 0 {
                    inst.play_time_secs = inst.play_time_secs.saturating_add(add_secs);
                }
                inst.last_played_at = Some(now_ts);
                changed = true;
                break;
            }
        }
        if changed {
            let _ = save_instances(app.clone(), list);
        }
    }
}

fn record_playtime_session_only(app: &AppHandle, instance_id: &str, started_at: u64, duration_secs: u64) {
    if duration_secs == 0 {
        return;
    }
    if let Ok(pt_path) = playtime_file(app) {
        let mut data = fs::read_to_string(&pt_path)
            .ok()
            .and_then(|s| serde_json::from_str::<PlaytimeData>(&s).ok())
            .unwrap_or_default();
        let today = local_date_string();
        let entry = data.daily_secs.entry(today.clone()).or_insert(0);
        *entry = entry.saturating_add(duration_secs);
        data.sessions.push(PlaytimeSession {
            instance_id: instance_id.to_string(),
            started_at,
            duration_secs,
            date: today,
        });
        if data.sessions.len() > 500 {
            let excess = data.sessions.len() - 500;
            data.sessions.drain(0..excess);
        }
        if let Ok(json) = serde_json::to_string_pretty(&data) {
            let _ = fs::write(pt_path, json);
        }
    }
}

#[allow(dead_code)]
fn record_instance_playtime(app: &AppHandle, instance_id: &str, started_at: u64, duration_secs: u64) {
    if duration_secs == 0 {
        return;
    }
    let now_ts = unix_now_secs();
    if let Ok(mut list) = load_instances(app.clone()) {
        let mut changed = false;
        for inst in list.iter_mut() {
            if inst.id == instance_id {
                inst.play_time_secs = inst.play_time_secs.saturating_add(duration_secs);
                inst.last_played_at = Some(now_ts);
                changed = true;
                break;
            }
        }
        if changed {
            let _ = save_instances(app.clone(), list);
        }
    }
    if let Ok(pt_path) = playtime_file(app) {
        let mut data = fs::read_to_string(&pt_path)
            .ok()
            .and_then(|s| serde_json::from_str::<PlaytimeData>(&s).ok())
            .unwrap_or_default();
        let today = local_date_string();
        let entry = data.daily_secs.entry(today.clone()).or_insert(0);
        *entry = entry.saturating_add(duration_secs);
        data.sessions.push(PlaytimeSession {
            instance_id: instance_id.to_string(),
            started_at,
            duration_secs,
            date: today,
        });
        if data.sessions.len() > 500 {
            let excess = data.sessions.len() - 500;
            data.sessions.drain(0..excess);
        }
        if let Ok(json) = serde_json::to_string_pretty(&data) {
            let _ = fs::write(pt_path, json);
        }
    }
}

#[cfg(target_os = "windows")]
fn is_minecraft_window_ready(target_pid: u32) -> bool {
    use std::ffi::c_void;
    #[repr(C)]
    struct WindowSearch {
        target_pid: u32,
        found: bool,
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn EnumWindows(lp_enum_func: unsafe extern "system" fn(*mut c_void, isize) -> i32, l_param: isize) -> i32;
        fn GetWindowThreadProcessId(h_wnd: *mut c_void, lpdw_process_id: *mut u32) -> u32;
        fn IsWindowVisible(h_wnd: *mut c_void) -> i32;
        fn GetWindowTextLengthW(h_wnd: *mut c_void) -> i32;
        fn GetWindowTextW(h_wnd: *mut c_void, lp_string: *mut u16, n_max_count: i32) -> i32;
    }
    unsafe extern "system" fn enum_proc(hwnd: *mut c_void, l_param: isize) -> i32 {
        unsafe {
            if IsWindowVisible(hwnd) == 0 {
                return 1;
            }
            let state = &mut *(l_param as *mut WindowSearch);
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid != state.target_pid {
                return 1;
            }
            let len = GetWindowTextLengthW(hwnd);
            if len <= 0 {
                return 1;
            }
            let mut buf = vec![0u16; (len as usize) + 1];
            let copied = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
            if copied > 0 {
                let title = String::from_utf16_lossy(&buf[..copied as usize]).to_ascii_lowercase();
                if !title.trim().is_empty() && !title.contains("early loading") && !title.contains("fml early") {
                    state.found = true;
                    return 0;
                }
            }
            1
        }
    }
    let mut search = WindowSearch { target_pid, found: false };
    unsafe { EnumWindows(enum_proc, (&mut search as *mut WindowSearch) as isize); }
    search.found
}

#[cfg(not(target_os = "windows"))]
fn is_minecraft_window_ready(_target_pid: u32) -> bool { false }

fn has_minecraft_log_ready(game_dir: &Path, offset: &mut u64) -> bool {
    use std::io::{Read, Seek, SeekFrom};
    let log_path = game_dir.join("logs").join("latest.log");
    let Ok(mut file) = fs::File::open(&log_path) else { return false; };
    let Ok(meta) = file.metadata() else { return false; };
    let len = meta.len();
    if len < *offset {
        *offset = 0;
    }
    if len == *offset {
        return false;
    }
    if file.seek(SeekFrom::Start(*offset)).is_err() {
        return false;
    }
    let mut buf = Vec::new();
    if file.read_to_end(&mut buf).is_err() {
        return false;
    }
    *offset = len;
    let text = String::from_utf8_lossy(&buf);
    text.contains("OpenAL initialized")
        || text.contains("Sound engine started")
        || (text.contains("Created:") && text.contains("atlas"))
        || text.contains("Narrator library")
        || text.contains("Setting user:")
        || text.contains("LWJGL")
        || text.contains("Reloading ResourceManager")
}

fn sanitize_folder_name(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim_matches(|c| c == '.' || c == ' ').to_string();
    let upper = trimmed.to_ascii_uppercase();
    let reserved = matches!(
        upper.as_str(),
        "CON" | "PRN" | "AUX" | "NUL"
            | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9"
            | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9"
    );
    if trimmed.is_empty() || reserved { "Instancia".to_string() } else { trimmed }
}

fn unique_folder_name(minecraft: &Path, desired_name: &str, current_dir: Option<&Path>) -> String {
    let base = sanitize_folder_name(desired_name);
    let root = minecraft.join("instances");
    let mut candidate = base.clone();
    let mut n = 2usize;
    loop {
        let p = root.join(&candidate);
        let is_same = current_dir
            .map(|curr| curr == p || curr.to_string_lossy().eq_ignore_ascii_case(&p.to_string_lossy()))
            .unwrap_or(false);
        if is_same || !p.exists() {
            return candidate;
        }
        candidate = format!("{} ({})", base, n);
        n += 1;
    }
}

fn instance_game_directory(minecraft: &Path, instance_id: &str) -> Result<PathBuf, String> {
    if instance_id == "default" {
        return Ok(minecraft.to_path_buf());
    }
    if instance_id.is_empty()
        || !instance_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Identificador de instancia inválido".into());
    }
    if let Some(app_root) = minecraft.parent() {
        let inst_file = app_root.join("instances.json");
        if let Ok(content) = fs::read_to_string(&inst_file) {
            if let Ok(list) = serde_json::from_str::<Vec<Instance>>(&content) {
                if let Some(inst) = list.iter().find(|i| i.id == instance_id) {
                    let legacy_dir = minecraft.join("instances").join(instance_id);
                    if let Some(ref fname) = inst.folder_name {
                        let safe = sanitize_folder_name(fname);
                        let named_dir = minecraft.join("instances").join(&safe);
                        if named_dir.exists() || !legacy_dir.exists() {
                            if named_dir.join(".minecraft").is_dir() && !named_dir.join("mods").is_dir() {
                                return Ok(named_dir.join(".minecraft"));
                            }
                            return Ok(named_dir);
                        }
                        return Ok(legacy_dir);
                    }
                    if legacy_dir.exists() {
                        return Ok(legacy_dir);
                    }
                    let named_dir = minecraft.join("instances").join(sanitize_folder_name(&inst.name));
                    if named_dir.exists() {
                        return Ok(named_dir);
                    }
                }
            }
        }
    }
    Ok(minecraft.join("instances").join(instance_id))
}

#[tauri::command]
fn detect_java() -> JavaInfo {
    let mut where_cmd = Command::new("where.exe");
    where_cmd.arg("java");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        where_cmd.creation_flags(0x08000000);
    }
    let result = where_cmd.output();

    let output = match result {
        Ok(output) if output.status.success() => output,
        _ => {
            return JavaInfo {
                installed: false,
                path: None,
                version: None,
                details: "No se encontró Java en el PATH de Windows.".into(),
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
                details: "No se encontró una ruta válida de Java.".into(),
            };
        }
    };

    let mut ver_cmd = Command::new(&java_path);
    ver_cmd.arg("-version");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        ver_cmd.creation_flags(0x08000000);
    }
    let version_result = ver_cmd.output();

    match version_result {
        Ok(output) => {
            let details = String::from_utf8_lossy(&output.stderr).to_string();
            let first_line = details.lines().next().unwrap_or("Versión desconocida");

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
        return Err("No se encontró el ejecutable Java en esa ruta.".into());
    }

    let mut val_cmd = Command::new(&java_path);
    val_cmd.arg("-version");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        val_cmd.creation_flags(0x08000000);
    }
    let output = val_cmd
        .output()
        .map_err(|e| format!("No se pudo ejecutar Java: {}", e))?;

    let details = String::from_utf8_lossy(&output.stderr).to_string();
    let version = details.lines().next().unwrap_or("Versión desconocida");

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
async fn get_minecraft_versions(client: tauri::State<'_, reqwest::Client>) -> Result<Vec<MinecraftVersion>, String> {
    let url = "https://launchermeta.mojang.com/mc/game/version_manifest_v2.json";

    let manifest = client.get(url)
        .send()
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

async fn download_file(client: reqwest::Client, url: String, path: PathBuf, expected_hash: Option<String>) -> Result<(), String> {
    let mut last = String::new();
    for n in 0..4u64 {
        if n > 0 { tokio::time::sleep(std::time::Duration::from_millis(800 * n)).await; }
        match download_file_once(client.clone(), url.clone(), path.clone(), expected_hash.clone()).await {
            Ok(()) => return Ok(()),
            Err(e) => { if e.contains("404") || e.contains("403") { return Err(e); } last = e; }
        }
    }
    Err(last)
}
async fn download_file_once(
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

    let mut resp = client.get(&url).send().await.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
    let mut pn = path.as_os_str().to_owned(); pn.push(".part"); let part = PathBuf::from(pn);
    let mut f = fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut h = Sha1::new();
    while let Some(c) = resp.chunk().await.map_err(|e| e.to_string())? { std::io::Write::write_all(&mut f, &c).map_err(|e| e.to_string())?; h.update(&c); }
    drop(f);
    let got = format!("{:x}", h.finalize());

    if let Some(expected) = &expected_hash {
        let actual = got;
        if !actual.eq_ignore_ascii_case(expected) {
            let _ = fs::remove_file(&part); return Err(format!("SHA-1 fallido: {}", path.display()));
        }
    }

    fs::rename(&part, &path).map_err(|e| e.to_string())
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

    let concurrency = load_launcher_settings(app.clone()).map(|s| s.concurrent_downloads.clamp(1, 24) as usize).unwrap_or(8);
    for _ in 0..concurrency {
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
    let client = app.state::<reqwest::Client>().inner().clone();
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
        .ok_or("Versión no encontrada")?;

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

    let _ = app.emit("install-progress", "Preparando librerías...");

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

    download_batch(&client, &app, library_files, "Librerías").await?;

    let _ = app.emit("install-progress", "Preparando recursos...");

    let asset_index = &metadata["assetIndex"];
    let index_id = asset_index["id"].as_str().ok_or("Índice no disponible")?;
    let index_url = asset_index["url"].as_str().ok_or("URL del índice no disponible")?;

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
            let hash = object["hash"].as_str().ok_or("Recurso inválido")?;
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

    let client = app.state::<reqwest::Client>().inner().clone();
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let installers = minecraft.join(".noxen-installers");

    fs::create_dir_all(&installers).map_err(|e| e.to_string())?;

    let base_dir = minecraft.join("versions").join(&version);
    let base_json = base_dir.join(format!("{version}.json"));
    let base_jar = base_dir.join(format!("{version}.jar"));

    if !base_json.exists() || !base_jar.exists() {
        install_vanilla(version.clone(), app.clone()).await?;
    }

    let _ = app.emit("install-progress", format!("Buscando instalador de {}...", loader));

    let (url, filename, mode) = match loader.as_str() {
        "fabric" => {
            let data: serde_json::Value = client
                .get("https://meta.fabricmc.net/v2/versions/installer")
                .send().await.map_err(|e| e.to_string())?
                .error_for_status().map_err(|e| e.to_string())?
                .json().await.map_err(|e| e.to_string())?;
            let installer = data.as_array()
                .and_then(|v| v.iter().find(|x| x["stable"].as_bool() == Some(true)).or_else(|| v.first()))
                .ok_or("No se encontró una versión del instalador Fabric")?;
            let iv = installer["version"].as_str().ok_or("Versión del instalador Fabric inválida")?;
            (
                format!("https://maven.fabricmc.net/net/fabricmc/fabric-installer/{iv}/fabric-installer-{iv}.jar"),
                "fabric-installer.jar".to_string(),
                "fabric"
            )
        }
        "quilt" => {
            let data: serde_json::Value = client
                .get("https://meta.quiltmc.org/v3/versions/installer")
                .send().await.map_err(|e| e.to_string())?
                .error_for_status().map_err(|e| e.to_string())?
                .json().await.map_err(|e| e.to_string())?;
            let installer = data.as_array()
                .and_then(|v| v.first())
                .ok_or("No se encontró una versión del instalador Quilt")?;
            let iv = installer["version"].as_str().ok_or("Versión del instalador Quilt inválida")?;
            (
                format!("https://maven.quiltmc.org/repository/release/org/quiltmc/quilt-installer/{iv}/quilt-installer-{iv}.jar"),
                "quilt-installer.jar".to_string(),
                "quilt"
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
                .ok_or("Forge todavía no ofrece un instalador compatible con esta versión de Minecraft")?;
            let full = format!("{version}-{build}");
            (
                format!("https://maven.minecraftforge.net/net/minecraftforge/forge/{full}/forge-{full}-installer.jar"),
                format!("forge-{full}-installer.jar"),
                "forge"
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
                .ok_or("No se encontró una versión NeoForge compatible")?;
            (
                format!("https://maven.neoforged.net/releases/net/neoforged/neoforge/{neo_version}/neoforge-{neo_version}-installer.jar"),
                format!("neoforge-{neo_version}-installer.jar"),
                "neoforge"
            )
        }
        _ => return Err(format!("Cargador desconocido: {loader}"))
    };

    // Forge/NeoForge requieren launcher_profiles.json en .minecraft para aceptar --installClient
    let lp_path = minecraft.join("launcher_profiles.json");
    if !lp_path.exists() {
        let lp_json = serde_json::json!({
            "profiles": {},
            "selectedProfile": "",
            "clientToken": "noxen-launcher",
            "launcherVersion": { "name": "2.1.0", "format": 21, "profilesFormat": 2 }
        });
        let _ = fs::write(&lp_path, serde_json::to_vec_pretty(&lp_json).unwrap_or_default());
    }

    let installer_path = installers.join(filename);
    let _ = app.emit("install-progress", format!("Descargando instalador oficial de {loader}..."));
    download_file(client.clone(), url, installer_path.clone(), None).await?;

    let _ = app.emit("install-progress", format!("Instalando {loader} (esto puede tardar un momento)..."));
    let java = ensure_java_for_mc(&client, &app, &minecraft, &version).await?;

    let mut command = std::process::Command::new(java);
    command.arg("-jar").arg(&installer_path);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }

    if mode == "fabric" {
        command.arg("client").arg("-dir").arg(&minecraft).arg("-mcversion").arg(&version).arg("-noprofile");
    } else if mode == "quilt" {
        command.arg("install").arg("client").arg(&version).arg(format!("--install-dir={}", minecraft.to_string_lossy())).arg("--no-profile");
    } else {
        command.arg("--installClient").arg(&minecraft);
    }

    let output = tokio::task::spawn_blocking(move || command.output())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("No se pudo ejecutar Java para instalar {loader}: {e}"))?;

    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr);
        let details = if error.trim().is_empty() {
            String::from_utf8_lossy(&output.stdout).to_string()
        } else {
            error.to_string()
        };
        return Err(format!("Falló la instalación de {loader}: {details}"));
    }

    let _ = app.emit("install-progress", "Instalación completada");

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
        return Err(format!("Coordenada Maven inválida: {coordinate}"));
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

fn find_installed_loader_profile(minecraft: &Path, version: &str, loader: &str) -> Option<String> {
    let versions = minecraft.join("versions");
    if !versions.exists() { return None; }
    let ld = loader.to_ascii_lowercase();
    if ld == "vanilla" {
        let json = versions.join(version).join(format!("{version}.json"));
        return if json.is_file() { Some(version.to_string()) } else { None };
    }

    let neo_prefix = version.strip_prefix("1.").unwrap_or(version);
    for entry in fs::read_dir(&versions).ok()?.flatten() {
        if !entry.path().is_dir() { continue; }
        let name = entry.file_name().to_string_lossy().to_string();
        let lower = name.to_ascii_lowercase();
        let json_path = entry.path().join(format!("{name}.json"));
        if !json_path.is_file() { continue; }

        let inherits_matches = fs::read(&json_path)
            .ok()
            .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
            .and_then(|v| v["inheritsFrom"].as_str().map(|s| s == version))
            .unwrap_or(false);

        let matched = match ld.as_str() {
            "fabric" => lower.starts_with("fabric-loader-") && (inherits_matches || name.ends_with(&format!("-{version}"))),
            "quilt" => lower.starts_with("quilt-loader-") && (inherits_matches || name.ends_with(&format!("-{version}"))),
            "forge" => !lower.contains("neoforge") && lower.contains("forge") && (inherits_matches || lower.starts_with(&format!("{}-forge", version.to_ascii_lowercase()))),
            "neoforge" => lower.starts_with("neoforge-") && (inherits_matches || name.contains(neo_prefix)),
            _ => false,
        };
        if matched {
            return Some(name);
        }
    }
    None
}

#[tauri::command]
fn instance_installed(
    version: String,
    loader: String,
    app: AppHandle,
) -> Result<bool, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    Ok(find_installed_loader_profile(&minecraft, &version, &loader).is_some())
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
        return Err("Nombre inválido. Usa entre 1 y 16 letras, números o guiones bajos.".into());
    }

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_directory = instance_game_directory(&minecraft, &instance_id)?;
    let launcher_settings = load_launcher_settings(app.clone())?;
    fs::create_dir_all(&game_directory).map_err(|e| e.to_string())?;

    let profile_id = find_installed_loader_profile(&minecraft, &version, &loader)
        .ok_or("No se encontró el perfil instalado. Instálalo primero.")?;

    let profile_dir = minecraft.join("versions").join(&profile_id);
    let profile_json = profile_dir.join(format!("{profile_id}.json"));

    if !profile_json.exists() {
        return Err("No se encontró el JSON de la versión.".into());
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
        return Err("Falta Minecraft base. Instala la versión primero.".into());
    }

    let base: serde_json::Value = serde_json::from_slice(
        &fs::read(&base_json_path).map_err(|e| e.to_string())?
    ).map_err(|e| e.to_string())?;

    let client = app.state::<reqwest::Client>().inner().clone();
    let mut libraries = Vec::new();
    let mut seen_artifacts = std::collections::HashSet::new();
    let artifact_key = |lib: &serde_json::Value| -> Option<String> {
        let name = lib["name"].as_str()?;
        let clean = name.split('@').next().unwrap_or(name);
        let parts: Vec<&str> = clean.split(':').collect();
        if parts.len() >= 2 {
            let cls = parts.get(3).copied().unwrap_or("");
            let nat = if lib["natives"].is_object() { ":nat" } else { "" };
            Some(format!("{}:{}:{}{}", parts[0], parts[1], cls, nat))
        } else {
            Some(clean.to_string())
        }
    };

    if let Some(items) = profile["libraries"].as_array() {
        for item in items {
            if !library_allowed(item) { continue; }
            if let Some(k) = artifact_key(item) {
                if seen_artifacts.insert(k) {
                    libraries.push(item.clone());
                }
            } else {
                libraries.push(item.clone());
            }
        }
    }

    if let Some(items) = base["libraries"].as_array() {
        for item in items {
            if !library_allowed(item) { continue; }
            if let Some(k) = artifact_key(item) {
                if seen_artifacts.insert(k) {
                    libraries.push(item.clone());
                }
            } else {
                libraries.push(item.clone());
            }
        }
    }

    let mut classpath = Vec::new();
    let mut native_jars = Vec::new();
    let mut downloads = Vec::new();

    for library in &libraries {
        if !library_allowed(library) {
            continue;
        }

        let name = library["name"].as_str().unwrap_or("");
        let is_native_coord = name.contains(":natives-windows");
        let artifact = &library["downloads"]["artifact"];

        if artifact.is_object() {
            let relative = artifact["path"].as_str().ok_or("Ruta de librería inválida")?;
            let url = artifact["url"].as_str().ok_or("URL de librería inválida")?;
            let hash = artifact["sha1"].as_str().map(String::from);
            let file_path = minecraft.join("libraries").join(relative);
            if !url.is_empty() && (!file_path.exists() || (launcher_settings.verify_integrity && hash.is_some())) {
                downloads.push((url.to_string(), file_path.clone(), hash));
            }
            if is_native_coord {
                native_jars.push(file_path.clone());
            }
            if !library["natives"].is_object() {
                classpath.push(file_path);
            }
        } else if library["downloads"]["classifiers"].is_null() {
            let relative = maven_path(name)?;
            let base_url = library["url"].as_str().unwrap_or("https://libraries.minecraft.net/");
            let url = format!("{}{}", base_url, relative);
            let file_path = minecraft.join("libraries").join(&relative);
            if !file_path.exists() {
                downloads.push((url, file_path.clone(), None));
            }
            if is_native_coord {
                native_jars.push(file_path.clone());
            }
            if !library["natives"].is_object() {
                classpath.push(file_path);
            }
        }

        if let Some(win_tpl) = library["natives"]["windows"].as_str() {
            let win_key = win_tpl.replace("${arch}", "64");
            let classifier = &library["downloads"]["classifiers"][&win_key];
            if classifier.is_object() {
                if let (Some(rel), Some(url)) = (classifier["path"].as_str(), classifier["url"].as_str()) {
                    let hash = classifier["sha1"].as_str().map(String::from);
                    let nat_path = minecraft.join("libraries").join(rel);
                    if !url.is_empty() && (!nat_path.exists() || (launcher_settings.verify_integrity && hash.is_some())) {
                        downloads.push((url.to_string(), nat_path.clone(), hash));
                    }
                    native_jars.push(nat_path);
                }
            }
        }
    }

    let _ = app.emit("install-progress", "Comprobando dependencias...");
    download_batch(&client, &app, downloads, "Dependencias").await?;

    let natives_dir = profile_dir.join("natives");
    extract_natives(&native_jars, &natives_dir)?;

    classpath.push(base_jar);

    let classpath_string = classpath.iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(";");

    let assets_dir = minecraft.join("assets");
    let asset_index = base["assetIndex"]["id"].as_str().unwrap_or("");

    let main_class = profile["mainClass"].as_str()
        .or_else(|| base["mainClass"].as_str())
        .ok_or("No se encontró la clase principal")?;

    let mut jvm_args = Vec::new();
    collect_arguments(&base["arguments"]["jvm"], &mut jvm_args);
    collect_arguments(&profile["arguments"]["jvm"], &mut jvm_args);
    jvm_args.retain(|arg| {
        let lower = arg.to_ascii_lowercase();
        !lower.starts_with("-xmx") && !lower.starts_with("-xms")
    });

    let instances_list = load_instances(app.clone()).unwrap_or_default();
    let inst_cfg = instances_list.iter().find(|i| i.id == instance_id).cloned();

    let effective_mem = inst_cfg
        .as_ref()
        .and_then(|i| i.custom_memory_mb)
        .unwrap_or(launcher_settings.memory_mb)
        .clamp(1024, 32768);

    jvm_args.push("-Xms512M".to_string());
    jvm_args.push(format!("-Xmx{}M", effective_mem));

    let raw_jvm_flags = inst_cfg
        .as_ref()
        .and_then(|i| i.jvm_args.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(launcher_settings.jvm_args.as_str());
    for tok in split_shell_args(raw_jvm_flags) {
        if !jvm_args.contains(&tok) {
            jvm_args.push(tok);
        }
    }

    let mut game_args = Vec::new();
    collect_arguments(&base["arguments"]["game"], &mut game_args);
    collect_arguments(&profile["arguments"]["game"], &mut game_args);
    if game_args.is_empty() {
        if let Some(legacy_args) = profile["minecraftArguments"].as_str().or_else(|| base["minecraftArguments"].as_str()) {
            for a in legacy_args.split_whitespace() {
                game_args.push(a.to_string());
            }
        }
    }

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
        ("${user_type}".into(), "legacy".into()),
        ("${natives_directory}".into(), natives_dir.to_string_lossy().to_string()),
        ("${library_directory}".into(), minecraft.join("libraries").to_string_lossy().to_string()),
        ("${classpath_separator}".into(), ";".into()),
        ("${classpath}".into(), classpath_string.clone()),
        ("${launcher_name}".into(), "NOXEN".into()),
        ("${launcher_version}".into(), env!("CARGO_PKG_VERSION").into()),
    ];

    let replace = |argument: String| {
        let mut result = argument;
        for (key, value) in &replacements {
            result = result.replace(key, value);
        }
        result
    };

    if !jvm_args.iter().any(|a| a.contains("-Djava.library.path")) {
        jvm_args.push("-Djava.library.path=${natives_directory}".into());
    }
    if !jvm_args.iter().any(|a| a == "-cp" || a == "-classpath" || a.contains("${classpath}")) {
        jvm_args.push("-cp".into());
        jvm_args.push("${classpath}".into());
    }
    let mut jvm_args: Vec<String> = jvm_args.into_iter().map(replace).collect();

    let _ = ensure_csl_config(&game_directory);
    let mut use_agent = loader.eq_ignore_ascii_case("vanilla");
    if !use_agent {
        let _ = ensure_csl_mod(&game_directory, &loader, &version, &client).await;
        let has_csl = fs::read_dir(game_directory.join("mods")).ok().into_iter().flatten().flatten().any(|e| {
            let n = e.file_name().to_string_lossy().to_ascii_lowercase();
            n.contains("customskinloader") && n.ends_with(".jar")
        });
        if !has_csl { use_agent = true; }
    }
    if use_agent {
        if let Ok((agent_jar, asm_jar, bridge_jar)) = ensure_noxen_skin_agent(&minecraft) {
            let local_skin_dir = game_directory.join("CustomSkinLoader").join("LocalSkin");
            jvm_args.push(format!("-Xbootclasspath/a:{}", bridge_jar.to_string_lossy()));
            jvm_args.push(format!("-javaagent:{}", agent_jar.to_string_lossy()));
            jvm_args.push(format!("-Dnoxen.asmJar={}", asm_jar.to_string_lossy()));
            jvm_args.push(format!("-Dnoxen.skinDir={}", local_skin_dir.to_string_lossy()));
        }
    }

    let mut game_args: Vec<String> = game_args.into_iter().map(replace).collect();

    let use_custom_win = inst_cfg.as_ref().map(|i| i.custom_window).unwrap_or(false);
    let eff_fullscreen = if use_custom_win {
        inst_cfg.as_ref().and_then(|i| i.fullscreen).unwrap_or(false)
    } else {
        launcher_settings.start_fullscreen
    };
    let eff_w = if use_custom_win {
        inst_cfg.as_ref().and_then(|i| i.window_width).unwrap_or(launcher_settings.default_width)
    } else {
        launcher_settings.default_width
    }.clamp(640, 7680);
    let eff_h = if use_custom_win {
        inst_cfg.as_ref().and_then(|i| i.window_height).unwrap_or(launcher_settings.default_height)
    } else {
        launcher_settings.default_height
    }.clamp(480, 4320);

    if eff_fullscreen {
        if !game_args.iter().any(|a| a == "--fullscreen") {
            game_args.push("--fullscreen".into());
        }
    } else if !game_args.iter().any(|a| a == "--width") {
        game_args.push("--width".into());
        game_args.push(eff_w.to_string());
        game_args.push("--height".into());
        game_args.push(eff_h.to_string());
    }

    let inst_java = inst_cfg.as_ref().and_then(|i| i.java_path.as_deref()).map(str::trim).filter(|s| !s.is_empty());
    let global_java = launcher_settings.java_path.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let java = if let Some(custom_path) = inst_java.or(global_java) {
        let custom = PathBuf::from(custom_path);
        if !custom.exists() || !custom.is_file() {
            return Err("La ruta de Java configurada no existe. Corrígela en Ajustes.".into());
        }
        custom
    } else if launcher_settings.auto_manage_java {
        ensure_java_for_mc(&client, &app, &minecraft, &version).await?
    } else if let Some(detected_path) = detect_java().path {
        PathBuf::from(detected_path)
    } else {
        ensure_java_for_mc(&client, &app, &minecraft, &version).await?
    };

    let pre_hook = inst_cfg
        .as_ref()
        .and_then(|i| i.pre_launch_hook.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(launcher_settings.pre_launch_hook.trim());
    if !pre_hook.is_empty() {
        let _ = app.emit("install-progress", "Ejecutando Pre-launch hook...");
        run_hook_command(pre_hook, &game_directory)?;
    }

    let post_hook = inst_cfg
        .as_ref()
        .and_then(|i| i.post_exit_hook.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(launcher_settings.post_exit_hook.trim())
        .to_string();

    let mut command = Command::new(java);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command.args(jvm_args);
    command.arg(main_class);
    command.args(game_args);
    command.current_dir(&game_directory);

    sync_global_skin_to_instance(&minecraft, &game_directory, &username);
    let _ = app.emit("install-progress", "Iniciando Minecraft...");

    let mut log_offset = fs::metadata(game_directory.join("logs").join("latest.log"))
        .map(|m| m.len())
        .unwrap_or(0);
    let spawn_instant = std::time::Instant::now();
    let started_unix = unix_now_secs();
    let mut child = command.spawn().map_err(|e| format!("No se pudo iniciar Minecraft: {e}"))?;
    let child_pid = child.id();
    let app_handle = app.clone();
    let watched_id = instance_id.clone();
    let watched_dir = game_directory.clone();
    std::thread::spawn(move || {
        flush_instance_playtime(&app_handle, &watched_id, 0);
        let _ = app_handle.emit("playtime-updated", ());
        let mut running_emitted = false;
        let mut flushed_secs: u64 = 0;
        let exit_status = loop {
            match child.try_wait() {
                Ok(Some(s)) => break Ok(s),
                Ok(None) => {
                    if !running_emitted {
                        let win_ready = is_minecraft_window_ready(child_pid);
                        let log_ready = has_minecraft_log_ready(&watched_dir, &mut log_offset);
                        if win_ready || log_ready {
                            running_emitted = true;
                            let _ = app_handle.emit(
                                "minecraft-running",
                                serde_json::json!({ "instanceId": watched_id }),
                            );
                        }
                    }
                    let now_elapsed = spawn_instant.elapsed().as_secs();
                    if (running_emitted || now_elapsed >= 30) && now_elapsed >= flushed_secs + 30 {
                        let delta = now_elapsed.saturating_sub(flushed_secs);
                        if delta > 0 {
                            flush_instance_playtime(&app_handle, &watched_id, delta);
                            flushed_secs = now_elapsed;
                            let _ = app_handle.emit("playtime-updated", ());
                        }
                    }
                    std::thread::sleep(std::time::Duration::from_millis(350));
                }
                Err(e) => break Err(e),
            }
        };
        let elapsed_secs = spawn_instant.elapsed().as_secs();
        if !post_hook.is_empty() {
            let _ = run_hook_command(&post_hook, &watched_dir);
        }
        let (code, crashed) = match exit_status {
            Ok(s) => (s.code(), !s.success()),
            Err(_) => (None, true),
        };
        let recorded_secs = if running_emitted || elapsed_secs >= 5 || (!crashed && elapsed_secs >= 1) {
            elapsed_secs.max(1)
        } else {
            0
        };
        let remaining_secs = recorded_secs.saturating_sub(flushed_secs);
        if remaining_secs > 0 || (recorded_secs > 0 && flushed_secs == 0) {
            flush_instance_playtime(&app_handle, &watched_id, remaining_secs);
        }
        if recorded_secs > 0 {
            record_playtime_session_only(&app_handle, &watched_id, started_unix, recorded_secs);
        }
        let _ = app_handle.emit(
            "minecraft-exited",
            serde_json::json!({
                "instanceId": watched_id,
                "code": code,
                "crashed": crashed,
                "playTimeSecs": recorded_secs
            }),
        );
        if let Some(win) = tauri::Manager::get_webview_window(&app_handle, "main") {
            if !win.is_visible().unwrap_or(true) {
                show_main_window(&app_handle);
            }
        }
        if recorded_secs > 0 {
            let _ = app_handle.emit("playtime-updated", ());
        }
    });

    Ok(format!("Minecraft se está iniciando con el usuario {username}."))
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
    client: tauri::State<'_, reqwest::Client>,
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

    let response: serde_json::Value = client
        .get("https://api.modrinth.com/v2/search")
        .query(&[
            ("query", query.as_str()),
            ("facets", facets.as_str()),
            ("limit", "30"),
            ("index", index),
        ])
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let hits = response["hits"]
        .as_array()
        .ok_or("Respuesta inválida de Modrinth")?;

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
    client: tauri::State<'_, reqwest::Client>,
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

    let response: serde_json::Value = client
        .get("https://api.modrinth.com/v2/search")
        .query(&[
            ("query", query.as_str()),
            ("facets", facets_json.as_str()),
            ("limit", limit_str.as_str()),
            ("offset", offset_str.as_str()),
            ("index", index),
        ])
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let hits_arr = response["hits"]
        .as_array()
        .ok_or("Respuesta inválida de Modrinth")?;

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
    client: tauri::State<'_, reqwest::Client>,
    project_id: String,
) -> Result<Vec<ModrinthVersionInfo>, String> {
    if project_id.is_empty()
        || !project_id.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("Identificador de proyecto inválido".into());
    }

    let url = format!("https://api.modrinth.com/v2/project/{}/version", project_id);

    let response: serde_json::Value = client
        .get(&url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let entries = response.as_array()
        .ok_or("Respuesta de versiones inválida")?;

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
        return Err("Identificador de proyecto o versión inválido".into());
    }

    let instances = load_instances(app.clone())?;
    let instance = instances.iter()
        .find(|item| item.id == instance_id)
        .ok_or("No se encontró la instancia seleccionada")?;

    let ctype = content_type.as_deref().unwrap_or("mod");
    let loader = instance.loader.to_lowercase();

    if ctype == "mod" && !["fabric", "forge", "neoforge", "quilt"].contains(&loader.as_str()) {
        return Err("Esta instancia necesita Fabric, Forge, NeoForge o Quilt para instalar mods.".into());
    }

    let client = app.state::<reqwest::Client>().inner().clone();
    let url = format!("https://api.modrinth.com/v2/version/{}", version_id);

    let version_data: serde_json::Value = client
        .get(&url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    if version_data["project_id"].as_str() != Some(project_id.as_str()) {
        return Err("La versión no pertenece a este proyecto.".into());
    }

    let files = version_data["files"].as_array()
        .ok_or("La versión no tiene archivos descargables")?;

    let file = files.iter()
        .find(|f| f["primary"].as_bool() == Some(true))
        .or_else(|| files.first())
        .ok_or("No se encontró el archivo")?;

    let filename = file["filename"].as_str()
        .ok_or("Nombre de archivo inválido")?;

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
        .ok_or("URL de descarga inválida")?;

    if !download_url.starts_with("https://") {
        return Err("La URL de descarga no es segura".into());
    }

    let bytes = client.get(download_url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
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

    let installed_deps = if ctype == "mod" {
        resolve_and_install_modrinth_deps(
            &client,
            &project_id,
            &version_data,
            &loader,
            &instance.version,
            &target_directory,
        )
        .await
    } else {
        Vec::new()
    };

    let (main_name, main_icon) = fetch_modrinth_project_meta(&client, &project_id)
        .await
        .unwrap_or_else(|| (filename.to_string(), None));

    let _ = app.emit(
        "mod-installed-notify",
        ModInstalledNotice {
            mod_name: main_name,
            mod_icon: main_icon,
            instance_name: instance.name.clone(),
            source: "modrinth".into(),
            dependencies: installed_deps.clone(),
        },
    );

    if installed_deps.is_empty() {
        Ok(format!("{} instalado en {}.", filename, instance.name))
    } else {
        Ok(format!(
            "{} (+{} dependencias) instalado en {}.",
            filename,
            installed_deps.len(),
            instance.name
        ))
    }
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
        return Err("Identificador de modpack o versión inválido".into());
    }

    let client = app.state::<reqwest::Client>().inner().clone();
    let _ = app.emit("install-progress", "Consultando versión del modpack...");

    let version_data: serde_json::Value = client
        .get(&format!("https://api.modrinth.com/v2/version/{}", version_id))
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    if version_data["project_id"].as_str() != Some(project_id.as_str()) {
        return Err("La versión no pertenece a este modpack.".into());
    }

    let files = version_data["files"].as_array()
        .ok_or("El modpack no contiene archivos descargables")?;

    let file = files.iter()
        .find(|f| f["primary"].as_bool() == Some(true))
        .or_else(|| files.first())
        .ok_or("No se encontró el archivo .mrpack")?;

    let download_url = file["url"].as_str()
        .ok_or("URL de descarga inválida")?;

    if !download_url.starts_with("https://") {
        return Err("La URL de descarga no es segura".into());
    }

    let _ = app.emit("install-progress", "Descargando paquete .mrpack...");
    let bytes = client.get(download_url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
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
        .ok_or("El modpack no especifica versión de Minecraft")?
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
    let temp_directory = minecraft.join("instances").join(format!(".tmp-{}", instance_id));
    if temp_directory.exists() {
        let _ = fs::remove_dir_all(&temp_directory);
    }
    fs::create_dir_all(&temp_directory).map_err(|e| e.to_string())?;
    let game_directory = temp_directory.clone();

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

    let final_folder = unique_folder_name(&minecraft, &clean_name, None);
    let final_dir = minecraft.join("instances").join(&final_folder);
    let folder_meta = serde_json::json!({
        "format": "noxen-instance",
        "format_version": 1,
        "name": clean_name,
        "version": mc_version,
        "loader": loader,
        "icon_preset": "amethyst",
        "custom_icon_data_url": serde_json::Value::Null
    });
    if let Ok(meta_bytes) = serde_json::to_vec_pretty(&folder_meta) {
        let _ = fs::write(game_directory.join("noxen.instance.json"), meta_bytes);
    }
    let _ = fs::write(game_directory.join(".noxen-installing"), b"1");
    if let Err(e) = fs::rename(&game_directory, &final_dir) {
        let _ = fs::remove_dir_all(&game_directory);
        return Err(format!("No se pudo finalizar carpeta de instancia: {e}"));
    }

    let new_instance = Instance {
        id: instance_id,
        name: clean_name.clone(),
        version: mc_version.clone(),
        loader: loader.clone(),
        java_path: None,
        icon_preset: Some("amethyst".into()),
        folder_name: Some(final_folder.clone()),
        custom_memory_mb: None,
        jvm_args: None,
        custom_window: false,
        window_width: None,
        window_height: None,
        fullscreen: None,
        pre_launch_hook: None,
        post_exit_hook: None,
        play_time_secs: 0,
        last_played_at: None,
    };

    let mut instances = load_instances(app.clone())?;
    instances.retain(|i| i.id != new_instance.id && i.folder_name.as_deref().map(|f| !f.eq_ignore_ascii_case(&final_folder)).unwrap_or(true));
    instances.push(new_instance.clone());
    save_instances(app.clone(), instances)?;
    let _ = fs::remove_file(final_dir.join(".noxen-installing"));

    let _ = app.emit("install-progress", "Modpack instalado");
    Ok(ModpackInstallResult {
        instance: new_instance,
        installed_files,
        message: format!("Modpack {} ({} {}) instalado como nueva instancia.", clean_name, loader, mc_version),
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
    let instances = load_instances(app.clone())?;
    let target = instances.iter().find(|i| i.id == instance_id).ok_or("Instancia no encontrada")?.clone();
    let temp_name = format!("{} (actualizando {})", target.name, unix_now_secs());
    let res = if source == "curseforge" {
        install_curseforge_modpack(project_id, version_id, temp_name, api_key, app.clone()).await?
    } else {
        install_modrinth_modpack(project_id, version_id, temp_name, app.clone()).await?
    };
    match swap_modpack_into_instance(&app, &target.id, &res.instance.id, &res.instance.version, &res.instance.loader) {
        Ok(updated) => Ok(ModpackInstallResult {
            instance: updated,
            installed_files: res.installed_files,
            message: res.message,
        }),
        Err(e) => {
            let _ = delete_instance_directory(res.instance.id.clone(), app.clone());
            if let Ok(mut list) = load_instances(app.clone()) {
                list.retain(|i| i.id != res.instance.id);
                let _ = save_instances(app.clone(), list);
            }
            Err(e)
        }
    }
}

#[tauri::command]
async fn get_modrinth_author_avatar(
    client: tauri::State<'_, reqwest::Client>,
    username: String,
) -> Result<Option<String>, String> {
    if username.is_empty()
        || !username.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Ok(None);
    }

    let url = format!("https://api.modrinth.com/v2/user/{}", username);

    let response = client
        .get(&url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?;

    if response.status().as_u16() == 404 {
        return Ok(None);
    }

    let data: serde_json::Value = response
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    Ok(data["avatar_url"].as_str().map(String::from))
}

fn merge_move_dir(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(src).map_err(|e| e.to_string())?.flatten() {
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if to.exists() {
            if from.is_dir() && to.is_dir() {
                merge_move_dir(&from, &to)?;
            }
            continue;
        }
        if fs::rename(&from, &to).is_err() {
            if from.is_dir() {
                copy_dir_filtered(&from, &to, false)?;
            } else {
                fs::copy(&from, &to).map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

fn swap_modpack_into_instance(
    app: &AppHandle,
    old_id: &str,
    temp_id: &str,
    new_version: &str,
    new_loader: &str,
) -> Result<Instance, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let old_dir = instance_game_directory(&minecraft, old_id)?;
    let new_dir = instance_game_directory(&minecraft, temp_id)?;
    if old_dir == new_dir {
        return Err("La instancia temporal coincide con la original".into());
    }
    let keep = [
        "saves", "screenshots", "options.txt", "optionsof.txt", "optionsshaders.txt",
        "servers.dat", "logs", "crash-reports", "resourcepacks", "shaderpacks",
        "noxen.instance.json", "icon.png",
    ];
    if old_dir.is_dir() {
        for entry in fs::read_dir(&old_dir).map_err(|e| e.to_string())?.flatten() {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if keep.contains(&name.as_str()) {
                continue;
            }
            let p = entry.path();
            let removed = if p.is_dir() { fs::remove_dir_all(&p) } else { fs::remove_file(&p) };
            removed.map_err(|e| format!("No se pudo limpiar la instancia (Minecraft abierto?): {e}"))?;
        }
    }
    fs::create_dir_all(&old_dir).map_err(|e| e.to_string())?;
    merge_move_dir(&new_dir, &old_dir)?;
    let _ = fs::remove_dir_all(&new_dir);
    let mut list = load_instances(app.clone())?;
    list.retain(|i| i.id != temp_id);
    let idx = list.iter().position(|i| i.id == old_id).ok_or("Instancia no encontrada")?;
    list[idx].version = new_version.to_string();
    list[idx].loader = new_loader.to_string();
    let updated = list[idx].clone();
    save_instances(app.clone(), list)?;
    Ok(updated)
}

#[tauri::command]
fn get_launch_instance_arg() -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    let pos = args.iter().position(|a| a == "--instance")?;
    let id = args.get(pos + 1)?.trim().to_string();
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c)) {
        return None;
    }
    Some(id)
}

#[cfg(target_os = "windows")]
#[tauri::command]
fn create_instance_shortcut(instance_id: String, app: AppHandle) -> Result<String, String> {
    let list = load_instances(app.clone())?;
    let inst = list.iter().find(|i| i.id == instance_id).ok_or("Instancia no encontrada")?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_dir = exe.parent().ok_or("No se pudo obtener la carpeta del ejecutable")?.to_path_buf();
    let desktop = app.path().desktop_dir().map_err(|e| e.to_string())?;
    let lnk_path = desktop.join(format!("{}.lnk", sanitize_folder_name(&inst.name)));
    let mut link = mslnk::ShellLink::new(&exe).map_err(|e| e.to_string())?;
    link.set_arguments(Some(format!("--instance {}", inst.id)));
    link.set_working_dir(Some(exe_dir.to_string_lossy().to_string()));
    link.set_icon_location(Some(exe.to_string_lossy().to_string()));
    link.set_name(Some(inst.name.clone()));
    link.create_lnk(&lnk_path).map_err(|e| e.to_string())?;
    Ok(format!("Acceso directo de \"{}\" creado en el Escritorio", inst.name))
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
fn create_instance_shortcut(_instance_id: String, _app: AppHandle) -> Result<String, String> {
    Err("Solo disponible en Windows".into())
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

fn cached_sha1(path: &Path, meta: &fs::Metadata) -> Option<String> {
    use std::collections::HashMap; use std::sync::{Mutex, OnceLock};
    static C: OnceLock<Mutex<HashMap<PathBuf, (u64, u64, String)>>> = OnceLock::new();
    let mt = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    let c = C.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some((l, m, h)) = c.lock().ok()?.get(path) { if *l == meta.len() && *m == mt { return Some(h.clone()); } }
    let h = format!("{:x}", Sha1::digest(&fs::read(path).ok()?));
    c.lock().ok()?.insert(path.to_path_buf(), (meta.len(), mt, h.clone()));
    Some(h)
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
async fn list_instance_worlds(instance_id: String, app: AppHandle) -> Result<Vec<WorldInfo>, String> {
    tokio::task::spawn_blocking(move || list_instance_worlds_blocking(instance_id, app)).await.map_err(|e| e.to_string())?
}
fn list_instance_worlds_blocking(instance_id: String, app: AppHandle) -> Result<Vec<WorldInfo>, String> {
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
    path: String,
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
        if !(lower.ends_with(".png") || lower.ends_with(".jpg") || lower.ends_with(".jpeg")) { continue; }
        let modified_secs = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        items.push(ScreenshotInfo {
            name,
            path: path.to_string_lossy().to_string(),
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
        return Err("No puedes eliminar la raíz de la instancia".into());
    }
    if target.is_dir() {
        fs::remove_dir_all(&target).map_err(|e| e.to_string())?;
    } else if target.exists() {
        fs::remove_file(&target).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn read_instance_log(instance_id: String, app: AppHandle) -> Result<String, String> {
    tokio::task::spawn_blocking(move || read_instance_log_blocking(instance_id, app)).await.map_err(|e| e.to_string())?
}
fn read_instance_log_blocking(instance_id: String, app: AppHandle) -> Result<String, String> {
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
    let mut joined = lines[start..].join("\n");
    if let Ok(settings) = load_launcher_settings(app) {
        if settings.hide_username_in_logs {
            if let Ok(sys_user) = std::env::var("USERNAME") {
                if !sys_user.is_empty() {
                    joined = joined.replace(&sys_user, "<usuario>");
                }
            }
        }
    }
    Ok(joined)
}

#[derive(Serialize)]
struct DiskModInfo {
    file_name: String,
    content_type: String,
    enabled: bool,
    sha1: Option<String>,
}

#[tauri::command]
async fn sync_instance_mods(instance_id: String, app: AppHandle) -> Result<Vec<DiskModInfo>, String> {
    tokio::task::spawn_blocking(move || sync_instance_mods_blocking(instance_id, app)).await.map_err(|e| e.to_string())?
}
fn sync_instance_mods_blocking(instance_id: String, app: AppHandle) -> Result<Vec<DiskModInfo>, String> {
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
                    .and_then(|m| cached_sha1(&path, &m))
                    .filter(|h| !h.is_empty());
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

async fn ensure_csl_mod(game_dir: &Path, loader: &str, mc_version: &str, client: &reqwest::Client) -> Result<(), String> {
    if loader.eq_ignore_ascii_case("vanilla") {
        return Ok(());
    }
    let mods_dir = game_dir.join("mods");
    let _ = fs::create_dir_all(&mods_dir);

    if let Ok(entries) = fs::read_dir(&mods_dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if name.contains("customskinloader") && name.ends_with(".jar") {
                return Ok(());
            }
        }
    }

    let url = "https://api.modrinth.com/v2/project/customskinloader/version";
    if let Ok(resp) = client.get(url).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
        if let Ok(versions) = resp.json::<serde_json::Value>().await {
            if let Some(arr) = versions.as_array() {
                for v in arr {
                    let gvs = v["game_versions"].as_array();
                    let loaders = v["loaders"].as_array();
                    let matches_ver = gvs.map_or(false, |gs| gs.iter().any(|g| g.as_str() == Some(mc_version)));
                    let matches_ld = loaders.map_or(false, |ls| ls.iter().any(|l| l.as_str().map_or(false, |s| s.eq_ignore_ascii_case(loader))));

                    if matches_ver && matches_ld {
                        if let Some(files) = v["files"].as_array() {
                            if let Some(file) = files.iter().find(|f| f["primary"].as_bool() == Some(true)).or_else(|| files.first()) {
                                if let Some(dl_url) = file["url"].as_str() {
                                    if let Some(fname) = file["filename"].as_str() {
                                        if let Ok(res_dl) = client.get(dl_url).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                                            if let Ok(res_bytes) = res_dl.error_for_status() {
                                                if let Ok(bytes) = res_bytes.bytes().await {
                                                    let _ = fs::write(mods_dir.join(fname), bytes);
                                                    return Ok(());
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    Ok(())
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

async fn fetch_texture_data_url_with_client(client: &reqwest::Client, url: String) -> Result<String, String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("URL no válida".into());
    }
    let bytes = client
        .get(&url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;
    Ok(format!("data:image/png;base64,{}", encode_base64(&bytes)))
}

#[tauri::command]
async fn fetch_texture_data_url(client: tauri::State<'_, reqwest::Client>, url: String) -> Result<String, String> {
    fetch_texture_data_url_with_client(&client, url).await
}

#[derive(Serialize)]
struct FetchedPlayerSkin {
    skin_data_url: String,
    cape_data_url: Option<String>,
    slim: bool,
}

#[tauri::command]
async fn fetch_mc_player_skin(client: tauri::State<'_, reqwest::Client>, username: String) -> Result<FetchedPlayerSkin, String> {
    let clean = username.trim();
    if clean.is_empty() || !clean.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err("Nick de Minecraft inválido".into());
    }
    let profile: serde_json::Value = client
        .get(&format!("https://api.ashcon.app/mojang/v2/user/{}", clean))
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|_| "No se encontró el jugador en Mojang".to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let skin_url = profile["textures"]["skin"]["url"]
        .as_str()
        .ok_or("El jugador no tiene skin pública")?;
    let slim = profile["textures"]["slim"].as_bool().unwrap_or(false);
    let skin_data_url = fetch_texture_data_url_with_client(&client, skin_url.to_string()).await?;

    let cape_data_url = if let Some(cape_url) = profile["textures"]["cape"]["url"].as_str() {
        fetch_texture_data_url_with_client(&client, cape_url.to_string()).await.ok()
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
    let req = req.header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).header("Accept", "application/json");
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
    client: tauri::State<'_, reqwest::Client>,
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
    client: tauri::State<'_, reqwest::Client>,
    project_id: String,
    api_key: Option<String>,
) -> Result<Vec<ModrinthVersionInfo>, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID de proyecto CurseForge inválido".into());
    }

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

    let client = app.state::<reqwest::Client>().inner().clone();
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
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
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

    let installed_deps = if ctype == "mod" {
        resolve_and_install_cf_deps(
            &client,
            &api_key,
            &project_id,
            file_data,
            &instance.loader,
            &instance.version,
            &target_dir,
        )
        .await
    } else {
        Vec::new()
    };

    let (main_name, main_icon) = fetch_cf_project_meta(&client, &api_key, &project_id)
        .await
        .unwrap_or_else(|| (filename.to_string(), None));

    let _ = app.emit(
        "mod-installed-notify",
        ModInstalledNotice {
            mod_name: main_name,
            mod_icon: main_icon,
            instance_name: instance.name.clone(),
            source: "curseforge".into(),
            dependencies: installed_deps.clone(),
        },
    );

    if installed_deps.is_empty() {
        Ok(format!("{} instalado en {}.", filename, instance.name))
    } else {
        Ok(format!(
            "{} (+{} dependencias) instalado en {}.",
            filename,
            installed_deps.len(),
            instance.name
        ))
    }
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

    let client = app.state::<reqwest::Client>().inner().clone();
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
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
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
    let temp_directory = minecraft.join("instances").join(format!(".tmp-{}", instance_id));
    if temp_directory.exists() {
        let _ = fs::remove_dir_all(&temp_directory);
    }
    let game_directory = temp_directory;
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

    let final_folder = unique_folder_name(&minecraft, &clean_name, None);
    let final_dir = minecraft.join("instances").join(&final_folder);
    let folder_meta = serde_json::json!({
        "format": "noxen-instance",
        "format_version": 1,
        "name": clean_name,
        "version": mc_version,
        "loader": loader,
        "icon_preset": "gold",
        "custom_icon_data_url": serde_json::Value::Null
    });
    if let Ok(meta_bytes) = serde_json::to_vec_pretty(&folder_meta) {
        let _ = fs::write(game_directory.join("noxen.instance.json"), meta_bytes);
    }
    let _ = fs::write(game_directory.join(".noxen-installing"), b"1");
    if let Err(e) = fs::rename(&game_directory, &final_dir) {
        let _ = fs::remove_dir_all(&game_directory);
        return Err(format!("No se pudo finalizar carpeta de instancia: {e}"));
    }

    let new_instance = Instance {
        id: instance_id,
        name: clean_name.clone(),
        version: mc_version.clone(),
        loader: loader.clone(),
        java_path: None,
        icon_preset: Some("gold".into()),
        folder_name: Some(final_folder.clone()),
        custom_memory_mb: None,
        jvm_args: None,
        custom_window: false,
        window_width: None,
        window_height: None,
        fullscreen: None,
        pre_launch_hook: None,
        post_exit_hook: None,
        play_time_secs: 0,
        last_played_at: None,
    };

    let mut instances = load_instances(app.clone())?;
    instances.retain(|i| i.id != new_instance.id && i.folder_name.as_deref().map(|f| !f.eq_ignore_ascii_case(&final_folder)).unwrap_or(true));
    instances.push(new_instance.clone());
    save_instances(app.clone(), instances)?;
    let _ = fs::remove_file(final_dir.join(".noxen-installing"));

    let _ = app.emit("install-progress", "Modpack instalado");
    Ok(ModpackInstallResult {
        instance: new_instance,
        installed_files,
        message: format!("Modpack {} ({} {}) instalado desde CurseForge.", clean_name, loader, mc_version),
    })
}



#[derive(Serialize)]
struct CurseForgeProjectDetails {
    description_html: String,
    gallery: Vec<String>,
}

#[tauri::command]
async fn get_curseforge_project_details(
    client: tauri::State<'_, reqwest::Client>,
    project_id: String,
    api_key: Option<String>,
) -> Result<CurseForgeProjectDetails, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID de CurseForge inválido".into());
    }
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
    client: tauri::State<'_, reqwest::Client>,
    project_id: String,
    file_id: String,
    api_key: Option<String>,
) -> Result<String, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit())
        || file_id.is_empty() || !file_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID inválido".into());
    }
    let url = format!("{}/mods/{}/files/{}/changelog", cf_base_url(&api_key), project_id, file_id);
    let v: serde_json::Value = cf_apply_auth(client.get(&url), &api_key)
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;
    Ok(v["data"].as_str().unwrap_or("Sin notas de cambios.").to_string())
}


// === GESTIÓN DE CARPETAS, EXPORTADOR (.NOXEN) E IMPORTADOR UNIVERSAL ===

#[tauri::command]
fn get_instance_directory(instance_id: String, app: AppHandle) -> Result<String, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let dir = instance_game_directory(&minecraft, &instance_id)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn ensure_instance_directory(mut instance: Instance, app: AppHandle) -> Result<Instance, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    if instance.id != "default" {
        let folder = unique_folder_name(&minecraft, &instance.name, None);
        let dir = minecraft.join("instances").join(&folder);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        instance.folder_name = Some(folder);
    }
    let mut list = load_instances(app.clone())?;
    if !list.iter().any(|i| i.id == instance.id) {
        list.push(instance.clone());
        save_instances(app, list)?;
    }
    Ok(instance)
}

#[tauri::command]
fn rename_instance_directory(
    instance_id: String,
    new_name: String,
    app: AppHandle,
) -> Result<Instance, String> {
    let clean = new_name.trim().to_string();
    if clean.is_empty() {
        return Err("El nombre no puede estar vacío".into());
    }
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let mut list = load_instances(app.clone())?;
    let idx = list.iter().position(|i| i.id == instance_id).ok_or("Instancia no encontrada")?;

    if instance_id == "default" {
        list[idx].name = clean;
        let updated = list[idx].clone();
        save_instances(app, list)?;
        return Ok(updated);
    }

    let old_dir = instance_game_directory(&minecraft, &instance_id)?;
    let new_folder = unique_folder_name(&minecraft, &clean, if old_dir.exists() { Some(&old_dir) } else { None });
    let new_dir = minecraft.join("instances").join(&new_folder);

    if old_dir.exists() && old_dir != new_dir {
        if let Some(parent) = new_dir.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        if old_dir.to_string_lossy().eq_ignore_ascii_case(&new_dir.to_string_lossy()) {
            let tmp_dir = minecraft.join("instances").join(format!("{}.__renametmp", instance_id));
            fs::rename(&old_dir, &tmp_dir)
                .map_err(|e| format!("No se pudo renombrar la carpeta (¿Minecraft abierto?): {e}"))?;
            fs::rename(&tmp_dir, &new_dir)
                .map_err(|e| format!("No se pudo finalizar el renombrado: {e}"))?;
        } else {
            fs::rename(&old_dir, &new_dir)
                .map_err(|e| format!("No se pudo renombrar la carpeta (¿Minecraft abierto?): {e}"))?;
        }
    } else if !new_dir.exists() {
        fs::create_dir_all(&new_dir).map_err(|e| e.to_string())?;
    }

    list[idx].name = clean;
    list[idx].folder_name = Some(new_folder);
    let updated = list[idx].clone();
    save_instances(app, list)?;
    Ok(updated)
}

fn should_skip_root_dir(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "versions" | "libraries" | "assets" | "instances" | ".noxen-runtime"
            | "runtime" | "webcache2" | "logs" | "crash-reports" | ".fabric" | ".mixin.out"
    )
}

fn copy_dir_filtered(src: &Path, dst: &Path, is_root: bool) -> Result<(), String> {
    if !src.exists() {
        return Ok(());
    }
    fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    for entry in fs::read_dir(src).map_err(|e| e.to_string())?.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if is_root && should_skip_root_dir(&name) {
            continue;
        }
        let target = dst.join(&name);
        if p.is_dir() {
            copy_dir_filtered(&p, &target, false)?;
        } else if p.is_file() {
            let _ = fs::copy(&p, &target);
        }
    }
    Ok(())
}

#[tauri::command]
fn duplicate_instance_directory(
    source_id: String,
    new_id: String,
    new_name: String,
    app: AppHandle,
) -> Result<Instance, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let src_dir = instance_game_directory(&minecraft, &source_id)?;
    let list = load_instances(app.clone())?;
    let src_inst = list.iter().find(|i| i.id == source_id).ok_or("Instancia origen no encontrada")?.clone();

    let folder = unique_folder_name(&minecraft, &new_name, None);
    let dst_dir = minecraft.join("instances").join(&folder);
    fs::create_dir_all(&dst_dir).map_err(|e| e.to_string())?;
    let _ = fs::write(dst_dir.join(".noxen-installing"), b"1");
    if src_dir.exists() {
        copy_dir_filtered(&src_dir, &dst_dir, source_id == "default")?;
    }

    let cloned = Instance {
        id: new_id,
        name: new_name,
        version: src_inst.version,
        loader: src_inst.loader,
        java_path: src_inst.java_path,
        icon_preset: src_inst.icon_preset,
        folder_name: Some(folder.clone()),
        custom_memory_mb: None,
        jvm_args: None,
        custom_window: false,
        window_width: None,
        window_height: None,
        fullscreen: None,
        pre_launch_hook: None,
        post_exit_hook: None,
        play_time_secs: 0,
        last_played_at: None,
    };
    let mut updated = load_instances(app.clone())?;
    updated.retain(|i| i.id != cloned.id && i.folder_name.as_deref().map(|f| !f.eq_ignore_ascii_case(&folder)).unwrap_or(true));
    updated.push(cloned.clone());
    save_instances(app, updated)?;
    let _ = fs::remove_file(dst_dir.join(".noxen-installing"));
    Ok(cloned)
}

#[tauri::command]
fn delete_instance_directory(instance_id: String, app: AppHandle) -> Result<(), String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    if let Ok(dir) = instance_game_directory(&minecraft, &instance_id) {
        if dir != minecraft && dir.starts_with(minecraft.join("instances")) && dir.exists() {
            fs::remove_dir_all(&dir)
                .map_err(|e| format!("No se pudo eliminar la carpeta de la instancia: {e}"))?;
        }
    }
    Ok(())
}

fn run_hidden_ps(script: &str) -> Result<Option<String>, String> {
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-Command", script]);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let out = cmd.output().map_err(|e| e.to_string())?;
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    Ok(if s.is_empty() { None } else { Some(s) })
}

#[tauri::command]
async fn pick_import_file() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(|| {
        run_hidden_ps(r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$d = New-Object System.Windows.Forms.OpenFileDialog
$d.Title = 'Importar instancia o modpack'
$d.Filter = 'Compatibles (*.noxen;*.skpack;*.mrpack;*.zip)|*.noxen;*.skpack;*.mrpack;*.zip|Paquete NOXEN (*.noxen)|*.noxen|SKlauncher (*.skpack)|*.skpack|Modrinth (*.mrpack)|*.mrpack|ZIP / CurseForge / Prism (*.zip)|*.zip|Todos (*.*)|*.*'
if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.FileName) }
$owner.Dispose()
"#)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_import_folder() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(|| {
        run_hidden_ps(r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = 'Selecciona una carpeta de instancia (.minecraft, MultiMC, Prism o NOXEN)'
if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }
$owner.Dispose()
"#)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn pick_export_noxen_path(default_name: String) -> Result<Option<String>, String> {
    let safe = sanitize_folder_name(&default_name);
    tokio::task::spawn_blocking(move || {
        let escaped = safe.replace('\'', "''");
        let ps = format!(r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$d = New-Object System.Windows.Forms.SaveFileDialog
$d.Title = 'Exportar instancia en formato NOXEN'
$d.Filter = 'Paquete NOXEN (*.noxen)|*.noxen'
$d.DefaultExt = 'noxen'
$d.AddExtension = $true
$d.FileName = '{escaped}.noxen'
if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {{ [Console]::Out.Write($d.FileName) }}
$owner.Dispose()
"#);
        run_hidden_ps(&ps)
    }).await.map_err(|e| e.to_string())?
}

#[derive(Serialize)]
struct ImportInspection {
    path: String,
    is_dir: bool,
    format: String,
    format_label: String,
    suggested_name: String,
    mc_version: String,
    loader: String,
    mods_count: usize,
    has_saves: bool,
    icon_preset: Option<String>,
    custom_icon_data_url: Option<String>,
    needs_version_confirm: bool,
}

fn parse_mmc_pack_json(raw: &[u8]) -> Option<(String, String)> {
    let v: serde_json::Value = serde_json::from_slice(raw).ok()?;
    let comps = v["components"].as_array()?;
    let mut mc = String::new();
    let mut loader = "Vanilla".to_string();
    for c in comps {
        let uid = c["uid"].as_str().unwrap_or("");
        let ver = c["version"].as_str().unwrap_or("");
        if uid == "net.minecraft" && !ver.is_empty() {
            mc = ver.to_string();
        } else if uid == "net.fabricmc.fabric-loader" {
            loader = "Fabric".into();
        } else if uid == "net.neoforged" {
            loader = "NeoForge".into();
        } else if uid == "net.minecraftforge" {
            loader = "Forge".into();
        } else if uid == "org.quiltmc.quilt-loader" {
            loader = "Quilt".into();
        }
    }
    if mc.is_empty() { None } else { Some((mc, loader)) }
}

fn parse_instance_cfg_prop(raw: &[u8], key: &str) -> Option<String> {
    let text = String::from_utf8_lossy(raw);
    let prefix = format!("{}=", key);
    for line in text.lines() {
        if let Some(rest) = line.trim().strip_prefix(&prefix) {
            let n = rest.trim();
            if !n.is_empty() { return Some(n.to_string()); }
        }
    }
    None
}

fn parse_instance_cfg_name(raw: &[u8]) -> Option<String> {
    parse_instance_cfg_prop(raw, "name")
}

fn find_folder_icon_data_url(dir: &Path) -> Option<String> {
    for rel in ["icon.png", ".minecraft/icon.png", "minecraft/icon.png", "pack.png"] {
        let p = dir.join(rel);
        if p.is_file() {
            if let Ok(b) = fs::read(&p) {
                if !b.is_empty() && b.len() < 4_000_000 {
                    return Some(format!("data:image/png;base64,{}", encode_base64(&b)));
                }
            }
        }
    }
    None
}

fn find_zip_icon_data_url(archive: &mut zip::ZipArchive<fs::File>, extra_key: Option<&str>) -> Option<String> {
    let mut candidates = vec!["icon.png".to_string(), "pack.png".to_string(), "logo.png".to_string()];
    if let Some(k) = extra_key {
        candidates.insert(0, format!("{}.png", k));
    }
    for cand in candidates {
        if let Some((_, bytes)) = find_zip_entry_suffix(archive, &cand) {
            if !bytes.is_empty() && bytes.len() < 4_000_000 {
                return Some(format!("data:image/png;base64,{}", encode_base64(&bytes)));
            }
        }
    }
    None
}

fn find_zip_entry_suffix(archive: &mut zip::ZipArchive<fs::File>, suffix: &str) -> Option<(String, Vec<u8>)> {
    let mut matched: Option<String> = None;
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index(i) {
            if let Some(p) = entry.enclosed_name() {
                let norm = p.to_string_lossy().replace('\\', "/");
                if norm == suffix || norm.ends_with(&format!("/{}", suffix)) {
                    matched = Some(entry.name().to_string());
                    break;
                }
            }
        }
    }
    let name = matched?;
    let mut entry = archive.by_name(&name).ok()?;
    let mut buf = Vec::new();
    std::io::Read::read_to_end(&mut entry, &mut buf).ok()?;
    Some((name, buf))
}

fn resolve_nested_skpack(src: &Path) -> Option<PathBuf> {
    if src.is_dir() { return None; }
    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if ext != "zip" { return None; }
    let f = fs::File::open(src).ok()?;
    let mut archive = zip::ZipArchive::new(f).ok()?;
    for name in ["noxen.instance.json", "modrinth.index.json", "manifest.json", "mmc-pack.json", "skpack.json"] {
        if find_zip_entry_suffix(&mut archive, name).is_some() {
            return None;
        }
    }
    let mut nested_idx: Option<usize> = None;
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index(i) {
            if !entry.is_dir() && entry.name().to_ascii_lowercase().ends_with(".skpack") {
                nested_idx = Some(i);
                break;
            }
        }
    }
    let idx = nested_idx?;
    let mut entry = archive.by_index(idx).ok()?;
    let temp_path = std::env::temp_dir().join("noxen-nested-import.skpack");
    let mut out = fs::File::create(&temp_path).ok()?;
    std::io::copy(&mut entry, &mut out).ok()?;
    Some(temp_path)
}

fn normalize_sk_loader(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.contains("neoforge") { "NeoForge".into() }
    else if lower.contains("forge") { "Forge".into() }
    else if lower.contains("fabric") { "Fabric".into() }
    else if lower.contains("quilt") { "Quilt".into() }
    else { "Vanilla".into() }
}

#[tauri::command]
fn inspect_import_source(path: String) -> Result<ImportInspection, String> {
    let src = PathBuf::from(&path);
    if !src.exists() {
        return Err("La ruta seleccionada no existe".into());
    }
    let fallback_name = src.file_stem().and_then(|s| s.to_str()).unwrap_or("Instancia importada").to_string();

    if src.is_dir() {
        let noxen_meta = src.join("noxen.instance.json");
        if noxen_meta.exists() {
            let raw = fs::read(&noxen_meta).map_err(|e| e.to_string())?;
            let meta: serde_json::Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
            let mc_root = if src.join("files").is_dir() { src.join("files") } else { src.clone() };
            let mods_count = fs::read_dir(mc_root.join("mods")).map(|d| d.flatten().count()).unwrap_or(0);
            return Ok(ImportInspection {
                path,
                is_dir: true,
                format: "noxen".into(),
                format_label: "Instancia NOXEN".into(),
                suggested_name: meta["name"].as_str().unwrap_or(&fallback_name).to_string(),
                mc_version: meta["version"].as_str().unwrap_or("1.21.4").to_string(),
                loader: meta["loader"].as_str().unwrap_or("Vanilla").to_string(),
                mods_count,
                has_saves: mc_root.join("saves").is_dir(),
                icon_preset: meta["icon_preset"].as_str().map(String::from),
                custom_icon_data_url: meta["custom_icon_data_url"].as_str().map(String::from),
                needs_version_confirm: false,
            });
        }

        let mmc_path = src.join("mmc-pack.json");
        if mmc_path.exists() {
            let raw = fs::read(&mmc_path).map_err(|e| e.to_string())?;
            let (mc, loader) = parse_mmc_pack_json(&raw).unwrap_or(("1.21.4".into(), "Vanilla".into()));
            let cfg_name = fs::read(src.join("instance.cfg")).ok().and_then(|b| parse_instance_cfg_name(&b));
            let mc_dir = if src.join(".minecraft").is_dir() { src.join(".minecraft") } else if src.join("minecraft").is_dir() { src.join("minecraft") } else { src.clone() };
            let mods_count = fs::read_dir(mc_dir.join("mods")).map(|d| d.flatten().count()).unwrap_or(0);
            return Ok(ImportInspection {
                path,
                is_dir: true,
                format: "multimc".into(),
                format_label: "MultiMC / Prism Launcher".into(),
                suggested_name: cfg_name.unwrap_or(fallback_name),
                mc_version: mc,
                loader,
                mods_count,
                has_saves: mc_dir.join("saves").is_dir(),
                icon_preset: None,
                custom_icon_data_url: find_folder_icon_data_url(&src),
                needs_version_confirm: false,
            });
        }

        let mc_dir = if src.join(".minecraft").is_dir() { src.join(".minecraft") } else if src.join("minecraft").is_dir() { src.join("minecraft") } else { src.clone() };
        let mods_count = fs::read_dir(mc_dir.join("mods")).map(|d| d.flatten().count()).unwrap_or(0);
        let guess_loader = if mc_dir.join(".fabric").is_dir() || mods_count > 0 { "Fabric" } else { "Vanilla" };
        return Ok(ImportInspection {
            path,
            is_dir: true,
            format: "folder".into(),
            format_label: "Carpeta de Minecraft / Instancia".into(),
            suggested_name: fallback_name,
            mc_version: "1.21.4".into(),
            loader: guess_loader.into(),
            mods_count,
            has_saves: mc_dir.join("saves").is_dir(),
            icon_preset: None,
            custom_icon_data_url: find_folder_icon_data_url(&src),
            needs_version_confirm: true,
        });
    }

    let effective_src = resolve_nested_skpack(&src).unwrap_or_else(|| src.clone());
    let file = fs::File::open(&effective_src).map_err(|e| format!("No se pudo abrir el archivo: {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("El archivo no es un paquete ZIP válido (.noxen/.mrpack/.zip): {e}"))?;

    if let Some((_, raw)) = find_zip_entry_suffix(&mut archive, "noxen.instance.json") {
        let meta: serde_json::Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
        let mut mods_count = 0usize;
        let mut has_saves = false;
        for i in 0..archive.len() {
            if let Ok(e) = archive.by_index(i) {
                let n = e.name().replace('\\', "/");
                if n.contains("/mods/") && n.ends_with(".jar") { mods_count += 1; }
                if n.contains("/saves/") { has_saves = true; }
            }
        }
        return Ok(ImportInspection {
            path,
            is_dir: false,
            format: "noxen".into(),
            format_label: "Paquete NOXEN (.noxen)".into(),
            suggested_name: meta["name"].as_str().unwrap_or(&fallback_name).to_string(),
            mc_version: meta["version"].as_str().unwrap_or("1.21.4").to_string(),
            loader: meta["loader"].as_str().unwrap_or("Vanilla").to_string(),
            mods_count,
            has_saves,
            icon_preset: meta["icon_preset"].as_str().map(String::from),
            custom_icon_data_url: meta["custom_icon_data_url"].as_str().map(String::from).or_else(|| find_zip_icon_data_url(&mut archive, None)),
            needs_version_confirm: false,
        });
    }

    if let Some((_, raw)) = find_zip_entry_suffix(&mut archive, "skpack.json") {
        let sk: serde_json::Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
        let mc = sk["minecraft"]["minecraftVersion"]
            .as_str()
            .unwrap_or("1.21.4")
            .to_string();
        let loader = normalize_sk_loader(sk["minecraft"]["gameType"].as_str().unwrap_or("vanilla"));
        let mods_count = sk["files"].as_array().map(|a| a.len()).unwrap_or(0);
        let mut has_saves = false;
        for i in 0..archive.len() {
            if let Ok(e) = archive.by_index(i) {
                if e.name().replace('\\', "/").contains("saves/") {
                    has_saves = true;
                    break;
                }
            }
        }
        return Ok(ImportInspection {
            path,
            is_dir: false,
            format: "skpack".into(),
            format_label: "SKlauncher (.skpack)".into(),
            suggested_name: sk["name"].as_str().unwrap_or(&fallback_name).to_string(),
            mc_version: mc,
            loader,
            mods_count,
            has_saves,
            icon_preset: None,
            custom_icon_data_url: find_zip_icon_data_url(&mut archive, None),
            needs_version_confirm: false,
        });
    }

    if let Some((_, raw)) = find_zip_entry_suffix(&mut archive, "modrinth.index.json") {
        let idx: serde_json::Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
        let deps = &idx["dependencies"];
        let mc = deps["minecraft"].as_str().unwrap_or("1.21.4").to_string();
        let loader = if deps["fabric-loader"].is_string() { "Fabric" }
            else if deps["neoforge"].is_string() { "NeoForge" }
            else if deps["forge"].is_string() { "Forge" }
            else if deps["quilt-loader"].is_string() { "Quilt" }
            else { "Vanilla" }.to_string();
        let mods_count = idx["files"].as_array().map(|a| a.len()).unwrap_or(0);
        return Ok(ImportInspection {
            path,
            is_dir: false,
            format: "mrpack".into(),
            format_label: "Modpack Modrinth (.mrpack)".into(),
            suggested_name: idx["name"].as_str().unwrap_or(&fallback_name).to_string(),
            mc_version: mc,
            loader,
            mods_count,
            has_saves: false,
            icon_preset: Some("amethyst".into()),
            custom_icon_data_url: find_zip_icon_data_url(&mut archive, None),
            needs_version_confirm: false,
        });
    }

    if let Some((_, raw)) = find_zip_entry_suffix(&mut archive, "manifest.json") {
        if let Ok(mf) = serde_json::from_slice::<serde_json::Value>(&raw) {
            if let Some(mc) = mf["minecraft"]["version"].as_str() {
                let raw_ld = mf["minecraft"]["modLoaders"].as_array()
                    .and_then(|arr| arr.iter().find(|l| l["primary"].as_bool() == Some(true)).or_else(|| arr.first()))
                    .and_then(|l| l["id"].as_str())
                    .unwrap_or("").to_ascii_lowercase();
                let loader = if raw_ld.contains("neoforge") { "NeoForge" }
                    else if raw_ld.contains("forge") { "Forge" }
                    else if raw_ld.contains("fabric") { "Fabric" }
                    else if raw_ld.contains("quilt") { "Quilt" }
                    else { "Vanilla" }.to_string();
                let mods_count = mf["files"].as_array().map(|a| a.len()).unwrap_or(0);
                return Ok(ImportInspection {
                    path,
                    is_dir: false,
                    format: "curseforge".into(),
                    format_label: "Modpack CurseForge (.zip)".into(),
                    suggested_name: mf["name"].as_str().unwrap_or(&fallback_name).to_string(),
                    mc_version: mc.to_string(),
                    loader,
                    mods_count,
                    has_saves: false,
                    icon_preset: Some("nether".into()),
                    custom_icon_data_url: find_zip_icon_data_url(&mut archive, None),
                    needs_version_confirm: false,
                });
            }
        }
    }

    if let Some((_, raw)) = find_zip_entry_suffix(&mut archive, "mmc-pack.json") {
        let (mc, loader) = parse_mmc_pack_json(&raw).unwrap_or(("1.21.4".into(), "Vanilla".into()));
        let cfg_name = find_zip_entry_suffix(&mut archive, "instance.cfg").and_then(|(_, b)| parse_instance_cfg_name(&b));
        let mut mods_count = 0usize;
        let mut has_saves = false;
        for i in 0..archive.len() {
            if let Ok(e) = archive.by_index(i) {
                let n = e.name().replace('\\', "/");
                if n.contains("/mods/") && n.ends_with(".jar") { mods_count += 1; }
                if n.contains("/saves/") { has_saves = true; }
            }
        }
        return Ok(ImportInspection {
            path,
            is_dir: false,
            format: "multimc".into(),
            format_label: "MultiMC / Prism Launcher (.zip)".into(),
            suggested_name: cfg_name.unwrap_or(fallback_name),
            mc_version: mc,
            loader,
            mods_count,
            has_saves,
            icon_preset: None,
            custom_icon_data_url: None,
            needs_version_confirm: false,
        });
    }

    let mut mods_count = 0usize;
    let mut has_saves = false;
    for i in 0..archive.len() {
        if let Ok(e) = archive.by_index(i) {
            let n = e.name().replace('\\', "/");
            if n.ends_with(".jar") { mods_count += 1; }
            if n.contains("saves/") { has_saves = true; }
        }
    }
    Ok(ImportInspection {
        path,
        is_dir: false,
        format: "generic_zip".into(),
        format_label: "Archivo ZIP / Paquete genérico".into(),
        suggested_name: fallback_name,
        mc_version: "1.21.4".into(),
        loader: if mods_count > 0 { "Fabric".into() } else { "Vanilla".into() },
        mods_count,
        has_saves,
        icon_preset: None,
        custom_icon_data_url: None,
        needs_version_confirm: true,
    })
}

#[derive(Serialize)]
struct ImportedInstanceResult {
    instance: Instance,
    installed_files: Vec<String>,
    content_metadata: Option<serde_json::Value>,
    modpack_meta: Option<serde_json::Value>,
    custom_icon_data_url: Option<String>,
    message: String,
}

fn extract_zip_with_strip(archive: &mut zip::ZipArchive<fs::File>, dest_dir: &Path, prefixes: &[&str]) -> Result<(), String> {
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(enclosed) = entry.enclosed_name() else { continue; };
        let norm = enclosed.to_string_lossy().replace('\\', "/");
        let mut matched_rel: Option<String> = None;
        if prefixes.is_empty() {
            matched_rel = Some(norm);
        } else {
            for pfx in prefixes {
                if let Some(rest) = norm.strip_prefix(pfx) {
                    matched_rel = Some(rest.to_string());
                    break;
                }
                let needle = format!("/{}", pfx);
                if let Some(pos) = norm.find(&needle) {
                    matched_rel = Some(norm[pos + needle.len()..].to_string());
                    break;
                }
            }
        }
        let Some(rel_str) = matched_rel else { continue; };
        let rel_clean = rel_str.trim_start_matches('/');
        if rel_clean.is_empty() { continue; }
        if matches!(rel_clean, "noxen.instance.json" | "modrinth.index.json" | "manifest.json" | "mmc-pack.json" | "instance.cfg" | "skpack.json") {
            continue;
        }
        let top = rel_clean.split('/').next().unwrap_or("");
        if should_skip_root_dir(top) { continue; }
        let dest = dest_dir.join(Path::new(rel_clean));
        if entry.is_dir() {
            fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        } else {
            if let Some(parent) = dest.parent() { fs::create_dir_all(parent).map_err(|e| e.to_string())?; }
            let mut out = fs::File::create(&dest).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
async fn import_instance_package(
    source_path: String,
    instance_name: String,
    version: String,
    loader: String,
    icon_preset: Option<String>,
    custom_icon_data_url: Option<String>,
    api_key: Option<String>,
    app: AppHandle,
) -> Result<ImportedInstanceResult, String> {
    let src = PathBuf::from(&source_path);
    if !src.exists() {
        return Err("El archivo o carpeta seleccionado no existe".into());
    }

    let effective_file_src = resolve_nested_skpack(&src).unwrap_or_else(|| src.clone());
    let info = inspect_import_source(source_path.clone())?;
    let clean_name = if instance_name.trim().is_empty() { info.suggested_name.clone() } else { instance_name.trim().to_string() };
    let final_version = if version.trim().is_empty() { info.mc_version.clone() } else { version.trim().to_string() };
    let final_loader = if loader.trim().is_empty() { info.loader.clone() } else { loader.trim().to_string() };

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let folder_name = unique_folder_name(&minecraft, &clean_name, None);
    let game_directory = minecraft.join("instances").join(&folder_name);
    fs::create_dir_all(&game_directory).map_err(|e| e.to_string())?;

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let instance_id = format!("imp-{}", ts);

    let mut content_metadata: Option<serde_json::Value> = None;
    let mut modpack_meta: Option<serde_json::Value> = None;
    let mut restored_icon = custom_icon_data_url;
    let mut restored_preset = icon_preset.or(info.icon_preset);

    let _ = app.emit("install-progress", format!("Importando {}...", clean_name));

    if src.is_dir() {
        if info.format == "noxen" {
            if let Ok(raw) = fs::read(src.join("noxen.instance.json")) {
                if let Ok(meta) = serde_json::from_slice::<serde_json::Value>(&raw) {
                    if restored_icon.is_none() { restored_icon = meta["custom_icon_data_url"].as_str().map(String::from); }
                    if restored_preset.is_none() { restored_preset = meta["icon_preset"].as_str().map(String::from); }
                    if !meta["content_metadata"].is_null() { content_metadata = Some(meta["content_metadata"].clone()); }
                    if !meta["modpack_meta"].is_null() { modpack_meta = Some(meta["modpack_meta"].clone()); }
                }
            }
            let files_dir = if src.join("files").is_dir() { src.join("files") } else { src.clone() };
            copy_dir_filtered(&files_dir, &game_directory, true)?;
        } else {
            let mc_dir = if src.join(".minecraft").is_dir() { src.join(".minecraft") }
                else if src.join("minecraft").is_dir() { src.join("minecraft") }
                else { src.clone() };
            copy_dir_filtered(&mc_dir, &game_directory, true)?;
        }
    } else {
        let archive_src = &effective_file_src;
        match info.format.as_str() {
            "skpack" => {
                let mut content_items: Vec<serde_json::Value> = Vec::new();
                let download_queue: Vec<(String, PathBuf, Option<String>)> = {
                    let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
                    let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
                    let (_, raw) = find_zip_entry_suffix(&mut archive, "skpack.json")
                        .ok_or("No se encontró skpack.json")?;
                    let sk: serde_json::Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
                    let mut q = Vec::new();
                    if let Some(pack_files) = sk["files"].as_array() {
                        for (idx, item) in pack_files.iter().enumerate() {
                            let Some(rel_str) = item["path"].as_str() else { continue; };
                            let rel_path = Path::new(rel_str);
                            if rel_path.is_absolute() || !rel_path.components().all(|c| matches!(c, std::path::Component::Normal(_))) {
                                continue;
                            }
                            let enabled = item["enabled"].as_bool().unwrap_or(true);
                            let final_rel = if enabled { rel_str.to_string() } else { format!("{rel_str}.disabled") };
                            let Some(url_str) = item["downloads"].as_array().and_then(|d| d.first()).and_then(|u| u.as_str()) else { continue; };
                            if !url_str.starts_with("https://") { continue; }
                            let sha1_hash = item["hashes"]["sha1"].as_str().map(String::from);
                            q.push((url_str.to_string(), game_directory.join(&final_rel), sha1_hash.clone()));

                            let base_fname = Path::new(&final_rel)
                                .file_name()
                                .and_then(|n| n.to_str())
                                .unwrap_or(rel_str)
                                .to_string();
                            let clean_name = base_fname
                                .trim_end_matches(".disabled")
                                .trim_end_matches(".jar")
                                .trim_end_matches(".zip")
                                .to_string();
                            let ctype = item["contentType"].as_str().unwrap_or("mod");
                            let mapped_type = match ctype {
                                "resourcepack" => "resourcepack",
                                "shader" | "shaderpack" => "shader",
                                "datapack" => "datapack",
                                _ => "mod",
                            };
                            content_items.push(serde_json::json!({
                                "id": format!("sk-{idx}-{base_fname}"),
                                "projectId": item["projectId"].as_str(),
                                "versionId": item["versionId"].as_str(),
                                "source": item["source"].as_str().unwrap_or("modrinth"),
                                "name": clean_name,
                                "author": "SKpack",
                                "versionLabel": "SKpack",
                                "fileName": base_fname,
                                "enabled": enabled,
                                "type": mapped_type,
                                "iconUrl": serde_json::Value::Null,
                                "sha1": sha1_hash
                            }));
                        }
                    }
                    q
                };
                if !content_items.is_empty() {
                    content_metadata = Some(serde_json::Value::Array(content_items));
                }
                if !download_queue.is_empty() {
                    let client = app.state::<reqwest::Client>().inner().clone();
                    download_batch(&client, &app, download_queue, "Importando .skpack").await?;
                }
                let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
                let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
                extract_zip_with_strip(&mut archive, &game_directory, &["overrides/", "client-overrides/"])?;
            }
            "noxen" => {
                let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
                let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
                if let Some((_, raw)) = find_zip_entry_suffix(&mut archive, "noxen.instance.json") {
                    if let Ok(meta) = serde_json::from_slice::<serde_json::Value>(&raw) {
                        if restored_icon.is_none() { restored_icon = meta["custom_icon_data_url"].as_str().map(String::from); }
                        if restored_preset.is_none() { restored_preset = meta["icon_preset"].as_str().map(String::from); }
                        if !meta["content_metadata"].is_null() { content_metadata = Some(meta["content_metadata"].clone()); }
                        if !meta["modpack_meta"].is_null() { modpack_meta = Some(meta["modpack_meta"].clone()); }
                    }
                }
                extract_zip_with_strip(&mut archive, &game_directory, &["files/"])?;
            }
            "mrpack" => {
                let download_queue: Vec<(String, PathBuf, Option<String>)> = {
                    let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
                    let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
                    let (_, raw) = find_zip_entry_suffix(&mut archive, "modrinth.index.json")
                        .ok_or("No se encontró modrinth.index.json")?;
                    let index_value: serde_json::Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
                    let mut q = Vec::new();
                    if let Some(pack_files) = index_value["files"].as_array() {
                        for item in pack_files {
                            if item["env"]["client"].as_str() == Some("unsupported") { continue; }
                            let Some(rel_str) = item["path"].as_str() else { continue; };
                            let rel_path = Path::new(rel_str);
                            if rel_path.is_absolute() || !rel_path.components().all(|c| matches!(c, std::path::Component::Normal(_))) { continue; }
                            let Some(url_str) = item["downloads"].as_array().and_then(|d| d.first()).and_then(|u| u.as_str()) else { continue; };
                            if !url_str.starts_with("https://") { continue; }
                            let sha1_hash = item["hashes"]["sha1"].as_str().map(String::from);
                            q.push((url_str.to_string(), game_directory.join(rel_path), sha1_hash));
                        }
                    }
                    q
                };
                if !download_queue.is_empty() {
                    let client = app.state::<reqwest::Client>().inner().clone();
                    download_batch(&client, &app, download_queue, "Importando modpack").await?;
                }
                let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
                let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
                extract_zip_with_strip(&mut archive, &game_directory, &["overrides/", "client-overrides/"])?;
            }
            "curseforge" => {
                let (file_ids, overrides_dir): (Vec<u64>, String) = {
                    let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
                    let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
                    let (_, raw) = find_zip_entry_suffix(&mut archive, "manifest.json")
                        .ok_or("No se encontró manifest.json")?;
                    let mf: serde_json::Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
                    let ids = mf["files"].as_array()
                        .map(|arr| arr.iter().filter_map(|it| it["fileID"].as_u64()).collect())
                        .unwrap_or_default();
                    let ov = mf["overrides"].as_str().unwrap_or("overrides").trim_matches('/').to_string();
                    (ids, format!("{}/", ov))
                };
                if !file_ids.is_empty() {
                    let client = app.state::<reqwest::Client>().inner().clone();
                    let mods_dir = game_directory.join("mods");
                    fs::create_dir_all(&mods_dir).map_err(|e| e.to_string())?;
                    let batch_url = format!("{}/mods/files", cf_base_url(&api_key));
                    let batch_resp: serde_json::Value = cf_apply_auth(
                        client.post(&batch_url).json(&serde_json::json!({ "fileIds": file_ids })),
                        &api_key,
                    ).send().await.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?.json().await.map_err(|e| e.to_string())?;
                    let mut q = Vec::new();
                    if let Some(items) = batch_resp["data"].as_array() {
                        for it in items {
                            let Some(fname) = it["fileName"].as_str() else { continue; };
                            if fname.contains('/') || fname.contains('\\') { continue; }
                            let fid = it["id"].as_u64().unwrap_or(0);
                            let dl = it["downloadUrl"].as_str().map(String::from).unwrap_or_else(|| cf_fallback_cdn_url(fid, fname));
                            q.push((dl, mods_dir.join(fname), None));
                        }
                    }
                    if !q.is_empty() {
                        download_batch(&client, &app, q, "Importando CurseForge").await?;
                    }
                }
                let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
                let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
                extract_zip_with_strip(&mut archive, &game_directory, &[&overrides_dir])?;
            }
            "multimc" => {
                let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
                let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
                let has_dot_mc = (0..archive.len()).any(|i| archive.by_index(i).ok().map(|e| e.name().replace('\\', "/").contains(".minecraft/")).unwrap_or(false));
                let has_mc = (0..archive.len()).any(|i| archive.by_index(i).ok().map(|e| e.name().replace('\\', "/").contains("minecraft/")).unwrap_or(false));
                if has_dot_mc {
                    extract_zip_with_strip(&mut archive, &game_directory, &[".minecraft/"])?;
                } else if has_mc {
                    extract_zip_with_strip(&mut archive, &game_directory, &["minecraft/"])?;
                } else {
                    extract_zip_with_strip(&mut archive, &game_directory, &[])?;
                }
            }
            _ => {
                let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
                let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
                let has_dot_mc = (0..archive.len()).any(|i| archive.by_index(i).ok().map(|e| e.name().replace('\\', "/").contains(".minecraft/")).unwrap_or(false));
                let has_mc = (0..archive.len()).any(|i| archive.by_index(i).ok().map(|e| e.name().replace('\\', "/").contains("minecraft/")).unwrap_or(false));
                let has_mods_dir = (0..archive.len()).any(|i| archive.by_index(i).ok().map(|e| e.name().replace('\\', "/").contains("mods/")).unwrap_or(false));
                if has_dot_mc {
                    extract_zip_with_strip(&mut archive, &game_directory, &[".minecraft/"])?;
                } else if has_mc {
                    extract_zip_with_strip(&mut archive, &game_directory, &["minecraft/"])?;
                } else if !has_mods_dir {
                    let only_jars = (0..archive.len()).all(|i| archive.by_index(i).ok().map(|e| e.is_dir() || e.name().ends_with(".jar")).unwrap_or(true));
                    if only_jars {
                        let mods_dir = game_directory.join("mods");
                        fs::create_dir_all(&mods_dir).map_err(|e| e.to_string())?;
                        extract_zip_with_strip(&mut archive, &mods_dir, &[])?;
                    } else {
                        extract_zip_with_strip(&mut archive, &game_directory, &[])?;
                    }
                } else {
                    extract_zip_with_strip(&mut archive, &game_directory, &[])?;
                }
            }
        }
    }

    let mut installed_files = Vec::new();
    if let Ok(entries) = fs::read_dir(game_directory.join("mods")) {
        for e in entries.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if n.to_ascii_lowercase().ends_with(".jar") {
                installed_files.push(n);
            }
        }
    }

    let new_instance = Instance {
        id: instance_id,
        name: clean_name.clone(),
        version: final_version.clone(),
        loader: final_loader.clone(),
        java_path: None,
        icon_preset: restored_preset.or_else(|| Some("lectern".into())),
        folder_name: Some(folder_name),
        custom_memory_mb: None,
        jvm_args: None,
        custom_window: false,
        window_width: None,
        window_height: None,
        fullscreen: None,
        pre_launch_hook: None,
        post_exit_hook: None,
        play_time_secs: 0,
        last_played_at: None,
    };

    let folder_meta = serde_json::json!({
        "format": "noxen-instance",
        "format_version": 1,
        "name": new_instance.name,
        "version": new_instance.version,
        "loader": new_instance.loader,
        "icon_preset": new_instance.icon_preset,
        "custom_icon_data_url": restored_icon
    });
    if let Ok(meta_bytes) = serde_json::to_vec_pretty(&folder_meta) {
        let _ = fs::write(game_directory.join("noxen.instance.json"), meta_bytes);
    }
    if let Some(ref icon_url) = restored_icon {
        if let Ok(bytes) = decode_base64_data(icon_url) {
            let _ = fs::write(game_directory.join("icon.png"), bytes);
        }
    }
    let _ = fs::write(game_directory.join(".noxen-installing"), b"1");
    let mut instances = load_instances(app.clone())?;
    instances.retain(|i| i.id != new_instance.id && new_instance.folder_name.as_deref().map(|nf| i.folder_name.as_deref().map(|f| !f.eq_ignore_ascii_case(nf)).unwrap_or(true)).unwrap_or(true));
    instances.push(new_instance.clone());
    save_instances(app.clone(), instances)?;
    let _ = fs::remove_file(game_directory.join(".noxen-installing"));
    let new_instance = rename_instance_directory(new_instance.id.clone(), new_instance.name.clone(), app.clone()).unwrap_or(new_instance);

    let _ = app.emit("install-progress", "Instancia importada");
    Ok(ImportedInstanceResult {
        instance: new_instance,
        installed_files,
        content_metadata,
        modpack_meta,
        custom_icon_data_url: restored_icon,
        message: format!("Instancia \"{}\" ({} {}) importada correctamente.", clean_name, final_loader, final_version),
    })
}

fn write_dir_to_zip(
    writer: &mut zip::ZipWriter<fs::File>,
    src_dir: &Path,
    zip_prefix: &str,
    is_root: bool,
    include_saves: bool,
    include_screenshots: bool,
) -> Result<(), String> {
    use std::io::Write;
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    if !src_dir.exists() { return Ok(()); }
    for entry in fs::read_dir(src_dir).map_err(|e| e.to_string())?.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if is_root {
            if should_skip_root_dir(&name) { continue; }
            if !include_saves && name.eq_ignore_ascii_case("saves") { continue; }
            if !include_screenshots && name.eq_ignore_ascii_case("screenshots") { continue; }
        }
        let zip_path = if zip_prefix.is_empty() { name.clone() } else { format!("{}/{}", zip_prefix, name) };
        if p.is_dir() {
            write_dir_to_zip(writer, &p, &zip_path, false, include_saves, include_screenshots)?;
        } else if p.is_file() {
            if let Ok(mut f) = fs::File::open(&p) {
                writer.start_file(&zip_path, opts).map_err(|e| e.to_string())?;
                std::io::copy(&mut f, writer).map_err(|e| e.to_string())?;
                writer.flush().map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
async fn export_instance_noxen(
    instance_id: String,
    output_path: String,
    export_name: Option<String>,
    icon_preset: Option<String>,
    include_saves: bool,
    include_screenshots: bool,
    custom_icon_data_url: Option<String>,
    content_metadata: Option<serde_json::Value>,
    modpack_meta: Option<serde_json::Value>,
    app: AppHandle,
) -> Result<String, String> {
    let instances = load_instances(app.clone())?;
    let inst = instances.iter().find(|i| i.id == instance_id).ok_or("Instancia no encontrada")?.clone();
    let final_name = export_name.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or(&inst.name).to_string();
    let final_preset = icon_preset.or(inst.icon_preset.clone());
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;

    tokio::task::spawn_blocking(move || {
        use std::io::Write;
        let out_file = fs::File::create(&output_path).map_err(|e| format!("No se pudo crear el archivo .noxen: {e}"))?;
        let mut writer = zip::ZipWriter::new(out_file);
        let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

        let manifest = serde_json::json!({
            "format": "noxen-instance",
            "format_version": 1,
            "name": final_name,
            "version": inst.version,
            "loader": inst.loader,
            "icon_preset": final_preset,
            "java_path": inst.java_path,
            "custom_icon_data_url": custom_icon_data_url,
            "content_metadata": content_metadata,
            "modpack_meta": modpack_meta,
            "exported_at": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
        });
        let meta_bytes = serde_json::to_vec_pretty(&manifest).map_err(|e| e.to_string())?;
        writer.start_file("noxen.instance.json", opts).map_err(|e| e.to_string())?;
        writer.write_all(&meta_bytes).map_err(|e| e.to_string())?;

        if let Some(ref icon_url) = custom_icon_data_url {
            if let Ok(icon_bytes) = decode_base64_data(icon_url) {
                writer.start_file("icon.png", opts).map_err(|e| e.to_string())?;
                writer.write_all(&icon_bytes).map_err(|e| e.to_string())?;
            }
        }

        if game_dir.exists() {
            write_dir_to_zip(&mut writer, &game_dir, "files", true, include_saves, include_screenshots)?;
        }
        writer.finish().map_err(|e| e.to_string())?;
        Ok(format!("Instancia \"{}\" exportada en {}", final_name, output_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn sync_instance_folder_meta(
    instance_id: String,
    custom_icon_data_url: Option<String>,
    app: AppHandle,
) -> Result<(), String> {
    if instance_id == "default" {
        return Ok(());
    }
    let list = load_instances(app.clone())?;
    let Some(inst) = list.iter().find(|i| i.id == instance_id) else { return Ok(()); };
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    fs::create_dir_all(&game_dir).map_err(|e| e.to_string())?;

    let meta = serde_json::json!({
        "format": "noxen-instance",
        "format_version": 1,
        "name": inst.name,
        "version": inst.version,
        "loader": inst.loader,
        "icon_preset": inst.icon_preset,
        "custom_icon_data_url": custom_icon_data_url
    });
    if let Ok(bytes) = serde_json::to_vec_pretty(&meta) {
        let _ = fs::write(game_dir.join("noxen.instance.json"), bytes);
    }
    let icon_path = game_dir.join("icon.png");
    if let Some(ref icon_url) = custom_icon_data_url {
        if let Ok(bytes) = decode_base64_data(icon_url) {
            let _ = fs::write(&icon_path, bytes);
        }
    } else if icon_path.exists() {
        let _ = fs::remove_file(&icon_path);
    }
    Ok(())
}

#[tauri::command]
fn get_instance_folder_icons(app: AppHandle) -> Result<std::collections::HashMap<String, String>, String> {
    let list = load_instances(app.clone())?;
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let mut map = std::collections::HashMap::new();
    for inst in list {
        if inst.id == "default" { continue; }
        let Ok(game_dir) = instance_game_directory(&minecraft, &inst.id) else { continue; };
        if let Ok(raw) = fs::read(game_dir.join("noxen.instance.json")) {
            if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&raw) {
                if let Some(url) = v["custom_icon_data_url"].as_str() {
                    if !url.is_empty() {
                        map.insert(inst.id.clone(), url.to_string());
                        continue;
                    }
                }
            }
        }
        if let Some(url) = find_folder_icon_data_url(&game_dir) {
            map.insert(inst.id.clone(), url);
        }
    }
    Ok(map)
}


#[tauri::command]
fn open_folder_in_explorer(path: String) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if target.as_os_str().is_empty() {
        return Err("Ruta de carpeta vacía".into());
    }
    if !target.exists() {
        fs::create_dir_all(&target).map_err(|e| format!("No se pudo crear la carpeta: {e}"))?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer.exe")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("No se pudo abrir el explorador: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(&target).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open").arg(&target).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_instance_folder_in_explorer(
    instance_id: String,
    subpath: Option<String>,
    app: AppHandle,
) -> Result<(), String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    fs::create_dir_all(&game_dir).map_err(|e| e.to_string())?;

    let target = if let Some(sub) = subpath {
        let trimmed = sub.trim();
        if trimmed.is_empty() {
            game_dir.clone()
        } else {
            let resolved = resolve_safe_subpath(&game_dir, trimmed)?;
            if !resolved.exists() {
                if matches!(trimmed, "saves" | "screenshots" | "logs" | "mods" | "resourcepacks" | "shaderpacks" | "datapacks") {
                    fs::create_dir_all(&resolved).map_err(|e| e.to_string())?;
                    resolved
                } else {
                    game_dir.clone()
                }
            } else {
                resolved
            }
        }
    } else {
        game_dir
    };

    open_folder_in_explorer(target.to_string_lossy().to_string())
}


fn split_shell_args(raw: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    for ch in raw.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            c if c.is_whitespace() && !in_quotes => {
                if !cur.is_empty() {
                    out.push(cur.clone());
                    cur.clear();
                }
            }
            c => cur.push(c),
        }
    }
    if !cur.is_empty() { out.push(cur); }
    out
}

fn run_hook_command(cmd_line: &str, work_dir: &Path) -> Result<(), String> {
    let mut cmd = if cfg!(target_os = "windows") {
        let mut c = Command::new("cmd");
        c.args(["/C", cmd_line]);
        c
    } else {
        let mut c = Command::new("sh");
        c.args(["-c", cmd_line]);
        c
    };
    cmd.current_dir(work_dir);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let status = cmd.status().map_err(|e| format!("Error ejecutando hook: {e}"))?;
    if !status.success() {
        return Err(format!("El hook finalizó con código {:?}", status.code()));
    }
    Ok(())
}

fn parse_java_major(ver_line: &str) -> u32 {
    if let Some(q1) = ver_line.find('"') {
        let rest = &ver_line[q1 + 1..];
        if let Some(q2) = rest.find('"') {
            let v = &rest[..q2];
            let mut parts = v.split('.');
            if let Some(first) = parts.next() {
                if first == "1" {
                    return parts.next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(8);
                }
                return first.parse::<u32>().unwrap_or(0);
            }
        }
    }
    0
}

fn required_java_major(mc_version: &str) -> u32 {
    let parts: Vec<u32> = mc_version
        .split('.')
        .filter_map(|s| s.parse::<u32>().ok())
        .collect();
    if parts.first().copied().unwrap_or(0) >= 26 {
        21
    } else if parts.len() >= 2
        && parts[0] == 1
        && (parts[1] >= 21 || (parts[1] == 20 && parts.get(2).copied().unwrap_or(0) >= 5))
    {
        21
    } else if parts.len() >= 2 && parts[0] == 1 && parts[1] >= 17 {
        17
    } else {
        8
    }
}

fn find_java_exe_recursive(dir: &Path, depth: u8) -> Option<PathBuf> {
    let direct = dir.join("bin").join("java.exe");
    if direct.is_file() {
        return Some(direct);
    }
    if depth == 0 {
        return None;
    }
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                if let Some(found) = find_java_exe_recursive(&p, depth - 1) {
                    return Some(found);
                }
            }
        }
    }
    None
}

fn is_java_compatible_major(exe: &Path, required_major: u32) -> bool {
    if !exe.is_file() {
        return false;
    }
    if let Ok(info) = validate_java(exe.to_string_lossy().to_string()) {
        if !info.installed {
            return false;
        }
        let major = info.version.as_deref().map(parse_java_major).unwrap_or(0);
        if required_major >= 21 {
            return major >= 21;
        }
        return major == required_major;
    }
    false
}

fn find_exact_local_java(minecraft: &Path, required_major: u32) -> Option<PathBuf> {
    let managed = minecraft.join("runtime").join(format!("java-{required_major}"));
    if managed.is_dir() {
        if let Some(exe) = find_java_exe_recursive(&managed, 2) {
            if is_java_compatible_major(&exe, required_major) {
                return Some(exe);
            }
        }
    }

    let mut search_roots: Vec<PathBuf> = vec![
        PathBuf::from(r"C:\Program Files\Java"),
        PathBuf::from(r"C:\Program Files\Eclipse Adoptium"),
        PathBuf::from(r"C:\Program Files\Microsoft"),
        PathBuf::from(r"C:\Program Files\Zulu"),
        PathBuf::from(r"C:\Program Files\Amazon Corretto"),
        PathBuf::from(r"C:\Program Files (x86)\Java"),
        PathBuf::from(r"C:\Program Files (x86)\Minecraft Launcher\runtime"),
    ];
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        search_roots.push(
            PathBuf::from(local_app)
                .join(r"Packages\Microsoft.4297127D64EC6_8wekyb3d8bbwe\LocalCache\Local\runtime"),
        );
    }

    for root in search_roots {
        if !root.is_dir() {
            continue;
        }
        if let Ok(entries) = fs::read_dir(&root) {
            for e in entries.flatten() {
                let p = e.path();
                if p.is_dir() {
                    if let Some(exe) = find_java_exe_recursive(&p, 3) {
                        if is_java_compatible_major(&exe, required_major) {
                            return Some(exe);
                        }
                    }
                }
            }
        }
    }

    if let Some(p) = detect_java().path {
        let exe = PathBuf::from(p);
        if is_java_compatible_major(&exe, required_major) {
            return Some(exe);
        }
    }

    None
}

async fn ensure_java_for_mc(
    client: &reqwest::Client,
    app: &AppHandle,
    minecraft: &Path,
    mc_version: &str,
) -> Result<PathBuf, String> {
    let required = required_java_major(mc_version);
    if let Some(found) = find_exact_local_java(minecraft, required) {
        return Ok(found);
    }

    let runtime_root = minecraft.join("runtime");
    fs::create_dir_all(&runtime_root).map_err(|e| e.to_string())?;
    let target_dir = runtime_root.join(format!("java-{required}"));
    let tmp_dir = runtime_root.join(format!("java-{required}.tmp"));
    let _ = fs::remove_dir_all(&tmp_dir);

    let _ = app.emit(
        "install-progress",
        format!("Descargando Java {required} (solo la primera vez)..."),
    );

    let url = format!(
        "https://api.adoptium.net/v3/binary/latest/{required}/ga/windows/x64/jre/hotspot/normal/eclipse"
    );

    let resp = client
        .get(&url)
        .header("User-Agent", concat!("NoxenLauncher/", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .map_err(|e| format!("No se pudo descargar Java {required}. Verifica tu internet: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Error HTTP {} al descargar Java {required} desde Adoptium.",
            resp.status()
        ));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Error leyendo paquete de Java {required}: {e}"))?;

    let _ = app.emit("install-progress", format!("Extrayendo Java {required}..."));

    let tmp_clone = tmp_dir.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        use std::io::{Cursor, Read, Write};
        fs::create_dir_all(&tmp_clone).map_err(|e| e.to_string())?;
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes.as_ref()))
            .map_err(|e| format!("Archivo ZIP de Java inválido: {e}"))?;
        let mut buf = vec![0u8; 65536];
        for i in 0..archive.len() {
            let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
            let rel = match file.enclosed_name() {
                Some(p) => p.to_owned(),
                None => continue,
            };
            let out = tmp_clone.join(rel);
            if file.is_dir() {
                fs::create_dir_all(&out).map_err(|e| e.to_string())?;
            } else {
                if let Some(parent) = out.parent() {
                    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                let mut out_f = fs::File::create(&out).map_err(|e| e.to_string())?;
                loop {
                    let n = file.read(&mut buf).map_err(|e| e.to_string())?;
                    if n == 0 {
                        break;
                    }
                    out_f.write_all(&buf[..n]).map_err(|e| e.to_string())?;
                }
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;

    if target_dir.exists() {
        let _ = fs::remove_dir_all(&target_dir);
    }
    fs::rename(&tmp_dir, &target_dir).map_err(|e| format!("Error guardando Java {required}: {e}"))?;

    find_java_exe_recursive(&target_dir, 2)
        .ok_or_else(|| format!("Java {required} descargado pero no se encontró bin/java.exe."))
}

fn detect_java_for_mc(mc_version: &str) -> JavaInfo {
    let parts: Vec<u32> = mc_version.split('.').filter_map(|s| s.parse::<u32>().ok()).collect();
    let required_major = if parts.first().copied().unwrap_or(0) >= 26 {
        21
    } else if parts.len() >= 2 && parts[0] == 1 && (parts[1] >= 21 || (parts[1] == 20 && parts.get(2).copied().unwrap_or(0) >= 5)) {
        21
    } else if parts.len() >= 2 && parts[0] == 1 && parts[1] >= 18 {
        17
    } else {
        8
    };

    let mut candidates: Vec<PathBuf> = Vec::new();
    for base in [
        r"C:\Program Files\Java",
        r"C:\Program Files\Eclipse Adoptium",
        r"C:\Program Files\Microsoft",
        r"C:\Program Files\Zulu",
        r"C:\Program Files\Amazon Corretto",
    ] {
        let bp = Path::new(base);
        if let Ok(entries) = fs::read_dir(bp) {
            for e in entries.flatten() {
                let exe = e.path().join("bin").join("java.exe");
                if exe.is_file() { candidates.push(exe); }
            }
        }
    }
    if let Some(p) = detect_java().path {
        candidates.push(PathBuf::from(p));
    }

    let mut best_match: Option<(u32, JavaInfo)> = None;
    for exe in candidates {
        if let Ok(info) = validate_java(exe.to_string_lossy().to_string()) {
            if !info.installed { continue; }
            let major = info.version.as_deref().map(parse_java_major).unwrap_or(0);
            if major == required_major {
                return info;
            }
            if major >= required_major {
                let take = best_match.as_ref().map(|(bm, _)| major < *bm).unwrap_or(true);
                if take { best_match = Some((major, info)); }
            }
        }
    }
    best_match.map(|(_, info)| info).unwrap_or_else(detect_java)
}

#[tauri::command]
async fn pick_java_executable() -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(|| {
        run_hidden_ps(r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$d = New-Object System.Windows.Forms.OpenFileDialog
$d.Title = 'Seleccionar ejecutable de Java'
$d.Filter = 'Java (java.exe;javaw.exe)|java.exe;javaw.exe|Todos (*.*)|*.*'
if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.FileName) }
$owner.Dispose()
"#)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn get_instance_options_status(instance_id: String, app: AppHandle) -> Result<bool, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let game_dir = instance_game_directory(&root.join(".minecraft"), &instance_id)?;
    Ok(game_dir.join("options.txt").is_file())
}

#[tauri::command]
fn copy_instance_options_txt(source_id: String, target_id: String, app: AppHandle) -> Result<(), String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let mc = root.join(".minecraft");
    let src = instance_game_directory(&mc, &source_id)?.join("options.txt");
    if !src.is_file() {
        return Err("La instancia origen aún no tiene options.txt".into());
    }
    let dst_dir = instance_game_directory(&mc, &target_id)?;
    fs::create_dir_all(&dst_dir).map_err(|e| e.to_string())?;
    fs::copy(&src, dst_dir.join("options.txt")).map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct KeybindEntry {
    key_id: String,
    code: String,
    #[serde(default)]
    modifier: Option<String>,
}

#[derive(Serialize)]
struct InstanceKeybindsPayload {
    options_exists: bool,
    entries: Vec<KeybindEntry>,
}

#[tauri::command]
fn read_instance_keybinds(instance_id: String, app: AppHandle) -> Result<InstanceKeybindsPayload, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let game_dir = instance_game_directory(&root.join(".minecraft"), &instance_id)?;
    let options_path = game_dir.join("options.txt");
    if !options_path.is_file() {
        return Ok(InstanceKeybindsPayload {
            options_exists: false,
            entries: Vec::new(),
        });
    }
    let raw = fs::read_to_string(&options_path).map_err(|e| e.to_string())?;
    let mut entries = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with("key_") {
            continue;
        }
        let Some((left, right)) = trimmed.split_once(':') else {
            continue;
        };
        let key_id = left.trim_start_matches("key_").trim().to_string();
        if key_id.is_empty() {
            continue;
        }
        let val = right.trim();
        let (code, modifier) = if let Some((c, m)) = val.rsplit_once(':') {
            let m_up = m.trim().to_ascii_uppercase();
            if matches!(m_up.as_str(), "CONTROL" | "SHIFT" | "ALT" | "NONE") {
                let mod_opt = if m_up == "NONE" { None } else { Some(m_up) };
                (c.trim().to_string(), mod_opt)
            } else {
                (val.to_string(), None)
            }
        } else {
            (val.to_string(), None)
        };
        entries.push(KeybindEntry { key_id, code, modifier });
    }
    Ok(InstanceKeybindsPayload {
        options_exists: true,
        entries,
    })
}

#[tauri::command]
fn save_instance_keybinds(
    instance_id: String,
    entries: Vec<KeybindEntry>,
    app: AppHandle,
) -> Result<(), String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let game_dir = instance_game_directory(&root.join(".minecraft"), &instance_id)?;
    fs::create_dir_all(&game_dir).map_err(|e| e.to_string())?;
    let options_path = game_dir.join("options.txt");

    let mut desired: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut order_keys: Vec<String> = Vec::new();
    for e in entries {
        let formatted = match e.modifier.as_deref().map(str::trim).filter(|m| !m.is_empty() && !m.eq_ignore_ascii_case("NONE")) {
            Some(m) => format!("{}:{}", e.code.trim(), m.to_ascii_uppercase()),
            None => e.code.trim().to_string(),
        };
        let full_key = format!("key_{}", e.key_id.trim());
        if !desired.contains_key(&full_key) {
            order_keys.push(full_key.clone());
        }
        desired.insert(full_key, formatted);
    }

    let mut out_lines: Vec<String> = Vec::new();
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();

    if options_path.is_file() {
        let raw = fs::read_to_string(&options_path).map_err(|e| e.to_string())?;
        for line in raw.lines() {
            if let Some((left, _)) = line.split_once(':') {
                let k = left.trim();
                if let Some(val) = desired.get(k) {
                    out_lines.push(format!("{k}:{val}"));
                    seen.insert(k.to_string());
                    continue;
                }
            }
            out_lines.push(line.to_string());
        }
    }

    for k in order_keys {
        if !seen.contains(&k) {
            if let Some(val) = desired.get(&k) {
                out_lines.push(format!("{k}:{val}"));
            }
        }
    }

    let mut final_text = out_lines.join("\n");
    if !final_text.is_empty() {
        final_text.push('\n');
    }
    fs::write(&options_path, final_text).map_err(|e| e.to_string())
}

#[tauri::command]
fn is_uninstaller_available() -> bool {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            return dir.join("uninstall.exe").exists();
        }
    }
    false
}

#[tauri::command]
fn launch_uninstaller(app: tauri::AppHandle) -> Result<(), String> {
    let current_exe = std::env::current_exe()
        .map_err(|e| format!("No se pudo localizar el ejecutable: {e}"))?;
    let install_dir = current_exe
        .parent()
        .ok_or_else(|| "No se pudo obtener la carpeta de instalación".to_string())?;
    let uninstall_exe = install_dir.join("uninstall.exe");

    if !uninstall_exe.exists() {
        return Err("No se encontró uninstall.exe. Instala Noxen usando Noxen-Setup.exe para habilitar esta opción.".into());
    }

    std::process::Command::new(&uninstall_exe)
        .arg("--uninstall")
        .spawn()
        .map_err(|e| format!("No se pudo iniciar el desinstalador: {e}"))?;

    app.exit(0);
    Ok(())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InstalledDepNotice {
    name: String,
    icon_url: Option<String>,
    file_name: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ModInstalledNotice {
    mod_name: String,
    mod_icon: Option<String>,
    instance_name: String,
    source: String,
    dependencies: Vec<InstalledDepNotice>,
}

async fn fetch_modrinth_project_meta(
    client: &reqwest::Client,
    project_id: &str,
) -> Option<(String, Option<String>)> {
    let url = format!("https://api.modrinth.com/v2/project/{}", project_id);
    let data: serde_json::Value = client
        .get(&url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .await
        .ok()?;
    let title = data["title"].as_str()?.to_string();
    let icon = data["icon_url"].as_str().map(String::from);
    Some((title, icon))
}

async fn resolve_and_install_modrinth_deps(
    client: &reqwest::Client,
    root_project_id: &str,
    root_version_data: &serde_json::Value,
    loader: &str,
    mc_version: &str,
    target_dir: &Path,
) -> Vec<InstalledDepNotice> {
    use std::collections::{HashSet, VecDeque};

    let mut installed = Vec::new();
    let mut visited = HashSet::new();
    visited.insert(root_project_id.to_string());

    let mut queue: VecDeque<(Option<String>, Option<String>, u8)> = VecDeque::new();
    if let Some(deps) = root_version_data["dependencies"].as_array() {
        for d in deps {
            if d["dependency_type"].as_str() == Some("required") {
                let pid = d["project_id"].as_str().map(String::from);
                let vid = d["version_id"].as_str().map(String::from);
                if pid.is_some() || vid.is_some() {
                    queue.push_back((pid, vid, 0));
                }
            }
        }
    }

    while let Some((opt_pid, opt_vid, depth)) = queue.pop_front() {
        if installed.len() >= 20 || depth > 2 {
            break;
        }
        if let Some(ref pid) = opt_pid {
            if visited.contains(pid) {
                continue;
            }
        }

        let ver_json: serde_json::Value = if let Some(ref vid) = opt_vid {
            let u = format!("https://api.modrinth.com/v2/version/{}", vid);
            match client.get(&u).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                Ok(r) if r.status().is_success() => match r.json().await {
                    Ok(v) => v,
                    Err(_) => continue,
                },
                _ => continue,
            }
        } else if let Some(ref pid) = opt_pid {
            let loaders_json = serde_json::to_string(&vec![loader]).unwrap_or_else(|_| "[]".into());
            let gv_json = serde_json::to_string(&vec![mc_version]).unwrap_or_else(|_| "[]".into());
            let u = format!(
                "https://api.modrinth.com/v2/project/{}/version?loaders={}&game_versions={}",
                pid, loaders_json, gv_json
            );
            let arr: Vec<serde_json::Value> = match client.get(&u).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                Ok(r) if r.status().is_success() => r.json().await.unwrap_or_default(),
                _ => Vec::new(),
            };
            if let Some(first) = arr.into_iter().next() {
                first
            } else {
                let u_any = format!(
                    "https://api.modrinth.com/v2/project/{}/version?loaders={}",
                    pid, loaders_json
                );
                let arr_any: Vec<serde_json::Value> = match client.get(&u_any).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                    Ok(r) if r.status().is_success() => r.json().await.unwrap_or_default(),
                    _ => Vec::new(),
                };
                match arr_any.into_iter().next() {
                    Some(first) => first,
                    None => continue,
                }
            }
        } else {
            continue;
        };

        let dep_pid = ver_json["project_id"]
            .as_str()
            .map(String::from)
            .or(opt_pid)
            .unwrap_or_default();
        if dep_pid.is_empty() || !visited.insert(dep_pid.clone()) {
            continue;
        }

        let files = match ver_json["files"].as_array() {
            Some(f) => f,
            None => continue,
        };
        let file = match files
            .iter()
            .find(|f| f["primary"].as_bool() == Some(true))
            .or_else(|| files.first())
        {
            Some(f) => f,
            None => continue,
        };
        let filename = match file["filename"].as_str() {
            Some(n) if !n.contains('/') && !n.contains('\\') && n.to_ascii_lowercase().ends_with(".jar") => n,
            _ => continue,
        };
        let dl_url = match file["url"].as_str() {
            Some(u) if u.starts_with("https://") => u,
            _ => continue,
        };

        let dest = target_dir.join(filename);
        let disabled_dest = target_dir.join(format!("{filename}.disabled"));
        if !dest.exists() && !disabled_dest.exists() {
            if let Ok(resp) = client.get(dl_url).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                if resp.status().is_success() {
                    if let Ok(bytes) = resp.bytes().await {
                        if fs::write(&dest, &bytes).is_ok() {
                            let (name, icon_url) = fetch_modrinth_project_meta(client, &dep_pid)
                                .await
                                .unwrap_or_else(|| (filename.to_string(), None));
                            installed.push(InstalledDepNotice {
                                name,
                                icon_url,
                                file_name: filename.to_string(),
                            });
                        }
                    }
                }
            }
        }

        if depth < 2 {
            if let Some(sub_deps) = ver_json["dependencies"].as_array() {
                for sd in sub_deps {
                    if sd["dependency_type"].as_str() == Some("required") {
                        let spid = sd["project_id"].as_str().map(String::from);
                        let svid = sd["version_id"].as_str().map(String::from);
                        if spid.is_some() || svid.is_some() {
                            queue.push_back((spid, svid, depth + 1));
                        }
                    }
                }
            }
        }
    }

    installed
}

async fn fetch_cf_project_meta(
    client: &reqwest::Client,
    api_key: &Option<String>,
    project_id: &str,
) -> Option<(String, Option<String>)> {
    let url = format!("{}/mods/{}", cf_base_url(api_key), project_id);
    let data: serde_json::Value = cf_apply_auth(client.get(&url), api_key)
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .await
        .ok()?;
    let mod_obj = &data["data"];
    let name = mod_obj["name"].as_str()?.to_string();
    let icon = mod_obj["logo"]["thumbnailUrl"]
        .as_str()
        .or_else(|| mod_obj["logo"]["url"].as_str())
        .map(String::from);
    Some((name, icon))
}

async fn resolve_and_install_cf_deps(
    client: &reqwest::Client,
    api_key: &Option<String>,
    root_mod_id: &str,
    root_file_data: &serde_json::Value,
    loader: &str,
    mc_version: &str,
    target_dir: &Path,
) -> Vec<InstalledDepNotice> {
    use std::collections::{HashSet, VecDeque};

    let mut installed = Vec::new();
    let mut visited = HashSet::new();
    visited.insert(root_mod_id.to_string());

    let loader_id: u32 = match loader.to_ascii_lowercase().as_str() {
        "forge" => 1,
        "fabric" => 4,
        "quilt" => 5,
        "neoforge" => 6,
        _ => 0,
    };

    let mut queue: VecDeque<(String, u8)> = VecDeque::new();
    if let Some(deps) = root_file_data["dependencies"].as_array() {
        for d in deps {
            if d["relationType"].as_u64() == Some(3) {
                if let Some(mid) = d["modId"].as_u64() {
                    queue.push_back((mid.to_string(), 0));
                }
            }
        }
    }

    while let Some((dep_id, depth)) = queue.pop_front() {
        if installed.len() >= 20 || depth > 2 || !visited.insert(dep_id.clone()) {
            continue;
        }

        let files_url = if loader_id > 0 {
            format!(
                "{}/mods/{}/files?gameVersion={}&modLoaderType={}&pageSize=10",
                cf_base_url(api_key),
                dep_id,
                mc_version,
                loader_id
            )
        } else {
            format!(
                "{}/mods/{}/files?gameVersion={}&pageSize=10",
                cf_base_url(api_key),
                dep_id,
                mc_version
            )
        };

        let files_resp: serde_json::Value = match cf_apply_auth(client.get(&files_url), api_key).send().await {
            Ok(r) if r.status().is_success() => r.json().await.unwrap_or_default(),
            _ => continue,
        };

        let file_data = match files_resp["data"].as_array().and_then(|a| a.first()) {
            Some(f) => f.clone(),
            None => continue,
        };

        let filename = match file_data["fileName"].as_str() {
            Some(n) if !n.contains('/') && !n.contains('\\') && n.to_ascii_lowercase().ends_with(".jar") => n.to_string(),
            _ => continue,
        };
        let fid_num = match file_data["id"].as_u64() {
            Some(id) => id,
            None => continue,
        };
        let dl_url = file_data["downloadUrl"]
            .as_str()
            .map(String::from)
            .unwrap_or_else(|| cf_fallback_cdn_url(fid_num, &filename));

        let dest = target_dir.join(&filename);
        let disabled_dest = target_dir.join(format!("{filename}.disabled"));
        if !dest.exists() && !disabled_dest.exists() {
            if let Ok(resp) = client.get(&dl_url).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                if resp.status().is_success() {
                    if let Ok(bytes) = resp.bytes().await {
                        if fs::write(&dest, &bytes).is_ok() {
                            let (name, icon_url) = fetch_cf_project_meta(client, api_key, &dep_id)
                                .await
                                .unwrap_or_else(|| (filename.clone(), None));
                            installed.push(InstalledDepNotice {
                                name,
                                icon_url,
                                file_name: filename,
                            });
                        }
                    }
                }
            }
        }

        if depth < 2 {
            if let Some(sub_deps) = file_data["dependencies"].as_array() {
                for sd in sub_deps {
                    if sd["relationType"].as_u64() == Some(3) {
                        if let Some(mid) = sd["modId"].as_u64() {
                            queue.push_back((mid.to_string(), depth + 1));
                        }
                    }
                }
            }
        }
    }

    installed
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AppUpdateInfo {
    current_version: String,
    latest_version: String,
    release_name: String,
    notes: String,
    download_url: String,
    asset_name: String,
    asset_size_mb: f64,
    is_direct_binary: bool,
    sha256_url: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AppUpdateProgress {
    stage: String,
    percent: u8,
    downloaded_mb: f64,
    total_mb: f64,
}

fn parse_semver_tuple(v: &str) -> (u32, u32, u32) {
    let clean = v.trim().trim_start_matches(|c| c == 'v' || c == 'V');
    let main = clean.split('-').next().unwrap_or(clean);
    let mut parts = main.split('.').filter_map(|p| p.parse::<u32>().ok());
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

#[tauri::command]
async fn check_app_update(client: tauri::State<'_, reqwest::Client>) -> Result<Option<AppUpdateInfo>, String> {
    let current_ver = env!("CARGO_PKG_VERSION").to_string();
    let resp = client
        .get("https://api.github.com/repos/NotGerooo/noxen/releases/latest")
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("No se pudo consultar actualizaciones: {e}"))?;

    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("GitHub respondió con estado {}", resp.status()));
    }

    let release: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let tag = release["tag_name"].as_str().unwrap_or("").trim();
    if tag.is_empty() {
        return Ok(None);
    }

    if parse_semver_tuple(tag) <= parse_semver_tuple(&current_ver) {
        return Ok(None);
    }

    let assets = match release["assets"].as_array() {
        Some(a) => a,
        None => return Ok(None),
    };

    let chosen = assets
        .iter()
        .find(|a| a["name"].as_str().map(|n| n.eq_ignore_ascii_case("noxen.exe")).unwrap_or(false))
        .or_else(|| {
            assets.iter().find(|a| {
                a["name"]
                    .as_str()
                    .map(|n| n.to_ascii_lowercase().ends_with(".exe"))
                    .unwrap_or(false)
            })
        });

    let asset = match chosen {
        Some(a) => a,
        None => return Ok(None),
    };

    let asset_name = asset["name"].as_str().unwrap_or("noxen.exe").to_string();
    let download_url = asset["browser_download_url"]
        .as_str()
        .unwrap_or("")
        .to_string();
    if download_url.is_empty() {
        return Ok(None);
    }

    let size_bytes = asset["size"].as_u64().unwrap_or(0);
    let size_mb = ((size_bytes as f64) / (1024.0 * 1024.0) * 10.0).round() / 10.0;
    let is_direct_binary = asset_name.eq_ignore_ascii_case("noxen.exe");
    let want_sha = format!("{}.sha256", asset_name.to_ascii_lowercase());
    let sha256_url = assets.iter().find(|a| a["name"].as_str().map(|n| n.to_ascii_lowercase() == want_sha).unwrap_or(false)).and_then(|a| a["browser_download_url"].as_str()).map(String::from);

    Ok(Some(AppUpdateInfo {
        current_version: current_ver,
        latest_version: tag.trim_start_matches(|c| c == 'v' || c == 'V').to_string(),
        release_name: release["name"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(tag)
            .to_string(),
        notes: release["body"]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Mejoras de rendimiento, correcciones y nuevas funciones.")
            .to_string(),
        download_url,
        asset_name,
        asset_size_mb: size_mb,
        is_direct_binary,
        sha256_url,
    }))
}

#[tauri::command]
async fn download_and_apply_update(
    download_url: String,
    asset_name: String,
    is_direct_binary: bool,
    sha256_url: Option<String>,
    app: AppHandle,
) -> Result<(), String> {
    if !download_url.starts_with("https://") {
        return Err("URL de actualización inválida".into());
    }

    let _ = app.emit(
        "app-update-progress",
        AppUpdateProgress {
            stage: "Conectando con GitHub...".into(),
            percent: 2,
            downloaded_mb: 0.0,
            total_mb: 0.0,
        },
    );

    let client = app.state::<reqwest::Client>().inner().clone();
    let sha_url = sha256_url.filter(|u| u.starts_with("https://")).ok_or("Esta version no publica su SHA-256 (archivo .sha256 en el release). Actualizacion bloqueada por seguridad.")?;
    let mut resp = client
        .get(&download_url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .map_err(|e| format!("Error descargando actualización: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Error HTTP descargando actualización: {e}"))?;

    let total_bytes = resp.content_length().unwrap_or(0);
    let total_mb = ((total_bytes as f64) / (1024.0 * 1024.0) * 10.0).round() / 10.0;

    let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_dir = current_exe.parent().unwrap_or_else(|| Path::new("."));

    let target_temp_file = if is_direct_binary {
        exe_dir.join("noxen.exe.update")
    } else {
        std::env::temp_dir().join(format!("Noxen-Update-{}", asset_name))
    };

        let (mut file_handle, actual_temp_path) = match fs::File::create(&target_temp_file) {
        Ok(f) => (f, target_temp_file),
        Err(_) => {
            let fb = std::env::temp_dir().join("noxen-update.exe");
            let f = fs::File::create(&fb).map_err(|e| format!("No se pudo guardar actualización: {e}"))?;
            (f, fb)
        }
    };
        let mut downloaded: u64 = 0; let mut sha = <sha2::Sha256 as sha2::Digest>::new();
    let mut last_pct: u8 = 0;

    while let Some(chunk) = resp.chunk().await.map_err(|e| format!("Error leyendo descarga: {e}"))? {
        use std::io::Write;
        file_handle.write_all(&chunk).map_err(|e| e.to_string())?;
        sha2::Digest::update(&mut sha, &chunk);
        downloaded += chunk.len() as u64;

        let pct = if total_bytes > 0 {
            (((downloaded as f64 / total_bytes as f64) * 95.0) as u8).clamp(3, 95)
        } else {
            50
        };
        if pct > last_pct {
            last_pct = pct;
            let dl_mb = ((downloaded as f64) / (1024.0 * 1024.0) * 10.0).round() / 10.0;
            let _ = app.emit(
                "app-update-progress",
                AppUpdateProgress {
                    stage: "Descargando nueva versión...".into(),
                    percent: pct,
                    downloaded_mb: dl_mb,
                    total_mb,
                },
            );
        }
    }
    drop(file_handle);
    let got_sha = format!("{:x}", sha2::Digest::finalize(sha));
    let want_txt = client.get(&sha_url).header("User-Agent", "NOXEN").send().await.map_err(|e| format!("No se pudo obtener el SHA-256: {e}"))?.error_for_status().map_err(|e| e.to_string())?.text().await.map_err(|e| e.to_string())?;
    let want_sha = want_txt.split_whitespace().next().unwrap_or("").to_ascii_lowercase();
    if want_sha.len() != 64 || got_sha != want_sha {
        let _ = fs::remove_file(&actual_temp_path);
        return Err("La verificacion SHA-256 de la actualizacion fallo. Se cancelo por seguridad.".into());
    }

    let _ = app.emit(
        "app-update-progress",
        AppUpdateProgress {
            stage: "Aplicando actualización y reiniciando...".into(),
            percent: 100,
            downloaded_mb: total_mb,
            total_mb,
        },
    );

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        if is_direct_binary {
            let script = format!(
                "/C ping 127.0.0.1 -n 2 > nul & move /y \"{}\" \"{}\" & start \"\" \"{}\"",
                actual_temp_path.display(),
                current_exe.display(),
                current_exe.display()
            );
            Command::new("cmd")
                .raw_arg(script)
                .creation_flags(0x08000000)
                .spawn()
                .map_err(|e| format!("Error aplicando actualización: {e}"))?;
        } else {
            Command::new(&actual_temp_path)
                .spawn()
                .map_err(|e| format!("Error iniciando instalador de actualización: {e}"))?;
        }
    }

    app.exit(0);
    Ok(())
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("URL no permitida".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("cmd")
            .args(["/C", "start", "", &url])
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(&url).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open").arg(&url).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = tauri::Manager::get_webview_window(app, "main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http_client = reqwest::Client::builder()
        .user_agent(concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(std::time::Duration::from_secs(15))
        .pool_max_idle_per_host(10)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    tauri::Builder::default()
        .manage(http_client)
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            use tauri::{
                menu::{Menu, MenuItem, PredefinedMenuItem},
                tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
            };
            let open_item = MenuItem::with_id(app, "open", "Abrir NOXEN", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &sep, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("noxen-tray")
                .tooltip("NOXEN Launcher")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_mod_folders,
            save_mod_folders,
            load_accounts_store,
            save_accounts_store,
            load_instance_tabs,
            save_instance_tabs,
            load_modpack_meta,
            save_modpack_meta,
            load_keybind_combos,
            save_keybind_combos,
            load_custom_icons,
            save_custom_icons,
            load_launcher_settings,
            save_launcher_settings,
            get_game_directory,
            load_instances,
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
            update_modpack_instance,
            get_instance_directory,
            ensure_instance_directory,
            rename_instance_directory,
            duplicate_instance_directory,
            delete_instance_directory,
            pick_import_file,
            pick_import_folder,
            pick_export_noxen_path,
            inspect_import_source,
            import_instance_package,
            export_instance_noxen,
            sync_instance_folder_meta,
            get_instance_folder_icons,
            open_folder_in_explorer,
            open_instance_folder_in_explorer,
            pick_java_executable,
            get_instance_options_status,
            copy_instance_options_txt,
            is_uninstaller_available,
            launch_uninstaller,
            check_app_update,
            download_and_apply_update,
            open_external_url,
            get_playtime_stats,
            read_instance_keybinds,
            get_launch_instance_arg,
            create_instance_shortcut,
            save_instance_keybinds
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}