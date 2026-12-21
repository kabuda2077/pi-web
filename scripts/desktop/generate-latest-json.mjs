#!/usr/bin/env node
/**
 * Generates Tauri v2 updater manifest (`latest.json`) for a signed Windows NSIS build.
 *
 * Usage:
 *   node scripts/desktop/generate-latest-json.mjs --sig <path.exe.sig> --url <https://...> --out <latest.json> [--version <x.y.z>] [--notes <text>]
 */
import fs from "node:fs";
import path from "node:path";

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1 || index + 1 >= process.argv.length) return "";
  return process.argv[index + 1];
}

const repoDir = path.resolve(import.meta.dirname, "..", "..");
const tauriConfPath = path.join(repoDir, "src-tauri", "tauri.conf.json");
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, "utf8"));

const version = (argValue("--version") || String(tauriConf.version || "")).replace(/^v/, "").trim();
const sigPath = argValue("--sig").trim();
const downloadUrl = argValue("--url").trim();
const outPath = argValue("--out").trim();
const notes = argValue("--notes") || `Pi Desktop v${version}`;

if (!version) throw new Error("Missing version (pass --version or set src-tauri/tauri.conf.json version)");
if (!sigPath || !fs.existsSync(sigPath)) throw new Error(`Signature file not found: ${sigPath || "(missing --sig)"}`);
if (!downloadUrl.startsWith("https://")) throw new Error(`Invalid download URL: ${downloadUrl || "(missing --url)"}`);
if (!outPath) throw new Error("Missing output path (--out)");

const signature = fs.readFileSync(sigPath, "utf8").trim();
if (!signature) throw new Error(`Signature file is empty: ${sigPath}`);

const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature,
      url: downloadUrl,
    },
  },
};

fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`[updater] wrote ${outPath} for v${version} -> ${downloadUrl}`);
