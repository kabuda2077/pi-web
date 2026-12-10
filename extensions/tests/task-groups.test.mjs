import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { activeTaskCount, categorizeTasks } = await jiti.import("../lib/task-groups.ts");

function session(id, modified) {
  return { id, modified, cwd: "D:/work/app", firstMessage: id, messageCount: 1 };
}

test("categorizeTasks groups waiting, running, and recent in descending modified order", () => {
  const sessions = [
    session("s-old", "2026-12-01T10:00:00Z"),
    session("s-run", "2026-12-03T10:00:00Z"),
    session("s-wait", "2026-12-02T10:00:00Z"),
    session("s-sub", "2026-12-04T10:00:00Z"),
    session("s-new", "2026-12-05T10:00:00Z"),
  ];
  const activity = {
    runningSessionIds: new Set(["s-run", "s-wait"]),
    awaitingInputSessionIds: new Set(["s-wait"]),
    subagentsActiveSessionIds: new Set(["s-sub"]),
  };

  assert.equal(activeTaskCount(activity), 3);
  const grouped = categorizeTasks(sessions, activity, 1);
  assert.deepEqual(grouped.waiting.map((s) => s.id), ["s-wait"]);
  assert.deepEqual(grouped.running.map((s) => s.id), ["s-sub", "s-run"]);
  assert.deepEqual(grouped.recent.map((s) => s.id), ["s-new"]);
});
