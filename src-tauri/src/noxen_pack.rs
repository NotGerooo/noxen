use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager};

use crate::models::{ImportFailedItem, ImportInspection, ImportManualItem, Instance};
use crate::stores::load_launcher_settings;
use crate::utils::{cf_apply_auth, cf_base_url, decode_base64_data, should_skip_root_dir};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoxenPackFile {
    pub path: String,
    #[serde(rename = "type")]
    pub file_type: String,
    pub source: String,
    pub project_id: String,
    pub file_id: String,
    pub sha1: String,
    pub size: u64,
    pub enabled: bool,
}

pub(crate) const MAX_LOCAL_MOD_BYTES: u64 = 52_428_800;

pub struct NoxenV2ImportResult {
    pub content_metadata: Option<serde_json::Value>,
    pub modpack_meta: Option<serde_json::Value>,
    pub failed_files: Vec<ImportFailedItem>,
    pub manual_downloads: Vec<ImportManualItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LocalModCandidate {
    pub file_name: String,
    pub path: String,
    pub sha1: String,
    pub size: u64,
    pub enabled: bool,
    pub too_large: bool,
    pub supported: bool,
    pub reason: Option<String>,
}

pub(crate) struct LocalModUploadSpec {
    pub file: NoxenPackFile,
    pub abs_path: PathBuf,
    pub file_name: String,
}

pub(crate) struct LocalModAuth {
    pub supabase_url: String,
    pub api_key: String,
    pub access_token: String,
    pub owner_id: String,
}

struct ScannedLocalFile {
    actual_rel: String,
    clean_rel: String,
    file_type: String,
    file_name: String,
    abs_path: PathBuf,
    sha1: String,
    size: u64,
    enabled: bool,
}

pub(crate) fn is_safe_rel_path(rel: &str) -> bool {
    if rel.is_empty() || rel.len() > 240 || rel.contains(':') || rel.starts_with('/') || rel.starts_with('\\') || rel.contains('\0') { return false; }
    let low = rel.to_ascii_lowercase();
    if low.contains("%2e") || low.contains("%2f") || low.contains("%5c") || rel.chars().any(|c| c.is_control()) { return false; }
    let norm = rel.replace('\\', "/");
    if norm.contains("..") || norm.contains("//") || norm.ends_with('/') { return false; }
    for seg in norm.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." || seg.ends_with('.') || seg.ends_with(' ') { return false; }
        let stem = seg.split('.').next().unwrap_or("").to_ascii_uppercase();
        if matches!(stem.as_str(), "CON"|"PRN"|"AUX"|"NUL"|"COM1"|"COM2"|"COM3"|"COM4"|"COM5"|"COM6"|"COM7"|"COM8"|"COM9"|"LPT1"|"LPT2"|"LPT3"|"LPT4"|"LPT5"|"LPT6"|"LPT7"|"LPT8"|"LPT9") { return false; }
    }
    let p = Path::new(&norm);
    !p.is_absolute() && p.components().all(|c| matches!(c, Component::Normal(_)))
}

pub(crate) fn is_allowed_download_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else { return false; };
    let authority = rest.split(['/', '?', '#', '\\']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') || authority.contains(':') { return false; }
    let host = authority.to_ascii_lowercase();
    host == "cdn.modrinth.com" || host.ends_with(".modrinth.com")
        || host == "edge.forgecdn.net" || host == "mediafilez.forgecdn.net" || host == "media.forgecdn.net"
        || host.ends_with(".forgecdn.net") || host.ends_with(".curseforge.com")
}

fn compute_sha1_and_size(path: &Path) -> Result<(String, u64), String> {
    let mut f = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hasher = Sha1::new();
    let mut buf = [0u8; 65536];
    let mut size = 0u64;
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        size += n as u64;
    }
    let hex: String = hasher.finalize().iter().map(|b| format!("{:02x}", b)).collect();
    Ok((hex, size))
}

fn json_id_str(v: &serde_json::Value) -> Option<String> {
    if let Some(s) = v.as_str() {
        let t = s.trim();
        if !t.is_empty() {
            return Some(t.to_string());
        }
    }
    v.as_u64().map(|n| n.to_string())
}

fn format_bytes_human(bytes: u64) -> String {
    if bytes < 1024 {
        format!("{} B", bytes)
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.2} MB", bytes as f64 / (1024.0 * 1024.0))
    }
}

pub(crate) fn inspect_noxen_zip(
    archive: &mut zip::ZipArchive<fs::File>,
    meta: &serde_json::Value,
    path: String,
    fallback_name: &str,
    zip_icon: Option<String>,
) -> ImportInspection {
    let format_ver = meta["format_version"].as_u64().unwrap_or(1);
    let mut zip_mods_count = 0usize;
    let mut has_saves = false;
    for i in 0..archive.len() {
        if let Ok(e) = archive.by_index(i) {
            if e.is_dir() {
                continue;
            }
            let n = e.name().replace("\\", "/");
            let low = n.to_ascii_lowercase();
            if low.contains("/mods/") && (low.ends_with(".jar") || low.ends_with(".jar.disabled")) {
                zip_mods_count += 1;
            }
            if low.contains("/saves/") {
                has_saves = true;
            }
        }
    }
    let json_mods_count = if format_ver >= 2 {
        meta["files"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter(|f| f["type"].as_str().unwrap_or("mod") == "mod")
                    .count()
            })
            .unwrap_or(0)
    } else {
        0
    };
    let mods_count = if format_ver >= 2 {
        json_mods_count + zip_mods_count
    } else {
        zip_mods_count
    };
    ImportInspection {
        path,
        is_dir: false,
        format: "noxen".into(),
        format_label: if format_ver >= 2 {
            "Paquete NOXEN v2 (.noxen)".into()
        } else {
            "Paquete NOXEN (.noxen)".into()
        },
        suggested_name: meta["name"].as_str().unwrap_or(fallback_name).to_string(),
        mc_version: meta["version"].as_str().unwrap_or("1.21.4").to_string(),
        loader: meta["loader"].as_str().unwrap_or("Vanilla").to_string(),
        mods_count,
        has_saves,
        icon_preset: meta["icon_preset"].as_str().map(String::from),
        custom_icon_data_url: zip_icon,
        needs_version_confirm: false,
    }
}

fn scan_content_dirs(game_dir: &Path) -> Vec<ScannedLocalFile> {
    let mut out = Vec::new();
    for (dir_name, file_type) in [
        ("mods", "mod"),
        ("resourcepacks", "resourcepack"),
        ("shaderpacks", "shader"),
    ] {
        let dir = game_dir.join(dir_name);
        let Ok(entries) = fs::read_dir(&dir) else { continue; };
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_file() {
                continue;
            }
            let fname = entry.file_name().to_string_lossy().to_string();
            if fname.starts_with(".") {
                continue;
            }
            let Ok((sha1, size)) = compute_sha1_and_size(&p) else { continue; };
            let enabled = !fname.to_ascii_lowercase().ends_with(".disabled");
            let clean_name = if enabled {
                fname.clone()
            } else {
                fname[..fname.len() - ".disabled".len()].to_string()
            };
            out.push(ScannedLocalFile {
                actual_rel: format!("{}/{}", dir_name, fname),
                clean_rel: format!("{}/{}", dir_name, clean_name),
                file_type: file_type.to_string(),
                file_name: clean_name,
                abs_path: p,
                sha1,
                size,
                enabled,
            });
        }
    }
    out
}

fn detect_loader_version(game_dir: &Path, modpack_meta: &Option<serde_json::Value>) -> Option<String> {
    if let Some(m) = modpack_meta {
        if let Some(v) = m["loaderVersion"].as_str().or_else(|| m["loader_version"].as_str()) {
            let t = v.trim();
            if !t.is_empty() {
                return Some(t.to_string());
            }
        }
    }
    if let Ok(raw) = fs::read(game_dir.join("noxen.instance.json")) {
        if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&raw) {
            if let Some(lv) = v["loader_version"].as_str() {
                let t = lv.trim();
                if !t.is_empty() {
                    return Some(t.to_string());
                }
            }
        }
    }
    None
}

fn write_allowed_overrides(
    writer: &mut zip::ZipWriter<fs::File>,
    game_dir: &Path,
    include_saves: bool,
    include_screenshots: bool,
) -> Result<(), String> {
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let mut dirs = vec!["config", "defaultconfigs", "kubejs", "scripts"];
    if include_saves {
        dirs.push("saves");
    }
    if include_screenshots {
        dirs.push("screenshots");
    }
    for d in dirs {
        let p = game_dir.join(d);
        if p.is_dir() {
            write_subdir_recursive(writer, &p, &format!("files/{}", d), opts)?;
        }
    }
    let options_txt = game_dir.join("options.txt");
    if options_txt.is_file() {
        if let Ok(mut f) = fs::File::open(&options_txt) {
            writer.start_file("files/options.txt", opts).map_err(|e| e.to_string())?;
            std::io::copy(&mut f, writer).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn write_subdir_recursive(
    writer: &mut zip::ZipWriter<fs::File>,
    src_dir: &Path,
    zip_prefix: &str,
    opts: zip::write::SimpleFileOptions,
) -> Result<(), String> {
    for entry in fs::read_dir(src_dir).map_err(|e| e.to_string())?.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let zip_path = format!("{}/{}", zip_prefix, name);
        if p.is_dir() {
            write_subdir_recursive(writer, &p, &zip_path, opts)?;
        } else if p.is_file() {
            if let Ok(mut f) = fs::File::open(&p) {
                writer.start_file(&zip_path, opts).map_err(|e| e.to_string())?;
                std::io::copy(&mut f, writer).map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

async fn resolve_noxen_v2_files(game_dir: &Path, content_metadata: Option<serde_json::Value>, full_mode: bool, api_key: Option<String>, app: &AppHandle) -> Result<(Vec<NoxenPackFile>, Vec<ScannedLocalFile>), String> {
    let client = app.state::<reqwest::Client>().inner().clone();
    let scan_dir = game_dir.to_path_buf();
    let scanned = tokio::task::spawn_blocking(move || scan_content_dirs(&scan_dir)).await.map_err(|e| e.to_string())?;
    let mut manifest_files: Vec<NoxenPackFile> = Vec::new();
    let mut bundled_files: Vec<ScannedLocalFile> = Vec::new();

    if full_mode {
        bundled_files = scanned;
    } else if !scanned.is_empty() {
        let mut modrinth_map: HashMap<String, (String, String)> = HashMap::new();
        let all_hashes: Vec<String> = scanned.iter().map(|s| s.sha1.clone()).collect();
        for chunk in all_hashes.chunks(150) {
            let resp = client
                .post("https://api.modrinth.com/v2/version_files")
                .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
                .json(&serde_json::json!({ "hashes": chunk, "algorithm": "sha1" }))
                .send()
                .await
                .map_err(|e| format!("No se pudo consultar Modrinth. Se cancela para no tratar mods como locales: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Modrinth respondió HTTP {}. Se cancela para no tratar mods como locales.", resp.status()));
            }
            let map = resp.json::<HashMap<String, serde_json::Value>>().await
                .map_err(|e| format!("Respuesta inválida de Modrinth: {e}"))?;
            for (h, val) in map {
                if let (Some(pid), Some(vid)) = (val["project_id"].as_str(), val["id"].as_str()) {
                    modrinth_map.insert(h.to_ascii_lowercase(), (pid.to_string(), vid.to_string()));
                }
            }
        }

        struct CfMetaEntry {
            project_id: String,
            file_id: u64,
            sha1: Option<String>,
            file_name: Option<String>,
        }
        let mut cf_entries: Vec<CfMetaEntry> = Vec::new();
        if let Some(arr) = content_metadata.as_ref().and_then(|v| v.as_array()) {
            for item in arr {
                let src = item["source"].as_str().unwrap_or("");
                let pid = json_id_str(&item["curseforgeId"]).or_else(|| {
                    if src == "curseforge" {
                        json_id_str(&item["projectId"])
                    } else {
                        None
                    }
                });
                let fid = json_id_str(&item["versionId"]).and_then(|s| s.parse::<u64>().ok());
                if let (Some(pid), Some(fid)) = (pid, fid) {
                    cf_entries.push(CfMetaEntry {
                        project_id: pid,
                        file_id: fid,
                        sha1: item["sha1"].as_str().map(|s| s.to_ascii_lowercase()),
                        file_name: item["fileName"].as_str().map(|s| s.to_ascii_lowercase()),
                    });
                }
            }
        }

        let mut candidate_cf_ids: Vec<u64> = Vec::new();
        for f in &scanned {
            if modrinth_map.contains_key(&f.sha1) {
                continue;
            }
            let f_low = f.file_name.to_ascii_lowercase();
            let f_act_low = Path::new(&f.actual_rel)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            for c in &cf_entries {
                let sha_ok = c.sha1.as_deref() == Some(f.sha1.as_str());
                let name_ok = c.file_name.as_deref() == Some(f_low.as_str())
                    || c.file_name.as_deref() == Some(f_act_low.as_str());
                if sha_ok || name_ok {
                    candidate_cf_ids.push(c.file_id);
                }
            }
        }
        candidate_cf_ids.sort_unstable();
        candidate_cf_ids.dedup();

        let mut cf_verified_by_sha: HashMap<String, (String, String)> = HashMap::new();
        if !candidate_cf_ids.is_empty() {
            let batch_url = format!("{}/mods/files", cf_base_url(&api_key));
            for chunk in candidate_cf_ids.chunks(100) {
                let resp = cf_apply_auth(
                    client.post(&batch_url).json(&serde_json::json!({ "fileIds": chunk })),
                    &api_key,
                )
                .send()
                .await
                .map_err(|e| format!("No se pudo consultar CurseForge. Se cancela para no tratar mods como locales: {e}"))?;
                if !resp.status().is_success() {
                    return Err(format!("CurseForge respondió HTTP {}. Se cancela para no tratar mods como locales.", resp.status()));
                }
                let body = resp.json::<serde_json::Value>().await
                    .map_err(|e| format!("Respuesta inválida de CurseForge: {e}"))?;
                let items = body["data"].as_array()
                    .ok_or_else(|| "Respuesta de CurseForge sin campo data. Se cancela para no tratar mods como locales.".to_string())?;
                for it in items {
                    let fid = it["id"].as_u64();
                    let mid = it["modId"].as_u64();
                    let sha = it["hashes"].as_array().and_then(|hs| {
                        hs.iter()
                            .find(|h| h["algo"].as_u64() == Some(1))
                            .and_then(|h| h["value"].as_str())
                            .map(|s| s.to_ascii_lowercase())
                    });
                    if let (Some(fid), Some(mid), Some(sha)) = (fid, mid, sha) {
                        cf_verified_by_sha.insert(sha, (mid.to_string(), fid.to_string()));
                    }
                }
            }
        }

        for f in scanned {
            if let Some((pid, fid)) = modrinth_map.get(&f.sha1) {
                manifest_files.push(NoxenPackFile {
                    path: f.clean_rel,
                    file_type: f.file_type,
                    source: "modrinth".into(),
                    project_id: pid.clone(),
                    file_id: fid.clone(),
                    sha1: f.sha1,
                    size: f.size,
                    enabled: f.enabled,
                });
            } else if let Some((pid, fid)) = cf_verified_by_sha.get(&f.sha1) {
                manifest_files.push(NoxenPackFile {
                    path: f.clean_rel,
                    file_type: f.file_type,
                    source: "curseforge".into(),
                    project_id: pid.clone(),
                    file_id: fid.clone(),
                    sha1: f.sha1,
                    size: f.size,
                    enabled: f.enabled,
                });
            } else {
                bundled_files.push(f);
            }
        }
    }

    Ok((manifest_files, bundled_files))
}

fn try_fast_manifest_from_meta(game_dir: &Path, content_metadata: &Option<serde_json::Value>) -> Option<Vec<NoxenPackFile>> {
    let arr = content_metadata.as_ref()?.as_array()?;
    let mut meta_map: HashMap<String, (String, String, String, String)> = HashMap::new();
    for it in arr {
        let src = it["source"].as_str().unwrap_or("").to_ascii_lowercase();
        if src != "modrinth" && src != "curseforge" { continue; }
        let pid = if src == "curseforge" { json_id_str(&it["curseforgeId"]).or_else(|| json_id_str(&it["projectId"])) } else { json_id_str(&it["projectId"]) };
        let fid = json_id_str(&it["versionId"]);
        let sha = it["sha1"].as_str().unwrap_or("").to_ascii_lowercase();
        let fname = it["fileName"].as_str().unwrap_or("").trim().to_ascii_lowercase();
        if let (Some(pid), Some(fid)) = (pid, fid) {
            let ids_ok = if src == "curseforge" { (1..=16).contains(&pid.len()) && (1..=16).contains(&fid.len()) && pid.bytes().all(|b| b.is_ascii_digit()) && fid.bytes().all(|b| b.is_ascii_digit()) } else { (1..=64).contains(&pid.len()) && (1..=64).contains(&fid.len()) && pid.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_'|'-')) && fid.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_'|'-')) };
            if ids_ok && !fname.is_empty() && (sha.is_empty() || (sha.len() == 40 && sha.bytes().all(|b| b.is_ascii_hexdigit()))) {
                let base = fname.rsplit(['/', '\\']).next().unwrap_or(&fname);
                let clean_fn = base.strip_suffix(".disabled").unwrap_or(base).to_string();
                meta_map.insert(clean_fn, (src, pid, fid, sha));
            }
        }
    }
    let mut out = Vec::new();
    for (dir_name, file_type) in [("mods", "mod"), ("resourcepacks", "resourcepack"), ("shaderpacks", "shader")] {
        let dir = game_dir.join(dir_name);
        let Ok(entries) = fs::read_dir(&dir) else { continue; };
        for entry in entries.flatten() {
            let p = entry.path(); if !p.is_file() { continue; }
            let fname = entry.file_name().to_string_lossy().to_string();
            if fname.starts_with('.') { continue; }
            let low = fname.to_ascii_lowercase();
            let enabled = !low.ends_with(".disabled");
            let clean_name = if enabled { fname.clone() } else { fname[..fname.len() - ".disabled".len()].to_string() };
            let key = clean_name.to_ascii_lowercase();
            let Some((source, project_id, file_id, sha1)) = meta_map.get(&key) else { return None; };
            let clean_rel = format!("{dir_name}/{clean_name}");
            if !is_safe_rel_path(&clean_rel) { continue; }
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            out.push(NoxenPackFile { path: clean_rel, file_type: file_type.into(), source: source.clone(), project_id: project_id.clone(), file_id: file_id.clone(), sha1: sha1.clone(), size, enabled });
        }
    }
    Some(out)
}

pub(crate) fn is_valid_local_mod_path(rel: &str) -> bool {
    if !is_safe_rel_path(rel) || rel.contains("/.") { return false; }
    let Some(name) = rel.strip_prefix("mods/") else { return false; };
    !name.is_empty() && !name.contains('/') && name.to_ascii_lowercase().ends_with(".jar")
}

pub(crate) async fn classify_shared_files_v2(
    game_dir: &Path,
    content_metadata: Option<serde_json::Value>,
    api_key: Option<String>,
    app: &AppHandle,
) -> Result<(Vec<NoxenPackFile>, Vec<LocalModUploadSpec>, Vec<LocalModCandidate>, Vec<LocalModCandidate>), String> {
    if let Some(fast) = try_fast_manifest_from_meta(game_dir, &content_metadata) {
        return Ok((fast, Vec::new(), Vec::new(), Vec::new()));
    }
    let (manifest_files, bundled) = resolve_noxen_v2_files(game_dir, content_metadata, false, api_key, app).await?;
    let mut local_uploads = Vec::new();
    let mut oversized = Vec::new();
    let mut skipped_other = Vec::new();
    for b in bundled {
        let sha_low = b.sha1.to_ascii_lowercase();
        let is_mod_jar = b.file_type == "mod" && is_valid_local_mod_path(&b.clean_rel);
        if !is_mod_jar {
            skipped_other.push(LocalModCandidate {
                file_name: b.file_name, path: b.clean_rel, sha1: sha_low, size: b.size, enabled: b.enabled,
                too_large: false, supported: false, reason: Some("Solo se suben mods/*.jar locales".into()),
            });
            continue;
        }
        if b.size == 0 {
            skipped_other.push(LocalModCandidate {
                file_name: b.file_name, path: b.clean_rel, sha1: sha_low, size: 0, enabled: b.enabled,
                too_large: false, supported: false, reason: Some("Archivo vacío".into()),
            });
            continue;
        }
        if b.size > MAX_LOCAL_MOD_BYTES {
            oversized.push(LocalModCandidate {
                file_name: b.file_name, path: b.clean_rel, sha1: sha_low, size: b.size, enabled: b.enabled,
                too_large: true, supported: false, reason: Some("Supera el límite de 50 MB".into()),
            });
            continue;
        }
        let pf = NoxenPackFile {
            path: b.clean_rel,
            file_type: "mod".into(),
            source: "local".into(),
            project_id: "local".into(),
            file_id: sha_low.clone(),
            sha1: sha_low,
            size: b.size,
            enabled: b.enabled,
        };
        local_uploads.push(LocalModUploadSpec { file: pf, abs_path: b.abs_path, file_name: b.file_name });
    }
    Ok((manifest_files, local_uploads, oversized, skipped_other))
}

pub(crate) fn build_manifest_json_v2(inst: &Instance, game_dir: &Path, modpack_meta: &Option<serde_json::Value>, manifest_files: &[NoxenPackFile]) -> serde_json::Value {
    let loader_version = detect_loader_version(game_dir, modpack_meta);
    let mut manifest = serde_json::json!({ "format": "noxen-instance", "format_version": 2, "name": inst.name.trim(), "version": inst.version.trim(), "loader": inst.loader.trim(), "icon_preset": inst.icon_preset, "files": manifest_files, "exported_at": std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) });
    if let Some(lv) = loader_version { manifest["loader_version"] = serde_json::Value::String(lv); }
    manifest
}

pub(crate) async fn export_instance_noxen_v2(
    inst: Instance, game_dir: PathBuf, output_path: String, final_name: String, final_preset: Option<String>,
    include_saves: bool, include_screenshots: bool, custom_icon_data_url: Option<String>,
    content_metadata: Option<serde_json::Value>, modpack_meta: Option<serde_json::Value>,
    full_mode: bool, api_key: Option<String>, app: AppHandle,
) -> Result<String, String> {
    let (manifest_files, bundled_files) = resolve_noxen_v2_files(&game_dir, content_metadata, full_mode, api_key, &app).await?;
    let linked_count = manifest_files.len();
    let bundled_count = bundled_files.len();
    let bundled_bytes: u64 = bundled_files.iter().map(|b| b.size).sum();
    let loader_version = detect_loader_version(&game_dir, &modpack_meta);

    let out_path_clone = output_path.clone();
    let name_clone = final_name.clone();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        let out_file = fs::File::create(&out_path_clone)
            .map_err(|e| format!("No se pudo crear el archivo .noxen: {e}"))?;
        let mut writer = zip::ZipWriter::new(out_file);
        let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

        let mut manifest = serde_json::json!({
            "format": "noxen-instance",
            "format_version": 2,
            "name": name_clone,
            "version": inst.version,
            "loader": inst.loader,
            "icon_preset": final_preset,
            "files": manifest_files,
            "exported_at": std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0)
        });
        if let Some(lv) = loader_version {
            manifest["loader_version"] = serde_json::Value::String(lv);
        }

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
            write_allowed_overrides(&mut writer, &game_dir, include_saves, include_screenshots)?;
        }

        for b in &bundled_files {
            if is_safe_rel_path(&b.actual_rel) && b.abs_path.is_file() {
                if let Ok(mut f) = fs::File::open(&b.abs_path) {
                    let zip_p = format!("files/{}", b.actual_rel);
                    writer.start_file(&zip_p, opts).map_err(|e| e.to_string())?;
                    std::io::copy(&mut f, &mut writer).map_err(|e| e.to_string())?;
                }
            }
        }

        writer.finish().map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;

    if full_mode {
        Ok(format!(
            "Instancia \"{}\" exportada en {} (modo completo: {} archivos incluidos, {})",
            final_name,
            output_path,
            bundled_count,
            format_bytes_human(bundled_bytes)
        ))
    } else if bundled_count == 0 {
        Ok(format!(
            "Instancia \"{}\" exportada en {} (ligero: {} vinculados, 0 archivos locales en el ZIP)",
            final_name, output_path, linked_count
        ))
    } else {
        Ok(format!(
            "Instancia \"{}\" exportada en {} (ligero: {} vinculados; {} no encontrados en el ZIP, {})",
            final_name,
            output_path,
            linked_count,
            bundled_count,
            format_bytes_human(bundled_bytes)
        ))
    }
}

fn extract_v2_overrides(archive_src: &Path, dest_dir: &Path) -> Result<(), String> {
    let f = fs::File::open(archive_src).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let raw_name = entry.name().replace("\\", "/");
        let Some(rest) = raw_name.strip_prefix("files/") else { continue; };
        let rel_clean = rest.trim_start_matches("/");
        if rel_clean.is_empty() || !is_safe_rel_path(rel_clean) {
            continue;
        }
        if matches!(
            rel_clean,
            "noxen.instance.json" | "icon.png" | "servers.dat" | "accounts.json"
        ) {
            continue;
        }
        let top = rel_clean.split("/").next().unwrap_or("");
        let top_low = top.to_ascii_lowercase();
        if should_skip_root_dir(top) || top_low.starts_with("accounts") || top_low == "servers.dat" {
            continue;
        }
        let dest = dest_dir.join(Path::new(rel_clean));
        if entry.is_dir() {
            fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        } else {
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut out = fs::File::create(&dest).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

struct DownloadTaskSpec {
    file: NoxenPackFile,
    url: String,
    dest_path: PathBuf,
    display_name: String,
}

async fn download_one_verified(client: reqwest::Client, spec: DownloadTaskSpec) -> Result<serde_json::Value, ImportFailedItem> {
    if !is_allowed_download_url(&spec.url) {
        return Err(ImportFailedItem {
            name: spec.display_name,
            path: spec.file.path,
            reason: "URL bloqueada por política de seguridad".into(),
        });
    }
    let mut last_err = String::new();
    for attempt in 0..3u64 {
        if attempt > 0 {
            tokio::time::sleep(std::time::Duration::from_millis(600 * attempt)).await;
        }
        let resp = match client
            .get(&spec.url)
            .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };
        if resp.status().is_redirection() || !is_allowed_download_url(resp.url().as_str()) {
            return Err(ImportFailedItem { name: spec.display_name, path: spec.file.path, reason: "Redirección bloqueada por política de seguridad".into() });
        }
        if !resp.status().is_success() {
            last_err = format!("HTTP {}", resp.status().as_u16());
            continue;
        }
        let bytes = match resp.bytes().await {
            Ok(b) => b,
            Err(e) => {
                last_err = e.to_string();
                continue;
            }
        };
        if !spec.file.sha1.is_empty() {
            let actual_sha: String = Sha1::digest(&bytes).iter().map(|b| format!("{:02x}", b)).collect();
            if !actual_sha.eq_ignore_ascii_case(&spec.file.sha1) {
                last_err = "SHA-1 no coincide".into();
                continue;
            }
        }
        if let Some(parent) = spec.dest_path.parent() {
            if let Err(e) = fs::create_dir_all(parent) {
                last_err = e.to_string();
                continue;
            }
        }
        if let Err(e) = fs::write(&spec.dest_path, &bytes) {
            last_err = e.to_string();
            continue;
        }
        let fname = spec
            .dest_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&spec.display_name)
            .to_string();
        return Ok(serde_json::json!({
            "id": format!("nx-{}-{}", spec.file.source, spec.file.file_id),
            "projectId": spec.file.project_id,
            "curseforgeId": if spec.file.source == "curseforge" { serde_json::Value::String(spec.file.project_id.clone()) } else { serde_json::Value::Null },
            "versionId": spec.file.file_id,
            "source": spec.file.source,
            "name": spec.display_name,
            "author": if spec.file.source == "curseforge" { "CurseForge" } else { "Modrinth" },
            "versionLabel": "NOXEN v2",
            "fileName": fname,
            "enabled": spec.file.enabled,
            "type": spec.file.file_type,
            "iconUrl": serde_json::Value::Null,
            "sha1": spec.file.sha1
        }));
    }
    Err(ImportFailedItem {
        name: spec.display_name,
        path: spec.file.path,
        reason: last_err,
    })
}

pub(crate) async fn import_noxen_v2(archive_src: &Path, game_directory: &Path, meta: &serde_json::Value, api_key: &Option<String>, app: &AppHandle) -> Result<NoxenV2ImportResult, String> {
    let src_owned = archive_src.to_path_buf();
    let dst_owned = game_directory.to_path_buf();
    tokio::task::spawn_blocking(move || extract_v2_overrides(&src_owned, &dst_owned)).await.map_err(|e| e.to_string())??;
    import_noxen_v2_manifest_only(game_directory, meta, api_key, app).await
}

async fn download_local_mod_verified(client: reqwest::Client, auth: &LocalModAuth, pf: NoxenPackFile, dest_path: PathBuf) -> Result<serde_json::Value, ImportFailedItem> {
    let display_name = Path::new(&pf.path).file_name().and_then(|n| n.to_str()).unwrap_or(&pf.path).to_string();
    let sha = pf.file_id.to_ascii_lowercase();
    if pf.project_id != "local" || !is_valid_local_mod_path(&pf.path) || sha.len() != 40 || !sha.bytes().all(|b| b.is_ascii_hexdigit()) || !pf.sha1.eq_ignore_ascii_case(&sha) {
        return Err(ImportFailedItem { name: display_name, path: pf.path, reason: "Entrada local inválida".into() });
    }
    if pf.size == 0 || pf.size > MAX_LOCAL_MOD_BYTES {
        return Err(ImportFailedItem { name: display_name, path: pf.path, reason: "Mod local fuera del límite de 50 MB".into() });
    }
    let url = format!("{}/storage/v1/object/authenticated/shared-mods/{}/{}.jar", auth.supabase_url.trim_end_matches('/'), auth.owner_id, sha);
    let mut resp = match client.get(&url).header("apikey", &auth.api_key).bearer_auth(&auth.access_token).send().await {
        Ok(r) => r,
        Err(e) => return Err(ImportFailedItem { name: display_name, path: pf.path, reason: format!("Error de red: {e}") }),
    };
    if resp.status().is_redirection() || !resp.status().is_success() {
        return Err(ImportFailedItem { name: display_name, path: pf.path, reason: format!("Noxen Storage respondió HTTP {}", resp.status()) });
    }
    if let Some(parent) = dest_path.parent() { let _ = fs::create_dir_all(parent); }
    struct PartCleanup(Option<PathBuf>);
    impl Drop for PartCleanup { fn drop(&mut self) { if let Some(p) = self.0.take() { let _ = fs::remove_file(p); } } }
    let mut pn = dest_path.as_os_str().to_owned(); pn.push(".part");
    let part = PathBuf::from(pn);
    let mut cleanup = PartCleanup(Some(part.clone()));
    let mut f = match fs::File::create(&part) {
        Ok(file) => file,
        Err(e) => return Err(ImportFailedItem { name: display_name, path: pf.path, reason: e.to_string() }),
    };
    let mut hasher = Sha1::new();
    let mut written: u64 = 0;
    loop {
        match resp.chunk().await {
            Ok(Some(chunk)) => {
                written = written.saturating_add(chunk.len() as u64);
                if written > MAX_LOCAL_MOD_BYTES {
                    return Err(ImportFailedItem { name: display_name, path: pf.path, reason: "Descarga excede 50 MB".into() });
                }
                if let Err(e) = f.write_all(&chunk) {
                    return Err(ImportFailedItem { name: display_name, path: pf.path, reason: e.to_string() });
                }
                hasher.update(&chunk);
            }
            Ok(None) => break,
            Err(e) => return Err(ImportFailedItem { name: display_name, path: pf.path, reason: e.to_string() }),
        }
    }
    drop(f);
    let actual_sha = format!("{:x}", hasher.finalize());
    if !actual_sha.eq_ignore_ascii_case(&sha) {
        return Err(ImportFailedItem { name: display_name, path: pf.path, reason: "SHA-1 del mod local no coincide".into() });
    }
    if let Err(e) = fs::rename(&part, &dest_path) {
        return Err(ImportFailedItem { name: display_name, path: pf.path, reason: e.to_string() });
    }
    cleanup.0 = None;
    let fname = dest_path.file_name().and_then(|n| n.to_str()).unwrap_or(&display_name).to_string();
    Ok(serde_json::json!({
        "id": format!("nx-local-{sha}"),
        "projectId": "local",
        "curseforgeId": serde_json::Value::Null,
        "versionId": sha,
        "source": "local",
        "name": display_name.trim_end_matches(".jar"),
        "author": "Local",
        "versionLabel": "Local (NOXEN)",
        "fileName": fname,
        "enabled": pf.enabled,
        "type": "mod",
        "iconUrl": serde_json::Value::Null,
        "sha1": actual_sha
    }))
}

pub(crate) async fn import_noxen_v2_manifest_only(game_directory: &Path, meta: &serde_json::Value, api_key: &Option<String>, app: &AppHandle) -> Result<NoxenV2ImportResult, String> {
    import_noxen_v2_manifest_only_with_auth(game_directory, meta, api_key, None, app).await
}

pub(crate) async fn import_noxen_v2_manifest_only_with_auth(game_directory: &Path, meta: &serde_json::Value, api_key: &Option<String>, local_auth: Option<LocalModAuth>, app: &AppHandle) -> Result<NoxenV2ImportResult, String> {
    let mut failed_files: Vec<ImportFailedItem> = Vec::new();
    let mut manual_downloads: Vec<ImportManualItem> = Vec::new();
    let mut content_items: Vec<serde_json::Value> = Vec::new();

    let mut pack_files: Vec<NoxenPackFile> = Vec::new();
    if let Some(arr) = meta["files"].as_array() {
        for item in arr {
            let Some(path) = item["path"].as_str().map(String::from) else { continue; };
            if !is_safe_rel_path(&path) {
                failed_files.push(ImportFailedItem {
                    name: path.clone(),
                    path,
                    reason: "Ruta rechazada por seguridad".into(),
                });
                continue;
            }
            let Some(source) = item["source"].as_str().map(|s| s.to_ascii_lowercase()) else { continue; };
            let Some(project_id) = json_id_str(&item["projectId"]) else { continue; };
            let Some(file_id) = json_id_str(&item["fileId"]) else { continue; };
            pack_files.push(NoxenPackFile {
                path,
                file_type: item["type"].as_str().unwrap_or("mod").to_string(),
                source,
                project_id,
                file_id,
                sha1: item["sha1"].as_str().unwrap_or("").to_ascii_lowercase(),
                size: item["size"].as_u64().unwrap_or(0),
                enabled: item["enabled"].as_bool().unwrap_or(true),
            });
        }
    }

    if pack_files.is_empty() {
        return Ok(NoxenV2ImportResult {
            content_metadata: if meta["content_metadata"].is_null() { None } else { Some(meta["content_metadata"].clone()) },
            modpack_meta: if meta["modpack_meta"].is_null() { None } else { Some(meta["modpack_meta"].clone()) },
            failed_files,
            manual_downloads,
        });
    }

    let client = app.state::<reqwest::Client>().inner().clone();
    let mut tasks: Vec<DownloadTaskSpec> = Vec::new();

    let modrinth_files: Vec<&NoxenPackFile> = pack_files.iter().filter(|f| f.source == "modrinth").collect();
    if !modrinth_files.is_empty() {
        let mut mr_urls: HashMap<String, String> = HashMap::new();
        let ids: Vec<String> = modrinth_files.iter().map(|f| f.file_id.clone()).collect();
        for chunk in ids.chunks(100) {
            if let Ok(ids_json) = serde_json::to_string(chunk) {
                if let Ok(resp) = client
                    .get("https://api.modrinth.com/v2/versions")
                    .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
                    .query(&[("ids", ids_json)])
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        if let Ok(versions) = resp.json::<Vec<serde_json::Value>>().await {
                            for v in versions {
                                let Some(vid) = v["id"].as_str() else { continue; };
                                if let Some(files_arr) = v["files"].as_array() {
                                    let chosen = files_arr
                                        .iter()
                                        .find(|fl| fl["primary"].as_bool() == Some(true))
                                        .or_else(|| files_arr.first());
                                    if let Some(u) = chosen.and_then(|fl| fl["url"].as_str()) {
                                        mr_urls.insert(vid.to_string(), u.to_string());
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        for pf in modrinth_files {
            let base_name = Path::new(&pf.path)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(&pf.path)
                .to_string();
            let final_rel = if pf.enabled || pf.path.to_ascii_lowercase().ends_with(".disabled") {
                pf.path.clone()
            } else {
                format!("{}.disabled", pf.path)
            };
            if let Some(url) = mr_urls.get(&pf.file_id) {
                tasks.push(DownloadTaskSpec {
                    file: pf.clone(),
                    url: url.clone(),
                    dest_path: game_directory.join(&final_rel),
                    display_name: base_name,
                });
            } else {
                failed_files.push(ImportFailedItem {
                    name: base_name,
                    path: pf.path.clone(),
                    reason: "No encontrado en Modrinth".into(),
                });
            }
        }
    }

    let cf_files: Vec<&NoxenPackFile> = pack_files.iter().filter(|f| f.source == "curseforge").collect();
    if !cf_files.is_empty() {
        let cf_ids: Vec<u64> = cf_files.iter().filter_map(|f| f.file_id.parse::<u64>().ok()).collect();
        let mut cf_map: HashMap<u64, serde_json::Value> = HashMap::new();
        if !cf_ids.is_empty() {
            let batch_url = format!("{}/mods/files", cf_base_url(api_key));
            for chunk in cf_ids.chunks(100) {
                if let Ok(resp) = cf_apply_auth(
                    client.post(&batch_url).json(&serde_json::json!({ "fileIds": chunk })),
                    api_key,
                )
                .send()
                .await
                {
                    if resp.status().is_success() {
                        if let Ok(body) = resp.json::<serde_json::Value>().await {
                            if let Some(items) = body["data"].as_array() {
                                for it in items {
                                    if let Some(id) = it["id"].as_u64() {
                                        cf_map.insert(id, it.clone());
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        let mut manual_mod_ids: Vec<u64> = Vec::new();
        for pf in &cf_files {
            if let Ok(fid) = pf.file_id.parse::<u64>() {
                if let Some(entry) = cf_map.get(&fid) {
                    let dl = entry["downloadUrl"].as_str().unwrap_or("");
                    if dl.is_empty() {
                        if let Ok(pid) = pf.project_id.parse::<u64>() {
                            manual_mod_ids.push(pid);
                        }
                    }
                }
            }
        }
        manual_mod_ids.sort_unstable();
        manual_mod_ids.dedup();

        let mut cf_mod_info: HashMap<u64, (String, String)> = HashMap::new();
        if !manual_mod_ids.is_empty() {
            let mods_url = format!("{}/mods", cf_base_url(api_key));
            for chunk in manual_mod_ids.chunks(100) {
                if let Ok(resp) = cf_apply_auth(
                    client.post(&mods_url).json(&serde_json::json!({ "modIds": chunk })),
                    api_key,
                )
                .send()
                .await
                {
                    if resp.status().is_success() {
                        if let Ok(body) = resp.json::<serde_json::Value>().await {
                            if let Some(items) = body["data"].as_array() {
                                for it in items {
                                    if let Some(id) = it["id"].as_u64() {
                                        let mname = it["name"].as_str().unwrap_or("Mod CurseForge").to_string();
                                        let web = it["links"]["websiteUrl"].as_str().unwrap_or("").to_string();
                                        cf_mod_info.insert(id, (mname, web));
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        for pf in cf_files {
            let base_name = Path::new(&pf.path)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(&pf.path)
                .to_string();
            let final_rel = if pf.enabled || pf.path.to_ascii_lowercase().ends_with(".disabled") {
                pf.path.clone()
            } else {
                format!("{}.disabled", pf.path)
            };
            let Ok(fid) = pf.file_id.parse::<u64>() else {
                failed_files.push(ImportFailedItem {
                    name: base_name,
                    path: pf.path.clone(),
                    reason: "fileId inválido".into(),
                });
                continue;
            };
            if let Some(entry) = cf_map.get(&fid) {
                if let Some(dl) = entry["downloadUrl"].as_str().filter(|s| !s.is_empty()) {
                    tasks.push(DownloadTaskSpec {
                        file: pf.clone(),
                        url: dl.to_string(),
                        dest_path: game_directory.join(&final_rel),
                        display_name: base_name,
                    });
                } else {
                    let pid_num = pf.project_id.parse::<u64>().unwrap_or(0);
                    let (mod_name, web_url) = cf_mod_info
                        .get(&pid_num)
                        .cloned()
                        .unwrap_or_else(|| (base_name.clone(), String::new()));
                    let page_url = if !web_url.is_empty() {
                        format!("{}/files/{}", web_url.trim_end_matches("/"), fid)
                    } else {
                        format!("https://www.curseforge.com/projects/{}/files/{}", pf.project_id, fid)
                    };
                    manual_downloads.push(ImportManualItem {
                        name: mod_name,
                        file_name: base_name,
                        url: page_url,
                    });
                }
            } else {
                failed_files.push(ImportFailedItem {
                    name: base_name,
                    path: pf.path.clone(),
                    reason: "No encontrado en CurseForge".into(),
                });
            }
        }
    }

    let local_files: Vec<NoxenPackFile> = pack_files.iter().filter(|f| f.source == "local").cloned().collect();
    for pf in &pack_files {
        if pf.source != "modrinth" && pf.source != "curseforge" && pf.source != "local" {
            failed_files.push(ImportFailedItem {
                name: pf.path.clone(),
                path: pf.path.clone(),
                reason: format!("Origen no soportado: {}", pf.source),
            });
        }
    }
    if !local_files.is_empty() {
        if let Some(auth) = local_auth {
            let local_client = reqwest::Client::builder()
                .user_agent(concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
                .connect_timeout(std::time::Duration::from_secs(15))
                .redirect(reqwest::redirect::Policy::none())
                .build().unwrap_or_else(|_| client.clone());
            let ltotal = local_files.len();
            for (idx, pf) in local_files.into_iter().enumerate() {
                let final_rel = if pf.enabled || pf.path.to_ascii_lowercase().ends_with(".disabled") {
                    pf.path.clone()
                } else {
                    format!("{}.disabled", pf.path)
                };
                let _ = app.emit("install-progress", format!("Descargando mods locales: {}/{} ({})", idx + 1, ltotal, pf.path));
                match download_local_mod_verified(local_client.clone(), &auth, pf, game_directory.join(&final_rel)).await {
                    Ok(meta_item) => content_items.push(meta_item),
                    Err(fail) => failed_files.push(fail),
                }
            }
        } else {
            for pf in local_files {
                failed_files.push(ImportFailedItem {
                    name: pf.path.clone(),
                    path: pf.path.clone(),
                    reason: "Sesión Noxen requerida para descargar mods locales".into(),
                });
            }
        }
    }

    let total = tasks.len();
    if total > 0 {
        let client = reqwest::Client::builder()
            .user_agent(concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(std::time::Duration::from_secs(15))
            .redirect(reqwest::redirect::Policy::custom(|attempt| { if attempt.previous().len() > 5 || !is_allowed_download_url(attempt.url().as_str()) { attempt.stop() } else { attempt.follow() } }))
            .build().unwrap_or_else(|_| client.clone());
        let concurrency = load_launcher_settings(app.clone())
            .map(|s| s.concurrent_downloads.clamp(1, 24) as usize)
            .unwrap_or(8);
        let mut iter = tasks.into_iter();
        let mut join_set = tokio::task::JoinSet::new();
        for _ in 0..concurrency {
            if let Some(spec) = iter.next() {
                let c = client.clone();
                join_set.spawn(async move { download_one_verified(c, spec).await });
            }
        }
        let mut done = 0usize;
        while let Some(res) = join_set.join_next().await {
            done += 1;
            match res {
                Ok(Ok(meta_item)) => content_items.push(meta_item),
                Ok(Err(fail)) => failed_files.push(fail),
                Err(e) => failed_files.push(ImportFailedItem {
                    name: "Descarga".into(),
                    path: "".into(),
                    reason: e.to_string(),
                }),
            }
            if done % 5 == 0 || done == total {
                let _ = app.emit("install-progress", format!("Importando .noxen v2: {}/{}", done, total));
            }
            if let Some(spec) = iter.next() {
                let c = client.clone();
                join_set.spawn(async move { download_one_verified(c, spec).await });
            }
        }
    }

    Ok(NoxenV2ImportResult {
        content_metadata: if content_items.is_empty() {
            None
        } else {
            Some(serde_json::Value::Array(content_items))
        },
        modpack_meta: if meta["modpack_meta"].is_null() {
            None
        } else {
            Some(meta["modpack_meta"].clone())
        },
        failed_files,
        manual_downloads,
    })
}
