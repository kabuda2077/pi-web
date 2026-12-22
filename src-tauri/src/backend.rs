//! Node.js 22 sidecar supervisor for pi-web.

use crate::config::{prepare_route_cache, AppPaths, RollingLog, HOST};
use crate::job_object::ProcessJob;
use crate::loopback::{find_port, http_get, http_get_json};
use serde::Serialize;
use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const FIRST_PAGE_TIMEOUT: Duration = Duration::from_secs(90);
const FIRST_PAGE_ATTEMPT: Duration = Duration::from_secs(15);
const FIRST_PAGE_RETRY: Duration = Duration::from_millis(200);
const STATUS_TIMEOUT: Duration = Duration::from_secs(5);
const RECENT_LINES_CAP: usize = 60;
const FAILURE_LOG_LINES: usize = 25;
const MAX_RESTARTS: usize = 3;
const RESTART_WINDOW: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ServerPhase {
    Starting,
    Restarting,
    Ready,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActivityState {
    Idle,
    Busy,
    Unknown,
}

#[derive(Debug, Clone, Serialize)]
pub struct BackendStatus {
    pub phase: ServerPhase,
    pub origin: Option<String>,
    pub log: String,
}

struct Inner {
    phase: ServerPhase,
    port: Option<u16>,
    origin: Option<String>,
    child: Option<Child>,
    job: Option<ProcessJob>,
    recent_lines: VecDeque<String>,
    failure_log: String,
    recent_exits: Vec<Instant>,
    stopping: bool,
}

#[derive(Clone)]
pub struct Backend {
    paths: AppPaths,
    desktop_log: RollingLog,
    server_log: RollingLog,
    inner: Arc<Mutex<Inner>>,
    quitting: Arc<AtomicBool>,
}

impl Backend {
    pub fn new(paths: AppPaths, desktop_log: RollingLog) -> Self {
        let server_log = RollingLog::new(paths.logs_dir.join("server.log"));
        Self {
            paths,
            desktop_log,
            server_log,
            inner: Arc::new(Mutex::new(Inner {
                phase: ServerPhase::Starting,
                port: None,
                origin: None,
                child: None,
                job: None,
                recent_lines: VecDeque::with_capacity(RECENT_LINES_CAP),
                failure_log: String::new(),
                recent_exits: Vec::new(),
                stopping: false,
            })),
            quitting: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn paths(&self) -> &AppPaths {
        &self.paths
    }

    pub fn log(&self, line: &str) {
        self.desktop_log.write_line(line);
    }

    pub fn mark_quitting(&self) {
        self.quitting.store(true, Ordering::SeqCst);
    }

    pub fn clear_quitting(&self) {
        self.quitting.store(false, Ordering::SeqCst);
    }

    pub fn is_quitting(&self) -> bool {
        self.quitting.load(Ordering::SeqCst)
    }

    pub fn status(&self) -> BackendStatus {
        let guard = self.inner.lock().unwrap();
        BackendStatus {
            phase: guard.phase,
            origin: guard.origin.clone(),
            log: if guard.phase == ServerPhase::Failed {
                guard.failure_log.clone()
            } else {
                String::new()
            },
        }
    }

    pub fn origin(&self) -> Option<String> {
        self.inner.lock().unwrap().origin.clone()
    }

    /// Starts the Node sidecar and waits until it serves its first full HTTP response.
    pub fn start(&self, on_change: Arc<dyn Fn(BackendStatus) + Send + Sync>) {
        let backend = self.clone();
        std::thread::spawn(move || {
            backend.start_sync(on_change);
        });
    }

    fn start_sync(&self, on_change: Arc<dyn Fn(BackendStatus) + Send + Sync>) {
        if self.is_quitting() {
            return;
        }
        if self.paths.packaged {
            if let Err(err) = prepare_route_cache(&self.paths.server_dir) {
                self.log(&format!("route-cache preparation warning: {err}"));
            }
        }

        let previous_port = self.inner.lock().unwrap().port;
        let preferred = self.paths.preferred_port();
        let Some(port) = find_port(HOST, previous_port, preferred) else {
            self.fail("No free loopback port available", &on_change);
            return;
        };
        if preferred != 0 && port != preferred {
            self.log(&format!(
                "preferred port {preferred} is busy; using {port} (browser storage is scoped per port)"
            ));
        }
        let origin = format!("http://{HOST}:{port}");

        let job = match ProcessJob::new() {
            Ok(j) => j,
            Err(err) => {
                self.fail(&format!("Could not create Win32 Job Object: {err}"), &on_change);
                return;
            }
        };

        let mut cmd = Command::new(&self.paths.node_path);
        cmd.current_dir(&self.paths.server_dir)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        if self.paths.packaged {
            cmd.arg(&self.paths.launcher_path)
                .arg("--port")
                .arg(port.to_string())
                .arg("--hostname")
                .arg(HOST)
                .env("PI_DESKTOP_SERVER_DIR", &self.paths.server_dir);
            if let Some(node_dir) = self.paths.node_path.parent() {
                let current_path = std::env::var_os("PATH").unwrap_or_default();
                let mut paths = std::env::split_paths(&current_path).collect::<Vec<_>>();
                paths.push(node_dir.to_path_buf());
                if let Ok(joined) = std::env::join_paths(paths) {
                    cmd.env("PATH", joined);
                }
            }
        } else {
            cmd.arg(&self.paths.launcher_path)
                .arg("--port")
                .arg(port.to_string())
                .arg("--hostname")
                .arg(HOST)
                .arg("--no-open");
        }
        cmd.env("PI_DESKTOP_DATA_DIR", &self.paths.data_dir);

        if self.is_quitting() {
            return;
        }
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(err) => {
                self.fail(
                    &format!("Could not spawn Node ({}): {err}", self.paths.node_path.display()),
                    &on_change,
                );
                return;
            }
        };

        if let Err(err) = job.assign(&child) {
            let _ = child.kill();
            self.fail(&format!("Could not bind server to Job Object: {err}"), &on_change);
            return;
        }

        let pid = child.id();
        self.log(&format!("spawned pi-web server (pid {pid}) on {origin}"));

        if let Some(stdout) = child.stdout.take() {
            self.spawn_line_reader(stdout);
        }
        if let Some(stderr) = child.stderr.take() {
            self.spawn_line_reader(stderr);
        }

        {
            let mut guard = self.inner.lock().unwrap();
            guard.port = Some(port);
            guard.origin = Some(origin.clone());
            guard.recent_lines.clear();
            guard.stopping = false;
            guard.child = Some(child);
            guard.job = Some(job);
        }

        let started_at = Instant::now();
        let deadline = started_at + FIRST_PAGE_TIMEOUT;
        let mut ready = false;
        while Instant::now() < deadline {
            if self.is_quitting() {
                self.stop();
                return;
            }
            if self.child_exited() {
                self.fail("Server process exited before answering", &on_change);
                return;
            }
            if matches!(http_get(HOST, port, "/", FIRST_PAGE_ATTEMPT), Ok((200..=399, _))) {
                ready = true;
                break;
            }
            std::thread::sleep(FIRST_PAGE_RETRY);
        }

        if !ready {
            self.stop();
            self.fail("Server did not answer in time", &on_change);
            return;
        }

        let elapsed = started_at.elapsed().as_millis();
        self.log(&format!("server ready at {origin} after {elapsed} ms"));
        let status = {
            let mut guard = self.inner.lock().unwrap();
            guard.phase = ServerPhase::Ready;
            BackendStatus {
                phase: guard.phase,
                origin: guard.origin.clone(),
                log: String::new(),
            }
        };
        on_change(status);

        // Supervise unexpected exits until stop() or quit.
        self.spawn_exit_watcher(pid, on_change);
    }

    fn spawn_line_reader<R: std::io::Read + Send + 'static>(&self, reader: R) {
        let server_log = self.server_log.clone();
        let inner = self.inner.clone();
        std::thread::spawn(move || {
            let buf = BufReader::new(reader);
            for line in buf.lines().map_while(Result::ok) {
                let cleaned = strip_ansi(&line);
                let trimmed = cleaned.trim_end();
                if trimmed.is_empty() {
                    continue;
                }
                server_log.write_line(trimmed);
                if let Ok(mut guard) = inner.lock() {
                    if guard.recent_lines.len() >= RECENT_LINES_CAP {
                        guard.recent_lines.pop_front();
                    }
                    guard.recent_lines.push_back(trimmed.to_string());
                }
            }
        });
    }

    fn child_exited(&self) -> bool {
        let mut guard = self.inner.lock().unwrap();
        let Some(child) = guard.child.as_mut() else {
            return true;
        };
        matches!(child.try_wait(), Ok(Some(_)))
    }

    fn spawn_exit_watcher(&self, watched_pid: u32, on_change: Arc<dyn Fn(BackendStatus) + Send + Sync>) {
        let backend = self.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_millis(500));
            if backend.is_quitting() {
                return;
            }
            let exited = {
                let mut guard = backend.inner.lock().unwrap();
                if guard.stopping {
                    return;
                }
                match guard.child.as_mut() {
                    Some(child) if child.id() == watched_pid => match child.try_wait() {
                        Ok(Some(status)) => {
                            guard.child = None;
                            Some(status)
                        }
                        Ok(None) => None,
                        Err(_) => {
                            guard.child = None;
                            return;
                        }
                    },
                    _ => return,
                }
            };

            if let Some(exit_status) = exited {
                backend.log(&format!("server exited unexpectedly ({exit_status})"));
                let should_restart = {
                    let mut guard = backend.inner.lock().unwrap();
                    let now = Instant::now();
                    guard.recent_exits.retain(|at| now.duration_since(*at) < RESTART_WINDOW);
                    guard.recent_exits.push(now);
                    if guard.recent_exits.len() > MAX_RESTARTS {
                        guard.phase = ServerPhase::Failed;
                        guard.failure_log = recent_tail(&guard.recent_lines);
                        false
                    } else {
                        guard.phase = ServerPhase::Restarting;
                        true
                    }
                };
                on_change(backend.status());
                if should_restart {
                    backend.start_sync(on_change);
                }
                return;
            }
        });
    }

    fn fail(&self, message: &str, on_change: &Arc<dyn Fn(BackendStatus) + Send + Sync>) {
        self.log(&format!("server failed: {message}"));
        let status = {
            let mut guard = self.inner.lock().unwrap();
            guard.phase = ServerPhase::Failed;
            let tail = recent_tail(&guard.recent_lines);
            guard.failure_log = if tail.is_empty() {
                message.to_string()
            } else {
                format!("{message}\n{tail}")
            };
            BackendStatus {
                phase: guard.phase,
                origin: guard.origin.clone(),
                log: guard.failure_log.clone(),
            }
        };
        on_change(status);
    }

    pub fn restart(&self, on_change: Arc<dyn Fn(BackendStatus) + Send + Sync>) {
        if self.is_quitting() {
            return;
        }
        {
            let mut guard = self.inner.lock().unwrap();
            if guard.phase == ServerPhase::Starting || guard.phase == ServerPhase::Restarting {
                return;
            }
            guard.phase = if guard.phase == ServerPhase::Failed {
                ServerPhase::Starting
            } else {
                ServerPhase::Restarting
            };
            guard.recent_exits.clear();
        }
        on_change(self.status());
        self.stop();
        if self.is_quitting() {
            return;
        }
        self.start(on_change);
    }

    pub fn stop(&self) {
        let mut guard = self.inner.lock().unwrap();
        guard.stopping = true;
        if let Some(job) = guard.job.take() {
            job.terminate();
        }
        if let Some(mut child) = guard.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    /// Checks whether any agent run, awaiting-input prompt, subagent, or terminal
    /// is active. Returns `Unknown` if the server is Ready but status cannot be read.
    pub fn activity_state(&self) -> ActivityState {
        let Some(port) = self.ready_port() else {
            return ActivityState::Idle;
        };
        let Ok(running) = http_get_json(HOST, port, "/api/agent/running", STATUS_TIMEOUT) else {
            return ActivityState::Unknown;
        };
        for key in [
            "runningSessionIds",
            "awaitingInputSessionIds",
            "subagentsActiveSessionIds",
        ] {
            match running.get(key).and_then(|v| v.as_array()) {
                Some(arr) if !arr.is_empty() => return ActivityState::Busy,
                None => return ActivityState::Unknown,
                _ => {}
            }
        }
        let Ok(debug) = http_get_json(HOST, port, "/api/agent/debug", STATUS_TIMEOUT) else {
            return ActivityState::Unknown;
        };
        match debug.pointer("/server/terminals/count").and_then(|v| v.as_u64()) {
            Some(0) => ActivityState::Idle,
            Some(_) => ActivityState::Busy,
            None => ActivityState::Unknown,
        }
    }

    /// True if a hidden WebView must remain loaded (running/awaiting tasks or open terminals).
    /// Conservative: returns `true` if status cannot be read or server is not ready.
    pub fn page_still_needed(&self) -> bool {
        if self.ready_port().is_none() {
            return true;
        }
        self.activity_state() != ActivityState::Idle
    }

    fn ready_port(&self) -> Option<u16> {
        let guard = self.inner.lock().unwrap();
        if guard.phase == ServerPhase::Ready {
            guard.port
        } else {
            None
        }
    }
}

fn recent_tail(lines: &VecDeque<String>) -> String {
    let skip = lines.len().saturating_sub(FAILURE_LOG_LINES);
    lines.iter().skip(skip).cloned().collect::<Vec<_>>().join("\n")
}

fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' && chars.peek() == Some(&'[') {
            chars.next();
            for ch in chars.by_ref() {
                if ch.is_ascii_alphabetic() {
                    break;
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_ansi_escape_sequences() {
        assert_eq!(strip_ansi("\x1b[32mReady\x1b[0m in 120ms"), "Ready in 120ms");
    }

    #[test]
    fn quitting_flag_can_be_cleared_for_recovery() {
        let dir = std::env::temp_dir().join(format!("pi-desktop-quit-{}", std::process::id()));
        let paths = AppPaths {
            packaged: false,
            node_path: std::path::PathBuf::from("node"),
            server_dir: dir.clone(),
            launcher_path: dir.join("launcher.js"),
            data_dir: dir.clone(),
            logs_dir: dir.join("logs"),
        };
        let log = RollingLog::new(paths.logs_dir.join("desktop.log"));
        let backend = Backend::new(paths, log);
        assert!(!backend.is_quitting());
        backend.mark_quitting();
        assert!(backend.is_quitting());
        backend.clear_quitting();
        assert!(!backend.is_quitting());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
