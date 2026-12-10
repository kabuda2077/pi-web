use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const HOST: &str = "127.0.0.1";
pub const PROD_PORT: u16 = 30171;
pub const DEV_PORT: u16 = 30172;

pub const RELEASE_IDLE_AFTER: Duration = Duration::from_secs(120);
pub const RELEASE_IDLE_POLL: Duration = Duration::from_secs(20);
pub const RELEASE_BUSY_POLL: Duration = Duration::from_secs(30);

pub const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub packaged: bool,
    pub node_path: PathBuf,
    pub server_dir: PathBuf,
    pub launcher_path: PathBuf,
    pub data_dir: PathBuf,
    pub logs_dir: PathBuf,
}

impl AppPaths {
    pub fn resolve(resource_dir: Option<PathBuf>) -> Self {
        let data_dir = resolve_data_dir();
        let logs_dir = data_dir.join("logs");

        // Packaged layout: <resource_dir>/server/server.js + <resource_dir>/node/node.exe
        // Strip Windows \\?\ verbatim prefix via `dunce` so Node.js / Next.js / node-pty
        // receive ordinary drive-letter paths.
        if let Some(raw_res_dir) = resource_dir {
            let res_dir = dunce::simplified(&raw_res_dir).to_path_buf();
            let server_dir = res_dir.join("server");
            let node_path = res_dir.join("node").join("node.exe");
            let launcher_path = server_dir
                .join("scripts")
                .join("desktop")
                .join("server-launcher.mjs");
            if server_dir.join("server.js").exists() && node_path.exists() && launcher_path.exists() {
                return Self {
                    packaged: true,
                    node_path,
                    server_dir,
                    launcher_path,
                    data_dir,
                    logs_dir,
                };
            }
        }

        // Dev layout: running inside repository checkout
        let repo_dir = find_repo_root().unwrap_or_else(|| PathBuf::from("."));
        let launcher_path = repo_dir.join("bin").join("pi-web.js");
        Self {
            packaged: false,
            node_path: PathBuf::from("node"),
            server_dir: repo_dir,
            launcher_path,
            data_dir,
            logs_dir,
        }
    }

    pub fn preferred_port(&self) -> u16 {
        if let Ok(port_str) = std::env::var("PI_DESKTOP_PORT") {
            if let Ok(port) = port_str.parse::<u16>() {
                return port;
            }
        }
        if self.packaged { PROD_PORT } else { DEV_PORT }
    }
}

fn resolve_data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("PI_DESKTOP_DATA_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let suffix = if cfg!(debug_assertions) {
        "pi-desktop-dev"
    } else {
        "pi-desktop"
    };
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(suffix)
}

fn find_repo_root() -> Option<PathBuf> {
    let mut dir = std::env::current_dir().ok()?;
    for _ in 0..6 {
        if dir.join("package.json").exists() && dir.join("bin").join("pi-web.js").exists() {
            return Some(dir);
        }
        if !dir.pop() {
            break;
        }
    }
    None
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ThemeSnapshot {
    pub bg: String,
    pub dark: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ShellState {
    pub last_path: Option<String>,
    pub theme: Option<ThemeSnapshot>,
}

#[derive(Clone)]
pub struct StateStore {
    path: PathBuf,
    data: Arc<Mutex<ShellState>>,
}

impl StateStore {
    pub fn open(data_dir: &Path) -> Self {
        let path = data_dir.join("shell-state.json");
        let initial = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<ShellState>(&s).ok())
            .unwrap_or_default();
        Self {
            path,
            data: Arc::new(Mutex::new(initial)),
        }
    }

    pub fn snapshot(&self) -> ShellState {
        self.data.lock().map(|g| g.clone()).unwrap_or_default()
    }

    pub fn set_last_path(&self, path: String) {
        if let Ok(mut guard) = self.data.lock() {
            if guard.last_path.as_deref() == Some(&path) {
                return;
            }
            guard.last_path = Some(path);
            self.write_locked(&guard);
        }
    }

    pub fn set_theme(&self, theme: ThemeSnapshot) {
        if let Ok(mut guard) = self.data.lock() {
            guard.theme = Some(theme);
            self.write_locked(&guard);
        }
    }

    fn write_locked(&self, state: &ShellState) {
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let tmp = self.path.with_extension(format!("{}.tmp", std::process::id()));
        if let Ok(text) = serde_json::to_string_pretty(state) {
            if fs::write(&tmp, format!("{text}\n")).is_ok() {
                if fs::rename(&tmp, &self.path).is_err() {
                    let _ = fs::remove_file(&tmp);
                }
            }
        }
    }
}

#[derive(Clone)]
pub struct RollingLog {
    path: PathBuf,
    lock: Arc<Mutex<u64>>,
}

impl RollingLog {
    pub fn new(path: PathBuf) -> Self {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let initial_size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        Self {
            path,
            lock: Arc::new(Mutex::new(initial_size)),
        }
    }

    pub fn write_line(&self, line: &str) {
        let Ok(mut size) = self.lock.lock() else {
            return;
        };
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let entry = format!("[{ts}] {line}\n");
        if *size > MAX_LOG_BYTES {
            let rotated = PathBuf::from(format!("{}.1", self.path.display()));
            let _ = fs::remove_file(&rotated);
            let _ = fs::rename(&self.path, &rotated);
            *size = 0;
        }
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&self.path) {
            if file.write_all(entry.as_bytes()).is_ok() {
                *size += entry.len() as u64;
            }
        }
    }
}

/// Clears Next.js route-cache left by an earlier build after an in-place upgrade.
pub fn prepare_route_cache(server_dir: &Path) -> Result<(), String> {
    let next_dir = server_dir.join(".next");
    let build_id_path = next_dir.join("BUILD_ID");
    let build_id = fs::read_to_string(&build_id_path)
        .map_err(|e| format!("failed to read BUILD_ID: {e}"))?
        .trim()
        .to_string();
    let cache_dir = next_dir.join("server").join("route-cache");
    let stamp_path = cache_dir.join("pi-desktop-build-id");

    if let Ok(existing) = fs::read_to_string(&stamp_path) {
        if existing.trim() == build_id {
            return Ok(());
        }
    }
    let _ = fs::remove_dir_all(&cache_dir);
    fs::create_dir_all(&cache_dir).map_err(|e| format!("failed to create route-cache dir: {e}"))?;
    fs::write(&stamp_path, build_id).map_err(|e| format!("failed to write build-id stamp: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn route_cache_clears_when_build_id_changes() {
        let dir = std::env::temp_dir().join(format!("pi-desktop-rc-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let next_dir = dir.join(".next");
        let cache_dir = next_dir.join("server").join("route-cache");
        fs::create_dir_all(&cache_dir).unwrap();
        fs::write(next_dir.join("BUILD_ID"), "build-1\n").unwrap();
        fs::write(cache_dir.join("stale.rsc"), "old").unwrap();

        prepare_route_cache(&dir).unwrap();
        assert!(!cache_dir.join("stale.rsc").exists());
        assert_eq!(
            fs::read_to_string(cache_dir.join("pi-desktop-build-id")).unwrap(),
            "build-1"
        );

        // Same build ID preserves cache entries
        fs::write(cache_dir.join("fresh.rsc"), "keep").unwrap();
        prepare_route_cache(&dir).unwrap();
        assert!(cache_dir.join("fresh.rsc").exists());

        // New build ID wipes cache again
        fs::write(next_dir.join("BUILD_ID"), "build-2\n").unwrap();
        prepare_route_cache(&dir).unwrap();
        assert!(!cache_dir.join("fresh.rsc").exists());

        let _ = fs::remove_dir_all(&dir);
    }
}
