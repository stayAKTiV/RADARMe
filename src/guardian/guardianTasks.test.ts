import test from "node:test";
import assert from "node:assert/strict";
import { AuditLog } from "./audit";
import { ApprovalLedger, OwnerAllowlist, PermissionGate } from "./permissions";
import { TaskOrchestrator } from "./tasks";
import type { ApprovalRecord } from "./types";

const OWNERS = new OwnerAllowlist(["owner"]);

const approval: ApprovalRecord = {
  id: "gappr-cleanup-1",
  taskId: "cleanup-1",
  operation: "cache.applyCleanupManifest",
  scope: "apply build-cache cleanup manifest",
  approvedBy: "owner",
  approvedAt: "2026-12-18T00:00:00.000Z",
  expiresAt: "2026-12-19T00:00:00.000Z",
  grantedTo: "guardian.core",
};

function ownerApprovalContext(taskId: string, operation = "cache.applyCleanupManifest") {
  const ledger = new ApprovalLedger(OWNERS);
  const record: ApprovalRecord = { ...approval, id: `gappr-${taskId}`, taskId, operation };
  const recorded = ledger.record(record, { now: "2026-12-18T00:00:00.000Z" });
  if (!recorded.ok) throw new Error(`test approval refused: ${recorded.reason}`);
  return { ledger, approval: record };
}

function orchestrator() {
  const audit = new AuditLog();
  return { audit, tasks: new TaskOrchestrator(audit) };
}

function create(
  { tasks }: { tasks: TaskOrchestrator },
  overrides: Partial<Parameters<TaskOrchestrator["create"]>[0]> = {},
) {
  return tasks.create({
    id: "cleanup-1",
    description: "clear expired build cache",
    category: "maintenance",
    severity: "P3",
    owner: "guardian",
    requiredPermission: "approvedExecution",
    verificationCriteria: ["manifest applied and post-clean size recorded"],
    ...overrides,
  });
}

test("task follows the full happy-path lifecycle", () => {
  const { tasks } = orchestrator();
  create({ tasks });
  const gate = new PermissionGate("approvedExecution");

  assert.equal(tasks.transition({ taskId: "cleanup-1", to: "TRIAGED", gate }).ok, true);
  assert.equal(tasks.transition({ taskId: "cleanup-1", to: "APPROVED", gate }).ok, true);
  assert.equal(tasks.transition({ taskId: "cleanup-1", to: "EXECUTING", gate }).ok, true);
  assert.equal(tasks.transition({ taskId: "cleanup-1", to: "VERIFYING", gate }).ok, true);

  tasks.recordEvidence("cleanup-1", {
    at: "2026-12-18T00:01:00.000Z",
    source: "contract-tests",
    note: "manifest applied and post-clean size recorded (0 entries)",
  });

  const done = tasks.transition({
    taskId: "cleanup-1",
    to: "COMPLETED",
    gate,
    outcome: "cache cleaned",
  });
  assert.equal(done.ok, true);
  if (done.ok) assert.equal(done.task.state, "COMPLETED");
});

test("a task cannot complete without verification evidence", () => {
  const { tasks } = orchestrator();
  create({ tasks });
  const gate = new PermissionGate("approvedExecution");
  tasks.transition({ taskId: "cleanup-1", to: "TRIAGED", gate });
  tasks.transition({ taskId: "cleanup-1", to: "APPROVED", gate });
  tasks.transition({ taskId: "cleanup-1", to: "EXECUTING", gate });
  tasks.transition({ taskId: "cleanup-1", to: "VERIFYING", gate });

  const blocked = tasks.transition({ taskId: "cleanup-1", to: "COMPLETED", gate });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.match(blocked.reason, /unverified_criteria/);
  assert.equal(tasks.get("cleanup-1")?.state, "VERIFYING");
});

test("partial evidence does not satisfy every criterion", () => {
  const { tasks } = orchestrator();
  create(
    { tasks },
    {
      id: "cleanup-2",
      verificationCriteria: ["manifest applied", "post-clean size recorded"],
    },
  );
  tasks.recordEvidence("cleanup-2", {
    at: "2026-12-18T00:01:00.000Z",
    source: "executor",
    note: "manifest applied (3 entries)",
  });
  const gate = new PermissionGate("approvedExecution");
  tasks.transition({ taskId: "cleanup-2", to: "TRIAGED", gate });
  tasks.transition({ taskId: "cleanup-2", to: "APPROVED", gate });
  tasks.transition({ taskId: "cleanup-2", to: "EXECUTING", gate });
  tasks.transition({ taskId: "cleanup-2", to: "VERIFYING", gate });

  const result = tasks.transition({ taskId: "cleanup-2", to: "COMPLETED", gate });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.reason, /post-clean size recorded/);
});

test("owner-level tasks refuse to advance without approval, then proceed with it", () => {
  const { tasks } = orchestrator();
  create(
    { tasks },
    {
      id: "prod-fix-1",
      requiredPermission: "ownerAuthorization",
      verificationCriteria: ["criterion:0 verified"],
    },
  );
  const ownerGate = new PermissionGate("ownerAuthorization");
  const { ledger, approval: prodApproval } = ownerApprovalContext(
    "prod-fix-1",
    "task.transition.APPROVED",
  );
  tasks.transition({ taskId: "prod-fix-1", to: "TRIAGED", gate: ownerGate });

  const refused = tasks.transition({ taskId: "prod-fix-1", to: "APPROVED", gate: ownerGate });
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.match(refused.reason, /owner_approval_required/);
  assert.equal(tasks.get("prod-fix-1")?.state, "TRIAGED");

  const approved = tasks.transition({
    taskId: "prod-fix-1",
    to: "APPROVED",
    gate: ownerGate,
    approval: prodApproval,
    approvalLedger: ledger,
    operation: "task.transition.APPROVED",
  });
  assert.equal(approved.ok, true);

  const replayed = tasks.transition({
    taskId: "prod-fix-1",
    to: "APPROVED",
    gate: ownerGate,
    approval: prodApproval,
    approvalLedger: ledger,
    operation: "task.transition.APPROVED",
  });
  assert.equal(replayed.ok, false);
  if (!replayed.ok) assert.match(replayed.reason, /approval_already_used/);
});

test("a consumed approval cannot authorise a different task", () => {
  const { tasks } = orchestrator();
  create(
    { tasks },
    {
      id: "prod-fix-1",
      requiredPermission: "ownerAuthorization",
      verificationCriteria: ["criterion:0 verified"],
    },
  );
  create(
    { tasks },
    {
      id: "prod-fix-2",
      requiredPermission: "ownerAuthorization",
      verificationCriteria: ["criterion:0 verified"],
    },
  );
  const ownerGate = new PermissionGate("ownerAuthorization");
  const { ledger, approval: first } = ownerApprovalContext(
    "prod-fix-1",
    "task.transition.APPROVED",
  );
  tasks.transition({ taskId: "prod-fix-1", to: "TRIAGED", gate: ownerGate });
  tasks.transition({ taskId: "prod-fix-2", to: "TRIAGED", gate: ownerGate });

  const approved = tasks.transition({
    taskId: "prod-fix-1",
    to: "APPROVED",
    gate: ownerGate,
    approval: first,
    approvalLedger: ledger,
    operation: "task.transition.APPROVED",
  });
  assert.equal(approved.ok, true);

  const reused = tasks.transition({
    taskId: "prod-fix-2",
    to: "APPROVED",
    gate: ownerGate,
    approval: first,
    approvalLedger: ledger,
    operation: "task.transition.APPROVED",
  });
  assert.equal(reused.ok, false);
  if (!reused.ok) assert.match(reused.reason, /approval_(already_used|task_mismatch)/);
});

test("observe-level Guardian cannot even advance an approvedExecution task", () => {
  const { tasks } = orchestrator();
  create({ tasks });
  const observer = new PermissionGate("observe");
  const result = tasks.transition({ taskId: "cleanup-1", to: "TRIAGED", gate: observer });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.reason, /insufficient_level/);
});

test("illegal transitions are refused and audited", () => {
  const { tasks, audit } = orchestrator();
  create({ tasks });
  const gate = new PermissionGate("approvedExecution");
  assert.equal(tasks.transition({ taskId: "cleanup-1", to: "EXECUTING", gate }).ok, false);
  assert.equal(tasks.transition({ taskId: "cleanup-1", to: "COMPLETED", gate }).ok, false);
  const rejected = audit.forSubject("cleanup-1").filter((e) => e.outcome === "rejected");
  assert.equal(rejected.length, 2);
  assert.match(rejected[0].detail ?? "", /illegal transition DETECTED -> EXECUTING/);
});

test("failure and rollback paths terminate the task", () => {
  const { tasks } = orchestrator();
  create({ tasks });
  const gate = new PermissionGate("approvedExecution");
  tasks.transition({ taskId: "cleanup-1", to: "TRIAGED", gate });
  tasks.transition({ taskId: "cleanup-1", to: "APPROVED", gate });
  tasks.transition({ taskId: "cleanup-1", to: "EXECUTING", gate });
  tasks.transition({ taskId: "cleanup-1", to: "FAILED", gate, outcome: "executor crashed" });
  assert.equal(tasks.get("cleanup-1")?.state, "FAILED");
  assert.equal(tasks.transition({ taskId: "cleanup-1", to: "VERIFYING", gate }).ok, false);

  create({ tasks }, { id: "cleanup-3" });
  tasks.transition({ taskId: "cleanup-3", to: "TRIAGED", gate });
  tasks.transition({ taskId: "cleanup-3", to: "BLOCKED", gate });
  assert.equal(tasks.get("cleanup-3")?.state, "BLOCKED");
  assert.equal(tasks.transition({ taskId: "cleanup-3", to: "TRIAGED", gate }).ok, true);
});

test("duplicate task ids are refused", () => {
  const { tasks } = orchestrator();
  create({ tasks });
  assert.throws(() => create({ tasks }), /already exists/);
});

test("every transition decision lands in the audit log", () => {
  const { tasks, audit } = orchestrator();
  create({ tasks });
  const gate = new PermissionGate("approvedExecution");
  tasks.transition({ taskId: "cleanup-1", to: "TRIAGED", gate });
  tasks.transition({ taskId: "cleanup-1", to: "APPROVED", gate });
  const entries = audit.forSubject("cleanup-1");
  assert.equal(entries.length, 3);
  assert.equal(entries[0].action, "task.created");
  assert.equal(entries[1].outcome, "executed");
  assert.equal(entries[2].action, "task.transition.APPROVED");
});
