import test from "node:test";
import assert from "node:assert/strict";
import {
  ApprovalLedger,
  OwnerAllowlist,
  PermissionGate,
  isAgentIdentity,
  validateApprovalShape,
} from "./permissions";
import type { ApprovalRecord } from "./types";

const OWNERS = new OwnerAllowlist(["rem", "Owner-One"]);

function approval(overrides: Partial<ApprovalRecord> = {}): ApprovalRecord {
  return {
    id: "gappr-1",
    taskId: "gtask-1",
    operation: "cache.applyCleanupManifest",
    scope: "apply approved cache cleanup manifest",
    approvedBy: "rem",
    approvedAt: "2026-12-18T00:00:00.000Z",
    expiresAt: "2026-12-19T00:00:00.000Z",
    grantedTo: "guardian.core",
    ...overrides,
  };
}

function ledgerWith(record: ApprovalRecord, now = "2026-12-18T06:00:00.000Z") {
  const ledger = new ApprovalLedger(OWNERS);
  const recorded = ledger.record(record, { now });
  assert.equal(recorded.ok, true);
  return ledger;
}

test("observe level authorises only observe actions", () => {
  const gate = new PermissionGate("observe");
  assert.equal(gate.authorize({ requiredLevel: "observe" }).authorized, true);
  assert.equal(gate.authorize({ requiredLevel: "recommend" }).authorized, false);
  assert.equal(gate.authorize({ requiredLevel: "approvedExecution" }).authorized, false);
  assert.equal(gate.authorize({ requiredLevel: "ownerAuthorization" }).authorized, false);
});

test("approvedExecution authorises approved maintenance but not owner-level work", () => {
  const gate = new PermissionGate("approvedExecution");
  assert.equal(gate.authorize({ requiredLevel: "approvedExecution" }).authorized, true);
  const ledger = ledgerWith(approval());
  const ownerAttempt = gate.authorize({
    requiredLevel: "ownerAuthorization",
    taskId: "gtask-1",
    operation: "cache.applyCleanupManifest",
    approval: approval(),
    approvalLedger: ledger,
  });
  assert.equal(ownerAttempt.authorized, false);
  if (!ownerAttempt.authorized) assert.equal(ownerAttempt.reason, "insufficient_level");
});

test("ownerAuthorization requires a ledger-registered approval", () => {
  const gate = new PermissionGate("ownerAuthorization");
  const noApproval = gate.authorize({ requiredLevel: "ownerAuthorization" });
  assert.equal(noApproval.authorized, false);
  if (!noApproval.authorized) assert.equal(noApproval.reason, "owner_approval_required");

  const unregistered = gate.authorize({
    requiredLevel: "ownerAuthorization",
    taskId: "gtask-1",
    operation: "cache.applyCleanupManifest",
    approval: approval(),
  });
  assert.equal(unregistered.authorized, false);
  if (!unregistered.authorized) assert.equal(unregistered.reason, "owner_approval_required");
});

test("an approval authorises exactly its task and operation", () => {
  const gate = new PermissionGate("ownerAuthorization");
  const ledger = ledgerWith(approval());

  const wrongTask = gate.authorize({
    requiredLevel: "ownerAuthorization",
    taskId: "gtask-2",
    operation: "cache.applyCleanupManifest",
    approval: approval(),
    approvalLedger: ledger,
  });
  assert.equal(wrongTask.authorized, false);
  if (!wrongTask.authorized) assert.equal(wrongTask.reason, "approval_task_mismatch");

  const wrongOperation = gate.authorize({
    requiredLevel: "ownerAuthorization",
    taskId: "gtask-1",
    operation: "db.runMigration",
    approval: approval(),
    approvalLedger: ledger,
  });
  assert.equal(wrongOperation.authorized, false);
  if (!wrongOperation.authorized)
    assert.equal(wrongOperation.reason, "approval_operation_mismatch");

  const granted = gate.authorize({
    requiredLevel: "ownerAuthorization",
    taskId: "gtask-1",
    operation: "cache.applyCleanupManifest",
    approval: approval(),
    approvalLedger: ledger,
  });
  assert.equal(granted.authorized, true);
});

test("an expired approval never authorises", () => {
  const gate = new PermissionGate("ownerAuthorization");
  const ledger = ledgerWith(approval(), "2026-12-18T23:00:00.000Z");
  const result = gate.authorize({
    requiredLevel: "ownerAuthorization",
    taskId: "gtask-1",
    operation: "cache.applyCleanupManifest",
    approval: approval(),
    approvalLedger: ledger,
    now: "2026-12-19T01:00:00.000Z",
  });
  assert.equal(result.authorized, false);
  if (!result.authorized) assert.equal(result.reason, "approval_expired");
});

test("a consumed approval cannot be replayed", () => {
  const ledger = ledgerWith(approval());
  const first = ledger.use("gappr-1", {
    taskId: "gtask-1",
    operation: "cache.applyCleanupManifest",
    requester: "guardian.core",
  });
  assert.equal(first.ok, true);
  const replay = ledger.use("gappr-1", {
    taskId: "gtask-1",
    operation: "cache.applyCleanupManifest",
    requester: "guardian.core",
  });
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.reason, "approval_already_used");
});

test("an approval issued to a different requester is refused", () => {
  const ledger = ledgerWith(approval());
  const result = ledger.use("gappr-1", {
    taskId: "gtask-1",
    operation: "cache.applyCleanupManifest",
    requester: "guardian.worker.2",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "approval_requester_mismatch");
});

test("only trusted, non-agent owners can register approvals", () => {
  const ledger = new ApprovalLedger(OWNERS);
  const stranger = ledger.record(approval({ approvedBy: "mallory" }));
  assert.equal(stranger.ok, false);
  if (!stranger.ok) assert.equal(stranger.reason, "approver_not_trusted");

  const agent = ledger.record(approval({ approvedBy: "guardian.core" }));
  assert.equal(agent.ok, false);
  if (!agent.ok) assert.equal(agent.reason, "approver_is_agent");

  const expired = ledger.record(approval({ expiresAt: "2026-12-17T00:00:00.000Z" }), {
    now: "2026-12-18T06:00:00.000Z",
  });
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.reason, "approval_expired");
});

test("an allowlist entry that looks like an agent identity is not an owner", () => {
  const poisoned = new OwnerAllowlist(["guardian.core", "rem"]);
  assert.equal(poisoned.isTrustedOwner("guardian.core"), false);
  assert.equal(poisoned.isTrustedOwner("rem"), true);
  assert.equal(isAgentIdentity("guardian.core"), true);
});

test("malformed approval shapes are refused at registration", () => {
  assert.equal(validateApprovalShape(approval()), null);
  assert.equal(validateApprovalShape(approval({ id: "" })), "missing_id");
  assert.equal(validateApprovalShape(approval({ operation: "" })), "missing_operation");
  assert.equal(validateApprovalShape(approval({ expiresAt: "not-a-date" })), "invalid_expiresAt");
});

test("authorization fails closed for an unknown required level", () => {
  const gate = new PermissionGate("ownerAuthorization");
  const result = gate.authorize({ requiredLevel: "galactic" as never });
  assert.equal(result.authorized, false);
  if (!result.authorized) assert.equal(result.reason, "invalid_grant");
});

test("gate refuses to escalate its own permission level", () => {
  const gate = new PermissionGate("observe");
  assert.throws(() => gate.escalate(), /cannot escalate/);
  assert.equal(gate.level, "observe");
});

test("constructor rejects an unknown grant instead of defaulting", () => {
  assert.throws(() => new PermissionGate("sudo" as never), /unknown permission level/);
});
