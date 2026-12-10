#!/usr/bin/env node
/**
 * Previews the impact of merging a new upstream pi-web tag before running
 * `git merge <tag>`. Lists overlaps with our modified upstream files and our
 * watched runtime contracts.
 *
 * Usage:
 *   node scripts/desktop/upstream-follow.mjs <new-tag>
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const targetTag = process.argv[2];
if (!targetTag) {
  console.error("Usage: node scripts/desktop/upstream-follow.mjs <upstream-tag>");
  process.exit(1);
}

const rootDir = path.resolve(import.meta.dirname, "..", "..");
const meta = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "upstream-meta.json"), "utf8"));
const git = (...args) => execFileSync("git", args, { cwd: rootDir, encoding: "utf8" }).trim();

const oldTag = meta.upstreamTag;
const isOwned = (file) => meta.ownedPrefixes.some((prefix) => file.startsWith(prefix));

const ourTouched = new Set(
  git("diff", "--name-only", oldTag, "HEAD")
    .split(/\r?\n/)
    .filter((file) => file && !isOwned(file)),
);

const upstreamChanged = new Set(
  git("diff", "--name-only", oldTag, targetTag)
    .split(/\r?\n/)
    .filter(Boolean),
);

const overlaps = [...ourTouched].filter((file) => upstreamChanged.has(file)).sort();
const contractHits = meta.watchedContracts.filter((file) => upstreamChanged.has(file));

console.log(`Upstream follow preview: ${oldTag} -> ${targetTag}`);
console.log(`Upstream changed files: ${upstreamChanged.size}`);
console.log(`Our touched upstream files: ${ourTouched.size}\n`);

console.log("Overlapping files (potential merge conflicts):");
if (overlaps.length === 0) console.log("  (none)");
else for (const file of overlaps) console.log(`  - ${file}`);

console.log("\nWatched runtime contracts changed upstream:");
if (contractHits.length === 0) console.log("  (none)");
else for (const file of contractHits) console.log(`  - ${file}`);

console.log(`\nNext steps:`);
console.log(`  1. git merge ${targetTag}`);
console.log(`  2. Update scripts/desktop/upstream-meta.json -> upstreamTag: "${targetTag}"`);
console.log(`  3. npm.cmd ci`);
console.log(`  4. node scripts/desktop/upstream-drift.mjs`);
console.log(`  5. node scripts/desktop/upstream-tests.mjs`);
