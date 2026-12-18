/**
 * RADARMe — Guardian Permission Model
 * ===================================
 *
 * Four operational levels (see docs/guardian/GUARDIAN_ARCHITECTURE.md):
 *
 *   observe             inspect, monitor, analyse, report
 *   recommend           prepare fixes, plans and proposed tasks
 *   approvedExecution   run approved reversible maintenance and tests
 *   ownerAuthorization  production-impacting, destructive or irreversible work
 *
 * Rules enforced here:
 *   - Authorization fails closed when target, scope or arguments are uncertain.
 *   - A grant can never be raised from inside Guardian (no self-escalation).
 *   - `ownerAuthorization` requires an explicit ApprovalRecord that has been
 *     registered with the ApprovalLedger by a trusted owner identity.
 *   - An approval authorises exactly one operation on exactly one task. An
 *     approval for one operation never authorises another.
 *   - Approvals expire and are single-use: a consumed approval cannot be
 *     replayed.
 *   - No agent identity (Guardian or any registered executor) can hold or use
 *     an approval: agents cannot approve their own privileged actions.
 */

import type { ApprovalRecord } from "./types";

export type PermissionLevel = "observe" | "recommend" | "approvedExecution" | "ownerAuthorization";

const LEVEL_RANK: Record<PermissionLevel, number> = {
  observe: 0,
  recommend: 1,
  approvedExecution: 2,
  ownerAuthorization: 3,
};

/** Identities that are recognised as Guardian-operated and can never approve. */
const AGENT_IDENTITY_PATTERN = /^guardian[.:_-]/i;

export function isAgentIdentity(identity: string): boolean {
  return AGENT_IDENTITY_PATTERN.test(identity.trim());
}

export interface TrustedOwnerDirectory {
  isTrustedOwner(identity: string): boolean;
}

/**
 * Allowlist-backed owner directory. Owner identities are provisioned by the
 * deployment (e.g. `GUARDIAN_OWNER_IDENTITIES`); matching is case-insensitive
 * and trims whitespace. Agent identities are refused even if they appear in
 * the allowlist — a misconfigured allowlist cannot make an agent an owner.
 */
export class OwnerAllowlist implements TrustedOwnerDirectory {
  private readonly identities: ReadonlySet<string>;

  constructor(identities: readonly string[]) {
    this.identities = new Set(
      identities.map((identity) => identity.trim().toLowerCase()).filter(Boolean),
    );
  }

  isTrustedOwner(identity: string): boolean {
    const candidate = identity.trim().toLowerCase();
    if (!candidate || isAgentIdentity(candidate)) return false;
    return this.identities.has(candidate);
  }
}

export type ApprovalRefusalReason =
  | "unknown_approval"
  | "approval_expired"
  | "approval_task_mismatch"
  | "approval_operation_mismatch"
  | "approval_requester_mismatch"
  | "approval_already_used"
  | "approver_not_trusted"
  | "approver_is_agent";

export type ApprovalCheckResult =
  { ok: true; approval: ApprovalRecord } | { ok: false; reason: ApprovalRefusalReason };

/**
 * Validates the structural shape of an approval record without consulting a
 * ledger. Used by the ledger itself and by tests that need shape-only checks.
 */
export function validateApprovalShape(approval: ApprovalRecord): string | null {
  if (typeof approval.id !== "string" || approval.id.trim() === "") return "missing_id";
  if (typeof approval.taskId !== "string" || approval.taskId.trim() === "") return "missing_task";
  if (typeof approval.operation !== "string" || approval.operation.trim() === "")
    return "missing_operation";
  if (typeof approval.scope !== "string" || approval.scope.trim() === "") return "missing_scope";
  if (typeof approval.approvedBy !== "string" || approval.approvedBy.trim() === "")
    return "missing_approver";
  if (typeof approval.grantedTo !== "string" || approval.grantedTo.trim() === "")
    return "missing_grantee";
  if (Number.isNaN(Date.parse(approval.approvedAt))) return "invalid_approvedAt";
  if (Number.isNaN(Date.parse(approval.expiresAt))) return "invalid_expiresAt";
  return null;
}

/**
 * Single-use approval ledger with replay protection. Approvals enter the
 * ledger only through `record`, which refuses records that are malformed,
 * expired at registration, granted to an agent, or issued by an identity that
 * is not a trusted owner.
 */
export class ApprovalLedger {
  private readonly approvals = new Map<string, ApprovalRecord>();
  private readonly consumedAt = new Map<string, string>();
  private readonly owners: TrustedOwnerDirectory;

  constructor(owners: TrustedOwnerDirectory) {
    this.owners = owners;
  }

  record(approval: ApprovalRecord, options: { now?: string } = {}): ApprovalCheckResult {
    const shapeError = validateApprovalShape(approval);
    if (shapeError) {
      return { ok: false, reason: "unknown_approval" };
    }
    if (this.approvals.has(approval.id)) {
      return { ok: false, reason: "unknown_approval" };
    }
    const at = options.now ?? new Date().toISOString();
    if (Date.parse(approval.expiresAt) <= Date.parse(at)) {
      return { ok: false, reason: "approval_expired" };
    }
    if (isAgentIdentity(approval.approvedBy)) {
      return { ok: false, reason: "approver_is_agent" };
    }
    if (!this.owners.isTrustedOwner(approval.approvedBy)) {
      return { ok: false, reason: "approver_not_trusted" };
    }
    this.approvals.set(approval.id, { ...approval });
    return { ok: true, approval: { ...approval } };
  }

  get(id: string): ApprovalRecord | undefined {
    const approval = this.approvals.get(id);
    return approval ? { ...approval } : undefined;
  }

  isConsumed(id: string): boolean {
    return this.consumedAt.has(id);
  }

  /**
   * Validates one use of an approval. With `consume` (the default) the
   * approval is burned on success: a second call with the same id is refused
   * as a replay. Validation never partially consumes — a failed check leaves
   * the approval intact.
   */
  use(
    id: string,
    request: {
      taskId: string;
      operation: string;
      requester: string;
      now?: string;
      consume?: boolean;
    },
  ): ApprovalCheckResult {
    const approval = this.approvals.get(id);
    if (!approval) {
      return { ok: false, reason: "unknown_approval" };
    }
    const now = request.now ?? new Date().toISOString();
    const fail = (reason: ApprovalRefusalReason): { ok: false; reason: ApprovalRefusalReason } => ({
      ok: false,
      reason,
    });
    if (this.consumedAt.has(id)) return fail("approval_already_used");
    if (Date.parse(approval.expiresAt) <= Date.parse(now)) return fail("approval_expired");
    if (approval.taskId !== request.taskId) return fail("approval_task_mismatch");
    if (approval.operation !== request.operation) return fail("approval_operation_mismatch");
    if (approval.grantedTo !== request.requester) return fail("approval_requester_mismatch");
    if (isAgentIdentity(approval.approvedBy)) return fail("approver_is_agent");
    if (!this.owners.isTrustedOwner(approval.approvedBy)) return fail("approver_not_trusted");
    if (request.consume !== false) {
      this.consumedAt.set(id, now);
    }
    return { ok: true, approval: { ...approval } };
  }

  /** Approval ids consumed so far, for audit and dashboards. */
  consumed(): Array<{ id: string; consumedAt: string }> {
    return [...this.consumedAt.entries()].map(([id, consumedAt]) => ({ id, consumedAt }));
  }
}

export type AuthorizationOutcome =
  | { authorized: true; requiredLevel: PermissionLevel; grantedLevel: PermissionLevel }
  | {
      authorized: false;
      reason:
        "insufficient_level" | "owner_approval_required" | "invalid_grant" | ApprovalRefusalReason;
    };

export interface AuthorizationRequest {
  requiredLevel: PermissionLevel;
  /** Task the action belongs to. Required whenever a task-scoped action runs. */
  taskId?: string;
  /** Exact operation (tool id or action id) being authorised. */
  operation?: string;
  /** Owner approval, required only for `ownerAuthorization` actions. */
  approval?: ApprovalRecord;
  /** The ledger the approval must be registered with. */
  approvalLedger?: ApprovalLedger;
  /** Identity performing the action; defaults to `guardian.core`. */
  requester?: string;
  /** Set when a previous execution of this same action failed. */
  previousFailure?: boolean;
  /** Now, for expiry checks. Defaults to the current time. */
  now?: string;
}

export class PermissionGate {
  private readonly granted: PermissionLevel;

  constructor(granted: PermissionLevel) {
    if (LEVEL_RANK[granted] === undefined) {
      throw new Error(`unknown permission level: ${String(granted)}`);
    }
    this.granted = granted;
  }

  get level(): PermissionLevel {
    return this.granted;
  }

  /**
   * Returns whether the requested action may run. Never mutates the grant and
   * never returns `authorized` for an owner-level action without an approval
   * that is registered, unexpired, task- and operation-matched, issued by a
   * trusted owner, and granted to the requesting identity.
   */
  authorize(request: AuthorizationRequest): AuthorizationOutcome {
    const required = request.requiredLevel;
    if (LEVEL_RANK[required] === undefined) {
      return { authorized: false, reason: "invalid_grant" };
    }
    if (LEVEL_RANK[this.granted] < LEVEL_RANK[required]) {
      return { authorized: false, reason: "insufficient_level" };
    }
    if (required === "ownerAuthorization") {
      const approval = request.approval;
      if (!approval || !request.approvalLedger) {
        return { authorized: false, reason: "owner_approval_required" };
      }
      const requester = request.requester ?? "guardian.core";
      const check = request.approvalLedger.use(approval.id, {
        taskId: request.taskId ?? "",
        operation: request.operation ?? "",
        requester,
        ...(request.now !== undefined ? { now: request.now } : {}),
        consume: false,
      });
      if (!check.ok) {
        return { authorized: false, reason: check.reason };
      }
    }
    return {
      authorized: true,
      requiredLevel: required,
      grantedLevel: this.granted,
    };
  }

  /** Explicitly refuses level changes at runtime. */
  escalate(): never {
    throw new Error("guardian cannot escalate its own permission level");
  }
}
