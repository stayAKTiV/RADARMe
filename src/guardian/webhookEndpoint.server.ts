import "@tanstack/react-start/server-only";

/**
 * RADARMe — Guardian Webhook Endpoint (server wiring)
 * ===================================================
 *
 * Binds the pure webhook handler to the process-wide Guardian runtime and the
 * server environment. This module is server-only: the webhook path is
 * intercepted in `src/server.ts` before any client-reachable pipeline runs,
 * and nothing here is importable from client bundles.
 *
 * Required configuration (owner-provisioned, none assumed):
 *   - GUARDIAN_WEBHOOK_SECRET: the GitHub webhook HMAC secret. Unset means
 *     every delivery is refused with 503 — Guardian fails closed.
 */

import { getGuardianRuntime } from "./runtime.singleton.server";
import { handleGuardianWebhook, type WebhookIngestor } from "./webhookEndpoint";

export const GUARDIAN_WEBHOOK_PATH = "/api/guardian/webhook";

function buildIngestor(runtime: Awaited<ReturnType<typeof getGuardianRuntime>>): WebhookIngestor {
  return {
    ingest(event) {
      const result = runtime.core.handleEvent(event);
      runtime.recordEvent(event);
      if (result.ingest.status === "accepted") {
        return {
          accepted: true,
          detail: result.task ? `triaged as ${result.task.id}` : "informational",
        };
      }
      if (result.ingest.status === "duplicate") {
        return { accepted: false, detail: "duplicate_event" };
      }
      return { accepted: false, detail: `rejected: ${result.ingest.reason}` };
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

export async function handleGuardianWebhookRequest(request: Request): Promise<Response> {
  const runtime = await getGuardianRuntime();
  const rawBody = new Uint8Array(await request.arrayBuffer());
  const headers: Record<string, string> = {};
  request.headers.forEach((value, name) => {
    headers[name.toLowerCase()] = value;
  });
  return handleGuardianWebhook(
    { method: request.method, headers, rawBody },
    {
      secret: process.env.GUARDIAN_WEBHOOK_SECRET,
      ingestor: buildIngestor(runtime),
    },
  );
}
