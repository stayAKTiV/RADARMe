import test from "node:test";
import assert from "node:assert/strict";
import { mapGithubPayload } from "./githubEvents";
import {
  handleGuardianWebhook,
  InMemoryDeliveryLog,
  InMemoryWebhookRateLimiter,
  type WebhookIngestor,
} from "./webhookEndpoint";
import { OwnerAllowlist } from "./permissions";
import { GuardianRuntime } from "./runtime";
import type { GuardianEvent } from "./types";

const SECRET = "guardian-webhook-secret-for-tests";

function ingestorFor(runtime: GuardianRuntime): WebhookIngestor {
  return {
    ingest(event) {
      const result = runtime.core.handleEvent(event);
      runtime.recordEvent(event);
      return {
        accepted: result.ingest.status === "accepted",
        detail: result.ingest.status === "accepted" ? "accepted" : result.ingest.status,
      };
    },
    audit(action, subject, outcome, detail) {
      runtime.core.audit.append({
        actor: "guardian.webhook",
        action,
        subject,
        outcome,
        ...(detail !== undefined ? { detail } : {}),
      });
    },
  };
}

function runtime(): GuardianRuntime {
  return new GuardianRuntime({
    permissionLevel: "approvedExecution",
    owners: new OwnerAllowlist(["rem"]),
  });
}

async function sign(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return `sha256=${[...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function request(body: string, headers: Record<string, string>, method = "POST") {
  return { method, headers, rawBody: new TextEncoder().encode(body) };
}

test("a valid push delivery is accepted, recorded and triaged", async () => {
  const rt = runtime();
  const body = JSON.stringify({ after: "abc1234", ref: "refs/heads/main", commits: [{}] });
  const response = await handleGuardianWebhook(
    request(body, {
      "x-hub-signature-256": await sign(body),
      "x-github-event": "push",
      "x-github-delivery": "d-1",
    }),
    { secret: SECRET, ingestor: ingestorFor(rt) },
  );
  assert.equal(response.status, 200);
  const result = (await response.json()) as { status: string };
  assert.equal(result.status, "accepted");
  assert.equal(rt.recentEventLog().length, 1);
});

test("an invalid signature is refused with 401 and audited", async () => {
  const rt = runtime();
  const body = JSON.stringify({ after: "abc" });
  const response = await handleGuardianWebhook(
    request(body, {
      "x-hub-signature-256": "sha256=" + "0".repeat(64),
      "x-github-event": "push",
      "x-github-delivery": "d-2",
    }),
    { secret: SECRET, ingestor: ingestorFor(rt) },
  );
  assert.equal(response.status, 401);
  assert.equal(rt.recentEventLog().length, 0);
  assert.ok(rt.core.audit.snapshot().some((e) => e.outcome === "rejected"));
});

test("a replayed delivery is acknowledged as duplicate and never triaged twice", async () => {
  const rt = runtime();
  const log = new InMemoryDeliveryLog();
  const body = JSON.stringify({ after: "abc1234", ref: "refs/heads/main", commits: [] });
  const headers = {
    "x-hub-signature-256": await sign(body),
    "x-github-event": "push",
    "x-github-delivery": "d-3",
  };
  const first = await handleGuardianWebhook(request(body, headers), {
    secret: SECRET,
    ingestor: ingestorFor(rt),
    deliveryLog: log,
  });
  assert.equal(first.status, 200);
  const replay = await handleGuardianWebhook(request(body, headers), {
    secret: SECRET,
    ingestor: ingestorFor(rt),
    deliveryLog: log,
  });
  const result = (await replay.json()) as { status: string };
  assert.equal(result.status, "duplicate");
  assert.equal(rt.recentEventLog().length, 1);
});

test("a failed workflow run opens a corrective task", async () => {
  const rt = runtime();
  const body = JSON.stringify({
    action: "completed",
    workflow_run: {
      id: 99,
      name: "RADARMe Guardian",
      conclusion: "failure",
      html_url: "https://github.com/stayAKTiV/RADARMe/actions/runs/99",
    },
    repository: { full_name: "stayAKTiV/RADARMe" },
  });
  const response = await handleGuardianWebhook(
    request(body, {
      "x-hub-signature-256": await sign(body),
      "x-github-event": "workflow_run",
      "x-github-delivery": "d-4",
    }),
    { secret: SECRET, ingestor: ingestorFor(rt) },
  );
  assert.equal(response.status, 200);
  const tasks = rt.core.orchestrator.list();
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].category, "cicd");
  assert.ok(tasks[0].description.includes("cicd.build.failed"));
});

test("without a configured secret every delivery is refused with 503", async () => {
  const rt = runtime();
  const body = JSON.stringify({});
  const response = await handleGuardianWebhook(
    request(body, {
      "x-hub-signature-256": await sign(body),
      "x-github-event": "push",
    }),
    { ingestor: ingestorFor(rt) },
  );
  assert.equal(response.status, 503);
});

test("requests beyond the rate ceiling are refused with 429", async () => {
  const rt = runtime();
  const limiter = new InMemoryWebhookRateLimiter();
  const body = JSON.stringify({ unknown: true });
  const deps = { secret: SECRET, ingestor: ingestorFor(rt), rateLimiter: limiter };
  for (let i = 0; i < 60; i += 1) {
    const response = await handleGuardianWebhook(
      request(body, {
        "x-hub-signature-256": await sign(body),
        "x-github-event": "ping",
        "x-github-delivery": `burst-${i}`,
        "x-forwarded-for": "1.2.3.4",
      }),
      deps,
    );
    assert.equal(response.status, 200);
  }
  const limited = await handleGuardianWebhook(
    request(body, {
      "x-hub-signature-256": await sign(body),
      "x-github-event": "ping",
      "x-github-delivery": "burst-61",
      "x-forwarded-for": "1.2.3.4",
    }),
    deps,
  );
  assert.equal(limited.status, 429);
});

test("a processing failure lands in the dead-letter log", async () => {
  const rt = runtime();
  const failing: WebhookIngestor = {
    ingest: () => {
      throw new Error("triage persistence unavailable");
    },
    audit: () => undefined,
  };
  const log = new InMemoryDeliveryLog();
  const body = JSON.stringify({ after: "abc1234", ref: "refs/heads/main", commits: [] });
  const response = await handleGuardianWebhook(
    request(body, {
      "x-hub-signature-256": await sign(body),
      "x-github-event": "push",
      "x-github-delivery": "d-9",
    }),
    { secret: SECRET, ingestor: failing, deliveryLog: log },
  );
  assert.equal(response.status, 500);
  assert.equal(log.deadLetters().length, 1);
  assert.equal(log.deadLetters()[0].reason, "triage persistence unavailable");
});

test("non-POST requests are refused", async () => {
  const rt = runtime();
  const response = await handleGuardianWebhook(request("", {}, "GET"), {
    secret: SECRET,
    ingestor: ingestorFor(rt),
  });
  assert.equal(response.status, 405);
});

test("github payloads map to the expected guardian kinds", () => {
  const push = mapGithubPayload("push", "x1", {
    after: "abc",
    ref: "refs/heads/main",
    commits: [1, 2],
    repository: { full_name: "stayAKTiV/RADARMe" },
  });
  assert.equal(push?.kind, "repository.commit");
  assert.equal(push?.id, "gh-x1");

  const prMerged = mapGithubPayload("pull_request", "x2", {
    action: "closed",
    pull_request: { number: 31, merged: true },
    repository: { full_name: "stayAKTiV/RADARMe" },
  });
  assert.equal(prMerged?.kind, "repository.pullRequest.merged");

  const deployFailure = mapGithubPayload("deployment_status", "x3", {
    state: "failure",
    repository: { full_name: "stayAKTiV/RADARMe" },
  });
  assert.equal(deployFailure?.kind, "cicd.deployment.failed");

  const unknown = mapGithubPayload("fork", "x4", {});
  assert.equal(unknown, undefined);
});

test("a mapped event deduplicates by its stable id", () => {
  const rt = runtime();
  const ingestor = ingestorFor(rt);
  const event = mapGithubPayload("push", undefined, {
    after: "abc1234",
    ref: "refs/heads/main",
    commits: [],
    repository: { full_name: "stayAKTiV/RADARMe" },
  }) as GuardianEvent;
  const first = rt.core.handleEvent(event);
  const second = rt.core.handleEvent(event);
  assert.equal(first.ingest.status, "accepted");
  assert.equal(second.ingest.status, "duplicate");
  assert.ok(ingestor);
});
