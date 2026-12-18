import "@tanstack/react-start/server-only";

/**
 * RADARMe — Guardian Durable State Store (Supabase PostgREST)
 * ===========================================================
 *
 * The durable persistence adapter for Guardian operational memory. It uses
 * the established RADARMe Supabase architecture — `SUPABASE_URL` +
 * `SUPABASE_SERVICE_ROLE_KEY` from the server environment only, PostgREST
 * over HTTPS — and introduces no competing database. Snapshots live in
 * `public.guardian_state` (migration 0005_guardian_operations.sql), a
 * single-row document table with RLS enabled and no public policies, so only
 * the service role can read or write Guardian state.
 *
 * The in-memory store in `./persistence` remains the test and fallback
 * adapter; this module is the production adapter.
 */

import {
  deserializeSnapshot,
  serializeSnapshot,
  type GuardianSnapshot,
  type GuardianStateStore,
} from "./persistence";

type SupabaseConfig = {
  url: string;
  serviceRoleKey: string;
  fetchImpl?: typeof fetch;
};

export class GuardianStateStoreError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "GuardianStateStoreError";
  }
}

function requireConfig(config?: Partial<SupabaseConfig>): {
  url: string;
  serviceRoleKey: string;
  fetchImpl: typeof fetch;
} {
  const processEnv = typeof process !== "undefined" ? process.env : undefined;
  const url = config?.url?.trim() || processEnv?.SUPABASE_URL?.trim();
  const serviceRoleKey =
    config?.serviceRoleKey?.trim() || processEnv?.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) {
    throw new GuardianStateStoreError(
      "[RADARMe] Guardian durable state requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the server environment.",
    );
  }
  const fetchImpl = config?.fetchImpl ?? fetch;
  return { url: url.replace(/\/$/, ""), serviceRoleKey, fetchImpl };
}

const STATE_ROW_ID = "guardian-singleton";

export function createSupabaseGuardianStateStore(
  config?: Partial<SupabaseConfig>,
): GuardianStateStore {
  const { url, serviceRoleKey, fetchImpl } = requireConfig(config);

  async function request(path: string, init: RequestInit): Promise<Response> {
    const response = await fetchImpl(`${url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...init.headers,
      },
    });
    return response;
  }

  return {
    async save(snapshot: GuardianSnapshot): Promise<void> {
      const body = JSON.stringify({
        id: STATE_ROW_ID,
        snapshot: serializeSnapshot(snapshot),
        saved_at: snapshot.savedAt,
      });
      const response = await request(`guardian_state?on_conflict=id`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body,
      });
      if (!response.ok) {
        throw new GuardianStateStoreError(
          `guardian_state save failed: ${response.status}`,
          response.status,
        );
      }
    },

    async load(): Promise<GuardianSnapshot | undefined> {
      const response = await request(`guardian_state?id=eq.${STATE_ROW_ID}&select=snapshot`, {
        method: "GET",
      });
      if (response.status === 404) return undefined;
      if (!response.ok) {
        throw new GuardianStateStoreError(
          `guardian_state load failed: ${response.status}`,
          response.status,
        );
      }
      const rows = (await response.json()) as Array<{ snapshot: string | null }>;
      const raw = rows[0]?.snapshot;
      if (!raw) return undefined;
      // Strict load: an unknown version or malformed document refuses to
      // load rather than silently resetting operational memory.
      return deserializeSnapshot(raw);
    },
  };
}
