mod backend;
mod config;
mod job_object;
mod loopback;
mod security;
mod tray;
mod updater;
mod webview_recovery;
mod window;

use backend::{Backend, BackendStatus};
use config::{AppPaths, RollingLog, StateStore, ThemeSnapshot};
use serde::Serialize;
use std::sync::Arc;
use tauri::{AppHandle, Manager, RunEvent, State};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_window_state::StateFlags;
use window::{window_state_of, WindowController, WindowStatePayload, MAIN_WINDOW_LABEL};

pub(crate) struct AppServices {
    pub(crate) backend: Backend,
    pub(crate) windows: WindowController,
    store: StateStore,
}

#[derive(Serialize)]
struct LoadingStatePayload {
    status: BackendStatus,
    theme: Option<ThemeSnapshot>,
}

#[tauri::command]
fn get_loading_state(services: State<'_, AppServices>) -> LoadingStatePayload {
    LoadingStatePayload {
        status: services.backend.status(),
        theme: services.store.snapshot().theme,
    }
}

#[tauri::command]
fn loading_action(app: AppHandle, services: State<'_, AppServices>, action: String) {
    match action.as_str() {
        "retry" => {
            let app_clone = app.clone();
            let windows = services.windows.clone();
            services.backend.restart(Arc::new(move |status| {
                windows.handle_backend_status(&app_clone, status);
            }));
        }
        "logs" => {
            let _ = security::open_folder(&services.backend.paths().logs_dir);
        }
        "quit" => {
            services.backend.mark_quitting();
            services.backend.stop();
            app.exit(0);
        }
        _ => {}
    }
}

#[tauri::command]
fn focus_main_window(app: AppHandle, services: State<'_, AppServices>) {
    services.windows.show_main(&app);
}

#[tauri::command]
fn reveal_file(services: State<'_, AppServices>, file_path: String) -> bool {
    let ok = security::reveal_in_explorer(&file_path);
    if !ok {
        services.backend.log(&format!(
            "reveal_file refused or missing: {}",
            security::truncate_for_log(&file_path, 200)
        ));
    }
    ok
}

#[tauri::command]
fn open_external_url(services: State<'_, AppServices>, url: String) -> Result<(), String> {
    security::open_external(&url).inspect_err(|err| {
        services.backend.log(err);
    })
}

#[tauri::command]
fn get_window_state(app: AppHandle) -> Option<WindowStatePayload> {
    app.get_webview_window(MAIN_WINDOW_LABEL)
        .map(|win| window_state_of(&win))
}

#[tauri::command]
fn start_dragging(app: AppHandle) {
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = win.start_dragging();
    }
}

#[tauri::command]
fn window_action(app: AppHandle, action: String) {
    let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    match action.as_str() {
        "minimize" => {
            let _ = win.minimize();
        }
        "toggle-maximize" => {
            if win.is_maximized().unwrap_or(false) {
                let _ = win.unmaximize();
            } else {
                let _ = win.maximize();
            }
        }
        "close" => {
            let _ = win.close();
        }
        "toggle-fullscreen" => {
            let next = !win.is_fullscreen().unwrap_or(false);
            let _ = win.set_fullscreen(next);
        }
        _ => {}
    }
}

#[tauri::command]
fn send_notification(app: AppHandle, title: String, body: String, id: Option<i32>) {
    let mut builder = app.notification().builder().title(title);
    if let Some(notification_id) = id {
        builder = builder.id(notification_id);
    }
    if !body.is_empty() {
        builder = builder.body(body);
    }
    let _ = builder.show();
}

#[tauri::command]
fn report_unload_guard(services: State<'_, AppServices>, token: u64, dirty: bool) {
    services.windows.resolve_unload_guard(token, dirty);
}

#[tauri::command]
fn report_theme(services: State<'_, AppServices>, bg: String, dark: bool) {
    if bg.len() == 7 && bg.starts_with('#') && bg[1..].chars().all(|c| c.is_ascii_hexdigit()) {
        services.store.set_theme(ThemeSnapshot { bg, dark });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    if std::env::var("PI_DESKTOP_ALLOW_MULTI_INSTANCE").as_deref() != Ok("1") {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(services) = app.try_state::<AppServices>() {
                services.windows.show_main(app);
            }
        }));
    }
    // Exclude VISIBLE so destroying a window hidden in the tray never traps the
    // next launch invisible.
    let state_flags = StateFlags::all() - StateFlags::VISIBLE;
    let app = builder
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(state_flags).build())
        .invoke_handler(tauri::generate_handler![
            get_loading_state,
            loading_action,
            focus_main_window,
            reveal_file,
            open_external_url,
            get_window_state,
            window_action,
            start_dragging,
            send_notification,
            report_theme,
            report_unload_guard,
            updater::check_for_update,
            updater::install_update,
        ])
        .setup(|app| {
            // Only initialize the updater plugin when `plugins.updater` is configured
            // (signed release builds), so local/unsigned builds never fail at startup.
            if app.config().plugins.0.contains_key("updater") {
                if let Err(err) = app.handle().plugin(tauri_plugin_updater::Builder::new().build()) {
                    eprintln!("updater plugin disabled: {err}");
                }
            }
            let resource_dir = app.path().resource_dir().ok();
            let paths = AppPaths::resolve(resource_dir);
            let desktop_log = RollingLog::new(paths.logs_dir.join("desktop.log"));
            desktop_log.write_line(&format!(
                "starting Pi Desktop {} ({}, server={})",
                app.package_info().version,
                if paths.packaged { "packaged" } else { "dev" },
                paths.server_dir.display()
            ));

            let store = StateStore::open(&paths.data_dir);
            let backend = Backend::new(paths, desktop_log.clone());
            let windows = WindowController::new(backend.clone(), store.clone(), desktop_log);

            let app_handle = app.handle().clone();
            let app_for_notify = app.handle().clone();
            let windows_for_notify = windows.clone();
            let _ = app.notification().on_action(move |performed| {
                windows_for_notify.show_main(&app_for_notify);
                if let Some(id) = performed.notification().map(|n| n.id()) {
                    if let Some(win) = app_for_notify.get_webview_window(MAIN_WINDOW_LABEL) {
                        let _ = win.eval(format!(
                            "window.dispatchEvent(new CustomEvent('pi-desktop:notification-click', {{ detail: {{ id: {id} }} }}))"
                        ));
                    }
                }
            });

            let windows_for_unsaved = windows.clone();
            let windows_for_tray = windows.clone();
            let windows_for_restart = windows.clone();
            let backend_for_restart = backend.clone();
            tray::build_tray(
                app.handle(),
                backend.clone(),
                move |handle| windows_for_unsaved.has_unsaved_changes(handle),
                move |handle| windows_for_tray.show_main(handle),
                move |handle| {
                    let h = handle.clone();
                    let w = windows_for_restart.clone();
                    backend_for_restart.restart(Arc::new(move |status| {
                        w.handle_backend_status(&h, status);
                    }));
                },
            )?;

            windows.open_main(app.handle(), true)?;

            let windows_cb = windows.clone();
            backend.start(Arc::new(move |status| {
                windows_cb.handle_backend_status(&app_handle, status);
            }));

            app.manage(AppServices {
                backend,
                windows,
                store,
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build Pi Desktop");

    app.run(|app_handle, event| match event {
        RunEvent::ExitRequested { api, .. } => {
            // Destroying the last window after tray idle reclamation must keep the
            // tray process and Node sidecar alive; only explicit Quit/restart exits.
            let quitting = app_handle
                .try_state::<AppServices>()
                .is_some_and(|services| services.backend.is_quitting());
            if !quitting {
                api.prevent_exit();
            }
        }
        RunEvent::Exit => {
            if let Some(services) = app_handle.try_state::<AppServices>() {
                services.backend.mark_quitting();
                services.backend.stop();
            }
        }
        _ => {}
    });
}
