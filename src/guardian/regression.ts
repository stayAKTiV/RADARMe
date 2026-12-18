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

import { ApprovalLedger, type TrustedOwnerDirectory } from "./permissions";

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
  /**
   * Confirmed regressions suppressed by a valid, unexpired waiver. Waived
   * failures are never hidden: they stay listed here and in `failures`.
   */
  waivedFailures: Array<{ name: string; waiverId: string }>;
  /** Waivers that matched a current regression but had expired or were invalid. */
  expiredWaivers: Array<{ name: string; waiverId: string }>;
  /**
   * True only when no unwaived confirmed regressions and no removed tests
   * exist. An expired or invalid waiver never produces readiness.
   */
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
  id: string;
  test: string;
  reason: string;
  evidence: string[];
  /** Trusted owner identity that approved the waiver. */
  approvedBy: string;
  acceptedAt: string;
  /** After this instant the waiver no longer suppresses anything. */
  expiresAt: string;
}

export interface AcceptWaiverInput {
  id?: string;
  test: string;
  reason: string;
  evidence: string[];
  /** Waiver expiry; must be in the future at acceptance time. */
  expiresAt: string;
  /** Owner approval whose operation is exactly `regression.waiver`. */
  approval: import("./types").ApprovalRecord;
  /** Identity accepting the waiver on the owner's behalf. */
  requester?: string;
  at?: string;
}

export class RegressionGuard {
  private baseline: RegressionBaseline | undefined;
  private waivers = new Map<string, Waiver>();
  private readonly ledger: ApprovalLedger;
  private auditTrail: Array<{
    at: string;
    action: string;
    test: string;
    outcome: "accepted" | "rejected";
    detail?: string;
  }> = [];

  constructor(owners: TrustedOwnerDirectory) {
    this.ledger = new ApprovalLedger(owners);
  }

  /** The ledger owners register waiver approvals with. */
  get approvals(): ApprovalLedger {
    return this.ledger;
  }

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

    const confirmed = failures.filter((f) => f.classification === "confirmedRegression");

    const waivedFailures: Array<{ name: string; waiverId: string }> = [];
    const expiredWaivers: Array<{ name: string; waiverId: string }> = [];
    const unwaived: string[] = [];
    for (const failure of confirmed) {
      const waiver = this.waivers.get(failure.name);
      if (waiver && Date.parse(waiver.expiresAt) > Date.parse(comparedAt)) {
        waivedFailures.push({ name: failure.name, waiverId: waiver.id });
      } else {
        if (waiver) {
          expiredWaivers.push({ name: failure.name, waiverId: waiver.id });
        }
        unwaived.push(failure.name);
      }
    }

    return {
      commit,
      comparedAt,
      removedTests,
      failures,
      confirmedRegressions: [...unwaived, ...waivedFailures.map((w) => w.name)],
      waivedFailures,
      expiredWaivers,
      releaseReady: unwaived.length === 0 && removedTests.length === 0,
    };
  }

  /**
   * Accepts a waiver for a confirmed regression. The waiver requires an
   * authenticated owner approval (operation `regression.waiver`, task-scoped)
   * and a future expiry. Evidence is mandatory; a waiver without at least one
   * evidence reference is refused. Waivers are audited.
   */
  acceptWaiver(input: AcceptWaiverInput): Waiver {
    const at = input.at ?? new Date().toISOString();
    const id = input.id ?? `gwaiver-${input.test}`;
    const reject = (detail: string): never => {
      this.auditTrail.push({
        at,
        action: "waiver.accept",
        test: input.test,
        outcome: "rejected",
        detail,
      });
      throw new Error(`waiver for ${input.test} refused: ${detail}`);
    };
    if (input.evidence.length === 0) {
      reject("evidence required");
    }
    if (Number.isNaN(Date.parse(input.expiresAt))) {
      reject("invalid expiry");
    }
    if (Date.parse(input.expiresAt) <= Date.parse(at)) {
      reject("expiry must be in the future");
    }
    if (!input.approval || !input.approval.id) {
      reject("authenticated owner approval required");
    }
    const check = this.ledger.use(input.approval.id, {
      taskId: input.approval.taskId,
      operation: "regression.waiver",
      requester: input.requester ?? "guardian.regression",
      now: at,
    });
    if (!check.ok) {
      reject(`approval refused: ${check.reason}`);
    }
    const waiver: Waiver = {
      id,
      test: input.test,
      reason: input.reason,
      evidence: [...input.evidence],
      approvedBy: check.ok ? check.approval.approvedBy : input.approval.approvedBy,
      acceptedAt: at,
      expiresAt: input.expiresAt,
    };
    this.waivers.set(input.test, waiver);
    this.auditTrail.push({
      at,
      action: "waiver.accept",
      test: input.test,
      outcome: "accepted",
      detail: `approved by ${waiver.approvedBy}, expires ${waiver.expiresAt}`,
    });
    return { ...waiver, evidence: [...waiver.evidence] };
  }

  getWaiver(test: string): Waiver | undefined {
    const waiver = this.waivers.get(test);
    return waiver ? { ...waiver, evidence: [...waiver.evidence] } : undefined;
  }

  /** Audit trail of waiver acceptances and refusals. */
  waiverAudit(): ReadonlyArray<{
    at: string;
    action: string;
    test: string;
    outcome: "accepted" | "rejected";
    detail?: string;
  }> {
    return [...this.auditTrail];
  }

  /** Replace persisted waiver state (used when restoring a snapshot). */
  restoreWaivers(waivers: readonly Waiver[]): void {
    this.waivers = new Map(waivers.map((w) => [w.test, { ...w, evidence: [...w.evidence] }]));
  }

  listWaivers(): Waiver[] {
    return [...this.waivers.values()].map((w) => ({ ...w, evidence: [...w.evidence] }));
  }
}
