use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};
use zip::ZipArchive;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const APP_NAME: &str = "Noxen";
const APP_VERSION: &str = "0.1.5";
const APP_PUBLISHER: &str = "Noxen";
const EXE_NAME: &str = "noxen.exe";
const UNINSTALL_REG_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Noxen";
const APP_PATHS_REG_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\App Paths\noxen.exe";
const RUN_REG_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const DEEP_LINK_REG_PATH: &str = r"Software\Classes\noxen";
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallOptions { #[serde(default)] pub autostart: bool, #[serde(default)] pub prefs: serde_json::Value }

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const PAYLOAD_ZIP: &[u8] = include_bytes!("../../payload.zip");

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallerInfo {
    pub mode: String,
    pub default_dir: String,
    pub installed_dir: Option<String>,
    pub version: String,
    pub payload_size_mb: f64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub stage: String,
    pub percent: u8,
    pub detail: String,
}

fn emit_progress(app: &AppHandle, stage: &str, percent: u8, detail: impl Into<String>) {
    let _ = app.emit(
        "install-progress",
        ProgressEvent {
            stage: stage.to_string(),
            percent,
            detail: detail.into(),
        },
    );
}

fn default_install_path() -> PathBuf {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        PathBuf::from(local_app_data).join("Programs").join(APP_NAME)
    } else {
        PathBuf::from(r"C:\Program Files").join(APP_NAME)
    }
}

#[cfg(windows)]
fn get_desktop_dir() -> PathBuf {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    if let Ok(key) = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders")
    {
        if let Ok(desktop) = key.get_value::<String, _>("Desktop") {
            return PathBuf::from(desktop);
        }
    }

    PathBuf::from(std::env::var("USERPROFILE").unwrap_or_else(|_| r"C:\Users\Public".into()))
        .join("Desktop")
}

#[cfg(not(windows))]
fn get_desktop_dir() -> PathBuf {
    PathBuf::from("/tmp")
}

#[cfg(windows)]
fn get_start_menu_dir() -> PathBuf {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    if let Ok(key) = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders")
    {
        if let Ok(programs) = key.get_value::<String, _>("Programs") {
            return PathBuf::from(programs);
        }
    }

    PathBuf::from(std::env::var("APPDATA").unwrap_or_default())
        .join(r"Microsoft\Windows\Start Menu\Programs")
}

#[cfg(not(windows))]
fn get_start_menu_dir() -> PathBuf {
    PathBuf::from("/tmp")
}

#[cfg(windows)]
fn get_installed_dir_from_registry() -> Option<String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let key = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(UNINSTALL_REG_PATH)
        .ok()?;
    key.get_value::<String, _>("InstallLocation").ok()
}

#[cfg(not(windows))]
fn get_installed_dir_from_registry() -> Option<String> {
    None
}

#[cfg(windows)]
fn kill_running_noxen() {
    let _ = std::process::Command::new("taskkill")
        .args(["/F", "/IM", EXE_NAME])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    std::thread::sleep(std::time::Duration::from_millis(350));
}

#[cfg(not(windows))]
fn kill_running_noxen() {}

#[cfg(windows)]
fn create_windows_shortcut(target: &Path, shortcut_path: &Path) -> Result<(), String> {
    if let Some(parent) = shortcut_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Error creando carpeta de acceso directo: {e}"))?;
    }

    let mut sl = mslnk::ShellLink::new(target)
        .map_err(|e| format!("Error inicializando acceso directo: {e}"))?;
    sl.set_working_dir(target.parent().map(|p| p.display().to_string()));
    sl.set_icon_location(Some(target.display().to_string()));
    sl.set_name(Some(format!("{APP_NAME} Launcher")));
    sl.create_lnk(shortcut_path)
        .map_err(|e| format!("Error guardando archivo .lnk: {e}"))?;
    Ok(())
}

#[cfg(not(windows))]
fn create_windows_shortcut(_target: &Path, _shortcut_path: &Path) -> Result<(), String> {
    Ok(())
}

#[cfg(windows)]
fn register_program_in_windows(install_dir: &Path, total_bytes: u64) -> Result<(), String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let exe_path = install_dir.join(EXE_NAME);
    let uninstall_exe = install_dir.join("uninstall.exe");
    let estimated_kb = ((total_bytes / 1024).max(1)) as u32;

    // 1. Registro en "Aplicaciones instaladas" / Panel de Control
    let (uninstall_key, _) = hkcu
        .create_subkey(UNINSTALL_REG_PATH)
        .map_err(|e| format!("No se pudo escribir en Uninstall del Registro: {e}"))?;

    uninstall_key.set_value("DisplayName", &APP_NAME).map_err(|e| e.to_string())?;
    uninstall_key.set_value("DisplayVersion", &APP_VERSION).map_err(|e| e.to_string())?;
    uninstall_key.set_value("Publisher", &APP_PUBLISHER).map_err(|e| e.to_string())?;
    uninstall_key.set_value("InstallLocation", &install_dir.display().to_string()).map_err(|e| e.to_string())?;
    uninstall_key.set_value("DisplayIcon", &format!("{},0", exe_path.display())).map_err(|e| e.to_string())?;
    uninstall_key.set_value("UninstallString", &format!("\"{}\" --uninstall", uninstall_exe.display())).map_err(|e| e.to_string())?;
    uninstall_key.set_value("QuietUninstallString", &format!("\"{}\" --uninstall", uninstall_exe.display())).map_err(|e| e.to_string())?;
    uninstall_key.set_value("NoModify", &1u32).map_err(|e| e.to_string())?;
    uninstall_key.set_value("NoRepair", &1u32).map_err(|e| e.to_string())?;
    uninstall_key.set_value("EstimatedSize", &estimated_kb).map_err(|e| e.to_string())?;

    // 2. Registro en App Paths (para Windows Search y Win+R -> noxen)
    if let Ok((app_paths_key, _)) = hkcu.create_subkey(APP_PATHS_REG_PATH) {
        let _ = app_paths_key.set_value("", &exe_path.display().to_string());
        let _ = app_paths_key.set_value("Path", &install_dir.display().to_string());
    }

    // 3. Registro del protocolo noxen:// para regreso OAuth PKCE
    if let Ok((proto_key, _)) = hkcu.create_subkey(DEEP_LINK_REG_PATH) {
        let _ = proto_key.set_value("", &format!("URL:{APP_NAME} Protocol"));
        let _ = proto_key.set_value("URL Protocol", &"");
        if let Ok((icon_key, _)) = proto_key.create_subkey("DefaultIcon") {
            let _ = icon_key.set_value("", &format!("\"{}\",0", exe_path.display()));
        }
        if let Ok((cmd_key, _)) = proto_key.create_subkey(r"shell\open\command") {
            let _ = cmd_key.set_value("", &format!("\"{}\" \"%1\"", exe_path.display()));
        }
    }

    Ok(())
}

#[cfg(not(windows))]
fn register_program_in_windows(_install_dir: &Path, _total_bytes: u64) -> Result<(), String> {
    Ok(())
}

#[cfg(windows)]
fn unregister_program_in_windows() {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let _ = hkcu.delete_subkey_all(UNINSTALL_REG_PATH);
    let _ = hkcu.delete_subkey_all(APP_PATHS_REG_PATH);
    let _ = hkcu.delete_subkey_all(DEEP_LINK_REG_PATH);
}

#[cfg(not(windows))]
fn unregister_program_in_windows() {}
#[cfg(windows)]
fn set_autostart_in_windows(install_dir: &Path, enabled: bool) {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    use winreg::RegKey;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if enabled {
        if let Ok((rk, _)) = hkcu.create_subkey(RUN_REG_PATH) {
            let cmd = format!("\"{}\"", install_dir.join(EXE_NAME).display());
            let _ = rk.set_value(APP_NAME, &cmd);
        }
    } else if let Ok(rk) = hkcu.open_subkey_with_flags(RUN_REG_PATH, KEY_SET_VALUE) { let _ = rk.delete_value(APP_NAME); }
}
#[cfg(not(windows))]
fn set_autostart_in_windows(_install_dir: &Path, _enabled: bool) {}
#[cfg(windows)]
fn remove_autostart_in_windows() {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    use winreg::RegKey;
    if let Ok(rk) = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(RUN_REG_PATH, KEY_SET_VALUE) { let _ = rk.delete_value(APP_NAME); }
}
#[cfg(not(windows))]
fn remove_autostart_in_windows() {}

#[tauri::command]
fn get_installer_info() -> InstallerInfo {
    let is_uninstall = std::env::args().any(|arg| arg == "--uninstall");
    let mut total_uncompressed = 0u64;

    if let Ok(mut archive) = ZipArchive::new(Cursor::new(PAYLOAD_ZIP)) {
        for i in 0..archive.len() {
            if let Ok(file) = archive.by_index(i) {
                total_uncompressed += file.size();
            }
        }
    }

    let estimated_mb = ((total_uncompressed as f64) / (1024.0 * 1024.0)) + 4.5;

    InstallerInfo {
        mode: if is_uninstall { "uninstall".into() } else { "install".into() },
        default_dir: default_install_path().display().to_string(),
        installed_dir: get_installed_dir_from_registry(),
        version: APP_VERSION.into(),
        payload_size_mb: (estimated_mb * 10.0).round() / 10.0,
    }
}

#[tauri::command]
async fn start_install(
    app: AppHandle,
    install_dir: String,
    create_desktop_shortcut: bool,
    create_start_menu_shortcut: bool,
    options: Option<InstallOptions>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target_dir = PathBuf::from(&install_dir);

        emit_progress(&app, "Preparando entorno", 4, "Verificando procesos activos...");
        kill_running_noxen();

        fs::create_dir_all(&target_dir)
            .map_err(|e| format!("No se pudo crear el directorio de instalación: {e}"))?;

        let mut archive = ZipArchive::new(Cursor::new(PAYLOAD_ZIP))
            .map_err(|e| format!("El paquete embebido está dañado: {e}"))?;

        let mut total_bytes: u64 = 0;
        for i in 0..archive.len() {
            let file = archive.by_index(i).map_err(|e| e.to_string())?;
            total_bytes += file.size();
        }
        let total_bytes_safe = total_bytes.max(1);
        let mut extracted_bytes: u64 = 0;
        let mut last_emitted_percent: u8 = 5;

        emit_progress(
            &app,
            "Extrayendo archivos",
            5,
            format!("Instalando {APP_NAME} v{APP_VERSION}..."),
        );

        let mut buffer = vec![0u8; 65536];
        for i in 0..archive.len() {
            let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
            let rel_path = match file.enclosed_name() {
                Some(path) => path.to_owned(),
                None => continue,
            };

            let out_path = target_dir.join(&rel_path);

            if file.is_dir() {
                fs::create_dir_all(&out_path)
                    .map_err(|e| format!("Error creando carpeta {}: {e}", out_path.display()))?;
                continue;
            }

            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }

            let mut out_file = File::create(&out_path)
                .map_err(|e| format!("No se pudo escribir {}: {e}", out_path.display()))?;

            loop {
                let n = file.read(&mut buffer).map_err(|e| e.to_string())?;
                if n == 0 {
                    break;
                }
                out_file.write_all(&buffer[..n]).map_err(|e| e.to_string())?;
                extracted_bytes += n as u64;

                let pct = 5 + (((extracted_bytes as f64 / total_bytes_safe as f64) * 78.0) as u8).min(78);
                if pct > last_emitted_percent {
                    last_emitted_percent = pct;
                    emit_progress(
                        &app,
                        "Extrayendo archivos",
                        pct,
                        format!("Copiando {}", rel_path.display()),
                    );
                }
            }
        }

        emit_progress(&app, "Guardando desinstalador", 86, "Instalando uninstall.exe...");
        if let Ok(current_exe) = std::env::current_exe() {
            let uninstall_dest = target_dir.join("uninstall.exe");
            if current_exe != uninstall_dest {
                let _ = fs::copy(&current_exe, &uninstall_dest);
            }
        }

        let launcher_exe = target_dir.join(EXE_NAME);
        if !launcher_exe.exists() {
            return Err(format!(
                "No se encontró {EXE_NAME} tras extraer el paquete en {}",
                target_dir.display()
            ));
        }

        emit_progress(&app, "Creando accesos directos", 91, "Configurando iconos en Windows...");
        if create_start_menu_shortcut {
            let start_menu_lnk = get_start_menu_dir().join(format!("{APP_NAME}.lnk"));
            create_windows_shortcut(&launcher_exe, &start_menu_lnk)?;
        }

        if create_desktop_shortcut {
            let desktop_lnk = get_desktop_dir().join(format!("{APP_NAME}.lnk"));
            create_windows_shortcut(&launcher_exe, &desktop_lnk)?;
        }

        emit_progress(&app, "Registrando programa", 96, "Guardando Noxen en Windows...");
        register_program_in_windows(&target_dir, total_bytes)?;
        if let Some(opts) = options {
            if let Ok(json_bytes) = serde_json::to_vec_pretty(&opts.prefs) {
                let _ = fs::write(target_dir.join("install-prefs.json"), json_bytes);
            }
            set_autostart_in_windows(&target_dir, opts.autostart);
        }
        emit_progress(&app, "Instalación completada", 100, format!("{APP_NAME} está listo para usarse."));
        Ok(())
    })
    .await
    .map_err(|e| format!("Error interno en hilo de instalación: {e}"))?
}

#[tauri::command]
fn launch_noxen(app: AppHandle, install_dir: String) -> Result<(), String> {
    let exe_path = PathBuf::from(&install_dir).join(EXE_NAME);
    if !exe_path.exists() {
        return Err(format!("No se encontró el ejecutable en {}", exe_path.display()));
    }

    std::process::Command::new(&exe_path)
        .current_dir(&install_dir)
        .spawn()
        .map_err(|e| format!("Error al iniciar {APP_NAME}: {e}"))?;

    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn start_uninstall(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(&app, "Cerrando Noxen", 15, "Finalizando procesos en ejecución...");
        kill_running_noxen();

        let install_dir = get_installed_dir_from_registry()
            .map(PathBuf::from)
            .or_else(|| {
                std::env::current_exe()
                    .ok()
                    .and_then(|p| p.parent().map(|parent| parent.to_path_buf()))
            })
            .unwrap_or_else(default_install_path);

        emit_progress(&app, "Eliminando accesos directos", 42, "Quitando iconos de Escritorio e Inicio...");
        let _ = fs::remove_file(get_desktop_dir().join(format!("{APP_NAME}.lnk")));
        let _ = fs::remove_file(get_start_menu_dir().join(format!("{APP_NAME}.lnk")));

        emit_progress(&app, "Limpiando registro", 68, "Eliminando programa de Windows...");
        unregister_program_in_windows();
        remove_autostart_in_windows();

        emit_progress(&app, "Eliminando archivos", 90, "Removiendo binarios de Noxen...");
        let launcher_exe = install_dir.join(EXE_NAME);
        if launcher_exe.exists() {
            let _ = fs::remove_file(&launcher_exe);
        }

        emit_progress(&app, "Desinstalación completada", 100, "Noxen ha sido eliminado de tu equipo.");
        Ok(install_dir.display().to_string())
    })
    .await
    .map_err(|e| format!("Error en hilo de desinstalación: {e}"))?
}

#[tauri::command]
fn finish_uninstall_and_exit(app: AppHandle, install_dir: String) {
    #[cfg(windows)]
    {
        let dir = PathBuf::from(&install_dir);
        if dir.exists() {
            let _ = std::process::Command::new("cmd")
                .raw_arg(format!(
                    "/C ping 127.0.0.1 -n 2 > nul & rmdir /s /q \"{}\"",
                    dir.display()
                ))
                .creation_flags(CREATE_NO_WINDOW)
                .spawn();
        }
    }
    app.exit(0);
}

#[tauri::command]
fn open_install_dir(install_dir: String) -> Result<(), String> {
    let dir = PathBuf::from(&install_dir);
    if !dir.exists() { return Err(format!("La carpeta no existe: {}", dir.display())); }
    #[cfg(windows)]
    { std::process::Command::new("explorer").arg(&dir).creation_flags(CREATE_NO_WINDOW).spawn().map_err(|e| e.to_string())?; }
    Ok(())
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_installer_info, start_install, launch_noxen, open_install_dir, start_uninstall, finish_uninstall_and_exit
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar el instalador de Noxen");
}