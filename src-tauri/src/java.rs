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
            return major >= 21;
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

pub(crate) async fn ensure_java_for_mc(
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
