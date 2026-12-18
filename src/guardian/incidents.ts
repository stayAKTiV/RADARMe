/**
 * RADARMe — Guardian Incident Management
 * ======================================
 *
 * Evidence-backed incident lifecycle:
 *
 *   DETECTED → TRIAGED → ASSIGNED → INVESTIGATING → RESOLVING → VERIFYING
 *   → CLOSED
 *
 * with the side states ESCALATED, BLOCKED, FAILED and
 * REQUIRES_OWNER_APPROVAL. Recovery actions are bounded and auditable: every
 * state change is recorded in the incident timeline with actor, action and
 * timestamp, and every incident carries the evidence that justified it.
 */

import type { AuditLog } from "./audit";
import type { Severity } from "./types";

export type IncidentState =
  | "DETECTED"
  | "TRIAGED"
  | "ASSIGNED"
  | "INVESTIGATING"
  | "RESOLVING"
  | "VERIFYING"
  | "CLOSED"
  | "ESCALATED"
  | "BLOCKED"
  | "FAILED"
  | "REQUIRES_OWNER_APPROVAL";

const TRANSITIONS: Record<IncidentState, readonly IncidentState[]> = {
  DETECTED: ["TRIAGED", "ESCALATED", "BLOCKED", "FAILED"],
  TRIAGED: [
    "ASSIGNED",
    "INVESTIGATING",
    "RESOLVING",
    "REQUIRES_OWNER_APPROVAL",
    "ESCALATED",
    "BLOCKED",
    "FAILED",
  ],
  ASSIGNED: ["INVESTIGATING", "RESOLVING", "BLOCKED", "FAILED"],
  INVESTIGATING: [
    "RESOLVING",
    "VERIFYING",
    "REQUIRES_OWNER_APPROVAL",
    "ESCALATED",
    "BLOCKED",
    "FAILED",
  ],
  RESOLVING: ["VERIFYING", "BLOCKED", "FAILED"],
  VERIFYING: ["CLOSED", "RESOLVING", "FAILED"],
  CLOSED: [],
  ESCALATED: ["TRIAGED", "FAILED"],
  BLOCKED: ["TRIAGED", "FAILED"],
  FAILED: [],
  REQUIRES_OWNER_APPROVAL: ["RESOLVING", "TRIAGED", "FAILED"],
};

export function canTransitionIncident(from: IncidentState, to: IncidentState): boolean {
  return TRANSITIONS[from].includes(to);
}

export interface IncidentTimelineEntry {
  at: string;
  actor: string;
  action: string;
  detail?: string;
}

export interface Incident {
  id: string;
  title: string;
  severity: Severity;
  state: IncidentState;
  source: string;
  /** Originating event id, when the incident was raised from an event. */
  eventId?: string;
  /** Task opened for the corrective work, when one exists. */
  taskId?: string;
  /** Evidence references backing the incident. */
  evidence: string[];
  timeline: IncidentTimelineEntry[];
  resolution?: string;
  openedAt: string;
  updatedAt: string;
}

export interface OpenIncidentInput {
  id?: string;
  title: string;
  severity: Severity;
  source: string;
  eventId?: string;
  evidence?: string[];
  at?: string;
}

export type IncidentTransition =
  | { to: "TRIAGED" | "ASSIGNED" | "INVESTIGATING" | "RESOLVING" | "VERIFYING" }
  | { to: "CLOSED"; resolution: string }
  | { to: "ESCALATED" | "BLOCKED" | "FAILED" | "REQUIRES_OWNER_APPROVAL"; detail: string };

export class IncidentManager {
  private incidents = new Map<string, Incident>();
  private counter = 0;

  constructor(private readonly audit: AuditLog) {}

  open(input: OpenIncidentInput): Incident {
    const at = input.at ?? new Date().toISOString();
    this.counter += 1;
    const id = input.id ?? `ginc-${at.slice(0, 10)}-${this.counter}`;
    if (this.incidents.has(id)) {
      throw new Error(`incident already exists: ${id}`);
    }
    const incident: Incident = {
      id,
      title: input.title,
      severity: input.severity,
      state: "DETECTED",
      source: input.source,
      ...(input.eventId !== undefined ? { eventId: input.eventId } : {}),
      evidence: [...(input.evidence ?? [])],
      timeline: [
        { at, actor: "guardian.incidents", action: "incident.opened", detail: input.title },
      ],
      openedAt: at,
      updatedAt: at,
    };
    this.incidents.set(id, incident);
    this.audit.append({
      at,
      actor: "guardian.incidents",
      action: "incident.opened",
      subject: id,
      outcome: "accepted",
      detail: `${input.severity} ${input.title}`,
    });
    return { ...incident, timeline: [...incident.timeline], evidence: [...incident.evidence] };
  }

  get(id: string): Incident | undefined {
    const incident = this.incidents.get(id);
    return incident
      ? { ...incident, timeline: [...incident.timeline], evidence: [...incident.evidence] }
      : undefined;
  }

  list(): Incident[] {
    return [...this.incidents.values()].map((incident) => ({
      ...incident,
      timeline: [...incident.timeline],
      evidence: [...incident.evidence],
    }));
  }

  openIncidents(): Incident[] {
    return this.list().filter(
      (incident) => incident.state !== "CLOSED" && incident.state !== "FAILED",
    );
  }

  transition(
    incidentId: string,
    input: IncidentTransition,
    at?: string,
  ):
    | {
        ok: true;
        incident: Incident;
      }
    | { ok: false; reason: string } {
    const incident = this.incidents.get(incidentId);
    if (!incident) return { ok: false, reason: "unknown_incident" };
    const when = at ?? new Date().toISOString();
    if (!canTransitionIncident(incident.state, input.to)) {
      this.audit.append({
        at: when,
        actor: "guardian.incidents",
        action: `incident.transition.${input.to}`,
        subject: incidentId,
        outcome: "rejected",
        detail: `illegal transition ${incident.state} -> ${input.to}`,
      });
      return { ok: false, reason: `illegal_transition:${incident.state}->${input.to}` };
    }
    if (input.to === "CLOSED" && incident.evidence.length === 0) {
      this.audit.append({
        at: when,
        actor: "guardian.incidents",
        action: "incident.transition.CLOSED",
        subject: incidentId,
        outcome: "rejected",
        detail: "closure requires recorded evidence",
      });
      return { ok: false, reason: "closure_requires_evidence" };
    }
    incident.state = input.to;
    incident.updatedAt = when;
    const detail =
      input.to === "CLOSED" ? input.resolution : "detail" in input ? input.detail : undefined;
    incident.timeline.push({
      at: when,
      actor: "guardian.incidents",
      action: `incident.${input.to.toLowerCase()}`,
      ...(detail !== undefined ? { detail } : {}),
    });
    if (input.to === "CLOSED") {
      incident.resolution = input.resolution;
    }
    this.audit.append({
      at: when,
      actor: "guardian.incidents",
      action: `incident.transition.${input.to}`,
      subject: incidentId,
      outcome: input.to === "ESCALATED" ? "escalated" : "executed",
      ...(detail !== undefined ? { detail } : {}),
    });
    return {
      ok: true,
      incident: { ...incident, timeline: [...incident.timeline], evidence: [...incident.evidence] },
    };
  }

  attachEvidence(incidentId: string, evidence: string, at?: string): boolean {
    const incident = this.incidents.get(incidentId);
    if (!incident) return false;
    const when = at ?? new Date().toISOString();
    incident.evidence.push(evidence);
    incident.updatedAt = when;
    incident.timeline.push({
      at: when,
      actor: "guardian.incidents",
      action: "incident.evidence",
      detail: evidence,
    });
    return true;
  }

  /** Restore persisted incidents (used on startup). */
  restore(incidents: readonly Incident[]): void {
    this.incidents = new Map(incidents.map((incident) => [incident.id, { ...incident }]));
    this.counter = Math.max(this.counter, incidents.length);
  }
}
