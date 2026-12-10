//! System tray icon, localized menu, and native Windows confirmation dialogs.

use crate::backend::Backend;
use crate::security::open_folder;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;

pub struct TrayStrings {
    pub show: &'static str,
    pub restart: &'static str,
    pub logs: &'static str,
    pub quit: &'static str,
    pub interrupt_title: &'static str,
    pub interrupt_quit: &'static str,
    pub interrupt_restart: &'static str,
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
            interrupt_quit: "现在退出会中断正在运行的任务，确定要退出吗？",
            interrupt_restart: "现在重启服务会中断正在运行的任务，确定要重启吗？",
        }
    } else {
        TrayStrings {
            show: "Open Pi Desktop",
            restart: "Restart Server",
            logs: "Open Logs Folder",
            quit: "Quit",
            interrupt_title: "Tasks are still running",
            interrupt_quit: "Quitting now will interrupt active tasks. Quit anyway?",
            interrupt_restart: "Restarting the server will interrupt active tasks. Restart anyway?",
        }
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

    let on_show = std::sync::Arc::new(on_show);
    let on_show_click = on_show.clone();
    let backend_menu = backend.clone();

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("Pi Desktop")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "show" => on_show(app),
            "restart" => {
                let t = localized_strings();
                if backend_menu.tasks_running()
                    && !confirm_warning(t.interrupt_title, t.interrupt_restart)
                {
                    return;
                }
                on_restart(app);
            }
            "logs" => {
                let _ = open_folder(&backend_menu.paths().logs_dir);
            }
            "quit" => {
                let t = localized_strings();
                if backend_menu.tasks_running()
                    && !confirm_warning(t.interrupt_title, t.interrupt_quit)
                {
                    return;
                }
                backend_menu.mark_quitting();
                backend_menu.stop();
                app.exit(0);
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
