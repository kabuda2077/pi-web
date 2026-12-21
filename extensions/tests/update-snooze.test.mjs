import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  UPDATE_SNOOZE_MS,
  UPDATE_SNOOZE_STORAGE_KEY,
  clearUpdateSnooze,
  formatMegabytes,
  isUpdateSnoozed,
  releaseTagUrl,
  snoozeUpdateVersion,
  updatePercent,
} = await jiti.import("../lib/update-snooze.ts");

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

test("snooze hides only the matching version for 7 days and re-appears for newer releases or after expiry", () => {
  const storage = memoryStorage();
  const t0 = 1_700_000_000_000;
  snoozeUpdateVersion("v0.1.7", storage, t0);

  assert.equal(isUpdateSnoozed("0.1.7", storage, t0 + 1000), true);
  assert.equal(isUpdateSnoozed("v0.1.7", storage, t0 + UPDATE_SNOOZE_MS - 1), true);
  assert.equal(isUpdateSnoozed("0.1.7", storage, t0 + UPDATE_SNOOZE_MS), false);
  assert.equal(isUpdateSnoozed("0.1.8", storage, t0 + 1000), false);

  clearUpdateSnooze(storage);
  assert.equal(isUpdateSnoozed("0.1.7", storage, t0 + 1000), false);
});

test("corrupted snooze storage is ignored cleanly and progress helpers format safely", () => {
  const storage = memoryStorage();
  storage.setItem(UPDATE_SNOOZE_STORAGE_KEY, "{broken json");
  assert.equal(isUpdateSnoozed("0.1.7", storage, Date.now()), false);

  assert.equal(updatePercent(25, 100), 25);
  assert.equal(updatePercent(120, 100), 100);
  assert.equal(updatePercent(10, null), null);
  assert.equal(formatMegabytes(0), "0.0 MB");
  assert.equal(formatMegabytes(25.5 * 1024 * 1024), "25.5 MB");
  assert.equal(releaseTagUrl("v0.1.7"), "https://github.com/kabuda2077/pi-web/releases/tag/desktop-v0.1.7");
});
