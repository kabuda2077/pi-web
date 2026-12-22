# Pi Desktop

[简体中文](../README.md) | English

Native **Windows desktop client** for [agegr/pi-web](https://github.com/agegr/pi-web), built with **Tauri v2** and WebView2. It installs out of the box with no local Node.js prerequisite and shares `~/.pi/agent/` seamlessly with the [pi](https://github.com/earendil-works/pi) CLI and `pi-web`.

![Pi Desktop main workspace and TurnNavigator](./desktop/workspace-overview.png)

## What Pi Desktop Adds Over `pi-web`

### 1. Integrated Desktop Workspace & TurnNavigator

As shown above, the desktop shell refines high-frequency workflows without breaking `pi-web` familiarity:

- **Unified single sidebar (Chats + Projects)**: adds a dedicated **Chats** section above your project tree for quick, repo-independent conversations. Each new quick chat gets its own isolated subfolder while reusing native pin, rename, archive, and context-menu flows.
- **Frameless native window**: fuses Minimize, Maximize/Restore, and Close controls into the 36px top bar with native window dragging, double-click maximize, and `F11` fullscreen support.
- **Left-gutter TurnNavigator**: replaces the right-side minimap with a turn track on the left gutter. Long conversations (> 8 turns) collapse cleanly by day; hover to preview turn summaries and timestamps or click to jump directly.

### 2. Global Tasks View

![Global Tasks overlay](./desktop/tasks-view.png)

Click the Tasks icon in the sidebar header to view conversations across all projects and quick chats grouped by **Waiting for answer**, **Running**, and **Recent**. An indicator dot in the header reflects live activity, and `Esc` returns immediately to your workspace.

### 3. Native File Integration & Security Boundaries

![File viewer Reveal in Explorer and chat file-link context menu](./desktop/file-actions.png)

- **Show in Explorer**: adds a **Show in Explorer** action to the file viewer toolbar and a themed desktop right-click menu on local file links in chat (`Open`, `Show in Explorer`, `Copy path`, `Copy selection`).
- **Strict local boundaries**: external navigation only allows `http:`, `https:`, and `mailto:`; file reveal accepts only local drive-letter paths and rejects UNC paths (`\\host\share`) to prevent outbound Windows SMB/NTLM authentication.

### 4. Wide 2-Column Settings & Signed In-App Updates

![Wide 2-column Settings, Chat folder, and App & Updates](./desktop/settings-general.png)

- **Pure-CSS 2-column Settings › General**: uses horizontal desktop space cleanly and adds a configurable root folder for quick chats.
- **Signed in-app updater**: powered by `tauri-plugin-updater` and GitHub Releases manifests (`latest.json`), featuring a snoozeable sidebar update banner (7-day snooze with Undo), manual checks in Settings, download progress, signature verification, automatic restart, and proxy forwarding from `~/.pi/agent/settings.json` (`httpProxy`).

### 5. Bulk Model Import & Metadata Auto-Fill

![Provider detail default import context window controls](./desktop/models-import.png)

Inside **Settings › Models**, custom providers support a **Default context window for imported models** with one-click **Apply to all**, and batch model imports automatically enrich context windows and pricing from `models.dev`.

### 6. Native Windows Runtime Reliability

- **Zero-dependency installer**: bundles the Next.js standalone server and a pinned Node.js 22 LTS runtime (including `npm` / `npx` for pi plugin installs) into a single current-user Windows NSIS installer (~52 MiB).
- **Win32 Job Object supervision**: assigns the Node sidecar, Next.js server, PTY terminals, and MCP child processes to a `KILL_ON_JOB_CLOSE` Job Object so no orphan processes survive crashes or Task Manager termination.
- **System tray & idle memory reclamation**: closing the window minimizes to the tray; exiting or restarting checks for active tasks/terminals before confirming; hiding to the tray for 2 continuous idle minutes releases the hidden WebView2 process and restores your last route on reopen.
- **Native notifications & crash recovery**: bridges Web `Notification` calls to Windows native Toast notifications (clicking focuses the main window), enforces single-instance launch, remembers window geometry, and recovers from WebView2 `ProcessFailed` renderer crashes via native reload.
- **Zero pollution of `~/.pi/agent/`**: shares sessions, models, credentials, plugins, skills, and MCP config with `pi` / `pi-web`, while isolating desktop-owned settings, rolling logs, and WebView2 profile data under `%APPDATA%\pi-desktop\` (overridable via `PI_DESKTOP_DATA_DIR`).

## Full Upstream `pi-web` Capabilities

Pi Desktop preserves all upstream `pi-web` capabilities: session browsing and branching, `#` session references, file previews and Git diffs, Git worktree switching, integrated terminals, MCP and Code Mode, subagents, skills/plugin management, and extension Web Cards.

> For CLI hosting, Docker deployment, or LAN/remote access, see the upstream [agegr/pi-web](https://github.com/agegr/pi-web) repository.

## Installation

1. Download the latest Windows installer (`Pi-Desktop_*_x64-setup.exe`) from [GitHub Releases](https://github.com/kabuda2077/pi-web/releases/latest).
2. Run the installer (per-user install, no administrator privileges required) and launch **Pi Desktop**.
3. If no model provider is configured yet, open **Models** in the bottom-left corner to sign in or add an API key.

**Runtime notes**

- **Requirements**: Windows 10 / 11 (x64) with Microsoft Edge WebView2 Runtime (pre-installed on Windows 11).
- **Port isolation**: binds to `127.0.0.1:30171` in production (`30172` in dev), avoiding conflicts with standalone `pi-web` (`30141`).
- **Data directories**: shared pi data lives in `~/.pi/agent/` (or `PI_CODING_AGENT_DIR`); desktop config and logs live in `%APPDATA%\pi-desktop\` (accessible from the tray menu).

## Building from Source

### Prerequisites

- Windows 10 / 11 (x64)
- Node.js >= 22.19.0
- Rust >= 1.88.0 (MSVC toolchain)

### Common Commands

```powershell
# Install dependencies
npm ci

# Run Next.js dev server (http://127.0.0.1:30141)
npm run dev

# Typecheck, lint, extension tests, upstream drift guardrail, and Rust tests
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\eslint.cmd extensions/ app/api/desktop/ scripts/desktop/
node --experimental-strip-types --test "extensions/tests/*.test.mjs"
node scripts/desktop/upstream-drift.mjs
cargo test --manifest-path src-tauri/Cargo.toml

# Build the Windows NSIS installer and run packaged runtime verification
node scripts/desktop/build.mjs
node scripts/desktop/verify.mjs
```

### Low-Intrusion Architecture

All desktop shell code and UI extensions live in dedicated directories enforced by [upstream-drift.mjs](../scripts/desktop/upstream-drift.mjs), keeping upstream modifications to minimal mount hooks so `git merge` stays effortless when following `agegr/pi-web` releases:

```text
src-tauri/         Tauri v2 / Rust host (window, tray, Job Object, notifications, updater, security)
extensions/        Desktop UI extensions (sidebar, Tasks view, TurnNavigator, window controls, file actions, model import, CSS, i18n)
app/api/desktop/   Desktop-owned Next.js API routes
scripts/desktop/   Standalone staging, installer build, drift guardrail, merge preview, and runtime verification
docs/desktop/      Desktop showcase screenshots
```

See [extensions/README.md](../extensions/README.md) for architecture details and the upstream merge workflow.

## Credits & License

- Upstream Web UI: [agegr/pi-web](https://github.com/agegr/pi-web)
- Coding Agent: [earendil-works/pi](https://github.com/earendil-works/pi)
- UI inspiration: [abcwyc/pi-agent-desktop](https://github.com/abcwyc/pi-agent-desktop) (TurnNavigator and Tasks view)
- License: [MIT](../LICENSE)
