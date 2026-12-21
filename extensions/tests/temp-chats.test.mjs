import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  readTempChats,
  releaseTempChat,
  reserveTempChat,
  setTempChatRoot,
} = await jiti.import("../lib/temp-chats.ts");
const { isTempChatCwd, isUnderTempChatRoot } = await jiti.import("../lib/path-keys.ts");
const { adaptDesktopTreeRows, displayDesktopProject, filterDesktopProjectChoices } = await jiti.import("../lib/sidebar-rows.ts");

function withTempDataDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-desktop-temp-chats-"));
  const prev = process.env.PI_DESKTOP_DATA_DIR;
  process.env.PI_DESKTOP_DATA_DIR = dir;
  t.after(() => {
    if (prev === undefined) delete process.env.PI_DESKTOP_DATA_DIR;
    else process.env.PI_DESKTOP_DATA_DIR = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test("reserves, reuses per holder, avoids non-empty folders, and releases cleanly", async (t) => {
  const dataDir = withTempDataDir(t);
  const first = await reserveTempChat(() => false, "win-1", dataDir);
  assert.ok(fs.existsSync(first.cwd));
  assert.match(path.basename(first.cwd), /^\d{4}-\d{2}-\d{2}-\d{4}$/);

  // Same holder gets the exact same empty directory back.
  const same = await reserveTempChat(() => false, "win-1", dataDir);
  assert.equal(same.cwd, first.cwd);

  // Another holder gets a distinct folder while win-1 holds the first.
  const second = await reserveTempChat(() => false, "win-2", dataDir);
  assert.notEqual(second.cwd, first.cwd);
  assert.match(path.basename(second.cwd), /^\d{4}-\d{2}-\d{2}-\d{4}(?:-\d+)?$/);

  // Release win-1's empty folder -> win-3 reuses it instead of creating a third folder.
  releaseTempChat({ holder: "win-1" });
  const reused = await reserveTempChat(() => false, "win-3", dataDir);
  assert.equal(reused.cwd, first.cwd);

  // Once a file is written inside the folder, it is never handed out again.
  fs.writeFileSync(path.join(first.cwd, "note.txt"), "hello");
  const fresh = await reserveTempChat(() => false, "win-3", dataDir);
  assert.notEqual(fresh.cwd, first.cwd);
  assert.equal(readTempChats(dataDir).cwds.length, 3);

  releaseTempChat({ holder: "win-2" });
  releaseTempChat({ holder: "win-3" });
});

test("setTempChatRoot switches future reservations to the selected directory and clears stale holds", async (t) => {
  const dataDir = withTempDataDir(t);
  const firstRoot = path.join(dataDir, "first-chats");
  const customRoot = path.join(dataDir, "my-chats");
  fs.mkdirSync(firstRoot, { recursive: true });
  fs.mkdirSync(customRoot, { recursive: true });

  await setTempChatRoot(firstRoot, dataDir);
  const oldReserved = await reserveTempChat(() => false, "win-custom", dataDir);
  assert.equal(path.dirname(oldReserved.cwd), fs.realpathSync.native(firstRoot));

  const updated = await setTempChatRoot(customRoot, dataDir);
  assert.equal(updated.root, fs.realpathSync.native(customRoot));

  const reserved = await reserveTempChat(() => false, "win-custom", dataDir);
  assert.equal(path.dirname(reserved.cwd), updated.root);
  assert.notEqual(reserved.cwd, oldReserved.cwd);

  // A late release for the old folder must not evict the holder's new reservation
  // (verify exclusivity by checking that another window cannot claim it).
  releaseTempChat({ holder: "win-custom", cwd: oldReserved.cwd });
  const other = await reserveTempChat(() => false, "another-window", dataDir);
  assert.notEqual(other.cwd, reserved.cwd);
  const stillHeld = await reserveTempChat(() => false, "win-custom", dataDir);
  assert.equal(stillHeld.cwd, reserved.cwd);
  releaseTempChat({ holder: "another-window", cwd: other.cwd });
  releaseTempChat({ holder: "win-custom", cwd: reserved.cwd });
});

test("isTempChatCwd matches registered chat dirs case-insensitively on Windows", () => {
  const registered = ["C:\\Users\\alice\\AppData\\Roaming\\pi-desktop\\chats\\2026-12-10-1515"];
  assert.equal(
    isTempChatCwd("C:\\Users\\alice\\Chats\\chat-58d83fb1-761f-4832-a2f6-6a581b4dbf99", []),
    false,
  );
  assert.equal(
    isTempChatCwd("D:\\Project\\Pi-Desktop", registered),
    false,
  );
  assert.equal(
    isTempChatCwd("c:/users/alice/appdata/roaming/pi-desktop/chats/2026-12-10-1515", registered),
    true,
  );
});

test("isUnderTempChatRoot matches the temp-chat root and its direct children without prefix false positives", () => {
  const root = "C:\\Users\\alice\\AppData\\Roaming\\pi-desktop\\chats";
  assert.equal(isUnderTempChatRoot(root, root), true);
  assert.equal(isUnderTempChatRoot("c:/users/alice/appdata/roaming/pi-desktop/chats/", root), true);
  assert.equal(isUnderTempChatRoot(`${root}\\2026-12-16-2020`, root), true);
  assert.equal(isUnderTempChatRoot(`${root}\\2026-12-16-2020\\nested`, root), false);
  assert.equal(isUnderTempChatRoot(`${root}-other`, root), false);
  assert.equal(isUnderTempChatRoot("D:\\Project\\Pi-Desktop", root), false);
  assert.equal(isTempChatCwd(`${root}\\external-cli-chat`, [], root), true);
});

test("adaptDesktopTreeRows removes footers, drops top-spacer while preserving group spacers in projects mode, and labels quick chats in recent mode", () => {
  const chatCwd = "C:\\Users\\alice\\AppData\\Roaming\\pi-desktop\\chats\\2026-12-10-1515";
  const rows = [
    { kind: "spacer", key: "top-spacer" },
    { kind: "group", key: "group:a", expanded: false, project: { key: "a", root: "D:/a", name: "a", customName: null, pinned: false, current: false } },
    { kind: "spacer", key: "group-spacer:b" },
    { kind: "group", key: "group:b", expanded: true, project: { key: "b", root: "D:/b", name: "b", customName: null, pinned: false, current: false } },
    {
      kind: "session",
      key: "session:recent:1",
      context: "recent",
      project: { key: "k", root: chatCwd, name: "2026-12-10-1515", customName: null, pinned: false, current: false },
    },
    { kind: "spacer", key: "group-spacer:c" },
    { kind: "group", key: "group:c", expanded: false, project: { key: "c", root: "D:/c", name: "c", customName: null, pinned: false, current: false } },
    { kind: "spacer", key: "footer-spacer" },
    { kind: "footer-open", key: "footer-open" },
    { kind: "footer-archived", key: "footer-archived", count: 1 },
  ];

  const projectsAdapted = adaptDesktopTreeRows(rows, "projects", [chatCwd], "对话");
  assert.deepEqual(
    projectsAdapted.map((r) => r.key),
    ["group:a", "group-spacer:b", "group:b", "session:recent:1", "group-spacer:c", "group:c"],
  );
  assert.equal(projectsAdapted[3].project.name, "对话");

  const recentAdapted = adaptDesktopTreeRows(rows, "recent", [chatCwd], "对话");
  assert.equal(recentAdapted[0].key, "top-spacer");
  assert.equal(recentAdapted[4].project.name, "对话");

  const masked = displayDesktopProject({ key: "k", root: chatCwd }, [chatCwd], "对话");
  assert.equal(masked.alias, "对话");
  assert.equal(filterDesktopProjectChoices([{ root: chatCwd }, { root: "D:\\Project\\Pi-Desktop" }], [chatCwd]).length, 1);
});
