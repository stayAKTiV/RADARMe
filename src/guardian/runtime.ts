/**
 * RADARMe — Guardian Runtime
 * ==========================
 *
 * The server-side lifecycle around the Guardian core: controlled
 * initialisation, durable state loading and restoration, background-job
 * lifecycle management with concurrency limits, health evaluation, graceful
 * shutdown and error recovery.
 *
 * Guarantees:
 *   - At most one background worker per job label runs at any time; starting
 *     the same label again while it runs is refused, which prevents duplicate
 *     workers across hot reloads and repeated initialisation calls.
 *   - State is persisted as a versioned snapshot through the configured
 *     GuardianStateStore; loading is strict (an unknown or malformed snapshot
 *     refuses to restore rather than silently resetting memory).
 *   - Shutdown is graceful: running jobs are aborted, final state is
 *     persisted, and the runtime refuses work afterwards.
 */

import { AuditLog } from "./audit";
import { GuardianCore } from "./index";
import { evaluateHealth, type HealthObservation } from "./health";
import { IncidentManager, type Incident } from "./incidents";
import { deserializeSnapshot, type GuardianSnapshot, type GuardianStateStore } from "./persistence";
import { RegressionGuard } from "./regression";
import { ToolRegistry } from "./toolRegistry";
import type { TrustedOwnerDirectory } from "./permissions";
import type { GuardianEvent, GuardianTask, PermissionLevel } from "./types";

export interface GuardianRuntimeOptions {
  permissionLevel: PermissionLevel;
  owners: TrustedOwnerDirectory;
  /** Durable snapshot store. Without one the runtime keeps memory only. */
  store?: GuardianStateStore;
  now?: () => string;
  /** Maximum concurrently running background jobs. */
  maxConcurrentJobs?: number;
}

export interface JobHandle {
  label: string;
  startedAt: string;
  abort: AbortController;
}

export type JobStartResult =
  | { ok: true }
  | { ok: false; reason: "runtime_stopped" | "job_already_running" | "concurrency_limit" };

export interface GuardianStatus {
  running: boolean;
  permissionLevel: PermissionLevel;
  startedAt?: string;
  stoppedAt?: string;
  activeJobs: string[];
  openIncidents: number;
  openTasks: number;
  lastSnapshotAt?: string;
  lastVerifiedCommit?: string;
  lastHealth?: ReturnType<typeof evaluateHealth>;
}

const nowIso = (): string => new Date().toISOString();

export class GuardianRuntime {
  readonly core: GuardianCore;
  readonly incidents: IncidentManager;
  readonly tools = new ToolRegistry();
  readonly regression: RegressionGuard;

  private readonly store?: GuardianStateStore;
  private readonly now: () => string;
  private readonly maxConcurrentJobs: number;
  private jobs = new Map<string, JobHandle>();
  private recentEvents: GuardianEvent[] = [];
  private running = false;
  private stoppedAt?: string;
  private lastSnapshotAt?: string;
  private lastVerifiedCommit?: string;
  private lastHealth?: ReturnType<typeof evaluateHealth>;

  constructor(options: GuardianRuntimeOptions) {
    const audit = new AuditLog();
    this.now = options.now ?? nowIso;
    this.core = new GuardianCore({ permissionLevel: options.permissionLevel }, { audit });
    this.incidents = new IncidentManager(audit);
    this.regression = new RegressionGuard(options.owners);
    this.store = options.store;
    this.maxConcurrentJobs = Math.max(1, options.maxConcurrentJobs ?? 4);
  }

  /**
   * Loads persisted operational state and marks the runtime running. Safe to
   * call repeatedly: an already-running runtime is left untouched.
   */
  async start(): Promise<void> {
    if (this.running) return;
    if (this.store) {
      const snapshot = await this.store.load();
      if (snapshot) {
        // Strict load: the version and shape are re-validated at the runtime
        // boundary so an unknown or malformed document refuses to restore
        // rather than silently resetting operational memory.
        this.restore(deserializeSnapshot(JSON.stringify(snapshot)));
      }
    }
    this.running = true;
    this.stoppedAt = undefined;
    this.core.audit.append({
      at: this.now(),
      actor: "guardian.runtime",
      action: "runtime.start",
      subject: "guardian",
      outcome: "accepted",
      detail: `permission level ${this.core.gate.level}`,
    });
  }

  /** Restores tasks, incidents, waivers, baseline and the verified commit. */
  restore(snapshot: GuardianSnapshot): void {
    this.core.orchestrator.restore(snapshot.tasks);
    this.incidents.restore(snapshot.incidents ?? []);
    this.recentEvents = (snapshot.events ?? []).map((event) => ({
      ...event,
      payload: { ...event.payload },
    }));
    this.regression.restoreWaivers(snapshot.waivers);
    if (snapshot.baseline) {
      this.regression.setBaseline({
        commit: snapshot.baseline.commit,
        recordedAt: snapshot.baseline.recordedAt,
        results: snapshot.baseline.results.map((r) => ({
          name: r.name,
          outcome: r.outcome === "pass" ? "pass" : "fail",
        })),
      });
    }
    this.lastVerifiedCommit = snapshot.lastVerifiedCommit;
  }

  /** Builds the versioned snapshot of current operational memory. */
  snapshot(): GuardianSnapshot {
    return {
      version: 2,
      savedAt: this.now(),
      tasks: this.core.orchestrator.list(),
      incidents: this.incidents.list(),
      baseline: this.regression.getBaseline()
        ? {
            commit: this.regression.getBaseline()!.commit,
            recordedAt: this.regression.getBaseline()!.recordedAt,
            results: this.regression.getBaseline()!.results.map((r) => ({
              name: r.name,
              outcome: r.outcome,
            })),
          }
        : undefined,
      lastVerifiedCommit: this.lastVerifiedCommit,
      events: this.recentEvents,
      waivers: this.regression.listWaivers(),
      audit: this.core.audit.snapshot().slice(-500),
    };
  }

  /** Persists the snapshot. Without a store this is a no-op. */
  async persist(): Promise<void> {
    if (!this.store) return;
    await this.store.save(this.snapshot());
    this.lastSnapshotAt = this.now();
  }

  /**
   * Runs one background job under a label. A second start with the same
   * label while the job runs is refused, so repeated runtime initialisation
   * or hot reloads never duplicate workers.
   */
  runJob(label: string, job: (signal: AbortSignal) => Promise<void>): JobStartResult {
    if (!this.running) return { ok: false, reason: "runtime_stopped" };
    if (this.jobs.has(label)) return { ok: false, reason: "job_already_running" };
    if (this.jobs.size >= this.maxConcurrentJobs) {
      return { ok: false, reason: "concurrency_limit" };
    }
    const abort = new AbortController();
    this.jobs.set(label, { label, startedAt: this.now(), abort });
    void job(abort.signal)
      .catch((error) => {
        this.core.audit.append({
          at: this.now(),
          actor: "guardian.runtime",
          action: "job.failed",
          subject: label,
          outcome: "failed",
          detail: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => {
        this.jobs.delete(label);
      });
    return { ok: true };
  }

  jobHandle(label: string): JobHandle | undefined {
    const handle = this.jobs.get(label);
    return handle ? { ...handle, abort: handle.abort } : undefined;
  }

  stopJob(label: string): boolean {
    const handle = this.jobs.get(label);
    if (!handle) return false;
    handle.abort.abort();
    return true;
  }

  /** Records health observations and stores the evaluation. */
  observeHealth(observations: HealthObservation[]): ReturnType<typeof evaluateHealth> {
    const report = evaluateHealth(observations);
    this.lastHealth = report;
    this.core.audit.append({
      at: this.now(),
      actor: "guardian.runtime",
      action: "health.evaluated",
      subject: "guardian",
      outcome: report.healthy ? "accepted" : "rejected",
      detail: `worst severity ${report.worstSeverity}`,
    });
    return report;
  }

  recordVerifiedCommit(commit: string): void {
    this.lastVerifiedCommit = commit;
    this.core.audit.append({
      at: this.now(),
      actor: "guardian.runtime",
      action: "commit.verified",
      subject: commit,
      outcome: "accepted",
    });
  }

  /** Records one processed event in the bounded durable event log. */
  recordEvent(event: GuardianEvent): void {
    this.recentEvents.push(event);
    if (this.recentEvents.length > 200) {
      this.recentEvents = this.recentEvents.slice(-200);
    }
    this.core.audit.append({
      at: this.now(),
      actor: "guardian.runtime",
      action: "event.recorded",
      subject: event.id,
      outcome: "accepted",
      detail: event.kind,
    });
  }

  recentEventLog(): GuardianEvent[] {
    return this.recentEvents.map((event) => ({ ...event, payload: { ...event.payload } }));
  }

  get lastKnownVerifiedCommit(): string | undefined {
    return this.lastVerifiedCommit;
  }

  status(): GuardianStatus {
    return {
      running: this.running,
      permissionLevel: this.core.gate.level,
      ...(this.running
        ? { startedAt: this.core.audit.forSubject("guardian")[0]?.at }
        : { ...(this.stoppedAt !== undefined ? { stoppedAt: this.stoppedAt } : {}) }),
      activeJobs: [...this.jobs.keys()],
      openIncidents: this.incidents.openIncidents().length,
      openTasks: this.core.orchestrator
        .list()
        .filter((task) => !["COMPLETED", "FAILED", "ROLLED_BACK"].includes(task.state)).length,
      ...(this.lastSnapshotAt !== undefined ? { lastSnapshotAt: this.lastSnapshotAt } : {}),
      ...(this.lastVerifiedCommit !== undefined
        ? { lastVerifiedCommit: this.lastVerifiedCommit }
        : {}),
      ...(this.lastHealth !== undefined ? { lastHealth: this.lastHealth } : {}),
    };
  }

  /**
   * Graceful shutdown: aborts jobs, persists final state, marks the runtime
   * stopped. Idempotent.
   */
  async stop(): Promise<void> {
    if (!this.running) return;
    for (const handle of this.jobs.values()) {
      handle.abort.abort();
    }
    this.jobs.clear();
    try {
      await this.persist();
    } finally {
      this.running = false;
      this.stoppedAt = this.now();
      this.core.audit.append({
        at: this.stoppedAt,
        actor: "guardian.runtime",
        action: "runtime.stop",
        subject: "guardian",
        outcome: "accepted",
      });
    }
  }
}
