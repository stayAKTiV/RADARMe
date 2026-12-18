import test from "node:test";
import assert from "node:assert/strict";
import { PermissionGate } from "./permissions";
import type { ApprovalRecord } from "./types";

const approval: ApprovalRecord = {
  taskId: "gtask-1",
  approvedBy: "owner",
  approvedAt: "2026-12-18T00:00:00.000Z",
  scope: "apply approved cache cleanup manifest",
};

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
  const ownerAttempt = gate.authorize({ requiredLevel: "ownerAuthorization", approval });
  assert.equal(ownerAttempt.authorized, false);
  if (!ownerAttempt.authorized) assert.equal(ownerAttempt.reason, "insufficient_level");
});

test("ownerAuthorization requires an explicit approval record", () => {
  const gate = new PermissionGate("ownerAuthorization");
  const noApproval = gate.authorize({ requiredLevel: "ownerAuthorization" });
  assert.equal(noApproval.authorized, false);
  if (!noApproval.authorized) assert.equal(noApproval.reason, "owner_approval_required");

  const wrongTask = gate.authorize({
    requiredLevel: "ownerAuthorization",
    taskId: "gtask-2",
    approval,
  });
  assert.equal(wrongTask.authorized, false);
  if (!wrongTask.authorized) assert.equal(wrongTask.reason, "approval_task_mismatch");

  const emptyApproval: ApprovalRecord = { ...approval, approvedBy: "", scope: "" };
  const hollow = gate.authorize({
    requiredLevel: "ownerAuthorization",
    taskId: "gtask-1",
    approval: emptyApproval,
  });
  assert.equal(hollow.authorized, false);

  const granted = gate.authorize({
    requiredLevel: "ownerAuthorization",
    taskId: "gtask-1",
    approval,
  });
  assert.equal(granted.authorized, true);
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
