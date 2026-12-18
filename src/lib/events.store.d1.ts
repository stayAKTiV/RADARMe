/**
 * Event store — Cloudflare D1.
 * ============================
 *
 * Implements `EventStore` against the D1 binding. The capacity decision is a
 * single conditional `INSERT ... SELECT ... WHERE` statement: SQLite executes
 * it under the database write lock, so the duplicate check, the capacity check
 * and the insert are one atomic step. A concurrent caller either sees the
 * committed row (and is rejected as a duplicate) or sees the committed count
 * (and is rejected as full) — capacity cannot be oversold.
 *
 * The schema is ensured on first use with idempotent DDL, mirroring the
 * Postgres migration in `supabase/migrations/0001_initial_radarme_foundation.sql`.
 */

import {
  fail,
  newRegistrationReference,
  toPublicEvent,
  toPublicRegistration,
  type Actor,
  type CreateEventResult,
  type EventRow,
  type EventStore,
  type ListEventsOptions,
  type PublicEvent,
  type PublicRegistration,
  type RegisterResult,
  type CancelRegistrationResult,
  type UpdateEventResult,
  type ValidatedEvent,
} from "./events.core";
import { isBenignSchemaError } from "./users.core";
import type { D1DatabaseLike } from "./users.store";

export const EVENTS_SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS events (
     id                    TEXT PRIMARY KEY,
     slug                  TEXT NOT NULL UNIQUE,
     title                 TEXT NOT NULL,
     description           TEXT NOT NULL DEFAULT '',
     starts_at             INTEGER NOT NULL,
     ends_at               INTEGER NOT NULL,
     timezone              TEXT NOT NULL,
     venue_name            TEXT,
     venue_address         TEXT,
     online_url            TEXT,
     capacity              INTEGER NOT NULL CHECK (capacity > 0),
     registration_opens_at INTEGER,
     registration_closes_at INTEGER,
     status                TEXT NOT NULL DEFAULT 'draft'
                           CHECK (status IN ('draft','published','cancelled','completed')),
     created_by            TEXT REFERENCES users(id) ON DELETE RESTRICT,
     created_at            INTEGER NOT NULL,
     updated_at            INTEGER NOT NULL,
     CHECK (ends_at > starts_at),
     CHECK (venue_name IS NOT NULL OR online_url IS NOT NULL)
   );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS events_slug_uidx ON events (slug);`,
  `CREATE INDEX IF NOT EXISTS events_discovery_idx ON events (status, starts_at);`,
  `CREATE INDEX IF NOT EXISTS events_created_by_idx ON events (created_by);`,
  `CREATE TABLE IF NOT EXISTS event_registrations (
     id           TEXT PRIMARY KEY,
     event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
     user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     reference    TEXT NOT NULL UNIQUE,
     status       TEXT NOT NULL DEFAULT 'registered'
                  CHECK (status IN ('registered','cancelled')),
     created_at   INTEGER NOT NULL,
     updated_at   INTEGER NOT NULL,
     cancelled_at INTEGER,
     CHECK (
       (status = 'cancelled' AND cancelled_at IS NOT NULL)
       OR (status = 'registered' AND cancelled_at IS NULL)
     )
   );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS event_registrations_reference_uidx
     ON event_registrations (reference);`,
  `CREATE UNIQUE INDEX IF NOT EXISTS event_registrations_active_user_event_uidx
     ON event_registrations (event_id, user_id) WHERE status = 'registered';`,
  `CREATE INDEX IF NOT EXISTS event_registrations_user_idx
     ON event_registrations (user_id, created_at DESC);`,
  `CREATE INDEX IF NOT EXISTS event_registrations_event_status_idx
     ON event_registrations (event_id, status);`,
];

function changesOf(result: { meta?: { changes?: number }; changes?: number }): number {
  return result.meta?.changes ?? result.changes ?? 0;
}

function rowToEvent(row: Record<string, unknown>): EventRow {
  return {
    id: String(row.id),
    slug: String(row.slug),
    title: String(row.title),
    description: String(row.description ?? ""),
    starts_at: Number(row.starts_at),
    ends_at: Number(row.ends_at),
    timezone: String(row.timezone),
    venue_name:
      row.venue_name === null || row.venue_name === undefined ? null : String(row.venue_name),
    venue_address:
      row.venue_address === null || row.venue_address === undefined
        ? null
        : String(row.venue_address),
    online_url:
      row.online_url === null || row.online_url === undefined ? null : String(row.online_url),
    capacity: Number(row.capacity),
    registration_opens_at:
      row.registration_opens_at === null || row.registration_opens_at === undefined
        ? null
        : Number(row.registration_opens_at),
    registration_closes_at:
      row.registration_closes_at === null || row.registration_closes_at === undefined
        ? null
        : Number(row.registration_closes_at),
    status: String(row.status) as EventRow["status"],
    created_by:
      row.created_by === null || row.created_by === undefined ? null : String(row.created_by),
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
  };
}

function rowToRegistration(row: Record<string, unknown>): PublicRegistration {
  return toPublicRegistration({
    id: String(row.id),
    event_id: String(row.event_id),
    user_id: String(row.user_id),
    reference: String(row.reference),
    status: String(row.status) as "registered" | "cancelled",
    created_at: Number(row.created_at),
    updated_at: Number(row.updated_at),
    cancelled_at:
      row.cancelled_at === null || row.cancelled_at === undefined ? null : Number(row.cancelled_at),
  });
}

export function createD1EventStore(getDb: () => Promise<D1DatabaseLike | null>): EventStore {
  let schemaReady: Promise<void> | undefined;

  async function db(): Promise<D1DatabaseLike> {
    const handle = await getDb();
    if (!handle) {
      throw new Error(
        "[RADARMe] The D1 binding `DB` is not available for the event store. " +
          "Add a d1_databases binding to wrangler.json.",
      );
    }
    return handle;
  }

  async function ensureSchema(): Promise<void> {
    if (!schemaReady) {
      const run = (async () => {
        const handle = await db();
        for (const statement of EVENTS_SCHEMA_STATEMENTS) {
          try {
            await handle.prepare(statement).run();
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : String(cause);
            if (!isBenignSchemaError(message)) throw cause;
          }
        }
      })();
      schemaReady = run;
      run.catch(() => {
        if (schemaReady === run) schemaReady = undefined;
      });
    }
    await schemaReady;
  }

  async function first<T>(sql: string, ...params: unknown[]): Promise<T | null> {
    await ensureSchema();
    return (await db())
      .prepare(sql)
      .bind(...params)
      .first<T>();
  }

  async function all<T>(sql: string, ...params: unknown[]): Promise<T[]> {
    await ensureSchema();
    const result = await (
      await db()
    )
      .prepare(sql)
      .bind(...params)
      .all<T>();
    return result.results ?? [];
  }

  async function run(sql: string, ...params: unknown[]): Promise<number> {
    await ensureSchema();
    return changesOf(
      await (
        await db()
      )
        .prepare(sql)
        .bind(...params)
        .run(),
    );
  }

  async function countFor(eventId: string): Promise<number> {
    const row = await first<{ n: number }>(
      "SELECT COUNT(*) AS n FROM event_registrations WHERE event_id = ? AND status = 'registered'",
      eventId,
    );
    return Number(row?.n ?? 0);
  }

  async function withCount(row: EventRow): Promise<PublicEvent> {
    return toPublicEvent(row, await countFor(row.id));
  }

  async function getRow(id: string): Promise<EventRow | null> {
    const row = await first<Record<string, unknown>>("SELECT * FROM events WHERE id = ?", id);
    return row ? rowToEvent(row) : null;
  }

  async function getRowBySlug(slug: string): Promise<EventRow | null> {
    const row = await first<Record<string, unknown>>("SELECT * FROM events WHERE slug = ?", slug);
    return row ? rowToEvent(row) : null;
  }

  return {
    async listEvents(options: ListEventsOptions = {}): Promise<PublicEvent[]> {
      const where: string[] = [];
      const params: unknown[] = [];
      if (!options.includeUnpublished) {
        where.push("status = 'published'");
      }
      if (options.createdBy) {
        where.push("created_by = ?");
        params.push(options.createdBy);
      }
      if (options.upcomingOnly) {
        where.push("ends_at > ?");
        params.push(options.now ?? Date.now());
      }
      const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
      const sql =
        "SELECT * FROM events" +
        (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
        " ORDER BY starts_at ASC LIMIT ?";
      const rows = await all<Record<string, unknown>>(sql, ...params, limit);
      const out: PublicEvent[] = [];
      for (const row of rows) out.push(await withCount(rowToEvent(row)));
      return out;
    },

    async getEventById(id: string): Promise<PublicEvent | null> {
      const row = await getRow(id);
      return row ? withCount(row) : null;
    },

    async getEventBySlug(slug: string): Promise<PublicEvent | null> {
      const row = await getRowBySlug(slug);
      return row ? withCount(row) : null;
    },

    async createEvent(input: ValidatedEvent, createdBy: string): Promise<CreateEventResult> {
      const now = Date.now();
      const id = crypto.randomUUID();
      try {
        await run(
          `INSERT INTO events (
             id, slug, title, description, starts_at, ends_at, timezone,
             venue_name, venue_address, online_url, capacity,
             registration_opens_at, registration_closes_at, status,
             created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          input.slug,
          input.title,
          input.description,
          input.starts_at,
          input.ends_at,
          input.timezone,
          input.venue_name,
          input.venue_address,
          input.online_url,
          input.capacity,
          input.registration_opens_at,
          input.registration_closes_at,
          input.status,
          createdBy,
          now,
          now,
        );
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "";
        if (/UNIQUE constraint failed/i.test(message)) return fail("slug-taken");
        throw cause;
      }
      const row = await getRow(id);
      if (!row) return fail("not-found");
      return { ok: true, event: toPublicEvent(row, 0) };
    },

    async updateEvent(
      id: string,
      patch: Partial<ValidatedEvent>,
      actor: Actor,
    ): Promise<UpdateEventResult> {
      const row = await getRow(id);
      if (!row) return fail("not-found");
      if (actor.role !== "admin" && row.created_by !== actor.id) return fail("forbidden");

      const count = await countFor(id);
      const next: EventRow = {
        ...row,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.slug !== undefined ? { slug: patch.slug } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.starts_at !== undefined ? { starts_at: patch.starts_at } : {}),
        ...(patch.ends_at !== undefined ? { ends_at: patch.ends_at } : {}),
        ...(patch.timezone !== undefined ? { timezone: patch.timezone } : {}),
        ...(patch.venue_name !== undefined ? { venue_name: patch.venue_name } : {}),
        ...(patch.venue_address !== undefined ? { venue_address: patch.venue_address } : {}),
        ...(patch.online_url !== undefined ? { online_url: patch.online_url } : {}),
        ...(patch.capacity !== undefined ? { capacity: patch.capacity } : {}),
        ...(patch.registration_opens_at !== undefined
          ? { registration_opens_at: patch.registration_opens_at }
          : {}),
        ...(patch.registration_closes_at !== undefined
          ? { registration_closes_at: patch.registration_closes_at }
          : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        updated_at: Date.now(),
      };

      if (next.ends_at <= next.starts_at) {
        return fail("invalid-input", "The event must end after it starts.");
      }
      if (next.venue_name === null && next.online_url === null) {
        return fail("invalid-input", "Provide a venue name or an online link.");
      }
      if (
        next.registration_opens_at !== null &&
        next.registration_closes_at !== null &&
        next.registration_closes_at <= next.registration_opens_at
      ) {
        return fail("invalid-input", "Registration must close after it opens.");
      }
      if (next.capacity < count) {
        return fail(
          "invalid-input",
          "Capacity cannot be lower than the number of active registrations.",
        );
      }

      try {
        await run(
          `UPDATE events SET
             title = ?, slug = ?, description = ?, starts_at = ?, ends_at = ?,
             timezone = ?, venue_name = ?, venue_address = ?, online_url = ?,
             capacity = ?, registration_opens_at = ?, registration_closes_at = ?,
             status = ?, updated_at = ?
           WHERE id = ?`,
          next.title,
          next.slug,
          next.description,
          next.starts_at,
          next.ends_at,
          next.timezone,
          next.venue_name,
          next.venue_address,
          next.online_url,
          next.capacity,
          next.registration_opens_at,
          next.registration_closes_at,
          next.status,
          next.updated_at,
          id,
        );
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "";
        if (/UNIQUE constraint failed/i.test(message)) return fail("slug-taken");
        throw cause;
      }

      const updated = await getRow(id);
      if (!updated) return fail("not-found");
      return { ok: true, event: toPublicEvent(updated, count) };
    },

    async registerForEvent(
      eventId: string,
      userId: string,
      now = Date.now(),
    ): Promise<RegisterResult> {
      await ensureSchema();
      const id = crypto.randomUUID();
      const reference = newRegistrationReference();

      // One statement: the WHERE clause is evaluated under the write lock, so
      // the duplicate check, capacity check and insert cannot interleave with
      // another writer.
      let inserted = 0;
      try {
        inserted = await run(
          `INSERT INTO event_registrations (
             id, event_id, user_id, reference, status, created_at, updated_at, cancelled_at
           )
           SELECT ?, ?, ?, ?, 'registered', ?, ?, NULL
           WHERE EXISTS (
             SELECT 1 FROM events e
             WHERE e.id = ?
               AND e.status = 'published'
               AND (e.registration_opens_at IS NULL OR ? >= e.registration_opens_at)
               AND (e.registration_closes_at IS NULL OR ? <= e.registration_closes_at)
               AND ? <= e.ends_at
           )
           AND NOT EXISTS (
             SELECT 1 FROM event_registrations r
             WHERE r.event_id = ? AND r.user_id = ? AND r.status = 'registered'
           )
           AND (
             SELECT COUNT(*) FROM event_registrations r
             WHERE r.event_id = ? AND r.status = 'registered'
           ) < (SELECT capacity FROM events WHERE id = ?)`,
          id,
          eventId,
          userId,
          reference,
          now,
          now,
          eventId,
          now,
          now,
          now,
          eventId,
          userId,
          eventId,
          eventId,
        );
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "";
        if (/UNIQUE constraint failed/i.test(message)) return fail("already-registered");
        throw cause;
      }

      if (inserted === 0) {
        // The atomic decision refused the insert; read the current state to
        // report the precise reason. This read never decides anything.
        const event = await getRow(eventId);
        if (!event) return fail("not-found");
        if (event.status !== "published") return fail("not-open");
        if (event.registration_opens_at !== null && now < event.registration_opens_at) {
          return fail("not-open");
        }
        if (event.registration_closes_at !== null && now > event.registration_closes_at) {
          return fail("closed");
        }
        if (now > event.ends_at) return fail("closed");
        const existing = await first<{ id: string }>(
          "SELECT id FROM event_registrations WHERE event_id = ? AND user_id = ? AND status = 'registered'",
          eventId,
          userId,
        );
        if (existing) return fail("already-registered");
        return fail("capacity-full");
      }

      const registration = await first<Record<string, unknown>>(
        "SELECT * FROM event_registrations WHERE id = ?",
        id,
      );
      const event = await getRow(eventId);
      if (!registration || !event) return fail("not-found");
      const count = await countFor(eventId);
      return {
        ok: true,
        registration: rowToRegistration(registration),
        registeredCount: count,
        capacity: event.capacity,
        remaining: Math.max(event.capacity - count, 0),
      };
    },

    async cancelRegistration(
      eventId: string,
      userId: string,
      now = Date.now(),
    ): Promise<CancelRegistrationResult> {
      const event = await getRow(eventId);
      if (!event) return fail("not-found");
      const changed = await run(
        `UPDATE event_registrations
         SET status = 'cancelled', cancelled_at = ?, updated_at = ?
         WHERE event_id = ? AND user_id = ? AND status = 'registered'`,
        now,
        now,
        eventId,
        userId,
      );
      if (changed === 0) return fail("not-registered");
      const registration = await first<Record<string, unknown>>(
        "SELECT * FROM event_registrations WHERE event_id = ? AND user_id = ? AND status = 'cancelled' ORDER BY updated_at DESC LIMIT 1",
        eventId,
        userId,
      );
      if (!registration) return fail("not-registered");
      const count = await countFor(eventId);
      return {
        ok: true,
        registration: rowToRegistration(registration),
        registeredCount: count,
        capacity: event.capacity,
        remaining: Math.max(event.capacity - count, 0),
      };
    },

    async listRegistrationsForUser(userId: string): Promise<PublicRegistration[]> {
      const rows = await all<Record<string, unknown>>(
        "SELECT * FROM event_registrations WHERE user_id = ? ORDER BY created_at DESC",
        userId,
      );
      return rows.map(rowToRegistration);
    },

    async listRegistrationsForEvent(eventId: string): Promise<PublicRegistration[]> {
      const rows = await all<Record<string, unknown>>(
        "SELECT * FROM event_registrations WHERE event_id = ? ORDER BY created_at ASC",
        eventId,
      );
      return rows.map(rowToRegistration);
    },
  };
}
