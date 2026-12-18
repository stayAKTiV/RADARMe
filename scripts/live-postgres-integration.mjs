/**
 * RADARMe — live PostgreSQL integration tests
 * ===========================================
 *
 * Exercises the real migration set and the real transactional RPC functions
 * against a PostgreSQL server. No mocks, no in-memory doubles.
 *
 * Connection: standard libpq environment variables (PGHOST, PGPORT, PGUSER,
 * PGPASSWORD, PGDATABASE) or RADARME_STAGING_DATABASE_URL. The target database
 * is wiped and rebuilt from supabase/migrations/*.sql on every run, so point it
 * at a scratch/staging database only — never production.
 *
 * Destructive-test safeguards: the suite refuses to run unless
 * RADARME_ALLOW_DESTRUCTIVE_TEST equals the target database name, the
 * environment is not production, and the host is local or explicitly listed in
 * RADARME_STAGING_ALLOWED_HOSTS.
 *
 * Usage:
 *   RADARME_ALLOW_DESTRUCTIVE_TEST=radarme_staging \
 *   RADARME_STAGING_DATABASE_URL=postgres://... node scripts/live-postgres-integration.mjs
 *   PGHOST=/tmp PGPORT=55432 PGUSER=postgres PGDATABASE=radarme_staging \
 *     RADARME_ALLOW_DESTRUCTIVE_TEST=radarme_staging \
 *     node scripts/live-postgres-integration.mjs
 */

import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const MIGRATIONS = new URL("../supabase/migrations/", import.meta.url);

const databaseUrl = process.env.RADARME_STAGING_DATABASE_URL?.trim();
if (databaseUrl && !/^postgres(ql)?:\/\//.test(databaseUrl)) {
  console.error("RADARME_STAGING_DATABASE_URL must be a postgres:// URL.");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Destructive-test safeguards
// ---------------------------------------------------------------------------
// This suite drops and recreates the `public` schema. That is only acceptable
// against a disposable database. Refuse unless the caller has explicitly named
// the target database in RADARME_ALLOW_DESTRUCTIVE_TEST, the environment is not
// production, and the target is local or an explicitly allowlisted staging host.
const allowTarget = process.env.RADARME_ALLOW_DESTRUCTIVE_TEST?.trim() ?? "";
const allowHosts = (process.env.RADARME_STAGING_ALLOWED_HOSTS ?? "")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

function parseTarget() {
  if (databaseUrl) {
    const parsed = new URL(databaseUrl);
    return {
      host: (parsed.hostname || "").toLowerCase(),
      port: parsed.port || "5432",
      database: decodeURIComponent(parsed.pathname.replace(/^\//, "")),
      user: decodeURIComponent(parsed.username || ""),
    };
  }
  return {
    host: (process.env.PGHOST || "").toLowerCase(),
    port: process.env.PGPORT || "5432",
    database: process.env.PGDATABASE || "",
    user: process.env.PGUSER || "",
  };
}

const target = parseTarget();
const isLocalHost =
  target.host === "localhost" ||
  target.host === "127.0.0.1" ||
  target.host === "::1" ||
  target.host.startsWith("/") ||
  target.host === "";

function refuse(reason) {
  console.error(`\nREFUSING destructive test: ${reason}`);
  console.error(
    `Target: host=${target.host || "(unix socket)"} port=${target.port} database=${target.database || "(unset)"}`,
  );
  console.error(
    "Set RADARME_ALLOW_DESTRUCTIVE_TEST=<database name> to confirm a disposable target.",
  );
  process.exit(2);
}

if (process.env.NODE_ENV === "production" || process.env.RADARME_ENV === "production") {
  refuse("NODE_ENV/RADARME_ENV is production.");
}
if (!target.database) refuse("the target database name could not be determined.");
if (/prod|production|live/i.test(target.database)) {
  refuse(`database name "${target.database}" looks like production.`);
}
if (/prod|production/i.test(target.host)) {
  refuse(`host "${target.host}" looks like production.`);
}
if (!isLocalHost && !allowHosts.includes(target.host)) {
  refuse(`host "${target.host}" is not local and is not in RADARME_STAGING_ALLOWED_HOSTS.`);
}
if (!allowTarget) {
  refuse("RADARME_ALLOW_DESTRUCTIVE_TEST is not set.");
}
if (allowTarget !== target.database) {
  refuse(
    `RADARME_ALLOW_DESTRUCTIVE_TEST="${allowTarget}" does not match target database "${target.database}".`,
  );
}

console.log(
  `Destructive test target confirmed: host=${target.host || "(unix socket)"} port=${target.port} database=${target.database}`,
);

const baseArgs = databaseUrl ? [databaseUrl] : [];
const failures = [];
let checks = 0;

function check(condition, message) {
  checks += 1;
  if (!condition) {
    failures.push(message);
    console.error(`  FAIL  ${message}`);
  } else {
    console.log(`  ok    ${message}`);
  }
}

async function psql(sql, { tuplesOnly = true } = {}) {
  const args = [
    ...baseArgs,
    "-X",
    "-q",
    "-v",
    "ON_ERROR_STOP=1",
    ...(tuplesOnly ? ["-t", "-A"] : []),
    "-c",
    sql,
  ];
  const { stdout } = await execFileAsync("psql", args, { maxBuffer: 8 * 1024 * 1024 });
  return stdout.trim();
}

async function psqlFile(path) {
  const args = [...baseArgs, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", path];
  await execFileAsync("psql", args, { maxBuffer: 8 * 1024 * 1024 });
}

async function json(sql) {
  const out = await psql(sql);
  return out ? JSON.parse(out) : null;
}

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function resetSchema() {
  await psql("drop schema if exists public cascade; create schema public;");
  const names = (await readdir(MIGRATIONS)).filter((n) => n.endsWith(".sql")).sort();
  for (const name of names) {
    await psqlFile(new URL(name, MIGRATIONS).pathname);
  }
  return names;
}

async function seedUsers(count) {
  const values = [];
  for (let i = 1; i <= count; i += 1) {
    values.push(
      `('${uuid(i)}', 'artist${i}@radarme.test', 'scrypt$placeholder', 'Artist ${i}', 'artist')`,
    );
  }
  await psql(
    `insert into public.users (id, email, password_hash, display_name, role) values ${values.join(",")};`,
  );
}

async function seedEvent({
  id,
  slug,
  capacity,
  status = "published",
  opens = null,
  closes = null,
  starts = "now() + interval '1 day'",
  ends = "now() + interval '2 days'",
  createdBy = uuid(1),
}) {
  await psql(`
    insert into public.events
      (id, slug, title, description, starts_at, ends_at, timezone, venue_name, capacity,
       registration_opens_at, registration_closes_at, status, created_by)
    values
      ('${id}', '${slug}', 'Test ${slug}', '', ${starts}, ${ends}, 'UTC', 'Test Venue', ${capacity},
       ${opens ?? "null"}, ${closes ?? "null"}, '${status}', '${createdBy}');
  `);
}

const register = (eventId, userId, now = "now()") =>
  json(`select public.register_for_event('${eventId}', '${userId}', ${now});`);
const cancel = (eventId, userId, now = "now()") =>
  json(`select public.cancel_event_registration('${eventId}', '${userId}', ${now});`);

async function activeCount(eventId) {
  return Number(
    await psql(
      `select count(*) from public.event_registrations where event_id = '${eventId}' and status = 'registered';`,
    ),
  );
}

// ---------------------------------------------------------------------------
console.log("\n== Phase 3: migration rehearsal ==");
const applied = await resetSchema();
// The foundational migrations must exist and stay in their original order;
// later migrations are free to accumulate, so the count is not pinned.
const requiredPrefixes = ["0001_", "0002_", "0003_", "0004_"];
check(
  requiredPrefixes.every((prefix, i) => applied[i]?.startsWith(prefix)),
  `applied ${applied.length} migrations in order: ${applied.join(", ")}`,
);

// The expected schema is derived from the migrations themselves: every table
// those files create must exist, and nothing else may.
const migrationSql = (
  await Promise.all(applied.map((name) => readFile(new URL(name, MIGRATIONS), "utf8")))
).join("\n");
const expectedTables = [
  ...new Set(
    [...migrationSql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.(\w+)/gi)].map(
      (match) => match[1],
    ),
  ),
].sort();

const tables = await psql(
  "select string_agg(tablename, ',' order by tablename) from pg_tables where schemaname='public';",
);
check(tables === expectedTables.join(","), `tables present: ${tables}`);

const rls = await psql(
  "select string_agg(relname || '=' || relrowsecurity, ',' order by relname) from pg_class where relname in ('users','events','event_registrations') and relkind='r';",
);
check(rls === "event_registrations=true,events=true,users=true", `RLS enabled: ${rls}`);

const policies = Number(await psql("select count(*) from pg_policies where schemaname='public';"));
check(policies === 0, `no browser RLS policies (${policies})`);

const partial = await psql(
  "select indexdef from pg_indexes where indexname='event_registrations_active_user_event_uidx';",
);
check(
  /WHERE \(status = 'registered'::text\)/.test(partial),
  "partial unique registration index present",
);

const fns = await psql(
  "select string_agg(proname || ':' || prosecdef, ',' order by proname) from pg_proc where proname in ('register_for_event','cancel_event_registration','update_event_guarded');",
);
check(
  fns === "cancel_event_registration:false,register_for_event:false,update_event_guarded:false",
  `transaction functions are security invoker (prosecdef=false): ${fns}`,
);

// Browser-role execution must be rejected. Create the Supabase role names if
// this server does not have them, then attempt a call as each.
await psql(`
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
  end $$;
  grant usage on schema public to anon, authenticated, service_role;
  grant select, insert, update, delete on all tables in schema public to anon, authenticated, service_role;
`);
// Re-apply 0003 so the grants above are revoked again for browser roles.
await psqlFile(new URL("0003_event_registration_transactions.sql", MIGRATIONS).pathname);

for (const role of ["anon", "authenticated"]) {
  let rejected = false;
  try {
    await psql(`set role ${role}; select public.register_for_event('${uuid(1)}', '${uuid(2)}');`);
  } catch {
    rejected = true;
  }
  check(rejected, `${role} cannot execute register_for_event`);
}
let serviceAllowed = true;
try {
  await psql(
    `set role service_role; select public.register_for_event('${uuid(1)}', '${uuid(2)}');`,
  );
} catch (error) {
  serviceAllowed = false;
  console.error(String(error));
}
check(serviceAllowed, "service_role can execute register_for_event");

// ---------------------------------------------------------------------------
console.log("\n== Phase 4: transactional registration scenarios ==");
await resetSchema();
await seedUsers(60);

// Timestamp handling must not depend on the session timezone.
await seedEvent({ id: uuid(999), slug: "tz-check", capacity: 1 });
const tzCheck = await psql(`
  set timezone = 'Pacific/Kiritimati';
  select (extract(epoch from (select created_at from public.events where id = '${uuid(999)}')) * 1000)::bigint;
`);
const utcCheck = await psql(`
  set timezone = 'UTC';
  select (extract(epoch from (select created_at from public.events where id = '${uuid(999)}')) * 1000)::bigint;
`);
check(
  /^\d+$/.test(tzCheck) && tzCheck === utcCheck,
  `timestamps identical under a non-UTC session timezone (${tzCheck} vs ${utcCheck})`,
);

const E1 = uuid(1001);
await seedEvent({ id: E1, slug: "scenario-one", capacity: 3 });

const r1 = await register(E1, uuid(1));
check(
  r1.ok === true && r1.registeredCount === 1 && r1.remaining === 2,
  "1. successful registration returns committed count",
);

const r2 = await register(E1, uuid(1));
check(r2.ok === false && r2.reason === "already-registered", "2. duplicate registration rejected");

await register(E1, uuid(2));
await register(E1, uuid(3));
const r3 = await register(E1, uuid(4));
check(
  r3.ok === false && r3.reason === "capacity-full",
  "3. registration after capacity exhausted rejected",
);
check((await activeCount(E1)) === 3, "   active count is exactly capacity (3)");

const E2 = uuid(1002);
await seedEvent({
  id: E2,
  slug: "scenario-window",
  capacity: 5,
  opens: "now() + interval '1 hour'",
});
const r4 = await register(E2, uuid(1));
check(
  r4.ok === false && r4.reason === "not-open",
  "4. registration before opening window rejected",
);

const E3 = uuid(1003);
await seedEvent({
  id: E3,
  slug: "scenario-closed",
  capacity: 5,
  closes: "now() - interval '1 hour'",
});
const r5 = await register(E3, uuid(1));
check(r5.ok === false && r5.reason === "closed", "5. registration after closing rejected");

const E4 = uuid(1004);
await seedEvent({ id: E4, slug: "scenario-draft", capacity: 5, status: "draft" });
const r6 = await register(E4, uuid(1));
check(
  r6.ok === false && r6.reason === "not-open",
  "6. registration for unpublished event rejected",
);

const c1 = await cancel(E1, uuid(1));
check(
  c1.ok === true && c1.registeredCount === 2 && c1.remaining === 1,
  "7. cancellation succeeds and frees a seat",
);

const r7 = await register(E1, uuid(1));
check(r7.ok === true && r7.registeredCount === 3, "8. re-registration after cancellation succeeds");

const c2 = await cancel(E1, uuid(1));
check(c2.ok === true, "   second cancellation succeeds");
const c3 = await cancel(E1, uuid(1));
check(c3.ok === false && c3.reason === "not-registered", "   cancelling twice is rejected");

// 9. capacity reduction below active registrations
const E5 = uuid(1005);
await seedEvent({ id: E5, slug: "scenario-shrink", capacity: 5 });
for (let i = 1; i <= 4; i += 1) await register(E5, uuid(i));
const shrink = await json(
  `select public.update_event_guarded('${E5}', '${uuid(1)}', false, '{"capacity":2}'::jsonb);`,
);
check(
  shrink.ok === false && shrink.reason === "invalid-input" && shrink.field === "capacity",
  "9. capacity cannot be reduced below active registrations",
);
const shrinkOk = await json(
  `select public.update_event_guarded('${E5}', '${uuid(1)}', false, '{"capacity":4}'::jsonb);`,
);
check(
  shrinkOk.ok === true && shrinkOk.event.capacity === 4,
  "   capacity equal to active count is allowed",
);

// Ownership / admin
const notOwner = await json(
  `select public.update_event_guarded('${E5}', '${uuid(2)}', false, '{"title":"Hijack"}'::jsonb);`,
);
check(notOwner.ok === false && notOwner.reason === "forbidden", "   non-owner update is forbidden");
const admin = await json(
  `select public.update_event_guarded('${E5}', '${uuid(2)}', true, '{"title":"Admin edit"}'::jsonb);`,
);
check(admin.ok === true && admin.event.title === "Admin edit", "   admin update is allowed");

// ---------------------------------------------------------------------------
console.log("\n== Phase 4: concurrency — 50 simultaneous registrations, capacity 10 ==");
const E6 = uuid(2000);
await seedEvent({ id: E6, slug: "concurrency-ten", capacity: 10 });

const attempts = [];
for (let i = 1; i <= 50; i += 1) {
  attempts.push(register(E6, uuid(i)));
}
const results = await Promise.all(attempts);
const successes = results.filter((r) => r.ok === true);
const full = results.filter((r) => r.ok === false && r.reason === "capacity-full");
const other = results.filter((r) => r.ok === false && r.reason !== "capacity-full");

check(successes.length === 10, `exactly 10 of 50 succeeded (got ${successes.length})`);
check(full.length === 40, `40 rejected as capacity-full (got ${full.length})`);
check(
  other.length === 0,
  `no unexpected failure reasons (got ${JSON.stringify(other.map((r) => r.reason))})`,
);

const active = await activeCount(E6);
check(active === 10, `committed active registrations = 10 (got ${active})`);

const dupes = Number(
  await psql(
    `select count(*) from (select user_id from public.event_registrations where event_id='${E6}' and status='registered' group by user_id having count(*) > 1) d;`,
  ),
);
check(dupes === 0, "no duplicate active user/event registrations");

const distinctUsers = Number(
  await psql(
    `select count(distinct user_id) from public.event_registrations where event_id='${E6}' and status='registered';`,
  ),
);
check(distinctUsers === 10, `10 distinct users hold the 10 seats (got ${distinctUsers})`);

const maxCount = Math.max(...successes.map((r) => r.registeredCount));
check(maxCount === 10, `highest returned committed count is 10 (got ${maxCount})`);

// Repeated requests from the same user under concurrency.
const E7 = uuid(2001);
await seedEvent({ id: E7, slug: "concurrency-same-user", capacity: 10 });
const sameUser = await Promise.all(Array.from({ length: 20 }, () => register(E7, uuid(1))));
const sameOk = sameUser.filter((r) => r.ok === true).length;
const sameDup = sameUser.filter((r) => r.ok === false && r.reason === "already-registered").length;
check(sameOk === 1, `same user, 20 concurrent attempts: exactly 1 success (got ${sameOk})`);
check(sameDup === 19, `same user: 19 already-registered (got ${sameDup})`);
check((await activeCount(E7)) === 1, "same user: exactly 1 active registration row");

// ---------------------------------------------------------------------------
console.log(`\n${checks - failures.length}/${checks} checks passed`);
if (failures.length) {
  console.error(`\n${failures.length} FAILED:`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log("Live PostgreSQL integration: PASS");
