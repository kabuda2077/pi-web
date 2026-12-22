//! Desktop auto-updater commands backed by `tauri-plugin-updater`.
//!
//! - Reuses pi-web's global `httpProxy` (`~/.pi/agent/settings.json`) when set.
//! - Emits throttled download/install progress events to the main window.
//! - Returns `{ available: false }` cleanly when updater plugin config is absent.

use crate::tray::{confirm_interruption, InterruptAction};
use crate::window::MAIN_WINDOW_LABEL;
use crate::AppServices;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, Url};
use tauri_plugin_updater::UpdaterExt;

const PROGRESS_EMIT_STEP_BYTES: u64 = 128 * 1024;
static INSTALL_IN_FLIGHT: AtomicBool = AtomicBool::new(false);

struct InstallGuard;

impl InstallGuard {
    fn try_acquire() -> Option<Self> {
        INSTALL_IN_FLIGHT
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| Self)
    }
}

impl Drop for InstallGuard {
    fn drop(&mut self) {
        INSTALL_IN_FLIGHT.store(false, Ordering::SeqCst);
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub available: bool,
    pub current_version: String,
    pub version: Option<String>,
    pub body: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressPayload {
    pub phase: &'static str,
    pub version: String,
    pub downloaded: u64,
    pub total: Option<u64>,
}

fn pi_agent_settings_path() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("PI_CODING_AGENT_DIR") {
        if !dir.is_empty() {
            return Some(PathBuf::from(dir).join("settings.json"));
        }
    }
    let home = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .filter(|v| !v.is_empty())?;
    Some(PathBuf::from(home).join(".pi").join("agent").join("settings.json"))
}

fn parse_http_proxy_from_settings(raw: &str) -> Option<Url> {
    let stripped = raw.strip_prefix('\u{feff}').unwrap_or(raw).trim();
    if stripped.is_empty() {
        return None;
    }
    let value: serde_json::Value = serde_json::from_str(stripped).ok()?;
    let proxy_str = value.get("httpProxy")?.as_str()?.trim();
    if proxy_str.is_empty() {
        return None;
    }
    let url = Url::parse(proxy_str).ok()?;
    match url.scheme() {
        "http" | "https" => Some(url),
        _ => None,
    }
}

fn resolve_http_proxy() -> Option<Url> {
    let path = pi_agent_settings_path()?;
    let raw = std::fs::read_to_string(path).ok()?;
    parse_http_proxy_from_settings(&raw)
}

fn emit_update_progress(app: &AppHandle, payload: &UpdateProgressPayload) {
    let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    let _ = win.emit("pi-desktop:update-progress", payload);
    if let Ok(json) = serde_json::to_string(payload) {
        let _ = win.eval(format!(
            "window.dispatchEvent(new CustomEvent('pi-desktop:update-progress', {{ detail: {json} }}))"
        ));
    }
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> Result<UpdateCheckResult, String> {
    let current_version = app.package_info().version.to_string();
    if !app.config().plugins.0.contains_key("updater") {
        return Ok(UpdateCheckResult {
            available: false,
            current_version,
            version: None,
            body: None,
        });
    }
    let mut builder = app.updater_builder();
    if let Some(proxy) = resolve_http_proxy() {
        builder = builder.proxy(proxy);
    }
    let updater = builder.build().map_err(|e| e.to_string())?;
    match updater.check().await {
        Ok(Some(update)) => Ok(UpdateCheckResult {
            available: true,
            current_version,
            version: Some(update.version.trim_start_matches('v').to_string()),
            body: update.body.clone(),
        }),
        Ok(None) => Ok(UpdateCheckResult {
            available: false,
            current_version,
            version: None,
            body: None,
        }),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<bool, String> {
    if !app.config().plugins.0.contains_key("updater") {
        return Err("Updater is not configured in this build".into());
    }
    let Some(_install_guard) = InstallGuard::try_acquire() else {
        return Err("Update is already in progress".into());
    };

    let did_before_exit = Arc::new(AtomicBool::new(false));
    let did_before_exit_cb = Arc::clone(&did_before_exit);
    let app_for_exit = app.clone();
    let mut builder = app.updater_builder().on_before_exit(move || {
        did_before_exit_cb.store(true, Ordering::SeqCst);
        if let Some(services) = app_for_exit.try_state::<AppServices>() {
            services.backend.mark_quitting();
            services.backend.stop();
        }
        app_for_exit.cleanup_before_exit();
    });
    if let Some(proxy) = resolve_http_proxy() {
        builder = builder.proxy(proxy);
    }
    let updater = builder.build().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Err("No update available".into());
    };
    let version = update.version.trim_start_matches('v').to_string();
    let downloaded = Arc::new(AtomicU64::new(0));
    let last_emitted = Arc::new(AtomicU64::new(0));
    let known_total = Arc::new(AtomicU64::new(0));

    emit_update_progress(
        &app,
        &UpdateProgressPayload {
            phase: "downloading",
            version: version.clone(),
            downloaded: 0,
            total: None,
        },
    );

    let app_chunk = app.clone();
    let version_chunk = version.clone();
    let downloaded_chunk = Arc::clone(&downloaded);
    let last_emitted_chunk = Arc::clone(&last_emitted);
    let total_chunk = Arc::clone(&known_total);

    let app_finish = app.clone();
    let version_finish = version.clone();
    let downloaded_finish = Arc::clone(&downloaded);
    let total_finish = Arc::clone(&known_total);

    // Download and verify minisign signature before interrupting the running app.
    let bytes = update
        .download(
            move |chunk_len, content_length| {
                let next = downloaded_chunk.fetch_add(chunk_len as u64, Ordering::Relaxed)
                    + chunk_len as u64;
                if let Some(total) = content_length {
                    total_chunk.store(total, Ordering::Relaxed);
                }
                let prev = last_emitted_chunk.load(Ordering::Relaxed);
                let total_val = total_chunk.load(Ordering::Relaxed);
                let total_opt = if total_val > 0 {
                    Some(total_val)
                } else {
                    content_length
                };
                let at_end = total_opt.is_some_and(|t| next >= t);
                if prev == 0 || at_end || next.saturating_sub(prev) >= PROGRESS_EMIT_STEP_BYTES {
                    last_emitted_chunk.store(next, Ordering::Relaxed);
                    emit_update_progress(
                        &app_chunk,
                        &UpdateProgressPayload {
                            phase: "downloading",
                            version: version_chunk.clone(),
                            downloaded: next,
                            total: total_opt,
                        },
                    );
                }
            },
            move || {
                let done = downloaded_finish.load(Ordering::Relaxed);
                let total_val = total_finish.load(Ordering::Relaxed);
                emit_update_progress(
                    &app_finish,
                    &UpdateProgressPayload {
                        phase: "installing",
                        version: version_finish.clone(),
                        downloaded: done,
                        total: if total_val > 0 {
                            Some(total_val)
                        } else {
                            Some(done)
                        },
                    },
                );
            },
        )
        .await
        .map_err(|e| e.to_string())?;

    // Check active tasks, terminals, and unsaved edits right before launching installer.
    let app_confirm = app.clone();
    let confirmed = tauri::async_runtime::spawn_blocking(move || {
        let Some(services) = app_confirm.try_state::<AppServices>() else {
            return true;
        };
        let activity = services.backend.activity_state();
        let has_unsaved = services.windows.has_unsaved_changes(&app_confirm);
        confirm_interruption(InterruptAction::Update, activity, has_unsaved)
    })
    .await
    .map_err(|e| e.to_string())?;

    if !confirmed {
        return Ok(false);
    }

    let install_result = tauri::async_runtime::spawn_blocking(move || update.install(&bytes))
        .await
        .map_err(|e| e.to_string())?;

    if let Err(err) = install_result {
        let msg = err.to_string();
        if did_before_exit.load(Ordering::SeqCst) {
            if let Some(services) = app.try_state::<AppServices>() {
                services
                    .backend
                    .log(&format!("installer launch failed after stop ({msg}); recovering backend"));
                services.backend.clear_quitting();
                let app_recover = app.clone();
                let windows = services.windows.clone();
                services.backend.restart(Arc::new(move |status| {
                    windows.handle_backend_status(&app_recover, status);
                }));
            }
        }
        return Err(msg);
    }

    // Non-Windows fallback (on Windows, install() runs on_before_exit and exits).
    if let Some(services) = app.try_state::<AppServices>() {
        services.backend.mark_quitting();
        services.backend.stop();
    }
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::parse_http_proxy_from_settings;

    #[test]
    fn parses_http_proxy_with_optional_bom_and_rejects_invalid_schemes() {
        assert_eq!(
            parse_http_proxy_from_settings("\u{feff}{\"httpProxy\":\"http://127.0.0.1:7890\"}")
                .map(|u| u.to_string()),
            Some("http://127.0.0.1:7890/".to_string())
        );
        assert_eq!(
            parse_http_proxy_from_settings("{\"httpProxy\":\"socks5://127.0.0.1:1080\"}"),
            None
        );
        assert_eq!(parse_http_proxy_from_settings("{}"), None);
        assert_eq!(parse_http_proxy_from_settings("not json"), None);
    }
}
