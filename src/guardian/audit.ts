/**
 * RADARMe — Guardian Audit Log
 * ============================
 *
 * Append-only operational record. Entries are immutable once written; readers
 * receive copies. Guardian writes one entry per decision: event accepted,
 * task transitioned, authorization refused, recovery executed, escalation
 * raised. The log is the evidence trail every verification and post-incident
 * review starts from.
 */

import type { AuditEntry } from "./types";

export type AuditOutcome = AuditEntry["outcome"];

export interface AuditAppend {
  actor: string;
  action: string;
  subject: string;
  outcome: AuditOutcome;
  detail?: string;
  at?: string;
}

export class AuditLog {
  private entries: AuditEntry[] = [];

  append(entry: AuditAppend): AuditEntry {
    const full: AuditEntry = {
      seq: this.entries.length + 1,
      at: entry.at ?? new Date().toISOString(),
      actor: entry.actor,
      action: entry.action,
      subject: entry.subject,
      outcome: entry.outcome,
      ...(entry.detail !== undefined ? { detail: entry.detail } : {}),
    };
    this.entries.push(full);
    return { ...full };
  }

  /** Snapshot copy; mutating the result never affects the log. */
  snapshot(): AuditEntry[] {
    return this.entries.map((entry) => ({ ...entry }));
  }

  /** Entries for one subject (task id, event id, integration name). */
  forSubject(subject: string): AuditEntry[] {
    return this.snapshot().filter((entry) => entry.subject === subject);
  }

  get size(): number {
    return this.entries.length;
  }
}
