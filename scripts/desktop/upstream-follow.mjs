#!/usr/bin/env node
/**
 * Previews the impact of merging a new upstream pi-web tag before running
 * `git merge <tag>`. Reports:
 *   - Upstream commit summary (to spot overlapping product features)
 *   - Overlapping modified files (split into deterministic keep-ours vs code conflicts)
 *   - Watched runtime & CSS contracts changed upstream
 *   - Runtime dependency / Node engine drift vs packaged stage.mjs runtime
 *   - Newly added upstream GitHub workflows (to disable in GitHub Actions after merge)
 *   - Explicit human decision gate reminder per extensions/README.md
 *
 * Usage:
 *   node scripts/desktop/upstream-follow.mjs <new-tag>
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import semver from "semver";
import { NODE_RUNTIME } from "./stage.mjs";

const targetTag = process.argv[2];
if (!targetTag) {
  console.error("Usage: node scripts/desktop/upstream-follow.mjs <upstream-tag>");
  process.exit(1);
}

const rootDir = path.resolve(import.meta.dirname, "..", "..");
const meta = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "upstream-meta.json"), "utf8"));
const git = (...args) => execFileSync("git", args, { cwd: rootDir, encoding: "utf8" }).trim();
const gitTry = (...args) => {
  try {
    return git(...args);
  } catch {
    return "";
  }
};

const oldTag = meta.upstreamTag;
const isOwned = (file) => (meta.ownedPrefixes ?? []).some((prefix) => file.startsWith(prefix));
const alwaysKeepOurs = new Set(meta.mergePolicy?.alwaysKeepOurs ?? []);
const allowedDeleted = new Set(Object.keys(meta.allowedDeletedUpstreamFiles ?? {}));
const policyDoc = meta.mergePolicy?.policyDoc ?? "extensions/README.md";

const ourTouched = new Set(
  git("diff", "--name-only", oldTag, "HEAD")
    .split(/\r?\n/)
    .filter((file) => file && !isOwned(file)),
);

const upstreamStatusLines = git("diff", "--name-status", oldTag, targetTag)
  .split(/\r?\n/)
  .filter(Boolean);

const upstreamChanged = new Set();
const newUpstreamWorkflows = [];
for (const line of upstreamStatusLines) {
  const parts = line.split("\t");
  const code = parts[0];
  const file = code.startsWith("R") || code.startsWith("C") ? parts[2] : parts[1];
  if (!file) continue;
  upstreamChanged.add(file);
  if (code === "A" && file.startsWith(".github/workflows/") && !file.startsWith(".github/workflows/desktop-")) {
    newUpstreamWorkflows.push(file);
  }
}

const overlaps = [...ourTouched].filter((file) => upstreamChanged.has(file)).sort();
const deterministicOverlaps = overlaps.filter((file) => alwaysKeepOurs.has(file) || allowedDeleted.has(file));
const reviewOverlaps = overlaps.filter((file) => !alwaysKeepOurs.has(file) && !allowedDeleted.has(file));
const contractHits = (meta.watchedContracts ?? []).filter((file) => upstreamChanged.has(file));

// Check upstream commits summary
const commitLines = gitTry("log", "--no-merges", "--oneline", `${oldTag}..${targetTag}`)
  .split(/\r?\n/)
  .filter(Boolean);

// Check package.json runtime / dependency drift
const readPkgAt = (ref) => {
  const raw = gitTry("show", `${ref}:package.json`);
  return raw ? JSON.parse(raw) : null;
};
const oldPkg = readPkgAt(oldTag);
const newPkg = readPkgAt(targetTag);
const runtimeAlerts = [];

if (oldPkg && newPkg) {
  const oldNode = oldPkg.engines?.node ?? "";
  const newNode = newPkg.engines?.node ?? "";
  if (oldNode !== newNode) {
    runtimeAlerts.push(`engines.node changed: "${oldNode}" -> "${newNode}" (bundled stage.mjs Node: ${NODE_RUNTIME.version})`);
  }
  if (newNode && !semver.satisfies(NODE_RUNTIME.version, newNode)) {
    runtimeAlerts.push(
      `BUNDLED NODE MISMATCH: stage.mjs pins Node ${NODE_RUNTIME.version}, which does NOT satisfy upstream engines.node "${newNode}"`,
    );
  }

  const oldDeps = oldPkg.dependencies ?? {};
  const newDeps = newPkg.dependencies ?? {};
  for (const key of ["next", "node-pty", "@earendil-works/pi-coding-agent"]) {
    if (oldDeps[key] !== newDeps[key]) {
      runtimeAlerts.push(`dependency ${key}: ${oldDeps[key] ?? "(none)"} -> ${newDeps[key] ?? "(removed)"}`);
    }
  }
  const addedDeps = Object.keys(newDeps).filter((key) => !Object.prototype.hasOwnProperty.call(oldDeps, key));
  if (addedDeps.length > 0) {
    runtimeAlerts.push(`new runtime dependencies: ${addedDeps.join(", ")}`);
  }
}

console.log(`Upstream follow preview: ${oldTag} -> ${targetTag}`);
console.log(`Upstream commits (non-merge): ${commitLines.length}`);
console.log(`Upstream changed files: ${upstreamChanged.size}`);
console.log(`Our touched upstream files: ${ourTouched.size}\n`);

console.log("Upstream commit highlights (up to 25):");
if (commitLines.length === 0) {
  console.log("  (none)");
} else {
  for (const line of commitLines.slice(0, 25)) console.log(`  - ${line}`);
  if (commitLines.length > 25) console.log(`  ... and ${commitLines.length - 25} more commits`);
}

console.log("\nOverlapping code/config files (potential merge conflicts):");
if (reviewOverlaps.length === 0) console.log("  (none)");
else for (const file of reviewOverlaps) console.log(`  - ${file}`);

console.log("\nDeterministic overlaps (keep-ours / registered-deleted policy):");
if (deterministicOverlaps.length === 0) console.log("  (none)");
else {
  for (const file of deterministicOverlaps) {
    const mode = allowedDeleted.has(file) ? "keep deleted (git rm)" : "keep ours";
    console.log(`  - ${file} [${mode}]`);
  }
}

console.log("\nWatched runtime & CSS contracts changed upstream:");
if (contractHits.length === 0) console.log("  (none)");
else for (const file of contractHits) console.log(`  - ${file}`);

console.log("\nRuntime / dependency alerts:");
if (runtimeAlerts.length === 0) console.log("  (none)");
else for (const alert of runtimeAlerts) console.log(`  - ${alert}`);

console.log("\nNew upstream GitHub workflows (disable in GitHub Actions after merge; do NOT delete files):");
if (newUpstreamWorkflows.length === 0) console.log("  (none)");
else for (const wf of newUpstreamWorkflows) console.log(`  - ${wf}`);

const needsDecisionGate =
  reviewOverlaps.length > 0 ||
  contractHits.length > 0 ||
  runtimeAlerts.length > 0 ||
  newUpstreamWorkflows.length > 0;

console.log("\n======================================================================");
if (needsDecisionGate) {
  console.log(`DECISION GATE: STOP AND REPORT TO THE USER BEFORE RUNNING \`git merge ${targetTag}\`.`);
  console.log(`Read ${policyDoc}: present upstream highlights, conflicts/contracts/trade-offs,`);
  console.log("and your clear recommendation, then wait for user confirmation before merging.");
} else {
  console.log(`Clean preview: still check ${policyDoc} for any product overlap before merging.`);
}
console.log("======================================================================");
console.log(`Follow full merge & post-merge steps in ${policyDoc}.`);
