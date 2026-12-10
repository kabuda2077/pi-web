//! Desktop auto-updater commands backed by `tauri-plugin-updater`.
//!
//! Returns `{ available: false }` cleanly when running locally without a signed
//! updater endpoint/pubkey configured (e.g. unsigned dev builds or offline).

use serde::Serialize;
use tauri::AppHandle;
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
            version: Some(update.version.clone()),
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
    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Err("No update available".into());
    };
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    app.restart();
}
