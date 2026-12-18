/**
 * RADARMe — Guardian Core Types
 * =============================
 *
 * Shared contracts for the Guardian operational layer. Guardian is the
 * protection and reliability layer of RADARMe: it observes, classifies,
 * triages, and — only within its permission level — acts.
 *
 * Guardian is NOT the user-facing intelligence assistant (see
 * `src/config/environment/assistant.ts` and the `/intelligence` routes).
 * It has no chat surface and never ships client-side.
 */

/** Production impact ranking, highest first. */
export type Severity = "P0" | "P1" | "P2" | "P3" | "P4";

/**
 * Operational permission levels. Ordered from least to most privileged.
 * Guardian can never raise its own level; `ownerAuthorization` additionally
 * requires an explicit approval record supplied by the owner.
 */
export type PermissionLevel = "observe" | "recommend" | "approvedExecution" | "ownerAuthorization";

/** Top-level event families Guardian understands. */
export type EventCategory = "repository" | "cicd" | "application" | "maintenance";

/** Task lifecycle states. `DETECTED` is the entry state. */
export type TaskState =
  | "DETECTED"
  | "TRIAGED"
  | "APPROVED"
  | "EXECUTING"
  | "VERIFYING"
  | "COMPLETED"
  | "BLOCKED"
  | "FAILED"
  | "ROLLED_BACK"
  | "REQUIRES_OWNER_APPROVAL";

/** A normalised observation received by Guardian. */
export interface GuardianEvent {
  /** Producer-supplied identifier. The deduplication key. */
  id: string;
  category: EventCategory;
  /** Dotted event kind, e.g. `build.failed` or `cache.thresholdExceeded`. */
  kind: string;
  /** Emitting system, e.g. `github-actions` or `render-smoke`. */
  source: string;
  occurredAt: string;
  receivedAt: string;
  payload: Record<string, unknown>;
}

/** A unit of evidence attached to a task or a regression waiver. */
export interface Evidence {
  at: string;
  source: string;
  note: string;
}

export interface GuardianTask {
  id: string;
  description: string;
  category: EventCategory;
  severity: Severity;
  /** Originating event id, when the task was raised from an event. */
  eventId?: string;
  /** Tool or agent responsible for execution. */
  owner: string;
  requiredPermission: PermissionLevel;
  dependsOn: string[];
  state: TaskState;
  /** Acceptance criteria. Every one must be verified before COMPLETED. */
  verificationCriteria: string[];
  evidence: Evidence[];
  outcome?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEntry {
  seq: number;
  at: string;
  actor: string;
  action: string;
  subject: string;
  outcome: "accepted" | "rejected" | "executed" | "failed" | "escalated";
  detail?: string;
}

/**
 * An authenticated owner approval. The record is created by the owner, not by
 * Guardian, and is registered with the ApprovalLedger before use. It
 * authorises exactly one operation on exactly one task, for exactly one
 * requester, until it expires.
 */
export interface ApprovalRecord {
  /** Unique approval identifier. The ledger's replay-protection key. */
  id: string;
  taskId: string;
  /** Exact operation (tool id or action id) this approval covers. */
  operation: string;
  /** Bounded description of what the approval covers. */
  scope: string;
  /** Trusted owner identity that issued the approval. */
  approvedBy: string;
  approvedAt: string;
  /** After this instant the approval is void. */
  expiresAt: string;
  /** Executor identity the approval was issued to. */
  grantedTo: string;
}
