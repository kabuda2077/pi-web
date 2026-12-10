//! WebView2 native ProcessFailed recovery on Windows.
//!
//! If the Edge WebView2 renderer process crashes unexpectedly, reloads the page
//! automatically once (with a 10-second crash-loop guard so a persistent crash
//! does not spin forever).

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

    let _ = window.with_webview(move |webview| unsafe {
        let controller = webview.controller();
        let Ok(core) = controller.CoreWebView2() else {
            return;
        };
        let log_clone = log.clone();
        let last_crash_clone = last_crash.clone();
        let win_clone = win_handle.clone();

        let handler = ProcessFailedEventHandler::create(Box::new(
            move |_sender: Option<ICoreWebView2>,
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
                    let _ = win_clone.eval("window.location.reload()");
                }
                Ok(())
            },
        ));
        let mut token = 0i64;
        let _ = core.add_ProcessFailed(&handler, &mut token);
    });
}

#[cfg(not(windows))]
pub fn attach_process_failed_recovery(
    _window: &tauri::WebviewWindow,
    _log: crate::config::RollingLog,
) {
}
