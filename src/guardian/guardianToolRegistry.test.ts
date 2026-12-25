import test from "node:test";
import assert from "node:assert/strict";
import { ApprovalLedger, OwnerAllowlist, PermissionGate } from "./permissions";
import { ToolRegistry, schema, validateAgainstSchema, type ToolDefinition } from "./toolRegistry";
import type { ApprovalRecord } from "./types";

const OWNERS = new OwnerAllowlist(["rem"]);

function privilegedTool(overrides: Partial<ToolDefinition> = {}): ToolDefinition {
  return {
    id: "maintenance.run",
    description: "Runs reversible approved maintenance.",
    requiredPermission: "ownerAuthorization",
    boundary: "Bounded maintenance; nothing irreversible.",
    inputSchema: schema({ label: { type: "string", maxLength: 64 } }, ["label"]),
    outputSchema: schema({ done: { type: "boolean" } }, ["done"]),
    budget: { timeoutMs: 200, maxConcurrent: 1 },
    retry: { maxAttempts: 1, backoffMs: 0 },
    handler: async () => ({ done: true }),
    ...overrides,
  };
}

function approval(overrides: Partial<ApprovalRecord> = {}): ApprovalRecord {
  return {
    id: "gappr-tool-1",
    taskId: "gtask-1",
    operation: "maintenance.run",
    scope: "run approved maintenance",
    approvedBy: "rem",
    approvedAt: "2026-12-18T00:00:00.000Z",
    expiresAt: "2026-12-19T00:00:00.000Z",
    grantedTo: "guardian.core",
    ...overrides,
  };
}

function context() {
  const gate = new PermissionGate("ownerAuthorization");
  const ledger = new ApprovalLedger(OWNERS);
  return { gate, ledger };
}

test("schema validation refuses unexpected, missing and malformed fields", () => {
  const s = schema({ label: { type: "string", maxLength: 4 } }, ["label"]);
  assert.equal(validateAgainstSchema({ label: "ok" }, s).ok, true);
  assert.equal(validateAgainstSchema({}, s).ok, false);
  assert.equal(validateAgainstSchema({ label: "toolong" }, s).ok, false);
  assert.equal(validateAgainstSchema({ label: "ok", extra: 1 }, s).ok, false);
  assert.equal(validateAgainstSchema("string", s).ok, false);
});

test("execution is refused for unregistered tools and invalid input", async () => {
  const registry = new ToolRegistry();
  const { gate, ledger } = context();
  const unknown = await registry.execute("nope", {}, { gate, approvalLedger: ledger });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) assert.equal(unknown.reason, "unknown_tool");

  registry.register(privilegedTool());
  const approvalRecord = approval();
  assert.equal(ledger.record(approvalRecord).ok, true);
  const badInput = await registry.execute("maintenance.run", { wrong: true } as never, {
    gate,
    approvalLedger: ledger,
    approval: approvalRecord,
  });
  assert.equal(badInput.ok, false);
  if (!badInput.ok) {
    assert.equal(badInput.reason, "invalid_input");
    assert.equal(badInput.attempts, 0);
  }
});

test("owner-level execution requires a registered, matching approval", async () => {
  const registry = new ToolRegistry();
  registry.register(privilegedTool());
  const { gate, ledger } = context();

  const noApproval = await registry.execute(
    "maintenance.run",
    { label: "x" },
    { gate, approvalLedger: ledger },
  );
  assert.equal(noApproval.ok, false);
  if (!noApproval.ok) assert.equal(noApproval.reason, "permission_refused");

  const approvalRecord = approval();
  ledger.record(approvalRecord);
  const ok = await registry.execute(
    "maintenance.run",
    { label: "x" },
    {
      gate,
      approvalLedger: ledger,
      approval: approvalRecord,
    },
  );
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.verification.ok, true);

  const replay = await registry.execute(
    "maintenance.run",
    { label: "x" },
    {
      gate,
      approvalLedger: ledger,
      approval: approvalRecord,
    },
  );
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.match(replay.detail, /already_used/);
});

test("an approval for another operation never authorises the tool", async () => {
  const registry = new ToolRegistry();
  registry.register(privilegedTool());
  const { gate, ledger } = context();
  const approvalRecord = approval({ operation: "other.operation" });
  ledger.record(approvalRecord);
  const result = await registry.execute(
    "maintenance.run",
    { label: "x" },
    {
      gate,
      approvalLedger: ledger,
      approval: approvalRecord,
    },
  );
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.detail, /operation_mismatch/);
});

test("handlers run under the timeout and report timeout failures", async () => {
  const registry = new ToolRegistry();
  registry.register(
    privilegedTool({
      budget: { timeoutMs: 30, maxConcurrent: 1 },
      retry: { maxAttempts: 1, backoffMs: 0 },
      handler: async (_input, ctx) => {
        await new Promise((_resolve, reject) => {
          const check = setInterval(() => {
            if (ctx.signal.aborted) {
              clearInterval(check);
              reject(new Error("aborted"));
            }
          }, 5);
        });
        return { done: false };
      },
    }),
  );
  const { gate, ledger } = context();
  const approvalRecord = approval({ id: "gappr-timeout" });
  ledger.record(approvalRecord);
  const result = await registry.execute(
    "maintenance.run",
    { label: "x" },
    {
      gate,
      approvalLedger: ledger,
      approval: approvalRecord,
    },
  );
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "timeout");
});

test("environment-shaped failures are retried within the retry budget", async () => {
  let attempts = 0;
  const registry = new ToolRegistry();
  registry.register(
    privilegedTool({
      requiredPermission: "approvedExecution",
      retry: { maxAttempts: 3, backoffMs: 0, onlyRetryEnvironmentShaped: true },
      handler: async () => {
        attempts += 1;
        if (attempts < 3) throw new Error("connect ECONNREFUSED 127.0.0.1:5432");
        return { done: true };
      },
    }),
  );
  const gate = new PermissionGate("approvedExecution");
  const result = await registry.execute("maintenance.run", { label: "x" }, { gate });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.attempts, 3);
});

test("non-environment-shaped failures are not retried when policy forbids it", async () => {
  let attempts = 0;
  const registry = new ToolRegistry();
  registry.register(
    privilegedTool({
      requiredPermission: "approvedExecution",
      retry: { maxAttempts: 3, backoffMs: 0, onlyRetryEnvironmentShaped: true },
      handler: async () => {
        attempts += 1;
        throw new Error("schema mismatch");
      },
    }),
  );
  const gate = new PermissionGate("approvedExecution");
  const result = await registry.execute("maintenance.run", { label: "x" }, { gate });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "handler_failed");
    assert.equal(result.attempts, 1);
  }
});

test("verification failure fails the execution even when the handler succeeded", async () => {
  const registry = new ToolRegistry();
  registry.register(
    privilegedTool({
      requiredPermission: "approvedExecution",
      verify: (output) =>
        output.done === true
          ? { ok: false, detail: "cleanup manifest did not reduce store size" }
          : { ok: true },
    }),
  );
  const gate = new PermissionGate("approvedExecution");
  const result = await registry.execute("maintenance.run", { label: "x" }, { gate });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, "verification_failed");
    assert.match(result.detail, /did not reduce/);
  }
});

test("concurrency budget refuses a second concurrent execution of the same tool", async () => {
  const registry = new ToolRegistry();
  let release: (() => void) | undefined;
  const gate = new PermissionGate("approvedExecution");
  registry.register(
    privilegedTool({
      requiredPermission: "approvedExecution",
      budget: { timeoutMs: 1000, maxConcurrent: 1 },
      handler: async () =>
        new Promise((resolve) => {
          release = () => resolve({ done: true });
        }),
    }),
  );
  const first = registry.execute("maintenance.run", { label: "x" }, { gate });
  await new Promise((resolve) => setTimeout(resolve, 10));
  const second = await registry.execute("maintenance.run", { label: "x" }, { gate });
  assert.equal(second.ok, false);
  if (!second.ok) assert.equal(second.reason, "tool_busy");
  release?.();
  const firstResult = await first;
  assert.equal(firstResult.ok, true);
  assert.equal(registry.runningCount, 0);
});

test("output that violates the declared output schema fails the execution", async () => {
  const registry = new ToolRegistry();
  registry.register(
    privilegedTool({
      requiredPermission: "approvedExecution",
      handler: async () => ({ done: "yes" }) as never,
    }),
  );
  const gate = new PermissionGate("approvedExecution");
  const result = await registry.execute("maintenance.run", { label: "x" }, { gate });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "handler_failed");
});

test("descriptors expose metadata and schemas but never handlers", () => {
  const registry = new ToolRegistry();
  registry.register(privilegedTool());
  const [descriptor] = registry.list();
  assert.equal(descriptor.id, "maintenance.run");
  assert.equal("handler" in descriptor, false);
  assert.equal(descriptor.inputSchema.type, "object");
});
