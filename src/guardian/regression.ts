/**
 * RADARMe — Guardian Regression Guard
 * ===================================
 *
 * Protects what currently works. Guardian records a baseline of critical-path
 * test results at a verified commit and compares every later run against it,
 * classifying each failure as one of:
 *
 *   existing             failed in the baseline too
 *   flaky                failed, then passed on retry within the same run
 *   environment          infrastructure-shaped failure (timeouts, connections)
 *   confirmedRegression  passed in the baseline, fails now — the protected class
 *
 * A confirmed regression blocks a release-readiness claim unless a waiver is
 * accepted with recorded evidence. Failing tests are never silently rewritten.
 */

export type TestOutcome = "pass" | "fail";

export interface TestResult {
  name: string;
  outcome: TestOutcome;
  /** True when the test failed once and passed on a retry in the same run. */
  passedOnRetry?: boolean;
  /** Error text; used to recognise environment-shaped failures. */
  errorMessage?: string;
}

export interface RegressionBaseline {
  commit: string;
  recordedAt: string;
  results: TestResult[];
}

export type FailureClass = "existing" | "flaky" | "environment" | "confirmedRegression";

export interface RegressionReport {
  commit: string;
  comparedAt: string;
  removedTests: string[];
  failures: Array<{ name: string; classification: FailureClass }>;
  confirmedRegressions: string[];
  /** True only when no confirmed regressions and no removed tests exist. */
  releaseReady: boolean;
}

const ENVIRONMENT_ERROR_PATTERNS = [
  /econnrefused/i,
  /etimedout/i,
  /connection (refused|reset|closed)/i,
  /socket hang up/i,
  /503 service unavailable/i,
  /net::err_/i,
];

function isEnvironmentShaped(result: TestResult): boolean {
  const message = result.errorMessage;
  if (message && ENVIRONMENT_ERROR_PATTERNS.some((p) => p.test(message))) {
    return true;
  }
  return result.name.includes("[environment]");
}

export interface Waiver {
  test: string;
  reason: string;
  evidence: string[];
  acceptedAt: string;
}

export class RegressionGuard {
  private baseline: RegressionBaseline | undefined;
  private waivers = new Map<string, Waiver>();

  setBaseline(baseline: RegressionBaseline): void {
    this.baseline = baseline;
  }

  getBaseline(): RegressionBaseline | undefined {
    return this.baseline ? { ...this.baseline, results: [...this.baseline.results] } : undefined;
  }

  private classify(name: string, result: TestResult): FailureClass {
    if (result.passedOnRetry) return "flaky";
    if (isEnvironmentShaped(result)) return "environment";
    const baselineResult = this.baseline?.results.find((r) => r.name === name);
    if (baselineResult && baselineResult.outcome === "fail") return "existing";
    return "confirmedRegression";
  }

  /**
   * Compares a fresh run against the baseline. Throws when no baseline is
   * recorded: Guardian never claims regression safety without one.
   */
  compare(
    commit: string,
    results: TestResult[],
    comparedAt = new Date().toISOString(),
  ): RegressionReport {
    if (!this.baseline) {
      throw new Error("no baseline recorded");
    }
    const baselineNames = new Set(this.baseline.results.map((r) => r.name));
    const currentNames = new Set(results.map((r) => r.name));
    const removedTests = [...baselineNames].filter((name) => !currentNames.has(name));

    const failures = results
      .filter((r) => r.outcome === "fail")
      .map((r) => ({ name: r.name, classification: this.classify(r.name, r) }));

    const confirmedRegressions = failures
      .filter((f) => f.classification === "confirmedRegression")
      .map((f) => f.name);

    return {
      commit,
      comparedAt,
      removedTests,
      failures,
      confirmedRegressions,
      releaseReady: confirmedRegressions.length === 0 && removedTests.length === 0,
    };
  }

  /**
   * Accepts a waiver for a confirmed regression. Evidence is mandatory; a
   * waiver without at least one evidence reference is refused.
   */
  acceptWaiver(
    test: string,
    reason: string,
    evidence: string[],
    acceptedAt = new Date().toISOString(),
  ): Waiver {
    if (evidence.length === 0) {
      throw new Error(`waiver for ${test} refused: evidence required`);
    }
    const waiver: Waiver = { test, reason, evidence: [...evidence], acceptedAt };
    this.waivers.set(test, waiver);
    return { ...waiver, evidence: [...waiver.evidence] };
  }

  getWaiver(test: string): Waiver | undefined {
    const waiver = this.waivers.get(test);
    return waiver ? { ...waiver, evidence: [...waiver.evidence] } : undefined;
  }
}
