import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  getDesktopConfigPath,
  getDesktopDataDir,
  readDesktopConfig,
  readDesktopConfigStrict,
  updateDesktopConfig,
} = await jiti.import("../lib/desktop-config.ts");

test("readDesktopConfig returns clean defaults when missing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-desktop-cfg-"));
  try {
    const config = readDesktopConfig(dir);
    assert.deepEqual(config, {
      version: 1,
      tempChats: { root: null, cwds: [] },
      modelImportContextWindows: {},
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("updateDesktopConfig persists atomically and ignores invalid entries on read", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-desktop-cfg-"));
  try {
    const sampleRoot = path.resolve(dir, "chats");
    await updateDesktopConfig((cfg, save) => {
      cfg.tempChats.root = sampleRoot;
      cfg.tempChats.cwds.push(path.join(sampleRoot, "chat-1"));
      cfg.modelImportContextWindows.openai = 128000;
      save();
    }, dir);

    const loaded = readDesktopConfig(dir);
    assert.equal(loaded.tempChats.root, sampleRoot);
    assert.deepEqual(loaded.tempChats.cwds, [path.join(sampleRoot, "chat-1")]);
    assert.equal(loaded.modelImportContextWindows.openai, 128000);

    // Corrupt values and retired legacy fields are safely ignored without crashing.
    fs.writeFileSync(
      getDesktopConfigPath(dir),
      JSON.stringify({
        version: 1,
        tempChats: { root: "relative/bad", cwds: ["relative", sampleRoot] },
        modelImportContextWindows: { good: 64000, bad: -1, float: 1.5 },
        pinnedProjects: [sampleRoot, "not-abs"],
      }),
    );
    const sanitized = readDesktopConfig(dir);
    assert.equal(sanitized.tempChats.root, null);
    assert.deepEqual(sanitized.tempChats.cwds, [sampleRoot]);
    assert.deepEqual(sanitized.modelImportContextWindows, { good: 64000 });
    assert.equal("pinnedProjects" in sanitized, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("getDesktopDataDir respects PI_DESKTOP_DATA_DIR override", () => {
  const custom = path.join(os.tmpdir(), "pi-desktop-override");
  assert.equal(getDesktopDataDir({ PI_DESKTOP_DATA_DIR: custom }), path.resolve(custom));
});

test("updateDesktopConfig backs up corrupt config.json before writing fresh state", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-desktop-corrupt-"));
  try {
    const configPath = getDesktopConfigPath(dir);
    fs.writeFileSync(configPath, "{ not valid json", "utf8");

    assert.throws(() => readDesktopConfigStrict(dir), /invalid JSON/);

    await updateDesktopConfig((cfg, save) => {
      cfg.modelImportContextWindows.openai = 64000;
      save();
    }, dir);

    const files = fs.readdirSync(dir);
    const backup = files.find((name) => name.startsWith("config.json.corrupt-"));
    assert.ok(backup, "expected corrupt config.json backup file");
    assert.equal(fs.readFileSync(path.join(dir, backup), "utf8"), "{ not valid json");
    assert.deepEqual(readDesktopConfigStrict(dir).modelImportContextWindows, { openai: 64000 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
