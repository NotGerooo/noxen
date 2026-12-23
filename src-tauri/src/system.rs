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
use crate::instances::{load_instances, read_instance_log_blocking};
use crate::java::detect_java;

#[tauri::command]
pub fn is_uninstaller_available() -> bool {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            return dir.join("uninstall.exe").exists();
        }
    }
    false
}

#[tauri::command]
pub fn launch_uninstaller(app: tauri::AppHandle) -> Result<(), String> {
    let current_exe = std::env::current_exe()
        .map_err(|e| format!("No se pudo localizar el ejecutable: {e}"))?;
    let install_dir = current_exe
        .parent()
        .ok_or_else(|| "No se pudo obtener la carpeta de instalación".to_string())?;
    let uninstall_exe = install_dir.join("uninstall.exe");

    if !uninstall_exe.exists() {
        return Err("No se encontró uninstall.exe. Instala Noxen usando Noxen-Setup.exe para habilitar esta opción.".into());
    }

    let mut cmd = std::process::Command::new(&uninstall_exe);
    cmd.arg("--uninstall");
    #[cfg(target_os = "windows")] { use std::os::windows::process::CommandExt; cmd.creation_flags(0x08000000); }
    cmd.spawn()
        .map_err(|e| format!("No se pudo iniciar el desinstalador: {e}"))?;

    app.exit(0);
    Ok(())
}

#[tauri::command]
pub async fn check_app_update(client: tauri::State<'_, reqwest::Client>) -> Result<Option<AppUpdateInfo>, String> {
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
pub async fn download_and_apply_update(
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
            let mut inst_cmd = Command::new(&actual_temp_path);
            #[cfg(target_os = "windows")] { inst_cmd.creation_flags(0x08000000); }
            inst_cmd.spawn().map_err(|e| format!("Error iniciando instalador de actualización: {e}"))?;
        }
    }

    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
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

#[tauri::command]
pub fn collect_diagnostic_report(instance_id: Option<String>, app: AppHandle) -> Result<String, String> {
    let mut out = String::new();
    let app_ver = env!("CARGO_PKG_VERSION");
    let os = std::env::consts::OS;
    let arch = std::env::consts::ARCH;
    let mut os_detail = format!("{os} ({arch})");
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let reg_val = |name: &str| -> String {
            Command::new("reg")
                .args(["query", r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion", "/v", name])
                .creation_flags(0x08000000)
                .output()
                .ok()
                .and_then(|o| String::from_utf8_lossy(&o.stdout).lines().find(|l| l.contains(name)).and_then(|l| l.split("REG_SZ").nth(1)).map(|s| s.trim().to_string()))
                .unwrap_or_default()
        };
        let prod = reg_val("ProductName");
        let disp = reg_val("DisplayVersion");
        let build = reg_val("CurrentBuild");
        if !prod.is_empty() {
            os_detail = format!("{}{}{}{} [{}]", prod, if disp.is_empty() { "" } else { " " }, disp, if build.is_empty() { String::new() } else { format!(" (Build {})", build) }, arch);
        }
    }
    out.push_str("=== NOXEN DIAGNOSTIC REPORT ===\n");
    out.push_str(&format!("Versión Launcher: NOXEN v{}\n", app_ver));
    out.push_str(&format!("Sistema Operativo: {}\n", os_detail));
    out.push_str(&format!("Fecha local: {} (UTC ts: {})\n", local_date_string(), unix_now_secs()));
    let settings = load_launcher_settings(app.clone()).unwrap_or_default();
    let hide_user = settings.hide_username_in_logs;
    let sys_user = std::env::var("USERNAME").unwrap_or_default();
    let sanitize = |s: &str| -> String {
        if hide_user && !sys_user.is_empty() { s.replace(&sys_user, "<usuario>") } else { s.to_string() }
    };
    if let Ok(root) = app.path().app_data_dir() {
        out.push_str(&format!("Directorio .minecraft: {}\n", sanitize(&root.join(".minecraft").to_string_lossy())));
    }
    let java = detect_java();
    out.push_str(&format!("Java detectado: {} ({})\n", if java.installed { java.version.as_deref().unwrap_or("Sí") } else { "No" }, sanitize(java.path.as_deref().unwrap_or(&java.details))));
    out.push_str(&format!("Ajustes: RAM={} MB | Concurrencia={} | Integridad={}\n", settings.memory_mb, settings.concurrent_downloads, settings.verify_integrity));
    let instances = load_instances(app.clone()).unwrap_or_default();
    out.push_str(&format!("\n--- Instancias ({}) ---\n", instances.len()));
    for inst in &instances {
        out.push_str(&format!("- {} [id={}] | {} {} | playtime={}s\n", inst.name, inst.id, inst.loader, inst.version, inst.play_time_secs));
    }
    let mut log_target_id = instance_id.filter(|id| !id.is_empty());
    if let Ok(root) = app.path().app_data_dir() {
        let mc_dir = root.join(".minecraft");
        let has_log = |id: &str| -> Option<u64> {
            let dir = instance_game_directory(&mc_dir, id).ok()?;
            fs::metadata(dir.join("logs").join("latest.log")).ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok().map(|d| d.as_secs())
        };
        if log_target_id.as_deref().and_then(has_log).is_none() {
            let mut best: Option<(String, u64)> = None;
            for inst in &instances {
                if let Some(mt) = has_log(&inst.id) {
                    if best.as_ref().map(|b| mt > b.1).unwrap_or(true) { best = Some((inst.id.clone(), mt)); }
                }
            }
            if let Some((bid, _)) = best { log_target_id = Some(bid); }
        }
    }
    if let Some(ref tid) = log_target_id {
        let tname = instances.iter().find(|i| &i.id == tid).map(|i| i.name.as_str()).unwrap_or(tid.as_str());
        let log_txt = read_instance_log_blocking(tid.clone(), app.clone()).unwrap_or_default();
        let all_lines: Vec<&str> = log_txt.lines().collect();
        let start = all_lines.len().saturating_sub(80);
        let tail = all_lines[start..].join("\n");
        out.push_str(&format!("\n--- Últimas líneas de latest.log ({}) ---\n", tname));
        if tail.trim().is_empty() { out.push_str("(latest.log vacío o inexistente)\n"); } else { out.push_str(&sanitize(&tail)); out.push('\n'); }
    } else {
        out.push_str("\n--- latest.log ---\n(No se encontró ningún latest.log en las instancias)\n");
    }
    Ok(out)
}

#[tauri::command]
pub fn copy_text_to_clipboard(text: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::io::Write;
        use std::os::windows::process::CommandExt;
        use std::process::Stdio;
        let mut child = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", "[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); Set-Clipboard -Value ([Console]::In.ReadToEnd())"])
            .stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null())
            .creation_flags(0x08000000)
            .spawn().map_err(|e| e.to_string())?;
        if let Some(mut stdin) = child.stdin.take() { stdin.write_all(text.as_bytes()).map_err(|e| e.to_string())?; }
        let st = child.wait().map_err(|e| e.to_string())?;
        if st.success() { return Ok(()); }
        return Err("No se pudo copiar al portapapeles".into());
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = text; Err("Portapapeles no soportado".into()) }
}

const ICON_GRADIENT_ICO: &[u8] = include_bytes!("../icons/icon.ico");
const ICON_OBSIDIAN_ICO: &[u8] = include_bytes!("../icons/icon-obsidian.ico");
const ICON_LIGHT_ICO: &[u8] = include_bytes!("../icons/icon-light.ico");
const ICON_GRADIENT_PNG: &[u8] = include_bytes!("../icons/128x128.png");
const ICON_OBSIDIAN_PNG: &[u8] = include_bytes!("../icons/icon-obsidian.png");
const ICON_LIGHT_PNG: &[u8] = include_bytes!("../icons/icon-light.png");

#[tauri::command]
pub fn sync_windows_app_icons(
    style: String,
    force_refresh: bool,
    app: AppHandle,
) -> Result<String, String> {
    let norm = match style.trim().to_ascii_lowercase().as_str() {
        "obsidian" => "obsidian",
        "light" => "light",
        _ => "gradient",
    };
    let (ico_bytes, png_bytes) = match norm {
        "obsidian" => (ICON_OBSIDIAN_ICO, ICON_OBSIDIAN_PNG),
        "light" => (ICON_LIGHT_ICO, ICON_LIGHT_PNG),
        _ => (ICON_GRADIENT_ICO, ICON_GRADIENT_PNG),
    };
    if let Ok(img) = tauri::image::Image::from_bytes(png_bytes) {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.set_icon(img.clone());
        }
        if let Some(tray) = app.tray_by_id("noxen-tray") {
            let _ = tray.set_icon(Some(img));
        }
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let ver = env!("CARGO_PKG_VERSION").replace(".", "");
        let stamp = if force_refresh { unix_now_secs().to_string() } else { format!("v{ver}") };
        let ico_filename = format!("noxen-icon-{norm}-{stamp}.ico");
        let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf()));
        let data_dir = app.path().app_data_dir().ok();
        let icon_dir = exe_dir
            .filter(|d| fs::write(d.join(".nx_write_probe"), b"1").map(|_| { let _ = fs::remove_file(d.join(".nx_write_probe")); true }).unwrap_or(false))
            .or(data_dir)
            .ok_or("No se encontró directorio escribible para el icono")?;
        if let Ok(entries) = fs::read_dir(&icon_dir) {
            for e in entries.flatten() {
                let n = e.file_name().to_string_lossy().to_string();
                if n.starts_with("noxen-icon-") && n.ends_with(".ico") && n != ico_filename {
                    let _ = fs::remove_file(e.path());
                }
            }
        }
        let ico_path = icon_dir.join(&ico_filename);
        fs::write(&ico_path, ico_bytes).map_err(|e| e.to_string())?;
        let ps_tpl = r#"
$ico = "__ICO_PATH__"
$ver = "__APP_VER__"
$updated = 0
$ws = New-Object -ComObject WScript.Shell
$desk = [Environment]::GetFolderPath("Desktop")
$prog = [Environment]::GetFolderPath("Programs")
$pinned = Join-Path $env:APPDATA "Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"
$candidates = @(
  (Join-Path $desk "Noxen.lnk"),
  (Join-Path $prog "Noxen.lnk")
)
if (Test-Path -LiteralPath $pinned) {
  Get-ChildItem -LiteralPath $pinned -Filter "*.lnk" -ErrorAction SilentlyContinue | ForEach-Object { $candidates += $_.FullName }
}
foreach ($lnk in ($candidates | Select-Object -Unique)) {
  if (Test-Path -LiteralPath $lnk) {
    try {
      $sc = $ws.CreateShortcut($lnk)
      if ($lnk -like "*Noxen.lnk" -or ($sc.TargetPath -like "*noxen.exe")) {
        $sc.IconLocation = "$ico,0"
        $sc.Save()
        $updated++
      }
    } catch {}
  }
}
$regPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Noxen"
if (Test-Path -LiteralPath $regPath) {
  try {
    Set-ItemProperty -Path $regPath -Name "DisplayIcon" -Value "$ico,0"
    Set-ItemProperty -Path $regPath -Name "DisplayVersion" -Value $ver
  } catch {}
}
try {
  Add-Type -TypeDefinition "using System; using System.Runtime.InteropServices; public class NxSh { [DllImport(\"shell32.dll\")] public static extern void SHChangeNotify(int e, uint f, IntPtr a, IntPtr b); }"
  [NxSh]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
} catch {}
& ie4uinit.exe -show 2>$null
Write-Output $updated
"#;
        let ps_body = ps_tpl
            .replace("__ICO_PATH__", &ico_path.to_string_lossy().replace("\"", ""))
            .replace("__APP_VER__", env!("CARGO_PKG_VERSION"));
        let ps_file = std::env::temp_dir().join(format!("noxen_sync_icons_{}.ps1", unix_now_secs()));
        let mut bom_bytes = vec![0xEFu8, 0xBBu8, 0xBFu8];
        bom_bytes.extend_from_slice(ps_body.as_bytes());
        fs::write(&ps_file, &bom_bytes).map_err(|e| e.to_string())?;
        let output = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File"])
            .arg(&ps_file)
            .creation_flags(0x08000000)
            .output();
        let _ = fs::remove_file(&ps_file);
        let count_str = output.ok().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_else(|| "0".into());
        return Ok(format!("Iconos de ventana, bandeja y Windows actualizados ({} accesos directos)", count_str));
    }
    #[cfg(not(target_os = "windows"))]
    Ok("Icono de aplicación actualizado".into())
}
