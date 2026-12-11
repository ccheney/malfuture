use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, ORIGIN, USER_AGENT};
use reqwest::Method;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;
use url::Url;

const DEFAULT_API_BASE: &str = "https://malfuture.com";
const ALLOWED_API_PATHS: &[&str] = &["/api/matchmake", "/api/signal", "/api/replays"];
const ALLOWED_REQUEST_HEADERS: &[&str] = &[
    "accept",
    "content-type",
    "x-malfuture-pqc",
    "x-malfuture-signal",
];
const MAX_PROXY_REQUEST_BYTES: usize = 8 * 1024 * 1024;
const MAX_PROXY_RESPONSE_BYTES: usize = 8 * 1024 * 1024;
const UPDATE_PROGRESS_EVENT: &str = "malfuture://update-progress";

struct AppState {
    http: reqwest::Client,
    api_base: Url,
    pending_update: Mutex<Option<Update>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApiProxyRequest {
    path: String,
    #[serde(default)]
    method: Option<String>,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    body: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ApiProxyResponse {
    status: u16,
    headers: HashMap<String, String>,
    body_base64: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopUpdateInfo {
    version: String,
    current_version: String,
    date: Option<String>,
    body: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgressPayload {
    phase: &'static str,
    downloaded: u64,
    total: Option<u64>,
}

fn resolve_api_base() -> Url {
    let raw = std::env::var("MALFUTURE_API_BASE")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_API_BASE.to_string());
    match Url::parse(&raw) {
        Ok(u) if u.scheme() == "https" || u.scheme() == "http" => u,
        _ => Url::parse(DEFAULT_API_BASE).expect("valid default API base URL"),
    }
}

fn resolve_allowed_api_url(base: &Url, raw_path: &str) -> Result<Url, String> {
    let trimmed = raw_path.trim();
    if !trimmed.starts_with('/') || trimmed.starts_with("//") || trimmed.contains('\\') {
        return Err("API proxy path must be a relative /api/* path".to_string());
    }
    let target = base
        .join(trimmed)
        .map_err(|e| format!("Invalid API proxy path: {e}"))?;
    if target.origin() != base.origin() {
        return Err("API proxy origin mismatch".to_string());
    }
    if !ALLOWED_API_PATHS.contains(&target.path()) {
        return Err(format!("API proxy path '{}' is not allowlisted", target.path()));
    }
    Ok(target)
}

fn parse_allowed_method(raw: Option<&str>) -> Result<Method, String> {
    match raw.unwrap_or("GET").trim().to_ascii_uppercase().as_str() {
        "GET" => Ok(Method::GET),
        "POST" => Ok(Method::POST),
        "DELETE" => Ok(Method::DELETE),
        other => Err(format!("Unsupported HTTP method: {other}")),
    }
}

fn parse_external_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim()).map_err(|e| format!("Invalid URL: {e}"))?;
    match parsed.scheme() {
        "https" | "http" => Ok(parsed),
        scheme => Err(format!("Blocked non-web URL scheme: {scheme}")),
    }
}

fn has_configured_updater_pubkey(app: &AppHandle) -> bool {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|v| v.get("pubkey"))
        .and_then(|v| v.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
}

#[tauri::command]
async fn api_proxy(
    state: State<'_, AppState>,
    request: ApiProxyRequest,
) -> Result<ApiProxyResponse, String> {
    let url = resolve_allowed_api_url(&state.api_base, &request.path)?;
    let method = parse_allowed_method(request.method.as_deref())?;

    if let Some(ref body) = request.body {
        if body.len() > MAX_PROXY_REQUEST_BYTES {
            return Err("API proxy request body exceeds limit".to_string());
        }
    }

    let mut headers = HeaderMap::new();
    for (k, v) in &request.headers {
        let lower = k.trim().to_ascii_lowercase();
        if !ALLOWED_REQUEST_HEADERS.contains(&lower.as_str()) {
            continue;
        }
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(lower.as_bytes()),
            HeaderValue::from_str(v.trim()),
        ) {
            headers.insert(name, val);
        }
    }

    let origin_str = state.api_base.origin().ascii_serialization();
    if let Ok(origin_val) = HeaderValue::from_str(&origin_str) {
        headers.insert(ORIGIN, origin_val);
    }
    headers.insert(
        USER_AGENT,
        HeaderValue::from_static(concat!("MALFUTURE-Desktop/", env!("CARGO_PKG_VERSION"))),
    );

    let mut req_builder = state.http.request(method, url).headers(headers);
    if let Some(body) = request.body {
        req_builder = req_builder.body(body);
    }

    let resp = req_builder
        .send()
        .await
        .map_err(|e| format!("Network request failed: {e}"))?;

    let status = resp.status().as_u16();
    let mut resp_headers = HashMap::new();
    for (name, val) in resp.headers() {
        if let Ok(v) = val.to_str() {
            resp_headers.insert(name.as_str().to_ascii_lowercase(), v.to_string());
        }
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed reading response body: {e}"))?;
    if bytes.len() > MAX_PROXY_RESPONSE_BYTES {
        return Err("API proxy response body exceeds limit".to_string());
    }
    let body_base64 = BASE64.encode(&bytes);

    Ok(ApiProxyResponse {
        status,
        headers: resp_headers,
        body_base64,
    })
}

#[tauri::command]
async fn check_for_update(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<DesktopUpdateInfo>, String> {
    if !has_configured_updater_pubkey(&app) {
        return Ok(None);
    }
    let updater = app.updater().map_err(|e| format!("Updater unavailable: {e}"))?;
    let maybe_update = updater
        .check()
        .await
        .map_err(|e| format!("Update check failed: {e}"))?;

    let mut guard = state.pending_update.lock().await;
    match maybe_update {
        Some(update) => {
            let info = DesktopUpdateInfo {
                version: update.version.clone(),
                current_version: update.current_version.clone(),
                date: update.date.map(|d| d.to_string()),
                body: update.body.clone(),
            };
            *guard = Some(update);
            Ok(Some(info))
        }
        None => {
            *guard = None;
            Ok(None)
        }
    }
}

#[tauri::command]
async fn install_update(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
) -> Result<(), String> {
    if !has_configured_updater_pubkey(&app) {
        return Err("Updater signing public key is not configured".to_string());
    }

    let update = {
        let mut guard = state.pending_update.lock().await;
        guard.take()
    };

    let update = match update {
        Some(u) => u,
        None => {
            let updater = app.updater().map_err(|e| format!("Updater unavailable: {e}"))?;
            updater
                .check()
                .await
                .map_err(|e| format!("Update check failed: {e}"))?
                .ok_or_else(|| "No update available".to_string())?
        }
    };

    let downloaded = Arc::new(AtomicU64::new(0));
    let downloaded_for_chunk = Arc::clone(&downloaded);
    let win_for_chunk = window.clone();
    let win_for_done = window.clone();

    let result = update
        .download_and_install(
            move |chunk_length, content_length| {
                let next = downloaded_for_chunk.fetch_add(chunk_length as u64, Ordering::Relaxed)
                    + chunk_length as u64;
                let _ = win_for_chunk.emit(
                    UPDATE_PROGRESS_EVENT,
                    UpdateProgressPayload {
                        phase: "downloading",
                        downloaded: next,
                        total: content_length,
                    },
                );
            },
            move || {
                let total = downloaded.load(Ordering::Relaxed);
                let _ = win_for_done.emit(
                    UPDATE_PROGRESS_EVENT,
                    UpdateProgressPayload {
                        phase: "installing",
                        downloaded: total,
                        total: Some(total),
                    },
                );
            },
        )
        .await;

    if let Err(err) = result {
        return Err(format!("Update install failed: {err}"));
    }

    app.restart();
}

#[tauri::command]
fn toggle_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    let current = window.is_fullscreen().map_err(|e| e.to_string())?;
    let next = !current;
    window.set_fullscreen(next).map_err(|e| e.to_string())?;
    Ok(next)
}

#[tauri::command]
fn is_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    window.is_fullscreen().map_err(|e| e.to_string())
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = parse_external_url(&url)?;
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .build()
        .expect("failed to build HTTP client");

    let state = AppState {
        http,
        api_base: resolve_api_base(),
        pending_update: Mutex::new(None),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .setup(|app| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_fullscreen(true);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            api_proxy,
            check_for_update,
            install_update,
            toggle_fullscreen,
            is_fullscreen,
            open_external_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MALFUTURE desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowlists_expected_malfuture_api_paths() {
        let base = Url::parse(DEFAULT_API_BASE).unwrap();
        assert_eq!(
            resolve_allowed_api_url(&base, "/api/matchmake?pqc=1")
                .unwrap()
                .as_str(),
            "https://malfuture.com/api/matchmake?pqc=1"
        );
        assert_eq!(
            resolve_allowed_api_url(&base, "/api/signal")
                .unwrap()
                .as_str(),
            "https://malfuture.com/api/signal"
        );
        assert_eq!(
            resolve_allowed_api_url(&base, "/api/replays?id=abc123")
                .unwrap()
                .as_str(),
            "https://malfuture.com/api/replays?id=abc123"
        );
    }

    #[test]
    fn rejects_non_allowlisted_or_smuggled_paths() {
        let base = Url::parse(DEFAULT_API_BASE).unwrap();
        assert!(resolve_allowed_api_url(&base, "https://evil.example/api/signal").is_err());
        assert!(resolve_allowed_api_url(&base, "//evil.example/api/signal").is_err());
        assert!(resolve_allowed_api_url(&base, "/api/signal/../admin").is_err());
        assert!(resolve_allowed_api_url(&base, "/api/other").is_err());
        assert!(resolve_allowed_api_url(&base, "/api/signal/extra").is_err());
    }

    #[test]
    fn validates_external_url_schemes() {
        assert!(parse_external_url("https://github.com/ccheney/malfuture").is_ok());
        assert!(parse_external_url("file:///etc/passwd").is_err());
        assert!(parse_external_url("javascript:alert(1)").is_err());
    }
}
