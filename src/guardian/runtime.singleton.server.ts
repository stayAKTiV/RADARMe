import "@tanstack/react-start/server-only";

/**
 * RADARMe — Guardian Runtime Singleton
 * ====================================
 *
 * The one Guardian runtime per server process. The instance is held on
 * globalThis under a Symbol registry key, so hot reloads, repeated imports
 * and repeated server-entry invocations reuse the same runtime instead of
 * starting duplicate background workers. Starting is idempotent.
 *
 * Configuration comes from the server environment only:
 *   - GUARDIAN_PERMISSION_LEVEL: observe | recommend | approvedExecution |
 *     ownerAuthorization (default: observe — least privilege).
 *   - GUARDIAN_OWNER_IDENTITIES: comma-separated trusted owner identities
 *     allowed to issue approvals (e.g. "rem,owner-2"). Without it no owner
 *     approval can ever be authenticated — Guardian fails closed.
 */

import { readSupabaseConfig } from "../lib/db.provider";
import { InMemoryStateStore } from "./persistence";
import { createSupabaseGuardianStateStore } from "./persistence.supabase.server";
import { OwnerAllowlist } from "./permissions";
import { GuardianRuntime } from "./runtime";
import type { PermissionLevel } from "./types";

const RUNTIME_KEY = Symbol.for("radarme.guardian.runtime");

const LEVELS: readonly PermissionLevel[] = [
  "observe",
  "recommend",
  "approvedExecution",
  "ownerAuthorization",
];

export function readOwnerDirectory(env: Record<string, string | undefined>): OwnerAllowlist {
  const raw = env.GUARDIAN_OWNER_IDENTITIES ?? "";
  return new OwnerAllowlist(raw.split(",").map((identity) => identity.trim()));
}

export function readPermissionLevel(env: Record<string, string | undefined>): PermissionLevel {
  const raw = (env.GUARDIAN_PERMISSION_LEVEL ?? "observe").trim() as PermissionLevel;
  return LEVELS.includes(raw) ? raw : "observe";
}

export function createGuardianRuntimeFromEnv(
  env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
): GuardianRuntime {
  const supabase = readSupabaseConfig(env);
  const store = supabase
    ? createSupabaseGuardianStateStore({
        url: supabase.url,
        serviceRoleKey: supabase.serviceRoleKey,
      })
    : new InMemoryStateStore();
  return new GuardianRuntime({
    permissionLevel: readPermissionLevel(env),
    owners: readOwnerDirectory(env),
    store,
    maxConcurrentJobs: 4,
  });
}

/**
 * Returns the process-wide Guardian runtime, creating and starting it on
 * first use. Subsequent calls return the same instance; `start()` is
 * idempotent, so hot reloads never duplicate background workers.
 */
export async function getGuardianRuntime(): Promise<GuardianRuntime> {
  const holder = globalThis as unknown as Record<symbol, unknown>;
  let runtime = holder[RUNTIME_KEY] as GuardianRuntime | undefined;
  if (!runtime) {
    runtime = createGuardianRuntimeFromEnv();
    holder[RUNTIME_KEY] = runtime;
  }
  if (!runtime.status().running) {
    await runtime.start();
  }
  return runtime;
}
