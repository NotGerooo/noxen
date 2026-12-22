use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{atomic::{AtomicBool, Ordering}, Arc};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{async_runtime::Mutex, AppHandle, Emitter, Manager};

// Coloca aqui tu propio Application (client) ID de Azure o usa NOXEN_MS_CLIENT_ID.
// Nunca uses el client ID de otro launcher.
const DEFAULT_MS_CLIENT_ID: &str = "";
const MS_KEYRING_SERVICE: &str = "com.noxen.launcher.msauth";
const MS_META_USER: &str = "ms-session-v1-meta";
const MS_CHUNK_PREFIX: &str = "ms-session-v1-p";
const MS_CHUNK_CHARS: usize = 500;
const MS_MAX_CHUNKS: usize = 16;
const MS_SCOPE: &str = "XboxLive.signin offline_access";
const MS_AUTHORIZE_URL: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize";
const MS_TOKEN_URL: &str = "https://login.microsoftonline.com/consumers/oauth2/v2.0/token";
const XBL_AUTH_URL: &str = "https://user.auth.xboxlive.com/user/authenticate";
const XSTS_AUTH_URL: &str = "https://xsts.auth.xboxlive.com/xsts/authorize";
const MC_LOGIN_URL: &str = "https://api.minecraftservices.com/authentication/login_with_xbox";
const MC_ENTITLEMENTS_URL: &str = "https://api.minecraftservices.com/entitlements/mcstore";
const MC_PROFILE_URL: &str = "https://api.minecraftservices.com/minecraft/profile";
const MC_SKINS_URL: &str = "https://api.minecraftservices.com/minecraft/profile/skins";
const LOGIN_TIMEOUT_SECS: u64 = 300;
const MC_REFRESH_MARGIN_SECS: u64 = 300;
const APP_REVIEW_URL: &str = "https://aka.ms/mce-reviewappid";
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MsAccountProfile {
    pub uuid: String,
    pub raw_uuid: String,
    pub username: String,
    pub skin_url: Option<String>,
    pub skin_variant: String,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MsAuthSnapshot {
    pub configured: bool,
    pub status: String,
    pub profile: Option<MsAccountProfile>,
    pub owns_game: bool,
    pub login_pending: bool,
    pub error: Option<String>,
    pub error_code: Option<String>,
    pub has_saved_session: bool,
}
pub struct MsLaunchSession { pub username: String, pub uuid: String, pub access_token: String }
#[derive(Clone, Debug, Serialize, Deserialize)]
struct StoredMsMeta {
    chunks: usize,
    uuid: String,
    raw_uuid: String,
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    noxen_uid: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    variant: Option<String>,
}
struct MsAuthInner {
    status: String,
    refresh_token: Option<String>,
    mc_access_token: Option<String>,
    mc_expires_at: u64,
    owns_game: bool,
    profile: Option<MsAccountProfile>,
    linked_noxen_uid: Option<String>,
    login_pending: bool,
    error: Option<String>,
    error_code: Option<String>,
}
pub struct MsAuthState {
    inner: Mutex<MsAuthInner>,
    keyring_lock: Mutex<()>,
    cancel_flag: Mutex<Option<Arc<AtomicBool>>>,
}
impl Default for MsAuthState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(MsAuthInner {
                status: "signed_out".to_string(), refresh_token: None, mc_access_token: None,
                mc_expires_at: 0, owns_game: false, profile: None, linked_noxen_uid: None,
                login_pending: false, error: None, error_code: None,
            }),
            keyring_lock: Mutex::new(()), cancel_flag: Mutex::new(None),
        }
    }
}
#[derive(Clone, Debug)]
struct MsError { code: String, message: String }
impl MsError { fn new(code: &str, msg: impl Into<String>) -> Self { Self { code: code.into(), message: msg.into() } } }
fn now_secs() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }
fn get_client_id() -> Option<String> {
    let raw = if !DEFAULT_MS_CLIENT_ID.trim().is_empty() { DEFAULT_MS_CLIENT_ID.trim().to_string() }
        else if let Some(v) = option_env!("NOXEN_MS_CLIENT_ID").filter(|s| !s.trim().is_empty()) { v.trim().to_string() }
        else if let Ok(v) = std::env::var("NOXEN_MS_CLIENT_ID") { v.trim().to_string() }
        else { String::new() };
    let ok = raw.len() >= 16 && raw.chars().all(|c| c.is_ascii_hexdigit() || c == '-');
    if ok { Some(raw) } else { None }
}
fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') { out.push(b as char); }
        else { out.push_str(&format!("%{:02X}", b)); }
    }
    out
}
fn url_decode(input: &str) -> String {
    let bytes = input.as_bytes(); let mut out = Vec::with_capacity(bytes.len()); let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => { out.push(b' '); i += 1; }
            b'%' if i + 2 < bytes.len() => {
                if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                    if let Ok(val) = u8::from_str_radix(hex, 16) { out.push(val); i += 3; continue; }
                }
                out.push(bytes[i]); i += 1;
            }
            b => { out.push(b); i += 1; }
        }
    }
    String::from_utf8_lossy(&out).to_string()
}
fn query_param(url: &str, key: &str) -> Option<String> {
    let q = url.split('#').next()?.split_once('?')?.1;
    for pair in q.split('&') {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        if k == key { return Some(url_decode(v)); }
    }
    None
}
fn format_uuid(raw: &str) -> String {
    let c: String = raw.chars().filter(|ch| *ch != '-').collect::<String>().to_ascii_lowercase();
    if c.len() != 32 { return raw.to_string(); }
    format!("{}-{}-{}-{}-{}", &c[0..8], &c[8..12], &c[12..16], &c[16..20], &c[20..32])
}
fn generate_pkce() -> Result<(String, String), String> {
    let mut buf = [0u8; 48];
    getrandom::fill(&mut buf).map_err(|e| format!("Error generando PKCE: {e}"))?;
    let verifier = URL_SAFE_NO_PAD.encode(buf);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    Ok((verifier, challenge))
}
fn generate_state() -> Result<String, String> {
    let mut buf = [0u8; 24];
    getrandom::fill(&mut buf).map_err(|e| format!("Error generando state OAuth: {e}"))?;
    Ok(URL_SAFE_NO_PAD.encode(buf))
}
fn build_snapshot(inner: &MsAuthInner) -> MsAuthSnapshot {
    MsAuthSnapshot {
        configured: get_client_id().is_some(), status: inner.status.clone(),
        profile: inner.profile.clone(), owns_game: inner.owns_game,
        login_pending: inner.login_pending, error: inner.error.clone(),
        error_code: inner.error_code.clone(), has_saved_session: inner.refresh_token.is_some(),
    }
}
fn emit_ms(app: &AppHandle, snap: &MsAuthSnapshot) { let _ = app.emit("ms-auth-changed", snap); }
fn save_ms_credential(meta: &StoredMsMeta, refresh_token: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        let chars: Vec<char> = refresh_token.chars().collect();
        let chunks: Vec<String> = chars.chunks(MS_CHUNK_CHARS).map(|c| c.iter().collect()).collect();
        if chunks.is_empty() || chunks.len() > MS_MAX_CHUNKS {
            return Err("Token de Microsoft con tamano no valido para el almacen seguro.".into());
        }
        for (idx, part) in chunks.iter().enumerate() {
            let entry = keyring::Entry::new(MS_KEYRING_SERVICE, &format!("{MS_CHUNK_PREFIX}{idx}")).map_err(|e| e.to_string())?;
            entry.set_password(part).map_err(|e| format!("No se pudo guardar sesion Microsoft: {e}"))?;
        }
        let mut m = meta.clone(); m.chunks = chunks.len();
        let raw = serde_json::to_string(&m).map_err(|e| e.to_string())?;
        let entry = keyring::Entry::new(MS_KEYRING_SERVICE, MS_META_USER).map_err(|e| e.to_string())?;
        entry.set_password(&raw).map_err(|e| format!("No se pudo guardar metadatos Microsoft: {e}"))?;
        for idx in chunks.len()..MS_MAX_CHUNKS {
            if let Ok(e) = keyring::Entry::new(MS_KEYRING_SERVICE, &format!("{MS_CHUNK_PREFIX}{idx}")) { let _ = e.delete_credential(); }
        }
        Ok(())
    }
    #[cfg(not(windows))] { let _ = (meta, refresh_token); Err("Almacen seguro no soportado.".into()) }
}
fn load_ms_credential() -> Result<Option<(StoredMsMeta, String)>, String> {
    #[cfg(windows)]
    {
        let entry = keyring::Entry::new(MS_KEYRING_SERVICE, MS_META_USER).map_err(|e| e.to_string())?;
        let raw = match entry.get_password() { Ok(v) => v, Err(keyring::Error::NoEntry) => return Ok(None), Err(e) => return Err(e.to_string()) };
        let Ok(meta) = serde_json::from_str::<StoredMsMeta>(&raw) else { return Ok(None); };
        if meta.chunks == 0 || meta.chunks > MS_MAX_CHUNKS { return Ok(None); }
        let mut rt = String::new();
        for idx in 0..meta.chunks {
            let pe = keyring::Entry::new(MS_KEYRING_SERVICE, &format!("{MS_CHUNK_PREFIX}{idx}")).map_err(|e| e.to_string())?;
            match pe.get_password() { Ok(p) => rt.push_str(&p), Err(_) => return Ok(None) }
        }
        Ok(Some((meta, rt)))
    }
    #[cfg(not(windows))] { Ok(None) }
}
fn delete_ms_credential() {
    #[cfg(windows)]
    {
        if let Ok(e) = keyring::Entry::new(MS_KEYRING_SERVICE, MS_META_USER) { let _ = e.delete_credential(); }
        for idx in 0..MS_MAX_CHUNKS {
            if let Ok(e) = keyring::Entry::new(MS_KEYRING_SERVICE, &format!("{MS_CHUNK_PREFIX}{idx}")) { let _ = e.delete_credential(); }
        }
    }
}
fn http_response_html(status: &str, title: &str, body: &str) -> String {
    let html = format!("<!doctype html><html lang=\"es\"><head><meta charset=\"utf-8\"><title>{title}</title></head><body style=\"margin:0;background:#0a0b10;color:#f2f3f7;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh\"><div style=\"padding:28px 32px;border-radius:16px;border:1px solid rgba(255,255,255,0.12);background:#12141c;max-width:420px;text-align:center\"><h2 style=\"margin:0 0 8px\">{title}</h2><p style=\"margin:0;color:#a6aec2;font-size:14px\">{body}</p></div></body></html>");
    format!("HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html}", html.len())
}
async fn await_loopback_code(listener: TcpListener, expected_state: String, cancel: Arc<AtomicBool>) -> Result<String, MsError> {
    let started = now_secs();
    loop {
        if cancel.load(Ordering::Relaxed) { return Err(MsError::new("cancelled", "Inicio de sesion con Microsoft cancelado.")); }
        if now_secs().saturating_sub(started) > LOGIN_TIMEOUT_SECS { return Err(MsError::new("timeout", "El inicio de sesion expiro. Vuelve a intentarlo.")); }
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
                let mut buf = [0u8; 8192]; let n = stream.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let target = req.lines().next().and_then(|l| l.split_whitespace().nth(1)).unwrap_or("/");
                if !target.starts_with("/callback") {
                    let _ = stream.write_all(http_response_html("404 Not Found", "Ruta no valida", "Regresa a Noxen Launcher.").as_bytes());
                    let _ = stream.flush(); continue;
                }
                let full = format!("http://127.0.0.1{target}");
                if let Some(err) = query_param(&full, "error_description").or_else(|| query_param(&full, "error")) {
                    let _ = stream.write_all(http_response_html("400 Bad Request", "Inicio cancelado", "Puedes cerrar esta pestana y volver a Noxen Launcher.").as_bytes());
                    let _ = stream.flush();
                    return Err(MsError::new("oauth_denied", format!("Microsoft cancelo o rechazo el inicio: {err}")));
                }
                if query_param(&full, "state").as_deref() != Some(expected_state.as_str()) {
                    let _ = stream.write_all(http_response_html("400 Bad Request", "Validacion invalida", "Estado OAuth invalido. Reintenta desde Noxen.").as_bytes());
                    let _ = stream.flush(); continue;
                }
                if let Some(code) = query_param(&full, "code").filter(|s| !s.is_empty()) {
                    let _ = stream.write_all(http_response_html("200 OK", "Sesion recibida", "Ya puedes cerrar esta pestana y volver a Noxen Launcher.").as_bytes());
                    let _ = stream.flush(); return Ok(code);
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => { tokio::time::sleep(Duration::from_millis(120)).await; }
            Err(e) => return Err(MsError::new("loopback_error", format!("Error en servidor local: {e}"))),
        }
    }
}
#[derive(Deserialize)]
struct MsTokenResp { access_token: String, refresh_token: Option<String> }
async fn post_ms_token(http: &reqwest::Client, body: String) -> Result<MsTokenResp, MsError> {
    let resp = http.post(MS_TOKEN_URL).header("Content-Type", "application/x-www-form-urlencoded").body(body).send().await
        .map_err(|e| MsError::new("network", format!("Sin conexion con Microsoft: {e}")))?;
    let status = resp.status();
    if status.is_success() {
        return resp.json::<MsTokenResp>().await.map_err(|e| MsError::new("invalid_response", format!("Respuesta invalida de Microsoft: {e}")));
    }
    let lower = resp.text().await.unwrap_or_default().to_ascii_lowercase();
    if lower.contains("invalid_grant") { return Err(MsError::new("session_expired", "Tu sesion de Microsoft expiro. Inicia sesion de nuevo.")); }
    if lower.contains("invalid_client") || lower.contains("unauthorized_client") {
        return Err(MsError::new("bad_client_id", "Client ID de Azure invalido o falta habilitar Allow public client flows."));
    }
    Err(MsError::new("ms_token_error", format!("Microsoft rechazo la solicitud (HTTP {status}).")))
}
async fn exchange_ms_code(http: &reqwest::Client, client_id: &str, code: &str, redirect_uri: &str, verifier: &str) -> Result<MsTokenResp, MsError> {
    let body = format!("client_id={}&scope={}&code={}&redirect_uri={}&grant_type=authorization_code&code_verifier={}",
        url_encode(client_id), url_encode(MS_SCOPE), url_encode(code), url_encode(redirect_uri), url_encode(verifier));
    post_ms_token(http, body).await
}
async fn refresh_ms_token(http: &reqwest::Client, client_id: &str, rt: &str) -> Result<MsTokenResp, MsError> {
    let body = format!("client_id={}&scope={}&refresh_token={}&grant_type=refresh_token", url_encode(client_id), url_encode(MS_SCOPE), url_encode(rt));
    post_ms_token(http, body).await
}
async fn xbox_user_auth(http: &reqwest::Client, ms_access_token: &str) -> Result<(String, String), MsError> {
    let payload = serde_json::json!({
        "Properties": { "AuthMethod": "RPS", "SiteName": "user.auth.xboxlive.com", "RpsTicket": format!("d={ms_access_token}") },
        "RelyingParty": "http://auth.xboxlive.com", "TokenType": "JWT"
    });
    let resp = http.post(XBL_AUTH_URL).header("Accept", "application/json").json(&payload).send().await
        .map_err(|e| MsError::new("network", format!("Sin conexion con Xbox Live: {e}")))?;
    if !resp.status().is_success() { return Err(MsError::new("xbl_error", format!("Xbox Live rechazo el token (HTTP {}).", resp.status()))); }
    let val = resp.json::<serde_json::Value>().await.map_err(|_| MsError::new("invalid_response", "Respuesta invalida de Xbox Live."))?;
    let tok = val.get("Token").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).ok_or_else(|| MsError::new("xbl_error", "Falta token de Xbox Live."))?;
    let uhs = val.pointer("/DisplayClaims/xui/0/uhs").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).ok_or_else(|| MsError::new("xbl_error", "Falta hash de usuario Xbox."))?;
    Ok((tok.to_string(), uhs.to_string()))
}
async fn xbox_xsts_auth(http: &reqwest::Client, xbl_token: &str) -> Result<(String, String), MsError> {
    let payload = serde_json::json!({
        "Properties": { "SandboxId": "RETAIL", "UserTokens": [xbl_token] },
        "RelyingParty": "rp://api.minecraftservices.com/", "TokenType": "JWT"
    });
    let resp = http.post(XSTS_AUTH_URL).header("Accept", "application/json").json(&payload).send().await
        .map_err(|e| MsError::new("network", format!("Sin conexion con XSTS: {e}")))?;
    let status = resp.status();
    if !status.is_success() {
        let val = resp.json::<serde_json::Value>().await.unwrap_or(serde_json::Value::Null);
        let xerr = val.get("XErr").and_then(|v| v.as_u64()).unwrap_or(0);
        let msg = match xerr {
            2148916227 => "Esta cuenta de Microsoft esta suspendida en Xbox Live.",
            2148916233 => "Esta cuenta no tiene perfil de Xbox. Abre xbox.com una vez para crearlo.",
            2148916235 => "Xbox Live no esta disponible en tu pais o region.",
            2148916236 | 2148916237 => "Tu cuenta requiere verificacion de edad adulta en xbox.com.",
            2148916238 => "Cuenta de menor de edad: un adulto debe agregarla a un grupo familiar de Microsoft.",
            _ => "Xbox Live (XSTS) rechazo la autorizacion.",
        };
        return Err(MsError::new("xsts_error", format!("{msg} (HTTP {status})")));
    }
    let val = resp.json::<serde_json::Value>().await.map_err(|_| MsError::new("invalid_response", "Respuesta invalida de XSTS."))?;
    let tok = val.get("Token").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).ok_or_else(|| MsError::new("xsts_error", "Falta token XSTS."))?;
    let uhs = val.pointer("/DisplayClaims/xui/0/uhs").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).ok_or_else(|| MsError::new("xsts_error", "Falta hash XSTS."))?;
    Ok((tok.to_string(), uhs.to_string()))
}
fn app_not_approved_err() -> MsError {
    MsError::new("app_not_approved", format!("Minecraft Services respondio 403: tu Client ID de Azure aun no esta aprobado por Mojang/Microsoft. Solicita la aprobacion en {APP_REVIEW_URL} y espera confirmacion."))
}
async fn mc_login_with_xbox(http: &reqwest::Client, uhs: &str, xsts_token: &str) -> Result<(String, u64), MsError> {
    let payload = serde_json::json!({ "identityToken": format!("XBL3.0 x={uhs};{xsts_token}") });
    let resp = http.post(MC_LOGIN_URL).json(&payload).send().await
        .map_err(|e| MsError::new("network", format!("Sin conexion con Minecraft Services: {e}")))?;
    let status = resp.status();
    if status.as_u16() == 403 { return Err(app_not_approved_err()); }
    if !status.is_success() {
        let lower = resp.text().await.unwrap_or_default().to_ascii_lowercase();
        if lower.contains("invalid app") || lower.contains("appreg") { return Err(app_not_approved_err()); }
        return Err(MsError::new("mc_login_error", format!("Minecraft Services rechazo el acceso (HTTP {status}).")));
    }
    let val = resp.json::<serde_json::Value>().await.map_err(|_| MsError::new("invalid_response", "Respuesta invalida de Minecraft Services."))?;
    let tok = val.get("access_token").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).ok_or_else(|| MsError::new("mc_login_error", "Falta access_token de Minecraft."))?;
    let exp = val.get("expires_in").and_then(|v| v.as_u64()).unwrap_or(86400);
    Ok((tok.to_string(), exp))
}
async fn mc_check_entitlements(http: &reqwest::Client, mc_token: &str) -> Result<bool, MsError> {
    let resp = http.get(MC_ENTITLEMENTS_URL).bearer_auth(mc_token).send().await
        .map_err(|e| MsError::new("network", format!("Error comprobando propiedad de Minecraft: {e}")))?;
    let status = resp.status();
    if status.as_u16() == 403 { return Err(app_not_approved_err()); }
    if !status.is_success() { return Err(MsError::new("entitlements_error", format!("No se pudo verificar si posees el juego (HTTP {status})."))); }
    let val = resp.json::<serde_json::Value>().await.map_err(|_| MsError::new("invalid_response", "Respuesta invalida de entitlements."))?;
    let owns = val.get("items").and_then(|v| v.as_array()).map(|items| {
        items.iter().any(|it| matches!(it.get("name").and_then(|n| n.as_str()), Some("product_minecraft") | Some("game_minecraft")))
    }).unwrap_or(false);
    Ok(owns)
}
async fn mc_fetch_profile(http: &reqwest::Client, mc_token: &str) -> Result<MsAccountProfile, MsError> {
    let resp = http.get(MC_PROFILE_URL).bearer_auth(mc_token).send().await
        .map_err(|e| MsError::new("network", format!("Error cargando perfil de Minecraft: {e}")))?;
    let status = resp.status();
    if status.as_u16() == 403 { return Err(app_not_approved_err()); }
    if status.as_u16() == 404 { return Err(MsError::new("no_profile", "Esta cuenta aun no tiene perfil de Minecraft Java. Entra una vez a minecraft.net para elegir tu nombre.")); }
    if !status.is_success() { return Err(MsError::new("profile_error", format!("No se pudo leer tu perfil de Minecraft (HTTP {status})."))); }
    let val = resp.json::<serde_json::Value>().await.map_err(|_| MsError::new("invalid_response", "Respuesta invalida del perfil de Minecraft."))?;
    let id = val.get("id").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).ok_or_else(|| MsError::new("profile_error", "Falta UUID de Minecraft."))?;
    let name = val.get("name").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).ok_or_else(|| MsError::new("profile_error", "Falta nombre de Minecraft."))?;
    let skins = val.get("skins").and_then(|v| v.as_array());
    let active = skins.and_then(|arr| arr.iter().find(|s| s.get("state").and_then(|x| x.as_str()) == Some("ACTIVE")).or_else(|| arr.first()));
    let skin_url = active.and_then(|s| s.get("url").and_then(|u| u.as_str())).and_then(|u| {
        if u.starts_with("https://") { Some(u.to_string()) }
        else if u.starts_with("http://textures.minecraft.net/") { Some(u.replacen("http://", "https://", 1)) }
        else { None }
    });
    let variant = active.and_then(|s| s.get("variant").and_then(|v| v.as_str())).map(|v| if v.eq_ignore_ascii_case("SLIM") { "slim" } else { "classic" }).unwrap_or("classic");
    let raw_uuid = id.chars().filter(|c| *c != '-').collect::<String>().to_ascii_lowercase();
    Ok(MsAccountProfile { uuid: format_uuid(&raw_uuid), raw_uuid, username: name.to_string(), skin_url, skin_variant: variant.to_string() })
}
async fn complete_chain_from_ms_access(http: &reqwest::Client, ms_access: &str) -> Result<(String, u64, MsAccountProfile), MsError> {
    let (xbl_tok, _) = xbox_user_auth(http, ms_access).await?;
    let (xsts_tok, uhs) = xbox_xsts_auth(http, &xbl_tok).await?;
    let (mc_tok, exp_in) = mc_login_with_xbox(http, &uhs, &xsts_tok).await?;
    let owns = mc_check_entitlements(http, &mc_tok).await?;
    if !owns { return Err(MsError::new("no_game", "Esta cuenta de Microsoft no tiene Minecraft: Java Edition.")); }
    let profile = mc_fetch_profile(http, &mc_tok).await?;
    Ok((mc_tok, exp_in, profile))
}
async fn apply_ms_session(app: &AppHandle, rt: String, mc_tok: String, exp_in: u64, profile: MsAccountProfile, noxen_uid: Option<String>) -> MsAuthSnapshot {
    let state = app.state::<MsAuthState>();
    let exp_at = now_secs().saturating_add(exp_in);
    let meta = StoredMsMeta { chunks: 0, uuid: profile.uuid.clone(), raw_uuid: profile.raw_uuid.clone(), name: profile.username.clone(), noxen_uid: noxen_uid.clone(), variant: Some(profile.skin_variant.clone()) };
    let save_err = { let _k = state.keyring_lock.lock().await; save_ms_credential(&meta, &rt).err() };
    let snap = {
        let mut inner = state.inner.lock().await;
        inner.status = "authenticated".into(); inner.refresh_token = Some(rt);
        inner.mc_access_token = Some(mc_tok); inner.mc_expires_at = exp_at;
        inner.owns_game = true; inner.profile = Some(profile.clone());
        if noxen_uid.is_some() { inner.linked_noxen_uid = noxen_uid; }
        inner.login_pending = false; inner.error = save_err; inner.error_code = None;
        build_snapshot(&inner)
    };
    emit_ms(app, &snap);
    let _ = crate::noxen_auth::sync_linked_mc_info(app, Some(&profile.username), Some(&profile.uuid)).await;
    snap
}
async fn do_ms_refresh(app: &AppHandle, force: bool) -> MsAuthSnapshot {
    let state = app.state::<MsAuthState>();
    let Some(cid) = get_client_id() else { let inner = state.inner.lock().await; return build_snapshot(&inner); };
    let (rt, mc_tok, exp_at, status, noxen_uid) = {
        let inner = state.inner.lock().await;
        (inner.refresh_token.clone(), inner.mc_access_token.clone(), inner.mc_expires_at, inner.status.clone(), inner.linked_noxen_uid.clone())
    };
    let Some(prev_rt) = rt else { let inner = state.inner.lock().await; return build_snapshot(&inner); };
    if !force && status == "authenticated" && mc_tok.is_some() && exp_at > now_secs().saturating_add(MC_REFRESH_MARGIN_SECS) {
        let inner = state.inner.lock().await; return build_snapshot(&inner);
    }
    let http = app.state::<reqwest::Client>();
    match refresh_ms_token(&http, &cid, &prev_rt).await {
        Ok(tok) => {
            let next_rt = tok.refresh_token.unwrap_or(prev_rt);
            match complete_chain_from_ms_access(&http, &tok.access_token).await {
                Ok((mc, exp, prof)) => apply_ms_session(app, next_rt, mc, exp, prof, noxen_uid).await,
                Err(e) => handle_refresh_err(app, &state, e).await,
            }
        }
        Err(e) => handle_refresh_err(app, &state, e).await,
    }
}
async fn handle_refresh_err(app: &AppHandle, state: &MsAuthState, e: MsError) -> MsAuthSnapshot {
    if e.code == "network" {
        let snap = { let mut inner = state.inner.lock().await; inner.status = "offline_saved".into(); inner.error = Some(format!("Sin conexion. Tu sesion Microsoft sigue guardada ({})", e.message)); inner.error_code = Some(e.code); build_snapshot(&inner) };
        emit_ms(app, &snap); return snap;
    }
    if e.code == "session_expired" || e.code == "no_game" {
        let _k = state.keyring_lock.lock().await; delete_ms_credential();
    }
    let snap = {
        let mut inner = state.inner.lock().await;
        inner.status = "signed_out".into(); inner.mc_access_token = None; inner.mc_expires_at = 0; inner.owns_game = false;
        if e.code == "session_expired" || e.code == "no_game" { inner.refresh_token = None; inner.profile = None; }
        inner.login_pending = false; inner.error = Some(e.message); inner.error_code = Some(e.code);
        build_snapshot(&inner)
    };
    emit_ms(app, &snap); snap
}
pub async fn ensure_launch_session(app: &AppHandle, expected_uuid: Option<&str>) -> Result<MsLaunchSession, String> {
    let state = app.state::<MsAuthState>();
    let need = {
        let inner = state.inner.lock().await;
        inner.status != "authenticated" || !inner.owns_game || inner.profile.is_none() || inner.mc_access_token.is_none() || inner.mc_expires_at <= now_secs().saturating_add(MC_REFRESH_MARGIN_SECS)
    };
    if need { let _ = do_ms_refresh(app, true).await; }
    let inner = state.inner.lock().await;
    if inner.status != "authenticated" || !inner.owns_game {
        return Err(inner.error.clone().unwrap_or_else(|| "Inicia sesion con tu cuenta de Microsoft para lanzar Minecraft.".into()));
    }
    let prof = inner.profile.as_ref().ok_or_else(|| "No hay perfil de Minecraft cargado.".to_string())?;
    let tok = inner.mc_access_token.as_ref().ok_or_else(|| "No hay token activo de Minecraft.".to_string())?;
    if let Some(exp) = expected_uuid {
        let norm = exp.chars().filter(|c| *c != '-').collect::<String>().to_ascii_lowercase();
        if !norm.is_empty() && norm != prof.raw_uuid {
            return Err(format!("La sesion Microsoft activa es de {}, no de la cuenta seleccionada.", prof.username));
        }
    }
    Ok(MsLaunchSession { username: prof.username.clone(), uuid: prof.uuid.clone(), access_token: tok.clone() })
}
pub fn spawn_ms_bootstrap(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let state = app.state::<MsAuthState>();
        let saved = { let _k = state.keyring_lock.lock().await; load_ms_credential().ok().flatten() };
        if let Some((meta, rt)) = saved {
            let snap = {
                let mut inner = state.inner.lock().await;
                inner.refresh_token = Some(rt); inner.linked_noxen_uid = meta.noxen_uid;
                inner.profile = Some(MsAccountProfile { uuid: meta.uuid, raw_uuid: meta.raw_uuid, username: meta.name, skin_url: None, skin_variant: meta.variant.unwrap_or_else(|| "classic".into()) });
                inner.status = if get_client_id().is_some() { "checking".into() } else { "offline_saved".into() };
                build_snapshot(&inner)
            };
            emit_ms(&app, &snap);
            let _ = do_ms_refresh(&app, true).await;
        }
    });
}
#[tauri::command]
pub async fn ms_auth_get_state(app: AppHandle) -> Result<MsAuthSnapshot, String> {
    let state = app.state::<MsAuthState>(); let inner = state.inner.lock().await; Ok(build_snapshot(&inner))
}
#[tauri::command]
pub async fn ms_auth_cancel_login(app: AppHandle) -> Result<MsAuthSnapshot, String> {
    let state = app.state::<MsAuthState>();
    if let Some(flag) = state.cancel_flag.lock().await.take() { flag.store(true, Ordering::Relaxed); }
    let snap = { let mut inner = state.inner.lock().await; inner.login_pending = false; inner.error = None; inner.error_code = None; build_snapshot(&inner) };
    emit_ms(&app, &snap); Ok(snap)
}
#[tauri::command]
pub async fn ms_auth_refresh(app: AppHandle) -> Result<MsAuthSnapshot, String> {
    Ok(do_ms_refresh(&app, true).await)
}
#[tauri::command]
pub async fn ms_auth_logout(app: AppHandle) -> Result<MsAuthSnapshot, String> {
    let state = app.state::<MsAuthState>();
    if let Some(flag) = state.cancel_flag.lock().await.take() { flag.store(true, Ordering::Relaxed); }
    { let _k = state.keyring_lock.lock().await; delete_ms_credential(); }
    let snap = {
        let mut inner = state.inner.lock().await;
        inner.status = "signed_out".into(); inner.refresh_token = None; inner.mc_access_token = None;
        inner.mc_expires_at = 0; inner.owns_game = false; inner.profile = None;
        inner.linked_noxen_uid = None; inner.login_pending = false; inner.error = None; inner.error_code = None;
        build_snapshot(&inner)
    };
    emit_ms(&app, &snap); Ok(snap)
}
#[tauri::command]
pub async fn ms_auth_start_login(app: AppHandle) -> Result<MsAuthSnapshot, String> {
    use tauri_plugin_opener::OpenerExt;
    let cid = get_client_id().ok_or_else(|| format!("Falta configurar NOXEN_MS_CLIENT_ID con tu Client ID de Azure (aprobado en {APP_REVIEW_URL})."))?;
    let (verifier, challenge) = generate_pkce()?;
    let oauth_state = generate_state()?;
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("No se pudo abrir puerto local para login: {e}"))?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");
    let auth_url = format!("{MS_AUTHORIZE_URL}?client_id={}&response_type=code&redirect_uri={}&response_mode=query&scope={}&code_challenge={}&code_challenge_method=S256&state={}&prompt=select_account",
        url_encode(&cid), url_encode(&redirect_uri), url_encode(MS_SCOPE), url_encode(&challenge), url_encode(&oauth_state));
    let cancel = Arc::new(AtomicBool::new(false));
    let state = app.state::<MsAuthState>();
    { let mut cg = state.cancel_flag.lock().await; if let Some(prev) = cg.take() { prev.store(true, Ordering::Relaxed); } *cg = Some(cancel.clone()); }
    let snap = { let mut inner = state.inner.lock().await; inner.login_pending = true; inner.error = None; inner.error_code = None; build_snapshot(&inner) };
    if let Err(e) = app.opener().open_url(&auth_url, None::<&str>) {
        let mut cg = state.cancel_flag.lock().await; if cg.as_ref().map(|c| Arc::ptr_eq(c, &cancel)).unwrap_or(false) { *cg = None; }
        let snap_err = { let mut inner = state.inner.lock().await; inner.login_pending = false; inner.error = Some(format!("No se pudo abrir el navegador: {e}")); build_snapshot(&inner) };
        emit_ms(&app, &snap_err); return Err(format!("No se pudo abrir el navegador: {e}"));
    }
    emit_ms(&app, &snap);
    let app_bg = app.clone();
    tauri::async_runtime::spawn(async move {
        let code_res = await_loopback_code(listener, oauth_state, cancel.clone()).await;
        let st = app_bg.state::<MsAuthState>();
        let is_cur = st.cancel_flag.lock().await.as_ref().map(|c| Arc::ptr_eq(c, &cancel)).unwrap_or(false);
        if !is_cur { return; }
        let code = match code_res {
            Ok(c) => c,
            Err(e) => {
                *st.cancel_flag.lock().await = None;
                let s = { let mut inner = st.inner.lock().await; inner.login_pending = false; if e.code != "cancelled" { inner.error = Some(e.message); inner.error_code = Some(e.code); } build_snapshot(&inner) };
                emit_ms(&app_bg, &s); return;
            }
        };
        let checking = { let mut inner = st.inner.lock().await; inner.login_pending = false; inner.status = "checking".into(); build_snapshot(&inner) };
        emit_ms(&app_bg, &checking);
        let http = app_bg.state::<reqwest::Client>();
        let res = match exchange_ms_code(&http, &cid, &code, &redirect_uri, &verifier).await {
            Ok(tok) => {
                let rt = tok.refresh_token.unwrap_or_default();
                if rt.is_empty() { Err(MsError::new("missing_rt", "Microsoft no devolvio refresh_token.")) }
                else { complete_chain_from_ms_access(&http, &tok.access_token).await.map(|(mc, exp, p)| (rt, mc, exp, p)) }
            }
            Err(e) => Err(e),
        };
        *st.cancel_flag.lock().await = None;
        match res {
            Ok((rt, mc, exp, prof)) => { let _ = apply_ms_session(&app_bg, rt, mc, exp, prof, None).await; }
            Err(e) => {
                let s = { let mut inner = st.inner.lock().await; if inner.status == "checking" { inner.status = "signed_out".into(); } inner.login_pending = false; inner.error = Some(e.message); inner.error_code = Some(e.code); build_snapshot(&inner) };
                emit_ms(&app_bg, &s);
            }
        }
    });
    Ok(snap)
}
fn validate_mc_skin_png(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() < 24 || bytes.len() > 512 * 1024 { return Err("La skin debe pesar entre 24 bytes y 512 KB.".into()); }
    if bytes[0..8] != [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] || &bytes[12..16] != b"IHDR" {
        return Err("El archivo descargado no es un PNG valido.".into());
    }
    let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    if w == 64 && (h == 64 || h == 32) { Ok(()) } else { Err(format!("Dimensiones no validas ({w}x{h}). Usa 64x64 o 64x32.")) }
}
fn build_multipart_skin(boundary: &str, variant: &str, png: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(png.len() + 256);
    out.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"variant\"\r\n\r\n{variant}\r\n").as_bytes());
    out.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"skin.png\"\r\nContent-Type: image/png\r\n\r\n").as_bytes());
    out.extend_from_slice(png);
    out.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    out
}
fn is_trusted_web_skin_url(url: &str) -> bool {
    if !url.starts_with("https://") || url.contains(char::is_whitespace) || url.contains("@") { return false; }
    if let Some(base) = crate::noxen_auth::supabase_base_url() {
        return url.starts_with(&format!("{base}/storage/v1/object/"));
    }
    false
}
async fn upload_skin_to_mc(http: &reqwest::Client, mc_token: &str, png: &[u8], variant: &str) -> Result<MsAccountProfile, MsError> {
    let boundary = generate_state().map_err(|e| MsError::new("skin_err", e))?;
    let body = build_multipart_skin(&boundary, variant, png);
    let resp = http.post(MC_SKINS_URL).bearer_auth(mc_token)
        .header("Content-Type", format!("multipart/form-data; boundary={boundary}")).body(body).send().await
        .map_err(|e| MsError::new("network", format!("Error subiendo skin a Minecraft: {e}")))?;
    let st = resp.status();
    if st.as_u16() == 401 { return Err(MsError::new("unauthorized", "Token expirado.")); }
    if st.as_u16() == 403 { return Err(app_not_approved_err()); }
    if st.as_u16() == 429 { return Err(MsError::new("rate_limited", "Demasiados cambios de skin seguidos. Espera un momento.")); }
    if !st.is_success() { return Err(MsError::new("skin_upload_failed", format!("Minecraft Services rechazo la skin (HTTP {st})."))); }
    mc_fetch_profile(http, mc_token).await
}
#[tauri::command]
pub async fn ms_apply_web_skin(app: AppHandle, skin_url: String, variant: String) -> Result<MsAuthSnapshot, String> {
    let norm_var = if variant.eq_ignore_ascii_case("slim") { "slim" } else if variant.eq_ignore_ascii_case("classic") { "classic" } else { return Err("Modelo de skin no valido.".into()); };
    if !is_trusted_web_skin_url(&skin_url) { return Err("URL de skin no autorizada.".into()); }
    let http = app.state::<reqwest::Client>();
    let resp = http.get(&skin_url).send().await.map_err(|e| format!("No se pudo descargar la skin desde Noxen: {e}"))?;
    if !resp.status().is_success() { return Err(format!("No se pudo descargar la skin (HTTP {}).", resp.status())); }
    let bytes = resp.bytes().await.map_err(|e| format!("Error leyendo skin: {e}"))?;
    validate_mc_skin_png(&bytes)?;
    let mut sess = ensure_launch_session(&app, None).await?;
    let prof = match upload_skin_to_mc(&http, &sess.access_token, &bytes, norm_var).await {
        Ok(p) => p,
        Err(e) if e.code == "unauthorized" => {
            let _ = do_ms_refresh(&app, true).await;
            sess = ensure_launch_session(&app, None).await?;
            upload_skin_to_mc(&http, &sess.access_token, &bytes, norm_var).await.map_err(|er| er.message)?
        }
        Err(e) => return Err(e.message),
    };
    let state = app.state::<MsAuthState>();
    let snap = {
        let mut inner = state.inner.lock().await;
        inner.profile = Some(prof.clone()); inner.error = None; inner.error_code = None;
        if let Some(rt) = inner.refresh_token.clone() {
            let meta = StoredMsMeta { chunks: 0, uuid: prof.uuid.clone(), raw_uuid: prof.raw_uuid.clone(), name: prof.username.clone(), noxen_uid: inner.linked_noxen_uid.clone(), variant: Some(prof.skin_variant.clone()) };
            let _k = state.keyring_lock.lock().await; let _ = save_ms_credential(&meta, &rt);
        }
        build_snapshot(&inner)
    };
    emit_ms(&app, &snap); Ok(snap)
}
