/**
 * Event store — durable file-backed Node store.
 * ============================================
 *
 * Local/development and contract-test driver. Mirrors the D1 and Supabase
 * semantics: the registration decision (window, duplicate, capacity, insert)
 * runs synchronously against the freshly loaded state and is written through
 * atomically (temp file + fsync + rename), so within one process it cannot
 * interleave. Cross-process concurrency is last-write-wins, the same accepted
 * limitation as the user store; production horizontal scale requires D1 or
 * Postgres.
 *
 * Backing file: `events.json` beside the user store file (`RADARME_DB_PATH`
 * directory, `RADARME_DATA_DIR`, or `<cwd>/.data`).
 */

import {
  fail,
  newRegistrationReference,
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

import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

type PersistedState = {
  events: EventRow[];
  registrations: Array<{
    id: string;
    event_id: string;
    user_id: string;
    reference: string;
    status: "registered" | "cancelled";
    created_at: number;
    updated_at: number;
    cancelled_at: number | null;
  }>;
};

function eventsFilePath(): string {
  const fromEnv = process.env.RADARME_DB_PATH?.trim();
  if (fromEnv) return resolve(join(dirname(resolve(fromEnv)), "events.json"));
  const dir = process.env.RADARME_DATA_DIR?.trim() || join(process.cwd(), ".data");
  return resolve(join(dir, "events.json"));
}

let loadedPath: string | null = null;
let lastSeenMtimeMs = 0;
let lastSeenSize = 0;
let events = new Map<string, EventRow>();
let registrations = new Map<string, PersistedState["registrations"][number]>();

function clearState(): void {
  events = new Map();
  registrations = new Map();
}

function noteFileState(path: string): void {
  try {
    const stats = statSync(path);
    lastSeenMtimeMs = stats.mtimeMs;
    lastSeenSize = stats.size;
  } catch {
    lastSeenMtimeMs = 0;
    lastSeenSize = 0;
  }
}

function readState(path: string): void {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    noteFileState(path);
    return;
  }
  noteFileState(path);
  if (!raw.trim()) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    try {
      renameSync(path, `${path}.corrupt-${Date.now()}`);
    } catch {
      /* ignore */
    }
    return;
  }
  if (typeof parsed !== "object" || parsed === null) return;
  const state = parsed as Partial<PersistedState>;
  for (const event of state.events ?? []) {
    if (event && typeof event.id === "string") events.set(event.id, event);
  }
  for (const registration of state.registrations ?? []) {
    if (registration && typeof registration.id === "string") {
      registrations.set(registration.id, registration);
    }
  }
}

function loadIfStale(): void {
  const path = eventsFilePath();
  if (loadedPath !== path) {
    loadedPath = path;
    clearState();
    readState(path);
    return;
  }
  try {
    const stats = statSync(path);
    if (stats.mtimeMs === lastSeenMtimeMs && stats.size === lastSeenSize) return;
    clearState();
    readState(path);
  } catch {
    if (events.size > 0 || registrations.size > 0) {
      clearState();
      noteFileState(path);
    }
  }
}

function persist(): void {
  const path = eventsFilePath();
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  const payload = JSON.stringify(
    { events: [...events.values()], registrations: [...registrations.values()] },
    null,
    2,
  );
  const fd = openSync(tmp, "w", 0o600);
  try {
    writeFileSync(fd, payload, "utf8");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
  noteFileState(path);
}

export function closeEventDb(): void {
  clearState();
  loadedPath = null;
  lastSeenMtimeMs = 0;
  lastSeenSize = 0;
}

export function eventsFileExistsForTest(): boolean {
  return existsSync(eventsFilePath());
}

function countFor(eventId: string): number {
  let count = 0;
  for (const registration of registrations.values()) {
    if (registration.event_id === eventId && registration.status === "registered") count += 1;
  }
  return count;
}

function toPublic(row: EventRow): PublicEvent {
  return toPublicEvent(row, countFor(row.id));
}

export function createNodeEventStore(): EventStore {
  loadIfStale();

  return {
    async listEvents(options: ListEventsOptions = {}): Promise<PublicEvent[]> {
      loadIfStale();
      const now = options.now ?? Date.now();
      const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
      return [...events.values()]
        .filter((event) => options.includeUnpublished || event.status === "published")
        .filter((event) => !options.createdBy || event.created_by === options.createdBy)
        .filter((event) => !options.upcomingOnly || event.ends_at > now)
        .sort((a, b) => a.starts_at - b.starts_at)
        .slice(0, limit)
        .map(toPublic);
    },

    async getEventById(id: string): Promise<PublicEvent | null> {
      loadIfStale();
      const row = events.get(id);
      return row ? toPublic(row) : null;
    },

    async getEventBySlug(slug: string): Promise<PublicEvent | null> {
      loadIfStale();
      for (const row of events.values()) {
        if (row.slug === slug) return toPublic(row);
      }
      return null;
    },

    async createEvent(input: ValidatedEvent, createdBy: string): Promise<CreateEventResult> {
      loadIfStale();
      for (const row of events.values()) {
        if (row.slug === input.slug) return fail("slug-taken");
      }
      const now = Date.now();
      const row: EventRow = {
        id: crypto.randomUUID(),
        slug: input.slug,
        title: input.title,
        description: input.description,
        starts_at: input.starts_at,
        ends_at: input.ends_at,
        timezone: input.timezone,
        venue_name: input.venue_name,
        venue_address: input.venue_address,
        online_url: input.online_url,
        capacity: input.capacity,
        registration_opens_at: input.registration_opens_at,
        registration_closes_at: input.registration_closes_at,
        status: input.status,
        created_by: createdBy,
        created_at: now,
        updated_at: now,
      };
      events.set(row.id, row);
      try {
        persist();
      } catch (cause) {
        events.delete(row.id);
        throw cause;
      }
      return { ok: true, event: toPublic(row) };
    },

    async updateEvent(
      id: string,
      patch: Partial<ValidatedEvent>,
      actor: Actor,
    ): Promise<UpdateEventResult> {
      loadIfStale();
      const row = events.get(id);
      if (!row) return fail("not-found");
      if (actor.role !== "admin" && row.created_by !== actor.id) return fail("forbidden");

      const count = countFor(id);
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
      if (next.slug !== row.slug) {
        for (const other of events.values()) {
          if (other.id !== id && other.slug === next.slug) return fail("slug-taken");
        }
      }

      events.set(id, next);
      try {
        persist();
      } catch (cause) {
        events.set(id, row);
        throw cause;
      }
      return { ok: true, event: toPublic(next) };
    },

    async registerForEvent(
      eventId: string,
      userId: string,
      now = Date.now(),
    ): Promise<RegisterResult> {
      loadIfStale();
      const event = events.get(eventId);
      if (!event) return fail("not-found");
      if (event.status !== "published") return fail("not-open");
      if (event.registration_opens_at !== null && now < event.registration_opens_at) {
        return fail("not-open");
      }
      if (event.registration_closes_at !== null && now > event.registration_closes_at) {
        return fail("closed");
      }
      if (now > event.ends_at) return fail("closed");

      for (const registration of registrations.values()) {
        if (
          registration.event_id === eventId &&
          registration.user_id === userId &&
          registration.status === "registered"
        ) {
          return fail("already-registered");
        }
      }

      const count = countFor(eventId);
      if (count >= event.capacity) return fail("capacity-full");

      const registration = {
        id: crypto.randomUUID(),
        event_id: eventId,
        user_id: userId,
        reference: newRegistrationReference(),
        status: "registered" as const,
        created_at: now,
        updated_at: now,
        cancelled_at: null,
      };
      registrations.set(registration.id, registration);
      try {
        persist();
      } catch (cause) {
        registrations.delete(registration.id);
        throw cause;
      }
      const committed = countFor(eventId);
      return {
        ok: true,
        registration: toPublicRegistration(registration),
        registeredCount: committed,
        capacity: event.capacity,
        remaining: Math.max(event.capacity - committed, 0),
      };
    },

    async cancelRegistration(
      eventId: string,
      userId: string,
      now = Date.now(),
    ): Promise<CancelRegistrationResult> {
      loadIfStale();
      const event = events.get(eventId);
      if (!event) return fail("not-found");
      let target: PersistedState["registrations"][number] | undefined;
      for (const registration of registrations.values()) {
        if (
          registration.event_id === eventId &&
          registration.user_id === userId &&
          registration.status === "registered"
        ) {
          target = registration;
          break;
        }
      }
      if (!target) return fail("not-registered");
      const snapshot = { ...target };
      target.status = "cancelled";
      target.cancelled_at = now;
      target.updated_at = now;
      try {
        persist();
      } catch (cause) {
        Object.assign(target, snapshot);
        throw cause;
      }
      const committed = countFor(eventId);
      return {
        ok: true,
        registration: toPublicRegistration(target),
        registeredCount: committed,
        capacity: event.capacity,
        remaining: Math.max(event.capacity - committed, 0),
      };
    },

    async listRegistrationsForUser(userId: string): Promise<PublicRegistration[]> {
      loadIfStale();
      return [...registrations.values()]
        .filter((registration) => registration.user_id === userId)
        .sort((a, b) => b.created_at - a.created_at)
        .map(toPublicRegistration);
    },

    async listRegistrationsForEvent(eventId: string): Promise<PublicRegistration[]> {
      loadIfStale();
      return [...registrations.values()]
        .filter((registration) => registration.event_id === eventId)
        .sort((a, b) => a.created_at - b.created_at)
        .map(toPublicRegistration);
    },
  };
}
