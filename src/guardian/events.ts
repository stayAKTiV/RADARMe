/**
 * RADARMe — Guardian Event Ingest
 * ===============================
 *
 * Validates, classifies and deduplicates every observation before Guardian
 * reacts to it. Untrusted payloads never reach the orchestration layer
 * unvalidated: malformed events are rejected, replays are identified by event
 * id, and a per-ingest rate ceiling bounds runaway producers.
 */

import type { EventCategory, GuardianEvent, Severity } from "./types";

const CATEGORIES: readonly EventCategory[] = ["repository", "cicd", "application", "maintenance"];

export type IngestResult =
  | { status: "accepted"; event: GuardianEvent }
  | { status: "rejected"; reason: string }
  | { status: "duplicate"; eventId: string; reason: "replayed_event" };

export interface IngestOptions {
  /** Maximum accepted events per ingest window. Bounds runaway producers. */
  maxPerWindow?: number;
  windowMs?: number;
  now?: () => string;
}

function isIsoTimestamp(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

/** Severity defaults per event kind. Unmapped kinds are P3 (minor defect). */
const KIND_SEVERITY: Record<string, Severity> = {
  "repository.commit": "P4",
  "repository.pullRequest.opened": "P4",
  "repository.pullRequest.merged": "P3",
  "repository.branch.deleted": "P4",
  "repository.release.created": "P3",
  "cicd.build.started": "P4",
  "cicd.build.passed": "P4",
  "cicd.build.failed": "P2",
  "cicd.tests.failed": "P2",
  "cicd.deployment.completed": "P4",
  "cicd.deployment.failed": "P1",
  "application.service.unavailable": "P1",
  "application.api.errorSpike": "P2",
  "application.database.connectionFailure": "P1",
  "application.authentication.failureSpike": "P0",
  "application.runtime.exception": "P2",
  "application.memory.abnormalGrowth": "P2",
  "maintenance.cache.thresholdExceeded": "P3",
  "maintenance.temporaryFiles.stale": "P4",
  "maintenance.asset.loadingFailure": "P2",
  "maintenance.resource.disposalFailure": "P2",
  "maintenance.dependency.updateRequired": "P3",
};

export function classifySeverity(kind: string): Severity {
  return KIND_SEVERITY[kind] ?? "P3";
}

export function categorizeKind(kind: string): EventCategory | undefined {
  const prefix = kind.split(".")[0];
  return CATEGORIES.find((category) => category === prefix);
}

export class EventIngest {
  private readonly lastSeen = new Map<string, string>();
  private readonly windowTimestamps: number[] = [];
  private readonly maxPerWindow: number;
  private readonly windowMs: number;
  private readonly now: () => string;

  constructor(options: IngestOptions = {}) {
    this.maxPerWindow = Math.max(1, options.maxPerWindow ?? 120);
    this.windowMs = Math.max(1, options.windowMs ?? 60_000);
    this.now = options.now ?? (() => new Date().toISOString());
  }

  /**
   * Validates one raw event and returns the ingest decision. Events already
   * seen (by id) are reported as duplicates so callers can drop replays
   * without triaging them again.
   */
  ingest(raw: unknown): IngestResult {
    if (typeof raw !== "object" || raw === null) {
      return { status: "rejected", reason: "payload_not_object" };
    }
    const candidate = raw as Record<string, unknown>;
    const id = candidate.id;
    if (typeof id !== "string" || id.length === 0 || id.length > 256) {
      return { status: "rejected", reason: "invalid_event_id" };
    }
    const kind = candidate.kind;
    if (typeof kind !== "string" || !/^[\w-]+(\.[\w-]+)+$/.test(kind)) {
      return { status: "rejected", reason: "invalid_event_kind" };
    }
    const category = categorizeKind(kind);
    if (!category) {
      return { status: "rejected", reason: "unknown_event_category" };
    }
    if (typeof candidate.source !== "string" || candidate.source.length === 0) {
      return { status: "rejected", reason: "invalid_source" };
    }
    if (!isIsoTimestamp(candidate.occurredAt)) {
      return { status: "rejected", reason: "invalid_occurred_at" };
    }
    if (
      typeof candidate.payload !== "object" ||
      candidate.payload === null ||
      Array.isArray(candidate.payload)
    ) {
      return { status: "rejected", reason: "invalid_payload" };
    }
    if (this.lastSeen.has(id)) {
      return { status: "duplicate", eventId: id, reason: "replayed_event" };
    }

    const windowStart = Date.now() - this.windowMs;
    while (this.windowTimestamps.length > 0 && this.windowTimestamps[0] < windowStart) {
      this.windowTimestamps.shift();
    }
    if (this.windowTimestamps.length >= this.maxPerWindow) {
      return { status: "rejected", reason: "rate_limited" };
    }

    this.windowTimestamps.push(Date.now());
    this.lastSeen.set(id, this.now());
    return {
      status: "accepted",
      event: {
        id,
        category,
        kind,
        source: candidate.source,
        occurredAt: candidate.occurredAt,
        receivedAt: this.now(),
        payload: candidate.payload as Record<string, unknown>,
      },
    };
  }

  /** Number of distinct events accepted so far. */
  get acceptedCount(): number {
    return this.lastSeen.size;
  }
}
