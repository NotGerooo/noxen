#![allow(unused_imports)]
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager};
use crate::models::*;
use crate::stores::load_launcher_settings;

pub(crate) fn launcher_settings_file(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    Ok(root.join("launcher-settings.json"))
}

pub(crate) fn instances_file(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let directory = app.path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;

    fs::create_dir_all(&directory)
        .map_err(|e| e.to_string())?;

    Ok(directory.join("instances.json"))
}

pub(crate) fn extract_mc_ver_hint(s: &str) -> Option<String> {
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

pub(crate) fn unix_now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub(crate) fn local_date_string() -> String {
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

pub(crate) fn mod_folders_file(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let dir = root.join(".minecraft");
    let _ = fs::create_dir_all(&dir);
    Ok(dir.join("noxen_mod_folders.json"))
}

pub(crate) fn noxen_json_file(app: &AppHandle, filename: &str) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let dir = root.join(".minecraft");
    let _ = fs::create_dir_all(&dir);
    Ok(dir.join(filename))
}

pub(crate) fn read_noxen_json_store(app: &AppHandle, filename: &str) -> Result<String, String> {
    let path = noxen_json_file(app, filename)?;
    if !path.exists() { return Ok(String::new()); }
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

pub(crate) fn write_noxen_json_store(app: &AppHandle, filename: &str, data_json: String) -> Result<(), String> {
    let path = noxen_json_file(app, filename)?;
    fs::write(&path, data_json).map_err(|e| e.to_string())
}

pub(crate) fn playtime_file(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let dir = root.join(".minecraft");
    let _ = fs::create_dir_all(&dir);
    Ok(dir.join("noxen_playtime.json"))
}

pub(crate) fn sanitize_folder_name(name: &str) -> String {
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

pub(crate) fn unique_folder_name(minecraft: &Path, desired_name: &str, current_dir: Option<&Path>) -> String {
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

pub(crate) fn instance_game_directory(minecraft: &Path, instance_id: &str) -> Result<PathBuf, String> {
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

pub(crate) async fn download_file(client: reqwest::Client, url: String, path: PathBuf, expected_hash: Option<String>) -> Result<(), String> {
    let mut last = String::new();
    for n in 0..4u64 {
        if crate::launch::is_current_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
        if n > 0 { crate::launch::cancellable_future(tokio::time::sleep(std::time::Duration::from_millis(800 * n))).await?; }
        match download_file_once(client.clone(), url.clone(), path.clone(), expected_hash.clone()).await {
            Ok(()) => return Ok(()),
            Err(e) => { if e == crate::launch::CANCELLED_ERR || e.contains("404") || e.contains("403") { return Err(e); } last = e; }
        }
    }
    Err(last)
}

pub(crate) async fn download_file_once(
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

    if crate::launch::is_current_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
    let mut resp = crate::launch::cancellable_future(client.get(&url).send()).await?.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
    struct PartCleanup(Option<PathBuf>);
    impl Drop for PartCleanup {
        fn drop(&mut self) { if let Some(p) = self.0.take() { let _ = fs::remove_file(p); } }
    }
    let mut pn = path.as_os_str().to_owned(); pn.push(".part"); let part = PathBuf::from(pn);
    let mut cleanup = PartCleanup(Some(part.clone()));
    let mut f = fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut h = Sha1::new();
    while let Some(c) = crate::launch::cancellable_future(resp.chunk()).await?.map_err(|e| e.to_string())? {
        if crate::launch::is_current_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
        std::io::Write::write_all(&mut f, &c).map_err(|e| e.to_string())?;
        h.update(&c);
    }
    drop(f);
    if crate::launch::is_current_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
    let got = format!("{:x}", h.finalize());

    if let Some(expected) = &expected_hash {
        let actual = got;
        if !actual.eq_ignore_ascii_case(expected) {
            return Err(format!("SHA-1 fallido: {}", path.display()));
        }
    }

    fs::rename(&part, &path).map_err(|e| e.to_string())?;
    cleanup.0 = None;
    Ok(())
}

pub(crate) async fn download_batch(
    client: &reqwest::Client,
    app: &AppHandle,
    files: Vec<(String, PathBuf, Option<String>)>,
    label: &str,
) -> Result<(), String> {
    let total = files.len();
    let mut iterator = files.into_iter();
    let mut tasks = tokio::task::JoinSet::new();

    let cancel = crate::launch::current_cancel_flag();
    if crate::launch::is_current_cancelled() { return Err(crate::launch::CANCELLED_ERR.into()); }
    let concurrency = load_launcher_settings(app.clone()).map(|s| s.concurrent_downloads.clamp(1, 24) as usize).unwrap_or(8);
    for _ in 0..concurrency {
        if let Some((url, path, hash)) = iterator.next() {
            let c = client.clone();
            let flag = cancel.clone();
            tasks.spawn(async move {
                match flag {
                    Some(f) => crate::launch::CURRENT_CANCEL.scope(f, download_file(c, url, path, hash)).await,
                    None => download_file(c, url, path, hash).await,
                }
            });
        }
    }

    let mut completed = 0;

    while let Some(result) = tasks.join_next().await {
        if crate::launch::is_current_cancelled() {
            tasks.abort_all();
            while tasks.join_next().await.is_some() {}
            return Err(crate::launch::CANCELLED_ERR.into());
        }
        if let Err(e) = result.map_err(|e| e.to_string())? {
            tasks.abort_all();
            while tasks.join_next().await.is_some() {}
            return Err(e);
        }
        completed += 1;

        if completed % 20 == 0 || completed == total {
            let _ = app.emit(
                "install-progress",
                format!("{}: {}/{}", label, completed, total)
            );
        }

        if crate::launch::is_current_cancelled() {
            tasks.abort_all();
            while tasks.join_next().await.is_some() {}
            return Err(crate::launch::CANCELLED_ERR.into());
        }

        if let Some((url, path, hash)) = iterator.next() {
            let c = client.clone();
            let flag = cancel.clone();
            tasks.spawn(async move {
                match flag {
                    Some(f) => crate::launch::CURRENT_CANCEL.scope(f, download_file(c, url, path, hash)).await,
                    None => download_file(c, url, path, hash).await,
                }
            });
        }
    }

    Ok(())
}

pub(crate) fn merge_move_dir(src: &Path, dst: &Path) -> Result<(), String> {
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

pub(crate) fn encode_base64(input: &[u8]) -> String {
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

pub(crate) fn resolve_safe_subpath(base: &Path, sub: &str) -> Result<PathBuf, String> {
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

pub(crate) fn cached_sha1(path: &Path, meta: &fs::Metadata) -> Option<String> {
    use std::collections::HashMap; use std::sync::{Mutex, OnceLock};
    static C: OnceLock<Mutex<HashMap<PathBuf, (u64, u64, String)>>> = OnceLock::new();
    let mt = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    let c = C.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some((l, m, h)) = c.lock().ok()?.get(path) { if *l == meta.len() && *m == mt { return Some(h.clone()); } }
    let h = format!("{:x}", Sha1::digest(&fs::read(path).ok()?));
    c.lock().ok()?.insert(path.to_path_buf(), (meta.len(), mt, h.clone()));
    Some(h)
}

pub(crate) fn dir_size_bytes(path: &Path) -> u64 {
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

pub(crate) fn decode_base64_data(input: &str) -> Result<Vec<u8>, String> {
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

pub(crate) fn cf_base_url(api_key: &Option<String>) -> &'static str {
    match api_key {
        Some(k) if !k.trim().is_empty() => "https://api.curseforge.com/v1",
        _ => "https://api.curse.tools/v1/cf",
    }
}

pub(crate) fn cf_apply_auth(req: reqwest::RequestBuilder, api_key: &Option<String>) -> reqwest::RequestBuilder {
    let req = req.header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).header("Accept", "application/json");
    if let Some(k) = api_key {
        if !k.trim().is_empty() {
            return req.header("x-api-key", k.trim());
        }
    }
    req
}

pub(crate) fn cf_fallback_cdn_url(file_id: u64, filename: &str) -> String {
    format!("https://edge.forgecdn.net/files/{}/{}/{}", file_id / 1000, file_id % 1000, filename)
}

pub(crate) fn should_skip_root_dir(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "versions" | "libraries" | "assets" | "instances" | ".noxen-runtime"
            | "runtime" | "webcache2" | "logs" | "crash-reports" | ".fabric" | ".mixin.out"
    )
}

pub(crate) fn copy_dir_filtered(src: &Path, dst: &Path, is_root: bool) -> Result<(), String> {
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

pub(crate) fn run_hidden_ps(script: &str) -> Result<Option<String>, String> {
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

pub(crate) fn split_shell_args(raw: &str) -> Vec<String> {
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

pub(crate) fn run_hook_command(cmd_line: &str, work_dir: &Path) -> Result<(), String> {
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

pub(crate) fn parse_semver_tuple(v: &str) -> (u32, u32, u32) {
    let clean = v.trim().trim_start_matches(|c| c == 'v' || c == 'V');
    let main = clean.split('-').next().unwrap_or(clean);
    let mut parts = main.split('.').filter_map(|p| p.parse::<u32>().ok());
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

pub(crate) fn show_main_window(app: &AppHandle) {
    if let Some(win) = tauri::Manager::get_webview_window(app, "main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}
