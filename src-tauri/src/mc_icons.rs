use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelRotation { pub origin: [f32; 3], pub axis: String, pub angle: f32 }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelFace { pub uv: Option<[f32; 4]>, pub texture: String, pub rotation: Option<i32>, pub tintindex: Option<i32> }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelElement { pub from: [f32; 3], pub to: [f32; 3], pub rotation: Option<ModelRotation>, pub faces: HashMap<String, ModelFace> }

#[derive(Debug, Clone, Serialize)]
pub struct ResolvedBlockModel { pub textures: HashMap<String, String>, pub elements: Vec<ModelElement> }

#[derive(Debug, Clone, Serialize)]
pub struct McIconAssetsPayload {
    pub available: bool,
    pub source_version: Option<String>,
    pub models: HashMap<String, ResolvedBlockModel>,
    pub textures: HashMap<String, String>,
}

fn strip_mc_ns(s: &str) -> &str { s.strip_prefix("minecraft:").unwrap_or(s) }

fn parse_ver_tuple(name: &str) -> (u32, u32, u32) {
    let mut nums = name.split('.').filter_map(|p| p.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse::<u32>().ok());
    (nums.next().unwrap_or(0), nums.next().unwrap_or(0), nums.next().unwrap_or(0))
}

fn find_best_client_jar(versions_dir: &Path) -> Option<(String, PathBuf)> {
    let entries = fs::read_dir(versions_dir).ok()?;
    let mut found: Vec<(String, PathBuf)> = Vec::new();
    for ent in entries.flatten() {
        if !ent.path().is_dir() { continue; }
        let name = ent.file_name().to_string_lossy().to_string();
        let jar = ent.path().join(format!("{name}.jar"));
        if jar.is_file() { found.push((name, jar)); }
    }
    found.sort_by(|a, b| parse_ver_tuple(&b.0).cmp(&parse_ver_tuple(&a.0)));
    found.into_iter().next()
}

fn read_zip_string(zip: &mut zip::ZipArchive<fs::File>, entry: &str) -> Option<String> {
    let mut file = zip.by_name(entry).ok()?;
    let mut buf = String::new();
    file.read_to_string(&mut buf).ok()?;
    Some(buf)
}

fn read_zip_png_data_url(zip: &mut zip::ZipArchive<fs::File>, entry: &str) -> Option<String> {
    let mut file = zip.by_name(entry).ok()?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    Some(format!("data:image/png;base64,{}", STANDARD.encode(&bytes)))
}

fn resolve_tex_var(raw: &str, map: &HashMap<String, String>) -> String {
    let mut cur = raw.to_string();
    for _ in 0..8 {
        if let Some(key) = cur.strip_prefix('#') {
            if let Some(next) = map.get(key) { cur = next.clone(); continue; }
        }
        break;
    }
    strip_mc_ns(&cur).to_string()
}

fn resolve_block_model(zip: &mut zip::ZipArchive<fs::File>, model_name: &str) -> Option<ResolvedBlockModel> {
    let mut chain: Vec<serde_json::Value> = Vec::new();
    let mut cur = strip_mc_ns(model_name).to_string();
    for _ in 0..8 {
        let rel = if cur.starts_with("block/") { format!("assets/minecraft/models/{cur}.json") } else { format!("assets/minecraft/models/block/{cur}.json") };
        let raw = read_zip_string(zip, &rel)?;
        let val: serde_json::Value = serde_json::from_str(&raw).ok()?;
        let parent = val["parent"].as_str().map(|s| strip_mc_ns(s).to_string());
        chain.push(val);
        match parent {
            Some(p) if !p.is_empty() => cur = p,
            _ => break,
        }
    }
    chain.reverse();
    let mut textures: HashMap<String, String> = HashMap::new();
    let mut elements_val: Option<Vec<ModelElement>> = None;
    for node in &chain {
        if let Some(obj) = node["textures"].as_object() {
            for (k, v) in obj {
                if let Some(s) = v.as_str() { textures.insert(k.clone(), s.to_string()); }
            }
        }
        if node["elements"].is_array() {
            if let Ok(parsed) = serde_json::from_value::<Vec<ModelElement>>(node["elements"].clone()) {
                elements_val = Some(parsed);
            }
        }
    }
    let resolved_map: HashMap<String, String> = textures.keys().map(|k| (k.clone(), resolve_tex_var(&textures[k], &textures))).collect();
    let mut elements = elements_val.unwrap_or_default();
    for el in &mut elements {
        for face in el.faces.values_mut() {
            face.texture = resolve_tex_var(&face.texture, &resolved_map);
        }
    }
    Some(ResolvedBlockModel { textures: resolved_map, elements })
}

#[tauri::command]
pub fn extract_mc_icon_assets(models: Vec<String>, item_textures: Vec<String>, extra_textures: Vec<String>, app: AppHandle) -> Result<McIconAssetsPayload, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let versions_dir = root.join(".minecraft").join("versions");
    let Some((ver, jar_path)) = find_best_client_jar(&versions_dir) else {
        return Ok(McIconAssetsPayload { available: false, source_version: None, models: HashMap::new(), textures: HashMap::new() });
    };
    let file = fs::File::open(&jar_path).map_err(|e| e.to_string())?;
    let mut zip = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    let mut out_models: HashMap<String, ResolvedBlockModel> = HashMap::new();
    let mut needed_tex: HashSet<String> = HashSet::new();
    for m in models {
        if let Some(resolved) = resolve_block_model(&mut zip, &m) {
            for el in &resolved.elements {
                for f in el.faces.values() { if !f.texture.starts_with('#') { needed_tex.insert(f.texture.clone()); } }
            }
            for tv in resolved.textures.values() { if !tv.starts_with('#') { needed_tex.insert(tv.clone()); } }
            out_models.insert(m, resolved);
        }
    }
    for it in item_textures { needed_tex.insert(format!("item/{}", strip_mc_ns(&it))); }
    for ex in extra_textures { needed_tex.insert(strip_mc_ns(&ex).to_string()); }
    let mut out_textures: HashMap<String, String> = HashMap::new();
    for tex in needed_tex {
        let clean = strip_mc_ns(&tex).trim_start_matches('/');
        let entry = format!("assets/minecraft/textures/{clean}.png");
        if let Some(url) = read_zip_png_data_url(&mut zip, &entry) {
            out_textures.insert(clean.to_string(), url);
        }
    }
    Ok(McIconAssetsPayload { available: true, source_version: Some(ver), models: out_models, textures: out_textures })
}

#[tauri::command]
pub fn load_rendered_mc_icons(app: AppHandle) -> Result<String, String> {
    crate::utils::read_noxen_json_store(&app, "noxen_mc_icons_cache_v2.json")
}

#[tauri::command]
pub fn save_rendered_mc_icons(data_json: String, app: AppHandle) -> Result<(), String> {
    crate::utils::write_noxen_json_store(&app, "noxen_mc_icons_cache_v2.json", data_json)
}
