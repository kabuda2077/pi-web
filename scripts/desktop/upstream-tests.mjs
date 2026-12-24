#!/usr/bin/env node
/**
 * Runs pi-web's own test suite in an isolated home directory and compares
 * failures against scripts/desktop/upstream-tests.baseline.json.
 *
 * Usage:
 *   node scripts/desktop/upstream-tests.mjs            # exit 1 on new failures
 *   node scripts/desktop/upstream-tests.mjs --update   # rewrite baseline from run
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { withUpstreamTestEnv } from "./upstream-test-env.mjs";

const rootDir = path.resolve(import.meta.dirname, "..", "..");
const baselinePath = path.join(import.meta.dirname, "upstream-tests.baseline.json");
const resultPath = path.join(os.tmpdir(), `pi-desktop-upstream-tests-${process.pid}.jsonl`);
const update = process.argv.includes("--update");

function testCommand(files) {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const command = scripts.test;
  if (!/^node .*--test /.test(command)) {
    throw new Error(`pi-web's test script is no longer a node --test run: ${command}`);
  }
  const reporter = pathToFileURL(path.join(import.meta.dirname, "upstream-reporter.mjs")).href;
  const withReporter = command.replace(
    "--test ",
    `--test --test-force-exit --test-reporter="${reporter}" --test-reporter-destination="${resultPath}" `,
  );
  if (!files) return withReporter;
  return `${withReporter.slice(0, withReporter.indexOf(' "app/'))} ${files.map((f) => `"${f}"`).join(" ")}`;
}

function runTests(files) {
  fs.rmSync(resultPath, { force: true });
  return withUpstreamTestEnv(
    (env) =>
      new Promise((resolve, reject) => {
        const child = spawn(testCommand(files), {
          cwd: rootDir,
          env,
          shell: true,
          stdio: ["ignore", "inherit", "inherit"],
        });
        child.once("error", reject);
        child.once("close", resolve);
      }),
  );
}

function readResults() {
  const failures = [];
  let totals = null;
  for (const line of fs.readFileSync(resultPath, "utf8").split(/\r?\n/)) {
    if (!line) continue;
    const entry = JSON.parse(line);
    if (entry.totals) totals = entry.totals;
    else failures.push(entry);
  }
  fs.rmSync(resultPath, { force: true });
  if (!totals) throw new Error("The test run did not finish: no totals were written");
  return { failures, totals };
}

const keyOf = (failure) => `${failure.file} :: ${failure.name}`;

function countByKey(failures) {
  const counts = new Map();
  for (const failure of failures) counts.set(keyOf(failure), (counts.get(keyOf(failure)) ?? 0) + 1);
  return counts;
}

function readBaseline() {
  try {
    return JSON.parse(fs.readFileSync(baselinePath, "utf8"));
  } catch {
    return { failures: {} };
  }
}

const startedAt = Date.now();
await runTests();
const { failures, totals } = readResults();
const counts = countByKey(failures);
const baseline = readBaseline();
console.log(`\n${totals.passed} passed, ${totals.failed} failed, ${totals.skipped} skipped in ${Math.round((Date.now() - startedAt) / 1000)} s`);

if (update) {
  const known = {};
  for (const key of [...counts.keys()].sort()) {
    known[key] = { count: counts.get(key), why: baseline.failures[key]?.why ?? "" };
  }
  const { version } = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  fs.writeFileSync(baselinePath, `${JSON.stringify({ piWeb: version, node: process.version, failures: known }, null, 2)}\n`);
  console.log(`Baseline rewritten: ${Object.keys(known).length} known failures`);
  process.exit(0);
}

const beyondBaseline = (list, tally) =>
  list.filter((failure) => tally.get(keyOf(failure)) > (baseline.failures[keyOf(failure)]?.count ?? 0));

let fresh = beyondBaseline(failures, counts);
let flaky = [];
if (fresh.length > 0) {
  console.log(`\n${fresh.length} failure(s) outside baseline: re-running affected files`);
  await runTests([...new Set(fresh.map((failure) => failure.file))]);
  const again = readResults().failures;
  const repeated = new Set(beyondBaseline(again, countByKey(again)).map(keyOf));
  flaky = fresh.filter((failure) => !repeated.has(keyOf(failure)));
  fresh = fresh.filter((failure) => repeated.has(keyOf(failure)));
}

const fixed = Object.keys(baseline.failures).filter((key) => (counts.get(key) ?? 0) < baseline.failures[key].count);
console.log(`Known Windows baseline failures: ${failures.length - fresh.length - flaky.length}`);
if (fixed.length > 0) {
  console.log(`\nPassing now (run with --update to prune):`);
  for (const key of fixed) console.log(`  ${key}`);
}
if (flaky.length > 0) {
  console.log(`\nFlaky (passed on retry):`);
  for (const failure of flaky) console.log(`  ${keyOf(failure)}`);
}
if (fresh.length > 0) {
  console.log(`\nNEW failures (${fresh.length}):`);
  for (const failure of fresh) {
    console.log(`  ${keyOf(failure)}\n      ${failure.code} ${failure.message.split("\n")[0].slice(0, 300)}`);
  }
  process.exit(1);
}
console.log("\nNo new failures.");
