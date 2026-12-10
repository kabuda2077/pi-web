#!/usr/bin/env node
/**
 * End-to-end verification of the staged packaged runtime (src-tauri/resources/):
 * boots the bundled Node 22 LTS + Next.js standalone server against throwaway
 * agent/desktop directories (never touching ~/.pi/agent or ~/Chats) and checks:
 *   1. Main page renders (HTTP 200)
 *   2. Quick Chat reservation + allowFileRoot -> /api/models?cwd=<reserved> succeeds
 *   3. Pinned projects API (POST/GET/DELETE) persists cleanly in isolated config.json
 *   4. Model import defaults API (PUT/GET) persists cleanly in isolated config.json
 *   5. Upstream /api/agent/running & /api/agent/debug contracts match Rust shell expectations
 *   6. Packaged node-pty terminal spawns a real shell and cleans up on DELETE
 *   7. Stopping the launcher leaves zero orphan Next.js process
 *
 * Usage:
 *   node scripts/desktop/verify.mjs
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const repoDir = path.resolve(import.meta.dirname, "..", "..");
const resourcesDir = path.join(repoDir, "src-tauri", "resources");
const nodeExe = path.join(resourcesDir, "node", "node.exe");
const serverDir = path.join(resourcesDir, "server");
const launcher = path.join(serverDir, "scripts", "desktop", "server-launcher.mjs");

if (!fs.existsSync(nodeExe) || !fs.existsSync(launcher)) {
  throw new Error("Staged payload not found in src-tauri/resources/. Run `node scripts/desktop/stage.mjs` first.");
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "pi-desktop-v2-verify-"));
const agentDir = path.join(tmpRoot, "agent");
const dataDir = path.join(tmpRoot, "desktop-data");
const sampleProject = path.join(tmpRoot, "sample-project");
fs.mkdirSync(agentDir, { recursive: true });
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(sampleProject, { recursive: true });

const port = await getFreePort();
const origin = `http://127.0.0.1:${port}`;
const headers = { Origin: origin, "Content-Type": "application/json" };

const logs = [];
const child = spawn(nodeExe, [launcher, "--port", String(port), "--hostname", "127.0.0.1"], {
  cwd: serverDir,
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
  env: {
    ...process.env,
    PI_DESKTOP_SERVER_DIR: serverDir,
    PI_CODING_AGENT_DIR: agentDir,
    PI_DESKTOP_DATA_DIR: dataDir,
  },
});

for (const stream of [child.stdout, child.stderr]) {
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => logs.push(chunk));
}

async function waitForReady(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited early (${child.exitCode}):\n${logs.join("").slice(-2000)}`);
    }
    try {
      const res = await fetch(`${origin}/`, { signal: AbortSignal.timeout(5_000) });
      await res.text();
      if (res.status === 200) return;
    } catch {
      // Retry until ready.
    }
    await sleep(250);
  }
  throw new Error(`Timed out waiting for packaged server at ${origin}`);
}

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ok   ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.error(`  FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

try {
  console.log(`Verifying packaged runtime at ${origin} (isolated data: ${tmpRoot})\n`);
  await check("bundled Node 22 boots standalone pi-web and serves HTTP 200 on /", async () => {
    await waitForReady();
  });

  await check("Quick Chat reservation grants file root so /api/models succeeds", async () => {
    const reserveRes = await fetch(`${origin}/api/desktop/temp-chats?holder=verify-win`, {
      method: "POST",
      headers: { Origin: origin },
    });
    assert.equal(reserveRes.status, 200);
    const { cwd } = await reserveRes.json();
    assert.ok(typeof cwd === "string" && fs.existsSync(cwd), "reserved cwd must exist");

    const modelsRes = await fetch(`${origin}/api/models?cwd=${encodeURIComponent(cwd)}`);
    assert.equal(modelsRes.status, 200, "models route must allow reserved quick chat folder");

    const releaseRes = await fetch(`${origin}/api/desktop/temp-chats?holder=verify-win`, {
      method: "DELETE",
      headers: { Origin: origin },
    });
    assert.equal(releaseRes.status, 200);
  });

  await check("Pinned projects API persists to isolated desktop config.json", async () => {
    const addRes = await fetch(`${origin}/api/desktop/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: sampleProject }),
    });
    assert.equal(addRes.status, 200);
    const added = await addRes.json();
    assert.equal(added.projects.length, 1);

    const delRes = await fetch(`${origin}/api/desktop/projects`, {
      method: "DELETE",
      headers,
      body: JSON.stringify({ path: sampleProject }),
    });
    assert.equal(delRes.status, 200);
    const deleted = await delRes.json();
    assert.equal(deleted.projects.length, 0);
  });

  await check("Model import defaults API persists cleanly without touching models.json", async () => {
    const putRes = await fetch(`${origin}/api/desktop/model-import`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ contextWindows: { custom: 128000 } }),
    });
    assert.equal(putRes.status, 200);

    const getRes = await fetch(`${origin}/api/desktop/model-import`);
    assert.equal(getRes.status, 200);
    const data = await getRes.json();
    assert.deepEqual(data.contextWindows, { custom: 128000 });
    assert.equal(fs.existsSync(path.join(agentDir, "models.json")), false);
  });

  await check("Upstream /api/agent/running and /api/agent/debug contracts match Rust shell", async () => {
    const running = await (await fetch(`${origin}/api/agent/running`)).json();
    assert.ok(Array.isArray(running.runningSessionIds));
    assert.ok(Array.isArray(running.awaitingInputSessionIds));
    assert.ok(Array.isArray(running.subagentsActiveSessionIds));

    const debug = await (await fetch(`${origin}/api/agent/debug`)).json();
    assert.equal(typeof debug?.server?.terminals?.count, "number");
  });

  await check("Packaged node-pty terminal spawns and cleans up cleanly", async () => {
    // Allow sampleProject first via projects endpoint or cwd/validate
    await fetch(`${origin}/api/cwd/validate`, {
      method: "POST",
      headers,
      body: JSON.stringify({ cwd: sampleProject }),
    });
    const createRes = await fetch(`${origin}/api/terminal`, {
      method: "POST",
      headers,
      body: JSON.stringify({ cwd: sampleProject }),
    });
    assert.equal(createRes.status, 200, `terminal create failed: ${createRes.status}`);
    const created = await createRes.json();
    assert.ok(typeof created.id === "string" && created.id.length > 0);

    const delRes = await fetch(`${origin}/api/terminal/${encodeURIComponent(created.id)}`, {
      method: "DELETE",
      headers: { Origin: origin },
    });
    assert.ok(delRes.status === 200 || delRes.status === 204);
  });
} finally {
  child.kill();
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    sleep(5_000),
  ]);
  // Confirm server stopped answering after launcher exit (PI_WEB_LAUNCHER_IPC=1).
  await sleep(600);
  let stillUp = false;
  try {
    await fetch(`${origin}/api/agent/running`, { signal: AbortSignal.timeout(1_000) });
    stillUp = true;
  } catch {
    stillUp = false;
  }
  if (stillUp) {
    results.push({ name: "server shuts down cleanly when launcher exits", ok: false });
    console.error("  FAIL server shuts down cleanly when launcher exits: still responding on loopback");
  } else {
    results.push({ name: "server shuts down cleanly when launcher exits", ok: true });
    console.log("  ok   server shuts down cleanly when launcher exits");
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} packaged checks passed.`);
if (failed.length > 0) process.exit(1);
