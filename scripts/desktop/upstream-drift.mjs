#!/usr/bin/env node
/**
 * Measures how far modified upstream files have drifted from the synced
 * upstream tag, splitting cosmetic edits (styles/tokens) from structural edits
 * (logic/JSX/hooks). Fails if any file crosses the structural threshold so this
 * branch never silently turns into a heavy unmergeable fork.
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

const COSMETIC = /className=|style=\{|var\(--|^\s*(?:import\s+["']@\/extensions\/styles\/|\/\*\*?|\/\/|\*)/;

function isOwned(file) {
  return meta.ownedPrefixes.some((prefix) => file.startsWith(prefix));
}

const baseline = process.argv[2] || meta.upstreamTag;
const statusLines = git("diff", "--name-status", baseline)
  .split(/\r?\n/)
  .filter(Boolean);

const modifiedUpstream = statusLines
  .filter((line) => line.startsWith("M\t"))
  .map((line) => line.slice(2))
  .filter((file) => !isOwned(file));

const rows = modifiedUpstream.map((file) => {
  const diff = git("diff", "-U0", baseline, "--", file);
  let cosmetic = 0;
  let structural = 0;
  for (const line of diff.split(/\r?\n/)) {
    if (!/^[+-]/.test(line) || /^(?:\+\+\+|---)/.test(line)) continue;
    const body = line.slice(1).trim();
    if (!body) continue;
    if (COSMETIC.test(body)) cosmetic += 1;
    else structural += 1;
  }
  return { file, cosmetic, structural, total: cosmetic + structural };
});

rows.sort((a, b) => b.structural - a.structural);

const { maxStructuralPerFile, maxTotalStructural } = meta.driftLimits;
let totalCosmetic = 0;
let totalStructural = 0;
const violations = [];

console.log(`Upstream baseline: ${baseline}`);
console.log(`${"file".padEnd(40)} ${"total".padStart(6)} ${"cosmetic".padStart(9)} ${"structural".padStart(11)}  status`);
for (const row of rows) {
  totalCosmetic += row.cosmetic;
  totalStructural += row.structural;
  const over = row.structural > maxStructuralPerFile;
  if (over) violations.push(`${row.file} (${row.structural} > ${maxStructuralPerFile})`);
  console.log(
    `${row.file.padEnd(40)} ${String(row.total).padStart(6)} ${String(row.cosmetic).padStart(9)} ${String(row.structural).padStart(11)}  ${over ? "OVER LIMIT" : "ok"}`,
  );
}

console.log(`\nUpstream files modified: ${rows.length} | cosmetic: ${totalCosmetic} | structural: ${totalStructural} (limit ${maxTotalStructural})`);

if (totalStructural > maxTotalStructural) {
  violations.push(`total structural drift (${totalStructural} > ${maxTotalStructural})`);
}

if (violations.length > 0) {
  console.error(`\nDrift guardrail FAILED:\n  - ${violations.join("\n  - ")}`);
  process.exit(1);
}
