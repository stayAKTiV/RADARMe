/**
 * Events — the server API.
 * ========================
 *
 * Server-only. Resolves one `EventStore` per isolate using the same runtime
 * order as the account store:
 *
 * 1. Cloudflare D1 when the `DB` binding is present.
 * 2. Supabase Postgres when both server-only variables are present.
 * 3. The durable Node file store (local dev, contract tests).
 *
 * The Node store is imported behind `import.meta.env.DEV` so the native
 * filesystem path is tree-shaken out of the Workers bundle.
 */

import type {
  Actor,
  CancelRegistrationResult,
  CreateEventResult,
  EventStore,
  ListEventsOptions,
  PublicEvent,
  PublicRegistration,
  RegisterResult,
  UpdateEventResult,
  ValidatedEvent,
} from "./events.core";

import { createD1EventStore } from "./events.store.d1";
import type { D1DatabaseLike } from "./users.store";

let cachedStore: EventStore | undefined;
let nodeStorePromise: Promise<EventStore> | undefined;
let supabaseStorePromise: Promise<EventStore> | undefined;

function cloudflareEnv(): Record<string, unknown> | undefined {
  const g = globalThis as { __env__?: Record<string, unknown> };
  return g.__env__;
}

function isWorkersRuntime(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

async function getD1Binding(): Promise<D1DatabaseLike | null> {
  const fromGlobal = cloudflareEnv()?.DB;
  if (fromGlobal) return fromGlobal as D1DatabaseLike;
  if (typeof process !== "undefined") {
    const fromProcess = (process.env as Record<string, unknown> | undefined)?.DB;
    if (fromProcess) return fromProcess as D1DatabaseLike;
  }
  return null;
}

function serverEnv(): Record<string, unknown> {
  const fromGlobal = cloudflareEnv() ?? {};
  if (typeof process === "undefined") return fromGlobal;
  return { ...process.env, ...fromGlobal };
}

function getSupabaseConfig(): { url: string; serviceRoleKey: string } | null {
  const env = serverEnv();
  const url = typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL.trim() : "";
  const serviceRoleKey =
    typeof env.SUPABASE_SERVICE_ROLE_KEY === "string" ? env.SUPABASE_SERVICE_ROLE_KEY.trim() : "";
  return url && serviceRoleKey ? { url, serviceRoleKey } : null;
}

async function loadNodeStore(): Promise<EventStore> {
  if (!nodeStorePromise) {
    nodeStorePromise = import("./events.store.node").then((m) => m.createNodeEventStore());
  }
  return nodeStorePromise;
}

async function loadSupabaseStore(config: {
  url: string;
  serviceRoleKey: string;
}): Promise<EventStore> {
  if (!supabaseStorePromise) {
    supabaseStorePromise = import("./events.store.supabase").then(({ createSupabaseEventStore }) =>
      createSupabaseEventStore(config),
    );
    supabaseStorePromise.catch(() => {
      supabaseStorePromise = undefined;
    });
  }
  return supabaseStorePromise;
}

async function store(): Promise<EventStore> {
  if (cachedStore) return cachedStore;

  const d1 = await getD1Binding();
  if (d1) {
    cachedStore = createD1EventStore(async () => d1);
    return cachedStore;
  }

  const supabase = getSupabaseConfig();
  if (supabase) {
    cachedStore = await loadSupabaseStore(supabase);
    return cachedStore;
  }

  if (isWorkersRuntime()) {
    throw new Error(
      "[RADARMe] The D1 binding `DB` was not found in the Workers environment for the event store.",
    );
  }

  cachedStore = await loadNodeStore();
  return cachedStore;
}

export async function listEvents(options?: ListEventsOptions): Promise<PublicEvent[]> {
  return (await store()).listEvents(options);
}

export async function getEventById(id: string): Promise<PublicEvent | null> {
  return (await store()).getEventById(id);
}

export async function getEventBySlug(slug: string): Promise<PublicEvent | null> {
  return (await store()).getEventBySlug(slug);
}

export async function createEvent(
  input: ValidatedEvent,
  createdBy: string,
): Promise<CreateEventResult> {
  return (await store()).createEvent(input, createdBy);
}

export async function updateEvent(
  id: string,
  patch: Partial<ValidatedEvent>,
  actor: Actor,
): Promise<UpdateEventResult> {
  return (await store()).updateEvent(id, patch, actor);
}

export async function registerForEvent(
  eventId: string,
  userId: string,
  now?: number,
): Promise<RegisterResult> {
  return (await store()).registerForEvent(eventId, userId, now);
}

export async function cancelRegistration(
  eventId: string,
  userId: string,
  now?: number,
): Promise<CancelRegistrationResult> {
  return (await store()).cancelRegistration(eventId, userId, now);
}

export async function listRegistrationsForUser(userId: string): Promise<PublicRegistration[]> {
  return (await store()).listRegistrationsForUser(userId);
}

export async function listRegistrationsForEvent(eventId: string): Promise<PublicRegistration[]> {
  return (await store()).listRegistrationsForEvent(eventId);
}

/** Test/CLI helper: drop the cached store so the next call re-resolves. */
export function resetEventStoreForTest(): void {
  cachedStore = undefined;
  nodeStorePromise = undefined;
  supabaseStorePromise = undefined;
}
