import test from "node:test";
import assert from "node:assert/strict";
import { RegressionGuard, type TestResult } from "./regression";
import { OwnerAllowlist } from "./permissions";
import type { ApprovalRecord } from "./types";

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

const OWNERS = new OwnerAllowlist(["rem"]);

function waiverApproval(overrides: Partial<ApprovalRecord> = {}): ApprovalRecord {
  return {
    id: "gappr-w1",
    taskId: "gtask-regression-1",
    operation: "regression.waiver",
    scope: "waive worldController disposes rooms until fix lands",
    approvedBy: "rem",
    approvedAt: "2026-12-18T00:00:00.000Z",
    expiresAt: "2026-12-19T00:00:00.000Z",
    grantedTo: "guardian.regression",
    ...overrides,
  };
}

function guard() {
  const g = new RegressionGuard(OWNERS);
  g.setBaseline(baselineOf(BASELINE));
  return g;
}

function acceptWaiver(g: RegressionGuard, overrides: Partial<ApprovalRecord> = {}) {
  const approval = waiverApproval(overrides);
  g.approvals.record(approval, { now: "2026-12-18T06:00:00.000Z" });
  return g.acceptWaiver({
    test: "worldController disposes rooms",
    reason: "moved to next release",
    evidence: ["issue #31 tracks the fix"],
    expiresAt: "2026-12-20T00:00:00.000Z",
    approval,
    at: "2026-12-18T06:00:00.000Z",
  });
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
  const g = new RegressionGuard(OWNERS);
  assert.throws(() => g.compare("abc123", []), /no baseline recorded/);
});

test("a valid waiver clears release readiness but keeps the failure visible", () => {
  const g = guard();
  const waived = acceptWaiver(g);
  assert.equal(waived.approvedBy, "rem");
  const report = g.compare(
    "abc123",
    BASELINE.map((r) =>
      r.name === "worldController disposes rooms" ? { ...r, outcome: "fail" as const } : r,
    ),
    "2026-12-18T12:00:00.000Z",
  );
  assert.equal(report.releaseReady, true);
  assert.deepEqual(report.waivedFailures, [
    { name: "worldController disposes rooms", waiverId: "gwaiver-worldController disposes rooms" },
  ]);
  const classification = report.failures.find((f) => f.name === "worldController disposes rooms");
  assert.equal(classification?.classification, "confirmedRegression");
  assert.ok(report.confirmedRegressions.includes("worldController disposes rooms"));
});

test("an unwaived confirmed regression still blocks release", () => {
  const g = guard();
  const report = g.compare(
    "abc123",
    [
      { name: "hallway renders", outcome: "pass" },
      { name: "worldController disposes rooms", outcome: "fail" },
      { name: "auth gate restricts /distribution", outcome: "pass" },
      { name: "flaky upstream check", outcome: "pass" },
    ],
    "2026-12-18T12:00:00.000Z",
  );
  assert.equal(report.releaseReady, false);
  assert.deepEqual(report.waivedFailures, []);
});

test("an expired waiver cannot suppress a regression alert", () => {
  const g = guard();
  acceptWaiver(g);
  const report = g.compare(
    "abc123",
    [
      { name: "hallway renders", outcome: "pass" },
      { name: "worldController disposes rooms", outcome: "fail" },
      { name: "auth gate restricts /distribution", outcome: "pass" },
      { name: "flaky upstream check", outcome: "pass" },
    ],
    "2026-12-25T12:00:00.000Z",
  );
  assert.equal(report.releaseReady, false);
  assert.deepEqual(report.waivedFailures, []);
  assert.equal(report.expiredWaivers.length, 1);
});

test("a waiver without an authenticated owner approval is refused", () => {
  const g = guard();
  const unregistered = waiverApproval();
  assert.throws(
    () =>
      g.acceptWaiver({
        test: "worldController disposes rooms",
        reason: "r",
        evidence: ["e"],
        expiresAt: "2026-12-20T00:00:00.000Z",
        approval: unregistered,
        at: "2026-12-18T06:00:00.000Z",
      }),
    /approval refused/,
  );

  const stranger = waiverApproval({ approvedBy: "mallory" });
  assert.equal(g.approvals.record(stranger, { now: "2026-12-18T06:00:00.000Z" }).ok, false);

  const agent = waiverApproval({ approvedBy: "guardian.core" });
  assert.equal(g.approvals.record(agent, { now: "2026-12-18T06:00:00.000Z" }).ok, false);
});

test("a waiver approval is single-use and operation-specific", () => {
  const g = guard();
  acceptWaiver(g);
  const replay = g.approvals.use("gappr-w1", {
    taskId: "gtask-regression-1",
    operation: "regression.waiver",
    requester: "guardian.regression",
  });
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.reason, "approval_already_used");

  const wrongOperation = g.approvals.use("gappr-w2", {
    taskId: "gtask-regression-1",
    operation: "cache.applyCleanupManifest",
    requester: "guardian.regression",
  });
  assert.equal(wrongOperation.ok, false);
  if (!wrongOperation.ok) assert.equal(wrongOperation.reason, "unknown_approval");
});

test("a waiver without evidence is refused", () => {
  const g = guard();
  const approval = waiverApproval({ id: "gappr-w3" });
  g.approvals.record(approval, { now: "2026-12-18T06:00:00.000Z" });
  assert.throws(
    () =>
      g.acceptWaiver({
        test: "worldController disposes rooms",
        reason: "r",
        evidence: [],
        expiresAt: "2026-12-20T00:00:00.000Z",
        approval,
        at: "2026-12-18T06:00:00.000Z",
      }),
    /evidence required/,
  );
});

test("waiver acceptances and refusals are audited", () => {
  const g = guard();
  acceptWaiver(g);
  const trail = g.waiverAudit();
  assert.equal(trail.filter((entry) => entry.outcome === "accepted").length, 1);
  assert.ok(trail.every((entry) => entry.action === "waiver.accept"));
});
