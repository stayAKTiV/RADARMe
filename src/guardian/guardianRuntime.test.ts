import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryStateStore, serializeSnapshot } from "./persistence";
import { OwnerAllowlist } from "./permissions";
import { GuardianRuntime } from "./runtime";

const OWNERS = new OwnerAllowlist(["rem"]);

function runtime(store?: InMemoryStateStore): GuardianRuntime {
  return new GuardianRuntime({
    permissionLevel: "approvedExecution",
    owners: OWNERS,
    ...(store ? { store } : {}),
  });
}

test("runtime starts once and reports its status", async () => {
  const rt = runtime();
  await rt.start();
  await rt.start();
  const status = rt.status();
  assert.equal(status.running, true);
  assert.equal(status.permissionLevel, "approvedExecution");
  assert.deepEqual(status.activeJobs, []);
  await rt.stop();
  assert.equal(rt.status().running, false);
});

test("jobs are refused when duplicated, stopped, or over the concurrency limit", async () => {
  const rt = new GuardianRuntime({
    permissionLevel: "approvedExecution",
    owners: OWNERS,
    maxConcurrentJobs: 2,
  });
  const firstStart = rt.runJob("worker", async () => {
    await new Promise(() => undefined);
  });
  assert.equal(firstStart.ok, false);
  if (!firstStart.ok) assert.equal(firstStart.reason, "runtime_stopped");

  await rt.start();
  let release: (() => void) | undefined;
  let releaseOther: (() => void) | undefined;
  const started = rt.runJob(
    "worker",
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
  );
  assert.equal(started.ok, true);
  const duplicate = rt.runJob("worker", async () => undefined);
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.reason, "job_already_running");

  const second = rt.runJob(
    "other",
    () =>
      new Promise<void>((resolve) => {
        releaseOther = resolve;
      }),
  );
  assert.equal(second.ok, true);
  const third = rt.runJob("third", async () => undefined);
  assert.equal(third.ok, false);
  if (!third.ok) assert.equal(third.reason, "concurrency_limit");

  assert.equal(rt.stopJob("worker"), true);
  release?.();
  releaseOther?.();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(rt.status().activeJobs, []);
  await rt.stop();
});

test("state restores across a restart", async () => {
  const store = new InMemoryStateStore();
  const first = runtime(store);
  await first.start();
  const task = first.core.orchestrator.create({
    id: "gtask-restore-1",
    description: "restore me",
    category: "application",
    severity: "P2",
    owner: "guardian",
    requiredPermission: "approvedExecution",
    verificationCriteria: ["criterion:0 verified"],
  });
  first.core.orchestrator.transition({ taskId: task.id, to: "TRIAGED", gate: first.core.gate });
  const incident = first.incidents.open({
    id: "ginc-1",
    title: "cache over quota",
    severity: "P3",
    source: "maintenance",
  });
  first.incidents.attachEvidence(incident.id, "evidence: inventory report");
  first.recordVerifiedCommit("abc1234");
  await first.persist();
  await first.stop();

  const second = runtime(store);
  await second.start();
  assert.equal(second.core.orchestrator.get("gtask-restore-1")?.state, "TRIAGED");
  assert.equal(second.incidents.get("ginc-1")?.state, "DETECTED");
  assert.equal(second.lastKnownVerifiedCommit, "abc1234");
  await second.stop();
});

test("a malformed snapshot refuses to load instead of resetting memory", async () => {
  const broken = {
    save: async () => undefined,
    load: async () =>
      JSON.parse(
        serializeSnapshot({
          savedAt: "2026-12-18T00:00:00.000Z",
          tasks: [],
          waivers: [],
          audit: [],
        }).replace('"version": 2', '"version": 99'),
      ),
  };
  const rt = runtime(broken as never);
  await assert.rejects(() => rt.start(), /unsupported version/);
});

test("health observations are evaluated and ranked", async () => {
  const rt = runtime();
  await rt.start();
  const report = rt.observeHealth([
    { check: "database connectivity", ok: false, at: "2026-12-18T00:00:00.000Z" },
    { check: "app availability", ok: true, at: "2026-12-18T00:00:00.000Z" },
  ]);
  assert.equal(report.healthy, false);
  assert.equal(report.worstSeverity, "P1");
  assert.equal(rt.status().lastHealth?.worstSeverity, "P1");
  await rt.stop();
});

test("incident lifecycle follows the state machine and requires evidence to close", async () => {
  const rt = runtime();
  await rt.start();
  const incident = rt.incidents.open({
    title: "webhook queue backing up",
    severity: "P1",
    source: "cicd",
  });
  const closeEarly = rt.incidents.transition(incident.id, {
    to: "CLOSED",
    resolution: "premature",
  });
  assert.equal(closeEarly.ok, false);

  rt.incidents.transition(incident.id, { to: "TRIAGED" });
  rt.incidents.transition(incident.id, { to: "ASSIGNED" });
  rt.incidents.transition(incident.id, { to: "INVESTIGATING" });
  rt.incidents.attachEvidence(incident.id, "log excerpt identifies retry storm");
  rt.incidents.transition(incident.id, { to: "RESOLVING" });
  const verifying = rt.incidents.transition(incident.id, { to: "VERIFYING" });
  assert.equal(verifying.ok, true);
  const closed = rt.incidents.transition(incident.id, {
    to: "CLOSED",
    resolution: "queue drained after bounded retry fix",
  });
  assert.equal(closed.ok, true);
  assert.equal(rt.incidents.get(incident.id)?.resolution, "queue drained after bounded retry fix");

  const illegal = rt.incidents.transition(incident.id, { to: "TRIAGED" });
  assert.equal(illegal.ok, false);
  await rt.stop();
});

test("escalation is audited", async () => {
  const rt = runtime();
  await rt.start();
  const incident = rt.incidents.open({
    title: "authentication failure spike",
    severity: "P0",
    source: "application",
  });
  const escalated = rt.incidents.transition(incident.id, {
    to: "ESCALATED",
    detail: "P0 requires owner",
  });
  assert.equal(escalated.ok, true);
  const entries = rt.core.audit.forSubject(incident.id);
  assert.ok(entries.some((entry) => entry.outcome === "escalated"));
  await rt.stop();
});
