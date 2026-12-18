import test from "node:test";
import assert from "node:assert/strict";
import { classifySeverity, EventIngest } from "./events";

function baseEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "evt-1",
    kind: "cicd.build.failed",
    source: "github-actions",
    occurredAt: "2026-12-18T00:00:00.000Z",
    payload: { run: 42 },
    ...overrides,
  };
}

test("ingest accepts a well-formed event and normalises it", () => {
  const ingest = new EventIngest();
  const result = ingest.ingest(baseEvent());
  assert.equal(result.status, "accepted");
  if (result.status === "accepted") {
    assert.equal(result.event.category, "cicd");
    assert.equal(result.event.kind, "cicd.build.failed");
    assert.deepEqual(result.event.payload, { run: 42 });
  }
});

test("ingest rejects malformed events with precise reasons", () => {
  const ingest = new EventIngest();
  const cases: Array<[unknown, string]> = [
    [null, "payload_not_object"],
    ["event", "payload_not_object"],
    [baseEvent({ id: "" }), "invalid_event_id"],
    [baseEvent({ id: 7 }), "invalid_event_id"],
    [baseEvent({ kind: "not-a-kind" }), "invalid_event_kind"],
    [baseEvent({ kind: "unknownzone.build.failed" }), "unknown_event_category"],
    [baseEvent({ source: "" }), "invalid_source"],
    [baseEvent({ occurredAt: "yesterday" }), "invalid_occurred_at"],
    [baseEvent({ payload: "run" }), "invalid_payload"],
    [baseEvent({ payload: [1] }), "invalid_payload"],
  ];
  for (const [raw, reason] of cases) {
    const result = ingest.ingest(raw);
    assert.equal(result.status, "rejected", `${JSON.stringify(raw)} should be rejected`);
    if (result.status === "rejected") assert.equal(result.reason, reason);
  }
});

test("ingest identifies replayed events by id", () => {
  const ingest = new EventIngest();
  assert.equal(ingest.ingest(baseEvent()).status, "accepted");
  const replay = ingest.ingest(baseEvent());
  assert.equal(replay.status, "duplicate");
  if (replay.status === "duplicate") {
    assert.equal(replay.reason, "replayed_event");
    assert.equal(replay.eventId, "evt-1");
  }
});

test("ingest rate-limits runaway producers within the window", () => {
  const ingest = new EventIngest({ maxPerWindow: 3, windowMs: 60_000 });
  for (let i = 0; i < 3; i += 1) {
    const result = ingest.ingest(baseEvent({ id: `evt-${i}` }));
    assert.equal(result.status, "accepted");
  }
  const limited = ingest.ingest(baseEvent({ id: "evt-overflow" }));
  assert.equal(limited.status, "rejected");
  if (limited.status === "rejected") assert.equal(limited.reason, "rate_limited");
});

test("severity mapping ranks security and deployment failures highest", () => {
  assert.equal(classifySeverity("application.authentication.failureSpike"), "P0");
  assert.equal(classifySeverity("cicd.deployment.failed"), "P1");
  assert.equal(classifySeverity("application.database.connectionFailure"), "P1");
  assert.equal(classifySeverity("cicd.build.failed"), "P2");
  assert.equal(classifySeverity("maintenance.cache.thresholdExceeded"), "P3");
  assert.equal(classifySeverity("maintenance.temporaryFiles.stale"), "P4");
  assert.equal(classifySeverity("repository.commit"), "P4");
  assert.equal(classifySeverity("some.unmapped.kind"), "P3");
});
