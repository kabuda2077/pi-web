#!/usr/bin/env node
/**
 * Packaged standalone server launcher for Pi Desktop.
 *
 * Lives outside bin/pi-web.js so upstream launcher changes never conflict with
 * our standalone startup path. Reuses upstream preview-secret rotation and
 * passes PI_WEB_LAUNCHER_IPC=1 so Next.js shuts itself down automatically if
 * this launcher ever terminates unexpectedly.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

function parseArgs(argv) {
  let port = "30171";
  let hostname = "127.0.0.1";
  for (let i = 0; i < argv.length; i += 1) {
    if ((argv[i] === "--port" || argv[i] === "-p") && argv[i + 1]) {
      port = argv[++i];
    } else if ((argv[i] === "--hostname" || argv[i] === "-H") && argv[i + 1]) {
      hostname = argv[++i];
    }
  }
  return { port, hostname };
}

const { port, hostname } = parseArgs(process.argv.slice(2));
const serverDir = path.resolve(process.env.PI_DESKTOP_SERVER_DIR || path.join(import.meta.dirname, "..", ".."));
const nextDir = path.join(serverDir, ".next");
const serverEntry = path.join(serverDir, "server.js");

if (!fs.existsSync(serverEntry) || !fs.existsSync(nextDir)) {
  console.error(`[pi-desktop] Standalone server artifacts missing in ${serverDir}`);
  process.exit(1);
}

try {
  const require = createRequire(import.meta.url);
  const { rotatePreviewSecrets, getRotationWarning } = require(path.join(serverDir, "bin", "rotate-preview-secrets.js"));
  const rotation = rotatePreviewSecrets(nextDir);
  if (!rotation.ok) console.warn(getRotationWarning(rotation.reason));
} catch (error) {
  console.warn(`[pi-desktop] Preview secret rotation skipped: ${error.message}`);
}

const child = spawn(process.execPath, [serverEntry], {
  cwd: serverDir,
  stdio: ["ignore", "inherit", "inherit", "ipc"],
  env: {
    ...process.env,
    PORT: String(port),
    HOSTNAME: hostname,
    PI_WEB_HOSTNAME: hostname,
    PI_WEB_LAUNCHER_IPC: "1",
  },
  windowsHide: true,
});

function forwardExit(signal) {
  if (child.exitCode === null && child.signalCode === null) {
    try { child.kill(signal); } catch { /* ignore */ }
  }
}

process.on("SIGINT", () => forwardExit("SIGINT"));
process.on("SIGTERM", () => forwardExit("SIGTERM"));

child.once("error", (error) => {
  console.error(`[pi-desktop] Failed to start standalone server: ${error.message}`);
  process.exit(1);
});

child.once("exit", (code, signal) => {
  if (signal) process.exit(1);
  process.exit(code ?? 0);
});
