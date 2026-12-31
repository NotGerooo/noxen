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
use crate::instances::{flush_instance_playtime, load_instances, record_playtime_session_only};
use crate::java::{detect_java, ensure_java_for_mc, ensure_java_major, java_exe_major, required_java_for_instance};

pub(crate) const CANCELLED_ERR: &str = "__NOXEN_CANCELLED__";

tokio::task_local! {
    pub(crate) static CURRENT_CANCEL: std::sync::Arc<std::sync::atomic::AtomicBool>;
}

struct ActiveEntry {
    token: u64,
    cancel: std::sync::Arc<std::sync::atomic::AtomicBool>,
    pid: Option<u32>,
}

static ACTIVE_TOKEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
static ACTIVE_INSTANCES: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, ActiveEntry>>> = std::sync::OnceLock::new();

fn active_instances() -> &'static std::sync::Mutex<std::collections::HashMap<String, ActiveEntry>> {
    ACTIVE_INSTANCES.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()))
}

pub(crate) struct ActiveInstanceGuard {
    instance_id: String,
    token: u64,
    cancel: std::sync::Arc<std::sync::atomic::AtomicBool>,
}

impl ActiveInstanceGuard {
    pub(crate) fn token(&self) -> u64 { self.token }
    pub(crate) fn cancel(&self) -> std::sync::Arc<std::sync::atomic::AtomicBool> { self.cancel.clone() }
    pub(crate) fn is_cancelled(&self) -> bool { self.cancel.load(std::sync::atomic::Ordering::SeqCst) }
}

impl Drop for ActiveInstanceGuard {
    fn drop(&mut self) {
        let mut map = active_instances().lock().unwrap_or_else(|e| e.into_inner());
        if map.get(&self.instance_id).map(|e| e.token) == Some(self.token) {
            map.remove(&self.instance_id);
        }
    }
}

pub(crate) fn begin_active_instance(instance_id: &str) -> ActiveInstanceGuard {
    let token = ACTIVE_TOKEN.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let cancel = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let mut map = active_instances().lock().unwrap_or_else(|e| e.into_inner());
    map.insert(instance_id.to_string(), ActiveEntry { token, cancel: cancel.clone(), pid: None });
    ActiveInstanceGuard { instance_id: instance_id.to_string(), token, cancel }
}

pub(crate) fn register_active_pid(instance_id: &str, token: u64, pid: u32) -> bool {
    let mut map = active_instances().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(entry) = map.get_mut(instance_id) {
        if entry.token == token {
            if entry.cancel.load(std::sync::atomic::Ordering::SeqCst) {
                return false;
            }
            entry.pid = Some(pid);
            return true;
        }
    }
    false
}

pub(crate) fn clear_active_pid(instance_id: &str, token: u64) {
    let mut map = active_instances().lock().unwrap_or_else(|e| e.into_inner());
    if let Some(entry) = map.get_mut(instance_id) {
        if entry.token == token { entry.pid = None; }
    }
}

pub(crate) fn current_cancel_flag() -> Option<std::sync::Arc<std::sync::atomic::AtomicBool>> {
    CURRENT_CANCEL.try_with(Clone::clone).ok()
}

pub(crate) fn is_current_cancelled() -> bool {
    CURRENT_CANCEL.try_with(|f| f.load(std::sync::atomic::Ordering::SeqCst)).unwrap_or(false)
}

pub(crate) async fn cancellable_future<F, T>(fut: F) -> Result<T, String>
where F: std::future::Future<Output = T> {
    let Some(flag) = current_cancel_flag() else { return Ok(fut.await); };
    if flag.load(std::sync::atomic::Ordering::SeqCst) { return Err(CANCELLED_ERR.into()); }
    let mut fut = std::pin::pin!(fut);
    let mut tick = std::pin::pin!(tokio::time::sleep(std::time::Duration::from_millis(120)));
    std::future::poll_fn(|cx| {
        if flag.load(std::sync::atomic::Ordering::SeqCst) {
            return std::task::Poll::Ready(Err(CANCELLED_ERR.to_string()));
        }
        if let std::task::Poll::Ready(res) = fut.as_mut().poll(cx) {
            return std::task::Poll::Ready(Ok(res));
        }
        if tick.as_mut().poll(cx).is_ready() {
            if flag.load(std::sync::atomic::Ordering::SeqCst) {
                return std::task::Poll::Ready(Err(CANCELLED_ERR.to_string()));
            }
            tick.as_mut().reset(tokio::time::Instant::now() + std::time::Duration::from_millis(120));
            let _ = tick.as_mut().poll(cx);
        }
        std::task::Poll::Pending
    }).await
}

pub(crate) fn kill_process_tree(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill").args(["/PID", &pid.to_string(), "/T", "/F"]).creation_flags(0x08000000).status();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = Command::new("kill").args(["-9", &pid.to_string()]).status();
    }
}

fn run_command_cancellable(
    mut command: Command,
    instance_id: Option<&str>,
    token: Option<u64>,
    cancel: &std::sync::Arc<std::sync::atomic::AtomicBool>,
    capture_output: bool,
    err_prefix: &str,
) -> Result<(std::process::ExitStatus, Vec<u8>, Vec<u8>), String> {
    if cancel.load(std::sync::atomic::Ordering::SeqCst) { return Err(CANCELLED_ERR.into()); }
    if capture_output {
        command.stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
    }
    let mut child = command.spawn().map_err(|e| format!("{err_prefix}: {e}"))?;
    let pid = child.id();
    let registered = match (instance_id, token) {
        (Some(id), Some(tok)) => register_active_pid(id, tok, pid),
        _ => true,
    };
    if !registered || cancel.load(std::sync::atomic::Ordering::SeqCst) {
        kill_process_tree(pid);
        let _ = child.wait();
        if let (Some(id), Some(tok)) = (instance_id, token) { clear_active_pid(id, tok); }
        return Err(CANCELLED_ERR.into());
    }
    let out_reader = child.stdout.take().map(|mut s| std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = std::io::Read::read_to_end(&mut s, &mut buf);
        buf
    }));
    let err_reader = child.stderr.take().map(|mut s| std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = std::io::Read::read_to_end(&mut s, &mut buf);
        buf
    }));
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) => {
                if cancel.load(std::sync::atomic::Ordering::SeqCst) {
                    kill_process_tree(pid);
                    let _ = child.wait();
                    if let (Some(id), Some(tok)) = (instance_id, token) { clear_active_pid(id, tok); }
                    return Err(CANCELLED_ERR.into());
                }
                std::thread::sleep(std::time::Duration::from_millis(120));
            }
            Err(e) => {
                if let (Some(id), Some(tok)) = (instance_id, token) { clear_active_pid(id, tok); }
                return Err(format!("{err_prefix}: {e}"));
            }
        }
    };
    if let (Some(id), Some(tok)) = (instance_id, token) { clear_active_pid(id, tok); }
    let stdout = out_reader.and_then(|h| h.join().ok()).unwrap_or_default();
    let stderr = err_reader.and_then(|h| h.join().ok()).unwrap_or_default();
    if cancel.load(std::sync::atomic::Ordering::SeqCst) { return Err(CANCELLED_ERR.into()); }
    Ok((status, stdout, stderr))
}

pub(crate) fn is_instance_active(instance_id: &str) -> bool {
    let map = active_instances().lock().unwrap_or_else(|e| e.into_inner());
    map.contains_key(instance_id)
}

#[tauri::command]
pub fn force_close_instance(instance_id: String) -> Result<bool, String> {
    let pid_to_kill = {
        let map = active_instances().lock().unwrap_or_else(|e| e.into_inner());
        if let Some(entry) = map.get(&instance_id) {
            entry.cancel.store(true, std::sync::atomic::Ordering::SeqCst);
            entry.pid
        } else {
            return Ok(false);
        }
    };
    if let Some(pid) = pid_to_kill { kill_process_tree(pid); }
    Ok(true)
}

#[cfg(target_os = "windows")]
pub(crate) fn is_minecraft_window_ready(target_pid: u32) -> bool {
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
pub(crate) fn is_minecraft_window_ready(_target_pid: u32) -> bool { false }

pub(crate) fn has_minecraft_log_ready(game_dir: &Path, offset: &mut u64) -> bool {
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

#[tauri::command]
pub async fn get_minecraft_versions(client: tauri::State<'_, reqwest::Client>) -> Result<Vec<MinecraftVersion>, String> {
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

#[tauri::command]
pub async fn install_vanilla(version: String, app: AppHandle) -> Result<String, String> {
    install_vanilla_inner(version, app).await
}

async fn install_vanilla_inner(version: String, app: AppHandle) -> Result<String, String> {
    let client = app.state::<reqwest::Client>().inner().clone();
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    fs::create_dir_all(&minecraft).map_err(|e| e.to_string())?;

    let _ = app.emit("install-progress", "Consultando Minecraft...");

    if is_current_cancelled() { return Err(CANCELLED_ERR.into()); }
    let manifest_resp = cancellable_future(client.get("https://launchermeta.mojang.com/mc/game/version_manifest_v2.json").send()).await?.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
    let manifest: serde_json::Value = cancellable_future(manifest_resp.json()).await?.map_err(|e| e.to_string())?;

    let entry = manifest["versions"].as_array()
        .and_then(|v| v.iter().find(|v| v["id"].as_str() == Some(&version)))
        .ok_or("Versión no encontrada")?;

    let metadata_url = entry["url"].as_str().ok_or("URL no disponible")?;

    let metadata_resp = cancellable_future(client.get(metadata_url).send()).await?.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
    let metadata: serde_json::Value = cancellable_future(metadata_resp.json()).await?.map_err(|e| e.to_string())?;
    if is_current_cancelled() { return Err(CANCELLED_ERR.into()); }

    let version_dir = minecraft.join("versions").join(&version);
    fs::create_dir_all(&version_dir).map_err(|e| e.to_string())?;
    let json_path = version_dir.join(format!("{version}.json"));
    let json_part = version_dir.join(format!("{version}.json.part"));
    let json_bytes = serde_json::to_vec_pretty(&metadata).map_err(|e| e.to_string())?;
    fs::write(&json_part, json_bytes).map_err(|e| e.to_string())?;
    if is_current_cancelled() { let _ = fs::remove_file(&json_part); return Err(CANCELLED_ERR.into()); }
    fs::rename(&json_part, &json_path).map_err(|e| { let _ = fs::remove_file(&json_part); e.to_string() })?;

    let client_info = &metadata["downloads"]["client"];
    let client_url = client_info["url"].as_str().ok_or("Cliente no disponible")?;
    let client_hash = client_info["sha1"].as_str().map(String::from);
    let client_jar = version_dir.join(format!("{version}.jar"));

    if let Err(e) = download_file(client.clone(), client_url.to_string(), client_jar.clone(), client_hash).await {
        if e == CANCELLED_ERR && !client_jar.exists() { let _ = fs::remove_file(&json_path); }
        return Err(e);
    }
    if is_current_cancelled() { return Err(CANCELLED_ERR.into()); }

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
    if is_current_cancelled() { return Err(CANCELLED_ERR.into()); }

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
    if is_current_cancelled() { return Err(CANCELLED_ERR.into()); }

    let _ = app.emit("install-progress", "Descarga completada");
    Ok(format!("Minecraft {} descargado correctamente", version))
}

#[tauri::command]
pub async fn install_instance(
    version: String,
    loader: String,
    instance_id: Option<String>,
    app: AppHandle,
) -> Result<String, String> {
    let _guard = instance_id.as_deref().filter(|s| !s.is_empty()).map(begin_active_instance);
    let cancel = _guard.as_ref().map(|g| g.cancel()).unwrap_or_else(|| std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false)));
    let inst_id_opt = instance_id.filter(|s| !s.is_empty());
    let inst_tok_opt = _guard.as_ref().map(|g| g.token());
    let cancel_inner = cancel.clone();
    CURRENT_CANCEL.scope(cancel, async move {
    let loader = loader.to_lowercase();
    if is_current_cancelled() { return Err(CANCELLED_ERR.into()); }

    if loader == "vanilla" {
        return install_vanilla_inner(version, app).await;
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
        install_vanilla_inner(version.clone(), app.clone()).await?;
    }
    if is_current_cancelled() { return Err(CANCELLED_ERR.into()); }

    let _ = app.emit("install-progress", format!("Buscando instalador de {}...", loader));

    let (url, filename, mode) = match loader.as_str() {
        "fabric" => {
            let resp = cancellable_future(client.get("https://meta.fabricmc.net/v2/versions/installer").send()).await?.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
            let data: serde_json::Value = cancellable_future(resp.json()).await?.map_err(|e| e.to_string())?;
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
            let resp = cancellable_future(client.get("https://meta.quiltmc.org/v3/versions/installer").send()).await?.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
            let data: serde_json::Value = cancellable_future(resp.json()).await?.map_err(|e| e.to_string())?;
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
            let resp = cancellable_future(client.get("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json").send()).await?.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
            let data: serde_json::Value = cancellable_future(resp.json()).await?.map_err(|e| e.to_string())?;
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
            let resp = cancellable_future(client.get("https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge").send()).await?.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
            let data: serde_json::Value = cancellable_future(resp.json()).await?.map_err(|e| e.to_string())?;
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

    let err_prefix = format!("No se pudo ejecutar Java para instalar {loader}");
    let (status, stdout, stderr) = tokio::task::spawn_blocking(move || {
        run_command_cancellable(command, inst_id_opt.as_deref(), inst_tok_opt, &cancel_inner, true, &err_prefix)
    })
        .await
        .map_err(|e| e.to_string())??;

    if !status.success() {
        let error = String::from_utf8_lossy(&stderr);
        let details = if error.trim().is_empty() {
            String::from_utf8_lossy(&stdout).to_string()
        } else {
            error.to_string()
        };
        return Err(format!("Falló la instalación de {loader}: {details}"));
    }

    let _ = app.emit("install-progress", "Instalación completada");

    Ok(format!("{loader} para Minecraft {version} instalado correctamente"))
    }).await
}

pub(crate) fn library_allowed(library: &serde_json::Value) -> bool {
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

pub(crate) fn maven_path(coordinate: &str) -> Result<String, String> {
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

pub(crate) fn extract_natives(jars: &[PathBuf], destination: &Path) -> Result<(), String> {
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

pub(crate) fn argument_allowed(argument: &serde_json::Value) -> bool {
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

pub(crate) fn collect_arguments(value: &serde_json::Value, output: &mut Vec<String>) {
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

pub(crate) fn offline_uuid(username: &str) -> String {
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

pub(crate) fn find_installed_loader_profile(minecraft: &Path, version: &str, loader: &str) -> Option<String> {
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
pub fn instance_installed(
    version: String,
    loader: String,
    app: AppHandle,
) -> Result<bool, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    Ok(find_installed_loader_profile(&minecraft, &version, &loader).is_some())
}

fn sync_options_fullscreen(game_dir: &Path, fullscreen: bool) {
    let opts_path = game_dir.join("options.txt");
    let target_line = if fullscreen { "fullscreen:true" } else { "fullscreen:false" };
    if opts_path.exists() {
        if let Ok(content) = fs::read_to_string(&opts_path) {
            let mut found = false;
            let mut lines: Vec<String> = content
                .lines()
                .map(|ln| {
                    if ln.starts_with("fullscreen:") {
                        found = true;
                        target_line.to_string()
                    } else {
                        ln.to_string()
                    }
                })
                .collect();
            if !found {
                lines.push(target_line.to_string());
            }
            let mut out = lines.join("\n");
            out.push('\n');
            let _ = fs::write(&opts_path, out);
        }
    } else if fullscreen {
        let _ = fs::write(&opts_path, "fullscreen:true\n");
    }
}

#[tauri::command]
pub async fn launch_instance(
    version: String,
    loader: String,
    username: String,
    instance_id: String,
    account_type: Option<String>,
    account_uuid: Option<String>,
    app: AppHandle,
) -> Result<String, String> {
    let guard = begin_active_instance(&instance_id);
    let cancel = guard.cancel();
    CURRENT_CANCEL.scope(cancel, async move {
    let is_microsoft = account_type.as_deref() == Some("microsoft");
    let (username, auth_uuid, auth_token, auth_user_type) = if is_microsoft {
        let sess = cancellable_future(crate::ms_auth::ensure_launch_session(&app, account_uuid.as_deref())).await??;
        (sess.username, sess.uuid.replace('-', ""), sess.access_token, "msa".to_string())
    } else {
        let clean = username.trim().to_string();
        (clean.clone(), offline_uuid(&clean), "0".to_string(), "legacy".to_string())
    };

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
    if guard.is_cancelled() { return Err(CANCELLED_ERR.into()); }

    let natives_dir = profile_dir.join("natives");
    extract_natives(&native_jars, &natives_dir)?;
    if guard.is_cancelled() { return Err(CANCELLED_ERR.into()); }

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
        ("${auth_uuid}".into(), auth_uuid.clone()),
        ("${auth_access_token}".into(), auth_token.clone()),
        ("${clientid}".into(), "".into()),
        ("${auth_xuid}".into(), "".into()),
        ("${version_type}".into(), "release".into()),
        ("${user_type}".into(), auth_user_type.clone()),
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

    if !is_microsoft {
    let _ = ensure_csl_config(&game_directory);
    let mut use_agent = loader.eq_ignore_ascii_case("vanilla");
    if !use_agent {
        match cancellable_future(ensure_csl_mod(&game_directory, &loader, &version, &client)).await {
            Ok(_) => {}
            Err(e) => return Err(e),
        }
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

    sync_options_fullscreen(&game_directory, eff_fullscreen);
    if eff_fullscreen {
        let mut cleaned_args = Vec::with_capacity(game_args.len());
        let mut skip_next = false;
        for arg in game_args {
            if skip_next { skip_next = false; continue; }
            if arg == "--width" || arg == "--height" { skip_next = true; continue; }
            cleaned_args.push(arg);
        }
        game_args = cleaned_args;
        if !game_args.iter().any(|a| a == "--fullscreen") {
            game_args.push("--fullscreen".into());
        }
    } else {
        game_args.retain(|a| a != "--fullscreen");
        if !game_args.iter().any(|a| a == "--width") {
            game_args.push("--width".into());
            game_args.push(eff_w.to_string());
            game_args.push("--height".into());
            game_args.push(eff_h.to_string());
        }
    }

    let required_java = {
        let mc_clone = minecraft.clone();
        let gd_clone = game_directory.clone();
        let ver_clone = version.clone();
        let mut req = tokio::task::spawn_blocking(move || {
            required_java_for_instance(&mc_clone, &gd_clone, &ver_clone)
        })
        .await
        .map_err(|e| e.to_string())?;
        for json_val in [&profile, &base] {
            if let Some(m) = json_val["javaVersion"]["majorVersion"].as_u64() {
                if (8..=99).contains(&m) {
                    req = req.max(m as u32);
                }
            }
        }
        req
    };
    let _ = app.emit(
        "install-progress",
        format!("Detectado: esta instancia requiere Java {required_java}"),
    );

    let inst_java = inst_cfg.as_ref().and_then(|i| i.java_path.as_deref()).map(str::trim).filter(|s| !s.is_empty());
    let global_java = launcher_settings.java_path.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let java = if let Some(custom_path) = inst_java.or(global_java) {
        let custom = PathBuf::from(custom_path);
        if !custom.exists() || !custom.is_file() {
            return Err("La ruta de Java configurada no existe. Corrígela en Ajustes.".into());
        }
        if let Some(custom_major) = java_exe_major(&custom) {
            if custom_major < required_java {
                return Err(format!(
                    "Esta instancia necesita Java {required_java}, tu Java personalizado es {custom_major}. Deja la ruta vacía para usar el automático."
                ));
            }
        }
        custom
    } else if launcher_settings.auto_manage_java {
        ensure_java_major(&client, &app, &minecraft, required_java).await?
    } else if let Some(detected_path) = detect_java().path {
        let detected_exe = PathBuf::from(&detected_path);
        if let Some(det_major) = java_exe_major(&detected_exe) {
            if (required_java >= 21 && det_major >= required_java)
                || (required_java < 21 && det_major == required_java)
            {
                detected_exe
            } else {
                ensure_java_major(&client, &app, &minecraft, required_java).await?
            }
        } else {
            detected_exe
        }
    } else {
        ensure_java_major(&client, &app, &minecraft, required_java).await?
    };

    let pre_hook = inst_cfg
        .as_ref()
        .and_then(|i| i.pre_launch_hook.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(launcher_settings.pre_launch_hook.trim());
    if guard.is_cancelled() { return Err(CANCELLED_ERR.into()); }
    if !pre_hook.is_empty() {
        let _ = app.emit("install-progress", "Ejecutando Pre-launch hook...");
        let hook_line = pre_hook.to_string();
        let hook_dir = game_directory.clone();
        let hook_id = instance_id.clone();
        let hook_tok = guard.token();
        let hook_cancel = guard.cancel();
        tokio::task::spawn_blocking(move || {
            let mut cmd = if cfg!(target_os = "windows") {
                let mut c = Command::new("cmd");
                c.args(["/C", &hook_line]);
                c
            } else {
                let mut c = Command::new("sh");
                c.args(["-c", &hook_line]);
                c
            };
            cmd.current_dir(&hook_dir);
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }
            let (status, _, _) = run_command_cancellable(cmd, Some(&hook_id), Some(hook_tok), &hook_cancel, false, "Error ejecutando hook")?;
            if !status.success() {
                return Err(format!("El hook finalizó con código {:?}", status.code()));
            }
            Ok(())
        }).await.map_err(|e| e.to_string())??;
    }
    if guard.is_cancelled() { return Err(CANCELLED_ERR.into()); }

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
    if guard.is_cancelled() { return Err(CANCELLED_ERR.into()); }
    let mut child = command.spawn().map_err(|e| format!("No se pudo iniciar Minecraft: {e}"))?;
    let child_pid = child.id();
    if !register_active_pid(&instance_id, guard.token(), child_pid) || guard.is_cancelled() {
        kill_process_tree(child_pid);
        let _ = child.wait();
        return Err(CANCELLED_ERR.into());
    }
    let app_handle = app.clone();
    let watched_id = instance_id.clone();
    let watched_dir = game_directory.clone();
    std::thread::spawn(move || {
        let guard = guard;
        let mut kill_sent = false;
        flush_instance_playtime(&app_handle, &watched_id, 0);
        let _ = app_handle.emit("playtime-updated", ());
        let mut running_emitted = false;
        let mut flushed_secs: u64 = 0;
        let exit_status = loop {
            match child.try_wait() {
                Ok(Some(s)) => break Ok(s),
                Ok(None) => {
                    if guard.is_cancelled() && !kill_sent {
                        kill_process_tree(child_pid);
                        kill_sent = true;
                    }
                    if !running_emitted && !guard.is_cancelled() {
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
                    std::thread::sleep(std::time::Duration::from_millis(200));
                }
                Err(e) => break Err(e),
            }
        };
        let cancelled = guard.is_cancelled();
        drop(guard);
        let elapsed_secs = spawn_instant.elapsed().as_secs();
        if !cancelled && !post_hook.is_empty() {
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
                "crashed": crashed && !cancelled,
                "cancelled": cancelled,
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
    }).await
}

pub(crate) async fn ensure_csl_mod(game_dir: &Path, loader: &str, mc_version: &str, client: &reqwest::Client) -> Result<(), String> {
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

pub(crate) fn ensure_csl_config(game_dir: &Path) -> Result<(), String> {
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

pub(crate) fn ensure_noxen_skin_agent(minecraft: &Path) -> Result<(PathBuf, PathBuf, PathBuf), String> {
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

pub(crate) fn sync_global_skin_to_instance(minecraft: &Path, game_dir: &Path, username: &str) {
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
pub fn save_offline_skin_files(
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

pub(crate) async fn fetch_texture_data_url_with_client(client: &reqwest::Client, url: String) -> Result<String, String> {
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
pub async fn fetch_texture_data_url(client: tauri::State<'_, reqwest::Client>, url: String) -> Result<String, String> {
    fetch_texture_data_url_with_client(&client, url).await
}

#[tauri::command]
pub async fn fetch_mc_player_skin(client: tauri::State<'_, reqwest::Client>, username: String) -> Result<FetchedPlayerSkin, String> {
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
