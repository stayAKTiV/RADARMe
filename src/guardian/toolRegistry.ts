/**
 * RADARMe — Guardian Tool Registry
 * ================================
 *
 * The controlled execution surface. Guardian never executes arbitrary command
 * strings from events or model output: the only executable code is the
 * handler explicitly registered here under a fixed tool id, with a declared
 * input/output schema, permission requirement, timeout, retry policy and
 * resource budget. `execute` validates input against the schema, checks the
 * permission gate, runs the handler under the timeout and retry budget, then
 * runs the verification handler — a tool reporting success is not proof until
 * verification passes. Every attempt is recorded by the caller's audit log
 * through the returned outcome.
 */

import type { PermissionLevel } from "./types";

export type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export type FieldType = "string" | "number" | "boolean" | "string[]";

export interface FieldSchema {
  type: FieldType;
  required?: boolean;
  /** Maximum string length or array length. */
  maxLength?: number;
  /** Enumerated values allowed. */
  enum?: readonly string[];
}

export interface ObjectSchema {
  type: "object";
  properties: Record<string, FieldSchema>;
  required?: readonly string[];
  /** Unlisted properties are refused. */
  additionalProperties: false;
}

export function schema(
  properties: ObjectSchema["properties"],
  required: readonly string[] = [],
): ObjectSchema {
  return { type: "object", properties, required, additionalProperties: false };
}

export function validateAgainstSchema(
  input: unknown,
  schemaDef: ObjectSchema,
): { ok: true } | { ok: false; error: string } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "input must be an object" };
  }
  const record = input as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!(key in schemaDef.properties)) {
      return { ok: false, error: `unexpected property: ${key}` };
    }
  }
  for (const key of schemaDef.required ?? []) {
    if (!(key in record)) {
      return { ok: false, error: `missing required property: ${key}` };
    }
  }
  for (const [key, field] of Object.entries(schemaDef.properties)) {
    const value = record[key];
    if (value === undefined) continue;
    switch (field.type) {
      case "string":
        if (typeof value !== "string") return { ok: false, error: `${key} must be a string` };
        if (field.maxLength !== undefined && value.length > field.maxLength) {
          return { ok: false, error: `${key} exceeds maximum length` };
        }
        if (field.enum && !field.enum.includes(value)) {
          return { ok: false, error: `${key} must be one of: ${field.enum.join(", ")}` };
        }
        break;
      case "number":
        if (typeof value !== "number" || !Number.isFinite(value)) {
          return { ok: false, error: `${key} must be a finite number` };
        }
        break;
      case "boolean":
        if (typeof value !== "boolean") return { ok: false, error: `${key} must be a boolean` };
        break;
      case "string[]":
        if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
          return { ok: false, error: `${key} must be an array of strings` };
        }
        if (field.maxLength !== undefined && value.length > field.maxLength) {
          return { ok: false, error: `${key} exceeds maximum length` };
        }
        break;
    }
  }
  return { ok: true };
}

export interface ToolContext {
  /** Wall-clock deadline helper for handlers that support cancellation. */
  signal: AbortSignal;
  now: () => string;
}

export interface ToolBudget {
  /** Wall-clock timeout per attempt. */
  timeoutMs: number;
  /** Maximum concurrent executions of this tool. */
  maxConcurrent: number;
}

export interface ToolRetryPolicy {
  /** Total attempts including the first. */
  maxAttempts: number;
  /** Base backoff between attempts; grows linearly. */
  backoffMs: number;
  /** Only environment-shaped failures are retried when true. */
  onlyRetryEnvironmentShaped?: boolean;
}

export interface ToolDefinition {
  id: string;
  description: string;
  requiredPermission: PermissionLevel;
  /** What the tool may read or touch, phrased as a boundary. */
  boundary: string;
  inputSchema: ObjectSchema;
  outputSchema: ObjectSchema;
  budget: ToolBudget;
  retry: ToolRetryPolicy;
  /** The only executable code for this tool id. */
  handler: (
    input: Record<string, JsonValue>,
    ctx: ToolContext,
  ) => Promise<Record<string, JsonValue>>;
  /** Independent post-execution check. Success reported by the handler is not proof. */
  verify?: (
    output: Record<string, JsonValue>,
    input: Record<string, JsonValue>,
  ) => { ok: boolean; detail?: string };
}

/** Client-safe descriptor: the same definition without executable members. */
export type ToolDescriptor = Omit<
  ToolDefinition,
  "handler" | "verify" | "inputSchema" | "outputSchema"
> & {
  inputSchema: ObjectSchema;
  outputSchema: ObjectSchema;
};

export type ToolExecutionOutcome =
  | {
      ok: true;
      tool: string;
      output: Record<string, JsonValue>;
      attempts: number;
      durationMs: number;
      verification: { ok: true; detail?: string };
    }
  | {
      ok: false;
      tool: string;
      reason:
        | "unknown_tool"
        | "invalid_input"
        | "invalid_output"
        | "permission_refused"
        | "tool_busy"
        | "timeout"
        | "handler_failed"
        | "verification_failed";
      detail: string;
      attempts: number;
      durationMs: number;
    };

const ENVIRONMENT_SHAPED = [
  /econnrefused/i,
  /etimedout/i,
  /econnreset/i,
  /socket hang up/i,
  /aborted/i,
];

export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();
  private readonly running = new Map<string, number>();

  register(definition: ToolDefinition): void {
    if (this.tools.has(definition.id)) {
      throw new Error(`tool already registered: ${definition.id}`);
    }
    if (typeof definition.handler !== "function") {
      throw new Error(`tool ${definition.id} has no execution handler`);
    }
    this.tools.set(definition.id, definition);
  }

  /** Client-safe listing; handlers are never exposed. */
  list(): ToolDescriptor[] {
    return [...this.tools.values()].map((tool) => ({
      id: tool.id,
      description: tool.description,
      requiredPermission: tool.requiredPermission,
      boundary: tool.boundary,
      inputSchema: tool.inputSchema,
      outputSchema: tool.outputSchema,
      budget: tool.budget,
      retry: tool.retry,
    }));
  }

  find(id: string): ToolDescriptor | undefined {
    const tool = this.tools.get(id);
    if (!tool) return undefined;
    return {
      id: tool.id,
      description: tool.description,
      requiredPermission: tool.requiredPermission,
      boundary: tool.boundary,
      inputSchema: tool.inputSchema,
      outputSchema: tool.outputSchema,
      budget: tool.budget,
      retry: tool.retry,
    };
  }

  get runningCount(): number {
    return [...this.running.values()].reduce((sum, n) => sum + n, 0);
  }

  /**
   * Executes one tool invocation. The permission check consults the gate; for
   * owner-level tools the caller must supply an approval registered with the
   * ledger whose operation is exactly the tool id — the approval is consumed
   * (single-use) when execution starts.
   */
  async execute(
    toolId: string,
    input: Record<string, JsonValue>,
    options: {
      gate: import("./permissions").PermissionGate;
      approvalLedger?: import("./permissions").ApprovalLedger;
      approval?: import("./types").ApprovalRecord;
      requester?: string;
      now?: string;
      signal?: AbortSignal;
    },
  ): Promise<ToolExecutionOutcome> {
    const startedAt = Date.now();
    const tool = this.tools.get(toolId);
    if (!tool) {
      return {
        ok: false,
        tool: toolId,
        reason: "unknown_tool",
        detail: "not registered",
        attempts: 0,
        durationMs: 0,
      };
    }
    const inputCheck = validateAgainstSchema(input, tool.inputSchema);
    if (!inputCheck.ok) {
      return {
        ok: false,
        tool: toolId,
        reason: "invalid_input",
        detail: inputCheck.error,
        attempts: 0,
        durationMs: 0,
      };
    }

    const requester = options.requester ?? "guardian.core";
    const auth = options.gate.authorize({
      requiredLevel: tool.requiredPermission,
      taskId: options.approval?.taskId,
      operation: options.approval?.operation,
      approval: options.approval,
      approvalLedger: options.approvalLedger,
      requester,
      ...(options.now !== undefined ? { now: options.now } : {}),
    });
    if (!auth.authorized) {
      return {
        ok: false,
        tool: toolId,
        reason: "permission_refused",
        detail: auth.reason,
        attempts: 0,
        durationMs: Date.now() - startedAt,
      };
    }
    if (tool.requiredPermission === "ownerAuthorization") {
      if (!options.approval || !options.approvalLedger) {
        return {
          ok: false,
          tool: toolId,
          reason: "permission_refused",
          detail: "owner_approval_required",
          attempts: 0,
          durationMs: Date.now() - startedAt,
        };
      }
      const approvalCheck = options.approvalLedger.use(options.approval.id, {
        taskId: options.approval.taskId,
        operation: toolId,
        requester,
        ...(options.now !== undefined ? { now: options.now } : {}),
      });
      if (!approvalCheck.ok) {
        return {
          ok: false,
          tool: toolId,
          reason: "permission_refused",
          detail: approvalCheck.reason,
          attempts: 0,
          durationMs: Date.now() - startedAt,
        };
      }
    }

    const inFlight = this.running.get(toolId) ?? 0;
    if (inFlight >= tool.budget.maxConcurrent) {
      return {
        ok: false,
        tool: toolId,
        reason: "tool_busy",
        detail: `maxConcurrent=${tool.budget.maxConcurrent}`,
        attempts: 0,
        durationMs: Date.now() - startedAt,
      };
    }
    this.running.set(toolId, inFlight + 1);
    try {
      let lastError = "";
      let attempts = 0;
      while (attempts < tool.retry.maxAttempts) {
        attempts += 1;
        if (attempts > 1 && tool.retry.backoffMs > 0) {
          await sleep(tool.retry.backoffMs * (attempts - 1), options.signal);
        }
        const controller = new AbortController();
        const onAbort = (): void => controller.abort();
        options.signal?.addEventListener("abort", onAbort, { once: true });
        const timer = setTimeout(() => controller.abort(), tool.budget.timeoutMs);
        try {
          const output = await tool.handler(input, {
            signal: controller.signal,
            now: () => new Date().toISOString(),
          });
          const outputCheck = validateAgainstSchema(output, tool.outputSchema);
          if (!outputCheck.ok) {
            lastError = outputCheck.error;
            continue;
          }
          const verification = tool.verify?.(output, input) ?? { ok: true };
          if (!verification.ok) {
            return {
              ok: false,
              tool: toolId,
              reason: "verification_failed",
              detail: verification.detail ?? "verification failed",
              attempts,
              durationMs: Date.now() - startedAt,
            };
          }
          return {
            ok: true,
            tool: toolId,
            output,
            attempts,
            durationMs: Date.now() - startedAt,
            verification:
              verification.detail !== undefined
                ? { ok: true, detail: verification.detail }
                : { ok: true },
          };
        } catch (error) {
          lastError =
            controller.signal.aborted && !options.signal?.aborted
              ? "timeout"
              : error instanceof Error
                ? error.message
                : String(error);
          if (controller.signal.aborted && !options.signal?.aborted) {
            if (attempts >= tool.retry.maxAttempts) {
              return {
                ok: false,
                tool: toolId,
                reason: "timeout",
                detail: `timed out after ${tool.budget.timeoutMs}ms`,
                attempts,
                durationMs: Date.now() - startedAt,
              };
            }
            continue;
          }
          const retriable =
            !tool.retry.onlyRetryEnvironmentShaped ||
            ENVIRONMENT_SHAPED.some((p) => p.test(lastError));
          if (!retriable || attempts >= tool.retry.maxAttempts) break;
        } finally {
          clearTimeout(timer);
          options.signal?.removeEventListener("abort", onAbort);
        }
      }
      return {
        ok: false,
        tool: toolId,
        reason: "handler_failed",
        detail: lastError || "handler failed",
        attempts,
        durationMs: Date.now() - startedAt,
      };
    } finally {
      const count = this.running.get(toolId) ?? 1;
      if (count <= 1) this.running.delete(toolId);
      else this.running.set(toolId, count - 1);
    }
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}
