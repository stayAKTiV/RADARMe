/**
 * RADARMe — Guardian Webhook Validation
 * =====================================
 *
 * Signature verification and replay defence for the event-driven ingest.
 * Signatures follow the GitHub webhook scheme (`sha256=<hex HMAC of the raw
 * body>`), computed with the Web Crypto API so the same code runs on the
 * Render Node service and a Cloudflare Worker.
 *
 * Rules:
 *   - Verification fails closed: a missing secret, missing header, malformed
 *     signature or mismatched digest rejects the delivery.
 *   - Timing-safe comparison over fixed-length byte arrays.
 *   - Replay protection is handled downstream by `EventIngest` dedup on the
 *     event id carried in the delivery headers.
 */

export interface WebhookDelivery {
  /** Raw request body as bytes. Signature is computed over exactly these. */
  rawBody: Uint8Array;
  /** `X-Hub-Signature-256` style header value. */
  signatureHeader: string | undefined;
  /** Delivery identifier used for replay dedup (e.g. `X-GitHub-Delivery`). */
  deliveryId?: string;
}

export type WebhookVerification =
  { valid: true; deliveryId?: string } | { valid: false; reason: string };

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function hmacSha256(secret: string, body: Uint8Array): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, body as unknown as ArrayBuffer);
  return new Uint8Array(signature);
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/**
 * Verifies one delivery. The raw body must be the exact bytes received —
 * re-serialised JSON will not verify.
 */
export async function verifyWebhookDelivery(
  delivery: WebhookDelivery,
  secret: string | undefined,
): Promise<WebhookVerification> {
  if (!secret) {
    return { valid: false, reason: "secret_not_configured" };
  }
  if (!delivery.signatureHeader) {
    return { valid: false, reason: "missing_signature_header" };
  }
  const match = /^sha256=([0-9a-f]{64})$/i.exec(delivery.signatureHeader.trim());
  if (!match) {
    return { valid: false, reason: "malformed_signature_header" };
  }
  const expected = await hmacSha256(secret, delivery.rawBody);
  const provided = hexToBytes(match[1].toLowerCase());
  if (!timingSafeEqual(expected, provided)) {
    return { valid: false, reason: "signature_mismatch" };
  }
  return {
    valid: true,
    ...(delivery.deliveryId !== undefined ? { deliveryId: delivery.deliveryId } : {}),
  };
}
