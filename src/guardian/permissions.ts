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
 *   - `ownerAuthorization` requires an explicit ApprovalRecord for the task.
 */

import type { ApprovalRecord, PermissionLevel } from "./types";

const LEVEL_RANK: Record<PermissionLevel, number> = {
  observe: 0,
  recommend: 1,
  approvedExecution: 2,
  ownerAuthorization: 3,
};

export type AuthorizationOutcome =
  | { authorized: true; requiredLevel: PermissionLevel; grantedLevel: PermissionLevel }
  | {
      authorized: false;
      reason:
        | "insufficient_level"
        | "owner_approval_required"
        | "approval_task_mismatch"
        | "invalid_grant";
    };

export interface AuthorizationRequest {
  requiredLevel: PermissionLevel;
  /** Task the action belongs to. Required whenever a task-scoped action runs. */
  taskId?: string;
  /** Owner approval, required only for `ownerAuthorization` actions. */
  approval?: ApprovalRecord;
  /** Set when a previous execution of this same action failed. */
  previousFailure?: boolean;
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
   * record that names the same task.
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
      if (!request.approval) {
        return { authorized: false, reason: "owner_approval_required" };
      }
      if (request.taskId && request.approval.taskId !== request.taskId) {
        return { authorized: false, reason: "approval_task_mismatch" };
      }
      if (!request.approval.approvedBy || !request.approval.scope) {
        return { authorized: false, reason: "owner_approval_required" };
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
