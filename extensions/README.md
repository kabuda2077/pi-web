# Pi Desktop v2 Architecture

Clean-slate Windows desktop client for [agegr/pi-web](https://github.com/agegr/pi-web):

- **`src-tauri/`**: Native Windows shell (Tauri v2 / Rust + WebView2) managing the window, tray, Win32 Job Object process supervision, notifications, security policy, and auto-updates.
- **`extensions/`**: All desktop UI/UX extensions (integrated sidebar Chats/Projects sections, Tasks overlay, frameless WindowControls, TurnNavigator, model import controls, styles, i18n, unified desktop config, and tests).
- **`app/api/desktop/`**: All desktop-owned Next.js API routes.
- **`scripts/desktop/`**: Standalone launcher, packaging pipeline, upstream drift guardrail, upstream merge preview, and isolated Windows test harness.

## Strict Upstream Boundary Rules

1. **No feature logic in upstream files.** Upstream files may hold only minimal hooks/slots registered in `scripts/desktop/upstream-meta.json` (`allowedUpstreamFiles`); all state, UI, CSS, i18n, and tests live under `ownedPrefixes`.
2. **Never pollute `~/.pi/agent/`.** Desktop-owned settings live in `%APPDATA%\pi-desktop\config.json` (or `$PI_DESKTOP_DATA_DIR/config.json`).
3. **Never edit forbidden upstream paths or delete upstream files casually.** Forbidden prefixes and intentional deletions are tracked in `scripts/desktop/upstream-meta.json`. Never delete upstream `.github/workflows/*.yml`; disable unneeded ones in GitHub Actions instead.
4. **Enforce drift limits.** Run `node scripts/desktop/upstream-drift.mjs` before every commit.

## Build & Verify

```powershell
# Typecheck, lint, extension tests, drift guardrail, Rust tests
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\eslint.cmd extensions/ app/api/desktop/ scripts/desktop/
node --experimental-strip-types --test "extensions/tests/*.test.mjs"
node scripts/desktop/upstream-drift.mjs
cargo test --manifest-path src-tauri/Cargo.toml

# Build standalone payload + Windows NSIS installer (~52 MiB) & verify runtime
node scripts/desktop/build.mjs
node scripts/desktop/verify.mjs
```

## Following Upstream Releases (Merge Workflow)

Always merge official upstream release tags (never rebase, never follow `upstream/main`). All lists (`allowedUpstreamFiles`, `allowedDeletedUpstreamFiles`, `watchedContracts`, `mergePolicy`) are defined in [scripts/desktop/upstream-meta.json](../scripts/desktop/upstream-meta.json).

### Conflict & Decision Gate

- **Handle directly (briefly report after merge)**: pure mechanical/glue conflicts (adjacent imports, minor hook placement without behavior changes) and deterministic overlaps declared in `mergePolicy.alwaysKeepOurs` / `allowedDeletedUpstreamFiles` (still summarize any notable upstream README feature changes).
- **STOP and ask the user first** (present options + a clear recommendation, wait for confirmation before merging/resolving):
  1. **Product/UI overlap or UX trade-off**: upstream introduces a similar feature or significantly reworks UI/interaction around our slots.
  2. **Architecture/boundary trade-off**: resolving the merge would expand `allowedUpstreamFiles`, rework extension hooks, or drop a desktop customization.
  3. **Watched contract hit**: `watchedContracts` changed upstream (launcher, packaging, APIs, notifications, or upstream CSS).
  4. **Runtime/dependency or test anomalies**: `engines.node` exceeds `stage.mjs`'s bundled Node, major `next`/`node-pty`/native dependency changes, or new failures in `upstream-tests.mjs` (never run `--update` blindly without verifying the failure is a Windows-only platform quirk and filling `why`).

### Steps

```powershell
git fetch upstream --tags
node scripts/desktop/upstream-follow.mjs <new-tag>
# STOP here if the preview triggers the Decision Gate above; confirm with the user first.
git merge <new-tag>
# Update scripts/desktop/upstream-meta.json -> upstreamTag
npm.cmd ci
node scripts/desktop/upstream-drift.mjs
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\eslint.cmd extensions/ app/api/desktop/ scripts/desktop/
node --experimental-strip-types --test "extensions/tests/*.test.mjs"
cargo test --manifest-path src-tauri/Cargo.toml
node scripts/desktop/upstream-tests.mjs
```

### Post-Merge Checks

- **Packaged smoke test**: run `node scripts/desktop/build.mjs` and `node scripts/desktop/verify.mjs` whenever dependencies, Next.js config, or `watchedContracts` changed.
- **Quick desktop UI check**: verify sidebar Chats/Projects & row menus, frameless titlebar & Tasks overlay, TurnNavigator, Settings 2-column layout & Updates section, Models import controls, and FileViewer/Markdown file actions.
- **Push safely**: push `origin/main` only (**never** `git push origin --tags`, which pushes upstream `v*` tags). If upstream added new `.github/workflows/*.yml`, disable them in GitHub Actions (`gh workflow disable <id> -R kabuda2077/pi-web`).
