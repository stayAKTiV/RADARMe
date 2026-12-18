/**
 * RADARMe — Guardian Regression Gate
 * ===================================
 *
 * The decision logic behind the CI regression gate. The gate parses the
 * contract-suite TAP output, compares it against the recorded baseline for
 * the verified commit, and classifies every difference:
 *
 *   confirmedRegression  passed in the baseline, fails now — fails the gate
 *   removed              in the baseline, missing now — fails the gate
 *   existing             failed in the baseline too — reported, not gating
 *
 * Failing tests are never rewritten to make the build green, and a missing
 * baseline fails the gate: Guardian never claims regression safety without
 * one. (Flaky detection needs retry evidence the plain TAP stream does not
 * carry; a retried-then-passing test is simply a pass here.)
 */

export type GateTestOutcome = "pass" | "fail";

export interface GateTestResult {
  name: string;
  outcome: GateTestOutcome;
}

export interface GateBaseline {
  commit: string;
  recordedAt: string;
  results: GateTestResult[];
}

export interface GateReport {
  comparedAt: string;
  totalTests: number;
  confirmedRegressions: string[];
  removedTests: string[];
  existingFailures: string[];
  newTests: string[];
  releaseReady: boolean;
}

const TAP_LINE = /^(not )?ok \d+ - (.+)$/;

/** Parses the `ok N - name` / `not ok N - name` lines of a TAP stream. */
export function parseTapResults(tap: string): GateTestResult[] {
  const results = new Map<string, GateTestResult>();
  for (const line of tap.split("\n")) {
    const match = TAP_LINE.exec(line.trim());
    if (!match) continue;
    const name = match[2].trim();
    const outcome: GateTestOutcome = match[1] ? "fail" : "pass";
    // A test that fails and then passes on retry counts as passed overall:
    // the last verdict wins, matching node:test retry semantics.
    results.set(name, { name, outcome });
  }
  return [...results.values()];
}

export function evaluateGate(
  baseline: GateBaseline | undefined,
  results: readonly GateTestResult[],
  comparedAt = new Date().toISOString(),
): GateReport {
  if (!baseline || baseline.results.length === 0) {
    throw new Error("regression gate: no baseline recorded");
  }
  const baselineByName = new Map(baseline.results.map((r) => [r.name, r.outcome]));
  const currentByName = new Map(results.map((r) => [r.name, r.outcome]));

  const confirmedRegressions: string[] = [];
  const removedTests: string[] = [];
  const existingFailures: string[] = [];
  const newTests: string[] = [];

  for (const result of results) {
    const baselineOutcome = baselineByName.get(result.name);
    if (baselineOutcome === undefined) {
      newTests.push(result.name);
      continue;
    }
    if (result.outcome === "fail") {
      if (baselineOutcome === "pass") {
        confirmedRegressions.push(result.name);
      } else {
        existingFailures.push(result.name);
      }
    }
  }
  for (const [name, baselineOutcome] of baselineByName) {
    if (!currentByName.has(name)) removedTests.push(name);
    else if (baselineOutcome === "fail" && currentByName.get(name) === "pass") {
      // A baseline failure now passing is a fix, not a regression.
    }
  }

  return {
    comparedAt,
    totalTests: results.length,
    confirmedRegressions,
    removedTests,
    existingFailures,
    newTests,
    releaseReady: confirmedRegressions.length === 0 && removedTests.length === 0,
  };
}
