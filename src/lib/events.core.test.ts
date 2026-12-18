/**
 * Event domain — pure contract tests.
 * ==================================
 *
 * Validation, permission rules, registration window and the public projection.
 * No store, no environment.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  canManageEvent,
  canViewEvent,
  checkEventInvariants,
  isValidSlug,
  newEventRow,
  registrationWindow,
  slugify,
  toPublicEvent,
  validateEventInput,
  validateEventPatch,
  type EventRow,
} from "./events.core";

const now = Date.UTC(2026, 11, 17, 12, 0, 0);
const start = now + 24 * 60 * 60 * 1000;
const end = start + 2 * 60 * 60 * 1000;

function validInput(overrides: Record<string, unknown> = {}) {
  return {
    title: "Lagos Listening Room",
    description: "An intimate listening session.",
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
    timezone: "Africa/Lagos",
    venueName: "Ikoyi Studio",
    capacity: 40,
    status: "published",
    ...overrides,
  };
}

test("validateEventInput accepts a complete payload and derives a slug", () => {
  const result = validateEventInput(validInput(), { now });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.slug, "lagos-listening-room");
  assert.equal(result.value.starts_at, start);
  assert.equal(result.value.ends_at, end);
  assert.equal(result.value.capacity, 40);
});

test("validateEventInput rejects invalid fields with a field-specific message", () => {
  const cases: Array<[Record<string, unknown>, string]> = [
    [{ title: "x" }, "title"],
    [{ slug: "Bad Slug!" }, "slug"],
    [{ startsAt: "not-a-date" }, "startsAt"],
    [{ endsAt: new Date(start - 1000).toISOString() }, "endsAt"],
    [{ endsAt: new Date(now - 1000).toISOString() }, "endsAt"],
    [{ timezone: "" }, "timezone"],
    [{ capacity: 0 }, "capacity"],
    [{ capacity: 1.5 }, "capacity"],
    [{ capacity: "40" }, "capacity"],
    [{ venueName: null, onlineUrl: null }, "venueName"],
    [{ onlineUrl: "http://insecure.example" }, "onlineUrl"],
    [
      {
        registrationOpensAt: new Date(end).toISOString(),
        registrationClosesAt: new Date(start).toISOString(),
      },
      "registrationClosesAt",
    ],
    [{ status: "archived" }, "status"],
  ];
  for (const [override, field] of cases) {
    const result = validateEventInput(validInput(override), { now });
    assert.equal(result.ok, false, `expected rejection for ${JSON.stringify(override)}`);
    if (!result.ok) assert.equal(result.field, field);
  }
});

test("validateEventInput accepts an online-only event with an https link", () => {
  const result = validateEventInput(
    validInput({ venueName: null, onlineUrl: "https://radarme.example/live" }),
    { now },
  );
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.venue_name, null);
    assert.equal(result.value.online_url, "https://radarme.example/live");
  }
});

test("validateEventPatch returns only the supplied fields", () => {
  const result = validateEventPatch({ title: "New Title", capacity: 12 });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.value, { title: "New Title", capacity: 12 });

  const empty = validateEventPatch({});
  assert.equal(empty.ok, false);

  const bad = validateEventPatch({ capacity: -1 });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.field, "capacity");
});

test("slugify and isValidSlug normalise and bound slugs", () => {
  assert.equal(slugify("Café Nights — Lagos!"), "cafe-nights-lagos");
  assert.equal(isValidSlug("lagos-listening-room"), true);
  assert.equal(isValidSlug("ab"), false);
  assert.equal(isValidSlug("Bad-Slug"), false);
  assert.equal(isValidSlug("double--hyphen"), false);
});

test("permissions: owner and admin manage; others are refused", () => {
  const event = { created_by: "owner-1" };
  assert.equal(canManageEvent({ id: "owner-1", role: "artist" }, event), true);
  assert.equal(canManageEvent({ id: "admin-1", role: "admin" }, event), true);
  assert.equal(canManageEvent({ id: "other", role: "artist" }, event), false);
  assert.equal(canManageEvent(null, event), false);
  assert.equal(canManageEvent({ id: "admin-1", role: "admin" }, { created_by: null }), true);
});

test("visibility: published is public; drafts only for owner/admin", () => {
  const draft = { status: "draft" as const, created_by: "owner-1" };
  assert.equal(canViewEvent(null, draft), false);
  assert.equal(canViewEvent({ id: "other", role: "artist" }, draft), false);
  assert.equal(canViewEvent({ id: "owner-1", role: "artist" }, draft), true);
  assert.equal(canViewEvent({ id: "admin-1", role: "admin" }, draft), true);
  assert.equal(canViewEvent(null, { status: "published", created_by: "owner-1" }), true);
});

test("registrationWindow covers draft, before-open, open, closed and ended", () => {
  const base = {
    status: "published" as const,
    registration_opens_at: now + 1000,
    registration_closes_at: now + 5000,
    ends_at: now + 10_000,
  };
  assert.equal(registrationWindow({ ...base, status: "draft" }, now), "not-open");
  assert.equal(registrationWindow(base, now), "not-open");
  assert.equal(registrationWindow(base, now + 2000), "open");
  assert.equal(registrationWindow(base, now + 6000), "closed");
  assert.equal(
    registrationWindow({ ...base, registration_closes_at: null }, now + 20_000),
    "closed",
  );
});

test("checkEventInvariants rejects capacity below the active count", () => {
  const row: EventRow = newEventRow(
    {
      slug: "invariant-event",
      title: "Invariant Event",
      description: "",
      starts_at: start,
      ends_at: end,
      timezone: "UTC",
      venue_name: "Venue",
      venue_address: null,
      online_url: null,
      capacity: 5,
      registration_opens_at: null,
      registration_closes_at: null,
      status: "published",
    },
    "owner-1",
    now,
  );
  assert.equal(checkEventInvariants(row, 5).ok, true);
  const tooSmall = checkEventInvariants({ ...row, capacity: 2 }, 5);
  assert.equal(tooSmall.ok, false);
  if (!tooSmall.ok) assert.equal(tooSmall.field, "capacity");
});

test("toPublicEvent computes remaining from the authoritative count", () => {
  const row: EventRow = newEventRow(
    {
      slug: "count-event",
      title: "Count Event",
      description: "",
      starts_at: start,
      ends_at: end,
      timezone: "UTC",
      venue_name: "Venue",
      venue_address: null,
      online_url: null,
      capacity: 3,
      registration_opens_at: null,
      registration_closes_at: null,
      status: "published",
    },
    "owner-1",
    now,
  );
  const pub = toPublicEvent(row, 2);
  assert.equal(pub.registeredCount, 2);
  assert.equal(pub.remaining, 1);
  assert.equal(toPublicEvent(row, 9).remaining, 0, "remaining never goes negative");
});
