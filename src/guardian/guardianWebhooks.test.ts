import test from "node:test";
import assert from "node:assert/strict";
import { verifyWebhookDelivery } from "./webhooks";

const SECRET = "guardian-webhook-secret";

async function sign(body: string, secret = SECRET): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `sha256=${hex}`;
}

test("a correctly signed delivery verifies", async () => {
  const body = '{"action":"completed"}';
  const result = await verifyWebhookDelivery(
    {
      rawBody: new TextEncoder().encode(body),
      signatureHeader: await sign(body),
      deliveryId: "d-1",
    },
    SECRET,
  );
  assert.deepEqual(result, { valid: true, deliveryId: "d-1" });
});

test("a tampered body fails signature verification", async () => {
  const body = '{"action":"completed"}';
  const result = await verifyWebhookDelivery(
    { rawBody: new TextEncoder().encode(`${body} `), signatureHeader: await sign(body) },
    SECRET,
  );
  assert.equal(result.valid, false);
  if (!result.valid) assert.equal(result.reason, "signature_mismatch");
});

test("a signature from the wrong secret fails", async () => {
  const body = '{"action":"completed"}';
  const result = await verifyWebhookDelivery(
    { rawBody: new TextEncoder().encode(body), signatureHeader: await sign(body, "other-secret") },
    SECRET,
  );
  assert.equal(result.valid, false);
  if (!result.valid) assert.equal(result.reason, "signature_mismatch");
});

test("verification fails closed on missing secret or missing header", async () => {
  const body = new TextEncoder().encode("{}");
  const noSecret = await verifyWebhookDelivery(
    { rawBody: body, signatureHeader: "sha256=ab" },
    undefined,
  );
  assert.equal(noSecret.valid, false);
  if (!noSecret.valid) assert.equal(noSecret.reason, "secret_not_configured");

  const noHeader = await verifyWebhookDelivery(
    { rawBody: body, signatureHeader: undefined },
    SECRET,
  );
  assert.equal(noHeader.valid, false);
  if (!noHeader.valid) assert.equal(noHeader.reason, "missing_signature_header");
});

test("malformed signature headers are rejected", async () => {
  const body = new TextEncoder().encode("{}");
  for (const header of ["sha1=deadbeef", "sha256=short", "plain-signature"]) {
    const result = await verifyWebhookDelivery({ rawBody: body, signatureHeader: header }, SECRET);
    assert.equal(result.valid, false, header);
    if (!result.valid) assert.equal(result.reason, "malformed_signature_header");
  }
});

test("replayed deliveries are deduplicated by event id at ingest", async () => {
  const { EventIngest } = await import("./events");
  const ingest = new EventIngest();
  const event = {
    id: "delivery-9",
    kind: "cicd.build.failed",
    source: "github-actions",
    occurredAt: "2026-12-18T00:00:00.000Z",
    payload: {},
  };
  assert.equal(ingest.ingest(event).status, "accepted");
  assert.equal(ingest.ingest(event).status, "duplicate");
  assert.equal(ingest.ingest(event).status, "duplicate");
  assert.equal(ingest.acceptedCount, 1);
});
