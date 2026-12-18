/**
 * RADARMe — Guardian Task Orchestrator
 * ====================================
 *
 * Every corrective action Guardian takes is a task with a lifecycle:
 *
 *   DETECTED → TRIAGED → APPROVED → EXECUTING → VERIFYING → COMPLETED
 *
 * with the side states BLOCKED, FAILED, ROLLED_BACK and
 * REQUIRES_OWNER_APPROVAL. The state machine below is the only path between
 * states, and two business rules are enforced on top of it:
 *
 *   - A task may not reach APPROVED (or past it) without owner-level
 *     authorization when its required permission is ownerAuthorization.
 *   - A task may not reach COMPLETED unless every verification criterion has
 *     recorded passing evidence. A tool reporting success is not verification.
 */

import type { AuditLog } from "./audit";
import { PermissionGate } from "./permissions";
import type {
  ApprovalRecord,
  Evidence,
  GuardianTask,
  PermissionLevel,
  Severity,
  TaskState,
} from "./types";

const TRANSITIONS: Record<TaskState, readonly TaskState[]> = {
  DETECTED: ["TRIAGED", "BLOCKED", "FAILED"],
  TRIAGED: ["APPROVED", "REQUIRES_OWNER_APPROVAL", "BLOCKED", "FAILED"],
  APPROVED: ["EXECUTING", "BLOCKED", "FAILED"],
  EXECUTING: ["VERIFYING", "BLOCKED", "FAILED", "ROLLED_BACK"],
  VERIFYING: ["COMPLETED", "FAILED", "ROLLED_BACK"],
  COMPLETED: [],
  BLOCKED: ["TRIAGED", "FAILED"],
  FAILED: [],
  ROLLED_BACK: [],
  REQUIRES_OWNER_APPROVAL: ["APPROVED", "FAILED"],
};

export function canTransition(from: TaskState, to: TaskState): boolean {
  return TRANSITIONS[from].includes(to);
}

export interface CreateTaskInput {
  id: string;
  description: string;
  category: GuardianTask["category"];
  severity: Severity;
  owner: string;
  requiredPermission: PermissionLevel;
  verificationCriteria: string[];
  eventId?: string;
  dependsOn?: string[];
  at?: string;
}

export interface TransitionInput {
  taskId: string;
  to: TaskState;
  gate: PermissionGate;
  approval?: ApprovalRecord;
  /** Ledger holding the approval; required with `approval` for owner-level tasks. */
  approvalLedger?: import("./permissions").ApprovalLedger;
  /** Operation being authorised; required with `approval` for owner-level tasks. */
  operation?: string;
  evidence?: Evidence;
  outcome?: string;
  at?: string;
}

export type TransitionResult = { ok: true; task: GuardianTask } | { ok: false; reason: string };

export class TaskOrchestrator {
  private tasks = new Map<string, GuardianTask>();

  constructor(private readonly audit: AuditLog) {}

  create(input: CreateTaskInput): GuardianTask {
    if (this.tasks.has(input.id)) {
      throw new Error(`task already exists: ${input.id}`);
    }
    if (input.verificationCriteria.length === 0) {
      throw new Error(`task ${input.id} has no verification criteria`);
    }
    const at = input.at ?? new Date().toISOString();
    const task: GuardianTask = {
      id: input.id,
      description: input.description,
      category: input.category,
      severity: input.severity,
      ...(input.eventId !== undefined ? { eventId: input.eventId } : {}),
      owner: input.owner,
      requiredPermission: input.requiredPermission,
      dependsOn: input.dependsOn ?? [],
      state: "DETECTED",
      verificationCriteria: [...input.verificationCriteria],
      evidence: [],
      createdAt: at,
      updatedAt: at,
    };
    this.tasks.set(task.id, task);
    this.audit.append({
      actor: "guardian.orchestrator",
      action: "task.created",
      subject: task.id,
      outcome: "accepted",
      detail: `${task.severity} ${task.category}: ${task.description}`,
      at,
    });
    return { ...task, evidence: [] };
  }

  get(taskId: string): GuardianTask | undefined {
    const task = this.tasks.get(taskId);
    return task ? { ...task, evidence: [...task.evidence] } : undefined;
  }

  /** Restores persisted tasks (used when Guardian restarts). */
  restore(tasks: readonly GuardianTask[]): void {
    this.tasks = new Map(tasks.map((task) => [task.id, { ...task, evidence: [...task.evidence] }]));
  }

  list(): GuardianTask[] {
    return [...this.tasks.values()].map((task) => ({ ...task, evidence: [...task.evidence] }));
  }

  recordEvidence(taskId: string, evidence: Evidence): boolean {
    const task = this.tasks.get(taskId);
    if (!task) return false;
    task.evidence.push(evidence);
    task.updatedAt = evidence.at;
    this.audit.append({
      actor: evidence.source,
      action: "task.evidence",
      subject: taskId,
      outcome: "accepted",
      detail: evidence.note,
      at: evidence.at,
    });
    return true;
  }

  /**
   * Moves a task to the requested state. Permission is checked first, then the
   * state machine, then the completion rule. Every attempt — accepted or
   * refused — is audited.
   */
  transition(input: TransitionInput): TransitionResult {
    const task = this.tasks.get(input.taskId);
    if (!task) {
      return { ok: false, reason: "unknown_task" };
    }

    const needsOwnerLevel = task.requiredPermission === "ownerAuthorization";
    const beyondApproval = ["APPROVED", "EXECUTING", "VERIFYING", "COMPLETED"].includes(input.to);
    if (needsOwnerLevel && input.to === "APPROVED") {
      const decision = input.gate.authorize({
        requiredLevel: "ownerAuthorization",
        taskId: task.id,
        approval: input.approval,
        approvalLedger: input.approvalLedger,
        operation: input.operation,
        now: input.at,
      });
      if (!decision.authorized) {
        this.audit.append({
          actor: "guardian.orchestrator",
          action: `task.transition.${input.to}`,
          subject: task.id,
          outcome: "rejected",
          detail: `permission refused: ${decision.reason}`,
          at: input.at,
        });
        return { ok: false, reason: `permission_refused:${decision.reason}` };
      }
      // Consume the approval exactly once, at the moment it authorises the
      // transition. A replayed approval is refused here.
      if (input.approvalLedger && input.approval) {
        const consumed = input.approvalLedger.use(input.approval.id, {
          taskId: task.id,
          operation: input.operation ?? "",
          requester: "guardian.core",
          ...(input.at !== undefined ? { now: input.at } : {}),
        });
        if (!consumed.ok) {
          this.audit.append({
            actor: "guardian.orchestrator",
            action: `task.transition.${input.to}`,
            subject: task.id,
            outcome: "rejected",
            detail: `approval refused: ${consumed.reason}`,
            at: input.at,
          });
          return { ok: false, reason: `permission_refused:${consumed.reason}` };
        }
      }
    } else if (needsOwnerLevel && beyondApproval) {
      // Past the approval gate the task carries its approval in state; the
      // executor still needs an execution-level grant.
      const decision = input.gate.authorize({
        requiredLevel: "approvedExecution",
        taskId: task.id,
      });
      if (!decision.authorized) {
        this.audit.append({
          actor: "guardian.orchestrator",
          action: `task.transition.${input.to}`,
          subject: task.id,
          outcome: "rejected",
          detail: `permission refused: ${decision.reason}`,
          at: input.at,
        });
        return { ok: false, reason: `permission_refused:${decision.reason}` };
      }
    } else if (task.requiredPermission === "approvedExecution") {
      const decision = input.gate.authorize({
        requiredLevel: "approvedExecution",
        taskId: task.id,
      });
      if (!decision.authorized) {
        this.audit.append({
          actor: "guardian.orchestrator",
          action: `task.transition.${input.to}`,
          subject: task.id,
          outcome: "rejected",
          detail: `permission refused: ${decision.reason}`,
          at: input.at,
        });
        return { ok: false, reason: `permission_refused:${decision.reason}` };
      }
    }

    if (!canTransition(task.state, input.to)) {
      this.audit.append({
        actor: "guardian.orchestrator",
        action: `task.transition.${input.to}`,
        subject: task.id,
        outcome: "rejected",
        detail: `illegal transition ${task.state} -> ${input.to}`,
        at: input.at,
      });
      return { ok: false, reason: `illegal_transition:${task.state}->${input.to}` };
    }

    if (input.to === "COMPLETED") {
      const unverified = task.verificationCriteria.filter(
        (criterion) => !task.evidence.some((item) => item.note.includes(criterion)),
      );
      if (unverified.length > 0) {
        this.audit.append({
          actor: "guardian.orchestrator",
          action: "task.transition.COMPLETED",
          subject: task.id,
          outcome: "rejected",
          detail: `unverified criteria: ${unverified.join("; ")}`,
          at: input.at,
        });
        return { ok: false, reason: `unverified_criteria:${unverified.join("|")}` };
      }
    }

    const at = input.at ?? new Date().toISOString();
    task.state = input.to;
    task.updatedAt = at;
    if (input.outcome !== undefined) {
      task.outcome = input.outcome;
    }
    if (input.evidence) {
      task.evidence.push(input.evidence);
    }
    this.audit.append({
      actor: "guardian.orchestrator",
      action: `task.transition.${input.to}`,
      subject: task.id,
      outcome: "executed",
      detail: input.outcome,
      at,
    });
    return { ok: true, task: { ...task, evidence: [...task.evidence] } };
  }
}
