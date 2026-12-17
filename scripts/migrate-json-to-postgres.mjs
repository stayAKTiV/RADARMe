/**
 * RADARMe — JSON file store → Supabase Postgres migration utility
 * ===============================================================
 *
 * Reads the Node file store (`users.json`, `events.json`), validates and
 * normalises every record, detects conflicts, and imports into PostgreSQL
 * through the migration schema. The source files are opened read-only and are
 * never modified or deleted.
 *
 * Modes:
 *   --dry-run              validate + report only (default)
 *   --apply                import inside one transaction, then verify counts
 *   --rollback-rehearsal   run the full import inside a transaction and ROLL
 *                          BACK, proving it applies cleanly without committing
 *
 * Connection: RADARME_STAGING_DATABASE_URL or libpq PG* variables.
 * Source:     --data-dir <dir> or RADARME_DATA_DIR (default <cwd>/.data)
 * Report:     --report <path> (default migration-report.json)
 *
 * Usage:
 *   node scripts/migrate-json-to-postgres.mjs --data-dir .data --dry-run
 */

import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const mode = flag("--apply")
  ? "apply"
  : flag("--rollback-rehearsal")
    ? "rollback-rehearsal"
    : "dry-run";
const dataDir = resolve(
  option("--data-dir", process.env.RADARME_DATA_DIR || join(process.cwd(), ".data")),
);
const reportPath = resolve(option("--report", "migration-report.json"));
const databaseUrl = process.env.RADARME_STAGING_DATABASE_URL?.trim();
const baseArgs = databaseUrl ? [databaseUrl] : [];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9_.-]{3,30}$/;

const report = {
  generatedAt: new Date().toISOString(),
  mode,
  dataDir,
  source: { users: 0, events: 0, registrations: 0 },
  accepted: { users: 0, events: 0, registrations: 0 },
  rejected: [],
  conflicts: [],
  warnings: [],
  imported: { users: 0, events: 0, registrations: 0 },
  verification: null,
};

function reject(kind, id, reason) {
  report.rejected.push({ kind, id: id ?? null, reason });
}

async function readJson(name) {
  try {
    const raw = await readFile(join(dataDir, name), "utf8");
    if (!raw.trim()) return null;
    return JSON.parse(raw);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error(`Cannot read ${name}: ${error.message}`);
  }
}

const usersRaw = (await readJson("users.json")) ?? [];
const eventsRaw = (await readJson("events.json")) ?? { events: [], registrations: [] };

if (!Array.isArray(usersRaw)) throw new Error("users.json must be an array.");
const eventsList = Array.isArray(eventsRaw.events) ? eventsRaw.events : [];
const registrationsList = Array.isArray(eventsRaw.registrations) ? eventsRaw.registrations : [];

report.source = {
  users: usersRaw.length,
  events: eventsList.length,
  registrations: registrationsList.length,
};

// ---------------------------------------------------------------------------
// Validate + normalise users
// ---------------------------------------------------------------------------
const users = [];
const seenEmails = new Map();
const seenUsernames = new Map();
const seenUserIds = new Set();

for (const raw of usersRaw) {
  const id = typeof raw?.id === "string" ? raw.id.trim() : "";
  if (!UUID_RE.test(id)) {
    reject("user", id, "id is not a UUID");
    continue;
  }
  if (seenUserIds.has(id)) {
    reject("user", id, "duplicate user id in source");
    continue;
  }
  const email = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email)) {
    reject("user", id, "invalid email");
    continue;
  }
  if (seenEmails.has(email)) {
    report.conflicts.push({
      kind: "user",
      id,
      field: "email",
      value: email,
      otherId: seenEmails.get(email),
    });
    reject("user", id, "duplicate email (normalised)");
    continue;
  }
  const passwordHash = typeof raw.password_hash === "string" ? raw.password_hash : "";
  if (!passwordHash) {
    reject("user", id, "missing password hash");
    continue;
  }
  const role = raw.role === "admin" ? "admin" : "artist";
  const displayName =
    typeof raw.display_name === "string" && raw.display_name.trim()
      ? raw.display_name.trim()
      : email;
  let username =
    typeof raw.username === "string" && raw.username.trim()
      ? raw.username.trim().toLowerCase()
      : null;
  if (username && !USERNAME_RE.test(username)) {
    report.warnings.push({
      kind: "user",
      id,
      message: `username "${username}" is not valid; imported as null`,
    });
    username = null;
  }
  if (username) {
    if (seenUsernames.has(username)) {
      report.conflicts.push({
        kind: "user",
        id,
        field: "username",
        value: username,
        otherId: seenUsernames.get(username),
      });
      report.warnings.push({
        kind: "user",
        id,
        message: `duplicate username "${username}"; imported as null`,
      });
      username = null;
    } else {
      seenUsernames.set(username, id);
    }
  }
  let genres = [];
  try {
    const parsed = typeof raw.genres === "string" ? JSON.parse(raw.genres) : raw.genres;
    if (Array.isArray(parsed)) genres = parsed.filter((g) => typeof g === "string").slice(0, 20);
  } catch {
    genres = [];
  }
  const toIso = (value) =>
    typeof value === "number" && Number.isFinite(value) ? new Date(value).toISOString() : null;
  const createdAt = toIso(raw.created_at) ?? new Date().toISOString();
  const updatedAt = toIso(raw.updated_at) ?? createdAt;

  seenUserIds.add(id);
  seenEmails.set(email, id);
  users.push({
    id,
    email,
    password_hash: passwordHash,
    display_name: displayName.slice(0, 80),
    role,
    created_at: createdAt,
    updated_at: updatedAt,
    username,
    artist_role: typeof raw.artist_role === "string" ? raw.artist_role.slice(0, 40) : "",
    city: typeof raw.city === "string" ? raw.city.slice(0, 80) : "",
    genres,
    onboarded_at: toIso(raw.onboarded_at),
    email_verified: raw.email_verified === 1 || raw.email_verified === true,
  });
}

// ---------------------------------------------------------------------------
// Validate + normalise events
// ---------------------------------------------------------------------------
const events = [];
const seenEventIds = new Set();
const seenSlugs = new Set();
const STATUSES = new Set(["draft", "published", "cancelled", "completed"]);

for (const raw of eventsList) {
  const id = typeof raw?.id === "string" ? raw.id.trim() : "";
  if (!UUID_RE.test(id)) {
    reject("event", id, "id is not a UUID");
    continue;
  }
  if (seenEventIds.has(id)) {
    reject("event", id, "duplicate event id in source");
    continue;
  }
  const slug = typeof raw.slug === "string" ? raw.slug.trim() : "";
  if (!slug) {
    reject("event", id, "missing slug");
    continue;
  }
  if (seenSlugs.has(slug)) {
    report.conflicts.push({ kind: "event", id, field: "slug", value: slug });
    reject("event", id, "duplicate slug");
    continue;
  }
  const startsAt = typeof raw.starts_at === "number" ? raw.starts_at : NaN;
  const endsAt = typeof raw.ends_at === "number" ? raw.ends_at : NaN;
  if (!Number.isFinite(startsAt) || !Number.isFinite(endsAt) || endsAt <= startsAt) {
    reject("event", id, "invalid start/end time");
    continue;
  }
  const capacity = Number(raw.capacity);
  if (!Number.isInteger(capacity) || capacity <= 0) {
    reject("event", id, "capacity must be a positive integer");
    continue;
  }
  const status = STATUSES.has(raw.status) ? raw.status : "draft";
  const createdBy =
    typeof raw.created_by === "string" && UUID_RE.test(raw.created_by) ? raw.created_by : null;
  if (createdBy && !seenUserIds.has(createdBy)) {
    report.warnings.push({
      kind: "event",
      id,
      message: `created_by ${createdBy} is not in the user source; imported as null`,
    });
  }
  const venueName =
    typeof raw.venue_name === "string" && raw.venue_name.trim() ? raw.venue_name.trim() : null;
  const onlineUrl =
    typeof raw.online_url === "string" && raw.online_url.trim() ? raw.online_url.trim() : null;
  if (!venueName && !onlineUrl) {
    reject("event", id, "neither venue_name nor online_url is set");
    continue;
  }
  const iso = (value) =>
    typeof value === "number" && Number.isFinite(value) ? new Date(value).toISOString() : null;

  seenEventIds.add(id);
  seenSlugs.add(slug);
  events.push({
    id,
    slug,
    title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : slug,
    description: typeof raw.description === "string" ? raw.description : "",
    starts_at: new Date(startsAt).toISOString(),
    ends_at: new Date(endsAt).toISOString(),
    timezone: typeof raw.timezone === "string" && raw.timezone.trim() ? raw.timezone.trim() : "UTC",
    venue_name: venueName,
    venue_address:
      typeof raw.venue_address === "string" && raw.venue_address.trim()
        ? raw.venue_address.trim()
        : null,
    online_url: onlineUrl,
    capacity,
    registration_opens_at: iso(raw.registration_opens_at),
    registration_closes_at: iso(raw.registration_closes_at),
    status,
    created_by: createdBy && seenUserIds.has(createdBy) ? createdBy : null,
    created_at: iso(raw.created_at) ?? new Date().toISOString(),
    updated_at: iso(raw.updated_at) ?? new Date().toISOString(),
  });
}

// ---------------------------------------------------------------------------
// Validate + normalise registrations
// ---------------------------------------------------------------------------
const registrations = [];
const seenRegistrationIds = new Set();
const seenReferences = new Set();
const activeByEventUser = new Map();
const activeCountByEvent = new Map();

for (const raw of registrationsList) {
  const id = typeof raw?.id === "string" ? raw.id.trim() : "";
  if (!UUID_RE.test(id)) {
    reject("registration", id, "id is not a UUID");
    continue;
  }
  if (seenRegistrationIds.has(id)) {
    reject("registration", id, "duplicate registration id in source");
    continue;
  }
  const eventId = typeof raw.event_id === "string" ? raw.event_id.trim() : "";
  const userId = typeof raw.user_id === "string" ? raw.user_id.trim() : "";
  if (!seenEventIds.has(eventId)) {
    reject("registration", id, `event ${eventId} is not in the accepted event set`);
    continue;
  }
  if (!seenUserIds.has(userId)) {
    reject("registration", id, `user ${userId} is not in the accepted user set`);
    continue;
  }
  const reference = typeof raw.reference === "string" ? raw.reference.trim() : "";
  if (!reference) {
    reject("registration", id, "missing reference");
    continue;
  }
  if (seenReferences.has(reference)) {
    report.conflicts.push({ kind: "registration", id, field: "reference", value: reference });
    reject("registration", id, "duplicate reference");
    continue;
  }
  const status = raw.status === "cancelled" ? "cancelled" : "registered";
  const key = `${eventId}:${userId}`;
  if (status === "registered") {
    if (activeByEventUser.has(key)) {
      report.conflicts.push({
        kind: "registration",
        id,
        field: "active",
        value: key,
        otherId: activeByEventUser.get(key),
      });
      reject("registration", id, "duplicate active registration for the same user and event");
      continue;
    }
    activeByEventUser.set(key, id);
    activeCountByEvent.set(eventId, (activeCountByEvent.get(eventId) ?? 0) + 1);
  }
  const iso = (value) =>
    typeof value === "number" && Number.isFinite(value) ? new Date(value).toISOString() : null;
  const createdAt = iso(raw.created_at) ?? new Date().toISOString();
  const cancelledAt = status === "cancelled" ? (iso(raw.cancelled_at) ?? createdAt) : null;

  seenRegistrationIds.add(id);
  seenReferences.add(reference);
  registrations.push({
    id,
    event_id: eventId,
    user_id: userId,
    reference,
    status,
    created_at: createdAt,
    updated_at: iso(raw.updated_at) ?? createdAt,
    cancelled_at: cancelledAt,
  });
}

// Capacity conflicts: an event whose active registrations exceed its capacity.
for (const event of events) {
  const active = activeCountByEvent.get(event.id) ?? 0;
  if (active > event.capacity) {
    report.conflicts.push({
      kind: "event",
      id: event.id,
      field: "capacity",
      message: `active registrations (${active}) exceed capacity (${event.capacity})`,
    });
  }
}

report.accepted = {
  users: users.length,
  events: events.length,
  registrations: registrations.length,
};

// ---------------------------------------------------------------------------
// SQL generation
// ---------------------------------------------------------------------------
const q = (value) => {
  if (value === null || value === undefined) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
};
const jsonb = (value) => `${q(JSON.stringify(value))}::jsonb`;

const statements = [];
for (const u of users) {
  statements.push(
    `insert into public.users (id, email, password_hash, display_name, role, created_at, updated_at, username, artist_role, city, genres, onboarded_at, email_verified) values (${q(u.id)}, ${q(u.email)}, ${q(u.password_hash)}, ${q(u.display_name)}, ${q(u.role)}, ${q(u.created_at)}, ${q(u.updated_at)}, ${q(u.username)}, ${q(u.artist_role)}, ${q(u.city)}, ${jsonb(u.genres)}, ${q(u.onboarded_at)}, ${q(u.email_verified)}) on conflict (id) do nothing;`,
  );
}
for (const e of events) {
  statements.push(
    `insert into public.events (id, slug, title, description, starts_at, ends_at, timezone, venue_name, venue_address, online_url, capacity, registration_opens_at, registration_closes_at, status, created_by, created_at, updated_at) values (${q(e.id)}, ${q(e.slug)}, ${q(e.title)}, ${q(e.description)}, ${q(e.starts_at)}, ${q(e.ends_at)}, ${q(e.timezone)}, ${q(e.venue_name)}, ${q(e.venue_address)}, ${q(e.online_url)}, ${q(e.capacity)}, ${q(e.registration_opens_at)}, ${q(e.registration_closes_at)}, ${q(e.status)}, ${q(e.created_by)}, ${q(e.created_at)}, ${q(e.updated_at)}) on conflict (id) do nothing;`,
  );
}
for (const r of registrations) {
  statements.push(
    `insert into public.event_registrations (id, event_id, user_id, reference, status, created_at, updated_at, cancelled_at) values (${q(r.id)}, ${q(r.event_id)}, ${q(r.user_id)}, ${q(r.reference)}, ${q(r.status)}, ${q(r.created_at)}, ${q(r.updated_at)}, ${q(r.cancelled_at)}) on conflict (id) do nothing;`,
  );
}

async function psql(sql) {
  const { stdout } = await execFileAsync(
    "psql",
    [...baseArgs, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  return stdout.trim();
}

if (mode === "dry-run") {
  report.verification = { skipped: true, reason: "dry-run: no database writes" };
} else {
  if (mode === "apply" && report.rejected.length > 0) {
    report.verification = {
      skipped: true,
      reason: `refused: ${report.rejected.length} rejected record(s) must be resolved before apply`,
    };
    await writeFile(reportPath, JSON.stringify(report, null, 2), "utf8");
    console.error(
      `Refusing to apply: ${report.rejected.length} rejected record(s). No database writes were made.`,
    );
    console.error(`Report: ${reportPath}`);
    process.exit(1);
  }
  const begin = mode === "rollback-rehearsal" ? "begin;" : "begin;";
  const end = mode === "rollback-rehearsal" ? "rollback;" : "commit;";
  const script = [begin, ...statements, end].join("\n");
  const { writeFile: writeTmp } = await import("node:fs/promises");
  const tmp = join(process.cwd(), `.migration-${process.pid}.sql`);
  await writeTmp(tmp, script, "utf8");
  try {
    await execFileAsync("psql", [...baseArgs, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", tmp], {
      maxBuffer: 16 * 1024 * 1024,
    });
  } finally {
    const { rm } = await import("node:fs/promises");
    await rm(tmp, { force: true });
  }

  if (mode === "rollback-rehearsal") {
    const after = await psql(
      "select (select count(*) from public.users) || ',' || (select count(*) from public.events) || ',' || (select count(*) from public.event_registrations);",
    );
    report.verification = {
      rolledBack: true,
      countsAfterRollback: after.split(",").map(Number),
      note: "import applied cleanly inside a transaction and was rolled back",
    };
  } else {
    const counts = await psql(
      "select (select count(*) from public.users) || ',' || (select count(*) from public.events) || ',' || (select count(*) from public.event_registrations);",
    );
    const [u, e, r] = counts.split(",").map(Number);
    report.imported = { users: u, events: e, registrations: r };
    const orphans = await psql(
      "select count(*) from public.event_registrations r where not exists (select 1 from public.events e where e.id = r.event_id) or not exists (select 1 from public.users u where u.id = r.user_id);",
    );
    report.verification = {
      counts: { users: u, events: e, registrations: r },
      matchesSource: u === users.length && e === events.length && r === registrations.length,
      orphanRegistrations: Number(orphans),
    };
  }
}

await writeFile(reportPath, JSON.stringify(report, null, 2), "utf8");

console.log(
  `Migration ${mode}: source users=${report.source.users} events=${report.source.events} registrations=${report.source.registrations}`,
);
console.log(
  `Accepted: users=${report.accepted.users} events=${report.accepted.events} registrations=${report.accepted.registrations}`,
);
console.log(
  `Rejected: ${report.rejected.length}  Conflicts: ${report.conflicts.length}  Warnings: ${report.warnings.length}`,
);
if (report.verification) console.log(`Verification: ${JSON.stringify(report.verification)}`);
console.log(`Report: ${reportPath}`);
