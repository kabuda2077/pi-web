//! System tray icon, localized menu, and native Windows confirmation dialogs.

use crate::backend::{ActivityState, Backend};
use crate::security::open_folder;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;

struct ActionLockGuard(Arc<AtomicBool>);

impl Drop for ActionLockGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

fn try_acquire_action_lock(flag: &Arc<AtomicBool>) -> Option<ActionLockGuard> {
    flag.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .ok()
        .map(|_| ActionLockGuard(flag.clone()))
}

pub enum InterruptAction {
    Quit,
    Restart,
    Update,
}

pub struct TrayStrings {
    pub show: &'static str,
    pub restart: &'static str,
    pub logs: &'static str,
    pub quit: &'static str,
    pub interrupt_title: &'static str,
    pub interrupt_quit: &'static str,
    pub interrupt_restart: &'static str,
    pub interrupt_update: &'static str,
    pub unknown_title: &'static str,
    pub unknown_quit: &'static str,
    pub unknown_restart: &'static str,
    pub unknown_update: &'static str,
    pub unsaved_title: &'static str,
    pub unsaved_quit: &'static str,
    pub unsaved_restart: &'static str,
    pub unsaved_update: &'static str,
}

pub fn localized_strings() -> TrayStrings {
    let is_zh = std::env::var("LANG")
        .or_else(|_| std::env::var("LC_ALL"))
        .map(|v| v.to_ascii_lowercase().starts_with("zh"))
        .unwrap_or_else(|_| is_windows_zh());

    if is_zh {
        TrayStrings {
            show: "打开 Pi Desktop",
            restart: "重启后台服务",
            logs: "打开日志文件夹",
            quit: "退出",
            interrupt_title: "仍有任务正在运行",
            interrupt_quit: "现在退出会中断正在运行的任务或终端，确定要退出吗？",
            interrupt_restart: "现在重启服务会中断正在运行的任务或终端，确定要重启吗？",
            interrupt_update: "现在安装更新并重启会中断正在运行的任务或终端，确定要继续吗？",
            unknown_title: "无法确认后台任务状态",
            unknown_quit: "暂时无法确认后台是否仍有运行中的任务或终端，确定要退出吗？",
            unknown_restart: "暂时无法确认后台是否仍有运行中的任务或终端，确定要重启服务吗？",
            unknown_update: "暂时无法确认后台是否仍有运行中的任务或终端，确定要安装更新并重启吗？",
            unsaved_title: "有未保存的文件编辑",
            unsaved_quit: "当前页面有未保存的文件编辑，退出会丢失这些更改，确定要退出吗？",
            unsaved_restart: "当前页面有未保存的文件编辑，重启服务会丢失这些更改，确定要重启吗？",
            unsaved_update: "当前页面有未保存的文件编辑，安装更新并重启会丢失这些更改，确定要继续吗？",
        }
    } else {
        TrayStrings {
            show: "Open Pi Desktop",
            restart: "Restart Server",
            logs: "Open Logs Folder",
            quit: "Quit",
            interrupt_title: "Tasks are still running",
            interrupt_quit: "Quitting now will interrupt active tasks or terminals. Quit anyway?",
            interrupt_restart: "Restarting the server will interrupt active tasks or terminals. Restart anyway?",
            interrupt_update: "Installing the update now will interrupt active tasks or terminals. Continue anyway?",
            unknown_title: "Could not verify background activity",
            unknown_quit: "Unable to confirm whether background tasks or terminals are still running. Quit anyway?",
            unknown_restart: "Unable to confirm whether background tasks or terminals are still running. Restart anyway?",
            unknown_update: "Unable to confirm whether background tasks or terminals are still running. Install and restart anyway?",
            unsaved_title: "Unsaved file edits",
            unsaved_quit: "The window has unsaved file edits that will be lost. Quit anyway?",
            unsaved_restart: "The window has unsaved file edits that will be lost. Restart anyway?",
            unsaved_update: "The window has unsaved file edits that will be lost. Install and restart anyway?",
        }
    }
}

/// Unified confirmation check for tray Quit, tray Restart, and in-app Update.
pub fn confirm_interruption(
    action: InterruptAction,
    activity: ActivityState,
    has_unsaved: bool,
) -> bool {
    let t = localized_strings();
    match activity {
        ActivityState::Busy => {
            let msg = match action {
                InterruptAction::Quit => t.interrupt_quit,
                InterruptAction::Restart => t.interrupt_restart,
                InterruptAction::Update => t.interrupt_update,
            };
            confirm_warning(t.interrupt_title, msg)
        }
        ActivityState::Unknown => {
            let msg = match action {
                InterruptAction::Quit => t.unknown_quit,
                InterruptAction::Restart => t.unknown_restart,
                InterruptAction::Update => t.unknown_update,
            };
            confirm_warning(t.unknown_title, msg)
        }
        ActivityState::Idle if has_unsaved => {
            let msg = match action {
                InterruptAction::Quit => t.unsaved_quit,
                InterruptAction::Restart => t.unsaved_restart,
                InterruptAction::Update => t.unsaved_update,
            };
            confirm_warning(t.unsaved_title, msg)
        }
        ActivityState::Idle => true,
    }
}

#[cfg(windows)]
fn is_windows_zh() -> bool {
    // Primary language ID 0x04 is Chinese (zh-Hans / zh-Hant).
    unsafe {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetUserDefaultUILanguage() -> u16;
        }
        (GetUserDefaultUILanguage() & 0x03FF) == 0x0004
    }
}

#[cfg(not(windows))]
fn is_windows_zh() -> bool {
    false
}

#[cfg(windows)]
pub fn confirm_warning(title: &str, message: &str) -> bool {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::null_mut;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONWARNING, MB_SETFOREGROUND, MB_YESNO,
    };

    let wide = |s: &str| -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    };
    let w_title = wide(title);
    let w_msg = wide(message);
    let choice = unsafe {
        MessageBoxW(
            null_mut(),
            w_msg.as_ptr(),
            w_title.as_ptr(),
            MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2 | MB_SETFOREGROUND,
        )
    };
    choice == IDYES
}

#[cfg(not(windows))]
pub fn confirm_warning(_title: &str, _message: &str) -> bool {
    true
}

pub fn build_tray(
    app: &AppHandle,
    backend: Backend,
    has_unsaved: impl Fn(&AppHandle) -> bool + Send + Sync + 'static,
    on_show: impl Fn(&AppHandle) + Send + Sync + 'static,
    on_restart: impl Fn(&AppHandle) + Send + Sync + 'static,
) -> tauri::Result<()> {
    let t = localized_strings();
    let show_item = MenuItem::with_id(app, "show", t.show, true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let restart_item = MenuItem::with_id(app, "restart", t.restart, true, None::<&str>)?;
    let logs_item = MenuItem::with_id(app, "logs", t.logs, true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", t.quit, true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[&show_item, &sep1, &restart_item, &logs_item, &sep2, &quit_item],
    )?;

    let has_unsaved = Arc::new(has_unsaved);
    let on_show = Arc::new(on_show);
    let on_show_click = on_show.clone();
    let on_restart = Arc::new(on_restart);
    let backend_menu = backend.clone();
    let action_in_flight = Arc::new(AtomicBool::new(false));

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("Pi Desktop")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "show" => on_show(app),
            "restart" => {
                let Some(guard) = try_acquire_action_lock(&action_in_flight) else {
                    return;
                };
                let app_handle = app.clone();
                let backend_bg = backend_menu.clone();
                let restart_cb = on_restart.clone();
                let check_unsaved = has_unsaved.clone();
                std::thread::spawn(move || {
                    let _guard = guard;
                    if backend_bg.is_quitting() {
                        return;
                    }
                    let confirmed = confirm_interruption(
                        InterruptAction::Restart,
                        backend_bg.activity_state(),
                        check_unsaved(&app_handle),
                    );
                    if confirmed && !backend_bg.is_quitting() {
                        restart_cb(&app_handle);
                    }
                });
            }
            "logs" => {
                let _ = open_folder(&backend_menu.paths().logs_dir);
            }
            "quit" => {
                let Some(guard) = try_acquire_action_lock(&action_in_flight) else {
                    return;
                };
                let app_handle = app.clone();
                let backend_bg = backend_menu.clone();
                let check_unsaved = has_unsaved.clone();
                std::thread::spawn(move || {
                    let _guard = guard;
                    if backend_bg.is_quitting() {
                        return;
                    }
                    let confirmed = confirm_interruption(
                        InterruptAction::Quit,
                        backend_bg.activity_state(),
                        check_unsaved(&app_handle),
                    );
                    if !confirmed {
                        return;
                    }
                    backend_bg.mark_quitting();
                    backend_bg.stop();
                    app_handle.exit(0);
                });
            }
            _ => {}
        })
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                on_show_click(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}
