/**
 * RADARMe — Guardian regression gate runner.
 *
 * Runs the architecture contract suites, compares the results against the
 * recorded baseline (docs/guardian/regression-baseline.json) using the gate
 * logic in src/guardian/regressionGate.ts, and exits non-zero on a confirmed
 * regression or a removed critical-path test. Failing tests are never
 * rewritten to make the gate green.
 *
 * Usage:
 *   node scripts/guardian-regression-gate.mjs            # gate against baseline
 *   node scripts/guardian-regression-gate.mjs --record   # record a new baseline
 */

import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const BASELINE_PATH = join(ROOT, "docs", "guardian", "regression-baseline.json");
const RECORD = process.argv.includes("--record");

// Bundle the gate logic (TypeScript) with the esbuild that ships with Vite,
// the same way scripts/run-contract-tests.mjs runs the contract suites.
const cacheDir = join(ROOT, "node_modules", ".cache");
await mkdir(cacheDir, { recursive: true });
const gatePath = join(cacheDir, "guardian-regression-gate.mjs");
await build({
  stdin: {
    contents: `export * from "./src/guardian/regressionGate";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  outfile: gatePath,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  logLevel: "warning",
});
const gate = await import(pathToFileURL(gatePath).href);

let tap;
try {
  tap = execFileSync("node", ["scripts/run-contract-tests.mjs"], {
    encoding: "utf8",
    cwd: ROOT,
    maxBuffer: 64 * 1024 * 1024,
  });
} catch (error) {
  // The suite runner exits non-zero when any suite fails; its stdout still
  // carries the full TAP stream.
  tap = error.stdout ?? "";
}

const results = gate.parseTapResults(tap);
if (results.length === 0) {
  console.error("Guardian regression gate: no test results parsed from the contract runner.");
  process.exit(2);
}

if (RECORD) {
  const baseline = {
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim().slice(0, 12),
    recordedAt: new Date().toISOString(),
    results,
  };
  await writeFile(BASELINE_PATH, JSON.stringify(baseline, null, 2) + "\n");
  console.log(`Guardian baseline recorded: ${results.length} tests at ${baseline.commit}.`);
  process.exit(0);
}

let baseline;
try {
  baseline = JSON.parse(await readFile(BASELINE_PATH, "utf8"));
} catch {
  console.error(
    `Guardian regression gate: ${relative(ROOT, BASELINE_PATH)} is missing or unreadable. ` +
      "Record a baseline on a verified commit first: npm run guardian:record-baseline",
  );
  process.exit(2);
}

let report;
try {
  report = gate.evaluateGate(baseline, results);
} catch (error) {
  console.error(`Guardian regression gate: ${error.message}`);
  process.exit(2);
}

console.log(
  `Guardian regression gate: ${report.totalTests} tests compared at ${report.comparedAt}`,
);
if (report.confirmedRegressions.length > 0) {
  console.error(`Confirmed regressions (${report.confirmedRegressions.length}):`);
  for (const name of report.confirmedRegressions) console.error(`  - ${name}`);
}
if (report.removedTests.length > 0) {
  console.error(`Removed critical-path tests (${report.removedTests.length}):`);
  for (const name of report.removedTests) console.error(`  - ${name}`);
}
if (report.existingFailures.length > 0) {
  console.log(`Existing failures (in baseline, not gating): ${report.existingFailures.length}`);
}
if (report.newTests.length > 0) {
  console.log(`New tests: ${report.newTests.length}`);
}

if (!report.releaseReady) {
  console.error("Guardian regression gate: FAILED — release not ready.");
  process.exit(1);
}
console.log("Guardian regression gate: PASSED — no confirmed regressions, no removed tests.");
