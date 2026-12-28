use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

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

mod fullscreen;
mod graphics;
#[cfg_attr(not(windows), allow(dead_code))]
mod leftovers;
mod pqc;
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
mod rpm;
mod small_update;

const DEFAULT_API_BASE: &str = "https://malfuture.com";
const ALLOWED_API_PATHS: &[&str] = &["/api/matchmake", "/api/signal", "/api/replays"];
const ALLOWED_REQUEST_HEADERS: &[&str] = &[
    "accept",
    "accept-language",
    "content-type",
    "x-malfuture-pqc",
    "x-malfuture-signal",
];
const MAX_PROXY_REQUEST_BYTES: usize = 8 * 1024 * 1024;
const MAX_PROXY_RESPONSE_BYTES: usize = 8 * 1024 * 1024;
const UPDATE_PROGRESS_EVENT: &str = "malfuture://update-progress";
/// A fast download arrives in tens of thousands of parts. The window cannot keep up with an
/// event for each, and shows whole percents only.
const UPDATE_PROGRESS_INTERVAL: Duration = Duration::from_millis(100);
const WINDOW_REFOCUS_EVENT: &str = "malfuture://window-refocus";

struct AppState {
    http: reqwest::Client,
    api_base: Url,
    pending_update: Mutex<Option<Update>>,
    pqc: pqc::PqcState,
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

fn normalize_desktop_locale(raw: &str) -> Option<&'static str> {
    let mut cleaned = raw.trim();
    if cleaned.is_empty() {
        return None;
    }
    if let Some(idx) = cleaned.find('.') {
        cleaned = &cleaned[..idx];
    }
    if let Some(idx) = cleaned.find('@') {
        cleaned = &cleaned[..idx];
    }
    let lower = cleaned.replace('_', "-").to_ascii_lowercase();
    if lower.is_empty() || lower == "c" || lower == "posix" {
        return None;
    }
    let primary = lower.split('-').next().unwrap_or("");
    match primary {
        "zh" => Some("zh-CN"),
        "ru" => Some("ru"),
        "de" => Some("de"),
        "es" => Some("es"),
        "ko" => Some("ko"),
        "ja" => Some("ja"),
        "uk" => Some("uk"),
        "en" => Some("en"),
        _ => None,
    }
}

fn localized_window_title(locale: &str) -> &'static str {
    match locale {
        "zh-CN" => "MALFUTURE — 赛博朋克即时战略",
        "ru" => "MALFUTURE — Киберпанк RTS",
        "de" => "MALFUTURE — Cyberpunk-Echtzeitstrategie",
        "es" => "MALFUTURE — Estrategia Ciberpunk",
        "ko" => "MALFUTURE — 사이버펑크 실시간 전략",
        "ja" => "MALFUTURE — サイバーパンクRTS",
        "uk" => "MALFUTURE — Кіберпанк-стратегія",
        _ => "MALFUTURE — Cyberpunk Real-Time Strategy",
    }
}

#[cfg(target_os = "macos")]
fn detect_macos_apple_language() -> Option<String> {
    let out = std::process::Command::new("defaults")
        .args(["read", "-g", "AppleLanguages"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    for line in stdout.lines() {
        let trimmed = line.trim().trim_matches(|c| c == '"' || c == ',' || c == '(' || c == ')');
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    None
}

#[cfg(target_os = "windows")]
fn detect_windows_user_locale() -> Option<String> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetUserDefaultLocaleName(lpLocaleName: *mut u16, cchLocaleName: i32) -> i32;
    }
    let mut buf = [0u16; 85];
    let len = unsafe { GetUserDefaultLocaleName(buf.as_mut_ptr(), buf.len() as i32) };
    if len > 1 {
        return String::from_utf16(&buf[..(len as usize - 1)]).ok();
    }
    None
}

fn detect_system_locale_raw() -> String {
    if let Ok(explicit) = std::env::var("MALFUTURE_LANG") {
        let trimmed = explicit.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    if let Some(bundled) = option_env!("MALFUTURE_BUNDLE_LOCALE") {
        let trimmed = bundled.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    #[cfg(target_os = "macos")]
    if let Some(mac_lang) = detect_macos_apple_language() {
        return mac_lang;
    }
    #[cfg(target_os = "windows")]
    if let Some(win_lang) = detect_windows_user_locale() {
        return win_lang;
    }
    for var in ["LC_ALL", "LC_MESSAGES", "LANGUAGE", "LANG"] {
        if let Ok(val) = std::env::var(var) {
            let first = val.split(':').next().unwrap_or("").trim();
            if !first.is_empty() && !first.eq_ignore_ascii_case("c") && !first.eq_ignore_ascii_case("posix") {
                return first.to_string();
            }
        }
    }
    "en".to_string()
}

fn detect_system_locale() -> &'static str {
    let raw = detect_system_locale_raw();
    normalize_desktop_locale(&raw).unwrap_or("en")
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

    if !headers.contains_key(reqwest::header::ACCEPT_LANGUAGE) {
        let sys_locale = detect_system_locale();
        if let Ok(lang_val) = HeaderValue::from_str(sys_locale) {
            headers.insert(reqwest::header::ACCEPT_LANGUAGE, lang_val);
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

/// Whether to report progress now: at the start, at the end, and now and then in between.
fn progress_due(last: &mut Option<Instant>, now: Instant, complete: bool) -> bool {
    let due =
        complete || last.is_none_or(|last| now.duration_since(last) >= UPDATE_PROGRESS_INTERVAL);
    if due {
        *last = Some(now);
    }
    due
}

/// Progress callbacks for one download, counted from zero.
fn report_progress(window: &WebviewWindow) -> (impl FnMut(usize, Option<u64>), impl FnOnce()) {
    let downloaded = Arc::new(AtomicU64::new(0));
    let downloaded_for_chunk = Arc::clone(&downloaded);
    let win_for_chunk = window.clone();
    let win_for_done = window.clone();
    let mut last = None;
    (
        move |chunk_length: usize, content_length: Option<u64>| {
            let next = downloaded_for_chunk.fetch_add(chunk_length as u64, Ordering::Relaxed)
                + chunk_length as u64;
            if !progress_due(&mut last, Instant::now(), content_length == Some(next)) {
                return;
            }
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

    let (on_chunk, on_finish) = report_progress(&window);
    match small_update::install(&app, &update, on_chunk, on_finish).await {
        Ok(()) => app.restart(),
        Err(small_update::Failure::Stop(err)) => {
            return Err(format!("Update install failed: {err}"))
        }
        Err(small_update::Failure::UseFullPackage(err)) => {
            eprintln!("Small update not used, downloading the full package: {err}")
        }
    }

    let (on_chunk, on_finish) = report_progress(&window);
    update
        .download(on_chunk, on_finish)
        .await
        .and_then(|package| small_update::install_package(&update, &package))
        .map_err(|err| format!("Update install failed: {err}"))?;

    app.restart();
}

#[tauri::command]
fn toggle_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    let next = !fullscreen::is_on(&window).map_err(|e| e.to_string())?;
    fullscreen::set(&window, next).map_err(|e| e.to_string())?;
    Ok(next)
}

#[tauri::command]
fn is_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    fullscreen::is_on(&window).map_err(|e| e.to_string())
}

#[tauri::command]
fn camera_housing(window: WebviewWindow) -> Option<fullscreen::Housing> {
    fullscreen::housing(&window)
}

#[tauri::command]
fn get_system_locale() -> String {
    detect_system_locale_raw()
}

#[tauri::command]
fn set_window_title(window: WebviewWindow, title: String) -> Result<(), String> {
    let clean = title.trim();
    if clean.is_empty() || clean.len() > 160 {
        return Err("Invalid window title".to_string());
    }
    window.set_title(clean).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = parse_external_url(&url)?;
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn pqc_capabilities() -> pqc::PqcCapabilitiesWire {
    pqc::capabilities()
}

#[tauri::command]
fn pqc_dsa_verify(args: pqc::PqcDsaVerifyArgs) -> Result<bool, String> {
    pqc::verify_dsa_signature(&args.alg, &args.public_key, &args.message_text, &args.signature)
}

#[tauri::command]
fn pqc_seal_request(
    state: State<'_, AppState>,
    args: pqc::PqcSealRequestArgs,
) -> Result<pqc::PqcSealRequestResult, String> {
    pqc::seal_request(&state.pqc, args)
}

#[tauri::command]
fn pqc_open_response(
    state: State<'_, AppState>,
    args: pqc::PqcOpenResponseArgs,
) -> Result<String, String> {
    pqc::open_response(&state.pqc, args)
}

#[tauri::command]
fn pqc_generate_dsa_keypair(
    state: State<'_, AppState>,
    alg: String,
) -> Result<pqc::PqcGeneratedKeyPairWire, String> {
    pqc::generate_dsa_keypair(&state.pqc, &alg)
}

#[tauri::command]
fn pqc_dsa_sign(
    state: State<'_, AppState>,
    args: pqc::PqcDsaSignArgs,
) -> Result<String, String> {
    pqc::sign_dsa(&state.pqc, args)
}

#[tauri::command]
fn pqc_generate_kem_keypair(
    state: State<'_, AppState>,
    alg: String,
) -> Result<pqc::PqcGeneratedKeyPairWire, String> {
    pqc::generate_kem_keypair(&state.pqc, &alg)
}

#[tauri::command]
fn pqc_kem_encapsulate(
    args: pqc::PqcKemEncapsulateArgs,
) -> Result<pqc::PqcKemEncapsulateResult, String> {
    pqc::kem_encapsulate(args)
}

#[tauri::command]
fn pqc_kem_decapsulate(
    state: State<'_, AppState>,
    args: pqc::PqcKemDecapsulateArgs,
) -> Result<String, String> {
    pqc::kem_decapsulate(&state.pqc, args)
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
        pqc: pqc::PqcState::new(),
    };

    let mut context = tauri::generate_context!();
    graphics::prefer_fast_chip(context.config_mut());
    #[cfg(target_os = "macos")]
    fullscreen::own_the_start(context.config_mut());

    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(fullscreen::menu).on_menu_event(|app, event| {
        if event.id() == fullscreen::MENU_ITEM {
            if let Some(win) = app.get_webview_window("main") {
                let _ = toggle_fullscreen(win);
            }
        }
    });
    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .setup(|app| {
            graphics::open_windows(app)?;
            #[cfg(windows)]
            {
                let game = app.package_info();
                leftovers::remove_in_background(game.name.clone(), game.version.clone());
            }
            if let Some(win) = app.get_webview_window("main") {
                let locale = detect_system_locale();
                let _ = win.set_title(localized_window_title(locale));
                if !fullscreen::is_on(&win).unwrap_or(false) {
                    let _ = fullscreen::set(&win, true);
                }
                let _ = win.set_focus();
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Focused(true) => {
                let _ = window.set_cursor_visible(true);
                let _ = window.emit(WINDOW_REFOCUS_EVENT, "focused");
            }
            tauri::WindowEvent::Focused(false) => {
                let _ = window.emit(WINDOW_REFOCUS_EVENT, "blurred");
            }
            tauri::WindowEvent::Resized(_)
            | tauri::WindowEvent::Moved(_)
            | tauri::WindowEvent::ScaleFactorChanged { .. } => {
                #[cfg(target_os = "macos")]
                if let Some(win) = window.get_webview_window(window.label()) {
                    let _ = fullscreen::refit(&win);
                }
                let _ = window.emit(WINDOW_REFOCUS_EVENT, "resized");
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            api_proxy,
            check_for_update,
            install_update,
            toggle_fullscreen,
            is_fullscreen,
            camera_housing,
            get_system_locale,
            set_window_title,
            open_external_url,
            quit_app,
            pqc_capabilities,
            pqc_dsa_verify,
            pqc_seal_request,
            pqc_open_response,
            pqc_generate_dsa_keypair,
            pqc_dsa_sign,
            pqc_generate_kem_keypair,
            pqc_kem_encapsulate,
            pqc_kem_decapsulate,
        ])
        .run(context)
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
    fn a_fast_download_reports_now_and_then_and_always_its_end() {
        let start = Instant::now();
        let mut last = None;
        let mut reports = Vec::new();
        for ms in 0..=1_000 {
            if progress_due(&mut last, start + Duration::from_millis(ms), ms == 1_000 - 7) {
                reports.push(ms);
            }
        }
        assert_eq!(reports, [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 993]);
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

    #[test]
    fn normalizes_desktop_system_locales_and_titles() {
        assert_eq!(normalize_desktop_locale("ko-KR"), Some("ko"));
        assert_eq!(normalize_desktop_locale("ko_KR.UTF-8"), Some("ko"));
        assert_eq!(normalize_desktop_locale("zh-Hans-CN"), Some("zh-CN"));
        assert_eq!(normalize_desktop_locale("zh_TW.UTF-8"), Some("zh-CN"));
        assert_eq!(normalize_desktop_locale("ru_RU.UTF-8"), Some("ru"));
        assert_eq!(normalize_desktop_locale("de-AT@euro"), Some("de"));
        assert_eq!(normalize_desktop_locale("es-419"), Some("es"));
        assert_eq!(normalize_desktop_locale("ja-JP"), Some("ja"));
        assert_eq!(normalize_desktop_locale("uk-UA"), Some("uk"));
        assert_eq!(normalize_desktop_locale("uk_UA.UTF-8"), Some("uk"));
        assert_eq!(normalize_desktop_locale("C.UTF-8"), None);
        assert_eq!(normalize_desktop_locale("fr-FR"), None);
        assert!(localized_window_title("ko").contains("사이버펑크"));
        assert!(localized_window_title("ja").contains("サイバーパンク"));
        assert!(localized_window_title("zh-CN").contains("赛博朋克"));
        assert!(localized_window_title("ru").contains("Киберпанк"));
        assert!(localized_window_title("uk").contains("Кіберпанк"));
    }
}
