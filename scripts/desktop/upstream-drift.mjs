#!/usr/bin/env node
/**
 * Architectural boundary check against the synced upstream tag.
 *
 * Enforces the invariants that keep `git merge <upstream-tag>` predictable:
 *   1. Forbidden core files (lib/, hooks/, bin/, SessionTree.tsx, upstream CSS)
 *      are never modified directly.
 *   2. Every modified upstream file must be explicitly registered with a clear
 *      reason in `scripts/desktop/upstream-meta.json` (`allowedUpstreamFiles`).
 *   3. No unregistered additions, deletions, or renames outside `ownedPrefixes`
 *      (intentional deletions must be registered in `allowedDeletedUpstreamFiles`).
 *
 * Hunk counts, line totals, and soft bloat warnings (`warnHunkThreshold`) are
 * reported as visibility metrics.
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
  return (meta.ownedPrefixes ?? []).some((prefix) => file.startsWith(prefix));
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

const allowed = meta.allowedUpstreamFiles ?? {};
const allowedDeleted = meta.allowedDeletedUpstreamFiles ?? {};
const alwaysKeepOurs = new Set(meta.mergePolicy?.alwaysKeepOurs ?? []);
const warnHunkThreshold = Number(meta.mergePolicy?.warnHunkThreshold ?? 10);

const modifiedUpstream = [];
const addedNonOwned = [];
const deletedUpstream = [];
const renamedUpstream = [];

for (const line of statusLines) {
  const parts = line.split("\t");
  const code = parts[0];
  if (code.startsWith("R") || code.startsWith("C")) {
    const [, fromFile, toFile] = parts;
    if (!isOwned(fromFile) || !isOwned(toFile)) {
      renamedUpstream.push({ code, fromFile, toFile });
    }
    continue;
  }
  const file = parts[1];
  if (!file || isOwned(file)) continue;
  if (code === "M") modifiedUpstream.push(file);
  else if (code === "A") addedNonOwned.push(file);
  else if (code === "D") deletedUpstream.push(file);
}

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
  const keepOurs = alwaysKeepOurs.has(file);
  const bloated = !keepOurs && warnHunkThreshold > 0 && hunks > warnHunkThreshold;
  return { file, hunks, lines, forbidden, registered, keepOurs, bloated };
});

rows.sort((a, b) => b.hunks - a.hunks || b.lines - a.lines);

const violations = [];
const warnings = [];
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
  } else if (row.keepOurs) {
    status = "ok (keep-ours)";
  } else if (row.bloated) {
    status = "ok (high-hunks)";
    warnings.push(`${row.file} has ${row.hunks} hunks (> ${warnHunkThreshold}): avoid adding more logic here`);
  }
  console.log(
    `${row.file.padEnd(36)} ${String(row.hunks).padStart(6)} ${String(row.lines).padStart(7)}  ${status}`,
  );
}

for (const file of addedNonOwned) {
  violations.push(`${file} was added outside ownedPrefixes (move into owned directory or register prefix)`);
}

for (const file of deletedUpstream) {
  if (!Object.prototype.hasOwnProperty.call(allowedDeleted, file)) {
    violations.push(
      `${file} was deleted from upstream (avoid deleting upstream files to prevent modify/delete conflicts; disable workflows in GitHub Actions instead, or register in allowedDeletedUpstreamFiles)`,
    );
  }
}

for (const entry of renamedUpstream) {
  violations.push(`${entry.fromFile} -> ${entry.toFile} (${entry.code}) renames/copies outside ownedPrefixes`);
}

console.log(
  `\nUpstream files modified: ${rows.length} | registered deletions: ${deletedUpstream.filter((f) => Object.prototype.hasOwnProperty.call(allowedDeleted, f)).length} | total hunks: ${totalHunks} | changed lines: ${totalLines}`,
);

if (warnings.length > 0) {
  console.log(`\nBloat warnings (non-blocking):`);
  for (const warning of warnings) console.log(`  - ${warning}`);
}

if (violations.length > 0) {
  console.error(`\nUpstream boundary check FAILED:\n  - ${violations.join("\n  - ")}`);
  process.exit(1);
}
