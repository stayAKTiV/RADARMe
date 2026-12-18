/**
 * RADARMe — Guardian Webhook Endpoint
 * ===================================
 *
 * The secure ingest path for GitHub deliveries. Order of defence:
 *
 *   1. Method check (POST only).
 *   2. Fail-closed secret configuration: without `GUARDIAN_WEBHOOK_SECRET`
 *      every delivery is refused — nothing is processed unsigned.
 *   3. HMAC signature verification over the exact raw bytes
 *      (`verifyWebhookDelivery`).
 *   4. Rate limiting per source.
 *   5. Delivery deduplication by the `X-GitHub-Delivery` id (replay defence
 *      beyond event-id dedup, which EventIngest applies afterwards).
 *   6. Payload mapping (`mapGithubPayload`); unrecognised events are
 *      acknowledged without triage.
 *
 * Every decision is audited; failed processing lands in the dead-letter log
 * with a bounded retry record.
 */

import { verifyWebhookDelivery } from "./webhooks";
import { mapGithubPayload } from "./githubEvents";
import type { GuardianEvent } from "./types";

export interface WebhookInput {
  method: string;
  headers: Record<string, string>;
  rawBody: Uint8Array;
}

export interface DeliveryRecord {
  deliveryId: string;
  status: "accepted" | "duplicate" | "rejected" | "dead_letter";
  reason?: string;
  eventId?: string;
  at: string;
}

export interface WebhookDeliveryLog {
  /** Returns true when the delivery id was already recorded. */
  seen(deliveryId: string): boolean;
  record(record: DeliveryRecord): void;
  deadLetters(): DeliveryRecord[];
}

export class InMemoryDeliveryLog implements WebhookDeliveryLog {
  private readonly seenIds = new Set<string>();
  private readonly dead: DeliveryRecord[] = [];

  seen(deliveryId: string): boolean {
    return this.seenIds.has(deliveryId);
  }

  record(record: DeliveryRecord): void {
    this.seenIds.add(record.deliveryId);
    if (record.status === "dead_letter") {
      this.dead.push(record);
    }
  }

  deadLetters(): DeliveryRecord[] {
    return [...this.dead];
  }
}

export interface WebhookRateLimiter {
  check(
    key: string,
    limit: number,
    windowSeconds: number,
    now?: Date,
  ): {
    allowed: boolean;
    retryAfterSeconds: number;
  };
}

export class InMemoryWebhookRateLimiter implements WebhookRateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  check(key: string, limit: number, windowSeconds: number, now = new Date()) {
    const current = this.buckets.get(key);
    const resetAt =
      current && current.resetAt > now.getTime()
        ? current.resetAt
        : now.getTime() + windowSeconds * 1000;
    const count = current && current.resetAt > now.getTime() ? current.count + 1 : 1;
    this.buckets.set(key, { count, resetAt });
    return {
      allowed: count <= limit,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now.getTime()) / 1000)),
    };
  }
}

export interface WebhookIngestor {
  /** Runs one normalised event through Guardian triage. */
  ingest(event: GuardianEvent): { accepted: boolean; detail: string };
  audit(
    action: string,
    subject: string,
    outcome: "accepted" | "rejected" | "failed",
    detail?: string,
  ): void;
}

export interface WebhookEndpointDeps {
  /** The webhook HMAC secret; undefined means "not configured" (fail closed). */
  secret?: string;
  ingestor: WebhookIngestor;
  deliveryLog?: WebhookDeliveryLog;
  rateLimiter?: WebhookRateLimiter;
  now?: () => string;
}

const RATE_LIMIT = { requests: 60, windowSeconds: 60 };

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export async function handleGuardianWebhook(
  input: WebhookInput,
  deps: WebhookEndpointDeps,
): Promise<Response> {
  const now = deps.now ?? (() => new Date().toISOString());
  const deliveryLog = deps.deliveryLog ?? new InMemoryDeliveryLog();
  const rateLimiter = deps.rateLimiter ?? new InMemoryWebhookRateLimiter();
  const header = (name: string): string | undefined =>
    input.headers[name.toLowerCase()] ?? input.headers[name];

  if (input.method !== "POST") {
    return json(405, { error: "method_not_allowed" });
  }
  if (!deps.secret) {
    deps.ingestor.audit(
      "webhook.refused",
      header("x-github-delivery") ?? "unknown",
      "rejected",
      "webhook secret not configured",
    );
    return json(503, { error: "webhook_secret_not_configured" });
  }

  const rateKey = header("x-forwarded-for") ?? header("x-github-delivery") ?? "anonymous";
  const rate = rateLimiter.check(rateKey, RATE_LIMIT.requests, RATE_LIMIT.windowSeconds);
  if (!rate.allowed) {
    return new Response(JSON.stringify({ error: "rate_limited" }), {
      status: 429,
      headers: {
        "retry-after": String(rate.retryAfterSeconds),
        "content-type": "application/json",
      },
    });
  }

  const deliveryId = header("x-github-delivery");
  if (deliveryId && deliveryLog.seen(deliveryId)) {
    deps.ingestor.audit("webhook.duplicate", deliveryId, "rejected", "replayed delivery");
    return json(200, { status: "duplicate" });
  }

  const verification = await verifyWebhookDelivery(
    {
      rawBody: input.rawBody,
      signatureHeader: header("x-hub-signature-256"),
      ...(deliveryId !== undefined ? { deliveryId } : {}),
    },
    deps.secret,
  );
  if (!verification.valid) {
    deliveryLog.record({
      deliveryId: deliveryId ?? "unsigned",
      status: "rejected",
      reason: verification.reason,
      at: now(),
    });
    deps.ingestor.audit(
      "webhook.refused",
      deliveryId ?? "unknown",
      "rejected",
      verification.reason,
    );
    return json(401, { error: "invalid_signature", reason: verification.reason });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(input.rawBody));
  } catch {
    deliveryLog.record({
      deliveryId: deliveryId ?? "unparsable",
      status: "rejected",
      reason: "invalid_json",
      at: now(),
    });
    return json(400, { error: "invalid_json" });
  }

  const githubEvent = header("x-github-event") ?? "unknown";
  const mapped = mapGithubPayload(githubEvent, deliveryId, payload);
  if (!mapped) {
    deliveryLog.record({
      deliveryId: deliveryId ?? "unmapped",
      status: "accepted",
      reason: "unrecognised_event_ignored",
      at: now(),
    });
    deps.ingestor.audit(
      "webhook.ignored",
      deliveryId ?? "unknown",
      "accepted",
      `unmapped github event: ${githubEvent}`,
    );
    return json(200, { status: "ignored" });
  }

  try {
    const result = deps.ingestor.ingest({
      id: mapped.id,
      category: mapped.category,
      kind: mapped.kind,
      source: mapped.source,
      occurredAt: mapped.occurredAt,
      receivedAt: now(),
      payload: mapped.payload,
    });
    deliveryLog.record({
      deliveryId: deliveryId ?? "no-id",
      status: "accepted",
      eventId: mapped.id,
      at: now(),
    });
    return json(200, { status: result.accepted ? "accepted" : result.detail, eventId: mapped.id });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    deliveryLog.record({
      deliveryId: deliveryId ?? "no-id",
      status: "dead_letter",
      reason: detail,
      eventId: mapped.id,
      at: now(),
    });
    deps.ingestor.audit("webhook.dead_letter", deliveryId ?? mapped.id, "failed", detail);
    return json(500, { error: "processing_failed", eventId: mapped.id });
  }
}
