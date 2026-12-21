import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { activeTaskCount, categorizeTasks } = await jiti.import("../lib/task-groups.ts");
const { emptySessionUiState } = await jiti.import("../../lib/session-ui-state-shared.ts");

function session(id, modified, extra = {}) {
  return {
    id,
    created: modified,
    modified,
    cwd: "D:/work/app",
    firstMessage: id,
    messageCount: 1,
    ...extra,
  };
}

test("categorizeTasks groups waiting, running, and recent families in descending modified order", () => {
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
  assert.equal(activeTaskCount(activity, sessions), 3);
  const grouped = categorizeTasks(sessions, activity, 1);
  assert.deepEqual(grouped.waiting.map((f) => f.root.id), ["s-wait"]);
  assert.deepEqual(grouped.running.map((f) => f.root.id), ["s-sub", "s-run"]);
  assert.deepEqual(grouped.recent.map((f) => f.root.id), ["s-new"]);
});

test("categorizeTasks folds subagents and side chats into parent families and skips archived recent sessions", () => {
  const sessions = [
    session("parent-run", "2026-12-01T10:00:00Z"),
    session("child-sub", "2026-12-06T10:00:00Z", {
      relation: { kind: "subagent", parentSessionId: "parent-run", description: "Search", status: "running" },
    }),
    session("parent-wait", "2026-12-02T10:00:00Z"),
    session("child-side", "2026-12-05T10:00:00Z", {
      relation: { kind: "side", parentSessionId: "parent-wait" },
    }),
    session("archived-idle", "2026-12-07T10:00:00Z"),
    session("live-idle", "2026-12-04T10:00:00Z"),
  ];
  const activity = {
    runningSessionIds: new Set(["child-sub"]),
    awaitingInputSessionIds: new Set(["child-side"]),
    subagentsActiveSessionIds: new Set(),
  };
  const uiState = {
    ...emptySessionUiState(),
    sessions: {
      "archived-idle": { archivedAt: Date.parse("2026-12-08T00:00:00Z") },
    },
  };

  assert.equal(activeTaskCount(activity, sessions), 2);
  const grouped = categorizeTasks(sessions, activity, 25, uiState);
  assert.deepEqual(grouped.waiting.map((f) => f.root.id), ["parent-wait"]);
  assert.deepEqual(grouped.running.map((f) => f.root.id), ["parent-run"]);
  assert.deepEqual(grouped.recent.map((f) => f.root.id), ["live-idle"]);
});
