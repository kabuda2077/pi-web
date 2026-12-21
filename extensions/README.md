# Pi Desktop v2 Architecture

Clean-slate Windows desktop client for [agegr/pi-web](https://github.com/agegr/pi-web):

- **`src-tauri/`**: Native Windows shell (Tauri v2 / Rust + WebView2) managing the window, tray, Win32 Job Object process supervision, notifications, security policy, and auto-updates.
- **`extensions/`**: All desktop UI/UX extensions (integrated sidebar Chats/Projects sections, Tasks overlay, frameless WindowControls, TurnNavigator, model import controls, styles, i18n, unified desktop config, and tests).
- **`app/api/desktop/`**: All desktop-owned Next.js API routes.
- **`scripts/desktop/`**: Standalone launcher, packaging pipeline, upstream drift guardrail, upstream merge preview, and isolated Windows test harness.

## Strict Upstream Boundary Rules

1. **No feature logic in upstream files.** Upstream files may hold only minimal 1-line hooks/slots; all state, UI, CSS, i18n, and tests live under `extensions/` and `app/api/desktop/`.
2. **Never pollute `~/.pi/agent/`.** Desktop-owned settings live in `%APPDATA%\pi-desktop\config.json` (or `$PI_DESKTOP_DATA_DIR/config.json`).
3. **Never edit `lib/i18n/messages/*`, `bin/pi-web.js`, `app/globals.css`, or upstream tests.**
4. **Enforce drift limits.** Run `node scripts/desktop/upstream-drift.mjs` before every commit.

## Build & Verify

```powershell
# Typecheck, lint, extension tests, drift guardrail, Rust tests
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\eslint.cmd extensions/ app/api/desktop/ scripts/desktop/
node --experimental-strip-types --test "extensions/tests/*.test.mjs"
node scripts/desktop/upstream-drift.mjs
(cd src-tauri; cargo test)

# Build standalone payload + Windows NSIS installer (~52 MiB) & verify runtime
node scripts/desktop/build.mjs
node scripts/desktop/verify.mjs
```

## Following Upstream Releases (Merge Workflow)

```powershell
git fetch upstream --tags
node scripts/desktop/upstream-follow.mjs v0.22.0
git merge v0.22.0
# update scripts/desktop/upstream-meta.json -> upstreamTag
npm.cmd ci
node scripts/desktop/upstream-drift.mjs
node --experimental-strip-types --test "extensions/tests/*.test.mjs"
node scripts/desktop/upstream-tests.mjs
```
