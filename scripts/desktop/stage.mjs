#!/usr/bin/env node
/**
 * Stages the packaged Pi Desktop payload into src-tauri/resources/:
 *   resources/server   Next.js standalone + static assets + dynamic Pi/PTY deps + server-launcher.mjs
 *   resources/node     Pinned Node.js 22 LTS (win-x64) with npm/npx for Pi plugin installs
 *   resources/build.json  Build metadata manifest
 *
 * Usage:
 *   node scripts/desktop/stage.mjs [--skip-build]
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { stageRuntimePackages } from "./standalone-runtime.mjs";

const repoDir = path.resolve(import.meta.dirname, "..", "..");
const resourcesDir = path.join(repoDir, "src-tauri", "resources");
const downloadsDir = path.join(repoDir, "node_modules", ".cache", "pi-desktop-downloads");
const SYSTEM_TAR = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");

export const NODE_RUNTIME = {
  version: "22.23.5",
  file: "node-v22.23.5-win-x64.zip",
  sha256: "4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3",
};

const log = (msg) => console.log(`[stage] ${msg}`);
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", windowsHide: true, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${path.basename(command)} ${args.join(" ")} exited with ${result.status}`);
  }
  return result;
}

function npm(args, options) {
  const cli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  if (!fs.existsSync(cli)) throw new Error(`npm-cli.js not found next to ${process.execPath}`);
  return run(process.execPath, [cli, ...args], options);
}

function removeEmptyDirs(dir) {
  let removed = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const child = path.join(dir, entry.name);
    removed += removeEmptyDirs(child);
    if (fs.readdirSync(child).length === 0) {
      fs.rmdirSync(child);
      removed += 1;
    }
  }
  return removed;
}

function removeBuildMetadata(serverDir) {
  let count = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(serverDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!(entry.name.endsWith(".map") || entry.name.endsWith(".nft.json") || entry.name.endsWith(".pdb"))) continue;
    const file = path.join(entry.parentPath, entry.name);
    bytes += fs.statSync(file).size;
    fs.rmSync(file);
    count += 1;
  }

  // Prune non-runtime compile-time declarations, docs, and Next's unused sharp
  // image optimizer (next.config.ts already sets images.unoptimized: true)
  // outside @earendil-works/* to shrink installer size and Windows file I/O.
  const serverModules = path.join(serverDir, "node_modules");
  if (fs.existsSync(serverModules)) {
    for (const relDir of ["openai/src", "@anthropic-ai/sdk/src", "sharp", "@img"]) {
      const fullDir = path.join(serverModules, ...relDir.split("/"));
      if (!fs.existsSync(fullDir)) continue;
      for (const entry of fs.readdirSync(fullDir, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const file = path.join(entry.parentPath, entry.name);
        bytes += fs.statSync(file).size;
        count += 1;
      }
      fs.rmSync(fullDir, { recursive: true, force: true });
    }

    for (const entry of fs.readdirSync(serverModules, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const file = path.join(entry.parentPath, entry.name);
      const rel = path.relative(serverModules, file).replace(/\\/g, "/");
      if (rel.startsWith("@earendil-works/")) continue;
      const isDecl = /\.(d\.[cm]?ts|tsbuildinfo)$/i.test(entry.name);
      const isDoc = /^(readme|changelog|history|contributing)(\.[^.]+)?$/i.test(entry.name);
      if (!isDecl && !isDoc) continue;
      bytes += fs.statSync(file).size;
      fs.rmSync(file);
      count += 1;
    }
    removeEmptyDirs(serverModules);
  }

  return { count, bytes };
}

function stageServer({ skipBuild }) {
  const serverDir = path.join(resourcesDir, "server");
  const nextDir = path.join(repoDir, ".next");
  const standaloneDir = path.join(nextDir, "standalone");

  if (!skipBuild) {
    log("building pi-web standalone");
    // Isolate os.homedir() to an empty temp directory during `next build`:
    // upstream routes expand `~/...` via homedir(), which causes Next.js's
    // standalone file tracer (@vercel/nft) on Windows to recursively scan the
    // real user profile (~hundreds of thousands of unrelated files) across
    // drives before discarding them.
    const buildHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-desktop-build-home-"));
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !name.startsWith("__NEXT_PRIVATE_") && !/^(userprofile|home)$/i.test(name),
      ),
    );
    try {
      npm(["run", "build"], {
        cwd: repoDir,
        env: {
          ...env,
          USERPROFILE: buildHome,
          HOME: buildHome,
          NEXT_TELEMETRY_DISABLED: "1",
          PI_WEB_DESKTOP_BUILD: "1",
        },
      });
    } finally {
      fs.rmSync(buildHome, { recursive: true, force: true });
    }
  } else {
    log("reusing existing standalone build (--skip-build)");
  }

  const standaloneBuildId = path.join(standaloneDir, ".next", "BUILD_ID");
  if (
    !fs.existsSync(path.join(standaloneDir, "server.js"))
    || !fs.existsSync(standaloneBuildId)
    || fs.readFileSync(standaloneBuildId, "utf8") !== fs.readFileSync(path.join(nextDir, "BUILD_ID"), "utf8")
  ) {
    throw new Error("Missing matching Next.js standalone build. Run without --skip-build.");
  }

  for (const name of ["server.js", ".next", "node_modules"]) {
    fs.cpSync(path.join(standaloneDir, name), path.join(serverDir, name), { recursive: true });
  }
  for (const name of ["bin", "public", "package.json"]) {
    fs.cpSync(path.join(repoDir, name), path.join(serverDir, name), { recursive: true });
  }
  fs.mkdirSync(path.join(serverDir, "scripts", "desktop"), { recursive: true });
  fs.cpSync(
    path.join(repoDir, "scripts", "desktop", "server-launcher.mjs"),
    path.join(serverDir, "scripts", "desktop", "server-launcher.mjs"),
  );
  fs.cpSync(path.join(nextDir, "static"), path.join(serverDir, ".next", "static"), { recursive: true });
  for (const nonRuntime of ["cache", "dev", "diagnostics", "types", "trace", "lock", path.join("server", "route-cache")]) {
    fs.rmSync(path.join(serverDir, ".next", nonRuntime), { recursive: true, force: true });
  }

  const { dependencies } = readJson(path.join(repoDir, "package.json"));
  const piPackages = Object.keys(dependencies).filter((name) => name.startsWith("@earendil-works/"));
  const restored = stageRuntimePackages(repoDir, serverDir, ["node-pty", ...piPackages]);
  log(`restored ${restored} dynamic runtime packages`);

  const meta = removeBuildMetadata(serverDir);
  log(`removed ${meta.count} metadata files (${Math.round(meta.bytes / 1024 / 1024)} MB)`);
  return serverDir;
}

async function stageNode() {
  const nodeDir = path.join(resourcesDir, "node");
  const archive = path.join(downloadsDir, NODE_RUNTIME.file);
  const sha256 = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

  if (!fs.existsSync(archive) || sha256(archive) !== NODE_RUNTIME.sha256) {
    const url = `https://nodejs.org/dist/v${NODE_RUNTIME.version}/${NODE_RUNTIME.file}`;
    log(`downloading ${url}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}`);
    fs.mkdirSync(downloadsDir, { recursive: true });
    fs.writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
    if (sha256(archive) !== NODE_RUNTIME.sha256) {
      fs.rmSync(archive, { force: true });
      throw new Error(`${NODE_RUNTIME.file} checksum mismatch`);
    }
  }

  const unpacked = path.join(downloadsDir, path.basename(NODE_RUNTIME.file, ".zip"));
  fs.rmSync(unpacked, { recursive: true, force: true });
  run(SYSTEM_TAR, ["-xf", archive, "-C", downloadsDir]);

  fs.mkdirSync(nodeDir, { recursive: true });
  for (const name of ["node.exe", "LICENSE", "npm", "npm.cmd", "npm.ps1", "npx", "npx.cmd", "npx.ps1"]) {
    fs.cpSync(path.join(unpacked, name), path.join(nodeDir, name));
  }
  fs.cpSync(path.join(unpacked, "node_modules", "npm"), path.join(nodeDir, "node_modules", "npm"), {
    recursive: true,
  });
  for (const docDir of ["docs", "man"]) {
    fs.rmSync(path.join(nodeDir, "node_modules", "npm", docDir), { recursive: true, force: true });
  }
  fs.rmSync(unpacked, { recursive: true, force: true });
  return nodeDir;
}

function checkPayload(serverDir, nodeDir) {
  const mustExist = [
    [serverDir, "server.js"],
    [serverDir, ".next", "BUILD_ID"],
    [serverDir, ".next", "prerender-manifest.json"],
    [serverDir, ".next", "server", "preview-props.json"],
    [serverDir, "scripts", "desktop", "server-launcher.mjs"],
    [serverDir, "bin", "rotate-preview-secrets.js"],
    [serverDir, "node_modules", "@earendil-works", "pi-coding-agent", "package.json"],
    [serverDir, "node_modules", "node-pty", "prebuilds", "win32-x64", "conpty.node"],
    [nodeDir, "node.exe"],
    [nodeDir, "node_modules", "npm", "bin", "npx-cli.js"],
    [resourcesDir, "LICENSE"],
  ];
  for (const parts of mustExist) {
    if (!fs.existsSync(path.join(...parts))) {
      throw new Error(`Payload missing required artifact: ${path.join(...parts)}`);
    }
  }
}

export async function stage({ skipBuild = false } = {}) {
  const startedAt = Date.now();
  fs.rmSync(resourcesDir, { recursive: true, force: true });
  fs.mkdirSync(resourcesDir, { recursive: true });

  const serverDir = stageServer({ skipBuild });
  const nodeDir = await stageNode();
  fs.cpSync(path.join(repoDir, "LICENSE"), path.join(resourcesDir, "LICENSE"));
  checkPayload(serverDir, nodeDir);

  const manifest = {
    piWeb: readJson(path.join(serverDir, "package.json")).version,
    pi: readJson(path.join(serverDir, "node_modules", "@earendil-works", "pi-coding-agent", "package.json")).version,
    node: NODE_RUNTIME.version,
    builtAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(resourcesDir, "build.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  log(`staged in ${Math.round((Date.now() - startedAt) / 1000)}s (pi-web ${manifest.piWeb}, pi ${manifest.pi}, node ${manifest.node})`);
  return manifest;
}

if (import.meta.filename === path.resolve(process.argv[1] ?? "")) {
  await stage({ skipBuild: process.argv.includes("--skip-build") });
}
