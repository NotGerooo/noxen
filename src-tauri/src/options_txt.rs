use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Write;
use std::path::Path;
use tauri::{AppHandle, Manager};

use crate::utils::instance_game_directory;
use crate::launch::is_instance_active;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct OptionsEntry {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct InstanceOptionsPayload {
    pub exists: bool,
    pub is_running: bool,
    pub entries: Vec<OptionsEntry>,
}

pub fn parse_options_entries(raw: &str) -> Vec<OptionsEntry> {
    let mut out = Vec::new();
    for line in raw.lines() {
        let Some((left, right)) = line.split_once(':') else { continue; };
        let key = left.trim();
        if key.is_empty() { continue; }
        out.push(OptionsEntry { key: key.to_string(), value: right.to_string() });
    }
    out
}

pub fn apply_options_changes(raw_existing: Option<&str>, changes: &[OptionsEntry]) -> String {
    if changes.is_empty() {
        return raw_existing.unwrap_or_default().to_string();
    }
    let mut desired: HashMap<&str, &str> = HashMap::new();
    let mut order: Vec<&str> = Vec::new();
    for entry in changes {
        let k = entry.key.trim();
        if k.is_empty() { continue; }
        if !desired.contains_key(k) { order.push(k); }
        desired.insert(k, entry.value.as_str());
    }
    if desired.is_empty() {
        return raw_existing.unwrap_or_default().to_string();
    }
    let (eol, trailing_nl, existing_lines): (&str, bool, Vec<&str>) = match raw_existing {
        Some(raw) => {
            let use_crlf = raw.contains("\r\n");
            let ends_nl = raw.ends_with('\n');
            let trimmed = if ends_nl { raw.strip_suffix("\r\n").or_else(|| raw.strip_suffix('\n')).unwrap_or(raw) } else { raw };
            let lines: Vec<&str> = if trimmed.is_empty() { Vec::new() } else { trimmed.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect() };
            (if use_crlf { "\r\n" } else { "\n" }, ends_nl, lines)
        }
        None => ("\n", true, Vec::new()),
    };
    let mut out_lines: Vec<String> = Vec::with_capacity(existing_lines.len() + order.len());
    let mut seen: HashSet<&str> = HashSet::new();
    for line in existing_lines {
        if let Some((left, _)) = line.split_once(':') {
            let k = left.trim();
            if let Some(new_val) = desired.get(k) {
                out_lines.push(format!("{left}:{new_val}"));
                seen.insert(k);
                continue;
            }
        }
        out_lines.push(line.to_string());
    }
    for k in order {
        if !seen.contains(k) {
            if let Some(v) = desired.get(k) {
                out_lines.push(format!("{k}:{v}"));
            }
        }
    }
    let mut result = out_lines.join(eol);
    if trailing_nl && !result.is_empty() { result.push_str(eol); }
    result
}

pub fn write_options_atomic(options_path: &Path, content: &str) -> Result<(), String> {
    let parent = options_path.parent().ok_or("Ruta de options.txt invalida")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    if options_path.is_file() {
        let bak_path = parent.join("options.txt.bak");
        fs::copy(options_path, &bak_path).map_err(|e| format!("No se pudo respaldar options.txt: {e}"))?;
    }
    let tmp_path = parent.join("options.txt.noxen.tmp");
    {
        let mut f = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
        f.write_all(content.as_bytes()).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
    }
    if let Err(err) = fs::rename(&tmp_path, options_path) {
        if options_path.is_file() {
            let _ = fs::remove_file(options_path);
            fs::rename(&tmp_path, options_path).map_err(|e| { let _ = fs::remove_file(&tmp_path); format!("No se pudo reemplazar options.txt: {e}") })?;
        } else {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("No se pudo escribir options.txt: {err}"));
        }
    }
    Ok(())
}

#[tauri::command]
pub fn read_instance_options(instance_id: String, app: AppHandle) -> Result<InstanceOptionsPayload, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let game_dir = instance_game_directory(&root.join(".minecraft"), &instance_id)?;
    let options_path = game_dir.join("options.txt");
    let is_running = is_instance_active(&instance_id);
    if !options_path.is_file() {
        return Ok(InstanceOptionsPayload { exists: false, is_running, entries: Vec::new() });
    }
    let raw = fs::read_to_string(&options_path).map_err(|e| e.to_string())?;
    Ok(InstanceOptionsPayload { exists: true, is_running, entries: parse_options_entries(&raw) })
}

#[tauri::command]
pub fn save_instance_options(instance_id: String, changes: Vec<OptionsEntry>, app: AppHandle) -> Result<bool, String> {
    if is_instance_active(&instance_id) {
        return Err("Cierra Minecraft antes de guardar options.txt (el juego sobrescribe este archivo al cerrarse).".into());
    }
    if changes.is_empty() { return Ok(false); }
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let game_dir = instance_game_directory(&root.join(".minecraft"), &instance_id)?;
    let options_path = game_dir.join("options.txt");
    let raw_existing = if options_path.is_file() { Some(fs::read_to_string(&options_path).map_err(|e| e.to_string())?) } else { None };
    let next = apply_options_changes(raw_existing.as_deref(), &changes);
    if raw_existing.as_deref() == Some(next.as_str()) { return Ok(false); }
    if raw_existing.is_none() && next.is_empty() { return Ok(false); }
    write_options_atomic(&options_path, &next)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_with_no_changes_is_byte_identical() {
        let crlf = "version:5141\r\nrenderClouds:\"true\"\r\nmod_custom:abc:123\r\n\r\nkey_key.attack:key.mouse.left:CONTROL\r\n";
        assert_eq!(apply_options_changes(Some(crlf), &[]), crlf);
        let lf_no_end = "version:5141\nrenderDistance:8\nunknown_mod:yes";
        assert_eq!(apply_options_changes(Some(lf_no_end), &[]), lf_no_end);
    }

    #[test]
    fn preserves_order_and_unknown_mod_lines() {
        let raw = "version:5141\nrenderClouds:\"true\"\nrenderDistance:8\nmy_mod_flag:keep\n";
        let changes = vec![OptionsEntry { key: "renderDistance".into(), value: "16".into() }];
        let expected = "version:5141\nrenderClouds:\"true\"\nrenderDistance:16\nmy_mod_flag:keep\n";
        assert_eq!(apply_options_changes(Some(raw), &changes), expected);
    }

    #[test]
    fn creates_new_file_only_with_changed_keys() {
        let changes = vec![
            OptionsEntry { key: "renderDistance".into(), value: "12".into() },
            OptionsEntry { key: "maxFps".into(), value: "120".into() },
        ];
        assert_eq!(apply_options_changes(None, &changes), "renderDistance:12\nmaxFps:120\n");
    }

    #[test]
    fn atomic_write_creates_backup_and_cleans_tmp() {
        let dir = std::env::temp_dir().join(format!("noxen_opt_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let p = dir.join("options.txt");
        fs::write(&p, "renderDistance:8\n").unwrap();
        write_options_atomic(&p, "renderDistance:14\n").unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), "renderDistance:14\n");
        assert_eq!(fs::read_to_string(dir.join("options.txt.bak")).unwrap(), "renderDistance:8\n");
        assert!(!dir.join("options.txt.noxen.tmp").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
