/**
 * Event store — durable Node store tests.
 * ======================================
 *
 * Same scenarios as the D1 contract, against the file-backed store: duplicate
 * registration, capacity race, cancel freeing a seat, ownership/admin
 * permissions, and restart survival.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "radarme-events-"));
process.env.RADARME_DB_PATH = join(dir, "users.json");

const { createNodeEventStore, closeEventDb } = await import("./events.store.node");

test.after(() => {
  closeEventDb();
  rmSync(dir, { recursive: true, force: true });
});

const future = Date.now() + 7 * 24 * 60 * 60 * 1000;
const later = future + 2 * 60 * 60 * 1000;

function eventInput(overrides: Record<string, unknown> = {}) {
  return {
    slug: "node-listening-room",
    title: "Node Listening Room",
    description: "",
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

test("node event store: duplicate registration, capacity and cancel", async () => {
  const store = createNodeEventStore();
  const created = await store.createEvent(eventInput(), "owner-1");
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const eventId = created.event.id;

  const first = await store.registerForEvent(eventId, "user-1");
  assert.equal(first.ok, true);
  if (first.ok) assert.equal(first.registeredCount, 1);

  const duplicate = await store.registerForEvent(eventId, "user-1");
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.reason, "already-registered");

  const second = await store.registerForEvent(eventId, "user-2");
  assert.equal(second.ok, true);

  const full = await store.registerForEvent(eventId, "user-3");
  assert.equal(full.ok, false);
  if (!full.ok) assert.equal(full.reason, "capacity-full");

  const cancelled = await store.cancelRegistration(eventId, "user-2");
  assert.equal(cancelled.ok, true);
  if (cancelled.ok) {
    assert.equal(cancelled.registeredCount, 1);
    assert.equal(cancelled.remaining, 1);
  }

  const reRegistered = await store.registerForEvent(eventId, "user-3");
  assert.equal(reRegistered.ok, true);

  const after = await store.getEventById(eventId);
  assert.ok(after);
  assert.equal(after.registeredCount, 2);
  assert.equal(after.remaining, 0);
});

test("node event store: concurrent registrations never oversell capacity", async () => {
  const store = createNodeEventStore();
  const created = await store.createEvent(
    eventInput({ slug: "node-race-event", capacity: 3 }),
    "owner-1",
  );
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) => store.registerForEvent(created.event.id, `racer-${i}`)),
  );
  assert.equal(results.filter((r) => r.ok).length, 3);
  const event = await store.getEventById(created.event.id);
  assert.ok(event);
  assert.equal(event.registeredCount, 3);
});

test("node event store: ownership and admin permissions", async () => {
  const store = createNodeEventStore();
  const created = await store.createEvent(eventInput({ slug: "node-perm-event" }), "owner-1");
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const forbidden = await store.updateEvent(
    created.event.id,
    { title: "Hijacked" },
    { id: "other", role: "artist" },
  );
  assert.equal(forbidden.ok, false);
  if (!forbidden.ok) assert.equal(forbidden.reason, "forbidden");

  const owner = await store.updateEvent(
    created.event.id,
    { title: "Owner Edit" },
    { id: "owner-1", role: "artist" },
  );
  assert.equal(owner.ok, true);

  const admin = await store.updateEvent(
    created.event.id,
    { capacity: 9 },
    { id: "admin-1", role: "admin" },
  );
  assert.equal(admin.ok, true);
  if (admin.ok) assert.equal(admin.event.capacity, 9);
});

test("node event store: events and registrations survive a restart", async () => {
  const store = createNodeEventStore();
  const created = await store.createEvent(eventInput({ slug: "node-durable-event" }), "owner-1");
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const registered = await store.registerForEvent(created.event.id, "durable-user");
  assert.equal(registered.ok, true);

  closeEventDb();

  const reopened = createNodeEventStore();
  const event = await reopened.getEventBySlug("node-durable-event");
  assert.ok(event);
  assert.equal(event.registeredCount, 1);
  const mine = await reopened.listRegistrationsForUser("durable-user");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].eventId, created.event.id);
});
