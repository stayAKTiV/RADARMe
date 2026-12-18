import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

import { readSession, SESSION_COOKIE } from "./session.server";
import {
  canManageEvent,
  canViewEvent,
  fail,
  validateEventInput,
  validateEventPatch,
  type Actor,
  type EventErrorCode,
  type PublicEvent,
  type PublicRegistration,
} from "./events.core";
import {
  cancelRegistration,
  createEvent,
  getEventById,
  getEventBySlug,
  listEvents,
  listRegistrationsForUser,
  registerForEvent,
  updateEvent,
} from "./events.server";
import { getRuntimeRateLimiter } from "./security/rateLimit.server";

/**
 * Event server functions.
 * =======================
 *
 * Every handler runs on the server. The actor is always derived from the
 * verified session cookie — never from request input — and the role is
 * re-read from the account row by `readSession`, so a revoked or demoted
 * account loses access on the next request.
 *
 * Errors are thrown as `Error` with the uniform message from
 * `EVENT_ERROR_MESSAGES`; the client never sees a stack or a database detail.
 */

async function currentActor(): Promise<Actor | null> {
  const token = getCookie(SESSION_COOKIE);
  const verified = await readSession(token);
  if (!verified) return null;
  return { id: verified.user.id, role: verified.user.role };
}

async function requireActor(): Promise<Actor> {
  const actor = await currentActor();
  if (!actor) throw new Error(fail("unauthenticated").message);
  return actor;
}

const eventRateLimiter = getRuntimeRateLimiter();

function throwFailure(reason: EventErrorCode, message?: string): never {
  throw new Error(message ?? fail(reason).message);
}

export const listEventsServer = createServerFn({ method: "GET" })
  .validator((data: unknown) => {
    const raw = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
    return {
      upcomingOnly: raw.upcomingOnly === true,
      limit: typeof raw.limit === "number" ? raw.limit : undefined,
    };
  })
  .handler(async ({ data }): Promise<PublicEvent[]> => {
    // Public discovery: published events only. Drafts are never listed here.
    return listEvents({ upcomingOnly: data.upcomingOnly, limit: data.limit });
  });

export const getEventServer = createServerFn({ method: "GET" })
  .validator((data: unknown) => {
    const raw = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    const slug = typeof raw.slug === "string" ? raw.slug.trim() : "";
    if (!id && !slug) throw new Error("An event id or slug is required.");
    return { id, slug };
  })
  .handler(async ({ data }): Promise<PublicEvent> => {
    const event = data.id ? await getEventById(data.id) : await getEventBySlug(data.slug);
    if (!event) throwFailure("not-found");
    const actor = await currentActor();
    if (!canViewEvent(actor, { status: event.status, created_by: event.createdBy })) {
      // Do not reveal that a draft exists to anyone but its owner/admin.
      throwFailure("not-found");
    }
    return event;
  });

export const createEventServer = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const result = validateEventInput(data);
    if (!result.ok) throw new Error(result.message);
    return result.value;
  })
  .handler(async ({ data }): Promise<PublicEvent> => {
    const actor = await requireActor();
    const result = await createEvent(data, actor.id);
    if (!result.ok) throwFailure(result.reason, result.message);
    return result.event;
  });

export const updateEventServer = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const raw = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) throw new Error("An event id is required.");
    const patch = validateEventPatch(raw.patch);
    if (!patch.ok) throw new Error(patch.message);
    return { id, patch: patch.value };
  })
  .handler(async ({ data }): Promise<PublicEvent> => {
    const actor = await requireActor();
    const existing = await getEventById(data.id);
    if (!existing) throwFailure("not-found");
    if (!canManageEvent(actor, { created_by: existing.createdBy })) {
      throwFailure("forbidden");
    }
    const result = await updateEvent(data.id, data.patch, actor);
    if (!result.ok) throwFailure(result.reason, result.message);
    return result.event;
  });

export const registerForEventServer = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const raw = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
    const eventId = typeof raw.eventId === "string" ? raw.eventId.trim() : "";
    if (!eventId) throw new Error("An event id is required.");
    return { eventId };
  })
  .handler(async ({ data }): Promise<PublicRegistration> => {
    const actor = await requireActor();
    const decision = await eventRateLimiter.check(`event-registration:${actor.id}`, 20, 15 * 60);
    if (!decision.allowed)
      throw new Error("Too many registration attempts. Please try again later.");
    const result = await registerForEvent(data.eventId, actor.id);
    if (!result.ok) throwFailure(result.reason, result.message);
    return result.registration;
  });

export const cancelRegistrationServer = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const raw = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
    const eventId = typeof raw.eventId === "string" ? raw.eventId.trim() : "";
    if (!eventId) throw new Error("An event id is required.");
    return { eventId };
  })
  .handler(async ({ data }): Promise<PublicRegistration> => {
    const actor = await requireActor();
    const result = await cancelRegistration(data.eventId, actor.id);
    if (!result.ok) throwFailure(result.reason, result.message);
    return result.registration;
  });

export const listMyRegistrationsServer = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicRegistration[]> => {
    const actor = await requireActor();
    return listRegistrationsForUser(actor.id);
  },
);
