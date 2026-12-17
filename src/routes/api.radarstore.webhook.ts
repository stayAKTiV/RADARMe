import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

import { verifyWebhookHash } from "@/features/radarstore/flutterwave.server";
import { verifyAndCredit } from "@/features/radarstore/wallet.service.server";

/**
 * Flutterwave webhook endpoint: POST /api/radarstore/webhook
 *
 * 1. Reject any request whose `verif-hash` header does not match FLW_WEBHOOK_HASH.
 * 2. On a successful charge, independently verify the transaction with
 *    Flutterwave and credit the wallet idempotently.
 *
 * A webhook is never trusted on its own: `verifyAndCredit` re-checks the
 * reference, currency, amount and status against the Flutterwave API.
 */
export const Route = createFileRoute("/api/radarstore/webhook")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const hash = request.headers.get("verif-hash");
        if (!verifyWebhookHash(hash)) {
          return new Response(JSON.stringify({ ok: false, error: "Invalid signature" }), {
            status: 401,
            headers: { "content-type": "application/json" },
          });
        }

        let payload: {
          event?: string;
          data?: { id?: number | string; tx_ref?: string; status?: string };
        };
        try {
          payload = (await request.json()) as typeof payload;
        } catch {
          return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), {
            status: 400,
            headers: { "content-type": "application/json" },
          });
        }

        const txRef = payload.data?.tx_ref;
        const txId = payload.data?.id;
        if (!txRef || txId === undefined) {
          return new Response(JSON.stringify({ ok: true, ignored: true }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }

        const result = await verifyAndCredit({ reference: txRef, transactionId: txId });
        return new Response(JSON.stringify(result), {
          status: result.ok ? 200 : 400,
          headers: { "content-type": "application/json" },
        });
      },
    },
  },
});
