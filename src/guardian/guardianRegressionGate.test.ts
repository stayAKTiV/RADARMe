import test from "node:test";
import assert from "node:assert/strict";
import { evaluateGate, parseTapResults, type GateBaseline } from "./regressionGate";

function baseline(results: Array<[string, "pass" | "fail"]>): GateBaseline {
  return {
    commit: "8169628ad81d",
    recordedAt: "2026-12-18T00:00:00.000Z",
    results: results.map(([name, outcome]) => ({ name, outcome })),
  };
}

test("TAP parsing captures pass and fail verdicts", () => {
  const results = parseTapResults(
    ["ok 1 - suite renders", "not ok 2 - cache bounds", "ok 3 - auth gates"].join("\n"),
  );
  assert.deepEqual(results, [
    { name: "suite renders", outcome: "pass" },
    { name: "cache bounds", outcome: "fail" },
    { name: "auth gates", outcome: "pass" },
  ]);
});

test("a baseline pass that now fails is a confirmed regression that fails the gate", () => {
  const report = evaluateGate(
    baseline([
      ["suite renders", "pass"],
      ["auth gates", "pass"],
    ]),
    [
      { name: "suite renders", outcome: "pass" },
      { name: "auth gates", outcome: "fail" },
    ],
  );
  assert.deepEqual(report.confirmedRegressions, ["auth gates"]);
  assert.equal(report.releaseReady, false);
});

test("baseline failures stay visible but do not gate", () => {
  const report = evaluateGate(
    baseline([
      ["suite renders", "pass"],
      ["legacy flaky", "fail"],
    ]),
    [
      { name: "suite renders", outcome: "pass" },
      { name: "legacy flaky", outcome: "fail" },
    ],
  );
  assert.deepEqual(report.existingFailures, ["legacy flaky"]);
  assert.equal(report.releaseReady, true);
});

test("a removed critical-path test fails the gate", () => {
  const report = evaluateGate(
    baseline([
      ["suite renders", "pass"],
      ["auth gates", "pass"],
    ]),
    [{ name: "suite renders", outcome: "pass" }],
  );
  assert.deepEqual(report.removedTests, ["auth gates"]);
  assert.equal(report.releaseReady, false);
});

test("a baseline failure that now passes is a fix, not a regression", () => {
  const report = evaluateGate(baseline([["legacy flaky", "fail"]]), [
    { name: "legacy flaky", outcome: "pass" },
  ]);
  assert.equal(report.releaseReady, true);
  assert.deepEqual(report.confirmedRegressions, []);
});

test("new tests are reported but never gate", () => {
  const report = evaluateGate(baseline([["suite renders", "pass"]]), [
    { name: "suite renders", outcome: "pass" },
    { name: "new coverage", outcome: "pass" },
  ]);
  assert.deepEqual(report.newTests, ["new coverage"]);
  assert.equal(report.releaseReady, true);
});

test("the gate refuses to run without a baseline", () => {
  assert.throws(() => evaluateGate(undefined, []), /no baseline recorded/);
  assert.throws(
    () => evaluateGate({ commit: "x", recordedAt: "t", results: [] }, []),
    /no baseline recorded/,
  );
});
