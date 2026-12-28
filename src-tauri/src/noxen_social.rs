use serde::{Deserialize, Serialize};
use std::fs;
use tauri::{AppHandle, Emitter, Manager};
use crate::instances::{create_shared_instance_dir, load_instances, rename_instance_directory, save_instances};
use crate::models::{ImportedInstanceResult, Instance};
use crate::noxen_auth::get_valid_session;
use crate::noxen_pack::{build_manifest_json_v2, classify_shared_files_v2, import_noxen_v2_manifest_only_with_auth, is_safe_rel_path, is_valid_local_mod_path, LocalModAuth, LocalModCandidate, MAX_LOCAL_MOD_BYTES};
use crate::utils::decode_base64_data;

const MAX_PAYLOAD_BYTES: usize = 102_400;
const MAX_ICON_BYTES: usize = 28_000;
const CODE_ALPHA: &str = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SocialUserCard {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub mc_username: Option<String>,
    #[serde(default)] pub relation: Option<String>,
    #[serde(default)] pub is_friend: Option<bool>,
    #[serde(default)] pub is_self: Option<bool>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FriendItem {
    pub friendship_id: String,
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub mc_username: Option<String>,
    pub shared_count: i64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FriendRequestItem {
    pub friendship_id: String,
    pub direction: String,
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub mc_username: Option<String>,
    pub created_at: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BlockItem {
    pub user_id: String,
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub created_at: String,
}
#[derive(Clone, Debug, Serialize)]
pub struct SocialOverview { pub friends: Vec<FriendItem>, pub requests: Vec<FriendRequestItem>, pub blocks: Vec<BlockItem> }
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SharedInstanceSummary {
    pub id: String,
    pub owner_id: String,
    pub name: String,
    pub mc_version: String,
    pub loader: String,
    pub icon_preset: Option<String>,
    pub icon_data_url: Option<String>,
    pub visibility: String,
    #[serde(default = "default_true")] pub follows_global: bool,
    pub share_code: String,
    pub mods_count: i32,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)] pub owner: Option<SocialUserCard>,
}
fn default_true() -> bool { true }
#[derive(Clone, Debug, Serialize)]
pub struct PublishResult { pub item: SharedInstanceSummary, pub linked_mods: usize, pub local_uploaded: usize, pub local_reused: usize, pub unlinked_count: usize, pub oversized_files: Vec<String>, pub icon_dropped: bool, pub size_bytes: usize }
#[derive(Clone, Debug, Serialize)]
pub struct PublishPreviewResult { pub linked_mods: usize, pub linked_other: usize, pub local_mods: Vec<LocalModCandidate>, pub oversized_mods: Vec<LocalModCandidate>, pub skipped_other_local: Vec<LocalModCandidate> }
#[derive(Clone, Debug, Serialize)]
pub struct FriendProfilePayload { pub profile: SocialUserCard, pub instances: Vec<SharedInstanceSummary> }
#[derive(Deserialize)]
struct SharedInstanceFull {
    id: String, owner_id: String, name: String, mc_version: String, loader: String,
    icon_preset: Option<String>, icon_data_url: Option<String>, visibility: String,
    share_code: String, mods_count: i32, manifest: serde_json::Value, created_at: String, updated_at: String,
}
impl SharedInstanceFull {
    fn into_summary(self, owner: Option<SocialUserCard>) -> SharedInstanceSummary {
        SharedInstanceSummary { id: self.id, owner_id: self.owner_id, name: self.name, mc_version: self.mc_version, loader: self.loader, icon_preset: self.icon_preset, icon_data_url: sanitize_icon(self.icon_data_url), visibility: self.visibility, follows_global: true, share_code: self.share_code, mods_count: self.mods_count, created_at: self.created_at, updated_at: self.updated_at, owner }
    }
}
fn is_uuid(s: &str) -> bool { s.len() == 36 && s.bytes().enumerate().all(|(i, b)| if matches!(i, 8|13|18|23) { b == b'-' } else { b.is_ascii_hexdigit() }) }
fn clean_avatar(u: Option<String>) -> Option<String> { u.filter(|s| s.starts_with("https://") && s.len() <= 500) }
fn sanitize_icon(u: Option<String>) -> Option<String> {
    let s = u?.trim().to_string();
    let ok = s.starts_with("data:image/png;base64,") || s.starts_with("data:image/jpeg;base64,") || s.starts_with("data:image/webp;base64,");
    if ok && s.len() <= MAX_ICON_BYTES && decode_base64_data(&s).is_ok() { Some(s) } else { None }
}
fn normalize_visibility(v: Option<&str>) -> Result<String, String> {
    let val = v.unwrap_or("private").trim().to_ascii_lowercase();
    let val = if val.is_empty() { "private".to_string() } else { val };
    if matches!(val.as_str(), "private" | "friends" | "public") { Ok(val) } else { Err("Visibilidad no válida.".into()) }
}
fn normalize_share_code(raw: &str) -> Result<String, String> {
    let c = raw.trim().to_ascii_uppercase();
    let Some(rest) = c.strip_prefix("NOXEN-") else { return Err("El código debe tener formato NOXEN-XXXXXX.".into()); };
    if rest.len() != 6 || !rest.chars().all(|ch| CODE_ALPHA.contains(ch)) { return Err("Código inválido. Usa formato NOXEN-XXXXXX.".into()); }
    Ok(c)
}
fn truncate_chars(s: &str, max: usize) -> String { s.trim().chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string() }
fn approx_pg_json_len(v: &serde_json::Value) -> Result<usize, String> {
    let raw = serde_json::to_vec(v).map_err(|e| e.to_string())?;
    Ok(raw.len() + raw.iter().filter(|&&b| b == b':' || b == b',').count())
}
fn validate_received_manifest(manifest: &serde_json::Value) -> Result<(), String> {
    if approx_pg_json_len(manifest)? > MAX_PAYLOAD_BYTES { return Err("El manifiesto supera el límite de 100 KB.".into()); }
    let obj = manifest.as_object().ok_or_else(|| "Manifiesto inválido.".to_string())?;
    for k in obj.keys() {
        if !matches!(k.as_str(), "format"|"format_version"|"name"|"version"|"loader"|"loader_version"|"icon_preset"|"files"|"exported_at") { return Err(format!("Campo no permitido en manifiesto: {k}")); }
    }
    if obj.get("format").and_then(|v| v.as_str()) != Some("noxen-instance") || obj.get("format_version").and_then(|v| v.as_u64()) != Some(2) { return Err("Solo se admiten manifiestos NOXEN v2.".into()); }
    let name = obj.get("name").and_then(|v| v.as_str()).unwrap_or("").trim();
    let ver = obj.get("version").and_then(|v| v.as_str()).unwrap_or("").trim();
    let ldr = obj.get("loader").and_then(|v| v.as_str()).unwrap_or("").trim();
    if name.is_empty() || name.chars().count() > 60 || name.chars().any(|c| c.is_control()) { return Err("Nombre de instancia inválido en el manifiesto.".into()); }
    if ver.is_empty() || ver.chars().count() > 32 || ver.chars().any(|c| c.is_control()) { return Err("Versión inválida en el manifiesto.".into()); }
    if ldr.is_empty() || ldr.chars().count() > 24 || !ldr.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ' '|'_'|'.'|'-')) { return Err("Loader inválido en el manifiesto.".into()); }
    if let Some(lv) = obj.get("loader_version").and_then(|v| v.as_str()) { if lv.chars().count() > 48 || lv.chars().any(|c| c.is_control()) { return Err("loader_version inválido.".into()); } }
    let files = obj.get("files").and_then(|v| v.as_array()).ok_or_else(|| "Lista de mods inválida.".to_string())?;
    if files.len() > 2000 { return Err("Demasiados archivos en el manifiesto.".into()); }
    for item in files {
        let fo = item.as_object().ok_or_else(|| "Entrada de mod inválida.".to_string())?;
        for k in fo.keys() { if !matches!(k.as_str(), "path"|"type"|"source"|"projectId"|"fileId"|"sha1"|"size"|"enabled") { return Err("Entrada de mod con campo no permitido.".into()); } }
        let path = fo.get("path").and_then(|v| v.as_str()).unwrap_or("");
        let allowed_root = path.starts_with("mods/") || path.starts_with("resourcepacks/") || path.starts_with("shaderpacks/");
        if !allowed_root || !is_safe_rel_path(path) || path.contains("/.") { return Err("Ruta insegura detectada en el manifiesto recibido.".into()); }
        let src = fo.get("source").and_then(|v| v.as_str()).unwrap_or("").to_ascii_lowercase();
        if src != "modrinth" && src != "curseforge" && src != "local" { return Err("Origen de mod no permitido.".into()); }
        let ftype = fo.get("type").and_then(|v| v.as_str()).unwrap_or("mod");
        let pid = fo.get("projectId").and_then(|v| v.as_str()).unwrap_or("");
        let fid = fo.get("fileId").and_then(|v| v.as_str()).unwrap_or("");
        let sha = fo.get("sha1").and_then(|v| v.as_str()).unwrap_or("");
        if src == "local" {
            if ftype != "mod" || !is_valid_local_mod_path(path) { return Err(format!("Solo se permiten mods/*.jar locales ({path}).")); }
            if pid != "local" || fid.len() != 40 || !fid.bytes().all(|b| b.is_ascii_hexdigit()) || !sha.eq_ignore_ascii_case(fid) {
                return Err(format!("Firma local inválida ({path})."));
            }
            let sz = fo.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
            if sz == 0 || sz > MAX_LOCAL_MOD_BYTES { return Err(format!("Mod local fuera del límite de 50 MB ({path}).")); }
        } else {
            let ids_ok = if src == "curseforge" { (1..=16).contains(&pid.len()) && (1..=16).contains(&fid.len()) && pid.bytes().all(|b| b.is_ascii_digit()) && fid.bytes().all(|b| b.is_ascii_digit()) } else { (1..=64).contains(&pid.len()) && (1..=64).contains(&fid.len()) && pid.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_'|'-')) && fid.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_'|'-')) };
            if !ids_ok { return Err(format!("ID de mod inválido ({src}: {path}).")); }
            if !sha.is_empty() && (sha.len() != 40 || !sha.bytes().all(|b| b.is_ascii_hexdigit())) { return Err("SHA-1 inválido en el manifiesto.".into()); }
        }
    }
    Ok(())
}
async fn supa_err(resp: reqwest::Response, fallback: &str) -> String {
    let code = resp.status().as_u16();
    let body = resp.text().await.unwrap_or_default();
    if code == 401 { return "Tu sesión expiró. Inicia sesión de nuevo.".into(); }
    if code == 403 {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&body) {
            let m = v["message"].as_str().unwrap_or("");
            if !m.is_empty() && m.len() < 160 { return format!("Sin permiso (403): {m}"); }
        }
        return "No tienes permiso para realizar esta acción (HTTP 403).".into();
    }
    if body.contains("23505") { return "Ya existe una solicitud o registro para este usuario.".into(); }
    if body.contains("100 KB") { return "El manifiesto supera el límite de 100 KB.".into(); }
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(&body) { if let Some(m) = v["message"].as_str() { if !m.is_empty() && m.len() < 160 { return m.to_string(); } } }
    format!("{fallback} (HTTP {code}).")
}
async fn rpc_json<T: serde::de::DeserializeOwned>(app: &AppHandle, fn_name: &str, body: serde_json::Value) -> Result<T, String> {
    let (url, key, tok, _) = get_valid_session(app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.post(format!("{url}/rest/v1/rpc/{fn_name}")).header("apikey", &key).bearer_auth(&tok).json(&body).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "Error en servidor").await); }
    resp.json::<T>().await.map_err(|e| format!("Respuesta inválida: {e}"))
}
async fn fetch_visible_profile_opt(app: &AppHandle, user_id: &str) -> Option<SocialUserCard> {
    let mut rows: Vec<SocialUserCard> = rpc_json(app, "get_visible_profile", serde_json::json!({ "p_user_id": user_id })).await.ok()?;
    let mut c = rows.pop()?; c.avatar_url = clean_avatar(c.avatar_url); Some(c)
}
#[tauri::command]
pub async fn social_search_user(username: String, app: AppHandle) -> Result<Option<SocialUserCard>, String> {
    let clean = username.trim().to_string();
    if clean.len() < 3 || clean.len() > 20 || !clean.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.'|'_'|'-')) { return Err("Escribe un usuario exacto válido (3 a 20 caracteres).".into()); }
    let mut rows: Vec<SocialUserCard> = rpc_json(&app, "find_user_by_exact_username", serde_json::json!({ "p_username": clean })).await?;
    Ok(rows.pop().map(|mut c| { c.avatar_url = clean_avatar(c.avatar_url); c }))
}
#[tauri::command]
pub async fn social_get_overview(app: AppHandle) -> Result<SocialOverview, String> {
    let mut friends: Vec<FriendItem> = rpc_json(&app, "list_my_friends", serde_json::json!({})).await?;
    let mut requests: Vec<FriendRequestItem> = rpc_json(&app, "list_friend_requests", serde_json::json!({})).await?;
    let mut blocks: Vec<BlockItem> = rpc_json(&app, "list_my_blocks", serde_json::json!({})).await?;
    for f in &mut friends { f.avatar_url = clean_avatar(f.avatar_url.take()); }
    for r in &mut requests { r.avatar_url = clean_avatar(r.avatar_url.take()); }
    for b in &mut blocks { b.avatar_url = clean_avatar(b.avatar_url.take()); }
    Ok(SocialOverview { friends, requests, blocks })
}
#[tauri::command]
pub async fn social_send_friend_request(target_user_id: String, app: AppHandle) -> Result<(), String> {
    if !is_uuid(&target_user_id) { return Err("Usuario inválido.".into()); }
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    if target_user_id == uid { return Err("No puedes agregarte a ti mismo.".into()); }
    let http = app.state::<reqwest::Client>();
    let resp = http.post(format!("{url}/rest/v1/friendships")).header("apikey", &key).bearer_auth(&tok).header("Prefer", "return=minimal").json(&serde_json::json!({ "requester_id": uid, "addressee_id": target_user_id, "status": "pending" })).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo enviar la solicitud").await); }
    Ok(())
}
#[tauri::command]
pub async fn social_accept_friend_request(friendship_id: String, app: AppHandle) -> Result<(), String> {
    if !is_uuid(&friendship_id) { return Err("Solicitud inválida.".into()); }
    let (url, key, tok, _) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.patch(format!("{url}/rest/v1/friendships")).header("apikey", &key).bearer_auth(&tok).header("Prefer", "return=representation").query(&[("id", format!("eq.{friendship_id}")), ("select", "id".into())]).json(&serde_json::json!({ "status": "accepted" })).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo aceptar la solicitud").await); }
    let rows = resp.json::<Vec<serde_json::Value>>().await.unwrap_or_default();
    if rows.is_empty() { return Err("Solicitud no disponible o sin permiso.".into()); } Ok(())
}
#[tauri::command]
pub async fn social_delete_friendship(friendship_id: String, app: AppHandle) -> Result<(), String> {
    if !is_uuid(&friendship_id) { return Err("Registro inválido.".into()); }
    let (url, key, tok, _) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.delete(format!("{url}/rest/v1/friendships")).header("apikey", &key).bearer_auth(&tok).query(&[("id", format!("eq.{friendship_id}"))]).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo eliminar").await); } Ok(())
}
#[tauri::command]
pub async fn social_block_user(target_user_id: String, app: AppHandle) -> Result<(), String> {
    if !is_uuid(&target_user_id) { return Err("Usuario inválido.".into()); }
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    if target_user_id == uid { return Err("No puedes bloquearte a ti mismo.".into()); }
    let http = app.state::<reqwest::Client>();
    let resp = http.post(format!("{url}/rest/v1/user_blocks")).header("apikey", &key).bearer_auth(&tok).header("Prefer", "resolution=ignore-duplicates,return=minimal").json(&serde_json::json!({ "blocker_id": uid, "blocked_id": target_user_id })).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo bloquear").await); } Ok(())
}
#[tauri::command]
pub async fn social_unblock_user(target_user_id: String, app: AppHandle) -> Result<(), String> {
    if !is_uuid(&target_user_id) { return Err("Usuario inválido.".into()); }
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.delete(format!("{url}/rest/v1/user_blocks")).header("apikey", &key).bearer_auth(&tok).query(&[("blocker_id", format!("eq.{uid}")), ("blocked_id", format!("eq.{target_user_id}"))]).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo desbloquear").await); } Ok(())
}
const SUMMARY_COLS: &str = "id,owner_id,name,mc_version,loader,icon_preset,icon_data_url,visibility,follows_global,share_code,mods_count,created_at,updated_at";
const FULL_COLS: &str = "id,owner_id,name,mc_version,loader,icon_preset,icon_data_url,visibility,share_code,mods_count,manifest,created_at,updated_at";

#[tauri::command]
pub async fn social_list_my_shared(app: AppHandle) -> Result<Vec<SharedInstanceSummary>, String> {
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.get(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok)
        .query(&[("owner_id", format!("eq.{uid}")), ("select", SUMMARY_COLS.into()), ("order", "updated_at.desc".into())])
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudieron cargar tus publicaciones").await); }
    let mut rows = resp.json::<Vec<SharedInstanceSummary>>().await.map_err(|e| e.to_string())?;
    for r in &mut rows { r.icon_data_url = sanitize_icon(r.icon_data_url.take()); }
    Ok(rows)
}

fn extract_local_shas(manifest: &serde_json::Value) -> std::collections::HashSet<String> {
    let mut set = std::collections::HashSet::new();
    if let Some(arr) = manifest["files"].as_array() {
        for f in arr {
            if f["source"].as_str().map(|s| s.eq_ignore_ascii_case("local")).unwrap_or(false) {
                if let Some(fid) = f["fileId"].as_str() {
                    let low = fid.to_ascii_lowercase();
                    if low.len() == 40 && low.bytes().all(|b| b.is_ascii_hexdigit()) { set.insert(low); }
                }
            }
        }
    }
    set
}

async fn fetch_owner_manifests(http: &reqwest::Client, url: &str, key: &str, tok: &str, uid: &str) -> Result<Vec<(String, serde_json::Value)>, String> {
    let resp = http.get(format!("{url}/rest/v1/shared_instances")).header("apikey", key).bearer_auth(tok)
        .query(&[("owner_id", format!("eq.{uid}")), ("select", "id,manifest".into())])
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudieron consultar tus instancias").await); }
    let rows = resp.json::<Vec<serde_json::Value>>().await.map_err(|e| e.to_string())?;
    Ok(rows.into_iter().filter_map(|r| Some((r["id"].as_str()?.to_string(), r["manifest"].clone()))).collect())
}

async fn upload_local_mod_object(http: &reqwest::Client, url: &str, key: &str, tok: &str, uid: &str, sha1: &str, abs_path: &std::path::Path) -> Result<bool, String> {
    let bytes = tokio::fs::read(abs_path).await.map_err(|e| format!("No se pudo leer mod local: {e}"))?;
    if bytes.is_empty() || bytes.len() as u64 > MAX_LOCAL_MOD_BYTES {
        return Err("Mod local fuera del límite de 50 MB.".into());
    }
    let obj_url = format!("{url}/storage/v1/object/shared-mods/{uid}/{sha1}.jar");
    let resp = http.post(&obj_url).header("apikey", key).bearer_auth(tok)
        .header("Content-Type", "application/java-archive").header("x-upsert", "false")
        .body(bytes).send().await.map_err(|e| format!("Error subiendo mod local: {e}"))?;
    if resp.status().is_success() { return Ok(true); }
    let code = resp.status();
    let txt = resp.text().await.unwrap_or_default();
    let low = txt.to_ascii_lowercase();
    if code.as_u16() == 409 || low.contains("already exists") || low.contains("duplicate") {
        return Ok(false);
    }
    Err(format!("No se pudo subir mod local ({code}): {txt}"))
}

async fn delete_local_mod_objects(http: &reqwest::Client, url: &str, key: &str, tok: &str, uid: &str, shas: &[String]) {
    for sha in shas {
        if sha.len() != 40 || !sha.bytes().all(|b| b.is_ascii_hexdigit()) { continue; }
        let obj_url = format!("{url}/storage/v1/object/shared-mods/{uid}/{sha}.jar");
        let _ = http.delete(&obj_url).header("apikey", key).bearer_auth(tok).send().await;
    }
}

fn resolve_instance_game_dir(app: &AppHandle, inst: &Instance) -> Result<std::path::PathBuf, String> {
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let minecraft = root.join(".minecraft");
    if inst.id == "default" { Ok(minecraft) } else {
        let folder = inst.folder_name.clone().filter(|f| is_safe_rel_path(f)).ok_or_else(|| "Carpeta de instancia inválida.".to_string())?;
        Ok(minecraft.join("instances").join(folder))
    }
}

#[tauri::command]
pub async fn social_preview_publish(
    instance_id: String, content_metadata: Option<serde_json::Value>, modpack_meta: Option<serde_json::Value>,
    api_key: Option<String>, app: AppHandle,
) -> Result<PublishPreviewResult, String> {
    let _ = modpack_meta;
    let inst = load_instances(app.clone())?.into_iter().find(|i| i.id == instance_id).ok_or_else(|| "Instancia no encontrada.".to_string())?;
    let game_dir = resolve_instance_game_dir(&app, &inst)?;
    let (manifest_files, local_uploads, oversized_mods, skipped_other_local) = classify_shared_files_v2(&game_dir, content_metadata, api_key, &app).await?;
    let linked_mods = manifest_files.iter().filter(|f| f.file_type == "mod").count();
    let linked_other = manifest_files.len().saturating_sub(linked_mods);
    let local_mods = local_uploads.into_iter().map(|u| LocalModCandidate {
        file_name: u.file_name, path: u.file.path, sha1: u.file.sha1, size: u.file.size,
        enabled: u.file.enabled, too_large: false, supported: true, reason: None,
    }).collect();
    Ok(PublishPreviewResult { linked_mods, linked_other, local_mods, oversized_mods, skipped_other_local })
}

#[tauri::command]
pub async fn social_publish_instance(
    instance_id: String, visibility: Option<String>, custom_icon_data_url: Option<String>,
    content_metadata: Option<serde_json::Value>, modpack_meta: Option<serde_json::Value>,
    api_key: Option<String>, existing_shared_id: Option<String>, follows_global: Option<bool>, app: AppHandle,
) -> Result<PublishResult, String> {
    social_publish_instance_inner(instance_id, visibility, custom_icon_data_url, content_metadata, modpack_meta, api_key, existing_shared_id, follows_global, true, app).await
}

async fn social_publish_instance_inner(
    instance_id: String, visibility: Option<String>, custom_icon_data_url: Option<String>,
    content_metadata: Option<serde_json::Value>, modpack_meta: Option<serde_json::Value>,
    api_key: Option<String>, existing_shared_id: Option<String>, follows_global: Option<bool>,
    allow_local_uploads: bool, app: AppHandle,
) -> Result<PublishResult, String> {
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    let vis = normalize_visibility(visibility.as_deref())?;
    let fg = follows_global.unwrap_or(true);
    let inst = load_instances(app.clone())?.into_iter().find(|i| i.id == instance_id).ok_or_else(|| "Instancia no encontrada.".to_string())?;
    let game_dir = resolve_instance_game_dir(&app, &inst)?;
    let http = app.state::<reqwest::Client>();
    let upd_id = existing_shared_id.as_deref().map(str::trim).filter(|s| !s.is_empty());
    if let Some(sid) = upd_id { if !is_uuid(sid) { return Err("ID de publicación inválido.".into()); } }
    let owner_rows = fetch_owner_manifests(&http, &url, &key, &tok, &uid).await?;
    let mut old_local_shas = std::collections::HashSet::new();
    let mut all_known_shas = std::collections::HashSet::new();
    for (rid, rman) in &owner_rows {
        let shas = extract_local_shas(rman);
        if upd_id == Some(rid.as_str()) { old_local_shas.extend(shas.iter().cloned()); }
        all_known_shas.extend(shas);
    }
    let (mut manifest_files, local_uploads, oversized_mods, skipped_other) = classify_shared_files_v2(&game_dir, content_metadata, api_key, &app).await?;
    let linked_mods = manifest_files.iter().filter(|f| f.file_type == "mod").count();
    let oversized_files: Vec<String> = oversized_mods.iter().map(|m| format!("{} ({:.1} MB)", m.file_name, m.size as f64 / 1_048_576.0)).collect();
    let mut unlinked_count = oversized_mods.len() + skipped_other.len();
    let mut newly_uploaded: Vec<String> = Vec::new();
    let mut local_uploaded: usize = 0;
    let mut local_reused: usize = 0;
    let mut seen_local_sha = std::collections::HashSet::new();
    let total_local = local_uploads.len();
    for (idx, spec) in local_uploads.into_iter().enumerate() {
        let sha = spec.file.file_id.to_ascii_lowercase();
        if all_known_shas.contains(&sha) || seen_local_sha.contains(&sha) {
            local_reused += 1;
            seen_local_sha.insert(sha);
            manifest_files.push(spec.file);
            continue;
        }
        if !allow_local_uploads {
            unlinked_count += 1;
            continue;
        }
        let _ = app.emit("social-local-progress", serde_json::json!({ "phase": "upload", "done": idx, "total": total_local, "fileName": spec.file_name }));
        match upload_local_mod_object(&http, &url, &key, &tok, &uid, &sha, &spec.abs_path).await {
            Ok(true) => { local_uploaded += 1; newly_uploaded.push(sha.clone()); seen_local_sha.insert(sha); manifest_files.push(spec.file); }
            Ok(false) => { local_reused += 1; seen_local_sha.insert(sha); manifest_files.push(spec.file); }
            Err(e) => {
                let rollback: Vec<String> = newly_uploaded.into_iter().filter(|s| !all_known_shas.contains(s)).collect();
                delete_local_mod_objects(&http, &url, &key, &tok, &uid, &rollback).await;
                return Err(e);
            }
        }
        let _ = app.emit("social-local-progress", serde_json::json!({ "phase": "upload", "done": idx + 1, "total": total_local, "fileName": spec.file_name }));
    }
    let mut manifest = build_manifest_json_v2(&inst, &game_dir, &modpack_meta, &manifest_files);
    let clean_name = truncate_chars(&inst.name, 60);
    let clean_ver = truncate_chars(&inst.version, 32);
    let clean_loader = truncate_chars(&inst.loader, 24);
    let clean_preset = inst.icon_preset.as_deref().map(|s| truncate_chars(s, 40)).filter(|s| !s.is_empty());
    if clean_name.is_empty() || clean_ver.is_empty() || clean_loader.is_empty() || !clean_loader.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ' '|'_'|'.'|'-')) {
        let rollback: Vec<String> = newly_uploaded.into_iter().filter(|s| !all_known_shas.contains(s)).collect();
        delete_local_mod_objects(&http, &url, &key, &tok, &uid, &rollback).await;
        return Err("Nombre, versión o loader no válido para publicar.".into());
    }
    manifest["name"] = serde_json::Value::String(clean_name.clone());
    manifest["version"] = serde_json::Value::String(clean_ver.clone());
    manifest["loader"] = serde_json::Value::String(clean_loader.clone());
    manifest["icon_preset"] = clean_preset.clone().map(serde_json::Value::String).unwrap_or(serde_json::Value::Null);
    if let Some(lv) = manifest.get("loader_version").and_then(|v| v.as_str()).map(str::to_string) {
        let clv = truncate_chars(&lv, 48);
        if clv.is_empty() { if let Some(m) = manifest.as_object_mut() { m.remove("loader_version"); } } else { manifest["loader_version"] = serde_json::Value::String(clv); }
    }
    if let Err(e) = validate_received_manifest(&manifest) {
        let rollback: Vec<String> = newly_uploaded.into_iter().filter(|s| !all_known_shas.contains(s)).collect();
        delete_local_mod_objects(&http, &url, &key, &tok, &uid, &rollback).await;
        return Err(e);
    }
    let icon_sent = custom_icon_data_url.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false);
    let mut icon = sanitize_icon(custom_icon_data_url);
    let mut icon_dropped = icon_sent && icon.is_none();
    let m_len = approx_pg_json_len(&manifest)?;
    if m_len > MAX_PAYLOAD_BYTES {
        let rollback: Vec<String> = newly_uploaded.into_iter().filter(|s| !all_known_shas.contains(s)).collect();
        delete_local_mod_objects(&http, &url, &key, &tok, &uid, &rollback).await;
        return Err("El manifiesto supera el límite de 100 KB.".into());
    }
    if m_len + icon.as_deref().map(|s| s.len()).unwrap_or(0) > MAX_PAYLOAD_BYTES { icon = None; icon_dropped = true; }
    let size_bytes = m_len + icon.as_deref().map(|s| s.len()).unwrap_or(0);
    let resp = if let Some(sid) = upd_id {
        let body = serde_json::json!({ "name": clean_name, "mc_version": clean_ver, "loader": clean_loader, "icon_preset": clean_preset, "icon_data_url": icon, "visibility": vis, "follows_global": fg, "manifest": manifest });
        http.patch(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok).header("Prefer", "return=representation")
            .query(&[("id", format!("eq.{sid}")), ("owner_id", format!("eq.{uid}")), ("select", SUMMARY_COLS.into())]).json(&body).send().await
    } else {
        let body = serde_json::json!({ "owner_id": uid, "name": clean_name, "mc_version": clean_ver, "loader": clean_loader, "icon_preset": clean_preset, "icon_data_url": icon, "visibility": vis, "follows_global": fg, "manifest": manifest });
        http.post(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok).header("Prefer", "return=representation")
            .query(&[("select", SUMMARY_COLS)]).json(&body).send().await
    }.map_err(|e| format!("Sin conexión: {e}"));
    let resp = match resp {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            let rollback: Vec<String> = newly_uploaded.into_iter().filter(|s| !all_known_shas.contains(s)).collect();
            delete_local_mod_objects(&http, &url, &key, &tok, &uid, &rollback).await;
            return Err(supa_err(r, "No se pudo publicar la instancia").await);
        }
        Err(e) => {
            let rollback: Vec<String> = newly_uploaded.into_iter().filter(|s| !all_known_shas.contains(s)).collect();
            delete_local_mod_objects(&http, &url, &key, &tok, &uid, &rollback).await;
            return Err(e);
        }
    };
    let mut rows = resp.json::<Vec<SharedInstanceSummary>>().await.map_err(|e| e.to_string())?;
    let mut item = rows.pop().ok_or_else(|| "Publicación no encontrada o sin permiso.".to_string())?;
    item.icon_data_url = sanitize_icon(item.icon_data_url.take());
    if !old_local_shas.is_empty() {
        let mut still_used = seen_local_sha.clone();
        for (rid, rman) in &owner_rows {
            if rid != &item.id { still_used.extend(extract_local_shas(rman)); }
        }
        let orphans: Vec<String> = old_local_shas.into_iter().filter(|s| !still_used.contains(s)).collect();
        if !orphans.is_empty() { delete_local_mod_objects(&http, &url, &key, &tok, &uid, &orphans).await; }
    }
    Ok(PublishResult { item, linked_mods, local_uploaded, local_reused, unlinked_count, oversized_files, icon_dropped, size_bytes })
}

#[tauri::command]
pub async fn social_update_shared_visibility(shared_id: String, visibility: String, follows_global: Option<bool>, app: AppHandle) -> Result<SharedInstanceSummary, String> {
    if !is_uuid(&shared_id) { return Err("ID inválido.".into()); }
    let fg = follows_global.unwrap_or(false);
    let vis = if fg { social_get_share_settings(app.clone()).await? } else { normalize_visibility(Some(&visibility))? };
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.patch(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok).header("Prefer", "return=representation")
        .query(&[("id", format!("eq.{shared_id}")), ("owner_id", format!("eq.{uid}")), ("select", SUMMARY_COLS.into())])
        .json(&serde_json::json!({ "visibility": vis, "follows_global": fg })).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo cambiar la visibilidad").await); }
    let mut rows = resp.json::<Vec<SharedInstanceSummary>>().await.map_err(|e| e.to_string())?;
    let mut item = rows.pop().ok_or_else(|| "Publicación no encontrada.".to_string())?;
    item.icon_data_url = sanitize_icon(item.icon_data_url.take()); Ok(item)
}

#[tauri::command]
pub async fn social_delete_shared_instance(shared_id: String, app: AppHandle) -> Result<(), String> {
    if !is_uuid(&shared_id) { return Err("ID inválido.".into()); }
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let owner_rows = fetch_owner_manifests(&http, &url, &key, &tok, &uid).await.unwrap_or_default();
    let mut old_shas = std::collections::HashSet::new();
    let mut still_used = std::collections::HashSet::new();
    for (rid, rman) in &owner_rows {
        let shas = extract_local_shas(rman);
        if rid == &shared_id { old_shas.extend(shas); } else { still_used.extend(shas); }
    }
    let resp = http.delete(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok)
        .query(&[("id", format!("eq.{shared_id}")), ("owner_id", format!("eq.{uid}"))]).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo eliminar la publicación").await); }
    let orphans: Vec<String> = old_shas.into_iter().filter(|s| !still_used.contains(s)).collect();
    if !orphans.is_empty() { delete_local_mod_objects(&http, &url, &key, &tok, &uid, &orphans).await; }
    Ok(())
}

#[tauri::command]
pub async fn social_get_friend_profile(user_id: String, app: AppHandle) -> Result<FriendProfilePayload, String> {
    if !is_uuid(&user_id) { return Err("Usuario inválido.".into()); }
    let profile = fetch_visible_profile_opt(&app, &user_id).await.ok_or_else(|| "Perfil no visible o bloqueado.".to_string())?;
    let (url, key, tok, _) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.get(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok)
        .query(&[("owner_id", format!("eq.{user_id}")), ("select", SUMMARY_COLS.into()), ("order", "updated_at.desc".into())])
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudieron cargar las instancias").await); }
    let mut instances = resp.json::<Vec<SharedInstanceSummary>>().await.map_err(|e| e.to_string())?;
    for i in &mut instances { i.icon_data_url = sanitize_icon(i.icon_data_url.take()); i.owner = Some(profile.clone()); }
    Ok(FriendProfilePayload { profile, instances })
}

#[tauri::command]
pub async fn social_lookup_by_code(code: String, app: AppHandle) -> Result<Option<SharedInstanceSummary>, String> {
    let norm = normalize_share_code(&code)?;
    let (url, key, tok, _) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.get(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok)
        .query(&[("share_code", format!("eq.{norm}")), ("select", SUMMARY_COLS.into()), ("limit", "1".into())])
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo consultar el código").await); }
    let mut rows = resp.json::<Vec<SharedInstanceSummary>>().await.map_err(|e| e.to_string())?;
    let Some(mut item) = rows.pop() else { return Ok(None); };
    item.icon_data_url = sanitize_icon(item.icon_data_url.take());
    item.owner = fetch_visible_profile_opt(&app, &item.owner_id).await;
    Ok(Some(item))
}

#[tauri::command]
pub async fn social_install_shared_instance(shared_id: String, custom_name: Option<String>, api_key: Option<String>, app: AppHandle) -> Result<ImportedInstanceResult, String> {
    if !is_uuid(&shared_id) { return Err("ID inválido.".into()); }
    let (url, key, tok, _) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.get(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok)
        .query(&[("id", format!("eq.{shared_id}")), ("select", FULL_COLS.into()), ("limit", "1".into())])
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo obtener la instancia").await); }
    let mut rows = resp.json::<Vec<SharedInstanceFull>>().await.map_err(|e| e.to_string())?;
    let row = rows.pop().ok_or_else(|| "Instancia no disponible o sin permisos.".to_string())?;
    validate_received_manifest(&row.manifest)?;
    let final_version = row.manifest["version"].as_str().unwrap_or(&row.mc_version).trim().to_string();
    let final_loader = row.manifest["loader"].as_str().unwrap_or(&row.loader).trim().to_string();
    let loader_version = row.manifest.get("loader_version").and_then(|v| v.as_str()).map(String::from);
    let clean_name = custom_name.as_deref().map(|s| truncate_chars(s, 40)).filter(|s| !s.is_empty()).unwrap_or_else(|| truncate_chars(&row.name, 40));
    let clean_name = if clean_name.is_empty() { "Instancia compartida".to_string() } else { clean_name };
    let icon = sanitize_icon(row.icon_data_url);
    let preset = row.icon_preset.as_deref().map(|s| truncate_chars(s, 40)).filter(|s| !s.is_empty()).or_else(|| Some("lectern".into()));
    let (folder_name, game_dir) = create_shared_instance_dir(&app, &clean_name)?;
    let _ = app.emit("install-progress", format!("Instalando {}...", clean_name));
    let local_auth = Some(LocalModAuth { supabase_url: url.clone(), api_key: key.clone(), access_token: tok.clone(), owner_id: row.owner_id.clone() });
    let dl_res = match import_noxen_v2_manifest_only_with_auth(&game_dir, &row.manifest, &api_key, local_auth, &app).await {
        Ok(r) => r, Err(e) => { let _ = fs::remove_dir_all(&game_dir); return Err(e); }
    };
    let mut installed_files = Vec::new();
    if let Ok(entries) = fs::read_dir(game_dir.join("mods")) {
        for e in entries.flatten() { let n = e.file_name().to_string_lossy().to_string(); if n.to_ascii_lowercase().ends_with(".jar") { installed_files.push(n); } }
    }
    let ts = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let new_inst = Instance { id: format!("shr-{ts}"), name: clean_name.clone(), version: final_version.clone(), loader: final_loader.clone(), java_path: None, icon_preset: preset.clone(), folder_name: Some(folder_name), custom_memory_mb: None, jvm_args: None, custom_window: false, window_width: None, window_height: None, fullscreen: None, pre_launch_hook: None, post_exit_hook: None, play_time_secs: 0, last_played_at: None };
    let fmeta = serde_json::json!({ "format": "noxen-instance", "format_version": 1, "name": new_inst.name, "version": new_inst.version, "loader": new_inst.loader, "loader_version": loader_version, "icon_preset": new_inst.icon_preset, "custom_icon_data_url": icon });
    if let Ok(b) = serde_json::to_vec_pretty(&fmeta) { let _ = fs::write(game_dir.join("noxen.instance.json"), b); }
    if let Some(ref ic) = icon { if let Ok(b) = decode_base64_data(ic) { let _ = fs::write(game_dir.join("icon.png"), b); } }
    let _ = fs::write(game_dir.join(".noxen-installing"), b"1");
    let mut instances = load_instances(app.clone())?; instances.push(new_inst.clone()); save_instances(app.clone(), instances)?;
    let _ = fs::remove_file(game_dir.join(".noxen-installing"));
    let new_inst = rename_instance_directory(new_inst.id.clone(), new_inst.name.clone(), app.clone()).unwrap_or(new_inst);
    let msg = if dl_res.failed_files.is_empty() && dl_res.manual_downloads.is_empty() { format!("Instancia \"{clean_name}\" ({final_loader} {final_version}) instalada.") } else { format!("Instancia \"{clean_name}\" instalada ({} fallidos, {} manuales).", dl_res.failed_files.len(), dl_res.manual_downloads.len()) };
    let _ = app.emit("install-progress", "Instancia instalada");
    Ok(ImportedInstanceResult { instance: new_inst, installed_files, content_metadata: dl_res.content_metadata, modpack_meta: dl_res.modpack_meta, custom_icon_data_url: icon, message: msg, failed_files: dl_res.failed_files, manual_downloads: dl_res.manual_downloads })
}

#[derive(Clone, Debug, Serialize)]
pub struct GlobalVisibilityResult { pub default_visibility: String, pub updated_count: i64 }
#[derive(Clone, Debug, Deserialize)]
pub struct SyncInstanceInput { pub instance_id: String, pub existing_shared_id: Option<String>, pub custom_icon_data_url: Option<String>, pub content_metadata: Option<serde_json::Value> }
#[derive(Clone, Debug, Serialize)]
pub struct SyncAllResult { pub default_visibility: String, pub synced: usize, pub created: usize, pub updated: usize, pub errors: Vec<String>, pub mapping: std::collections::HashMap<String, String> }

#[tauri::command]
pub async fn social_get_share_settings(app: AppHandle) -> Result<String, String> {
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.get(format!("{url}/rest/v1/user_social_settings")).header("apikey", &key).bearer_auth(&tok)
        .query(&[("user_id", format!("eq.{uid}")), ("select", "default_visibility".into()), ("limit", "1".into())])
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Ok("private".into()); }
    let rows = resp.json::<Vec<serde_json::Value>>().await.unwrap_or_default();
    let vis = rows.first().and_then(|r| r["default_visibility"].as_str()).unwrap_or("private");
    Ok(normalize_visibility(Some(vis)).unwrap_or_else(|_| "private".into()))
}

#[tauri::command]
pub async fn social_set_global_visibility(visibility: String, app: AppHandle) -> Result<GlobalVisibilityResult, String> {
    let vis = normalize_visibility(Some(&visibility))?;
    let updated_count: i64 = rpc_json(&app, "set_global_share_visibility", serde_json::json!({ "p_visibility": vis })).await?;
    Ok(GlobalVisibilityResult { default_visibility: vis, updated_count })
}

#[tauri::command]
pub async fn social_sync_all_instances(items: Vec<SyncInstanceInput>, api_key: Option<String>, app: AppHandle) -> Result<SyncAllResult, String> {
    let global_vis = social_get_share_settings(app.clone()).await?;
    let existing_list = social_list_my_shared(app.clone()).await?;
    let locals = load_instances(app.clone())?;
    let mut inputs: std::collections::HashMap<String, SyncInstanceInput> = items.into_iter().map(|i| (i.instance_id.clone(), i)).collect();
    let mut mapping = std::collections::HashMap::new();
    let mut errors = Vec::new();
    let (mut created, mut updated) = (0usize, 0usize);
    for inst in locals {
        let inp = inputs.remove(&inst.id);
        let req_sid = inp.as_ref().and_then(|x| x.existing_shared_id.as_deref()).filter(|s| is_uuid(s));
        let matched = req_sid.and_then(|sid| existing_list.iter().find(|e| e.id == sid)).or_else(|| {
            let nm = truncate_chars(&inst.name, 60).to_ascii_lowercase();
            existing_list.iter().find(|e| e.name.to_ascii_lowercase() == nm && e.mc_version == inst.version && e.loader == inst.loader)
        });
        let (vis, fg, sid) = match matched {
            Some(m) => (if m.follows_global { global_vis.clone() } else { m.visibility.clone() }, m.follows_global, Some(m.id.clone())),
            None => (global_vis.clone(), true, None),
        };
        let is_upd = sid.is_some();
        match social_publish_instance_inner(inst.id.clone(), Some(vis), inp.as_ref().and_then(|x| x.custom_icon_data_url.clone()), inp.as_ref().and_then(|x| x.content_metadata.clone()), None, api_key.clone(), sid, Some(fg), false, app.clone()).await {
            Ok(res) => { mapping.insert(inst.id, res.item.id); if is_upd { updated += 1; } else { created += 1; } }
            Err(e) => errors.push(format!("{}: {e}", inst.name)),
        }
    }
    Ok(SyncAllResult { default_visibility: global_vis, synced: created + updated, created, updated, errors, mapping })
}

const MSG_COLS: &str = "id,sender_id,recipient_id,body,read_at,created_at,msg_type,shared_instance_id,attachment_path,attachment_name";
fn default_msg_type() -> String { "text".into() }
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FriendMessage {
    pub id: String, pub sender_id: String, pub recipient_id: String, pub body: String, pub read_at: Option<String>, pub created_at: String,
    #[serde(default = "default_msg_type")] pub msg_type: String,
    #[serde(default)] pub shared_instance_id: Option<String>,
    #[serde(default)] pub attachment_path: Option<String>,
    #[serde(default)] pub attachment_name: Option<String>,
    #[serde(default)] pub shared_instance: Option<SharedInstanceSummary>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct UnreadCountItem { pub sender_id: String, pub unread_count: i64 }

#[tauri::command]
pub async fn social_get_unread_counts(app: AppHandle) -> Result<Vec<UnreadCountItem>, String> {
    rpc_json(&app, "list_unread_counts", serde_json::json!({})).await
}

#[tauri::command]
pub async fn social_list_messages(friend_id: String, app: AppHandle) -> Result<Vec<FriendMessage>, String> {
    if !is_uuid(&friend_id) { return Err("Amigo inválido.".into()); }
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    let filter = format!("(and(sender_id.eq.{uid},recipient_id.eq.{friend_id}),and(sender_id.eq.{friend_id},recipient_id.eq.{uid}))");
    let http = app.state::<reqwest::Client>();
    let resp = http.get(format!("{url}/rest/v1/friend_messages")).header("apikey", &key).bearer_auth(&tok)
        .query(&[("or", filter), ("select", MSG_COLS.into()), ("order", "created_at.desc".into()), ("limit", "100".into())])
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudieron cargar los mensajes").await); }
    let mut rows = resp.json::<Vec<FriendMessage>>().await.map_err(|e| e.to_string())?;
    rows.reverse();
    let mut ids: Vec<String> = rows.iter().filter_map(|m| m.shared_instance_id.clone()).filter(|s| is_uuid(s)).collect();
    ids.sort(); ids.dedup();
    if !ids.is_empty() {
        let in_expr = format!("({})", ids.join(","));
        if let Ok(sr) = http.get(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok).query(&[("id", format!("in.{in_expr}")), ("select", SUMMARY_COLS.into())]).send().await {
            if sr.status().is_success() {
                if let Ok(mut list) = sr.json::<Vec<SharedInstanceSummary>>().await {
                    let mut map = std::collections::HashMap::new();
                    for mut it in list.drain(..) { it.icon_data_url = sanitize_icon(it.icon_data_url.take()); map.insert(it.id.clone(), it); }
                    for m in &mut rows { if let Some(ref sid) = m.shared_instance_id { m.shared_instance = map.get(sid).cloned(); } }
                }
            }
        }
    }
    Ok(rows)
}

#[tauri::command]
pub async fn social_send_message(recipient_id: String, body: String, app: AppHandle) -> Result<FriendMessage, String> {
    if !is_uuid(&recipient_id) { return Err("Destinatario inválido.".into()); }
    let clean: String = body.trim().chars().filter(|c| !c.is_control() || *c == '\n').collect();
    let len = clean.chars().count();
    if len == 0 || len > 500 { return Err("El mensaje debe tener entre 1 y 500 caracteres.".into()); }
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    if recipient_id == uid { return Err("No puedes enviarte mensajes a ti mismo.".into()); }
    let http = app.state::<reqwest::Client>();
    let resp = http.post(format!("{url}/rest/v1/friend_messages")).header("apikey", &key).bearer_auth(&tok).header("Prefer", "return=representation")
        .query(&[("select", MSG_COLS)])
        .json(&serde_json::json!({ "sender_id": uid, "recipient_id": recipient_id, "body": clean }))
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo enviar el mensaje").await); }
    let mut rows = resp.json::<Vec<FriendMessage>>().await.map_err(|e| e.to_string())?;
    rows.pop().ok_or_else(|| "No tienes permiso para enviar este mensaje.".into())
}

#[tauri::command]
pub async fn social_mark_messages_read(friend_id: String, app: AppHandle) -> Result<(), String> {
    if !is_uuid(&friend_id) { return Err("Amigo inválido.".into()); }
    let (url, key, tok, _) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.post(format!("{url}/rest/v1/rpc/mark_friend_messages_read")).header("apikey", &key).bearer_auth(&tok)
        .json(&serde_json::json!({ "p_friend_id": friend_id })).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo marcar como leído").await); }
    Ok(())
}

#[tauri::command]
pub async fn social_delete_message(message_id: String, app: AppHandle) -> Result<(), String> {
    if !is_uuid(&message_id) { return Err("Mensaje inválido.".into()); }
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.delete(format!("{url}/rest/v1/friend_messages")).header("apikey", &key).bearer_auth(&tok)
        .query(&[("id", format!("eq.{message_id}")), ("sender_id", format!("eq.{uid}"))]).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo borrar el mensaje").await); }
    Ok(())
}

#[tauri::command]
pub async fn social_send_instance_message(recipient_id: String, shared_instance_id: String, caption: Option<String>, app: AppHandle) -> Result<FriendMessage, String> {
    if !is_uuid(&recipient_id) || !is_uuid(&shared_instance_id) { return Err("Datos inválidos.".into()); }
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    if recipient_id == uid { return Err("No puedes enviarte mensajes a ti mismo.".into()); }
    let clean = truncate_chars(caption.as_deref().unwrap_or("Te comparto esta instancia"), 500);
    let body_txt = if clean.is_empty() { "Te comparto esta instancia".to_string() } else { clean };
    let http = app.state::<reqwest::Client>();
    let resp = http.post(format!("{url}/rest/v1/friend_messages")).header("apikey", &key).bearer_auth(&tok).header("Prefer", "return=representation")
        .query(&[("select", MSG_COLS)])
        .json(&serde_json::json!({ "sender_id": uid, "recipient_id": recipient_id, "body": body_txt, "msg_type": "instance", "shared_instance_id": shared_instance_id }))
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo enviar la instancia").await); }
    let mut msg = resp.json::<Vec<FriendMessage>>().await.map_err(|e| e.to_string())?.pop().ok_or_else(|| "Sin permiso.".to_string())?;
    if let Ok(sr) = http.get(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok).query(&[("id", format!("eq.{shared_instance_id}")), ("select", SUMMARY_COLS.into()), ("limit", "1".into())]).send().await {
        if sr.status().is_success() { if let Ok(mut v) = sr.json::<Vec<SharedInstanceSummary>>().await { if let Some(mut it) = v.pop() { it.icon_data_url = sanitize_icon(it.icon_data_url.take()); msg.shared_instance = Some(it); } } }
    }
    Ok(msg)
}

#[tauri::command]
pub async fn social_send_screenshot_message(recipient_id: String, image_data_url: String, attachment_name: Option<String>, caption: Option<String>, app: AppHandle) -> Result<FriendMessage, String> {
    if !is_uuid(&recipient_id) { return Err("Destinatario inválido.".into()); }
    let (mime, ext) = if image_data_url.starts_with("data:image/jpeg;base64,") { ("image/jpeg", "jpg") } else if image_data_url.starts_with("data:image/webp;base64,") { ("image/webp", "webp") } else if image_data_url.starts_with("data:image/png;base64,") { ("image/png", "png") } else { return Err("Formato de captura no permitido.".into()); };
    let bytes = decode_base64_data(&image_data_url).map_err(|_| "Imagen inválida.".to_string())?;
    if bytes.is_empty() || bytes.len() > 2_000_000 { return Err("La captura supera el límite de 2 MB.".into()); }
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    if recipient_id == uid { return Err("No puedes enviarte capturas a ti mismo.".into()); }
    let mut rnd = [0u8; 16]; getrandom::fill(&mut rnd).map_err(|e| e.to_string())?;
    let hex: String = rnd.iter().map(|b| format!("{b:02x}")).collect();
    let obj_path = format!("{uid}/{recipient_id}/{hex}.{ext}");
    let http = app.state::<reqwest::Client>();
    let up = http.post(format!("{url}/storage/v1/object/chat-screenshots/{obj_path}")).header("apikey", &key).bearer_auth(&tok).header("Content-Type", mime).header("x-upsert", "false").body(bytes).send().await.map_err(|e| format!("Error subiendo captura: {e}"))?;
    if !up.status().is_success() { return Err(supa_err(up, "No se pudo subir la captura").await); }
    let fname = truncate_chars(attachment_name.as_deref().unwrap_or("captura.jpg"), 120);
    let clean = truncate_chars(caption.as_deref().unwrap_or(&fname), 500);
    let body_txt = if clean.is_empty() { "Captura".to_string() } else { clean };
    let resp = http.post(format!("{url}/rest/v1/friend_messages")).header("apikey", &key).bearer_auth(&tok).header("Prefer", "return=representation")
        .query(&[("select", MSG_COLS)])
        .json(&serde_json::json!({ "sender_id": uid, "recipient_id": recipient_id, "body": body_txt, "msg_type": "screenshot", "attachment_path": obj_path, "attachment_name": fname }))
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo enviar la captura").await); }
    resp.json::<Vec<FriendMessage>>().await.map_err(|e| e.to_string())?.pop().ok_or_else(|| "Sin permiso.".into())
}

#[tauri::command]
pub async fn social_sign_chat_image(attachment_path: String, app: AppHandle) -> Result<String, String> {
    let p = attachment_path.trim();
    if p.len() > 200 || p.contains("..") || p.contains('\\') { return Err("Ruta inválida.".into()); }
    let (url, key, tok, uid) = get_valid_session(&app).await?;
    let segs: Vec<&str> = p.split('/').collect();
    if segs.len() != 3 || !is_uuid(segs[0]) || !is_uuid(segs[1]) || (segs[0] != uid && segs[1] != uid) { return Err("Sin acceso a esta captura.".into()); }
    let http = app.state::<reqwest::Client>();
    let resp = http.post(format!("{url}/storage/v1/object/sign/chat-screenshots/{p}")).header("apikey", &key).bearer_auth(&tok).json(&serde_json::json!({ "expiresIn": 3600 })).send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "Captura no disponible").await); }
    let v = resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())?;
    let signed = v["signedURL"].as_str().or_else(|| v["signedUrl"].as_str()).ok_or_else(|| "URL firmada inválida.".to_string())?;
    let full = if signed.starts_with("https://") { signed.to_string() } else { format!("{url}/storage/v1{signed}") };
    Ok(full)
}

#[derive(Clone, Debug, Serialize)]
pub struct SharedInstanceDetails {
    pub item: SharedInstanceSummary,
    pub loader_version: Option<String>,
    pub size_bytes: usize,
    pub files: serde_json::Value,
}

#[tauri::command]
pub async fn social_get_shared_instance_details(shared_id: String, app: AppHandle) -> Result<SharedInstanceDetails, String> {
    if !is_uuid(&shared_id) { return Err("ID inválido.".into()); }
    let (url, key, tok, _) = get_valid_session(&app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.get(format!("{url}/rest/v1/shared_instances")).header("apikey", &key).bearer_auth(&tok)
        .query(&[("id", format!("eq.{shared_id}")), ("select", FULL_COLS.into()), ("limit", "1".into())])
        .send().await.map_err(|e| format!("Sin conexión: {e}"))?;
    if !resp.status().is_success() { return Err(supa_err(resp, "No se pudo leer la instancia").await); }
    let mut rows = resp.json::<Vec<SharedInstanceFull>>().await.map_err(|e| e.to_string())?;
    let row = rows.pop().ok_or_else(|| "Instancia privada o no disponible.".to_string())?;
    validate_received_manifest(&row.manifest)?;
    let size_bytes = approx_pg_json_len(&row.manifest)?;
    let loader_version = row.manifest.get("loader_version").and_then(|v| v.as_str()).map(String::from);
    let files = row.manifest.get("files").cloned().unwrap_or_else(|| serde_json::Value::Array(vec![]));
    let owner = fetch_visible_profile_opt(&app, &row.owner_id).await;
    Ok(SharedInstanceDetails { item: row.into_summary(owner), loader_version, size_bytes, files })
}
