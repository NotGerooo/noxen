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
pub fn detect_java() -> JavaInfo {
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
pub fn validate_java(path: String) -> Result<JavaInfo, String> {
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

pub(crate) fn parse_java_major(ver_line: &str) -> u32 {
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

pub(crate) fn required_java_major(mc_version: &str) -> u32 {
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

pub(crate) fn find_java_exe_recursive(dir: &Path, depth: u8) -> Option<PathBuf> {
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

pub(crate) fn is_java_compatible_major(exe: &Path, required_major: u32) -> bool {
    if !exe.is_file() {
        return false;
    }
    if let Ok(info) = validate_java(exe.to_string_lossy().to_string()) {
        if !info.installed {
            return false;
        }
        let major = info.version.as_deref().map(parse_java_major).unwrap_or(0);
        if required_major >= 21 {
            return major >= required_major;
        }
        return major == required_major;
    }
    false
}

pub(crate) fn find_exact_local_java(minecraft: &Path, required_major: u32) -> Option<PathBuf> {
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

pub(crate) fn java_exe_major(exe: &Path) -> Option<u32> {
    if !exe.is_file() {
        return None;
    }
    let info = validate_java(exe.to_string_lossy().to_string()).ok()?;
    if !info.installed {
        return None;
    }
    let major = info.version.as_deref().map(parse_java_major).unwrap_or(0);
    if major > 0 { Some(major) } else { None }
}

fn class_major_to_java(major: u16) -> u32 {
    match major {
        52 => 8,
        61 => 17,
        65 => 21,
        66 => 22,
        67 => 23,
        68 => 24,
        69 => 25,
        _ => 0,
    }
}

fn parse_java_dep_str(spec: &str) -> u32 {
    let mut best: u32 = 0;
    for raw_token in spec.split_whitespace() {
        let token = raw_token.trim_matches(|c: char| c == ',' || c == ';');
        if token.is_empty() || token == "*" || token.starts_with('<') || token.starts_with("!=") {
            continue;
        }
        let mut is_strict_gt = false;
        let rest = if let Some(r) = token.strip_prefix(">=") {
            r
        } else if let Some(r) = token.strip_prefix("==") {
            r
        } else if let Some(r) = token.strip_prefix('>') {
            is_strict_gt = true;
            r
        } else if let Some(r) = token.strip_prefix('=') {
            r
        } else if let Some(r) = token.strip_prefix('^') {
            r
        } else if let Some(r) = token.strip_prefix('~') {
            r
        } else {
            token
        };
        let mut nums = rest
            .split('.')
            .take(2)
            .map(|part| {
                let digits: String = part.chars().take_while(|c| c.is_ascii_digit()).collect();
                digits.parse::<u32>().ok()
            });
        let first = match nums.next().flatten() {
            Some(v) => v,
            None => continue,
        };
        let second = nums.next().flatten();
        let mut major = if first == 1 {
            second.unwrap_or(8)
        } else {
            first
        };
        if is_strict_gt && major > 0 {
            major = major.saturating_add(1);
        }
        if (8..=99).contains(&major) {
            best = best.max(major);
        }
    }
    best
}

fn parse_fabric_java_requirement(val: &serde_json::Value) -> u32 {
    match val {
        serde_json::Value::String(s) => parse_java_dep_str(s),
        serde_json::Value::Array(items) => items
            .iter()
            .filter_map(|v| v.as_str())
            .map(parse_java_dep_str)
            .max()
            .unwrap_or(0),
        _ => 0,
    }
}

fn read_mod_jar_java_major(jar_path: &Path) -> u32 {
    use std::io::Read;
    let file = match fs::File::open(jar_path) {
        Ok(f) => f,
        Err(_) => return 0,
    };
    let mut archive = match zip::ZipArchive::new(file) {
        Ok(a) => a,
        Err(_) => return 0,
    };
    let mut required: u32 = 0;

    {
        if let Ok(entry) = archive.by_name("fabric.mod.json") {
            if let Ok(meta) = serde_json::from_reader::<_, serde_json::Value>(entry) {
                let java_dep = &meta["depends"]["java"];
                required = required.max(parse_fabric_java_requirement(java_dep));
            }
        }
    }

    let mut checked_classes: usize = 0;
    let mut header = [0u8; 8];
    for idx in 0..archive.len() {
        if checked_classes >= 5 {
            break;
        }
        let mut entry = match archive.by_index(idx) {
            Ok(e) => e,
            Err(_) => continue,
        };
        if entry.is_dir() {
            continue;
        }
        let name = entry.name();
        if !name.ends_with(".class") {
            continue;
        }
        if name.as_bytes().len() >= 9 && name.as_bytes()[..9].eq_ignore_ascii_case(b"META-INF/") {
            continue;
        }
        if entry.read_exact(&mut header).is_err() {
            continue;
        }
        checked_classes += 1;
        if header[0] == 0xCA && header[1] == 0xFE && header[2] == 0xBA && header[3] == 0xBE {
            let class_major = u16::from_be_bytes([header[6], header[7]]);
            required = required.max(class_major_to_java(class_major));
        }
    }

    required
}

fn required_java_from_mods(game_dir: &Path) -> u32 {
    let mods_dir = game_dir.join("mods");
    let entries = match fs::read_dir(&mods_dir) {
        Ok(e) => e,
        Err(_) => return 0,
    };
    let mut required: u32 = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let lower_name = entry.file_name().to_string_lossy().to_ascii_lowercase();
        if !lower_name.ends_with(".jar") {
            continue;
        }
        required = required.max(read_mod_jar_java_major(&path));
    }
    required
}

fn read_json_java_major(minecraft: &Path, version_id: &str) -> u32 {
    let mut best: u32 = 0;
    let mut current = Some(version_id.to_string());
    let mut depth = 0usize;
    while let Some(id) = current.take() {
        if depth >= 4 {
            break;
        }
        depth += 1;
        let json_path = minecraft
            .join("versions")
            .join(&id)
            .join(format!("{id}.json"));
        let bytes = match fs::read(&json_path) {
            Ok(b) => b,
            Err(_) => break,
        };
        let parsed: serde_json::Value = match serde_json::from_slice(&bytes) {
            Ok(v) => v,
            Err(_) => break,
        };
        if let Some(m) = parsed["javaVersion"]["majorVersion"].as_u64() {
            if (8..=99).contains(&m) {
                best = best.max(m as u32);
            }
        }
        current = parsed["inheritsFrom"]
            .as_str()
            .filter(|s| !s.is_empty() && *s != id)
            .map(String::from);
    }
    best
}

pub(crate) fn required_java_for_instance(
    minecraft: &Path,
    game_dir: &Path,
    mc_version: &str,
) -> u32 {
    let from_mc = required_java_major(mc_version);
    let from_json = read_json_java_major(minecraft, mc_version);
    let from_mods = required_java_from_mods(game_dir);
    from_mc.max(from_json).max(from_mods)
}

pub(crate) async fn ensure_java_for_mc(
    client: &reqwest::Client,
    app: &AppHandle,
    minecraft: &Path,
    mc_version: &str,
) -> Result<PathBuf, String> {
    ensure_java_major(client, app, minecraft, required_java_major(mc_version)).await
}

pub(crate) async fn ensure_java_major(
    client: &reqwest::Client,
    app: &AppHandle,
    minecraft: &Path,
    required: u32,
) -> Result<PathBuf, String> {
    if let Some(found) = find_exact_local_java(minecraft, required) {
        return Ok(found);
    }

    let runtime_root = minecraft.join("runtime");
    fs::create_dir_all(&runtime_root).map_err(|e| e.to_string())?;
    let target_dir = runtime_root.join(format!("java-{required}"));
    if crate::launch::is_current_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
    struct DirCleanup(Option<PathBuf>);
    impl Drop for DirCleanup {
        fn drop(&mut self) { if let Some(d) = self.0.take() { let _ = fs::remove_dir_all(d); } }
    }
    let tmp_dir = runtime_root.join(format!("java-{required}.tmp"));
    let _ = fs::remove_dir_all(&tmp_dir);
    let mut tmp_cleanup = DirCleanup(Some(tmp_dir.clone()));

    let _ = app.emit(
        "install-progress",
        format!("Descargando Java {required} (solo la primera vez)..."),
    );

    let url = format!(
        "https://api.adoptium.net/v3/binary/latest/{required}/ga/windows/x64/jre/hotspot/normal/eclipse"
    );

    let mut resp = crate::launch::cancellable_future(
        client
            .get(&url)
            .header("User-Agent", concat!("NoxenLauncher/", env!("CARGO_PKG_VERSION")))
            .send()
    )
        .await?
        .map_err(|e| format!("No se pudo descargar Java {required}. Verifica tu internet: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Error HTTP {} al descargar Java {required} desde Adoptium.",
            resp.status()
        ));
    }

    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = crate::launch::cancellable_future(resp.chunk())
        .await?
        .map_err(|e| format!("Error leyendo paquete de Java {required}: {e}"))?
    {
        if crate::launch::is_current_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
        bytes.extend_from_slice(&chunk);
    }
    if crate::launch::is_current_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }

    let _ = app.emit("install-progress", format!("Extrayendo Java {required}..."));

    let tmp_clone = tmp_dir.clone();
    let cancel_flag = crate::launch::current_cancel_flag();
    tokio::task::spawn_blocking(move || -> Result<(), String> {
        use std::io::{Cursor, Read, Write};
        let is_cancelled = || cancel_flag.as_ref().map(|f| f.load(std::sync::atomic::Ordering::SeqCst)).unwrap_or(false);
        if is_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
        fs::create_dir_all(&tmp_clone).map_err(|e| e.to_string())?;
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes.as_slice()))
            .map_err(|e| format!("Archivo ZIP de Java inválido: {e}"))?;
        let mut buf = vec![0u8; 65536];
        for i in 0..archive.len() {
            if is_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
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
                    if is_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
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

    if crate::launch::is_current_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
    if target_dir.exists() {
        let _ = fs::remove_dir_all(&target_dir);
    }
    fs::rename(&tmp_dir, &target_dir).map_err(|e| format!("Error guardando Java {required}: {e}"))?;
    tmp_cleanup.0 = None;

    find_java_exe_recursive(&target_dir, 2)
        .ok_or_else(|| format!("Java {required} descargado pero no se encontró bin/java.exe."))
}

pub(crate) fn detect_java_for_mc(mc_version: &str) -> JavaInfo {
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
pub async fn pick_java_executable() -> Result<Option<String>, String> {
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
