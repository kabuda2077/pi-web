use tauri::Manager;

/// Phase 0 Tauri v2 shell entry point.
/// Phase 1 will attach: Node 22 sidecar + Win32 Job Object, system tray,
/// idle WebView reclamation, WebView2 ProcessFailed recovery, and local file actions.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to run Pi Desktop");
}
