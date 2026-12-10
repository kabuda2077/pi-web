#!/usr/bin/env node
/**
 * Architectural boundary check against the synced upstream tag.
 *
 * Instead of arbitrary line-count caps, this enforces the two invariants that
 * actually keep `git merge <upstream-tag>` effortless:
 *   1. Forbidden core files (lib/, hooks/, bin/, SessionTree.tsx, upstream CSS)
 *      are never modified directly.
 *   2. Every modified upstream file must be explicitly registered with a clear
 *      reason in `scripts/desktop/upstream-meta.json`.
 *
 * Hunk counts and line totals are reported as visibility metrics.
 *
 * Usage:
 *   node scripts/desktop/upstream-drift.mjs [baseline-ref]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..", "..");
const meta = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "upstream-meta.json"), "utf8"));
const git = (...args) => execFileSync("git", args, { cwd: rootDir, encoding: "utf8" }).trim();

function isOwned(file) {
  return meta.ownedPrefixes.some((prefix) => file.startsWith(prefix));
}

function isForbidden(file) {
  return (meta.forbiddenUpstreamPrefixes ?? []).some((prefix) =>
    prefix.endsWith("/") ? file.startsWith(prefix) : file === prefix,
  );
}

const baseline = process.argv[2] || meta.upstreamTag;
const statusLines = git("diff", "--name-status", baseline)
  .split(/\r?\n/)
  .filter(Boolean);

const modifiedUpstream = statusLines
  .filter((line) => line.startsWith("M\t"))
  .map((line) => line.slice(2))
  .filter((file) => !isOwned(file));

const allowed = meta.allowedUpstreamFiles ?? {};

const rows = modifiedUpstream.map((file) => {
  const diff = git("diff", "-U0", baseline, "--", file);
  let hunks = 0;
  let lines = 0;
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("@@ ")) {
      hunks += 1;
      continue;
    }
    if (!/^[+-]/.test(line) || /^(?:\+\+\+|---)/.test(line)) continue;
    if (line.slice(1).trim()) lines += 1;
  }
  const forbidden = isForbidden(file);
  const registered = Object.prototype.hasOwnProperty.call(allowed, file);
  return { file, hunks, lines, forbidden, registered };
});

rows.sort((a, b) => b.hunks - a.hunks || b.lines - a.lines);

const violations = [];
let totalHunks = 0;
let totalLines = 0;

console.log(`Upstream baseline: ${baseline}`);
console.log(`${"file".padEnd(36)} ${"hunks".padStart(6)} ${"lines".padStart(7)}  status`);
for (const row of rows) {
  totalHunks += row.hunks;
  totalLines += row.lines;
  let status = "ok";
  if (row.forbidden) {
    status = "FORBIDDEN";
    violations.push(`${row.file} is in forbiddenUpstreamPrefixes`);
  } else if (!row.registered) {
    status = "UNREGISTERED";
    violations.push(`${row.file} is not registered in allowedUpstreamFiles`);
  }
  console.log(
    `${row.file.padEnd(36)} ${String(row.hunks).padStart(6)} ${String(row.lines).padStart(7)}  ${status}`,
  );
}

console.log(`\nUpstream files modified: ${rows.length} | total hunks: ${totalHunks} | changed lines: ${totalLines}`);

if (violations.length > 0) {
  console.error(`\nUpstream boundary check FAILED:\n  - ${violations.join("\n  - ")}`);
  process.exit(1);
}
