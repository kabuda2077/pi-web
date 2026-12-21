#!/usr/bin/env node
/**
 * Builds the Pi Desktop Windows NSIS installer via Tauri v2.
 * Uses local `cargo tauri` when installed, otherwise falls back to `@tauri-apps/cli@2` via npx.
 *
 * Usage:
 *   node scripts/desktop/build.mjs [--skip-build] [--skip-stage] [--no-bundle]
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stage } from "./stage.mjs";

const repoDir = path.resolve(import.meta.dirname, "..", "..");
const tauriDir = path.join(repoDir, "src-tauri");

const skipBuild = process.argv.includes("--skip-build");
const skipStage = process.argv.includes("--skip-stage");
const noBundle = process.argv.includes("--no-bundle");
const noSign = process.argv.includes("--no-sign");

if (!skipStage) {
  await stage({ skipBuild });
}

const buildEnv = { ...process.env };
if (!noSign && !buildEnv.TAURI_SIGNING_PRIVATE_KEY && !buildEnv.TAURI_SIGNING_PRIVATE_KEY_PATH) {
  const defaultKeyPath = path.join(os.homedir(), ".tauri", "pi-desktop.key");
  if (fs.existsSync(defaultKeyPath)) {
    buildEnv.TAURI_SIGNING_PRIVATE_KEY = fs.readFileSync(defaultKeyPath, "utf8").trim();
    console.log(`[build] loaded local Tauri signing key from ${defaultKeyPath}`);
  }
}

const hasSigningKey = !noSign && Boolean(buildEnv.TAURI_SIGNING_PRIVATE_KEY || buildEnv.TAURI_SIGNING_PRIVATE_KEY_PATH);
const tauriArgs = ["build", "--config", path.join(tauriDir, "tauri.bundle.conf.json")];
if (!hasSigningKey) {
  console.log("[build] no Tauri signing key found; building unsigned installer (updater artifacts disabled)");
  tauriArgs.push("--config", JSON.stringify({ bundle: { createUpdaterArtifacts: false } }));
}
if (noBundle) tauriArgs.push("--no-bundle");

const hasCargoTauri = spawnSync("cargo", ["tauri", "--version"], { stdio: "ignore" }).status === 0;
let result;
if (hasCargoTauri) {
  result = spawnSync("cargo", ["tauri", ...tauriArgs], { cwd: tauriDir, env: buildEnv, stdio: "inherit" });
} else {
  const npxCli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js");
  if (!fs.existsSync(npxCli)) throw new Error(`npx-cli.js not found next to ${process.execPath}`);
  result = spawnSync(process.execPath, [npxCli, "--yes", "@tauri-apps/cli@2", ...tauriArgs], {
    cwd: tauriDir,
    env: buildEnv,
    stdio: "inherit",
  });
}

if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
