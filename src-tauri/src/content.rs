#![allow(unused_imports)]
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager};
use crate::models::*;
use crate::utils::*;
use crate::instances::{delete_instance_directory, load_instances, save_instances};

fn api_http_client() -> &'static reqwest::Client {
    static API_CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    API_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(std::time::Duration::from_secs(10))
            .timeout(std::time::Duration::from_secs(15))
            .pool_max_idle_per_host(10)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

fn cf_uses_proxy(api_key: &Option<String>) -> bool {
    !matches!(api_key.as_deref(), Some(k) if !k.trim().is_empty())
}

fn cf_categories_cache() -> &'static std::sync::Mutex<std::collections::HashMap<u32, Vec<CurseForgeCategory>>> {
    static CACHE: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<u32, Vec<CurseForgeCategory>>>> = std::sync::OnceLock::new();
    CACHE.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()))
}

fn cf_search_cache() -> &'static std::sync::Mutex<std::collections::HashMap<String, (std::time::Instant, serde_json::Value)>> {
    static CACHE: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, (std::time::Instant, serde_json::Value)>>> = std::sync::OnceLock::new();
    CACHE.get_or_init(|| std::sync::Mutex::new(std::collections::HashMap::new()))
}

fn cf_search_cache_get(key: &str) -> Option<serde_json::Value> {
    let mut map = cf_search_cache().lock().ok()?;
    let ttl = std::time::Duration::from_secs(60);
    let hit = match map.get(key) {
        Some((stored_at, val)) if stored_at.elapsed() < ttl => Some(val.clone()),
        _ => None,
    };
    if hit.is_none() {
        map.remove(key);
    }
    hit
}

fn cf_search_cache_put(key: String, val: serde_json::Value) {
    if let Ok(mut map) = cf_search_cache().lock() {
        let ttl = std::time::Duration::from_secs(60);
        map.retain(|_, (stored_at, _)| stored_at.elapsed() < ttl);
        if map.len() >= 64 {
            if let Some(oldest_key) = map
                .iter()
                .min_by_key(|(_, (stored_at, _))| *stored_at)
                .map(|(k, _)| k.clone())
            {
                map.remove(&oldest_key);
            }
        }
        map.insert(key, (std::time::Instant::now(), val));
    }
}

fn format_http_status_error(status: reqwest::StatusCode, source_label: &str, using_cf_proxy: bool) -> String {
    let code = status.as_u16();
    if using_cf_proxy {
        match code {
            429 => "El proxy publico de CurseForge (api.curse.tools) alcanzo el limite de peticiones (HTTP 429). Espera unos segundos y reintenta, usa Modrinth o anade tu propia API key de CurseForge en Ajustes.".to_string(),
            401 | 403 => format!("El proxy publico de CurseForge (api.curse.tools) rechazo la solicitud (HTTP {}). Prueba Modrinth o anade tu propia API key de CurseForge en Ajustes.", code),
            500..=599 => format!("El proxy publico de CurseForge (api.curse.tools) no esta disponible temporalmente (HTTP {}). Reintenta en unos segundos, usa Modrinth o anade tu API key en Ajustes.", code),
            _ => format!("El proxy publico de CurseForge (api.curse.tools) devolvio un error (HTTP {}). Prueba Modrinth o anade tu API key de CurseForge en Ajustes.", code),
        }
    } else if source_label == "CurseForge" {
        match code {
            401 | 403 => format!("Tu API key de CurseForge fue rechazada (HTTP {}). Verifica que sea valida en Ajustes.", code),
            429 => "CurseForge alcanzo el limite de peticiones (HTTP 429). Espera unos segundos y reintenta.".to_string(),
            500..=599 => format!("Los servidores de CurseForge estan experimentando fallos (HTTP {}). Intenta de nuevo mas tarde.", code),
            _ => format!("CurseForge devolvio un error (HTTP {}).", code),
        }
    } else {
        match code {
            429 => format!("{} alcanzo el limite de peticiones (HTTP 429). Espera unos segundos y reintenta.", source_label),
            500..=599 => format!("Los servidores de {} no estan disponibles temporalmente (HTTP {}). Intenta de nuevo mas tarde.", source_label, code),
            _ => format!("{} devolvio un error (HTTP {}).", source_label, code),
        }
    }
}

fn format_request_error(err: &reqwest::Error, source_label: &str, using_cf_proxy: bool) -> String {
    if using_cf_proxy {
        if err.is_timeout() {
            "El proxy publico de CurseForge (api.curse.tools) tardo demasiado en responder (timeout). Reintenta, usa Modrinth o anade tu API key en Ajustes.".to_string()
        } else if err.is_connect() {
            "No se pudo conectar con el proxy publico de CurseForge (api.curse.tools). Revisa tu conexion, usa Modrinth o anade tu API key en Ajustes.".to_string()
        } else {
            format!("Error al consultar el proxy de CurseForge (api.curse.tools): {}. Prueba Modrinth o anade tu API key en Ajustes.", err)
        }
    } else if err.is_timeout() {
        format!("{} tardo demasiado en responder (timeout). Intenta de nuevo.", source_label)
    } else if err.is_connect() {
        format!("No se pudo conectar con {}. Revisa tu conexion a internet.", source_label)
    } else {
        format!("Error conectando con {}: {}", source_label, err)
    }
}

async fn send_json_with_retry<F>(
    mut make_request: F,
    source_label: &str,
    using_cf_proxy: bool,
) -> Result<serde_json::Value, String>
where
    F: FnMut() -> reqwest::RequestBuilder,
{
    let mut last_err = String::new();
    for attempt in 0..2 {
        match make_request().send().await {
            Ok(resp) => {
                let status = resp.status();
                if status.is_success() {
                    return resp
                        .json::<serde_json::Value>()
                        .await
                        .map_err(|e| format!("Respuesta JSON invalida de {}: {}", source_label, e));
                }
                let retryable = status == reqwest::StatusCode::TOO_MANY_REQUESTS || status.is_server_error();
                if retryable && attempt == 0 {
                    let wait_ms = resp
                        .headers()
                        .get(reqwest::header::RETRY_AFTER)
                        .and_then(|v| v.to_str().ok())
                        .and_then(|s| s.trim().parse::<u64>().ok())
                        .map(|secs| secs.saturating_mul(1000).clamp(600, 2500))
                        .unwrap_or(600);
                    drop(resp);
                    tokio::time::sleep(std::time::Duration::from_millis(wait_ms)).await;
                    continue;
                }
                last_err = format_http_status_error(status, source_label, using_cf_proxy);
                break;
            }
            Err(err) => {
                if err.is_timeout() && attempt == 0 {
                    tokio::time::sleep(std::time::Duration::from_millis(600)).await;
                    continue;
                }
                last_err = format_request_error(&err, source_label, using_cf_proxy);
                break;
            }
        }
    }
    Err(last_err)
}

#[tauri::command]
pub async fn get_curseforge_categories(
    class_id: u32,
    api_key: Option<String>,
) -> Result<Vec<CurseForgeCategory>, String> {
    if let Ok(map) = cf_categories_cache().lock() {
        if let Some(cached) = map.get(&class_id) {
            return Ok(cached.clone());
        }
    }

    let using_proxy = cf_uses_proxy(&api_key);
    let url = format!("{}/categories", cf_base_url(&api_key));
    let params = [
        ("gameId", "432".to_string()),
        ("classId", class_id.to_string()),
    ];

    let response = send_json_with_retry(
        || {
            cf_apply_auth(
                api_http_client()
                    .get(&url)
                    .header("Accept", "application/json")
                    .query(&params),
                &api_key,
            )
        },
        "CurseForge",
        using_proxy,
    )
    .await?;

    let entries = response["data"]
        .as_array()
        .ok_or("Respuesta invalida de categorias de CurseForge")?;

    let mut seen_ids = std::collections::HashSet::new();
    let mut categories = Vec::new();
    for item in entries {
        if item["isClass"].as_bool() == Some(true) {
            continue;
        }
        let Some(raw_id) = item["id"].as_u64() else {
            continue;
        };
        let Ok(id) = u32::try_from(raw_id) else {
            continue;
        };
        if id == 0 || !seen_ids.insert(id) {
            continue;
        }
        let name = item["name"].as_str().unwrap_or_default().trim().to_string();
        if name.is_empty() {
            continue;
        }
        let slug = item["slug"].as_str().unwrap_or_default().to_string();
        let icon_url = item["iconUrl"]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(String::from);
        categories.push(CurseForgeCategory {
            id,
            name,
            slug,
            icon_url,
        });
    }

    categories.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    if !categories.is_empty() {
        if let Ok(mut map) = cf_categories_cache().lock() {
            map.insert(class_id, categories.clone());
        }
    }

    Ok(categories)
}

#[tauri::command]
pub async fn search_modrinth_mods(
    client: tauri::State<'_, reqwest::Client>,
    project_type: Option<String>,
    query: String,
    versions: Vec<String>,
    loaders: Vec<String>,
    categories: Vec<String>,
    exclusions: Vec<String>,
    sort_index: String,
) -> Result<Vec<ModrinthProject>, String> {
    let ptype = match project_type.as_deref() { Some("modpack") => "modpack", Some("resourcepack") => "resourcepack", Some("datapack") => "datapack", Some("shader") => "shader", _ => "mod" };
    let mut facets: Vec<Vec<String>> = vec![vec![format!("project_type:{}", ptype)]];

    if !versions.is_empty() {
        facets.push(versions.iter().map(|v| format!("versions:{}", v)).collect());
    }

    if !loaders.is_empty() {
        facets.push(loaders.iter().map(|v| format!("categories:{}", v)).collect());
    }

    for cat in &categories {
        let clean = cat.trim().to_lowercase();
        if !clean.is_empty() {
            facets.push(vec![format!("categories:{}", clean)]);
        }
    }

    let allowed_exclusions = [
        "ai_content",
        "ai_functionality",
        "advertisements",
        "epilepsy_triggers",
        "system_interactions",
        "telemetry",
        "paid_features",
        "archived",
    ];

    for exclusion in exclusions {
        if allowed_exclusions.contains(&exclusion.as_str()) {
            facets.push(vec![format!("disclosure_types!={}", exclusion)]);
        }
    }

    let facets = serde_json::to_string(&facets).map_err(|e| e.to_string())?;

    let index = match sort_index.as_str() {
        "downloads" => "downloads",
        "follows" => "follows",
        "newest" => "newest",
        "updated" => "updated",
        _ => "relevance",
    };

    let response: serde_json::Value = client
        .get("https://api.modrinth.com/v2/search")
        .query(&[
            ("query", query.as_str()),
            ("facets", facets.as_str()),
            ("limit", "30"),
            ("index", index),
        ])
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let hits = response["hits"]
        .as_array()
        .ok_or("Respuesta inválida de Modrinth")?;

    let projects = hits.iter().map(|item| ModrinthProject {
        project_id: item["project_id"].as_str().unwrap_or_default().to_string(),
        slug: item["slug"].as_str().unwrap_or_default().to_string(),
        title: item["title"].as_str().unwrap_or_default().to_string(),
        description: item["description"].as_str().unwrap_or_default().to_string(),
        categories: item["categories"].as_array()
            .map(|values| values.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect())
            .unwrap_or_default(),
        downloads: item["downloads"].as_u64().unwrap_or(0),
        icon_url: item["icon_url"].as_str().map(String::from),
        gallery: item["gallery"].as_array()
            .map(|values| values.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect())
            .unwrap_or_default(),
        featured_gallery: item["featured_gallery"].as_str().map(String::from),
        author: item["author"].as_str().unwrap_or("Desconocido").to_string(),
        author_avatar: None,
    }).collect();

    Ok(projects)
}

#[tauri::command]
pub async fn search_modrinth_paged(
    project_type: Option<String>,
    query: String,
    versions: Vec<String>,
    loaders: Vec<String>,
    categories: Option<Vec<String>>,
    categories_include: Option<Vec<String>>,
    categories_exclude: Option<Vec<String>>,
    sort_index: String,
    offset: Option<u32>,
    limit: Option<u32>,
) -> Result<ModrinthSearchResponse, String> {
    let mut facets: Vec<Vec<String>> = Vec::new();
    if let Some(raw_ptype) = project_type.as_deref().map(str::trim) {
        let ptype = match raw_ptype {
            "" => None,
            "modpack" => Some("modpack"),
            "resourcepack" => Some("resourcepack"),
            "datapack" => Some("datapack"),
            "shader" => Some("shader"),
            "mod" => Some("mod"),
            _ => Some("mod"),
        };
        if let Some(pt) = ptype {
            facets.push(vec![format!("project_type:{}", pt)]);
        }
    }
    if !versions.is_empty() {
        facets.push(versions.iter().map(|v| format!("versions:{}", v)).collect());
    }
    let clean_loaders: Vec<String> = loaders
        .into_iter()
        .map(|v| v.trim().to_lowercase())
        .filter(|v| !v.is_empty())
        .map(|v| format!("categories:{}", v))
        .collect();
    if !clean_loaders.is_empty() {
        facets.push(clean_loaders);
    }
    let mut inc_cats: Vec<String> = Vec::new();
    for raw in categories.into_iter().flatten().chain(categories_include.into_iter().flatten()) {
        let clean = raw.trim().to_lowercase();
        if !clean.is_empty() && !inc_cats.contains(&clean) {
            inc_cats.push(clean);
        }
    }
    for cat in &inc_cats {
        facets.push(vec![format!("categories:{}", cat)]);
    }
    let mut exc_cats: Vec<String> = Vec::new();
    for raw in categories_exclude.into_iter().flatten() {
        let clean = raw.trim().to_lowercase();
        if !clean.is_empty() && !inc_cats.contains(&clean) && !exc_cats.contains(&clean) {
            exc_cats.push(clean);
        }
    }
    for cat in &exc_cats {
        facets.push(vec![format!("categories!={}", cat)]);
    }

    let facets_json = if facets.is_empty() {
        String::new()
    } else {
        serde_json::to_string(&facets).map_err(|e| e.to_string())?
    };
    let index = match sort_index.as_str() {
        "downloads" => "downloads",
        "follows" => "follows",
        "newest" => "newest",
        "updated" => "updated",
        _ => "relevance",
    };

    let limit_str = limit.unwrap_or(21).clamp(1, 50).to_string();
    let offset_str = offset.unwrap_or(0).to_string();

    let mut query_params: Vec<(&str, &str)> = vec![
        ("query", query.as_str()),
        ("limit", limit_str.as_str()),
        ("offset", offset_str.as_str()),
        ("index", index),
    ];
    if !facets_json.is_empty() {
        query_params.push(("facets", facets_json.as_str()));
    }

    let response = send_json_with_retry(
        || {
            api_http_client()
                .get("https://api.modrinth.com/v2/search")
                .header("Accept", "application/json")
                .query(&query_params)
        },
        "Modrinth",
        false,
    )
    .await?;

    let hits_arr = response["hits"]
        .as_array()
        .ok_or("Respuesta inválida de Modrinth")?;

    let hits = hits_arr.iter().map(|item| ModrinthProject {
        project_id: item["project_id"].as_str().unwrap_or_default().to_string(),
        slug: item["slug"].as_str().unwrap_or_default().to_string(),
        title: item["title"].as_str().unwrap_or_default().to_string(),
        description: item["description"].as_str().unwrap_or_default().to_string(),
        categories: item["categories"].as_array()
            .map(|values| values.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default(),
        downloads: item["downloads"].as_u64().unwrap_or(0),
        icon_url: item["icon_url"].as_str().map(String::from),
        gallery: item["gallery"].as_array()
            .map(|values| values.iter().filter_map(|v| v.as_str().map(String::from)).collect())
            .unwrap_or_default(),
        featured_gallery: item["featured_gallery"].as_str().map(String::from),
        author: item["author"].as_str().unwrap_or("Desconocido").to_string(),
        author_avatar: None,
    }).collect();

    let total_hits = response["total_hits"].as_u64().unwrap_or(0);

    Ok(ModrinthSearchResponse { hits, total_hits })
}

#[tauri::command]
pub async fn get_modrinth_versions(
    project_id: String,
) -> Result<Vec<ModrinthVersionInfo>, String> {
    if project_id.is_empty()
        || !project_id.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("Identificador de proyecto inválido".into());
    }

    let url = format!("https://api.modrinth.com/v2/project/{}/version", project_id);

    let response = send_json_with_retry(
        || {
            api_http_client()
                .get(&url)
                .header("Accept", "application/json")
        },
        "Modrinth",
        false,
    )
    .await?;

    let entries = response.as_array()
        .ok_or("Respuesta de versiones inválida")?;

    let versions = entries.iter().map(|item| {
        let pf = item["files"].as_array().and_then(|fs| fs.iter().find(|f| f["primary"].as_bool() == Some(true)).or_else(|| fs.first()));
        ModrinthVersionInfo {
            id: item["id"].as_str().unwrap_or_default().to_string(),
            version_number: item["version_number"].as_str().unwrap_or("Desconocida").to_string(),
            version_type: item["version_type"].as_str().unwrap_or("release").to_string(),
            game_versions: item["game_versions"].as_array()
                .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
                .unwrap_or_default(),
            loaders: item["loaders"].as_array()
                .map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect())
                .unwrap_or_default(),
            downloads: item["downloads"].as_u64().unwrap_or(0),
            date_published: item["date_published"].as_str().unwrap_or_default().to_string(),
            primary_filename: pf.and_then(|f| f["filename"].as_str()).map(String::from),
            sha1: pf.and_then(|f| f["hashes"]["sha1"].as_str()).map(|s| s.to_ascii_lowercase()),
            file_fingerprint: None,
        }
    }).collect();

    Ok(versions)
}

#[tauri::command]
pub async fn install_modrinth_mod(
    project_id: String,
    version_id: String,
    instance_id: String,
    content_type: Option<String>,
    app: AppHandle,
) -> Result<String, String> {
    if project_id.is_empty()
        || !project_id.chars().all(|c| c.is_ascii_alphanumeric())
        || version_id.is_empty()
        || !version_id.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("Identificador de proyecto o versión inválido".into());
    }

    let instances = load_instances(app.clone())?;
    let instance = instances.iter()
        .find(|item| item.id == instance_id)
        .ok_or("No se encontró la instancia seleccionada")?;

    let ctype = content_type.as_deref().unwrap_or("mod");
    let loader = instance.loader.to_lowercase();

    if ctype == "mod" && !["fabric", "forge", "neoforge", "quilt"].contains(&loader.as_str()) {
        return Err("Esta instancia necesita Fabric, Forge, NeoForge o Quilt para instalar mods.".into());
    }

    let client = app.state::<reqwest::Client>().inner().clone();
    let url = format!("https://api.modrinth.com/v2/version/{}", version_id);

    let version_data: serde_json::Value = client
        .get(&url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    if version_data["project_id"].as_str() != Some(project_id.as_str()) {
        return Err("La versión no pertenece a este proyecto.".into());
    }

    let files = version_data["files"].as_array()
        .ok_or("La versión no tiene archivos descargables")?;

    let file = files.iter()
        .find(|f| f["primary"].as_bool() == Some(true))
        .or_else(|| files.first())
        .ok_or("No se encontró el archivo")?;

    let filename = file["filename"].as_str()
        .ok_or("Nombre de archivo inválido")?;

    let lower_name = filename.to_ascii_lowercase();
    let valid_ext = if ctype == "mod" {
        lower_name.ends_with(".jar")
    } else {
        lower_name.ends_with(".zip") || lower_name.ends_with(".jar")
    };

    if !valid_ext
        || filename.contains('/')
        || filename.contains('\\')
        || !filename.chars().all(|c| c.is_ascii_alphanumeric() || "._-+() ".contains(c))
    {
        return Err("El archivo seleccionado no es compatible".into());
    }

    let download_url = file["url"].as_str()
        .ok_or("URL de descarga inválida")?;

    if !download_url.starts_with("https://") {
        return Err("La URL de descarga no es segura".into());
    }

    let bytes = client.get(download_url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_directory = instance_game_directory(&minecraft, &instance_id)?;
    let target_subdir = match ctype {
        "resourcepack" => "resourcepacks",
        "shader" => "shaderpacks",
        "datapack" => "datapacks",
        _ => "mods",
    };
    let target_directory = game_directory.join(target_subdir);

    fs::create_dir_all(&target_directory).map_err(|e| e.to_string())?;
    fs::write(target_directory.join(filename), &bytes).map_err(|e| e.to_string())?;

    let installed_deps = if ctype == "mod" {
        resolve_and_install_modrinth_deps(
            &client,
            &project_id,
            &version_data,
            &loader,
            &instance.version,
            &target_directory,
        )
        .await
    } else {
        Vec::new()
    };

    let (main_name, main_icon) = fetch_modrinth_project_meta(&client, &project_id)
        .await
        .unwrap_or_else(|| (filename.to_string(), None));

    let _ = app.emit(
        "mod-installed-notify",
        ModInstalledNotice {
            mod_name: main_name,
            mod_icon: main_icon,
            instance_name: instance.name.clone(),
            source: "modrinth".into(),
            dependencies: installed_deps.clone(),
        },
    );

    if installed_deps.is_empty() {
        Ok(format!("{} instalado en {}.", filename, instance.name))
    } else {
        Ok(format!(
            "{} (+{} dependencias) instalado en {}.",
            filename,
            installed_deps.len(),
            instance.name
        ))
    }
}

#[tauri::command]
pub async fn install_modrinth_modpack(
    project_id: String,
    version_id: String,
    instance_name: String,
    app: AppHandle,
) -> Result<ModpackInstallResult, String> {
    if project_id.is_empty()
        || !project_id.chars().all(|c| c.is_ascii_alphanumeric())
        || version_id.is_empty()
        || !version_id.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("Identificador de modpack o versión inválido".into());
    }

    let client = app.state::<reqwest::Client>().inner().clone();
    let _ = app.emit("install-progress", "Consultando versión del modpack...");

    let version_data: serde_json::Value = client
        .get(&format!("https://api.modrinth.com/v2/version/{}", version_id))
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    if version_data["project_id"].as_str() != Some(project_id.as_str()) {
        return Err("La versión no pertenece a este modpack.".into());
    }

    let files = version_data["files"].as_array()
        .ok_or("El modpack no contiene archivos descargables")?;

    let file = files.iter()
        .find(|f| f["primary"].as_bool() == Some(true))
        .or_else(|| files.first())
        .ok_or("No se encontró el archivo .mrpack")?;

    let download_url = file["url"].as_str()
        .ok_or("URL de descarga inválida")?;

    if !download_url.starts_with("https://") {
        return Err("La URL de descarga no es segura".into());
    }

    let _ = app.emit("install-progress", "Descargando paquete .mrpack...");
    let bytes = client.get(download_url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;

    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(&bytes))
        .map_err(|e| format!("No se pudo leer el archivo .mrpack: {}", e))?;

    let index_value: serde_json::Value = {
        let mut index_file = archive
            .by_name("modrinth.index.json")
            .map_err(|_| "El archivo .mrpack no contiene modrinth.index.json".to_string())?;
        let mut raw = Vec::new();
        std::io::Read::read_to_end(&mut index_file, &mut raw).map_err(|e| e.to_string())?;
        serde_json::from_slice(&raw).map_err(|e| e.to_string())?
    };

    let deps = &index_value["dependencies"];
    let mc_version = deps["minecraft"]
        .as_str()
        .ok_or("El modpack no especifica versión de Minecraft")?
        .to_string();

    let loader = if deps["fabric-loader"].is_string() {
        "Fabric"
    } else if deps["neoforge"].is_string() {
        "NeoForge"
    } else if deps["forge"].is_string() {
        "Forge"
    } else if deps["quilt-loader"].is_string() {
        "Quilt"
    } else {
        "Vanilla"
    }.to_string();

    let clean_name = if instance_name.trim().is_empty() {
        index_value["name"].as_str().unwrap_or("Modpack").trim().to_string()
    } else {
        instance_name.trim().to_string()
    };

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let safe_slug: String = project_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(8)
        .collect();
    let instance_id = format!("mp-{}-{}", safe_slug, ts);

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let temp_directory = minecraft.join("instances").join(format!(".tmp-{}", instance_id));
    if temp_directory.exists() {
        let _ = fs::remove_dir_all(&temp_directory);
    }
    fs::create_dir_all(&temp_directory).map_err(|e| e.to_string())?;
    let game_directory = temp_directory.clone();

    let mut download_queue = Vec::new();
    let mut installed_files = Vec::new();

    if let Some(pack_files) = index_value["files"].as_array() {
        for item in pack_files {
            if item["env"]["client"].as_str() == Some("unsupported") {
                continue;
            }
            let Some(rel_str) = item["path"].as_str() else { continue; };
            let rel_path = Path::new(rel_str);
            let is_safe = !rel_path.is_absolute()
                && rel_path.components().all(|c| matches!(c, std::path::Component::Normal(_)));
            if !is_safe {
                continue;
            }

            let Some(url_str) = item["downloads"].as_array().and_then(|d| d.first()).and_then(|u| u.as_str()) else {
                continue;
            };
            if !url_str.starts_with("https://") {
                continue;
            }

            let sha1_hash = item["hashes"]["sha1"].as_str().map(String::from);
            if let Some(fname) = rel_path.file_name().and_then(|n| n.to_str()) {
                if fname.ends_with(".jar") {
                    installed_files.push(fname.to_string());
                }
            }
            download_queue.push((url_str.to_string(), game_directory.join(rel_path), sha1_hash));
        }
    }

    if !download_queue.is_empty() {
        let _ = app.emit("install-progress", format!("Descargando {} archivos del modpack...", download_queue.len()));
        download_batch(&client, &app, download_queue, "Modpack").await?;
    }

    let _ = app.emit("install-progress", "Extrayendo configuraciones (overrides)...");
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(enclosed) = entry.enclosed_name() else { continue; };
        let rel = if let Ok(p) = enclosed.strip_prefix("overrides") {
            p.to_path_buf()
        } else if let Ok(p) = enclosed.strip_prefix("client-overrides") {
            p.to_path_buf()
        } else {
            continue;
        };
        if rel.as_os_str().is_empty() {
            continue;
        }
        let dest = game_directory.join(&rel);
        if entry.is_dir() {
            fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        } else {
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut out = Vec::new();
            std::io::Read::read_to_end(&mut entry, &mut out).map_err(|e| e.to_string())?;
            fs::write(dest, out).map_err(|e| e.to_string())?;
        }
    }

    let final_folder = unique_folder_name(&minecraft, &clean_name, None);
    let final_dir = minecraft.join("instances").join(&final_folder);
    let folder_meta = serde_json::json!({
        "format": "noxen-instance",
        "format_version": 1,
        "name": clean_name,
        "version": mc_version,
        "loader": loader,
        "icon_preset": "amethyst",
        "custom_icon_data_url": serde_json::Value::Null
    });
    if let Ok(meta_bytes) = serde_json::to_vec_pretty(&folder_meta) {
        let _ = fs::write(game_directory.join("noxen.instance.json"), meta_bytes);
    }
    let _ = fs::write(game_directory.join(".noxen-installing"), b"1");
    if let Err(e) = fs::rename(&game_directory, &final_dir) {
        let _ = fs::remove_dir_all(&game_directory);
        return Err(format!("No se pudo finalizar carpeta de instancia: {e}"));
    }

    let new_instance = Instance {
        id: instance_id,
        name: clean_name.clone(),
        version: mc_version.clone(),
        loader: loader.clone(),
        java_path: None,
        icon_preset: Some("amethyst".into()),
        folder_name: Some(final_folder.clone()),
        custom_memory_mb: None,
        jvm_args: None,
        custom_window: false,
        window_width: None,
        window_height: None,
        fullscreen: None,
        pre_launch_hook: None,
        post_exit_hook: None,
        play_time_secs: 0,
        last_played_at: None,
    };

    let mut instances = load_instances(app.clone())?;
    instances.retain(|i| i.id != new_instance.id && i.folder_name.as_deref().map(|f| !f.eq_ignore_ascii_case(&final_folder)).unwrap_or(true));
    instances.push(new_instance.clone());
    save_instances(app.clone(), instances)?;
    let _ = fs::remove_file(final_dir.join(".noxen-installing"));

    let _ = app.emit("install-progress", "Modpack instalado");
    Ok(ModpackInstallResult {
        instance: new_instance,
        installed_files,
        message: format!("Modpack {} ({} {}) instalado como nueva instancia.", clean_name, loader, mc_version),
    })
}

#[tauri::command]
pub async fn update_modpack_instance(
    instance_id: String,
    source: String,
    project_id: String,
    version_id: String,
    api_key: Option<String>,
    app: AppHandle,
) -> Result<ModpackInstallResult, String> {
    let instances = load_instances(app.clone())?;
    let target = instances.iter().find(|i| i.id == instance_id).ok_or("Instancia no encontrada")?.clone();
    let temp_name = format!("{} (actualizando {})", target.name, unix_now_secs());
    let res = if source == "curseforge" {
        install_curseforge_modpack(project_id, version_id, temp_name, api_key, app.clone()).await?
    } else {
        install_modrinth_modpack(project_id, version_id, temp_name, app.clone()).await?
    };
    match swap_modpack_into_instance(&app, &target.id, &res.instance.id, &res.instance.version, &res.instance.loader) {
        Ok(updated) => Ok(ModpackInstallResult {
            instance: updated,
            installed_files: res.installed_files,
            message: res.message,
        }),
        Err(e) => {
            let _ = delete_instance_directory(res.instance.id.clone(), app.clone());
            if let Ok(mut list) = load_instances(app.clone()) {
                list.retain(|i| i.id != res.instance.id);
                let _ = save_instances(app.clone(), list);
            }
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn get_modrinth_author_avatar(
    client: tauri::State<'_, reqwest::Client>,
    username: String,
) -> Result<Option<String>, String> {
    if username.is_empty()
        || !username.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Ok(None);
    }

    let url = format!("https://api.modrinth.com/v2/user/{}", username);

    let response = client
        .get(&url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?;

    if response.status().as_u16() == 404 {
        return Ok(None);
    }

    let data: serde_json::Value = response
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    Ok(data["avatar_url"].as_str().map(String::from))
}

pub(crate) fn swap_modpack_into_instance(
    app: &AppHandle,
    old_id: &str,
    temp_id: &str,
    new_version: &str,
    new_loader: &str,
) -> Result<Instance, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let old_dir = instance_game_directory(&minecraft, old_id)?;
    let new_dir = instance_game_directory(&minecraft, temp_id)?;
    if old_dir == new_dir {
        return Err("La instancia temporal coincide con la original".into());
    }
    let keep = [
        "saves", "screenshots", "options.txt", "optionsof.txt", "optionsshaders.txt",
        "servers.dat", "logs", "crash-reports", "resourcepacks", "shaderpacks",
        "noxen.instance.json", "icon.png",
    ];
    if old_dir.is_dir() {
        for entry in fs::read_dir(&old_dir).map_err(|e| e.to_string())?.flatten() {
            let name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if keep.contains(&name.as_str()) {
                continue;
            }
            let p = entry.path();
            let removed = if p.is_dir() { fs::remove_dir_all(&p) } else { fs::remove_file(&p) };
            removed.map_err(|e| format!("No se pudo limpiar la instancia (Minecraft abierto?): {e}"))?;
        }
    }
    fs::create_dir_all(&old_dir).map_err(|e| e.to_string())?;
    merge_move_dir(&new_dir, &old_dir)?;
    let _ = fs::remove_dir_all(&new_dir);
    let mut list = load_instances(app.clone())?;
    list.retain(|i| i.id != temp_id);
    let idx = list.iter().position(|i| i.id == old_id).ok_or("Instancia no encontrada")?;
    list[idx].version = new_version.to_string();
    list[idx].loader = new_loader.to_string();
    let updated = list[idx].clone();
    save_instances(app.clone(), list)?;
    Ok(updated)
}

#[tauri::command]
pub async fn search_curseforge_paged(
    project_type: Option<String>,
    query: String,
    versions: Vec<String>,
    loaders: Vec<String>,
    category_ids: Option<Vec<u32>>,
    exclude_category_ids: Option<Vec<u32>>,
    sort_index: String,
    offset: Option<u32>,
    limit: Option<u32>,
    api_key: Option<String>,
) -> Result<ModrinthSearchResponse, String> {
    let class_id = match project_type.as_deref().map(str::trim) {
        Some("mod") => Some("6"),
        Some("modpack") => Some("4471"),
        Some("resourcepack") => Some("12"),
        Some("shader") => Some("6552"),
        Some("datapack") => Some("6945"),
        None | Some("") => None,
        Some(_) => Some("6"),
    };

    let sort_field = match sort_index.as_str() {
        "downloads" => "6",
        "updated" => "3",
        "newest" => "11",
        "follows" => "2",
        _ => "2",
    };

    let mut params: Vec<(&str, String)> = vec![
        ("gameId", "432".into()),
        ("sortField", sort_field.into()),
        ("sortOrder", "desc".into()),
        ("index", offset.unwrap_or(0).to_string()),
        ("pageSize", limit.unwrap_or(21).clamp(1, 50).to_string()),
    ];

    if let Some(cid) = class_id {
        params.push(("classId", cid.into()));
    }
    if !query.trim().is_empty() {
        params.push(("searchFilter", query.trim().to_string()));
    }
    if let Some(v) = versions.first() {
        if !v.trim().is_empty() {
            params.push(("gameVersion", v.trim().to_string()));
        }
    }
    let mut include_ids: Vec<u32> = Vec::new();
    if let Some(cats) = category_ids {
        for cat_id in cats {
            if cat_id > 0 && !include_ids.contains(&cat_id) {
                include_ids.push(cat_id);
            }
            if include_ids.len() >= 10 {
                break;
            }
        }
        if !include_ids.is_empty() {
            let joined = include_ids.iter().map(|id| id.to_string()).collect::<Vec<_>>().join(",");
            params.push(("categoryIds", format!("[{}]", joined)));
        }
    }
    let mut exclude_set: std::collections::HashSet<u32> = std::collections::HashSet::new();
    if let Some(exc_cats) = exclude_category_ids {
        for cat_id in exc_cats {
            if cat_id > 0 && !include_ids.contains(&cat_id) {
                exclude_set.insert(cat_id);
            }
        }
    }

    let supports_loaders = matches!(
        project_type.as_deref().map(str::trim),
        None | Some("") | Some("mod") | Some("modpack")
    );
    if supports_loaders {
        let mut cf_loaders: Vec<&str> = Vec::new();
        for ld in &loaders {
            let cf_loader = match ld.trim().to_lowercase().as_str() {
                "forge" => Some("1"),
                "fabric" => Some("4"),
                "quilt" => Some("5"),
                "neoforge" => Some("6"),
                _ => None,
            };
            if let Some(code) = cf_loader {
                if !cf_loaders.contains(&code) {
                    cf_loaders.push(code);
                }
            }
            if cf_loaders.len() >= 5 {
                break;
            }
        }
        if !cf_loaders.is_empty() {
            params.push(("modLoaderTypes", format!("[{}]", cf_loaders.join(","))));
        }
    }

    let using_proxy = cf_uses_proxy(&api_key);
    let url = format!("{}/mods/search", cf_base_url(&api_key));
    let req_offset = offset.unwrap_or(0);
    let req_limit = limit.unwrap_or(21).clamp(1, 50);

    let (filtered_items, total_hits): (Vec<serde_json::Value>, u64) = if exclude_set.is_empty() {
        let cache_key = format!(
            "{}|{}",
            url,
            params.iter().map(|(k, v)| format!("{}={}", k, v)).collect::<Vec<_>>().join("&")
        );
        let response = if let Some(cached) = cf_search_cache_get(&cache_key) {
            cached
        } else {
            let fetched = send_json_with_retry(
                || {
                    cf_apply_auth(
                        api_http_client()
                            .get(&url)
                            .header("Accept", "application/json")
                            .query(&params),
                        &api_key,
                    )
                },
                "CurseForge",
                using_proxy,
            )
            .await?;
            cf_search_cache_put(cache_key, fetched.clone());
            fetched
        };
        let arr = response["data"].as_array().ok_or("Respuesta inválida de CurseForge")?;
        let total = response["pagination"]["totalCount"].as_u64().unwrap_or(0);
        (arr.clone(), total)
    } else {
        let start_scan: u32 = if (req_offset as usize) < 250 { 0 } else { req_offset };
        let skip_count: usize = if start_scan == 0 { req_offset as usize } else { 0 };
        let needed: usize = skip_count.saturating_add(req_limit as usize);
        let mut scan_index = start_scan;
        let mut kept: Vec<serde_json::Value> = Vec::new();
        let mut excluded_seen: u64 = 0;
        let mut raw_total: u64 = 0;
        let mut batches: usize = 0;
        while kept.len() < needed && batches < 6 {
            let mut batch_params = params.clone();
            for (k, v) in batch_params.iter_mut() {
                if *k == "index" {
                    *v = scan_index.to_string();
                } else if *k == "pageSize" {
                    *v = "50".to_string();
                }
            }
            let cache_key = format!(
                "{}|{}",
                url,
                batch_params.iter().map(|(k, v)| format!("{}={}", k, v)).collect::<Vec<_>>().join("&")
            );
            let response = if let Some(cached) = cf_search_cache_get(&cache_key) {
                cached
            } else {
                let fetched = send_json_with_retry(
                    || {
                        cf_apply_auth(
                            api_http_client()
                                .get(&url)
                                .header("Accept", "application/json")
                                .query(&batch_params),
                            &api_key,
                        )
                    },
                    "CurseForge",
                    using_proxy,
                )
                .await?;
                cf_search_cache_put(cache_key, fetched.clone());
                fetched
            };
            let arr = response["data"].as_array().ok_or("Respuesta inválida de CurseForge")?;
            raw_total = response["pagination"]["totalCount"].as_u64().unwrap_or(raw_total);
            let arr_len = arr.len();
            for item in arr {
                let has_excluded = item["categories"]
                    .as_array()
                    .map(|cats| {
                        cats.iter().any(|c| {
                            c["id"]
                                .as_u64()
                                .and_then(|id| u32::try_from(id).ok())
                                .map(|id| exclude_set.contains(&id))
                                .unwrap_or(false)
                        })
                    })
                    .unwrap_or(false);
                if has_excluded {
                    excluded_seen += 1;
                } else {
                    kept.push(item.clone());
                }
            }
            scan_index = scan_index.saturating_add(arr_len as u32);
            batches += 1;
            if arr_len < 50 || (raw_total > 0 && (scan_index as u64) >= raw_total) {
                break;
            }
        }
        let adjusted_total = if start_scan == 0 && (raw_total == 0 || (scan_index as u64) >= raw_total) {
            kept.len() as u64
        } else {
            raw_total.saturating_sub(excluded_seen)
        };
        let page_items = kept.into_iter().skip(skip_count).take(req_limit as usize).collect::<Vec<_>>();
        (page_items, adjusted_total)
    };

    let data = &filtered_items;
    let hits = data.iter().map(|item| {
        let screenshots = item["screenshots"].as_array()
            .map(|arr| arr.iter().filter_map(|s| s["thumbnailUrl"].as_str().or_else(|| s["url"].as_str()).map(String::from)).collect::<Vec<_>>())
            .unwrap_or_default();
        let first_author = item["authors"].as_array().and_then(|a| a.first());
        let author = first_author
            .and_then(|a| a["name"].as_str())
            .unwrap_or("CurseForge")
            .to_string();
        let author_avatar = first_author
            .and_then(|a| a["avatarUrl"].as_str())
            .filter(|s| !s.is_empty())
            .map(String::from);
        let cats = item["categories"].as_array()
            .map(|arr| arr.iter().filter_map(|c| c["name"].as_str().map(String::from)).collect())
            .unwrap_or_default();

        ModrinthProject {
            project_id: item["id"].as_u64().unwrap_or(0).to_string(),
            slug: item["slug"].as_str().unwrap_or_default().to_string(),
            title: item["name"].as_str().unwrap_or("Proyecto").to_string(),
            description: item["summary"].as_str().unwrap_or_default().to_string(),
            categories: cats,
            downloads: item["downloadCount"].as_f64().unwrap_or(0.0) as u64,
            icon_url: item["logo"]["thumbnailUrl"].as_str().or_else(|| item["logo"]["url"].as_str()).map(String::from),
            featured_gallery: screenshots.first().cloned(),
            gallery: screenshots,
            author,
            author_avatar,
        }
    }).collect();

    // total_hits ya calculado arriba (incluyendo filtro de exclusion cuando aplica)
    Ok(ModrinthSearchResponse { hits, total_hits })
}

#[tauri::command]
pub async fn get_curseforge_versions(
    project_id: String,
    api_key: Option<String>,
) -> Result<Vec<ModrinthVersionInfo>, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID de proyecto CurseForge inválido".into());
    }

    let using_proxy = cf_uses_proxy(&api_key);
    let url = format!("{}/mods/{}/files", cf_base_url(&api_key), project_id);
    let params = [("pageSize", "50")];
    let response = send_json_with_retry(
        || {
            cf_apply_auth(
                api_http_client()
                    .get(&url)
                    .header("Accept", "application/json")
                    .query(&params),
                &api_key,
            )
        },
        "CurseForge",
        using_proxy,
    )
    .await?;

    let entries = response["data"].as_array().ok_or("Sin archivos disponibles en CurseForge")?;
    let versions = entries.iter().map(|item| {
        let mut game_versions = Vec::new();
        let mut loaders = Vec::new();
        if let Some(gvs) = item["gameVersions"].as_array() {
            for gv in gvs.iter().filter_map(|x| x.as_str()) {
                let lower = gv.to_lowercase();
                if matches!(lower.as_str(), "fabric" | "forge" | "neoforge" | "quilt") {
                    loaders.push(lower);
                } else if gv.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
                    game_versions.push(gv.to_string());
                }
            }
        }
        let vtype = match item["releaseType"].as_u64().unwrap_or(1) {
            2 => "beta",
            3 => "alpha",
            _ => "release",
        }.to_string();

        let cf_sha1 = item["hashes"].as_array().and_then(|hs| hs.iter().find(|h| h["algo"].as_u64() == Some(1)).and_then(|h| h["value"].as_str())).map(|s| s.to_ascii_lowercase());
        ModrinthVersionInfo {
            id: item["id"].as_u64().unwrap_or(0).to_string(),
            version_number: item["displayName"].as_str()
                .or_else(|| item["fileName"].as_str())
                .unwrap_or("Desconocida")
                .to_string(),
            version_type: vtype,
            game_versions,
            loaders,
            downloads: item["downloadCount"].as_u64().unwrap_or(0),
            date_published: item["fileDate"].as_str().unwrap_or_default().to_string(),
            primary_filename: item["fileName"].as_str().map(String::from),
            sha1: cf_sha1,
            file_fingerprint: item["fileFingerprint"].as_u64(),
        }
    }).collect();

    Ok(versions)
}

#[tauri::command]
pub async fn install_curseforge_file(
    project_id: String,
    file_id: String,
    instance_id: String,
    content_type: Option<String>,
    api_key: Option<String>,
    app: AppHandle,
) -> Result<String, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit())
        || file_id.is_empty() || !file_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Identificador de CurseForge inválido".into());
    }

    let instances = load_instances(app.clone())?;
    let instance = instances.iter().find(|i| i.id == instance_id)
        .ok_or("No se encontró la instancia seleccionada")?;

    let ctype = content_type.as_deref().unwrap_or("mod");
    if ctype == "mod" && !["fabric", "forge", "neoforge", "quilt"].contains(&instance.loader.to_lowercase().as_str()) {
        return Err("Esta instancia necesita Fabric, Forge, NeoForge o Quilt para instalar mods.".into());
    }

    let client = app.state::<reqwest::Client>().inner().clone();
    let url = format!("{}/mods/{}/files/{}", cf_base_url(&api_key), project_id, file_id);
    let resp: serde_json::Value = cf_apply_auth(client.get(&url), &api_key)
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let file_data = &resp["data"];
    let filename = file_data["fileName"].as_str().ok_or("Nombre de archivo inválido")?;
    if filename.contains('/') || filename.contains('\\') {
        return Err("Nombre de archivo no seguro".into());
    }

    let fid_num: u64 = file_id.parse().map_err(|_| "ID de archivo inválido")?;
    let download_url = file_data["downloadUrl"].as_str()
        .map(String::from)
        .unwrap_or_else(|| cf_fallback_cdn_url(fid_num, filename));

    let bytes = client.get(&download_url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|_| "El autor desactivó las descargas externas en CurseForge para este archivo.".to_string())?
        .bytes().await.map_err(|e| e.to_string())?;

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let game_directory = instance_game_directory(&minecraft, &instance_id)?;
    let target_subdir = match ctype {
        "resourcepack" => "resourcepacks",
        "shader" => "shaderpacks",
        "datapack" => "datapacks",
        _ => "mods",
    };
    let target_dir = game_directory.join(target_subdir);
    fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
    fs::write(target_dir.join(filename), &bytes).map_err(|e| e.to_string())?;

    let installed_deps = if ctype == "mod" {
        resolve_and_install_cf_deps(
            &client,
            &api_key,
            &project_id,
            file_data,
            &instance.loader,
            &instance.version,
            &target_dir,
        )
        .await
    } else {
        Vec::new()
    };

    let (main_name, main_icon) = fetch_cf_project_meta(&client, &api_key, &project_id)
        .await
        .unwrap_or_else(|| (filename.to_string(), None));

    let _ = app.emit(
        "mod-installed-notify",
        ModInstalledNotice {
            mod_name: main_name,
            mod_icon: main_icon,
            instance_name: instance.name.clone(),
            source: "curseforge".into(),
            dependencies: installed_deps.clone(),
        },
    );

    if installed_deps.is_empty() {
        Ok(format!("{} instalado en {}.", filename, instance.name))
    } else {
        Ok(format!(
            "{} (+{} dependencias) instalado en {}.",
            filename,
            installed_deps.len(),
            instance.name
        ))
    }
}

#[tauri::command]
pub async fn install_curseforge_modpack(
    project_id: String,
    file_id: String,
    instance_name: String,
    api_key: Option<String>,
    app: AppHandle,
) -> Result<ModpackInstallResult, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit())
        || file_id.is_empty() || !file_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID de modpack CurseForge inválido".into());
    }

    let client = app.state::<reqwest::Client>().inner().clone();
    let _ = app.emit("install-progress", "Consultando archivo de CurseForge...");
    let file_url = format!("{}/mods/{}/files/{}", cf_base_url(&api_key), project_id, file_id);
    let resp: serde_json::Value = cf_apply_auth(client.get(&file_url), &api_key)
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

    let file_data = &resp["data"];
    let zip_name = file_data["fileName"].as_str().unwrap_or("modpack.zip");
    let fid_num: u64 = file_id.parse().map_err(|_| "ID inválido")?;
    let download_url = file_data["downloadUrl"].as_str()
        .map(String::from)
        .unwrap_or_else(|| cf_fallback_cdn_url(fid_num, zip_name));

    let _ = app.emit("install-progress", "Descargando paquete CurseForge (.zip)...");
    let bytes = client.get(&download_url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .bytes().await.map_err(|e| e.to_string())?;

    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(&bytes))
        .map_err(|e| format!("No se pudo abrir el .zip del modpack: {}", e))?;

    let manifest: serde_json::Value = {
        let mut mf = archive.by_name("manifest.json")
            .map_err(|_| "El modpack no contiene manifest.json".to_string())?;
        let mut raw = Vec::new();
        std::io::Read::read_to_end(&mut mf, &mut raw).map_err(|e| e.to_string())?;
        serde_json::from_slice(&raw).map_err(|e| e.to_string())?
    };

    let mc_version = manifest["minecraft"]["version"].as_str()
        .ok_or("No se encontró versión de Minecraft en manifest.json")?
        .to_string();

    let loader_id = manifest["minecraft"]["modLoaders"].as_array()
        .and_then(|arr| arr.first())
        .and_then(|m| m["id"].as_str())
        .unwrap_or("vanilla")
        .to_lowercase();

    let loader = if loader_id.starts_with("fabric") {
        "Fabric"
    } else if loader_id.starts_with("neoforge") {
        "NeoForge"
    } else if loader_id.starts_with("forge") {
        "Forge"
    } else if loader_id.starts_with("quilt") {
        "Quilt"
    } else {
        "Vanilla"
    }.to_string();

    let clean_name = if instance_name.trim().is_empty() {
        manifest["name"].as_str().unwrap_or("Modpack CurseForge").trim().to_string()
    } else {
        instance_name.trim().to_string()
    };

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let instance_id = format!("cf-{}-{}", project_id, ts);

    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    let temp_directory = minecraft.join("instances").join(format!(".tmp-{}", instance_id));
    if temp_directory.exists() {
        let _ = fs::remove_dir_all(&temp_directory);
    }
    let game_directory = temp_directory;
    let mods_dir = game_directory.join("mods");
    fs::create_dir_all(&mods_dir).map_err(|e| e.to_string())?;

    let file_ids: Vec<u64> = manifest["files"].as_array()
        .map(|arr| arr.iter().filter_map(|f| f["fileID"].as_u64()).collect())
        .unwrap_or_default();

    let mut download_queue = Vec::new();
    let mut installed_files = Vec::new();

    if !file_ids.is_empty() {
        let _ = app.emit("install-progress", format!("Resolviendo {} mods de CurseForge...", file_ids.len()));
        let batch_url = format!("{}/mods/files", cf_base_url(&api_key));
        let batch_resp: serde_json::Value = cf_apply_auth(
            client.post(&batch_url).json(&serde_json::json!({ "fileIds": file_ids })),
            &api_key,
        )
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;

        if let Some(items) = batch_resp["data"].as_array() {
            for f in items {
                let Some(fname) = f["fileName"].as_str() else { continue; };
                if fname.contains('/') || fname.contains('\\') {
                    continue;
                }
                let Some(fid) = f["id"].as_u64() else { continue; };
                let dl = f["downloadUrl"].as_str()
                    .map(String::from)
                    .unwrap_or_else(|| cf_fallback_cdn_url(fid, fname));
                if fname.ends_with(".jar") {
                    installed_files.push(fname.to_string());
                }
                download_queue.push((dl, mods_dir.join(fname), None));
            }
        }
    }

    if !download_queue.is_empty() {
        let _ = app.emit("install-progress", format!("Descargando {} mods...", download_queue.len()));
        download_batch(&client, &app, download_queue, "CurseForge").await?;
    }

    let overrides_prefix = manifest["overrides"].as_str().unwrap_or("overrides").trim_matches('/');
    let _ = app.emit("install-progress", "Extrayendo overrides...");
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let Some(enclosed) = entry.enclosed_name() else { continue; };
        let Ok(rel) = enclosed.strip_prefix(overrides_prefix) else { continue; };
        if rel.as_os_str().is_empty() {
            continue;
        }
        let dest = game_directory.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
        } else {
            if let Some(parent) = dest.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut out = Vec::new();
            std::io::Read::read_to_end(&mut entry, &mut out).map_err(|e| e.to_string())?;
            fs::write(dest, out).map_err(|e| e.to_string())?;
        }
    }

    let final_folder = unique_folder_name(&minecraft, &clean_name, None);
    let final_dir = minecraft.join("instances").join(&final_folder);
    let folder_meta = serde_json::json!({
        "format": "noxen-instance",
        "format_version": 1,
        "name": clean_name,
        "version": mc_version,
        "loader": loader,
        "icon_preset": "gold",
        "custom_icon_data_url": serde_json::Value::Null
    });
    if let Ok(meta_bytes) = serde_json::to_vec_pretty(&folder_meta) {
        let _ = fs::write(game_directory.join("noxen.instance.json"), meta_bytes);
    }
    let _ = fs::write(game_directory.join(".noxen-installing"), b"1");
    if let Err(e) = fs::rename(&game_directory, &final_dir) {
        let _ = fs::remove_dir_all(&game_directory);
        return Err(format!("No se pudo finalizar carpeta de instancia: {e}"));
    }

    let new_instance = Instance {
        id: instance_id,
        name: clean_name.clone(),
        version: mc_version.clone(),
        loader: loader.clone(),
        java_path: None,
        icon_preset: Some("gold".into()),
        folder_name: Some(final_folder.clone()),
        custom_memory_mb: None,
        jvm_args: None,
        custom_window: false,
        window_width: None,
        window_height: None,
        fullscreen: None,
        pre_launch_hook: None,
        post_exit_hook: None,
        play_time_secs: 0,
        last_played_at: None,
    };

    let mut instances = load_instances(app.clone())?;
    instances.retain(|i| i.id != new_instance.id && i.folder_name.as_deref().map(|f| !f.eq_ignore_ascii_case(&final_folder)).unwrap_or(true));
    instances.push(new_instance.clone());
    save_instances(app.clone(), instances)?;
    let _ = fs::remove_file(final_dir.join(".noxen-installing"));

    let _ = app.emit("install-progress", "Modpack instalado");
    Ok(ModpackInstallResult {
        instance: new_instance,
        installed_files,
        message: format!("Modpack {} ({} {}) instalado desde CurseForge.", clean_name, loader, mc_version),
    })
}

#[tauri::command]
pub async fn get_curseforge_project_details(
    client: tauri::State<'_, reqwest::Client>,
    project_id: String,
    api_key: Option<String>,
) -> Result<CurseForgeProjectDetails, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID de CurseForge inválido".into());
    }
    let base = cf_base_url(&api_key);
    let mod_res = cf_apply_auth(client.get(&format!("{}/mods/{}", base, project_id)), &api_key).send().await;
    let desc_res = cf_apply_auth(client.get(&format!("{}/mods/{}/description", base, project_id)), &api_key).send().await;
    let mut gallery = Vec::new();
    if let Ok(r) = mod_res {
        if let Ok(v) = r.json::<serde_json::Value>().await {
            if let Some(arr) = v["data"]["screenshots"].as_array() {
                for s in arr {
                    if let Some(u) = s["url"].as_str().or_else(|| s["thumbnailUrl"].as_str()) {
                        gallery.push(u.to_string());
                    }
                }
            }
        }
    }
    let mut description_html = String::new();
    if let Ok(r) = desc_res {
        if let Ok(v) = r.json::<serde_json::Value>().await {
            description_html = v["data"].as_str().unwrap_or_default().to_string();
        }
    }
    Ok(CurseForgeProjectDetails { description_html, gallery })
}

#[tauri::command]
pub async fn get_curseforge_file_changelog(
    client: tauri::State<'_, reqwest::Client>,
    project_id: String,
    file_id: String,
    api_key: Option<String>,
) -> Result<String, String> {
    if project_id.is_empty() || !project_id.chars().all(|c| c.is_ascii_digit())
        || file_id.is_empty() || !file_id.chars().all(|c| c.is_ascii_digit()) {
        return Err("ID inválido".into());
    }
    let url = format!("{}/mods/{}/files/{}/changelog", cf_base_url(&api_key), project_id, file_id);
    let v: serde_json::Value = cf_apply_auth(client.get(&url), &api_key)
        .send().await.map_err(|e| e.to_string())?
        .error_for_status().map_err(|e| e.to_string())?
        .json().await.map_err(|e| e.to_string())?;
    Ok(v["data"].as_str().unwrap_or("Sin notas de cambios.").to_string())
}

pub(crate) async fn fetch_modrinth_project_meta(
    client: &reqwest::Client,
    project_id: &str,
) -> Option<(String, Option<String>)> {
    let url = format!("https://api.modrinth.com/v2/project/{}", project_id);
    let data: serde_json::Value = client
        .get(&url)
        .header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .await
        .ok()?;
    let title = data["title"].as_str()?.to_string();
    let icon = data["icon_url"].as_str().map(String::from);
    Some((title, icon))
}

pub(crate) async fn resolve_and_install_modrinth_deps(
    client: &reqwest::Client,
    root_project_id: &str,
    root_version_data: &serde_json::Value,
    loader: &str,
    mc_version: &str,
    target_dir: &Path,
) -> Vec<InstalledDepNotice> {
    use std::collections::{HashSet, VecDeque};

    let mut installed = Vec::new();
    let mut visited = HashSet::new();
    visited.insert(root_project_id.to_string());

    let mut queue: VecDeque<(Option<String>, Option<String>, u8)> = VecDeque::new();
    if let Some(deps) = root_version_data["dependencies"].as_array() {
        for d in deps {
            if d["dependency_type"].as_str() == Some("required") {
                let pid = d["project_id"].as_str().map(String::from);
                let vid = d["version_id"].as_str().map(String::from);
                if pid.is_some() || vid.is_some() {
                    queue.push_back((pid, vid, 0));
                }
            }
        }
    }

    while let Some((opt_pid, opt_vid, depth)) = queue.pop_front() {
        if installed.len() >= 20 || depth > 2 {
            break;
        }
        if let Some(ref pid) = opt_pid {
            if visited.contains(pid) {
                continue;
            }
        }

        let ver_json: serde_json::Value = if let Some(ref vid) = opt_vid {
            let u = format!("https://api.modrinth.com/v2/version/{}", vid);
            match client.get(&u).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                Ok(r) if r.status().is_success() => match r.json().await {
                    Ok(v) => v,
                    Err(_) => continue,
                },
                _ => continue,
            }
        } else if let Some(ref pid) = opt_pid {
            let loaders_json = serde_json::to_string(&vec![loader]).unwrap_or_else(|_| "[]".into());
            let gv_json = serde_json::to_string(&vec![mc_version]).unwrap_or_else(|_| "[]".into());
            let u = format!(
                "https://api.modrinth.com/v2/project/{}/version?loaders={}&game_versions={}",
                pid, loaders_json, gv_json
            );
            let arr: Vec<serde_json::Value> = match client.get(&u).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                Ok(r) if r.status().is_success() => r.json().await.unwrap_or_default(),
                _ => Vec::new(),
            };
            if let Some(first) = arr.into_iter().next() {
                first
            } else {
                let u_any = format!(
                    "https://api.modrinth.com/v2/project/{}/version?loaders={}",
                    pid, loaders_json
                );
                let arr_any: Vec<serde_json::Value> = match client.get(&u_any).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                    Ok(r) if r.status().is_success() => r.json().await.unwrap_or_default(),
                    _ => Vec::new(),
                };
                match arr_any.into_iter().next() {
                    Some(first) => first,
                    None => continue,
                }
            }
        } else {
            continue;
        };

        let dep_pid = ver_json["project_id"]
            .as_str()
            .map(String::from)
            .or(opt_pid)
            .unwrap_or_default();
        if dep_pid.is_empty() || !visited.insert(dep_pid.clone()) {
            continue;
        }

        let files = match ver_json["files"].as_array() {
            Some(f) => f,
            None => continue,
        };
        let file = match files
            .iter()
            .find(|f| f["primary"].as_bool() == Some(true))
            .or_else(|| files.first())
        {
            Some(f) => f,
            None => continue,
        };
        let filename = match file["filename"].as_str() {
            Some(n) if !n.contains('/') && !n.contains('\\') && n.to_ascii_lowercase().ends_with(".jar") => n,
            _ => continue,
        };
        let dl_url = match file["url"].as_str() {
            Some(u) if u.starts_with("https://") => u,
            _ => continue,
        };

        let dest = target_dir.join(filename);
        let disabled_dest = target_dir.join(format!("{filename}.disabled"));
        if !dest.exists() && !disabled_dest.exists() {
            if let Ok(resp) = client.get(dl_url).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                if resp.status().is_success() {
                    if let Ok(bytes) = resp.bytes().await {
                        if fs::write(&dest, &bytes).is_ok() {
                            let (name, icon_url) = fetch_modrinth_project_meta(client, &dep_pid)
                                .await
                                .unwrap_or_else(|| (filename.to_string(), None));
                            installed.push(InstalledDepNotice {
                                name,
                                icon_url,
                                file_name: filename.to_string(),
                            });
                        }
                    }
                }
            }
        }

        if depth < 2 {
            if let Some(sub_deps) = ver_json["dependencies"].as_array() {
                for sd in sub_deps {
                    if sd["dependency_type"].as_str() == Some("required") {
                        let spid = sd["project_id"].as_str().map(String::from);
                        let svid = sd["version_id"].as_str().map(String::from);
                        if spid.is_some() || svid.is_some() {
                            queue.push_back((spid, svid, depth + 1));
                        }
                    }
                }
            }
        }
    }

    installed
}

pub(crate) async fn fetch_cf_project_meta(
    client: &reqwest::Client,
    api_key: &Option<String>,
    project_id: &str,
) -> Option<(String, Option<String>)> {
    let url = format!("{}/mods/{}", cf_base_url(api_key), project_id);
    let data: serde_json::Value = cf_apply_auth(client.get(&url), api_key)
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .await
        .ok()?;
    let mod_obj = &data["data"];
    let name = mod_obj["name"].as_str()?.to_string();
    let icon = mod_obj["logo"]["thumbnailUrl"]
        .as_str()
        .or_else(|| mod_obj["logo"]["url"].as_str())
        .map(String::from);
    Some((name, icon))
}

pub(crate) async fn resolve_and_install_cf_deps(
    client: &reqwest::Client,
    api_key: &Option<String>,
    root_mod_id: &str,
    root_file_data: &serde_json::Value,
    loader: &str,
    mc_version: &str,
    target_dir: &Path,
) -> Vec<InstalledDepNotice> {
    use std::collections::{HashSet, VecDeque};

    let mut installed = Vec::new();
    let mut visited = HashSet::new();
    visited.insert(root_mod_id.to_string());

    let loader_id: u32 = match loader.to_ascii_lowercase().as_str() {
        "forge" => 1,
        "fabric" => 4,
        "quilt" => 5,
        "neoforge" => 6,
        _ => 0,
    };

    let mut queue: VecDeque<(String, u8)> = VecDeque::new();
    if let Some(deps) = root_file_data["dependencies"].as_array() {
        for d in deps {
            if d["relationType"].as_u64() == Some(3) {
                if let Some(mid) = d["modId"].as_u64() {
                    queue.push_back((mid.to_string(), 0));
                }
            }
        }
    }

    while let Some((dep_id, depth)) = queue.pop_front() {
        if installed.len() >= 20 || depth > 2 || !visited.insert(dep_id.clone()) {
            continue;
        }

        let files_url = if loader_id > 0 {
            format!(
                "{}/mods/{}/files?gameVersion={}&modLoaderType={}&pageSize=10",
                cf_base_url(api_key),
                dep_id,
                mc_version,
                loader_id
            )
        } else {
            format!(
                "{}/mods/{}/files?gameVersion={}&pageSize=10",
                cf_base_url(api_key),
                dep_id,
                mc_version
            )
        };

        let files_resp: serde_json::Value = match cf_apply_auth(client.get(&files_url), api_key).send().await {
            Ok(r) if r.status().is_success() => r.json().await.unwrap_or_default(),
            _ => continue,
        };

        let file_data = match files_resp["data"].as_array().and_then(|a| a.first()) {
            Some(f) => f.clone(),
            None => continue,
        };

        let filename = match file_data["fileName"].as_str() {
            Some(n) if !n.contains('/') && !n.contains('\\') && n.to_ascii_lowercase().ends_with(".jar") => n.to_string(),
            _ => continue,
        };
        let fid_num = match file_data["id"].as_u64() {
            Some(id) => id,
            None => continue,
        };
        let dl_url = file_data["downloadUrl"]
            .as_str()
            .map(String::from)
            .unwrap_or_else(|| cf_fallback_cdn_url(fid_num, &filename));

        let dest = target_dir.join(&filename);
        let disabled_dest = target_dir.join(format!("{filename}.disabled"));
        if !dest.exists() && !disabled_dest.exists() {
            if let Ok(resp) = client.get(&dl_url).header("User-Agent", concat!("NOXEN/", env!("CARGO_PKG_VERSION"))).send().await {
                if resp.status().is_success() {
                    if let Ok(bytes) = resp.bytes().await {
                        if fs::write(&dest, &bytes).is_ok() {
                            let (name, icon_url) = fetch_cf_project_meta(client, api_key, &dep_id)
                                .await
                                .unwrap_or_else(|| (filename.clone(), None));
                            installed.push(InstalledDepNotice {
                                name,
                                icon_url,
                                file_name: filename,
                            });
                        }
                    }
                }
            }
        }

        if depth < 2 {
            if let Some(sub_deps) = file_data["dependencies"].as_array() {
                for sd in sub_deps {
                    if sd["relationType"].as_u64() == Some(3) {
                        if let Some(mid) = sd["modId"].as_u64() {
                            queue.push_back((mid.to_string(), depth + 1));
                        }
                    }
                }
            }
        }
    }

    installed
}
