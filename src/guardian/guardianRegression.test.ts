import test from "node:test";
import assert from "node:assert/strict";
import { RegressionGuard, type TestResult } from "./regression";

const BASELINE_COMMIT = "41d1314";

function baselineOf(results: TestResult[]) {
  return { commit: BASELINE_COMMIT, recordedAt: "2026-12-01T00:00:00.000Z", results };
}

const BASELINE: TestResult[] = [
  { name: "hallway renders", outcome: "pass" },
  { name: "worldController disposes rooms", outcome: "pass" },
  { name: "auth gate restricts /distribution", outcome: "pass" },
  { name: "flaky upstream check", outcome: "fail" },
];

function guard() {
  const g = new RegressionGuard();
  g.setBaseline(baselineOf(BASELINE));
  return g;
}

test("clean run against baseline is release-ready", () => {
  const g = guard();
  const report = g.compare("abc123", [
    { name: "hallway renders", outcome: "pass" },
    { name: "worldController disposes rooms", outcome: "pass" },
    { name: "auth gate restricts /distribution", outcome: "pass" },
    { name: "flaky upstream check", outcome: "pass" },
  ]);
  assert.equal(report.releaseReady, true);
  assert.deepEqual(report.confirmedRegressions, []);
  assert.deepEqual(report.removedTests, []);
});

test("a baseline pass that now fails is a confirmed regression", () => {
  const g = guard();
  const report = g.compare("abc123", [
    { name: "hallway renders", outcome: "pass" },
    {
      name: "worldController disposes rooms",
      outcome: "fail",
      errorMessage: "room textures retained",
    },
    { name: "auth gate restricts /distribution", outcome: "pass" },
    { name: "flaky upstream check", outcome: "pass" },
  ]);
  assert.equal(report.releaseReady, false);
  assert.deepEqual(report.confirmedRegressions, ["worldController disposes rooms"]);
});

test("failures that already failed in the baseline are existing failures", () => {
  const g = guard();
  const report = g.compare("abc123", [
    { name: "hallway renders", outcome: "pass" },
    { name: "worldController disposes rooms", outcome: "pass" },
    { name: "auth gate restricts /distribution", outcome: "pass" },
    { name: "flaky upstream check", outcome: "fail", errorMessage: "same as before" },
  ]);
  assert.equal(report.releaseReady, true);
  const classification = report.failures.find((f) => f.name === "flaky upstream check");
  assert.equal(classification?.classification, "existing");
});

test("a failure that passes on retry is classified flaky, not a regression", () => {
  const g = guard();
  const report = g.compare("abc123", [
    { name: "hallway renders", outcome: "fail", passedOnRetry: true },
    { name: "worldController disposes rooms", outcome: "pass" },
    { name: "auth gate restricts /distribution", outcome: "pass" },
    { name: "flaky upstream check", outcome: "pass" },
  ]);
  const classification = report.failures.find((f) => f.name === "hallway renders");
  assert.equal(classification?.classification, "flaky");
  assert.equal(report.releaseReady, true);
});

test("infrastructure-shaped failures are classified as environment issues", () => {
  const g = guard();
  const report = g.compare("abc123", [
    {
      name: "auth gate restricts /distribution",
      outcome: "fail",
      errorMessage: "Error: connect ECONNREFUSED 127.0.0.1:4173",
    },
    { name: "hallway renders", outcome: "pass" },
    { name: "worldController disposes rooms", outcome: "pass" },
    { name: "flaky upstream check", outcome: "pass" },
  ]);
  const classification = report.failures.find(
    (f) => f.name === "auth gate restricts /distribution",
  );
  assert.equal(classification?.classification, "environment");
});

test("removed critical-path tests block release readiness", () => {
  const g = guard();
  const report = g.compare("abc123", [
    { name: "hallway renders", outcome: "pass" },
    { name: "worldController disposes rooms", outcome: "pass" },
    { name: "auth gate restricts /distribution", outcome: "pass" },
  ]);
  assert.deepEqual(report.removedTests, ["flaky upstream check"]);
  assert.equal(report.releaseReady, false);
});

test("compare without a baseline refuses to run", () => {
  const g = new RegressionGuard();
  assert.throws(() => g.compare("abc123", []), /no baseline recorded/);
});

test("a waiver without evidence is refused; evidence unlocks it", () => {
  const g = guard();
  assert.throws(
    () => g.acceptWaiver("worldController disposes rooms", "moved to next release", []),
    /evidence required/,
  );
  const waiver = g.acceptWaiver("worldController disposes rooms", "moved to next release", [
    "issue #31 tracks the fix",
  ]);
  assert.deepEqual(waiver.evidence, ["issue #31 tracks the fix"]);
  assert.equal(g.getWaiver("worldController disposes rooms")?.reason, "moved to next release");
});
