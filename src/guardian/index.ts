/**
 * RADARMe — Guardian Core
 * =======================
 *
 * The orchestration engine: receives events, validates and deduplicates them,
 * raises triaged tasks, and holds Guardian's operational state. The core never
 * executes privileged work itself — it produces tasks whose transitions are
 * permission-gated, and every decision lands in the audit log.
 *
 * Development cycle: DISCOVER → BASELINE → DETECT → TRIAGE → PLAN → AUTHORISE
 * → EXECUTE → VERIFY → RECORD → MONITOR. This module owns up to AUTHORISE;
 * execution and verification are tool runs recorded as evidence.
 */

import { AuditLog } from "./audit";
import { classifySeverity, EventIngest, type IngestResult } from "./events";
import { PermissionGate } from "./permissions";
import { TaskOrchestrator, type CreateTaskInput } from "./tasks";
import type { GuardianEvent, GuardianTask, PermissionLevel, Severity } from "./types";

export interface GuardianConfig {
  /** The permission level this Guardian deployment runs at. Fixed at start. */
  permissionLevel: PermissionLevel;
  /** Owner identifier recorded on tasks Guardian triages. */
  defaultOwner?: string;
}

export interface HandleEventResult {
  ingest: IngestResult;
  task?: GuardianTask;
  triageSkipped?: "low_severity" | "informational_event";
}

/** Event kinds that are pure signal and never open a task. */
const INFORMATIONAL_KINDS = new Set([
  "cicd.build.started",
  "cicd.build.passed",
  "cicd.deployment.completed",
  "repository.commit",
  "repository.branch.deleted",
  "repository.pullRequest.opened",
]);

export class GuardianCore {
  readonly audit: AuditLog;
  readonly ingest: EventIngest;
  readonly orchestrator: TaskOrchestrator;
  readonly gate: PermissionGate;

  private taskCounter = 0;

  constructor(config: GuardianConfig, options: { ingest?: EventIngest; audit?: AuditLog } = {}) {
    this.gate = new PermissionGate(config.permissionLevel);
    this.audit = options.audit ?? new AuditLog();
    this.ingest =
      options.ingest ??
      new EventIngest({
        now: () => new Date().toISOString(),
      });
    this.orchestrator = new TaskOrchestrator(this.audit);
    this.defaultOwner = config.defaultOwner ?? "guardian";
  }

  private readonly defaultOwner: string;

  /**
   * Handles one raw event: validate → dedupe → classify → triage. Returns the
   * ingest decision and, for actionable events, the task Guardian opened.
   */
  handleEvent(raw: unknown): HandleEventResult {
    const result = this.ingest.ingest(raw);
    if (result.status !== "accepted") {
      this.audit.append({
        actor: "guardian.core",
        action: "event.ingest",
        subject: result.status === "duplicate" ? result.eventId : "unknown",
        outcome: "rejected",
        detail: `${result.status}: ${result.reason}`,
      });
      return { ingest: result };
    }

    const event: GuardianEvent = result.event;
    if (INFORMATIONAL_KINDS.has(event.kind)) {
      this.audit.append({
        actor: "guardian.core",
        action: "event.ingest",
        subject: event.id,
        outcome: "accepted",
        detail: `informational: ${event.kind}`,
      });
      return { ingest: result, triageSkipped: "informational_event" };
    }

    const task = this.openTaskFor(event);
    return { ingest: result, task };
  }

  private openTaskFor(event: GuardianEvent): GuardianTask {
    const severity: Severity = classifySeverity(event.kind);
    this.taskCounter += 1;
    const input: CreateTaskInput = {
      id: `gtask-${event.id}-${this.taskCounter}`,
      description: `${event.kind} reported by ${event.source}`,
      category: event.category,
      severity,
      owner: this.defaultOwner,
      requiredPermission:
        severity === "P0" || severity === "P1" ? "ownerAuthorization" : "approvedExecution",
      verificationCriteria: [`criterion:0 verified for ${event.kind}`],
      eventId: event.id,
    };
    const task = this.orchestrator.create(input);
    this.orchestrator.transition({
      taskId: task.id,
      to: "TRIAGED",
      gate: this.gate,
      outcome: `triaged as ${severity}`,
    });
    const updated = this.orchestrator.get(task.id);
    return updated ?? task;
  }
}
