//! WebView2 native ProcessFailed recovery on Windows.
//!
//! If the Edge WebView2 renderer process crashes unexpectedly, reloads the page
//! via native `ICoreWebView2::Reload()` (never JS `eval`, which cannot run in a
//! crashed renderer), guarded by a 10-second crash-loop window.

#[cfg(windows)]
pub fn attach_process_failed_recovery(
    window: &tauri::WebviewWindow,
    log: crate::config::RollingLog,
) {
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2, ICoreWebView2ProcessFailedEventArgs,
    };
    use webview2_com::ProcessFailedEventHandler;

    let last_crash: Arc<Mutex<Option<Instant>>> = Arc::new(Mutex::new(None));
    let win_handle = window.clone();
    let attach_log = log.clone();

    if let Err(err) = window.with_webview(move |webview| unsafe {
        let controller = webview.controller();
        let Ok(core) = controller.CoreWebView2() else {
            attach_log.write_line("WebView2 ProcessFailed hook skipped: CoreWebView2 unavailable");
            return;
        };
        let log_clone = attach_log.clone();
        let last_crash_clone = last_crash.clone();
        let win_clone = win_handle.clone();

        let handler = ProcessFailedEventHandler::create(Box::new(
            move |sender: Option<ICoreWebView2>,
                  args: Option<ICoreWebView2ProcessFailedEventArgs>| {
                let kind = args
                    .and_then(|a| {
                        let mut k = Default::default();
                        a.ProcessFailedKind(&mut k).ok().map(|_| k.0)
                    })
                    .unwrap_or(-1);
                log_clone.write_line(&format!("WebView2 ProcessFailed (kind={kind})"));

                let should_reload = {
                    let mut guard = last_crash_clone.lock().unwrap();
                    let now = Instant::now();
                    let recent = guard
                        .map(|prev| now.duration_since(prev) < Duration::from_secs(10))
                        .unwrap_or(false);
                    *guard = Some(now);
                    !recent
                };

                if should_reload {
                    let reloaded = sender
                        .as_ref()
                        .map(|webview2| webview2.Reload().is_ok())
                        .unwrap_or(false);
                    if !reloaded {
                        if let Err(err) = win_clone.reload() {
                            log_clone.write_line(&format!("WebView2 reload fallback failed: {err}"));
                        }
                    }
                }
                Ok(())
            },
        ));
        let mut token = 0i64;
        if let Err(err) = core.add_ProcessFailed(&handler, &mut token) {
            attach_log.write_line(&format!("WebView2 add_ProcessFailed failed: {err}"));
        }
    }) {
        log.write_line(&format!("WebView2 with_webview failed: {err}"));
    }
}

#[cfg(not(windows))]
pub fn attach_process_failed_recovery(
    _window: &tauri::WebviewWindow,
    _log: crate::config::RollingLog,
) {
}
