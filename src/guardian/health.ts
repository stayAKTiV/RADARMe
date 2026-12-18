/**
 * RADARMe — Guardian Health Policy
 * ================================
 *
 * Turns health observations into severity-ranked responses with bounded
 * autonomy. Guardian may automatically perform only approved, reversible
 * recovery actions; anything destructive, irreversible or production-impacting
 * escalates to the owner.
 */

import type { Severity } from "./types";

export interface HealthObservation {
  check: string;
  ok: boolean;
  at: string;
  detail?: string;
}

export interface HealthResponse {
  severity: Severity;
  /** Guardian may act on its own: approved reversible maintenance only. */
  autoRecoveryPermitted: boolean;
  /** Recovery requires an owner approval record. */
  requiresOwnerApproval: boolean;
  /** Incident must be raised immediately. */
  incidentRequired: boolean;
  containment: "none" | "containment" | "protectiveContainment";
}

const SEVERITY_RESPONSE: Record<Severity, Omit<HealthResponse, "severity">> = {
  P0: {
    autoRecoveryPermitted: false,
    requiresOwnerApproval: true,
    incidentRequired: true,
    containment: "protectiveContainment",
  },
  P1: {
    autoRecoveryPermitted: false,
    requiresOwnerApproval: true,
    incidentRequired: true,
    containment: "containment",
  },
  P2: {
    autoRecoveryPermitted: true,
    requiresOwnerApproval: false,
    incidentRequired: false,
    containment: "none",
  },
  P3: {
    autoRecoveryPermitted: true,
    requiresOwnerApproval: false,
    incidentRequired: false,
    containment: "none",
  },
  P4: {
    autoRecoveryPermitted: false,
    requiresOwnerApproval: false,
    incidentRequired: false,
    containment: "none",
  },
};

/**
 * Maps a failing health check to a severity. Data-integrity and
 * authentication-shaped failures are P0 regardless of subsystem; service and
 * database loss are P1; degradation is P2; hygiene is P3/P4.
 */
export function classifyHealthSeverity(check: string, detail?: string): Severity {
  const text = `${check} ${detail ?? ""}`.toLowerCase();
  if (/auth|credential|secret|data.?integrity|data.?loss|unauthori[sz]ed/.test(text)) {
    return "P0";
  }
  if (/service|database|deployment|webhook|unavailable|outage/.test(text)) {
    return "P1";
  }
  if (/error rate|latency|memory|exception|asset|renderer|dispose/.test(text)) {
    return "P2";
  }
  if (/cache|storage|ttl|stale/.test(text)) {
    return "P3";
  }
  return "P4";
}

export function respondToSeverity(severity: Severity): HealthResponse {
  return { severity, ...SEVERITY_RESPONSE[severity] };
}

/**
 * Evaluates one round of observations. Failing checks are ranked by severity
 * and the overall report takes the worst severity observed.
 */
export function evaluateHealth(observations: HealthObservation[]): {
  healthy: boolean;
  worstSeverity: Severity;
  responses: Array<HealthResponse & { check: string }>;
} {
  const severityOrder: Severity[] = ["P0", "P1", "P2", "P3", "P4"];
  const responses = observations
    .filter((o) => !o.ok)
    .map((o) => ({
      check: o.check,
      ...respondToSeverity(classifyHealthSeverity(o.check, o.detail)),
    }))
    .sort((a, b) => severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity));
  return {
    healthy: observations.length > 0 && observations.every((o) => o.ok),
    worstSeverity: responses[0]?.severity ?? "P4",
    responses,
  };
}
