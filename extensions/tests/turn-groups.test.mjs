import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  buildTurnTrackItems,
  formatTurnStamp,
  layoutTurnTrack,
  localDayKey,
  trackItemContainsTurn,
} = await jiti.import("../lib/turn-groups.ts");

function ts(iso) {
  return Date.parse(iso);
}

test("keeps conversations with <= 8 turns fully expanded even across multiple days", () => {
  const turns = [
    { index: 0, number: 1, timestamp: ts("2026-12-08T09:00:00+08:00") },
    { index: 1, number: 2, timestamp: ts("2026-12-08T10:00:00+08:00") },
    { index: 2, number: 3, timestamp: ts("2026-12-09T11:00:00+08:00") },
    { index: 3, number: 4, timestamp: ts("2026-12-10T14:00:00+08:00") },
  ];
  const items = buildTurnTrackItems(turns);
  assert.equal(items.length, 4);
  assert.ok(items.every((item) => item.kind === "turn"));
});

test("folds earlier multi-turn days into groups while keeping latest day expanded", () => {
  const turns = [
    // Dec 7: 3 turns -> 1 group
    { index: 0, number: 1, timestamp: ts("2026-12-07T09:10:00+08:00") },
    { index: 1, number: 2, timestamp: ts("2026-12-07T11:20:00+08:00") },
    { index: 2, number: 3, timestamp: ts("2026-12-07T16:30:00+08:00") },
    // Dec 8: 1 turn -> stays single turn
    { index: 3, number: 4, timestamp: ts("2026-12-08T10:00:00+08:00") },
    // Dec 9: 3 turns -> 1 group
    { index: 4, number: 5, timestamp: ts("2026-12-09T09:00:00+08:00") },
    { index: 5, number: 6, timestamp: ts("2026-12-09T14:00:00+08:00") },
    { index: 6, number: 7, timestamp: ts("2026-12-09T19:30:00+08:00") },
    // Dec 10 (latest day): 3 turns -> expanded individually
    { index: 7, number: 8, timestamp: ts("2026-12-10T10:00:00+08:00") },
    { index: 8, number: 9, timestamp: ts("2026-12-10T11:00:00+08:00") },
    { index: 9, number: 10, timestamp: ts("2026-12-10T15:00:00+08:00") },
  ];

  const items = buildTurnTrackItems(turns);
  assert.equal(items.length, 6);
  assert.equal(items[0].kind, "group");
  assert.deepEqual(items[0].turnIndices, [0, 1, 2]);
  assert.equal(trackItemContainsTurn(items[0], 2), true);
  assert.equal(items[1].kind, "turn");
  assert.equal(items[1].number, 4);
  assert.equal(items[2].kind, "group");
  assert.deepEqual(items[2].turnIndices, [4, 5, 6]);
  assert.equal(items[3].kind, "turn");
  assert.equal(items[4].kind, "turn");
  assert.equal(items[5].kind, "turn");

  const { centers, totalHeight } = layoutTurnTrack(items, 200);
  assert.equal(centers.length, 6);
  assert.ok(totalHeight > 20);
  for (let i = 1; i < centers.length; i += 1) {
    assert.ok(centers[i] > centers[i - 1]);
  }
});

test("formatTurnStamp omits date on latest day and includes MM/DD on earlier days", () => {
  const latestTs = ts("2026-12-10T15:38:00+08:00");
  const earlierTs = ts("2026-12-09T09:05:00+08:00");
  const refDay = localDayKey(latestTs);
  assert.match(formatTurnStamp(latestTs, refDay), /^\d{2}:\d{2}$/);
  assert.match(formatTurnStamp(earlierTs, refDay), /^\d{2}\/\d{2} \d{2}:\d{2}$/);
});
