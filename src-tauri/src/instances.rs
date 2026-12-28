#![allow(unused_imports)]
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager};
use crate::models::*;
use crate::utils::*;
use crate::stores::load_launcher_settings;
use crate::java::{detect_java, validate_java};

pub(crate) fn detect_loader_from_mods_dir(mods_dir: &Path) -> (Option<String>, Option<String>) {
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

pub(crate) fn detect_folder_instance_meta(dir: &Path) -> (String, String, String, Option<String>) {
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
pub fn load_instances(app: AppHandle) -> Result<Vec<Instance>, String> {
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
pub fn save_instances(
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

#[tauri::command]
pub fn get_playtime_stats(app: AppHandle) -> Result<PlaytimeData, String> {
    let path = playtime_file(&app)?;
    if !path.exists() {
        return Ok(PlaytimeData::default());
    }
    let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    Ok(serde_json::from_str::<PlaytimeData>(&raw).unwrap_or_default())
}

pub(crate) fn flush_instance_playtime(app: &AppHandle, instance_id: &str, add_secs: u64) {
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

pub(crate) fn record_playtime_session_only(app: &AppHandle, instance_id: &str, started_at: u64, duration_secs: u64) {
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
pub(crate) fn record_instance_playtime(app: &AppHandle, instance_id: &str, started_at: u64, duration_secs: u64) {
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

#[tauri::command]
pub fn get_launch_instance_arg() -> Option<String> {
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
pub fn create_instance_shortcut(instance_id: String, app: AppHandle) -> Result<String, String> {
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
pub fn create_instance_shortcut(_instance_id: String, _app: AppHandle) -> Result<String, String> {
    Err("Solo disponible en Windows".into())
}

#[tauri::command]
pub async fn list_instance_worlds(instance_id: String, app: AppHandle) -> Result<Vec<WorldInfo>, String> {
    tokio::task::spawn_blocking(move || list_instance_worlds_blocking(instance_id, app)).await.map_err(|e| e.to_string())?
}

pub(crate) fn list_instance_worlds_blocking(instance_id: String, app: AppHandle) -> Result<Vec<WorldInfo>, String> {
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

#[tauri::command]
pub fn list_instance_screenshots(instance_id: String, app: AppHandle) -> Result<Vec<ScreenshotInfo>, String> {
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

#[tauri::command]
pub fn list_instance_files(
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
pub fn delete_instance_entry(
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
pub async fn read_instance_log(instance_id: String, app: AppHandle) -> Result<String, String> {
    tokio::task::spawn_blocking(move || read_instance_log_blocking(instance_id, app)).await.map_err(|e| e.to_string())?
}

pub(crate) fn read_instance_log_blocking(instance_id: String, app: AppHandle) -> Result<String, String> {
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

#[tauri::command]
pub async fn sync_instance_mods(instance_id: String, app: AppHandle) -> Result<Vec<DiskModInfo>, String> {
    tokio::task::spawn_blocking(move || sync_instance_mods_blocking(instance_id, app)).await.map_err(|e| e.to_string())?
}

#[derive(Default, Clone)]
struct JarModMeta {
    mod_id: Option<String>,
    provides_ids: Vec<String>,
    depends_on_ids: Vec<String>,
    is_library_mod: bool,
}

fn is_platform_dep_id(id: &str) -> bool {
    matches!(
        id,
        "minecraft" | "java" | "fabricloader" | "quilt-loader" | "quilt_loader" | "forge" | "neoforge" | "fml" | "modloader"
    )
}

fn push_unique_id(list: &mut Vec<String>, raw: &str) {
    let clean = raw.trim().to_ascii_lowercase();
    if clean.is_empty() || is_platform_dep_id(&clean) {
        return;
    }
    if !list.iter().any(|x| x == &clean) {
        list.push(clean);
    }
}

fn parse_mods_toml_text(text: &str, meta: &mut JarModMeta, primary_only: bool) {
    let mut in_mods = false;
    let mut in_deps = false;
    let mut dep_id: Option<String> = None;
    let mut dep_required = true;
    let flush_dep = |d_id: &mut Option<String>, d_req: &mut bool, m: &mut JarModMeta| {
        if !primary_only && *d_req {
            if let Some(id) = d_id.take() {
                push_unique_id(&mut m.depends_on_ids, &id);
            }
        } else {
            *d_id = None;
        }
        *d_req = true;
    };
    for raw_line in text.lines() {
        let no_comment = raw_line.split('#').next().unwrap_or("").trim();
        if no_comment.is_empty() { continue; }
        if no_comment.starts_with('[') {
            flush_dep(&mut dep_id, &mut dep_required, meta);
            in_mods = no_comment == "[[mods]]";
            in_deps = no_comment.starts_with("[[dependencies");
            continue;
        }
        let Some((k_raw, v_raw)) = no_comment.split_once('=') else { continue; };
        let key = k_raw.trim();
        let val = v_raw.trim().trim_matches(|c| c == '"' || c == '\u{0027}');
        if in_mods && key == "modId" && !val.is_empty() {
            let norm = val.to_ascii_lowercase();
            if meta.mod_id.is_none() {
                meta.mod_id = Some(norm.clone());
            }
            push_unique_id(&mut meta.provides_ids, &norm);
        } else if in_deps {
            if key == "modId" && !val.is_empty() {
                dep_id = Some(val.to_string());
            } else if key == "mandatory" {
                dep_required = val.eq_ignore_ascii_case("true");
            } else if key == "type" {
                dep_required = val.eq_ignore_ascii_case("required");
            }
        }
    }
    flush_dep(&mut dep_id, &mut dep_required, meta);
}

fn parse_fabric_json_bytes(bytes: &[u8], meta: &mut JarModMeta, primary: bool) -> Vec<String> {
    let mut nested_jars = Vec::new();
    let Ok(v) = serde_json::from_slice::<serde_json::Value>(bytes) else { return nested_jars; };
    if let Some(id) = v["id"].as_str() {
        let norm = id.trim().to_ascii_lowercase();
        if !norm.is_empty() {
            if primary && meta.mod_id.is_none() { meta.mod_id = Some(norm.clone()); }
            push_unique_id(&mut meta.provides_ids, &norm);
        }
    }
    if let Some(prov) = v["provides"].as_array() {
        for p in prov {
            if let Some(s) = p.as_str() { push_unique_id(&mut meta.provides_ids, s); }
        }
    }
    if primary {
        for dep_key in ["depends", "requires"] {
            if let Some(obj) = v[dep_key].as_object() {
                for (k, _) in obj { push_unique_id(&mut meta.depends_on_ids, k); }
            }
        }
        if let Some(badges) = v["custom"]["modmenu"]["badges"].as_array() {
            if badges.iter().any(|b| b.as_str().map(|s| s.eq_ignore_ascii_case("library")).unwrap_or(false)) {
                meta.is_library_mod = true;
            }
        }
        if let Some(jars) = v["jars"].as_array() {
            for j in jars.iter().take(60) {
                if let Some(fpath) = j["file"].as_str() { nested_jars.push(fpath.to_string()); }
            }
        }
    }
    nested_jars
}

fn inspect_jar_mod_meta(path: &Path) -> JarModMeta {
    use std::io::{Cursor, Read};
    let mut meta = JarModMeta::default();
    let Ok(file) = fs::File::open(path) else { return meta; };
    let Ok(mut jar) = zip::ZipArchive::new(file) else { return meta; };
    let fabric_bytes: Option<Vec<u8>> = {
        if let Ok(mut entry) = jar.by_name("fabric.mod.json") {
            let mut buf = Vec::new();
            if entry.size() <= 1_048_576 && entry.read_to_end(&mut buf).is_ok() { Some(buf) } else { None }
        } else { None }
    };
    if let Some(bytes) = fabric_bytes {
        let nested = parse_fabric_json_bytes(&bytes, &mut meta, true);
        for npath in nested {
            let sub_bytes: Option<Vec<u8>> = {
                if let Ok(mut e) = jar.by_name(&npath) {
                    let mut b = Vec::new();
                    if e.size() <= 2_097_152 && e.read_to_end(&mut b).is_ok() { Some(b) } else { None }
                } else { None }
            };
            if let Some(sb) = sub_bytes {
                if let Ok(mut sub_jar) = zip::ZipArchive::new(Cursor::new(sb)) {
                    if let Ok(mut sf) = sub_jar.by_name("fabric.mod.json") {
                        let mut sbuf = Vec::new();
                        if sf.size() <= 262_144 && sf.read_to_end(&mut sbuf).is_ok() {
                            let _ = parse_fabric_json_bytes(&sbuf, &mut meta, false);
                        }
                    }
                }
            }
        }
        return meta;
    }
    let quilt_bytes: Option<Vec<u8>> = {
        if let Ok(mut entry) = jar.by_name("quilt.mod.json") {
            let mut buf = Vec::new();
            if entry.size() <= 1_048_576 && entry.read_to_end(&mut buf).is_ok() { Some(buf) } else { None }
        } else { None }
    };
    if let Some(bytes) = quilt_bytes {
        if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&bytes) {
            let ql = &v["quilt_loader"];
            if let Some(id) = ql["id"].as_str() {
                let norm = id.trim().to_ascii_lowercase();
                if !norm.is_empty() { meta.mod_id = Some(norm.clone()); push_unique_id(&mut meta.provides_ids, &norm); }
            }
            if let Some(prov) = ql["provides"].as_array() {
                for p in prov {
                    if let Some(s) = p.as_str().or_else(|| p["id"].as_str()) { push_unique_id(&mut meta.provides_ids, s); }
                }
            }
            if let Some(deps) = ql["depends"].as_array() {
                for d in deps {
                    if let Some(s) = d.as_str() {
                        push_unique_id(&mut meta.depends_on_ids, s);
                    } else if d["optional"].as_bool() != Some(true) {
                        if let Some(s) = d["id"].as_str() { push_unique_id(&mut meta.depends_on_ids, s); }
                    }
                }
            }
            if let Some(badges) = v["modmenu"]["badges"].as_array() {
                if badges.iter().any(|b| b.as_str().map(|s| s.eq_ignore_ascii_case("library")).unwrap_or(false)) {
                    meta.is_library_mod = true;
                }
            }
        }
        return meta;
    }
    for toml_name in ["META-INF/neoforge.mods.toml", "META-INF/mods.toml"] {
        let toml_text: Option<String> = {
            if let Ok(mut entry) = jar.by_name(toml_name) {
                let mut s = String::new();
                if entry.size() <= 1_048_576 && entry.read_to_string(&mut s).is_ok() { Some(s) } else { None }
            } else { None }
        };
        if let Some(txt) = toml_text {
            parse_mods_toml_text(&txt, &mut meta, false);
            let jj_bytes: Option<Vec<u8>> = {
                if let Ok(mut e) = jar.by_name("META-INF/jarjar/metadata.json") {
                    let mut b = Vec::new();
                    if e.size() <= 524_288 && e.read_to_end(&mut b).is_ok() { Some(b) } else { None }
                } else { None }
            };
            if let Some(jb) = jj_bytes {
                if let Ok(jv) = serde_json::from_slice::<serde_json::Value>(&jb) {
                    if let Some(jarr) = jv["jars"].as_array() {
                        for item in jarr.iter().take(40) {
                            let Some(sub_p) = item["path"].as_str() else { continue; };
                            let sub_bytes: Option<Vec<u8>> = {
                                if let Ok(mut se) = jar.by_name(sub_p) {
                                    let mut sb = Vec::new();
                                    if se.size() <= 2_097_152 && se.read_to_end(&mut sb).is_ok() { Some(sb) } else { None }
                                } else { None }
                            };
                            if let Some(sb) = sub_bytes {
                                if let Ok(mut sub_jar) = zip::ZipArchive::new(Cursor::new(sb)) {
                                    for sub_toml in ["META-INF/neoforge.mods.toml", "META-INF/mods.toml"] {
                                        if let Ok(mut st) = sub_jar.by_name(sub_toml) {
                                            let mut stxt = String::new();
                                            if st.size() <= 262_144 && st.read_to_string(&mut stxt).is_ok() {
                                                parse_mods_toml_text(&stxt, &mut meta, true);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            break;
        }
    }
    meta
}

fn cached_jar_mod_meta(path: &Path, meta: Option<&fs::Metadata>) -> (JarModMeta, bool) {
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, (u64, u128, JarModMeta)>>> = OnceLock::new();
    let Some(m) = meta else { return (inspect_jar_mod_meta(path), false); };
    let len = m.len();
    let mt = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_nanos()).unwrap_or(0);
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some((clen, cmt, val)) = guard.get(path) {
            if *clen == len && *cmt == mt { return (val.clone(), true); }
        }
    }
    let parsed = inspect_jar_mod_meta(path);
    if let Ok(mut guard) = cache.lock() {
        guard.insert(path.to_path_buf(), (len, mt, parsed.clone()));
    }
    (parsed, false)
}

pub(crate) fn sync_instance_mods_blocking(instance_id: String, app: AppHandle) -> Result<Vec<DiskModInfo>, String> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Mutex;
    let t0 = std::time::Instant::now();
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    let subdirs = [
        ("mods", "mod"),
        ("resourcepacks", "resourcepack"),
        ("shaderpacks", "shader"),
        ("datapacks", "datapack"),
    ];
    struct Candidate {
        path: PathBuf,
        fname: String,
        kind: &'static str,
        enabled: bool,
        is_mod_jar: bool,
        meta: Option<fs::Metadata>,
    }
    let mut candidates = Vec::new();
    for (dir_name, kind) in subdirs {
        let dir_path = game_dir.join(dir_name);
        if !dir_path.exists() { continue; }
        for entry in fs::read_dir(&dir_path).map_err(|e| e.to_string())?.flatten() {
            let path = entry.path();
            if !path.is_file() { continue; }
            let fname = entry.file_name().to_string_lossy().to_string();
            let lower = fname.to_ascii_lowercase();
            let enabled = !lower.ends_with(".disabled");
            let is_jar = lower.ends_with(".jar") || lower.ends_with(".jar.disabled");
            if is_jar || lower.ends_with(".zip") || lower.ends_with(".zip.disabled") {
                candidates.push(Candidate {
                    meta: entry.metadata().ok(),
                    path,
                    fname,
                    kind,
                    enabled,
                    is_mod_jar: kind == "mod" && is_jar,
                });
            }
        }
    }
    let workers = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(1, 8).min(candidates.len().max(1));
    let next_idx = AtomicUsize::new(0);
    let hits = AtomicUsize::new(0);
    let misses = AtomicUsize::new(0);
    let out: Mutex<Vec<(usize, DiskModInfo)>> = Mutex::new(Vec::with_capacity(candidates.len()));
    std::thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| {
                loop {
                    let idx = next_idx.fetch_add(1, Ordering::Relaxed);
                    if idx >= candidates.len() { break; }
                    let item = &candidates[idx];
                    let sha1 = item.meta.as_ref()
                        .filter(|m| m.len() <= 67_108_864)
                        .and_then(|m| cached_sha1(&item.path, m))
                        .filter(|h| !h.is_empty());
                    let jar_meta = if item.is_mod_jar {
                        let (m, hit) = cached_jar_mod_meta(&item.path, item.meta.as_ref());
                        if hit { hits.fetch_add(1, Ordering::Relaxed); } else { misses.fetch_add(1, Ordering::Relaxed); }
                        m
                    } else {
                        JarModMeta::default()
                    };
                    let info = DiskModInfo {
                        file_name: item.fname.clone(),
                        content_type: item.kind.to_string(),
                        enabled: item.enabled,
                        sha1,
                        mod_id: jar_meta.mod_id,
                        provides_ids: jar_meta.provides_ids,
                        depends_on_ids: jar_meta.depends_on_ids,
                        is_library_mod: jar_meta.is_library_mod,
                    };
                    out.lock().unwrap_or_else(|e| e.into_inner()).push((idx, info));
                }
            });
        }
    });
    let mut indexed = out.into_inner().unwrap_or_else(|e| e.into_inner());
    indexed.sort_by_key(|(idx, _)| *idx);
    let results: Vec<DiskModInfo> = indexed.into_iter().map(|(_, info)| info).collect();
    eprintln!("[NOXEN] sync_instance_mods {} -> {} items en {}ms ({} hilos, meta cache hits={}, misses={})", instance_id, results.len(), t0.elapsed().as_millis(), workers, hits.load(Ordering::Relaxed), misses.load(Ordering::Relaxed));
    Ok(results)
}

#[tauri::command]
pub fn toggle_instance_mod_file(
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

#[tauri::command]
pub fn get_instance_directory(instance_id: String, app: AppHandle) -> Result<String, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let dir = instance_game_directory(&minecraft, &instance_id)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn ensure_instance_directory(mut instance: Instance, app: AppHandle) -> Result<Instance, String> {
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
pub fn rename_instance_directory(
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

#[tauri::command]
pub fn duplicate_instance_directory(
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
pub fn delete_instance_directory(instance_id: String, app: AppHandle) -> Result<(), String> {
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

#[tauri::command]
pub async fn pick_import_file() -> Result<Option<String>, String> {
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
pub async fn pick_import_folder() -> Result<Option<String>, String> {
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
pub async fn pick_export_noxen_path(default_name: String) -> Result<Option<String>, String> {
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

pub(crate) fn parse_mmc_pack_json(raw: &[u8]) -> Option<(String, String)> {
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

pub(crate) fn parse_instance_cfg_prop(raw: &[u8], key: &str) -> Option<String> {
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

pub(crate) fn parse_instance_cfg_name(raw: &[u8]) -> Option<String> {
    parse_instance_cfg_prop(raw, "name")
}

pub(crate) fn find_folder_icon_data_url(dir: &Path) -> Option<String> {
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

pub(crate) fn find_zip_icon_data_url(archive: &mut zip::ZipArchive<fs::File>, extra_key: Option<&str>) -> Option<String> {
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

pub(crate) fn find_zip_entry_suffix(archive: &mut zip::ZipArchive<fs::File>, suffix: &str) -> Option<(String, Vec<u8>)> {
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

pub(crate) fn resolve_nested_skpack(src: &Path) -> Option<PathBuf> {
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

pub(crate) fn normalize_sk_loader(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.contains("neoforge") { "NeoForge".into() }
    else if lower.contains("forge") { "Forge".into() }
    else if lower.contains("fabric") { "Fabric".into() }
    else if lower.contains("quilt") { "Quilt".into() }
    else { "Vanilla".into() }
}

#[tauri::command]
pub fn inspect_import_source(path: String) -> Result<ImportInspection, String> {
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
        let zip_icon = meta["custom_icon_data_url"].as_str().map(String::from).or_else(|| find_zip_icon_data_url(&mut archive, None));
        return Ok(crate::noxen_pack::inspect_noxen_zip(&mut archive, &meta, path, &fallback_name, zip_icon));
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

pub(crate) fn extract_zip_with_strip(archive: &mut zip::ZipArchive<fs::File>, dest_dir: &Path, prefixes: &[&str]) -> Result<(), String> {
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
pub async fn import_instance_package(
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
    let mut restored_loader_version: Option<String> = None;
    let mut failed_files: Vec<ImportFailedItem> = Vec::new();
    let mut manual_downloads: Vec<ImportManualItem> = Vec::new();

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
                let (format_ver, zip_icon, meta_opt) = {
                    let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
                    let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
                    let icon_found = if restored_icon.is_none() { find_zip_icon_data_url(&mut archive, None) } else { None };
                    let meta_parsed = find_zip_entry_suffix(&mut archive, "noxen.instance.json")
                        .and_then(|(_, raw)| serde_json::from_slice::<serde_json::Value>(&raw).ok());
                    let ver = meta_parsed.as_ref().and_then(|m| m["format_version"].as_u64()).unwrap_or(1);
                    if ver < 2 {
                        if let Some(ref meta) = meta_parsed {
                            if restored_icon.is_none() { restored_icon = meta["custom_icon_data_url"].as_str().map(String::from); }
                            if restored_preset.is_none() { restored_preset = meta["icon_preset"].as_str().map(String::from); }
                            if !meta["content_metadata"].is_null() { content_metadata = Some(meta["content_metadata"].clone()); }
                            if !meta["modpack_meta"].is_null() { modpack_meta = Some(meta["modpack_meta"].clone()); }
                        }
                        if restored_icon.is_none() { restored_icon = icon_found.clone(); }
                        extract_zip_with_strip(&mut archive, &game_directory, &["files/"])?;
                    }
                    (ver, icon_found, meta_parsed)
                };
                if format_ver >= 2 {
                    let meta = meta_opt.ok_or("noxen.instance.json inválido")?;
                    if restored_icon.is_none() { restored_icon = zip_icon; }
                    if restored_preset.is_none() { restored_preset = meta["icon_preset"].as_str().map(String::from); }
                    if restored_loader_version.is_none() { restored_loader_version = meta["loader_version"].as_str().map(String::from); }
                    let v2_res = crate::noxen_pack::import_noxen_v2(archive_src, &game_directory, &meta, &api_key, &app).await?;
                    if v2_res.content_metadata.is_some() { content_metadata = v2_res.content_metadata; }
                    if v2_res.modpack_meta.is_some() { modpack_meta = v2_res.modpack_meta; }
                    failed_files = v2_res.failed_files;
                    manual_downloads = v2_res.manual_downloads;
                }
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
        "loader_version": restored_loader_version,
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
    let mut msg = format!("Instancia \"{}\" ({} {}) importada correctamente.", clean_name, final_loader, final_version);
    if !failed_files.is_empty() || !manual_downloads.is_empty() {
        msg = format!(
            "Instancia \"{}\" importada ({} fallidos, {} manuales).",
            clean_name,
            failed_files.len(),
            manual_downloads.len()
        );
    }
    Ok(ImportedInstanceResult {
        instance: new_instance,
        installed_files,
        content_metadata,
        modpack_meta,
        custom_icon_data_url: restored_icon,
        message: msg,
        failed_files,
        manual_downloads,
    })
}

pub(crate) fn write_dir_to_zip(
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

#[derive(Clone, Debug, Serialize)]
pub struct AllScreenshotItem { pub instance_id: String, pub instance_name: String, pub name: String, pub path: String, pub modified_secs: u64 }

#[tauri::command]
pub fn list_all_screenshots(app: AppHandle) -> Result<Vec<AllScreenshotItem>, String> {
    let list = load_instances(app.clone())?;
    let mut out = Vec::new();
    for inst in list {
        for s in list_instance_screenshots(inst.id.clone(), app.clone()).unwrap_or_default() {
            out.push(AllScreenshotItem { instance_id: inst.id.clone(), instance_name: inst.name.clone(), name: s.name, path: s.path, modified_secs: s.modified_secs });
        }
    }
    out.sort_by(|a, b| b.modified_secs.cmp(&a.modified_secs));
    Ok(out)
}

#[tauri::command]
pub fn read_screenshot_data_url(path: String, app: AppHandle) -> Result<String, String> {
    use base64::Engine as _;
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let mc_canon = fs::canonicalize(root.join(".minecraft")).map_err(|_| "Carpeta de Minecraft no disponible.".to_string())?;
    let tgt = fs::canonicalize(PathBuf::from(&path)).map_err(|_| "Captura no encontrada.".to_string())?;
    if !tgt.starts_with(&mc_canon) || !tgt.is_file() { return Err("Ruta de captura no permitida.".into()); }
    let in_shots = tgt.parent().and_then(|p| p.file_name()).and_then(|n| n.to_str()).map(|s| s.eq_ignore_ascii_case("screenshots")).unwrap_or(false);
    if !in_shots { return Err("Solo se permiten archivos dentro de screenshots/.".into()); }
    let ext = tgt.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let mime = match ext.as_str() { "png" => "image/png", "jpg" | "jpeg" => "image/jpeg", "webp" => "image/webp", _ => return Err("Formato de imagen no soportado.".into()) };
    let meta = fs::metadata(&tgt).map_err(|e| e.to_string())?;
    if meta.len() == 0 || meta.len() > 15_000_000 { return Err("Tamaño de captura no válido.".into()); }
    let bytes = fs::read(&tgt).map_err(|e| e.to_string())?;
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes)))
}

pub(crate) fn create_shared_instance_dir(app: &AppHandle, name: &str) -> Result<(String, PathBuf), String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let folder_name = unique_folder_name(&minecraft, name, None);
    let game_dir = minecraft.join("instances").join(&folder_name);
    fs::create_dir_all(&game_dir).map_err(|e| e.to_string())?;
    Ok((folder_name, game_dir))
}

#[tauri::command]
pub async fn export_instance_noxen(
    instance_id: String,
    output_path: String,
    export_name: Option<String>,
    icon_preset: Option<String>,
    include_saves: bool,
    include_screenshots: bool,
    custom_icon_data_url: Option<String>,
    content_metadata: Option<serde_json::Value>,
    modpack_meta: Option<serde_json::Value>,
    full_mode: Option<bool>,
    api_key: Option<String>,
    app: AppHandle,
) -> Result<String, String> {
    let instances = load_instances(app.clone())?;
    let inst = instances.iter().find(|i| i.id == instance_id).ok_or("Instancia no encontrada")?.clone();
    let final_name = export_name.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or(&inst.name).to_string();
    let final_preset = icon_preset.or(inst.icon_preset.clone());
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_dir = instance_game_directory(&minecraft, &instance_id)?;
    crate::noxen_pack::export_instance_noxen_v2(
        inst,
        game_dir,
        output_path,
        final_name,
        final_preset,
        include_saves,
        include_screenshots,
        custom_icon_data_url,
        content_metadata,
        modpack_meta,
        full_mode.unwrap_or(false),
        api_key,
        app,
    )
    .await
}

#[tauri::command]
pub fn sync_instance_folder_meta(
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
pub fn get_instance_folder_icons(app: AppHandle) -> Result<std::collections::HashMap<String, String>, String> {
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
pub fn open_folder_in_explorer(path: String) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    if target.as_os_str().is_empty() {
        return Err("Ruta de carpeta vacía".into());
    }
    if !target.exists() {
        fs::create_dir_all(&target).map_err(|e| format!("No se pudo crear la carpeta: {e}"))?;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        Command::new("explorer.exe").arg(&target).creation_flags(0x08000000).spawn().map_err(|e| format!("No se pudo abrir el explorador: {e}"))?;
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
pub fn open_instance_folder_in_explorer(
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

#[tauri::command]
pub fn get_instance_options_status(instance_id: String, app: AppHandle) -> Result<bool, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let game_dir = instance_game_directory(&root.join(".minecraft"), &instance_id)?;
    Ok(game_dir.join("options.txt").is_file())
}

#[tauri::command]
pub fn copy_instance_options_txt(source_id: String, target_id: String, app: AppHandle) -> Result<(), String> {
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

#[tauri::command]
pub fn read_instance_keybinds(instance_id: String, app: AppHandle) -> Result<InstanceKeybindsPayload, String> {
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
pub fn save_instance_keybinds(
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
