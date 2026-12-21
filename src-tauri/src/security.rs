//! Security boundaries for URLs and local filesystem actions.
//!
//! Chat output comes from LLMs, so:
//! - External navigation is restricted to `http:`, `https:`, and `mailto:`.
//! - Local file reveal only accepts drive-letter paths (`C:\...`) and strictly
//!   refuses UNC / extended-UNC paths (`\\host\share\...`) to prevent Windows
//!   from initiating outbound NTLM/SMB authentication.

use std::path::{Path, PathBuf};
use url::Url;

const MAX_PATH_LEN: usize = 4096;

pub fn is_app_url(raw: &str, origin: Option<&str>) -> bool {
    let Some(expected_origin) = origin else {
        return false;
    };
    let Ok(parsed) = Url::parse(raw) else {
        return false;
    };
    parsed.origin().ascii_serialization() == expected_origin
}

pub fn allowed_external_url(raw: &str) -> Option<String> {
    let parsed = Url::parse(raw).ok()?;
    match parsed.scheme() {
        "http" | "https" | "mailto" => Some(parsed.to_string()),
        _ => None,
    }
}

pub fn restorable_path(raw: &str, origin: Option<&str>) -> Option<String> {
    if !is_app_url(raw, origin) {
        return None;
    }
    let parsed = Url::parse(raw).ok()?;
    let p = parsed.path();
    if p == "/login" || p == "/api" || p.starts_with("/api/") {
        return None;
    }
    let mut out = p.to_string();
    if let Some(q) = parsed.query() {
        out.push('?');
        out.push_str(q);
    }
    if let Some(f) = parsed.fragment() {
        out.push('#');
        out.push_str(f);
    }
    Some(out)
}

/// Validates and normalizes a Windows drive-letter path, rejecting UNC paths.
pub fn validate_local_file_path(raw: &str) -> Option<PathBuf> {
    if raw.is_empty() || raw.len() > MAX_PATH_LEN || raw.contains('\0') {
        return None;
    }
    let bytes = raw.as_bytes();
    if bytes.len() < 3
        || !bytes[0].is_ascii_alphabetic()
        || bytes[1] != b':'
        || (bytes[2] != b'\\' && bytes[2] != b'/')
    {
        return None;
    }

    // Normalize slashes and collapse `.` / `..` segments cleanly without hitting disk.
    let drive = format!("{}:\\", (bytes[0] as char).to_ascii_uppercase());
    let mut segments: Vec<&str> = Vec::new();
    for part in raw[3..].split(['\\', '/']) {
        match part {
            "" | "." => {}
            ".." => {
                segments.pop();
            }
            other => segments.push(other),
        }
    }
    let mut normalized = drive;
    normalized.push_str(&segments.join("\\"));
    Some(PathBuf::from(normalized))
}

#[derive(Debug, PartialEq, Eq)]
pub enum RevealTarget {
    SelectFile(PathBuf),
    OpenFolder(PathBuf),
}

pub fn resolve_reveal_target(path: &Path) -> Option<RevealTarget> {
    if path.exists() {
        return Some(RevealTarget::SelectFile(path.to_path_buf()));
    }
    let parent = path.parent()?;
    if parent != path && parent.exists() {
        return Some(RevealTarget::OpenFolder(parent.to_path_buf()));
    }
    None
}

/// Truncates a string to at most `max_chars` Unicode scalar values without ever
/// slicing inside a multi-byte UTF-8 sequence.
pub fn truncate_for_log(input: &str, max_chars: usize) -> &str {
    match input.char_indices().nth(max_chars) {
        Some((idx, _)) => &input[..idx],
        None => input,
    }
}

pub fn reveal_in_explorer(raw: &str) -> bool {
    let Some(valid) = validate_local_file_path(raw) else {
        return false;
    };
    let Some(target) = resolve_reveal_target(&valid) else {
        return false;
    };
    match target {
        RevealTarget::SelectFile(file) => std::process::Command::new("explorer.exe")
            .arg("/select,")
            .arg(&file)
            .spawn()
            .is_ok(),
        RevealTarget::OpenFolder(dir) => open_folder(&dir),
    }
}

pub fn open_folder(dir: &Path) -> bool {
    std::process::Command::new("explorer.exe")
        .arg(dir)
        .spawn()
        .is_ok()
}

/// Opens a validated `http:`, `https:`, or `mailto:` URL in the OS default handler.
#[cfg(windows)]
pub fn open_external(raw: &str) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let safe = allowed_external_url(raw)
        .ok_or_else(|| format!("blocked external URL scheme: {}", truncate_for_log(raw, 120)))?;
    let wide = |s: &str| -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    };
    let verb = wide("open");
    let target = wide(&safe);
    let result = unsafe {
        ShellExecuteW(
            null_mut(),
            verb.as_ptr(),
            target.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    if (result as isize) <= 32 {
        return Err(format!("ShellExecuteW failed with code {}", result as isize));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn open_external(raw: &str) -> Result<(), String> {
    allowed_external_url(raw).ok_or_else(|| "blocked external URL".to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn external_url_allowlist_blocks_dangerous_schemes() {
        assert_eq!(
            allowed_external_url("https://example.com/docs").as_deref(),
            Some("https://example.com/docs")
        );
        assert_eq!(
            allowed_external_url("mailto:a@b.com").as_deref(),
            Some("mailto:a@b.com")
        );
        assert!(allowed_external_url("file:///C:/Windows/System32/calc.exe").is_none());
        assert!(allowed_external_url("javascript:alert(1)").is_none());
        assert!(allowed_external_url("ms-msdt:/id").is_none());
    }

    #[test]
    fn local_file_path_blocks_unc_and_normalizes_drive_paths() {
        assert!(validate_local_file_path(r"\\evil-server\share\a.txt").is_none());
        assert!(validate_local_file_path("//evil-server/share/a.txt").is_none());
        assert!(validate_local_file_path(r"\\?\UNC\evil\share\a.txt").is_none());
        assert!(validate_local_file_path("/etc/passwd").is_none());
        assert!(validate_local_file_path("relative/path.txt").is_none());
        assert!(validate_local_file_path("C:\\a\0b.txt").is_none());

        assert_eq!(
            validate_local_file_path("d:/Project/Pi-Desktop/sub/../README.md"),
            Some(PathBuf::from(r"D:\Project\Pi-Desktop\README.md"))
        );
        assert_eq!(
            validate_local_file_path("c:\\"),
            Some(PathBuf::from(r"C:\"))
        );
    }

    #[test]
    fn restorable_path_filters_api_and_login() {
        let origin = Some("http://127.0.0.1:30171");
        assert_eq!(
            restorable_path("http://127.0.0.1:30171/?session=abc#top", origin).as_deref(),
            Some("/?session=abc#top")
        );
        assert!(restorable_path("http://127.0.0.1:30171/login", origin).is_none());
        assert!(restorable_path("http://127.0.0.1:30171/api/sessions", origin).is_none());
        assert!(restorable_path("https://example.com/", origin).is_none());
    }

    #[test]
    fn truncate_for_log_handles_multibyte_utf8_safely() {
        let long_cjk = format!("D:\\项目\\{}", "测试路径文件夹".repeat(40));
        let truncated = truncate_for_log(&long_cjk, 20);
        assert_eq!(truncated.chars().count(), 20);
        assert!(long_cjk.starts_with(truncated));

        let with_emoji = "file:///C:/🎉🎊🎈/中文目录/file.txt";
        assert_eq!(truncate_for_log(with_emoji, 12).chars().count(), 12);
        assert_eq!(truncate_for_log("short", 100), "short");
    }
}
