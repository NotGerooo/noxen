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

fn parse_mc_minor(mc_version: &str) -> (u32, u32) {
    let mut parts = mc_version.split('.');
    let maj = parts.next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(1);
    let min = parts.next().and_then(|s| s.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse::<u32>().ok()).unwrap_or(21);
    (maj, min)
}

fn mc_at_least(mc_version: &str, min_maj: u32, min_min: u32) -> bool {
    let (maj, min) = parse_mc_minor(mc_version);
    maj > min_maj || (maj == min_maj && min >= min_min)
}

fn lwjgl2_for_key(mc_code: &str) -> Option<&'static str> {
    Some(match mc_code {
        "key.keyboard.unknown" => "0", "key.keyboard.escape" => "1", "key.keyboard.1" => "2", "key.keyboard.2" => "3",
        "key.keyboard.3" => "4", "key.keyboard.4" => "5", "key.keyboard.5" => "6", "key.keyboard.6" => "7",
        "key.keyboard.7" => "8", "key.keyboard.8" => "9", "key.keyboard.9" => "10", "key.keyboard.0" => "11",
        "key.keyboard.minus" => "12", "key.keyboard.equal" => "13", "key.keyboard.backspace" => "14", "key.keyboard.tab" => "15",
        "key.keyboard.q" => "16", "key.keyboard.w" => "17", "key.keyboard.e" => "18", "key.keyboard.r" => "19",
        "key.keyboard.t" => "20", "key.keyboard.y" => "21", "key.keyboard.u" => "22", "key.keyboard.i" => "23",
        "key.keyboard.o" => "24", "key.keyboard.p" => "25", "key.keyboard.left.bracket" => "26", "key.keyboard.right.bracket" => "27",
        "key.keyboard.enter" => "28", "key.keyboard.left.control" => "29", "key.keyboard.a" => "30", "key.keyboard.s" => "31",
        "key.keyboard.d" => "32", "key.keyboard.f" => "33", "key.keyboard.g" => "34", "key.keyboard.h" => "35",
        "key.keyboard.j" => "36", "key.keyboard.k" => "37", "key.keyboard.l" => "38", "key.keyboard.semicolon" => "39",
        "key.keyboard.apostrophe" => "40", "key.keyboard.grave.accent" => "41", "key.keyboard.left.shift" => "42", "key.keyboard.backslash" => "43",
        "key.keyboard.z" => "44", "key.keyboard.x" => "45", "key.keyboard.c" => "46", "key.keyboard.v" => "47",
        "key.keyboard.b" => "48", "key.keyboard.n" => "49", "key.keyboard.m" => "50", "key.keyboard.comma" => "51",
        "key.keyboard.period" => "52", "key.keyboard.slash" => "53", "key.keyboard.right.shift" => "54", "key.keyboard.left.alt" => "56",
        "key.keyboard.space" => "57", "key.keyboard.caps.lock" => "58", "key.keyboard.f1" => "59", "key.keyboard.f2" => "60",
        "key.keyboard.f3" => "61", "key.keyboard.f4" => "62", "key.keyboard.f5" => "63", "key.keyboard.f6" => "64",
        "key.keyboard.f7" => "65", "key.keyboard.f8" => "66", "key.keyboard.f9" => "67", "key.keyboard.f10" => "68",
        "key.keyboard.f11" => "87", "key.keyboard.f12" => "88", "key.keyboard.right.control" => "157", "key.keyboard.right.alt" => "184",
        "key.keyboard.up" => "200", "key.keyboard.left" => "203", "key.keyboard.right" => "205", "key.keyboard.down" => "208",
        "key.mouse.left" => "-100", "key.mouse.right" => "-99", "key.mouse.middle" => "-98", "key.mouse.4" => "-97", "key.mouse.5" => "-96",
        _ => return None,
    })
}

pub fn adapt_global_options(globals: &[OptionsEntry], existing_raw: Option<&str>, mc_version: &str, only_missing: bool) -> Vec<OptionsEntry> {
    let existing: HashMap<String, String> = existing_raw.map(parse_options_entries).unwrap_or_default().into_iter().map(|e| (e.key, e.value)).collect();
    let pre113 = !mc_at_least(mc_version, 1, 13);
    let has_sim = mc_at_least(mc_version, 1, 18);
    let cloud_quotes = existing.get("renderClouds").map(|v| v.starts_with('"') && v.ends_with('"')).unwrap_or_else(|| mc_at_least(mc_version, 1, 19));
    let mut out = Vec::new();
    for entry in globals {
        let mut k = entry.key.clone();
        let mut v = entry.value.clone();
        if k == "simulationDistance" && !has_sim && !existing.contains_key(&k) { continue; }
        if k == "renderClouds" {
            let unq = v.trim_matches('"').to_ascii_lowercase();
            let mode = match unq.as_str() { "false" | "off" => "false", "fast" => "fast", _ => "true" };
            v = if cloud_quotes { format!("\"{mode}\"") } else { mode.to_string() };
        } else if k == "graphicsPreset" || k == "graphicsMode" {
            let unq = v.trim_matches('"').to_ascii_lowercase();
            if existing.contains_key("graphicsMode") || (!existing.contains_key("graphicsPreset") && !mc_at_least(mc_version, 26, 0) && mc_at_least(mc_version, 1, 16)) {
                k = "graphicsMode".into();
                v = match unq.as_str() { "fast" | "0" => "0", "fabulous" | "2" => "2", _ => "1" }.into();
            } else if !mc_at_least(mc_version, 1, 16) && !existing.contains_key("graphicsMode") && !existing.contains_key("graphicsPreset") {
                k = "fancyGraphics".into();
                v = if unq == "fast" || unq == "0" { "false" } else { "true" }.into();
            }
        } else if k.starts_with("key_") && pre113 {
            let code = v.split(':').next().unwrap_or(v.as_str());
            if code.starts_with("key.") {
                if let Some(num) = lwjgl2_for_key(code) { v = num.to_string(); } else { continue; }
            }
        }
        if only_missing && existing.contains_key(&k) { continue; }
        out.push(OptionsEntry { key: k, value: v });
    }
    out
}

#[tauri::command]
pub fn load_global_game_options(app: AppHandle) -> Result<Vec<OptionsEntry>, String> {
    let raw = crate::utils::read_noxen_json_store(&app, "noxen_default_options.json")?;
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "{}" { return Ok(Vec::new()); }
    Ok(serde_json::from_str::<Vec<OptionsEntry>>(trimmed).unwrap_or_default())
}

#[tauri::command]
pub fn save_global_game_options(entries: Vec<OptionsEntry>, app: AppHandle) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&entries).map_err(|e| e.to_string())?;
    crate::utils::write_noxen_json_store(&app, "noxen_default_options.json", json)
}

#[tauri::command]
pub fn apply_global_options_to_new_instance(instance_id: String, mc_version: String, only_missing: bool, app: AppHandle) -> Result<bool, String> {
    let globals = load_global_game_options(app.clone())?;
    if globals.is_empty() { return Ok(false); }
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let game_dir = instance_game_directory(&root.join(".minecraft"), &instance_id)?;
    let options_path = game_dir.join("options.txt");
    let raw_existing = if options_path.is_file() { Some(fs::read_to_string(&options_path).map_err(|e| e.to_string())?) } else { None };
    let adapted = adapt_global_options(&globals, raw_existing.as_deref(), &mc_version, only_missing);
    if adapted.is_empty() { return Ok(false); }
    let next = apply_options_changes(raw_existing.as_deref(), &adapted);
    if raw_existing.as_deref() == Some(next.as_str()) { return Ok(false); }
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

    #[test]
    fn adapts_global_options_per_version_and_only_missing() {
        let g = vec![
            OptionsEntry { key: "renderDistance".into(), value: "16".into() },
            OptionsEntry { key: "simulationDistance".into(), value: "8".into() },
            OptionsEntry { key: "renderClouds".into(), value: "\"fast\"".into() },
            OptionsEntry { key: "key_key.forward".into(), value: "key.keyboard.w".into() },
        ];
        let old_mc = adapt_global_options(&g, None, "1.12.2", false);
        assert!(!old_mc.iter().any(|e| e.key == "simulationDistance"));
        assert_eq!(old_mc.iter().find(|e| e.key == "renderClouds").unwrap().value, "fast");
        assert_eq!(old_mc.iter().find(|e| e.key == "key_key.forward").unwrap().value, "17");
        let imported = "renderDistance:6\nrenderClouds:\"true\"\n";
        let missing = adapt_global_options(&g, Some(imported), "1.21.4", true);
        assert!(!missing.iter().any(|e| e.key == "renderDistance"));
        assert!(!missing.iter().any(|e| e.key == "renderClouds"));
        assert!(missing.iter().any(|e| e.key == "simulationDistance"));
    }
}
