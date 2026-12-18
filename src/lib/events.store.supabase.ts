import "@tanstack/react-start/server-only";

/**
 * Event store — Supabase Postgres.
 * ================================
 *
 * Single-row reads/writes go through PostgREST; every capacity-sensitive
 * decision goes through the SQL functions in
 * `supabase/migrations/0003_event_registration_transactions.sql` via
 * `/rest/v1/rpc/*`. The functions take a row lock and return the committed
 * count, so the server never composes a count read with a separate insert.
 */

import {
  fail,
  toPublicEvent,
  toPublicRegistration,
  type Actor,
  type CancelRegistrationResult,
  type CreateEventResult,
  type EventRow,
  type EventStore,
  type ListEventsOptions,
  type PublicEvent,
  type PublicRegistration,
  type RegisterResult,
  type UpdateEventResult,
  type ValidatedEvent,
} from "./events.core";

type SupabaseConfig = {
  url: string;
  serviceRoleKey: string;
  fetchImpl?: typeof fetch;
};

type SupabaseEventRow = {
  id: string;
  slug: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  venue_name: string | null;
  venue_address: string | null;
  online_url: string | null;
  capacity: number;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  status: EventRow["status"];
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

type SupabaseRegistrationRow = {
  id: string;
  event_id: string;
  user_id: string;
  reference: string;
  status: "registered" | "cancelled";
  created_at: string;
  updated_at: string;
  cancelled_at: string | null;
};

class SupabaseEventError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "SupabaseEventError";
  }
}

function requireConfig(config?: Partial<SupabaseConfig>): SupabaseConfig {
  const processEnv = typeof process !== "undefined" ? process.env : undefined;
  const url = config?.url?.trim() || processEnv?.SUPABASE_URL?.trim();
  const serviceRoleKey =
    config?.serviceRoleKey?.trim() || processEnv?.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) {
    throw new Error(
      "[RADARMe] Supabase requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the server environment.",
    );
  }
  const isLoopback = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url);
  if (!/^https:\/\//.test(url) && !isLoopback) {
    throw new Error("[RADARMe] SUPABASE_URL must use https (http is allowed only for loopback).");
  }
  return { url: url.replace(/\/$/, ""), serviceRoleKey, fetchImpl: config?.fetchImpl };
}

function fromEventRow(row: SupabaseEventRow): EventRow {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description ?? "",
    starts_at: Date.parse(row.starts_at),
    ends_at: Date.parse(row.ends_at),
    timezone: row.timezone,
    venue_name: row.venue_name ?? null,
    venue_address: row.venue_address ?? null,
    online_url: row.online_url ?? null,
    capacity: row.capacity,
    registration_opens_at: row.registration_opens_at ? Date.parse(row.registration_opens_at) : null,
    registration_closes_at: row.registration_closes_at
      ? Date.parse(row.registration_closes_at)
      : null,
    status: row.status,
    created_by: row.created_by ?? null,
    created_at: Date.parse(row.created_at),
    updated_at: Date.parse(row.updated_at),
  };
}

function toEventInsert(input: ValidatedEvent, createdBy: string) {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    slug: input.slug,
    title: input.title,
    description: input.description,
    starts_at: new Date(input.starts_at).toISOString(),
    ends_at: new Date(input.ends_at).toISOString(),
    timezone: input.timezone,
    venue_name: input.venue_name,
    venue_address: input.venue_address,
    online_url: input.online_url,
    capacity: input.capacity,
    registration_opens_at: input.registration_opens_at
      ? new Date(input.registration_opens_at).toISOString()
      : null,
    registration_closes_at: input.registration_closes_at
      ? new Date(input.registration_closes_at).toISOString()
      : null,
    status: input.status,
    created_by: createdBy,
    created_at: now,
    updated_at: now,
  };
}

function fromRegistrationRow(row: SupabaseRegistrationRow): PublicRegistration {
  return toPublicRegistration({
    id: row.id,
    event_id: row.event_id,
    user_id: row.user_id,
    reference: row.reference,
    status: row.status,
    created_at: Date.parse(row.created_at),
    updated_at: Date.parse(row.updated_at),
    cancelled_at: row.cancelled_at ? Date.parse(row.cancelled_at) : null,
  });
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof SupabaseEventError && (error.status === 409 || error.code === "23505");
}

export function createSupabaseEventStore(config?: Partial<SupabaseConfig>): EventStore {
  const resolved = requireConfig(config);
  const fetchImpl = resolved.fetchImpl ?? fetch;

  async function request<T>(
    path: string,
    init: RequestInit = {},
    options: { allowEmpty?: boolean; preferCount?: boolean } = {},
  ): Promise<{ data: T | null; count: number | null }> {
    const response = await fetchImpl(`${resolved.url}/rest/v1/${path}`, {
      ...init,
      headers: {
        apikey: resolved.serviceRoleKey,
        Authorization: `Bearer ${resolved.serviceRoleKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(options.preferCount ? { Prefer: "count=exact" } : {}),
        ...(init.headers ?? {}),
      },
    });
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    if (!response.ok) {
      const errorBody = body as { message?: string; hint?: string; code?: string } | null;
      const detail = errorBody?.message || (typeof body === "string" ? body : response.statusText);
      throw new SupabaseEventError(
        `[RADARMe] Supabase event request failed (${response.status}): ${detail}`,
        response.status,
        errorBody?.code,
      );
    }
    const range = response.headers.get("content-range");
    const total = range?.match(/\/([0-9]+)$/)?.[1];
    if (!text && options.allowEmpty) return { data: null, count: total ? Number(total) : null };
    return { data: body as T, count: total ? Number(total) : null };
  }

  async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const { data } = await request<T>(`rpc/${fn}`, {
      method: "POST",
      body: JSON.stringify(args),
    });
    if (data === null) throw new Error(`[RADARMe] Supabase RPC ${fn} returned no body.`);
    return data;
  }

  async function countFor(eventId: string): Promise<number> {
    const { count } = await request<unknown[]>(
      `event_registrations?event_id=eq.${eventId}&status=eq.registered&select=id&limit=1`,
      { method: "GET" },
      { preferCount: true },
    );
    return count ?? 0;
  }

  async function withCount(row: EventRow): Promise<PublicEvent> {
    return toPublicEvent(row, await countFor(row.id));
  }

  async function getRow(id: string): Promise<EventRow | null> {
    const { data } = await request<SupabaseEventRow[]>(`events?id=eq.${id}&select=*&limit=1`, {
      method: "GET",
    });
    return data?.[0] ? fromEventRow(data[0]) : null;
  }

  return {
    async listEvents(options: ListEventsOptions = {}): Promise<PublicEvent[]> {
      const params = new URLSearchParams({ select: "*", order: "starts_at.asc" });
      params.set("limit", String(Math.min(Math.max(options.limit ?? 50, 1), 200)));
      if (!options.includeUnpublished) params.set("status", "eq.published");
      if (options.createdBy) params.set("created_by", `eq.${options.createdBy}`);
      if (options.upcomingOnly) {
        params.set("ends_at", `gt.${new Date(options.now ?? Date.now()).toISOString()}`);
      }
      const { data } = await request<SupabaseEventRow[]>(`events?${params}`, { method: "GET" });
      const out: PublicEvent[] = [];
      for (const row of data ?? []) out.push(await withCount(fromEventRow(row)));
      return out;
    },

    async getEventById(id: string): Promise<PublicEvent | null> {
      const row = await getRow(id);
      return row ? withCount(row) : null;
    },

    async getEventBySlug(slug: string): Promise<PublicEvent | null> {
      const { data } = await request<SupabaseEventRow[]>(
        `events?slug=eq.${encodeURIComponent(slug)}&select=*&limit=1`,
        { method: "GET" },
      );
      return data?.[0] ? withCount(fromEventRow(data[0])) : null;
    },

    async createEvent(input: ValidatedEvent, createdBy: string): Promise<CreateEventResult> {
      const insert = toEventInsert(input, createdBy);
      try {
        const { data } = await request<SupabaseEventRow[]>("events", {
          method: "POST",
          headers: { Prefer: "return=representation" },
          body: JSON.stringify(insert),
        });
        if (!data?.[0]) return fail("not-found");
        return { ok: true, event: toPublicEvent(fromEventRow(data[0]), 0) };
      } catch (error) {
        if (isUniqueViolation(error)) return fail("slug-taken");
        throw error;
      }
    },

    async updateEvent(
      id: string,
      patch: Partial<ValidatedEvent>,
      actor: Actor,
    ): Promise<UpdateEventResult> {
      const payload: Record<string, unknown> = {};
      if (patch.title !== undefined) payload.title = patch.title;
      if (patch.slug !== undefined) payload.slug = patch.slug;
      if (patch.description !== undefined) payload.description = patch.description;
      if (patch.starts_at !== undefined)
        payload.starts_at = new Date(patch.starts_at).toISOString();
      if (patch.ends_at !== undefined) payload.ends_at = new Date(patch.ends_at).toISOString();
      if (patch.timezone !== undefined) payload.timezone = patch.timezone;
      if (patch.venue_name !== undefined) payload.venue_name = patch.venue_name;
      if (patch.venue_address !== undefined) payload.venue_address = patch.venue_address;
      if (patch.online_url !== undefined) payload.online_url = patch.online_url;
      if (patch.capacity !== undefined) payload.capacity = patch.capacity;
      if (patch.registration_opens_at !== undefined) {
        payload.registration_opens_at = patch.registration_opens_at
          ? new Date(patch.registration_opens_at).toISOString()
          : null;
      }
      if (patch.registration_closes_at !== undefined) {
        payload.registration_closes_at = patch.registration_closes_at
          ? new Date(patch.registration_closes_at).toISOString()
          : null;
      }
      if (patch.status !== undefined) payload.status = patch.status;

      try {
        const result = await rpc<{
          ok: boolean;
          reason?: string;
          field?: string;
          event?: {
            id: string;
            slug: string;
            title: string;
            description: string;
            startsAt: number;
            endsAt: number;
            timezone: string;
            venueName: string | null;
            venueAddress: string | null;
            onlineUrl: string | null;
            capacity: number;
            registrationOpensAt: number | null;
            registrationClosesAt: number | null;
            status: EventRow["status"];
            createdBy: string | null;
            createdAt: number;
            updatedAt: number;
            registeredCount: number;
            remaining: number;
          };
        }>("update_event_guarded", {
          p_event_id: id,
          p_actor_id: actor.id,
          p_is_admin: actor.role === "admin",
          p_patch: payload,
        });
        if (!result.ok) {
          const reason = (result.reason ?? "conflict") as Parameters<typeof fail>[0];
          return fail(reason);
        }
        if (!result.event) return fail("not-found");
        return { ok: true, event: result.event };
      } catch (error) {
        if (isUniqueViolation(error)) return fail("slug-taken");
        throw error;
      }
    },

    async registerForEvent(
      eventId: string,
      userId: string,
      now = Date.now(),
    ): Promise<RegisterResult> {
      const result = await rpc<{
        ok: boolean;
        reason?: string;
        registration?: {
          id: string;
          eventId: string;
          userId: string;
          reference: string;
          status: "registered" | "cancelled";
          createdAt: number;
          cancelledAt: number | null;
        };
        registeredCount?: number;
        capacity?: number;
        remaining?: number;
      }>("register_for_event", {
        p_event_id: eventId,
        p_user_id: userId,
        p_now: new Date(now).toISOString(),
      });
      if (!result.ok) {
        return fail((result.reason ?? "conflict") as Parameters<typeof fail>[0]);
      }
      if (!result.registration) return fail("not-found");
      return {
        ok: true,
        registration: result.registration,
        registeredCount: result.registeredCount ?? 0,
        capacity: result.capacity ?? 0,
        remaining: result.remaining ?? 0,
      };
    },

    async cancelRegistration(
      eventId: string,
      userId: string,
      now = Date.now(),
    ): Promise<CancelRegistrationResult> {
      const result = await rpc<{
        ok: boolean;
        reason?: string;
        registration?: {
          id: string;
          eventId: string;
          userId: string;
          reference: string;
          status: "registered" | "cancelled";
          createdAt: number;
          cancelledAt: number | null;
        };
        registeredCount?: number;
        capacity?: number;
        remaining?: number;
      }>("cancel_event_registration", {
        p_event_id: eventId,
        p_user_id: userId,
        p_now: new Date(now).toISOString(),
      });
      if (!result.ok) {
        return fail((result.reason ?? "conflict") as Parameters<typeof fail>[0]);
      }
      if (!result.registration) return fail("not-found");
      return {
        ok: true,
        registration: result.registration,
        registeredCount: result.registeredCount ?? 0,
        capacity: result.capacity ?? 0,
        remaining: result.remaining ?? 0,
      };
    },

    async listRegistrationsForUser(userId: string): Promise<PublicRegistration[]> {
      const { data } = await request<SupabaseRegistrationRow[]>(
        `event_registrations?user_id=eq.${userId}&select=*&order=created_at.desc`,
        { method: "GET" },
      );
      return (data ?? []).map(fromRegistrationRow);
    },

    async listRegistrationsForEvent(eventId: string): Promise<PublicRegistration[]> {
      const { data } = await request<SupabaseRegistrationRow[]>(
        `event_registrations?event_id=eq.${eventId}&select=*&order=created_at.asc`,
        { method: "GET" },
      );
      return (data ?? []).map(fromRegistrationRow);
    },
  };
}
