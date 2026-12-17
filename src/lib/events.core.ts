/**
 * Event domain — pure, shared by every store.
 * ==========================================
 *
 * Driver-free: no D1, no Postgres, no filesystem. Validation, row shapes,
 * permission rules and error codes live here so the D1, Supabase and Node
 * stores cannot drift apart.
 *
 * The transactional guarantee (capacity + duplicate + insert in one atomic
 * step) is a store responsibility; this module only defines the contract and
 * the pure decisions that surround it.
 */

export type EventStatus = "draft" | "published" | "cancelled" | "completed";

export const EVENT_STATUSES: readonly EventStatus[] = [
  "draft",
  "published",
  "cancelled",
  "completed",
];

/** A stored event row. Timestamps are milliseconds since epoch. */
export type EventRow = {
  id: string;
  slug: string;
  title: string;
  description: string;
  starts_at: number;
  ends_at: number;
  timezone: string;
  venue_name: string | null;
  venue_address: string | null;
  online_url: string | null;
  capacity: number;
  registration_opens_at: number | null;
  registration_closes_at: number | null;
  status: EventStatus;
  created_by: string | null;
  created_at: number;
  updated_at: number;
};

/** An event as the server returns it, with authoritative registration counts. */
export type PublicEvent = {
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
  status: EventStatus;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
  /** Count of active (`registered`) rows, computed by the store. */
  registeredCount: number;
  /** `max(capacity - registeredCount, 0)`. */
  remaining: number;
};

export type RegistrationRow = {
  id: string;
  event_id: string;
  user_id: string;
  reference: string;
  status: "registered" | "cancelled";
  created_at: number;
  updated_at: number;
  cancelled_at: number | null;
};

export type PublicRegistration = {
  id: string;
  eventId: string;
  userId: string;
  reference: string;
  status: "registered" | "cancelled";
  createdAt: number;
  cancelledAt: number | null;
};

/** Uniform error vocabulary shared by every store and server handler. */
export type EventErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "not-found"
  | "invalid-input"
  | "slug-taken"
  | "not-open"
  | "closed"
  | "capacity-full"
  | "already-registered"
  | "not-registered"
  | "conflict";

export type EventFailure = { ok: false; reason: EventErrorCode; message: string };

export type EventResult<T> = ({ ok: true } & T) | EventFailure;

export const EVENT_ERROR_MESSAGES: Record<EventErrorCode, string> = {
  unauthenticated: "You need to sign in to do that.",
  forbidden: "You do not have permission to do that.",
  "not-found": "That event could not be found.",
  "invalid-input": "Some of the event details are not valid.",
  "slug-taken": "An event with that slug already exists.",
  "not-open": "Registration for this event is not open yet.",
  closed: "Registration for this event has closed.",
  "capacity-full": "This event is full.",
  "already-registered": "You are already registered for this event.",
  "not-registered": "You are not registered for this event.",
  conflict: "That change conflicts with the current state of the event.",
};

export function fail(reason: EventErrorCode, message?: string): EventFailure {
  return { ok: false, reason, message: message ?? EVENT_ERROR_MESSAGES[reason] };
}

export function toPublicEvent(row: EventRow, registeredCount: number): PublicEvent {
  const count = Math.max(0, Math.trunc(registeredCount));
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    timezone: row.timezone,
    venueName: row.venue_name,
    venueAddress: row.venue_address,
    onlineUrl: row.online_url,
    capacity: row.capacity,
    registrationOpensAt: row.registration_opens_at,
    registrationClosesAt: row.registration_closes_at,
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    registeredCount: count,
    remaining: Math.max(row.capacity - count, 0),
  };
}

export function toPublicRegistration(row: RegistrationRow): PublicRegistration {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id,
    reference: row.reference,
    status: row.status,
    createdAt: row.created_at,
    cancelledAt: row.cancelled_at,
  };
}

/* -------------------------------------------------------------------------- */
/* Validation                                                                  */
/* -------------------------------------------------------------------------- */

export type EventInput = {
  slug?: string;
  title: string;
  description?: string;
  startsAt: string | number;
  endsAt: string | number;
  timezone: string;
  venueName?: string | null;
  venueAddress?: string | null;
  onlineUrl?: string | null;
  capacity: number;
  registrationOpensAt?: string | number | null;
  registrationClosesAt?: string | number | null;
  status?: EventStatus;
};

export type EventPatch = Partial<EventInput>;

export type ValidatedEvent = {
  slug: string;
  title: string;
  description: string;
  starts_at: number;
  ends_at: number;
  timezone: string;
  venue_name: string | null;
  venue_address: string | null;
  online_url: string | null;
  capacity: number;
  registration_opens_at: number | null;
  registration_closes_at: number | null;
  status: EventStatus;
};

export type ValidationResult<T> =
  { ok: true; value: T } | { ok: false; field: string; message: string };

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_TITLE = 120;
const MAX_DESCRIPTION = 4000;
const MAX_CAPACITY = 100_000;

function invalid<T>(field: string, message: string): ValidationResult<T> {
  return { ok: false, field, message };
}

/** Parse an ISO string or epoch-ms number into epoch ms. */
export function parseTimestamp(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export function isValidSlug(slug: string): boolean {
  return slug.length >= 3 && slug.length <= 80 && SLUG_RE.test(slug);
}

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Validate a complete event payload (create).
 *
 * `now` is injectable so tests can pin the clock; it is only used to reject
 * events that have already ended.
 */
export function validateEventInput(
  input: unknown,
  options: { now?: number } = {},
): ValidationResult<ValidatedEvent> {
  if (typeof input !== "object" || input === null) {
    return invalid("input", "Event details are required.");
  }
  const raw = input as Record<string, unknown>;

  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (title.length < 3 || title.length > MAX_TITLE) {
    return invalid("title", `Title must be 3–${MAX_TITLE} characters.`);
  }

  let slug: string;
  if (raw.slug === undefined || raw.slug === null || raw.slug === "") {
    slug = slugify(title);
  } else if (typeof raw.slug === "string") {
    slug = raw.slug.trim().toLowerCase();
  } else {
    return invalid("slug", "Slug must be text.");
  }
  if (!isValidSlug(slug)) {
    return invalid("slug", "Slug must be 3–80 lowercase letters, numbers or hyphens.");
  }

  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  if (description.length > MAX_DESCRIPTION) {
    return invalid("description", `Description must be at most ${MAX_DESCRIPTION} characters.`);
  }

  const startsAt = parseTimestamp(raw.startsAt);
  if (startsAt === null) return invalid("startsAt", "A valid start time is required.");
  const endsAt = parseTimestamp(raw.endsAt);
  if (endsAt === null) return invalid("endsAt", "A valid end time is required.");
  if (endsAt <= startsAt) return invalid("endsAt", "The event must end after it starts.");

  const now = options.now ?? Date.now();
  if (endsAt <= now) return invalid("endsAt", "The event must end in the future.");

  const timezone = typeof raw.timezone === "string" ? raw.timezone.trim() : "";
  if (timezone.length === 0 || timezone.length > 64) {
    return invalid("timezone", "A timezone is required.");
  }

  const venueName =
    typeof raw.venueName === "string" && raw.venueName.trim()
      ? raw.venueName.trim().slice(0, 160)
      : null;
  const venueAddress =
    typeof raw.venueAddress === "string" && raw.venueAddress.trim()
      ? raw.venueAddress.trim().slice(0, 240)
      : null;
  const onlineUrl =
    typeof raw.onlineUrl === "string" && raw.onlineUrl.trim() ? raw.onlineUrl.trim() : null;
  if (onlineUrl !== null && (onlineUrl.length > 500 || !isHttpsUrl(onlineUrl))) {
    return invalid("onlineUrl", "The online link must be an https URL.");
  }
  if (venueName === null && onlineUrl === null) {
    return invalid("venueName", "Provide a venue name or an online link.");
  }

  const capacity = raw.capacity;
  if (
    typeof capacity !== "number" ||
    !Number.isInteger(capacity) ||
    capacity < 1 ||
    capacity > MAX_CAPACITY
  ) {
    return invalid("capacity", `Capacity must be a whole number between 1 and ${MAX_CAPACITY}.`);
  }

  const registrationOpensAt =
    raw.registrationOpensAt === undefined || raw.registrationOpensAt === null
      ? null
      : parseTimestamp(raw.registrationOpensAt);
  if (
    raw.registrationOpensAt !== undefined &&
    raw.registrationOpensAt !== null &&
    registrationOpensAt === null
  ) {
    return invalid("registrationOpensAt", "The registration opening time is not valid.");
  }
  const registrationClosesAt =
    raw.registrationClosesAt === undefined || raw.registrationClosesAt === null
      ? null
      : parseTimestamp(raw.registrationClosesAt);
  if (
    raw.registrationClosesAt !== undefined &&
    raw.registrationClosesAt !== null &&
    registrationClosesAt === null
  ) {
    return invalid("registrationClosesAt", "The registration closing time is not valid.");
  }
  if (
    registrationOpensAt !== null &&
    registrationClosesAt !== null &&
    registrationClosesAt <= registrationOpensAt
  ) {
    return invalid("registrationClosesAt", "Registration must close after it opens.");
  }
  if (registrationClosesAt !== null && registrationClosesAt > endsAt) {
    return invalid("registrationClosesAt", "Registration cannot close after the event ends.");
  }

  const status = raw.status === undefined ? "draft" : raw.status;
  if (typeof status !== "string" || !EVENT_STATUSES.includes(status as EventStatus)) {
    return invalid("status", "Unknown event status.");
  }

  return {
    ok: true,
    value: {
      slug,
      title,
      description,
      starts_at: startsAt,
      ends_at: endsAt,
      timezone,
      venue_name: venueName,
      venue_address: venueAddress,
      online_url: onlineUrl,
      capacity,
      registration_opens_at: registrationOpensAt,
      registration_closes_at: registrationClosesAt,
      status: status as EventStatus,
    },
  };
}

/**
 * Validate a partial update. Only the fields present are returned; the store
 * merges them onto the current row and re-checks the cross-field invariants
 * (end > start, capacity >= registered count, location present).
 */
export function validateEventPatch(input: unknown): ValidationResult<Partial<ValidatedEvent>> {
  if (typeof input !== "object" || input === null) {
    return invalid("input", "Event details are required.");
  }
  const raw = input as Record<string, unknown>;
  const patch: Partial<ValidatedEvent> = {};

  if (raw.title !== undefined) {
    const title = typeof raw.title === "string" ? raw.title.trim() : "";
    if (title.length < 3 || title.length > MAX_TITLE) {
      return invalid("title", `Title must be 3–${MAX_TITLE} characters.`);
    }
    patch.title = title;
  }
  if (raw.slug !== undefined) {
    const slug = typeof raw.slug === "string" ? raw.slug.trim().toLowerCase() : "";
    if (!isValidSlug(slug)) {
      return invalid("slug", "Slug must be 3–80 lowercase letters, numbers or hyphens.");
    }
    patch.slug = slug;
  }
  if (raw.description !== undefined) {
    const description = typeof raw.description === "string" ? raw.description.trim() : "";
    if (description.length > MAX_DESCRIPTION) {
      return invalid("description", `Description must be at most ${MAX_DESCRIPTION} characters.`);
    }
    patch.description = description;
  }
  if (raw.startsAt !== undefined) {
    const startsAt = parseTimestamp(raw.startsAt);
    if (startsAt === null) return invalid("startsAt", "A valid start time is required.");
    patch.starts_at = startsAt;
  }
  if (raw.endsAt !== undefined) {
    const endsAt = parseTimestamp(raw.endsAt);
    if (endsAt === null) return invalid("endsAt", "A valid end time is required.");
    patch.ends_at = endsAt;
  }
  if (raw.timezone !== undefined) {
    const timezone = typeof raw.timezone === "string" ? raw.timezone.trim() : "";
    if (timezone.length === 0 || timezone.length > 64) {
      return invalid("timezone", "A timezone is required.");
    }
    patch.timezone = timezone;
  }
  if (raw.venueName !== undefined) {
    patch.venue_name =
      typeof raw.venueName === "string" && raw.venueName.trim()
        ? raw.venueName.trim().slice(0, 160)
        : null;
  }
  if (raw.venueAddress !== undefined) {
    patch.venue_address =
      typeof raw.venueAddress === "string" && raw.venueAddress.trim()
        ? raw.venueAddress.trim().slice(0, 240)
        : null;
  }
  if (raw.onlineUrl !== undefined) {
    const onlineUrl =
      typeof raw.onlineUrl === "string" && raw.onlineUrl.trim() ? raw.onlineUrl.trim() : null;
    if (onlineUrl !== null && (onlineUrl.length > 500 || !isHttpsUrl(onlineUrl))) {
      return invalid("onlineUrl", "The online link must be an https URL.");
    }
    patch.online_url = onlineUrl;
  }
  if (raw.capacity !== undefined) {
    const capacity = raw.capacity;
    if (
      typeof capacity !== "number" ||
      !Number.isInteger(capacity) ||
      capacity < 1 ||
      capacity > MAX_CAPACITY
    ) {
      return invalid("capacity", `Capacity must be a whole number between 1 and ${MAX_CAPACITY}.`);
    }
    patch.capacity = capacity;
  }
  if (raw.registrationOpensAt !== undefined) {
    if (raw.registrationOpensAt === null) patch.registration_opens_at = null;
    else {
      const parsed = parseTimestamp(raw.registrationOpensAt);
      if (parsed === null)
        return invalid("registrationOpensAt", "The registration opening time is not valid.");
      patch.registration_opens_at = parsed;
    }
  }
  if (raw.registrationClosesAt !== undefined) {
    if (raw.registrationClosesAt === null) patch.registration_closes_at = null;
    else {
      const parsed = parseTimestamp(raw.registrationClosesAt);
      if (parsed === null)
        return invalid("registrationClosesAt", "The registration closing time is not valid.");
      patch.registration_closes_at = parsed;
    }
  }
  if (raw.status !== undefined) {
    if (typeof raw.status !== "string" || !EVENT_STATUSES.includes(raw.status as EventStatus)) {
      return invalid("status", "Unknown event status.");
    }
    patch.status = raw.status as EventStatus;
  }

  if (Object.keys(patch).length === 0) {
    return invalid("input", "No event fields to update.");
  }
  return { ok: true, value: patch };
}

/** Cross-field invariants after merging a patch onto an existing row. */
export function checkEventInvariants(
  row: EventRow,
  registeredCount: number,
): ValidationResult<EventRow> {
  if (row.ends_at <= row.starts_at) {
    return invalid("endsAt", "The event must end after it starts.");
  }
  if (row.venue_name === null && row.online_url === null) {
    return invalid("venueName", "Provide a venue name or an online link.");
  }
  if (
    row.registration_opens_at !== null &&
    row.registration_closes_at !== null &&
    row.registration_closes_at <= row.registration_opens_at
  ) {
    return invalid("registrationClosesAt", "Registration must close after it opens.");
  }
  if (row.capacity < registeredCount) {
    return invalid("capacity", "Capacity cannot be lower than the number of active registrations.");
  }
  return { ok: true, value: row };
}

/* -------------------------------------------------------------------------- */
/* Permissions and registration window                                         */
/* -------------------------------------------------------------------------- */

export type Actor = { id: string; role: "artist" | "admin" };

/** Only the event owner or an admin may edit an event. */
export function canManageEvent(actor: Actor | null, event: Pick<EventRow, "created_by">): boolean {
  if (!actor) return false;
  if (actor.role === "admin") return true;
  return event.created_by !== null && event.created_by === actor.id;
}

/** Public discovery sees published events only; owners/admins may see their drafts. */
export function canViewEvent(
  actor: Actor | null,
  event: Pick<EventRow, "status" | "created_by">,
): boolean {
  if (event.status === "published") return true;
  if (!actor) return false;
  return actor.role === "admin" || (event.created_by !== null && event.created_by === actor.id);
}

export type RegistrationWindowState = "open" | "not-open" | "closed";

/** Pure window check. `now` is epoch ms. */
export function registrationWindow(
  event: Pick<EventRow, "status" | "registration_opens_at" | "registration_closes_at" | "ends_at">,
  now: number,
): RegistrationWindowState {
  if (event.status !== "published") return "not-open";
  if (event.registration_opens_at !== null && now < event.registration_opens_at) return "not-open";
  if (event.registration_closes_at !== null && now > event.registration_closes_at) return "closed";
  if (now > event.ends_at) return "closed";
  return "open";
}

/** Confirmation reference: human-readable, unique, server-generated. */
export function newRegistrationReference(): string {
  const random = crypto.getRandomValues(new Uint8Array(6));
  const hex = Array.from(random)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `RADAR-${hex}`;
}

export function newEventRow(input: ValidatedEvent, createdBy: string, now = Date.now()): EventRow {
  return {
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
}

/* -------------------------------------------------------------------------- */
/* Store contract                                                              */
/* -------------------------------------------------------------------------- */

export type ListEventsOptions = {
  /** Include non-published events (owner/admin views). */
  includeUnpublished?: boolean;
  /** Restrict to events created by this user. */
  createdBy?: string;
  /** Only events that have not ended yet. */
  upcomingOnly?: boolean;
  now?: number;
  limit?: number;
};

export type CreateEventResult = EventResult<{ event: PublicEvent }>;
export type UpdateEventResult = EventResult<{ event: PublicEvent }>;
export type GetEventResult = EventResult<{ event: PublicEvent }>;
export type RegisterResult = EventResult<{
  registration: PublicRegistration;
  registeredCount: number;
  capacity: number;
  remaining: number;
}>;
export type CancelRegistrationResult = EventResult<{
  registration: PublicRegistration;
  registeredCount: number;
  capacity: number;
  remaining: number;
}>;

export interface EventStore {
  listEvents(options?: ListEventsOptions): Promise<PublicEvent[]>;
  getEventById(id: string): Promise<PublicEvent | null>;
  getEventBySlug(slug: string): Promise<PublicEvent | null>;
  createEvent(input: ValidatedEvent, createdBy: string): Promise<CreateEventResult>;
  updateEvent(id: string, patch: Partial<ValidatedEvent>, actor: Actor): Promise<UpdateEventResult>;
  /**
   * Atomically: verify the event is published and the window is open, reject a
   * duplicate active registration, enforce capacity, insert, and return the
   * committed count. Must never be composed from separate read + write calls.
   */
  registerForEvent(eventId: string, userId: string, now?: number): Promise<RegisterResult>;
  cancelRegistration(
    eventId: string,
    userId: string,
    now?: number,
  ): Promise<CancelRegistrationResult>;
  listRegistrationsForUser(userId: string): Promise<PublicRegistration[]>;
  listRegistrationsForEvent(eventId: string): Promise<PublicRegistration[]>;
}
