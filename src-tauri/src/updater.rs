//! Desktop auto-updater commands backed by `tauri-plugin-updater`.
//!
//! Returns `{ available: false }` cleanly when running locally without a signed
//! updater endpoint/pubkey configured (e.g. unsigned dev builds or offline).

use crate::AppServices;
use serde::Serialize;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub available: bool,
    pub version: Option<String>,
    pub body: Option<String>,
}

#[tauri::command]
pub async fn check_for_update(app: AppHandle) -> UpdateCheckResult {
    if !app.config().plugins.0.contains_key("updater") {
        return UpdateCheckResult {
            available: false,
            version: None,
            body: None,
        };
    }
    let Ok(updater) = app.updater() else {
        return UpdateCheckResult {
            available: false,
            version: None,
            body: None,
        };
    };
    match updater.check().await {
        Ok(Some(update)) => UpdateCheckResult {
            available: true,
            version: Some(update.version.trim_start_matches('v').to_string()),
            body: update.body.clone(),
        },
        _ => UpdateCheckResult {
            available: false,
            version: None,
            body: None,
        },
    }
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    if !app.config().plugins.0.contains_key("updater") {
        return Err("Updater is not configured in this build".into());
    }
    let app_for_exit = app.clone();
    let updater = app
        .updater_builder()
        .on_before_exit(move || {
            if let Some(services) = app_for_exit.try_state::<AppServices>() {
                services.backend.mark_quitting();
                services.backend.stop();
            }
            app_for_exit.cleanup_before_exit();
        })
        .build()
        .map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Err("No update available".into());
    };
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    // Non-Windows fallback (on Windows, download_and_install runs on_before_exit and exits).
    if let Some(services) = app.try_state::<AppServices>() {
        services.backend.mark_quitting();
        services.backend.stop();
    }
    app.restart();
}
