/**
 * RADARMe — Guardian Operational Persistence
 * ==========================================
 *
 * Versioned snapshots of Guardian's operational memory: the regression
 * baseline, open and completed tasks, waivers and audit entries. Guardian has
 * no database of its own and introduces no second source of truth — the
 * snapshot serialises to a plain versioned document that a store adapter
 * (Phase 2: the existing D1/Node persistence stack) can hold. Loading is
 * strict: an unknown version or malformed document refuses to load rather
 * than silently resetting operational memory.
 */

import type { Incident } from "./incidents";
import type { Waiver } from "./regression";
import type { GuardianEvent, GuardianTask } from "./types";

export const SNAPSHOT_VERSION = 2;

export interface GuardianSnapshot {
  version: typeof SNAPSHOT_VERSION;
  savedAt: string;
  tasks: GuardianTask[];
  incidents?: Incident[];
  /** Regression baseline commit and results, when recorded. */
  baseline?: {
    commit: string;
    recordedAt: string;
    results: Array<{ name: string; outcome: string }>;
  };
  /** Last commit whose verification passed, when known. */
  lastVerifiedCommit?: string;
  /** Bounded recent event log (durable event storage rides the snapshot). */
  events?: GuardianEvent[];
  waivers: Waiver[];
  audit: Array<{
    seq: number;
    at: string;
    actor: string;
    action: string;
    subject: string;
    outcome: string;
    detail?: string;
  }>;
}

export interface GuardianStateStore {
  save(snapshot: GuardianSnapshot): Promise<void>;
  load(): Promise<GuardianSnapshot | undefined>;
}

export function serializeSnapshot(snapshot: Omit<GuardianSnapshot, "version">): string {
  return JSON.stringify({ ...snapshot, version: SNAPSHOT_VERSION }, null, 2);
}

export function deserializeSnapshot(json: string): GuardianSnapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error("guardian snapshot: invalid json");
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("guardian snapshot: not an object");
  }
  const doc = parsed as Record<string, unknown>;
  if (doc.version !== SNAPSHOT_VERSION) {
    throw new Error(`guardian snapshot: unsupported version ${String(doc.version)}`);
  }
  if (!Array.isArray(doc.tasks) || !Array.isArray(doc.audit) || !Array.isArray(doc.waivers)) {
    throw new Error("guardian snapshot: missing required collections");
  }
  if (typeof doc.savedAt !== "string") {
    throw new Error("guardian snapshot: missing savedAt");
  }
  return parsed as GuardianSnapshot;
}

/**
 * In-memory store used by tests and by deployments that have not yet wired a
 * durable adapter. It is explicitly a stand-in, not a persistence solution.
 */
export class InMemoryStateStore implements GuardianStateStore {
  private snapshot: GuardianSnapshot | undefined;

  async save(snapshot: GuardianSnapshot): Promise<void> {
    this.snapshot = JSON.parse(JSON.stringify(snapshot)) as GuardianSnapshot;
  }

  async load(): Promise<GuardianSnapshot | undefined> {
    return this.snapshot
      ? (JSON.parse(JSON.stringify(this.snapshot)) as GuardianSnapshot)
      : undefined;
  }
}
