import test from "node:test";
import assert from "node:assert/strict";
import { AuditLog } from "./audit";
import { GuardianCore } from "./index";
import { InMemoryStateStore, deserializeSnapshot, serializeSnapshot } from "./persistence";
import { withBoundedRetries } from "./retry";

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: "evt-1",
    kind: "cicd.build.failed",
    source: "github-actions",
    occurredAt: "2026-12-18T00:00:00.000Z",
    payload: { run: 42 },
    ...overrides,
  };
}

test("core accepts, classifies and triages an actionable event into a task", () => {
  const guardian = new GuardianCore({ permissionLevel: "approvedExecution" });
  const { ingest, task, triageSkipped } = guardian.handleEvent(event());
  assert.equal(ingest.status, "accepted");
  assert.equal(triageSkipped, undefined);
  assert.equal(task?.severity, "P2");
  assert.equal(task?.state, "TRIAGED");
  assert.equal(task?.requiredPermission, "approvedExecution");
});

test("informational events are recorded but never open tasks", () => {
  const guardian = new GuardianCore({ permissionLevel: "approvedExecution" });
  const { task, triageSkipped } = guardian.handleEvent(event({ kind: "cicd.build.passed" }));
  assert.equal(triageSkipped, "informational_event");
  assert.equal(task, undefined);
  assert.equal(guardian.orchestrator.list().length, 0);
});

test("P0/P1 events open owner-authorization tasks", () => {
  const guardian = new GuardianCore({ permissionLevel: "approvedExecution" });
  const { task } = guardian.handleEvent(event({ kind: "application.authentication.failureSpike" }));
  assert.equal(task?.severity, "P0");
  assert.equal(task?.requiredPermission, "ownerAuthorization");
});

test("replayed events are dropped before triage", () => {
  const guardian = new GuardianCore({ permissionLevel: "approvedExecution" });
  guardian.handleEvent(event());
  const second = guardian.handleEvent(event());
  assert.equal(second.ingest.status, "duplicate");
  assert.equal(second.task, undefined);
  assert.equal(guardian.orchestrator.list().length, 1);
});

test("malformed events never reach triage", () => {
  const guardian = new GuardianCore({ permissionLevel: "approvedExecution" });
  const { ingest, task } = guardian.handleEvent(event({ occurredAt: "tuesday" }));
  assert.equal(ingest.status, "rejected");
  assert.equal(task, undefined);
  assert.equal(guardian.orchestrator.list().length, 0);
});

test("bounded retries stop at the limit and classify the failure", async () => {
  let attempts = 0;
  const result = await withBoundedRetries(
    async () => {
      attempts += 1;
      throw new Error("tool crashed");
    },
    { maxAttempts: 3 },
  );
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.attempts, 3);
    assert.equal(result.errorClass, "Error");
  }
  assert.equal(attempts, 3);

  let nonRetryableAttempts = 0;
  const refused = await withBoundedRetries(
    async () => {
      nonRetryableAttempts += 1;
      throw new Error("permission denied");
    },
    { maxAttempts: 3, retryOn: () => false },
  );
  assert.equal(refused.ok, false);
  assert.equal(nonRetryableAttempts, 1);
});

test("bounded retries succeed after transient failures", async () => {
  let attempts = 0;
  const result = await withBoundedRetries(
    async () => {
      attempts += 1;
      if (attempts < 3) throw new Error("flaky tool");
      return "done";
    },
    { maxAttempts: 5 },
  );
  assert.deepEqual(result, { ok: true, value: "done", attempts: 3 });
});

test("audit log is append-only and immutable to readers", () => {
  const audit = new AuditLog();
  audit.append({ actor: "t", action: "a", subject: "s", outcome: "accepted" });
  const snapshot = audit.snapshot();
  snapshot[0].action = "tampered";
  assert.equal(audit.snapshot()[0].action, "a");
  assert.equal(audit.size, 1);
});

test("operational state round-trips through a versioned snapshot", async () => {
  const guardian = new GuardianCore({ permissionLevel: "approvedExecution" });
  guardian.handleEvent(event());
  const snapshot = {
    savedAt: "2026-12-18T00:00:00.000Z",
    tasks: guardian.orchestrator.list(),
    waivers: [],
    audit: guardian.audit.snapshot(),
    lastVerifiedCommit: "41d1314",
  };
  const json = serializeSnapshot(snapshot);
  const restored = deserializeSnapshot(json);
  assert.equal(restored.version, 1);
  assert.equal(restored.tasks[0].state, "TRIAGED");
  assert.equal(restored.lastVerifiedCommit, "41d1314");

  const store = new InMemoryStateStore();
  await store.save(restored);
  const loaded = await store.load();
  assert.equal(loaded?.tasks.length, 1);
});

test("snapshot loading refuses unknown versions and malformed documents", () => {
  assert.throws(
    () =>
      deserializeSnapshot(
        JSON.stringify({ version: 99, savedAt: "t", tasks: [], audit: [], waivers: [] }),
      ),
    /unsupported version/,
  );
  assert.throws(() => deserializeSnapshot("{not json"), /invalid json/);
  assert.throws(
    () => deserializeSnapshot(JSON.stringify({ version: 1, savedAt: "t" })),
    /missing required collections/,
  );
});
