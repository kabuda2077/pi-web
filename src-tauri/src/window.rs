//! Main window lifecycle, WebView2 configuration, security policies,
//! and continuous idle reclamation when hidden in the tray.

use crate::backend::{Backend, BackendStatus, ServerPhase};
use crate::config::{
    RollingLog, StateStore, RELEASE_BUSY_POLL, RELEASE_IDLE_AFTER, RELEASE_IDLE_POLL,
};
use crate::security::{is_app_url, open_external, restorable_path};
use crate::webview_recovery::attach_process_failed_recovery;
use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Instant;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

pub const MAIN_WINDOW_LABEL: &str = "main";

/// Injected into every page loaded inside the desktop WebView before app scripts run.
/// - Marks `html[data-desktop-shell]` so `extensions/styles/desktop.css` can adapt UI cleanly.
/// - Exposes a typed `window.__PI_DESKTOP__` bridge backed by Tauri IPC.
/// - Hooks `window.focus()` so clicking a desktop notification raises the main window.
const INIT_SCRIPT: &str = r#"
(() => {
  const mark = () => {
    if (document.documentElement) {
      document.documentElement.setAttribute("data-desktop-shell", "tauri");
      document.documentElement.setAttribute("data-desktop-caption", "");
    }
  };
  mark();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mark, { once: true });
  }

  const invoke = (cmd, args = {}) => {
    const internals = window.__TAURI_INTERNALS__;
    if (!internals || typeof internals.invoke !== "function") {
      return Promise.reject(new Error("Tauri IPC unavailable"));
    }
    return internals.invoke(cmd, args);
  };

  window.__PI_DESKTOP__ = Object.freeze({
    version: 2,
    appVersion: "__PI_DESKTOP_APP_VERSION__",
    revealFile: (filePath) => invoke("reveal_file", { filePath: String(filePath ?? "") }),
    openExternal: (url) => invoke("open_external_url", { url: String(url ?? "") }),
    focusWindow: () => invoke("focus_main_window"),
    windowAction: (action) => invoke("window_action", { action: String(action ?? "") }),
    startDragging: () => invoke("start_dragging"),
    getWindowState: () => invoke("get_window_state"),
    onWindowState: (callback) => {
      const listener = (event) => {
        if (event && event.detail) callback(event.detail);
      };
      window.addEventListener("pi-desktop:window-state", listener);
      return () => window.removeEventListener("pi-desktop:window-state", listener);
    },
    getLoadingState: () => invoke("get_loading_state"),
    loadingAction: (action) => invoke("loading_action", { action: String(action ?? "") }),
    reportTheme: (bg, dark) => invoke("report_theme", { bg: String(bg ?? ""), dark: Boolean(dark) }),
    checkForUpdate: () => invoke("check_for_update"),
    installUpdate: () => invoke("install_update"),
    onUpdateProgress: (callback) => {
      const listener = (event) => {
        if (event && event.detail) callback(event.detail);
      };
      window.addEventListener("pi-desktop:update-progress", listener);
      return () => window.removeEventListener("pi-desktop:update-progress", listener);
    },
    sendNotification: (title, body) => invoke("send_notification", { title: String(title ?? ""), body: String(body ?? "") }),
  });

  if (location.protocol !== "tauri:" && location.hostname !== "tauri.localhost") {
    // Disable browser Service Workers so pi-web never tries broken SW push or offline caching.
    try { delete Navigator.prototype.serviceWorker; } catch {}

    // Route page Notification calls directly to native Windows Toast notifications.
    try {
      class DesktopNotification {
        static permission = "granted";
        static requestPermission() { return Promise.resolve("granted"); }
        constructor(title, options = {}) {
          this.onclick = null;
          invoke("send_notification", {
            title: String(title ?? "Pi Desktop"),
            body: String(options?.body ?? ""),
          }).catch(() => {});
        }
        close() {}
      }
      Object.defineProperty(window, "Notification", {
        value: DesktopNotification,
        configurable: true,
        writable: true,
      });
    } catch {}

    const nativeFocus = window.focus;
    window.focus = function desktopFocus(...args) {
      invoke("focus_main_window").catch(() => {});
      return nativeFocus.apply(this, args);
    };

    const syncTheme = () => {
      try {
        const root = document.documentElement;
        if (!root) return;
        let bg = getComputedStyle(root).getPropertyValue("--bg").trim();
        if (/^#[0-9a-f]{3}$/i.test(bg)) {
          bg = '#' + bg[1] + bg[1] + bg[2] + bg[2] + bg[3] + bg[3];
        }
        if (/^#[0-9a-f]{6}$/i.test(bg)) {
          invoke("report_theme", { bg, dark: root.classList.contains("dark") }).catch(() => {});
        }
      } catch {}
    };
    window.addEventListener("DOMContentLoaded", () => setTimeout(syncTheme, 300), { once: true });
    window.addEventListener("load", syncTheme, { once: true });
    window.addEventListener("blur", syncTheme);
  }
})();
"#;

#[derive(Debug, Clone, Serialize)]
pub struct WindowStatePayload {
    pub maximized: bool,
    pub fullscreen: bool,
}

#[derive(Clone)]
pub struct WindowController {
    backend: Backend,
    store: StateStore,
    log: RollingLog,
    /// Monotonic token incremented whenever a hidden-page watch is started or cancelled.
    release_gen: Arc<AtomicU64>,
}

impl WindowController {
    pub fn new(backend: Backend, store: StateStore, log: RollingLog) -> Self {
        Self {
            backend,
            store,
            log,
            release_gen: Arc::new(AtomicU64::new(0)),
        }
    }

    pub fn cancel_release(&self) {
        self.release_gen.fetch_add(1, Ordering::SeqCst);
    }

    pub fn show_main(&self, app: &AppHandle) {
        self.cancel_release();
        if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
            return;
        }
        if let Err(err) = self.open_main(app, true) {
            self.log.write_line(&format!("failed to open main window: {err}"));
        }
    }

    pub fn open_main(&self, app: &AppHandle, show_immediately: bool) -> tauri::Result<WebviewWindow> {
        self.cancel_release();
        let initial_url = self.desired_url();
        let backend_nav = self.backend.clone();
        let log_nav = self.log.clone();
        let store_nav = self.store.clone();
        let backend_new = self.backend.clone();
        let log_new = self.log.clone();

        let webview_dir = self.backend.paths().data_dir.join("webview");
        let _ = std::fs::create_dir_all(&webview_dir);

        let init_script = INIT_SCRIPT.replace("__PI_DESKTOP_APP_VERSION__", env!("CARGO_PKG_VERSION"));
        let builder = WebviewWindowBuilder::new(app, MAIN_WINDOW_LABEL, initial_url)
            .title("Pi Desktop")
            .data_directory(webview_dir)
            .inner_size(1280.0, 840.0)
            .min_inner_size(640.0, 480.0)
            .visible(show_immediately)
            .decorations(false)
            .resizable(true)
            .additional_browser_args("--ignore-connections-limit=127.0.0.1")
            .initialization_script(&init_script)
            .on_navigation(move |url| {
                let raw = url.as_str();
                if is_loading_url(url) {
                    return true;
                }
                let origin = backend_nav.origin();
                if is_app_url(raw, origin.as_deref()) {
                    if let Some(restorable) = restorable_path(raw, origin.as_deref()) {
                        store_nav.set_last_path(restorable);
                    }
                    return true;
                }
                if let Err(err) = open_external(raw) {
                    log_nav.write_line(&format!("blocked navigation: {err}"));
                }
                false
            })
            .on_new_window(move |url, _features| {
                let raw = url.as_str();
                let origin = backend_new.origin();
                if is_app_url(raw, origin.as_deref()) {
                    return NewWindowResponse::Allow;
                }
                if let Err(err) = open_external(raw) {
                    log_new.write_line(&format!("blocked popup: {err}"));
                }
                NewWindowResponse::Deny
            });

        let window = builder.build()?;
        attach_process_failed_recovery(&window, self.log.clone());

        let ctrl = self.clone();
        let app_handle = app.clone();
        let win_events = window.clone();
        window.on_window_event(move |event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if ctrl.backend.is_quitting() {
                    return;
                }
                api.prevent_close();
                ctrl.remember_current_url(&win_events);
                let _ = win_events.hide();
                ctrl.watch_hidden_page(&app_handle);
            }
            WindowEvent::Resized(_) => {
                emit_window_state(&win_events);
            }
            _ => {}
        });

        Ok(window)
    }

    pub fn handle_backend_status(&self, app: &AppHandle, status: BackendStatus) {
        let _ = app.emit("pi-desktop:loading-state", &status);
        let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
            return;
        };
        match status.phase {
            ServerPhase::Ready => {
                if let Some(target) = self.app_url() {
                    let _ = win.navigate(target);
                }
            }
            ServerPhase::Starting | ServerPhase::Restarting | ServerPhase::Failed => {
                if let Ok(current) = win.url() {
                    if !is_loading_url(&current) {
                        self.remember_current_url(&win);
                        if let Ok(loading) = Url::parse("http://tauri.localhost/index.html") {
                            let _ = win.navigate(loading);
                        }
                    }
                }
            }
        }
    }

    fn desired_url(&self) -> WebviewUrl {
        if self.backend.status().phase == ServerPhase::Ready {
            if let Some(url) = self.app_url() {
                return WebviewUrl::External(url);
            }
        }
        WebviewUrl::App("index.html".into())
    }

    fn app_url(&self) -> Option<Url> {
        let origin = self.backend.origin()?;
        let path = self
            .store
            .snapshot()
            .last_path
            .filter(|p| p.starts_with('/'))
            .unwrap_or_else(|| "/".to_string());
        Url::parse(&format!("{origin}{path}")).ok()
    }

    fn remember_current_url(&self, win: &WebviewWindow) {
        if let Ok(url) = win.url() {
            let origin = self.backend.origin();
            if let Some(path) = restorable_path(url.as_str(), origin.as_deref()) {
                self.store.set_last_path(path);
            }
        }
    }

    /// Watches a hidden main window and destroys its WebView after 2 minutes of
    /// continuous idle time (no running/awaiting tasks and no open terminals).
    ///
    /// Unlike a one-shot check, if tasks are running when the user closes to
    /// tray, this watcher resets its idle timer and keeps polling so memory and
    /// MCP server leases are still reclaimed 2 minutes after the task finishes.
    fn watch_hidden_page(&self, app: &AppHandle) {
        let gen = self.release_gen.fetch_add(1, Ordering::SeqCst) + 1;
        let ctrl = self.clone();
        let app_handle = app.clone();

        std::thread::spawn(move || {
            let mut idle_since: Option<Instant> = None;
            loop {
                if ctrl.release_gen.load(Ordering::SeqCst) != gen || ctrl.backend.is_quitting() {
                    return;
                }
                let Some(win) = app_handle.get_webview_window(MAIN_WINDOW_LABEL) else {
                    return;
                };
                if win.is_visible().unwrap_or(true) {
                    return;
                }

                if ctrl.backend.page_still_needed() {
                    idle_since = None;
                    std::thread::sleep(RELEASE_BUSY_POLL);
                    continue;
                }

                let started_idle = *idle_since.get_or_insert_with(Instant::now);
                if started_idle.elapsed() >= RELEASE_IDLE_AFTER {
                    // Re-check right before destroying so a tray click cannot race.
                    if ctrl.release_gen.load(Ordering::SeqCst) != gen || win.is_visible().unwrap_or(true) {
                        return;
                    }
                    ctrl.remember_current_url(&win);
                    ctrl.log.write_line("releasing idle hidden WebView after 2 minutes");
                    let _ = win.destroy();
                    return;
                }

                std::thread::sleep(RELEASE_IDLE_POLL);
            }
        });
    }
}

pub fn window_state_of(win: &WebviewWindow) -> WindowStatePayload {
    WindowStatePayload {
        maximized: win.is_maximized().unwrap_or(false),
        fullscreen: win.is_fullscreen().unwrap_or(false),
    }
}

fn emit_window_state(win: &WebviewWindow) {
    let state = window_state_of(win);
    let _ = win.emit("pi-desktop:window-state", &state);
    if let Ok(json) = serde_json::to_string(&state) {
        let _ = win.eval(format!(
            "window.dispatchEvent(new CustomEvent('pi-desktop:window-state', {{ detail: {json} }}))"
        ));
    }
}

fn is_loading_url(url: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}
