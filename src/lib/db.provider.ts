import "@tanstack/react-start/server-only";

/**
 * Database provider control.
 * ==========================
 *
 * One place decides which persistence adapter backs the account and event
 * stores. The product owner selected Supabase Postgres as the production
 * transactional database, so production is **explicit and fail-closed**:
 *
 * - `RADARME_DB_PROVIDER` must be set to `supabase` in production.
 * - Missing or invalid Supabase configuration throws; production never falls
 *   back to the Node JSON store and never selects D1.
 * - Local development and the contract tests keep the existing behaviour
 *   (D1 binding when present, then Supabase when configured, then Node).
 *
 * The service-role key is read from the server environment only. This module
 * is server-only and must never be imported from a client component.
 */

export type DbProvider = "supabase" | "d1" | "node";

export type SupabaseConfig = { url: string; serviceRoleKey: string };

export type ProviderResolution =
  { ok: true; provider: DbProvider; supabase?: SupabaseConfig } | { ok: false; error: string };

export type ProviderEnv = Record<string, unknown>;

export type ProviderInputs = {
  env: ProviderEnv;
  /** True when a Cloudflare D1 `DB` binding is reachable. */
  hasD1Binding: boolean;
  /** True when running on the Cloudflare Workers runtime. */
  isWorkersRuntime: boolean;
};

const PROVIDERS: readonly DbProvider[] = ["supabase", "d1", "node"];

function readString(env: ProviderEnv, key: string): string {
  const value = env[key];
  return typeof value === "string" ? value.trim() : "";
}

export function isProductionEnv(env: ProviderEnv): boolean {
  return (
    readString(env, "NODE_ENV") === "production" || readString(env, "RADARME_ENV") === "production"
  );
}

export function readSupabaseConfig(env: ProviderEnv): SupabaseConfig | null {
  const url = readString(env, "SUPABASE_URL");
  const serviceRoleKey = readString(env, "SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceRoleKey) return null;
  return { url: url.replace(/\/$/, ""), serviceRoleKey };
}

/** Validate the Supabase configuration shape without making a network call. */
export function validateSupabaseConfig(config: SupabaseConfig | null): string | null {
  if (!config) {
    return "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must both be set in the server environment.";
  }
  let parsed: URL;
  try {
    parsed = new URL(config.url);
  } catch {
    return "SUPABASE_URL is not a valid URL.";
  }
  if (parsed.protocol !== "https:") {
    return "SUPABASE_URL must use https.";
  }
  if (config.serviceRoleKey.length < 20) {
    return "SUPABASE_SERVICE_ROLE_KEY looks truncated.";
  }
  return null;
}

/**
 * Resolve the provider for this process.
 *
 * Production: explicit `supabase` only, fail closed on anything else.
 * Development/test: explicit value when set, otherwise the legacy auto order.
 */
export function resolveDbProvider(inputs: ProviderInputs): ProviderResolution {
  const { env, hasD1Binding, isWorkersRuntime } = inputs;
  const requested = readString(env, "RADARME_DB_PROVIDER").toLowerCase();
  const production = isProductionEnv(env);
  const supabase = readSupabaseConfig(env);

  if (requested && !PROVIDERS.includes(requested as DbProvider)) {
    return {
      ok: false,
      error: `[RADARMe] RADARME_DB_PROVIDER="${requested}" is not a supported provider (expected supabase, d1 or node).`,
    };
  }

  if (production) {
    if (!requested) {
      return {
        ok: false,
        error:
          "[RADARMe] Production requires an explicit database provider. Set RADARME_DB_PROVIDER=supabase.",
      };
    }
    if (requested !== "supabase") {
      return {
        ok: false,
        error: `[RADARMe] Production is configured for Supabase Postgres; RADARME_DB_PROVIDER="${requested}" is not allowed in production.`,
      };
    }
    const configError = validateSupabaseConfig(supabase);
    if (configError) {
      return {
        ok: false,
        error: `[RADARMe] Production Supabase configuration is invalid: ${configError}`,
      };
    }
    return { ok: true, provider: "supabase", supabase: supabase as SupabaseConfig };
  }

  if (requested === "supabase") {
    const configError = validateSupabaseConfig(supabase);
    if (configError)
      return { ok: false, error: `[RADARMe] Supabase configuration is invalid: ${configError}` };
    return { ok: true, provider: "supabase", supabase: supabase as SupabaseConfig };
  }

  if (requested === "d1") {
    if (!hasD1Binding) {
      return {
        ok: false,
        error: "[RADARMe] RADARME_DB_PROVIDER=d1 but no D1 `DB` binding is available.",
      };
    }
    return { ok: true, provider: "d1" };
  }

  if (requested === "node") {
    if (isWorkersRuntime) {
      return {
        ok: false,
        error: "[RADARMe] RADARME_DB_PROVIDER=node is not available on the Workers runtime.",
      };
    }
    return { ok: true, provider: "node" };
  }

  // Development/test auto order: D1 binding, then Supabase, then Node.
  if (hasD1Binding) return { ok: true, provider: "d1" };
  if (supabase) {
    const configError = validateSupabaseConfig(supabase);
    if (configError)
      return { ok: false, error: `[RADARMe] Supabase configuration is invalid: ${configError}` };
    return { ok: true, provider: "supabase", supabase };
  }
  if (isWorkersRuntime) {
    return {
      ok: false,
      error: "[RADARMe] The D1 binding `DB` was not found in the Workers environment.",
    };
  }
  return { ok: true, provider: "node" };
}
