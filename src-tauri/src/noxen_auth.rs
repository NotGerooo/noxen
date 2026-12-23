use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{async_runtime::Mutex, AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

// Solo URL del proyecto y clave publica (anon o publishable). JAMAS uses service_role.
const DEFAULT_SUPABASE_URL: &str = "https://nfputzyeyixsnviybwkv.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY: &str = "sb_publishable_cBZ3i3lCaWb7hT4VSxkogA_E4uBcA-s";
const REDIRECT_URI: &str = "noxen://auth/callback";
const KEYRING_SERVICE: &str = "com.noxen.launcher.auth";
const KEYRING_USER: &str = "supabase-session-v1";
const PKCE_TTL_SECS: u64 = 600;
const REFRESH_MARGIN_SECS: u64 = 300;
const MAX_STORED_JSON_BYTES: usize = 960;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct NoxenProfile {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub role: String,
    #[serde(default)]
    pub mc_username: Option<String>,
    #[serde(default)]
    pub mc_uuid: Option<String>,
    #[serde(default)]
    pub mc_skin_url: Option<String>,
    #[serde(default)]
    pub mc_skin_variant: Option<String>,
    #[serde(default)]
    pub mc_skin_updated_at: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoxenAuthSnapshot {
    pub configured: bool,
    pub status: String,
    pub profile: Option<NoxenProfile>,
    pub login_pending: bool,
    pub error: Option<String>,
    pub has_saved_session: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct StoredCredential {
    rt: String,
    uid: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    u: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    d: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    a: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    r: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mc_u: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mc_id: Option<String>,
}

struct PendingPkce {
    verifier: String,
    created_at: u64,
}

struct AuthInner {
    status: String,
    access_token: Option<String>,
    refresh_token: Option<String>,
    user_id: Option<String>,
    expires_at: u64,
    profile: Option<NoxenProfile>,
    pending: Option<PendingPkce>,
    last_code: Option<String>,
    error: Option<String>,
}

pub struct NoxenAuthState {
    inner: Mutex<AuthInner>,
    keyring_lock: Mutex<()>,
}

impl Default for NoxenAuthState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(AuthInner {
                status: "signed_out".to_string(),
                access_token: None,
                refresh_token: None,
                user_id: None,
                expires_at: 0,
                profile: None,
                pending: None,
                last_code: None,
                error: None,
            }),
            keyring_lock: Mutex::new(()),
        }
    }
}

struct SupabaseConfig { url: String, anon_key: String }

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: String,
    expires_in: Option<u64>,
    expires_at: Option<u64>,
    user: Option<TokenUser>,
}

#[derive(Deserialize)]
struct TokenUser { id: String }

#[derive(Deserialize)]
struct ProfileRow {
    id: String,
    username: String,
    display_name: String,
    avatar_url: Option<String>,
    role: Option<String>,
    #[serde(default)] mc_username: Option<String>,
    #[serde(default)] mc_uuid: Option<String>,
    #[serde(default)] mc_skin_url: Option<String>,
    #[serde(default)] mc_skin_variant: Option<String>,
    #[serde(default)] mc_skin_updated_at: Option<String>,
}

enum AuthApiError { Network(String), Auth(String) }

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn resolve_var(default_val: &str, ct_a: Option<&str>, ct_b: Option<&str>, rt_a: &str, rt_b: &str) -> String {
    if !default_val.trim().is_empty() { return default_val.trim().to_string(); }
    if let Some(v) = ct_a.filter(|s| !s.trim().is_empty()) { return v.trim().to_string(); }
    if let Some(v) = ct_b.filter(|s| !s.trim().is_empty()) { return v.trim().to_string(); }
    if let Ok(v) = std::env::var(rt_a) { if !v.trim().is_empty() { return v.trim().to_string(); } }
    if let Ok(v) = std::env::var(rt_b) { if !v.trim().is_empty() { return v.trim().to_string(); } }
    String::new()
}

fn get_config() -> Option<SupabaseConfig> {
    let url = resolve_var(
        DEFAULT_SUPABASE_URL,
        option_env!("NOXEN_SUPABASE_URL"),
        option_env!("VITE_SUPABASE_URL"),
        "NOXEN_SUPABASE_URL",
        "VITE_SUPABASE_URL",
    ).trim_end_matches('/').to_string();
    let anon_key = resolve_var(
        DEFAULT_SUPABASE_ANON_KEY,
        option_env!("NOXEN_SUPABASE_ANON_KEY"),
        option_env!("VITE_SUPABASE_ANON_KEY"),
        "NOXEN_SUPABASE_ANON_KEY",
        "VITE_SUPABASE_ANON_KEY",
    );
    let ok_url = url.starts_with("https://") || url.starts_with("http://localhost:") || url.starts_with("http://127.0.0.1:");
    if ok_url && !anon_key.is_empty() { Some(SupabaseConfig { url, anon_key }) } else { None }
}

fn url_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

fn url_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => { out.push(b' '); i += 1; }
            b'%' if i + 2 < bytes.len() => {
                if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                    if let Ok(val) = u8::from_str_radix(hex, 16) {
                        out.push(val); i += 3; continue;
                    }
                }
                out.push(bytes[i]); i += 1;
            }
            b => { out.push(b); i += 1; }
        }
    }
    String::from_utf8_lossy(&out).to_string()
}

fn query_param(url: &str, key: &str) -> Option<String> {
    let no_frag = url.split('#').next()?;
    let query = no_frag.split_once('?')?.1;
    for pair in query.split('&') {
        let (k, v) = pair.split_once('=') .unwrap_or((pair, ""));
        if k == key { return Some(url_decode(v)); }
    }
    None
}

fn generate_pkce() -> Result<(String, String), String> {
    let mut buf = [0u8; 48];
    getrandom::fill(&mut buf).map_err(|e| format!("Error generando clave PKCE: {e}"))?;
    let verifier = URL_SAFE_NO_PAD.encode(buf);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    Ok((verifier, challenge))
}

fn build_snapshot(inner: &AuthInner) -> NoxenAuthSnapshot {
    NoxenAuthSnapshot {
        configured: get_config().is_some(),
        status: inner.status.clone(),
        profile: inner.profile.clone(),
        login_pending: inner.pending.as_ref().map(|p| now_secs().saturating_sub(p.created_at) <= PKCE_TTL_SECS).unwrap_or(false),
        error: inner.error.clone(),
        has_saved_session: inner.refresh_token.is_some(),
    }
}

fn emit_auth(app: &AppHandle, snap: &NoxenAuthSnapshot) {
    let _ = app.emit("noxen-auth-changed", snap);
}

fn load_credential() -> Result<Option<StoredCredential>, String> {
    #[cfg(windows)]
    {
        let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(raw) => Ok(serde_json::from_str::<StoredCredential>(&raw).ok()),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("No se pudo leer el almacen de credenciales: {e}")),
        }
    }
    #[cfg(not(windows))]
    { Ok(None) }
}

fn save_credential(cred: &StoredCredential) -> Result<(), String> {
    #[cfg(windows)]
    {
        let mut compact = cred.clone();
        let mut raw = serde_json::to_string(&compact).map_err(|e| e.to_string())?;
        if raw.len() > MAX_STORED_JSON_BYTES || raw.encode_utf16().count() * 2 > 2200 {
            compact.a = None;
            raw = serde_json::to_string(&compact).map_err(|e| e.to_string())?;
        }
        if raw.len() > MAX_STORED_JSON_BYTES || raw.encode_utf16().count() * 2 > 2200 {
            compact.u = None; compact.d = None; compact.r = None; compact.mc_u = None; compact.mc_id = None;
            raw = serde_json::to_string(&compact).map_err(|e| e.to_string())?;
        }
        let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|e| e.to_string())?;
        entry.set_password(&raw).map_err(|e| format!("No se pudo guardar la sesion segura: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    { let _ = cred; Err("Almacen seguro no soportado en este sistema.".into()) }
}

fn delete_credential() {
    #[cfg(windows)]
    {
        if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER) {
            let _ = entry.delete_credential();
        }
    }
}

fn cred_from_session(rt: &str, uid: &str, profile: Option<&NoxenProfile>) -> StoredCredential {
    StoredCredential {
        rt: rt.to_string(),
        uid: uid.to_string(),
        u: profile.map(|p| p.username.clone()),
        d: profile.map(|p| p.display_name.clone()),
        a: profile.and_then(|p| p.avatar_url.clone()),
        r: profile.map(|p| p.role.clone()),
        mc_u: profile.and_then(|p| p.mc_username.clone()),
        mc_id: profile.and_then(|p| p.mc_uuid.clone()),
    }
}

fn profile_from_cred(c: &StoredCredential) -> Option<NoxenProfile> {
    let u = c.u.clone()?;
    let d = c.d.clone().unwrap_or_else(|| u.clone());
    Some(NoxenProfile { id: c.uid.clone(), username: u, display_name: d, avatar_url: c.a.clone(), role: c.r.clone().unwrap_or_else(|| "user".into()), mc_username: c.mc_u.clone(), mc_uuid: c.mc_id.clone(), mc_skin_url: None, mc_skin_variant: None, mc_skin_updated_at: None })
}

async fn parse_token_resp(resp: reqwest::Response) -> Result<TokenResponse, AuthApiError> {
    let status = resp.status();
    if status.is_success() {
        return resp.json::<TokenResponse>().await.map_err(|e| AuthApiError::Network(format!("Respuesta invalida: {e}")));
    }
    let body = resp.text().await.unwrap_or_default();
    if status.as_u16() == 400 || status.as_u16() == 401 || status.as_u16() == 403 {
        let msg = if body.to_lowercase().contains("invalid") || body.to_lowercase().contains("expired") || body.to_lowercase().contains("revoked") {
            "Tu sesion expiro. Inicia sesion de nuevo.".to_string()
        } else {
            "No se pudo validar tu sesion en Supabase.".to_string()
        };
        return Err(AuthApiError::Auth(msg));
    }
    Err(AuthApiError::Network(format!("Servidor temporalmente no disponible (HTTP {status}).")))
}

async fn exchange_pkce(http: &reqwest::Client, cfg: &SupabaseConfig, code: &str, verifier: &str) -> Result<TokenResponse, AuthApiError> {
    let resp = http.post(format!("{}/auth/v1/token?grant_type=pkce", cfg.url))
        .header("apikey", &cfg.anon_key)
        .json(&serde_json::json!({ "auth_code": code, "code_verifier": verifier }))
        .send().await.map_err(|e| AuthApiError::Network(format!("Sin conexion con Supabase: {e}")))?;
    parse_token_resp(resp).await
}

async fn refresh_token_api(http: &reqwest::Client, cfg: &SupabaseConfig, rt: &str) -> Result<TokenResponse, AuthApiError> {
    let resp = http.post(format!("{}/auth/v1/token?grant_type=refresh_token", cfg.url))
        .header("apikey", &cfg.anon_key)
        .json(&serde_json::json!({ "refresh_token": rt }))
        .send().await.map_err(|e| AuthApiError::Network(format!("Sin conexion: {e}")))?;
    parse_token_resp(resp).await
}

async fn fetch_profile(http: &reqwest::Client, cfg: &SupabaseConfig, access_token: &str, uid: &str) -> Result<NoxenProfile, AuthApiError> {
    let url = format!("{}/rest/v1/profiles", cfg.url);
    let mut cols = "id,username,display_name,avatar_url,role,mc_username,mc_uuid,mc_skin_url,mc_skin_variant,mc_skin_updated_at";
    for attempt in 0..3 {
        let resp = http.get(&url)
            .header("apikey", &cfg.anon_key)
            .bearer_auth(access_token)
            .query(&[("select", cols), ("id", &format!("eq.{uid}")), ("limit", "1")])
            .send().await.map_err(|e| AuthApiError::Network(format!("Sin conexion al cargar perfil: {e}")))?;
        let status = resp.status();
        if status.as_u16() == 400 && cols.contains("mc_username") { cols = "id,username,display_name,avatar_url,role"; continue; }
        if status.as_u16() == 401 || status.as_u16() == 403 { return Err(AuthApiError::Auth("Tu sesion expiro. Inicia sesion de nuevo.".into())); }
        if !status.is_success() { return Err(AuthApiError::Network(format!("Error cargando perfil (HTTP {status})."))); }
        let rows = resp.json::<Vec<ProfileRow>>().await.map_err(|e| AuthApiError::Network(e.to_string()))?;
        if let Some(row) = rows.into_iter().next() {
            let avatar = row.avatar_url.filter(|s| s.starts_with("https://"));
            let skin = row.mc_skin_url.filter(|s| s.starts_with("https://"));
            return Ok(NoxenProfile { id: row.id, username: row.username, display_name: row.display_name, avatar_url: avatar, role: row.role.unwrap_or_else(|| "user".into()), mc_username: row.mc_username, mc_uuid: row.mc_uuid, mc_skin_url: skin, mc_skin_variant: row.mc_skin_variant, mc_skin_updated_at: row.mc_skin_updated_at });
        }
        if attempt < 2 { tokio::time::sleep(Duration::from_millis(450)).await; }
    }
    Err(AuthApiError::Network("Tu perfil todavia se esta creando. Intenta actualizar en unos segundos.".into()))
}

async fn apply_token_session(app: &AppHandle, tok: TokenResponse, fallback_uid: Option<String>) -> NoxenAuthSnapshot {
    let state = app.state::<NoxenAuthState>();
    let http = app.state::<reqwest::Client>();
    let uid = tok.user.map(|u| u.id).or(fallback_uid).unwrap_or_default();
    let exp = tok.expires_at.unwrap_or_else(|| now_secs().saturating_add(tok.expires_in.unwrap_or(3600)));
    let cfg = get_config();
    let fetched = if let Some(c) = cfg.as_ref() {
        if !uid.is_empty() { fetch_profile(&http, c, &tok.access_token, &uid).await.ok() } else { None }
    } else { None };
    let snap = {
        let mut inner = state.inner.lock().await;
        if let Some(p) = fetched { inner.profile = Some(p); }
        inner.access_token = Some(tok.access_token);
        inner.refresh_token = Some(tok.refresh_token.clone());
        if !uid.is_empty() { inner.user_id = Some(uid.clone()); }
        inner.expires_at = exp;
        inner.status = "authenticated".to_string();
        inner.error = None;
        let cred = cred_from_session(&tok.refresh_token, &uid, inner.profile.as_ref());
        let _k = state.keyring_lock.lock().await;
        if let Err(e) = save_credential(&cred) { inner.error = Some(e); }
        build_snapshot(&inner)
    };
    emit_auth(app, &snap);
    snap
}

pub async fn handle_deep_link_url(app: &AppHandle, raw_url: &str) {
    let lower = raw_url.to_ascii_lowercase();
    if !lower.starts_with("noxen://auth/callback") && !lower.starts_with("noxen:///auth/callback") { return; }
    let state = app.state::<NoxenAuthState>();
    if let Some(err) = query_param(raw_url, "error_description").or_else(|| query_param(raw_url, "error")) {
        let snap = { let mut inner = state.inner.lock().await; inner.pending = None; inner.error = Some(err); build_snapshot(&inner) };
        emit_auth(app, &snap); return;
    }
    let Some(code) = query_param(raw_url, "code").filter(|s| !s.is_empty()) else { return; };
    let verifier = {
        let mut inner = state.inner.lock().await;
        if inner.last_code.as_deref() == Some(code.as_str()) { return; }
        inner.last_code = Some(code.clone());
        let Some(p) = inner.pending.take() else { return; };
        if now_secs().saturating_sub(p.created_at) > PKCE_TTL_SECS {
            inner.error = Some("El inicio de sesion expiro. Vuelve a intentarlo.".into());
            let snap = build_snapshot(&inner); drop(inner); emit_auth(app, &snap); return;
        }
        p.verifier
    };
    let Some(cfg) = get_config() else {
        let snap = { let mut inner = state.inner.lock().await; inner.error = Some("Falta configurar Supabase en el launcher.".into()); build_snapshot(&inner) };
        emit_auth(app, &snap); return;
    };
    let checking = { let mut inner = state.inner.lock().await; inner.status = "checking".into(); inner.error = None; build_snapshot(&inner) };
    emit_auth(app, &checking);
    let http = app.state::<reqwest::Client>();
    match exchange_pkce(&http, &cfg, &code, &verifier).await {
        Ok(tok) => { let _ = apply_token_session(app, tok, None).await; }
        Err(AuthApiError::Network(msg)) | Err(AuthApiError::Auth(msg)) => {
            let snap = { let mut inner = state.inner.lock().await; inner.status = "signed_out".into(); inner.error = Some(msg); build_snapshot(&inner) };
            emit_auth(app, &snap);
        }
    }
}

async fn do_refresh(app: &AppHandle, force: bool) -> NoxenAuthSnapshot {
    let state = app.state::<NoxenAuthState>();
    let Some(cfg) = get_config() else {
        let inner = state.inner.lock().await; return build_snapshot(&inner);
    };
    let (rt, uid, exp, at, status) = {
        let inner = state.inner.lock().await;
        (inner.refresh_token.clone(), inner.user_id.clone(), inner.expires_at, inner.access_token.clone(), inner.status.clone())
    };
    let Some(refresh_tok) = rt else {
        let inner = state.inner.lock().await; return build_snapshot(&inner);
    };
    let http = app.state::<reqwest::Client>();
    let need_token = force || at.is_none() || status != "authenticated" || exp <= now_secs().saturating_add(REFRESH_MARGIN_SECS);
    if !need_token {
        if let (Some(tok), Some(u)) = (at, uid) {
            if let Ok(p) = fetch_profile(&http, &cfg, &tok, &u).await {
                let snap = {
                    let mut inner = state.inner.lock().await;
                    inner.profile = Some(p);
                    let cred = cred_from_session(&refresh_tok, &u, inner.profile.as_ref());
                    let _k = state.keyring_lock.lock().await; let _ = save_credential(&cred);
                    build_snapshot(&inner)
                };
                emit_auth(app, &snap); return snap;
            }
        }
        let inner = state.inner.lock().await; return build_snapshot(&inner);
    }
    match refresh_token_api(&http, &cfg, &refresh_tok).await {
        Ok(tok) => apply_token_session(app, tok, uid).await,
        Err(AuthApiError::Network(msg)) => {
            let snap = { let mut inner = state.inner.lock().await; inner.status = "offline_saved".into(); inner.error = Some(format!("Sin conexion. Tu sesion sigue guardada ({msg}).")); build_snapshot(&inner) };
            emit_auth(app, &snap); snap
        }
        Err(AuthApiError::Auth(msg)) => {
            let _k = state.keyring_lock.lock().await; delete_credential(); drop(_k);
            let snap = {
                let mut inner = state.inner.lock().await;
                inner.status = "signed_out".into(); inner.access_token = None; inner.refresh_token = None;
                inner.user_id = None; inner.expires_at = 0; inner.profile = None; inner.error = Some(msg);
                build_snapshot(&inner)
            };
            emit_auth(app, &snap); snap
        }
    }
}

pub fn spawn_session_bootstrap_and_refresh_loop(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let state = app.state::<NoxenAuthState>();
        let saved = { let _k = state.keyring_lock.lock().await; load_credential().ok().flatten() };
        if let Some(cred) = saved {
            let snap = {
                let mut inner = state.inner.lock().await;
                inner.refresh_token = Some(cred.rt.clone());
                inner.user_id = Some(cred.uid.clone());
                inner.profile = profile_from_cred(&cred);
                inner.status = if get_config().is_some() { "checking".into() } else { "offline_saved".into() };
                build_snapshot(&inner)
            };
            emit_auth(&app, &snap);
            let _ = do_refresh(&app, true).await;
        }
        loop {
            tokio::time::sleep(Duration::from_secs(60)).await;
            let _ = do_refresh(&app, false).await;
        }
    });
}

#[tauri::command]
pub async fn noxen_auth_get_state(app: AppHandle) -> Result<NoxenAuthSnapshot, String> {
    let state = app.state::<NoxenAuthState>();
    let inner = state.inner.lock().await;
    Ok(build_snapshot(&inner))
}

#[tauri::command]
pub async fn noxen_auth_start_login(app: AppHandle) -> Result<NoxenAuthSnapshot, String> {
    let cfg = get_config().ok_or_else(|| "Falta configurar la URL y clave publica de Supabase en noxen_auth.rs.".to_string())?;
    let (verifier, challenge) = generate_pkce()?;
    let auth_url = format!("{}/auth/v1/authorize?provider=google&redirect_to={}&code_challenge={}&code_challenge_method=s256", cfg.url, url_encode(REDIRECT_URI), url_encode(&challenge));
    let state = app.state::<NoxenAuthState>();
    let snap = {
        let mut inner = state.inner.lock().await;
        inner.pending = Some(PendingPkce { verifier, created_at: now_secs() });
        inner.last_code = None;
        inner.error = None;
        build_snapshot(&inner)
    };
    app.opener().open_url(&auth_url, None::<&str>).map_err(|e| format!("No se pudo abrir el navegador: {e}"))?;
    emit_auth(&app, &snap);
    Ok(snap)
}

#[tauri::command]
pub async fn noxen_auth_cancel_login(app: AppHandle) -> Result<NoxenAuthSnapshot, String> {
    let state = app.state::<NoxenAuthState>();
    let snap = { let mut inner = state.inner.lock().await; inner.pending = None; inner.error = None; build_snapshot(&inner) };
    emit_auth(&app, &snap);
    Ok(snap)
}

#[tauri::command]
pub async fn noxen_auth_refresh(app: AppHandle) -> Result<NoxenAuthSnapshot, String> {
    Ok(do_refresh(&app, true).await)
}

#[tauri::command]
pub async fn noxen_auth_logout(app: AppHandle) -> Result<NoxenAuthSnapshot, String> {
    let state = app.state::<NoxenAuthState>();
    let at = { let inner = state.inner.lock().await; inner.access_token.clone() };
    if let (Some(cfg), Some(tok)) = (get_config(), at) {
        let http = app.state::<reqwest::Client>();
        let _ = http.post(format!("{}/auth/v1/logout", cfg.url)).header("apikey", &cfg.anon_key).bearer_auth(&tok).send().await;
    }
    { let _k = state.keyring_lock.lock().await; delete_credential(); }
    let snap = {
        let mut inner = state.inner.lock().await;
        inner.status = "signed_out".into(); inner.access_token = None; inner.refresh_token = None;
        inner.user_id = None; inner.expires_at = 0; inner.profile = None; inner.pending = None; inner.error = None;
        build_snapshot(&inner)
    };
    emit_auth(&app, &snap);
    Ok(snap)
}
pub(crate) fn supabase_base_url() -> Option<String> { get_config().map(|c| c.url) }
pub(crate) async fn get_valid_session(app: &AppHandle) -> Result<(String, String, String, String), String> {
    let cfg = get_config().ok_or_else(|| "Falta configurar Supabase en el launcher.".to_string())?;
    let state = app.state::<NoxenAuthState>();
    let need_refresh = {
        let inner = state.inner.lock().await;
        if inner.refresh_token.is_none() { return Err("Inicia sesión con tu cuenta Noxen para continuar.".to_string()); }
        inner.access_token.is_none() || inner.expires_at <= now_secs().saturating_add(REFRESH_MARGIN_SECS)
    };
    if need_refresh {
        let snap = do_refresh(app, true).await;
        if snap.status != "authenticated" { return Err(snap.error.unwrap_or_else(|| "No se pudo validar tu sesión Noxen.".to_string())); }
    }
    let inner = state.inner.lock().await;
    let (Some(tok), Some(uid)) = (inner.access_token.clone(), inner.user_id.clone()) else { return Err("Inicia sesión con tu cuenta Noxen primero.".to_string()); };
    Ok((cfg.url, cfg.anon_key, tok, uid))
}
pub(crate) async fn sync_linked_mc_info(app: &AppHandle, mc_username: Option<&str>, mc_uuid: Option<&str>) -> Result<NoxenAuthSnapshot, String> {
    let state = app.state::<NoxenAuthState>();
    let has_saved = { let inner = state.inner.lock().await; inner.refresh_token.is_some() };
    if !has_saved || get_config().is_none() { let inner = state.inner.lock().await; return Ok(build_snapshot(&inner)); }
    let (url, anon_key, tok, u) = get_valid_session(app).await?;
    let http = app.state::<reqwest::Client>();
    let resp = http.patch(format!("{}/rest/v1/profiles", url)).header("apikey", &anon_key).bearer_auth(&tok)
        .header("Prefer", "return=minimal").query(&[("id", &format!("eq.{u}"))])
        .json(&serde_json::json!({ "mc_username": mc_username, "mc_uuid": mc_uuid })).send().await.map_err(|e| format!("Sin conexion: {e}"))?;
    if !resp.status().is_success() { return Err(format!("No se pudo actualizar Minecraft vinculado (HTTP {}).", resp.status())); }
    let snap = {
        let mut inner = state.inner.lock().await;
        if let Some(p) = inner.profile.as_mut() { p.mc_username = mc_username.map(|s| s.to_string()); p.mc_uuid = mc_uuid.map(|s| s.to_string()); }
        if let Some(rt) = inner.refresh_token.clone() { let cred = cred_from_session(&rt, &u, inner.profile.as_ref()); let _k = state.keyring_lock.lock().await; let _ = save_credential(&cred); }
        build_snapshot(&inner)
    };
    emit_auth(app, &snap); Ok(snap)
}
#[tauri::command]
pub async fn noxen_unlink_microsoft(app: AppHandle) -> Result<NoxenAuthSnapshot, String> { sync_linked_mc_info(&app, None, None).await }
#[tauri::command]
pub async fn noxen_link_current_microsoft(app: AppHandle) -> Result<NoxenAuthSnapshot, String> {
    let snap = crate::ms_auth::ms_auth_get_state(app.clone()).await?;
    let prof = snap.profile.filter(|_| snap.owns_game && snap.status == "authenticated").ok_or_else(|| "Inicia sesion con Microsoft primero.".to_string())?;
    sync_linked_mc_info(&app, Some(&prof.username), Some(&prof.uuid)).await
}
