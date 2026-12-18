/**
 * RADARMe — Guardian GitHub Event Mapping
 * =======================================
 *
 * Translates GitHub webhook deliveries into normalised Guardian events. The
 * mapping is total and pure: every recognised GitHub event header maps to one
 * dotted Guardian kind (repository.*, cicd.*), and unrecognised headers or
 * malformed payloads map to `undefined` — the endpoint then ignores the
 * delivery rather than guessing.
 *
 * Event ids are stable so EventIngest can deduplicate replayed deliveries.
 */

import type { EventCategory } from "./types";

export interface MappedGithubEvent {
  id: string;
  category: EventCategory;
  kind: string;
  source: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}

function firstIso(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && !Number.isNaN(Date.parse(value))) return value;
  }
  return undefined;
}

function repoName(payload: Record<string, unknown>): string {
  const repo = payload.repository;
  if (typeof repo === "object" && repo !== null) {
    const fullName = (repo as Record<string, unknown>).full_name;
    if (typeof fullName === "string") return fullName;
  }
  return "unknown";
}

export function mapGithubPayload(
  eventHeader: string,
  deliveryId: string | undefined,
  rawPayload: unknown,
): MappedGithubEvent | undefined {
  if (typeof rawPayload !== "object" || rawPayload === null) return undefined;
  const payload = rawPayload as Record<string, unknown>;

  const base = {
    source: `github:${repoName(payload)}`,
    payload,
  };

  const occurredAt =
    firstIso(payload.pushed_at, payload.timestamp, payload.created_at, payload.published_at) ??
    new Date().toISOString();

  switch (eventHeader) {
    case "push": {
      const sha = typeof payload.after === "string" ? payload.after : "unknown";
      const commits = Array.isArray(payload.commits) ? payload.commits : [];
      return {
        ...base,
        id: deliveryId ? `gh-${deliveryId}` : `push-${repoName(payload)}-${sha}`,
        category: "repository",
        kind: "repository.commit",
        occurredAt,
        payload: {
          ...payload,
          commit: sha,
          ref: typeof payload.ref === "string" ? payload.ref : "unknown",
          commitCount: commits.length,
        },
      };
    }
    case "pull_request": {
      const action = typeof payload.action === "string" ? payload.action : "unknown";
      const pr = payload.pull_request;
      const number =
        typeof pr === "object" && pr !== null ? (pr as Record<string, unknown>).number : undefined;
      const merged =
        typeof pr === "object" && pr !== null && (pr as Record<string, unknown>).merged === true;
      const stableId = `pr-${repoName(payload)}-${String(number)}-${action}`;
      let kind: string;
      if (action === "opened" || action === "synchronize" || action === "reopened") {
        kind = "repository.pullRequest.opened";
      } else if (action === "closed" && merged) {
        kind = "repository.pullRequest.merged";
      } else if (action === "closed") {
        kind = "repository.pullRequest.closed";
      } else {
        return undefined;
      }
      return {
        ...base,
        id: deliveryId ? `gh-${deliveryId}` : stableId,
        category: "repository",
        kind,
        occurredAt,
        payload: { ...payload, pullRequestNumber: number, action },
      };
    }
    case "workflow_run": {
      const action = typeof payload.action === "string" ? payload.action : "unknown";
      const run =
        typeof payload.workflow_run === "object" && payload.workflow_run !== null
          ? (payload.workflow_run as Record<string, unknown>)
          : undefined;
      const conclusion = run?.conclusion;
      const runId = run?.id;
      const stableId = `wf-${repoName(payload)}-${String(runId ?? "unknown")}-${action}`;
      if (action === "requested") {
        return {
          ...base,
          id: deliveryId ? `gh-${deliveryId}` : stableId,
          category: "cicd",
          kind: "cicd.build.started",
          occurredAt,
          payload,
        };
      }
      if (action === "completed") {
        return {
          ...base,
          id: deliveryId ? `gh-${deliveryId}` : stableId,
          category: "cicd",
          kind: conclusion === "success" ? "cicd.build.passed" : "cicd.build.failed",
          occurredAt,
          payload: {
            ...payload,
            conclusion,
            runId,
            workflowName: run?.name,
            runUrl: run?.html_url,
          },
        };
      }
      return undefined;
    }
    case "deployment_status": {
      const state = typeof payload.state === "string" ? payload.state : "unknown";
      if (state !== "success" && state !== "failure") return undefined;
      return {
        ...base,
        id: deliveryId
          ? `gh-${deliveryId}`
          : `deploy-${repoName(payload)}-${String(payload.id ?? "unknown")}`,
        category: "cicd",
        kind: state === "success" ? "cicd.deployment.completed" : "cicd.deployment.failed",
        occurredAt,
        payload,
      };
    }
    case "release": {
      const action = typeof payload.action === "string" ? payload.action : "unknown";
      if (action !== "published" && action !== "created") return undefined;
      return {
        ...base,
        id: deliveryId
          ? `gh-${deliveryId}`
          : `release-${repoName(payload)}-${String(
              typeof payload.release === "object" && payload.release !== null
                ? (payload.release as Record<string, unknown>).tag_name
                : "unknown",
            )}`,
        category: "repository",
        kind: "repository.release.created",
        occurredAt,
        payload,
      };
    }
    default:
      return undefined;
  }
}
