fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&[
                "get_loading_state",
                "loading_action",
                "focus_main_window",
                "reveal_file",
                "open_external_url",
                "get_window_state",
                "window_action",
                "start_dragging",
                "send_notification",
                "report_theme",
                "report_unload_guard",
                "check_for_update",
                "install_update",
            ]),
        ),
    )
    .expect("failed to run tauri-build");
}
