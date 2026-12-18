/**
 * Event store — D1 contract tests.
 * ================================
 *
 * Exercises `createD1EventStore` against an in-memory `D1DatabaseLike` double
 * that evaluates the store's SQL shapes, including the single-statement
 * conditional registration insert. The double is deliberately strict: an
 * unrecognised statement throws, so a SQL change cannot silently pass.
 */

import test from "node:test";
import assert from "node:assert/strict";

import type { D1DatabaseLike } from "./users.store";
import type { EventRow } from "./events.core";

const { createD1EventStore } = await import("./events.store.d1");

type RegRow = {
  id: string;
  event_id: string;
  user_id: string;
  reference: string;
  status: "registered" | "cancelled";
  created_at: number;
  updated_at: number;
  cancelled_at: number | null;
};

function makeD1Double() {
  const events = new Map<string, EventRow>();
  const registrations = new Map<string, RegRow>();

  const db: D1DatabaseLike = {
    prepare(sql: string) {
      let bound: unknown[] = [];
      const normalized = sql.replace(/\s+/g, " ").trim();

      return {
        bind(...values: unknown[]) {
          bound = values;
          return this;
        },
        async first<T>() {
          if (
            /^SELECT COUNT\(\*\) AS n FROM event_registrations WHERE event_id = \? AND status = 'registered'$/i.test(
              normalized,
            )
          ) {
            const eventId = String(bound[0]);
            let n = 0;
            for (const r of registrations.values()) {
              if (r.event_id === eventId && r.status === "registered") n += 1;
            }
            return { n } as T;
          }
          if (/^SELECT \* FROM events WHERE id = \?$/i.test(normalized)) {
            const row = events.get(String(bound[0]));
            return row ? ({ ...row } as T) : null;
          }
          if (/^SELECT \* FROM events WHERE slug = \?$/i.test(normalized)) {
            for (const row of events.values()) {
              if (row.slug === String(bound[0])) return { ...row } as T;
            }
            return null;
          }
          if (/^SELECT \* FROM event_registrations WHERE id = \?$/i.test(normalized)) {
            const row = registrations.get(String(bound[0]));
            return row ? ({ ...row } as T) : null;
          }
          if (
            /^SELECT id FROM event_registrations WHERE event_id = \? AND user_id = \? AND status = 'registered'$/i.test(
              normalized,
            )
          ) {
            for (const r of registrations.values()) {
              if (
                r.event_id === String(bound[0]) &&
                r.user_id === String(bound[1]) &&
                r.status === "registered"
              ) {
                return { id: r.id } as T;
              }
            }
            return null;
          }
          if (
            /^SELECT \* FROM event_registrations WHERE event_id = \? AND user_id = \? AND status = 'cancelled' ORDER BY updated_at DESC LIMIT 1$/i.test(
              normalized,
            )
          ) {
            const matches = [...registrations.values()]
              .filter(
                (r) =>
                  r.event_id === String(bound[0]) &&
                  r.user_id === String(bound[1]) &&
                  r.status === "cancelled",
              )
              .sort((a, b) => b.updated_at - a.updated_at);
            return matches[0] ? ({ ...matches[0] } as T) : null;
          }
          throw new Error(`D1 double: unhandled first() SQL: ${normalized}`);
        },
        async all<T>() {
          if (
            /^SELECT \* FROM events(?: WHERE .+)? ORDER BY starts_at ASC LIMIT \?$/i.test(
              normalized,
            )
          ) {
            const limit = Number(bound[bound.length - 1]);
            let rows = [...events.values()];
            let idx = 0;
            const where = normalized.match(/WHERE (.+) ORDER BY/i)?.[1] ?? "";
            if (where.includes("status = 'published'")) {
              rows = rows.filter((r) => r.status === "published");
            }
            if (where.includes("created_by = ?")) {
              const createdBy = String(bound[idx++]);
              rows = rows.filter((r) => r.created_by === createdBy);
            }
            if (where.includes("ends_at > ?")) {
              const now = Number(bound[idx++]);
              rows = rows.filter((r) => r.ends_at > now);
            }
            rows.sort((a, b) => a.starts_at - b.starts_at);
            return { results: rows.slice(0, limit).map((r) => ({ ...r })) as T[] };
          }
          if (
            /^SELECT \* FROM event_registrations WHERE user_id = \? ORDER BY created_at DESC$/i.test(
              normalized,
            )
          ) {
            const rows = [...registrations.values()]
              .filter((r) => r.user_id === String(bound[0]))
              .sort((a, b) => b.created_at - a.created_at);
            return { results: rows.map((r) => ({ ...r })) as T[] };
          }
          if (
            /^SELECT \* FROM event_registrations WHERE event_id = \? ORDER BY created_at ASC$/i.test(
              normalized,
            )
          ) {
            const rows = [...registrations.values()]
              .filter((r) => r.event_id === String(bound[0]))
              .sort((a, b) => a.created_at - b.created_at);
            return { results: rows.map((r) => ({ ...r })) as T[] };
          }
          throw new Error(`D1 double: unhandled all() SQL: ${normalized}`);
        },
        async run() {
          if (/^CREATE /i.test(normalized)) return { meta: { changes: 0 } };

          if (/^INSERT INTO events \(/i.test(normalized)) {
            const [
              id,
              slug,
              title,
              description,
              starts_at,
              ends_at,
              timezone,
              venue_name,
              venue_address,
              online_url,
              capacity,
              registration_opens_at,
              registration_closes_at,
              status,
              created_by,
              created_at,
              updated_at,
            ] = bound as [
              string,
              string,
              string,
              string,
              number,
              number,
              string,
              string | null,
              string | null,
              string | null,
              number,
              number | null,
              number | null,
              EventRow["status"],
              string,
              number,
              number,
            ];
            for (const existing of events.values()) {
              if (existing.slug === slug) throw new Error("UNIQUE constraint failed: events.slug");
            }
            events.set(id, {
              id,
              slug,
              title,
              description,
              starts_at,
              ends_at,
              timezone,
              venue_name,
              venue_address,
              online_url,
              capacity,
              registration_opens_at,
              registration_closes_at,
              status,
              created_by,
              created_at,
              updated_at,
            });
            return { meta: { changes: 1 } };
          }

          if (/^UPDATE events SET /i.test(normalized)) {
            const id = String(bound[bound.length - 1]);
            const row = events.get(id);
            if (!row) return { meta: { changes: 0 } };
            const [
              title,
              slug,
              description,
              starts_at,
              ends_at,
              timezone,
              venue_name,
              venue_address,
              online_url,
              capacity,
              registration_opens_at,
              registration_closes_at,
              status,
              updated_at,
            ] = bound as [
              string,
              string,
              string,
              number,
              number,
              string,
              string | null,
              string | null,
              string | null,
              number,
              number | null,
              number | null,
              EventRow["status"],
              number,
            ];
            for (const existing of events.values()) {
              if (existing.id !== id && existing.slug === slug) {
                throw new Error("UNIQUE constraint failed: events.slug");
              }
            }
            events.set(id, {
              ...row,
              title,
              slug,
              description,
              starts_at,
              ends_at,
              timezone,
              venue_name,
              venue_address,
              online_url,
              capacity,
              registration_opens_at,
              registration_closes_at,
              status,
              updated_at,
            });
            return { meta: { changes: 1 } };
          }

          if (/^INSERT INTO event_registrations \(/i.test(normalized)) {
            // The conditional insert: evaluate the WHERE clause in JS.
            const [
              id,
              eventId,
              userId,
              reference,
              createdAt,
              updatedAt,
              condEventId,
              nowA,
              nowB,
              nowC,
              dupEventId,
              dupUserId,
              countEventId,
              capEventId,
            ] = bound as [
              string,
              string,
              string,
              string,
              number,
              number,
              string,
              number,
              number,
              number,
              string,
              string,
              string,
              string,
            ];
            const event = events.get(condEventId);
            const windowOpen =
              !!event &&
              event.status === "published" &&
              (event.registration_opens_at === null || nowA >= event.registration_opens_at) &&
              (event.registration_closes_at === null || nowB <= event.registration_closes_at) &&
              nowC <= event.ends_at;
            const duplicate = [...registrations.values()].some(
              (r) =>
                r.event_id === dupEventId && r.user_id === dupUserId && r.status === "registered",
            );
            let count = 0;
            for (const r of registrations.values()) {
              if (r.event_id === countEventId && r.status === "registered") count += 1;
            }
            const capacity = events.get(capEventId)?.capacity ?? 0;
            if (!windowOpen || duplicate || count >= capacity) {
              return { meta: { changes: 0 } };
            }
            for (const r of registrations.values()) {
              if (r.reference === reference) throw new Error("UNIQUE constraint failed: reference");
            }
            registrations.set(id, {
              id,
              event_id: eventId,
              user_id: userId,
              reference,
              status: "registered",
              created_at: createdAt,
              updated_at: updatedAt,
              cancelled_at: null,
            });
            return { meta: { changes: 1 } };
          }

          if (/^UPDATE event_registrations SET status = 'cancelled'/i.test(normalized)) {
            const [cancelledAt, updatedAt, eventId, userId] = bound as [
              number,
              number,
              string,
              string,
            ];
            let changed = 0;
            for (const r of registrations.values()) {
              if (r.event_id === eventId && r.user_id === userId && r.status === "registered") {
                r.status = "cancelled";
                r.cancelled_at = cancelledAt;
                r.updated_at = updatedAt;
                changed += 1;
              }
            }
            return { meta: { changes: changed } };
          }

          throw new Error(`D1 double: unhandled run() SQL: ${normalized}`);
        },
      };
    },
    async batch(statements) {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
  };

  return { db, events, registrations };
}

const future = Date.now() + 7 * 24 * 60 * 60 * 1000;
const later = future + 2 * 60 * 60 * 1000;

function eventInput(overrides: Record<string, unknown> = {}) {
  return {
    slug: "lagos-listening-room",
    title: "Lagos Listening Room",
    description: "An intimate listening session.",
    starts_at: future,
    ends_at: later,
    timezone: "Africa/Lagos",
    venue_name: "Ikoyi Studio",
    venue_address: null,
    online_url: null,
    capacity: 2,
    registration_opens_at: null,
    registration_closes_at: null,
    status: "published" as const,
    ...overrides,
  };
}

test("D1 event store: create, list, get, update and slug uniqueness", async () => {
  const { db } = makeD1Double();
  const store = createD1EventStore(async () => db);

  const created = await store.createEvent(eventInput(), "owner-1");
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.event.registeredCount, 0);
  assert.equal(created.event.remaining, 2);

  const dupe = await store.createEvent(eventInput(), "owner-1");
  assert.equal(dupe.ok, false);
  if (!dupe.ok) assert.equal(dupe.reason, "slug-taken");

  const listed = await store.listEvents();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].slug, "lagos-listening-room");

  const bySlug = await store.getEventBySlug("lagos-listening-room");
  assert.ok(bySlug);
  assert.equal(bySlug.id, created.event.id);

  const forbidden = await store.updateEvent(
    created.event.id,
    { title: "Hijacked" },
    { id: "someone-else", role: "artist" },
  );
  assert.equal(forbidden.ok, false);
  if (!forbidden.ok) assert.equal(forbidden.reason, "forbidden");

  const updated = await store.updateEvent(
    created.event.id,
    { title: "Lagos Listening Room II" },
    { id: "owner-1", role: "artist" },
  );
  assert.equal(updated.ok, true);
  if (updated.ok) assert.equal(updated.event.title, "Lagos Listening Room II");

  const adminUpdate = await store.updateEvent(
    created.event.id,
    { capacity: 5 },
    { id: "admin-1", role: "admin" },
  );
  assert.equal(adminUpdate.ok, true);
  if (adminUpdate.ok) assert.equal(adminUpdate.event.capacity, 5);
});

test("D1 event store: registration enforces capacity, duplicates and window atomically", async () => {
  const { db } = makeD1Double();
  const store = createD1EventStore(async () => db);
  const created = await store.createEvent(eventInput({ capacity: 2 }), "owner-1");
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const eventId = created.event.id;

  const first = await store.registerForEvent(eventId, "user-1");
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.equal(first.registeredCount, 1);
    assert.equal(first.remaining, 1);
    assert.match(first.registration.reference, /^RADAR-[0-9A-F]{12}$/);
  }

  const duplicate = await store.registerForEvent(eventId, "user-1");
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.reason, "already-registered");

  const second = await store.registerForEvent(eventId, "user-2");
  assert.equal(second.ok, true);
  if (second.ok) assert.equal(second.registeredCount, 2);

  const full = await store.registerForEvent(eventId, "user-3");
  assert.equal(full.ok, false);
  if (!full.ok) assert.equal(full.reason, "capacity-full");

  // Cancelling frees a seat and the count is authoritative.
  const cancelled = await store.cancelRegistration(eventId, "user-2");
  assert.equal(cancelled.ok, true);
  if (cancelled.ok) {
    assert.equal(cancelled.registeredCount, 1);
    assert.equal(cancelled.remaining, 1);
  }
  const reRegistered = await store.registerForEvent(eventId, "user-3");
  assert.equal(reRegistered.ok, true);

  // Capacity cannot be lowered below the active count.
  const shrink = await store.updateEvent(
    eventId,
    { capacity: 1 },
    { id: "owner-1", role: "artist" },
  );
  assert.equal(shrink.ok, false);
  if (!shrink.ok) assert.equal(shrink.reason, "invalid-input");

  const after = await store.getEventById(eventId);
  assert.ok(after);
  assert.equal(after.registeredCount, 2);
  assert.equal(after.remaining, 0);
});

test("D1 event store: draft and closed-window events refuse registration", async () => {
  const { db } = makeD1Double();
  const store = createD1EventStore(async () => db);

  const draft = await store.createEvent(
    eventInput({ slug: "draft-event", status: "draft" }),
    "owner-1",
  );
  assert.equal(draft.ok, true);
  if (!draft.ok) return;
  const draftReg = await store.registerForEvent(draft.event.id, "user-1");
  assert.equal(draftReg.ok, false);
  if (!draftReg.ok) assert.equal(draftReg.reason, "not-open");

  const closed = await store.createEvent(
    eventInput({
      slug: "closed-event",
      registration_closes_at: Date.now() - 1000,
    }),
    "owner-1",
  );
  assert.equal(closed.ok, true);
  if (!closed.ok) return;
  const closedReg = await store.registerForEvent(closed.event.id, "user-1");
  assert.equal(closedReg.ok, false);
  if (!closedReg.ok) assert.equal(closedReg.reason, "closed");

  const notYet = await store.createEvent(
    eventInput({
      slug: "not-yet-open",
      registration_opens_at: Date.now() + 60_000,
    }),
    "owner-1",
  );
  assert.equal(notYet.ok, true);
  if (!notYet.ok) return;
  const notYetReg = await store.registerForEvent(notYet.event.id, "user-1");
  assert.equal(notYetReg.ok, false);
  if (!notYetReg.ok) assert.equal(notYetReg.reason, "not-open");
});

test("D1 event store: concurrent registrations never oversell capacity", async () => {
  const { db } = makeD1Double();
  const store = createD1EventStore(async () => db);
  const created = await store.createEvent(
    eventInput({ slug: "race-event", capacity: 3 }),
    "owner-1",
  );
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) => store.registerForEvent(created.event.id, `racer-${i}`)),
  );
  const successes = results.filter((r) => r.ok);
  const failures = results.filter((r) => !r.ok);
  assert.equal(successes.length, 3, "exactly capacity registrations succeed");
  assert.equal(failures.length, 7);
  for (const failure of failures) {
    if (!failure.ok) assert.equal(failure.reason, "capacity-full");
  }
  const event = await store.getEventById(created.event.id);
  assert.ok(event);
  assert.equal(event.registeredCount, 3);
  assert.equal(event.remaining, 0);
});
