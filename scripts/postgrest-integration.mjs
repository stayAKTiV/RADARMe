/**
 * RADARMe — PostgREST adapter integration test
 * ============================================
 *
 * Exercises the REAL application adapters (`users.store.supabase.ts` and
 * `events.store.supabase.ts`) over real HTTP against a PostgREST endpoint.
 *
 * Two modes:
 *   1. Hosted staging — set RADARME_STAGING_SUPABASE_URL and
 *      RADARME_STAGING_SERVICE_ROLE_KEY (owner-provided staging project).
 *   2. Local — no env needed: the script starts a local PostgREST process
 *      against the local PostgreSQL database (PGHOST/PGPORT/PGUSER/PGDATABASE)
 *      with Supabase-compatible roles and an HS256 service-role JWT.
 *
 * The service-role key is never printed or logged.
 *
 * Usage:
 *   node scripts/postgrest-integration.mjs
 */

import { execFile, spawn } from "node:child_process";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { build } from "esbuild";

const execFileAsync = promisify(execFile);

const hostedUrl = process.env.RADARME_STAGING_SUPABASE_URL?.trim();
const hostedKey = process.env.RADARME_STAGING_SERVICE_ROLE_KEY?.trim();
const hosted = Boolean(hostedUrl && hostedKey);

const failures = [];
let checks = 0;
function check(name, condition, detail = "") {
  checks += 1;
  if (condition) {
    console.log(`  ok    ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const pgEnv = {
  PGHOST: process.env.PGHOST || "127.0.0.1",
  PGPORT: process.env.PGPORT || "5432",
  PGUSER: process.env.PGUSER || "postgres",
  PGDATABASE: process.env.PGDATABASE || "radarme_staging",
};

async function psql(sql) {
  const { stdout } = await execFileAsync(
    "psql",
    ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql],
    { env: { ...process.env, ...pgEnv }, maxBuffer: 16 * 1024 * 1024 },
  );
  return stdout.trim();
}

// ---------------------------------------------------------------------------
// Local PostgREST bootstrap
// ---------------------------------------------------------------------------
let postgrestProcess = null;
let proxyServer = null;
let workDir = null;
let baseUrl = hostedUrl;
let serviceKey = hostedKey;

function b64url(input) {
  return Buffer.from(input).toString("base64url");
}

function signJwt(payload, secret) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const signature = createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${signature}`;
}

async function startLocalPostgrest() {
  const jwtSecret = "radarme-local-postgrest-test-secret-0123456789";
  const now = Math.floor(Date.now() / 1000);
  serviceKey = signJwt(
    { role: "service_role", iss: "radarme-local", iat: now, exp: now + 3600 },
    jwtSecret,
  );
  const anonKey = signJwt(
    { role: "anon", iss: "radarme-local", iat: now, exp: now + 3600 },
    jwtSecret,
  );

  // Supabase-compatible roles. service_role bypasses RLS; anon/authenticated
  // have no table privileges and no RLS policies, so they must be denied.
  await psql(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon nologin noinherit;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then
        create role authenticated nologin noinherit;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then
        create role service_role nologin noinherit bypassrls;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticator') then
        create role authenticator login noinherit password 'authenticator';
      end if;
    end $$;
    alter role service_role bypassrls;
    grant anon, authenticated, service_role to authenticator;
    grant usage on schema public to anon, authenticated, service_role;
    grant select, insert, update, delete on all tables in schema public to service_role;
    grant usage, select on all sequences in schema public to service_role;
    revoke all on all tables in schema public from anon, authenticated;
    grant execute on function public.register_for_event(uuid, uuid, timestamptz) to service_role;
    grant execute on function public.cancel_event_registration(uuid, uuid, timestamptz) to service_role;
    grant execute on function public.update_event_guarded(uuid, uuid, boolean, jsonb) to service_role;
    revoke all on function public.register_for_event(uuid, uuid, timestamptz) from anon, authenticated;
    revoke all on function public.cancel_event_registration(uuid, uuid, timestamptz) from anon, authenticated;
    revoke all on function public.update_event_guarded(uuid, uuid, boolean, jsonb) from anon, authenticated;
    notify pgrst, 'reload schema';
  `);

  const port = 3000 + Math.floor(Math.random() * 2000);
  workDir = await mkdtemp(join(tmpdir(), "radarme-pgrst-"));
  const confPath = join(workDir, "postgrest.conf");
  const dbUri = `postgres://authenticator:authenticator@${pgEnv.PGHOST}:${pgEnv.PGPORT}/${pgEnv.PGDATABASE}`;
  await writeFile(
    confPath,
    [
      `db-uri = "${dbUri}"`,
      `db-schemas = "public"`,
      `db-anon-role = "anon"`,
      `jwt-secret = "${jwtSecret}"`,
      `server-host = "127.0.0.1"`,
      `server-port = ${port}`,
      `db-pool = 10`,
    ].join("\n"),
    "utf8",
  );

  const binary = process.env.POSTGREST_BIN || "/tmp/postgrest";
  postgrestProcess = spawn(binary, [confPath], { stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  postgrestProcess.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });

  const upstream = `http://127.0.0.1:${port}`;
  // Supabase exposes PostgREST under /rest/v1 via its gateway. Mirror that with
  // a tiny local proxy so the adapters' real request paths are exercised.
  const proxyPort = port + 1;
  const proxy = createServer((req, res) => {
    const target = req.url?.startsWith("/rest/v1/")
      ? `${upstream}${req.url.slice("/rest/v1".length)}`
      : `${upstream}${req.url}`;
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const headers = { ...req.headers, host: `127.0.0.1:${port}` };
      delete headers["content-length"];
      if (body.length > 0) headers["content-length"] = String(body.length);
      fetch(target, {
        method: req.method,
        headers,
        body: ["GET", "HEAD"].includes(req.method ?? "GET") || body.length === 0 ? undefined : body,
      })
        .then(async (response) => {
          res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
          res.end(Buffer.from(await response.arrayBuffer()));
        })
        .catch((error) => {
          res.writeHead(502);
          res.end(String(error));
        });
    });
  });
  await new Promise((resolve) => proxy.listen(proxyPort, "127.0.0.1", resolve));
  proxyServer = proxy;

  baseUrl = `http://127.0.0.1:${proxyPort}`;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/`, { headers: { apikey: anonKey } });
      if (response.status < 500) break;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  try {
    const response = await fetch(`${baseUrl}/`, { headers: { apikey: anonKey } });
    if (response.status >= 500) throw new Error(`PostgREST returned ${response.status}`);
  } catch (error) {
    throw new Error(`PostgREST did not start: ${error.message}\n${stderr.slice(0, 500)}`);
  }
  return { anonKey };
}

// ---------------------------------------------------------------------------
// Bundle the real adapters (server-only import stubbed for Node)
// ---------------------------------------------------------------------------
async function loadAdapters() {
  const stub = {
    name: "server-only-stub",
    setup(buildApi) {
      buildApi.onResolve({ filter: /^@tanstack\/react-start\/server-only$/ }, () => ({
        path: "server-only",
        namespace: "stub",
      }));
      buildApi.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
        contents: "export {};",
        loader: "js",
      }));
    },
  };
  const outfile = join(workDir, "adapters.mjs");
  await build({
    stdin: {
      contents: `
        export { createSupabaseStore } from "./src/lib/users.store.supabase.ts";
        export { createSupabaseEventStore } from "./src/lib/events.store.supabase.ts";
      `,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node20",
    outfile,
    plugins: [stub],
    logLevel: "silent",
  });
  return import(`file://${outfile}`);
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------
let anonKey = null;
try {
  if (!hosted) {
    console.log("Mode: LOCAL PostgREST against local PostgreSQL");
    const started = await startLocalPostgrest();
    anonKey = started.anonKey;
  } else {
    console.log("Mode: HOSTED staging Supabase");
  }

  const { createSupabaseStore, createSupabaseEventStore } = await loadAdapters();
  const config = { url: baseUrl, serviceRoleKey: serviceKey };
  const users = createSupabaseStore(config);
  const events = createSupabaseEventStore(config);

  const suffix = Date.now().toString(36);
  const email = `pgrest-${suffix}@example.com`;
  const password = "Correct-Horse-Battery-9";

  console.log("\n== 1. service-role authentication ==");
  const countBefore = await users.countUsers();
  check("service-role credential authenticates and reads users", Number.isInteger(countBefore));

  console.log("\n== 2. user persistence ==");
  const created = await users.createUser({ email, password, displayName: "PostgREST Tester" });
  check("createUser succeeds", created.ok === true, JSON.stringify(created));
  const userId = created.ok ? created.user.id : null;
  const found = await users.findUserByEmail(email.toUpperCase());
  check("findUserByEmail normalises email and returns the row", found?.id === userId);
  const authed = await users.authenticate(email, password);
  check("authenticate verifies the stored password hash", authed?.id === userId);
  const wrong = await users.authenticate(email, "wrong-password-123");
  check("authenticate rejects a wrong password", wrong === null);
  const duplicate = await users.createUser({ email, password, displayName: "Dup" });
  check(
    "duplicate email maps to already-exists",
    duplicate.ok === false && duplicate.reason === "already-exists",
    JSON.stringify(duplicate),
  );
  const profile = await users.updateProfile(userId, {
    username: `pgrest_${suffix}`,
    city: "Lagos",
  });
  check("updateProfile persists", profile.ok === true, JSON.stringify(profile));
  const verified = await users.markEmailVerified(userId);
  check("markEmailVerified persists", verified === true);

  console.log("\n== 3. event creation and retrieval ==");
  const now = Date.now();
  const slug = `pgrest-event-${suffix}`;
  const eventInput = {
    slug,
    title: "PostgREST Integration Event",
    description: "Created through the Supabase adapter",
    starts_at: now + 86_400_000,
    ends_at: now + 90_000_000,
    timezone: "Africa/Lagos",
    venue_name: "Test Venue",
    venue_address: null,
    online_url: null,
    capacity: 2,
    registration_opens_at: null,
    registration_closes_at: null,
    status: "published",
  };
  const createdEvent = await events.createEvent(eventInput, userId);
  check("createEvent succeeds", createdEvent.ok === true, JSON.stringify(createdEvent));
  const eventId = createdEvent.ok ? createdEvent.event.id : null;
  const byId = await events.getEventById(eventId);
  check("getEventById returns the event", byId?.id === eventId);
  const bySlug = await events.getEventBySlug(slug);
  check("getEventBySlug returns the event", bySlug?.id === eventId);
  const listed = await events.listEvents({ includeUnpublished: true, createdBy: userId });
  check(
    "listEvents includes the created event",
    listed.some((e) => e.id === eventId),
  );
  check("new event reports registeredCount 0", byId?.registeredCount === 0);

  console.log("\n== 4. event update (guarded RPC) ==");
  const updated = await events.updateEvent(
    eventId,
    { title: "PostgREST Integration Event (updated)" },
    { id: userId, role: "artist" },
  );
  check("owner update succeeds", updated.ok === true, JSON.stringify(updated));
  const afterUpdate = await events.getEventById(eventId);
  check("update persisted", afterUpdate?.title === "PostgREST Integration Event (updated)");
  const forbidden = await events.updateEvent(
    eventId,
    { title: "Hijacked" },
    { id: "00000000-0000-0000-0000-0000000000ff", role: "artist" },
  );
  check(
    "non-owner update is rejected",
    forbidden.ok === false && forbidden.reason === "forbidden",
    JSON.stringify(forbidden),
  );

  console.log("\n== 5. registration RPC ==");
  const second = await users.createUser({
    email: `pgrest-${suffix}-2@example.com`,
    password,
    displayName: "Second Tester",
  });
  const secondId = second.ok ? second.user.id : null;
  const third = await users.createUser({
    email: `pgrest-${suffix}-3@example.com`,
    password,
    displayName: "Third Tester",
  });
  const thirdId = third.ok ? third.user.id : null;

  const reg1 = await events.registerForEvent(eventId, userId);
  check("registerForEvent succeeds", reg1.ok === true, JSON.stringify(reg1));
  check("registration returns committed count 1", reg1.ok && reg1.registeredCount === 1);
  check("registration returns remaining 1", reg1.ok && reg1.remaining === 1);

  const dup = await events.registerForEvent(eventId, userId);
  check(
    "duplicate registration maps to already-registered",
    dup.ok === false && dup.reason === "already-registered",
    JSON.stringify(dup),
  );

  const reg2 = await events.registerForEvent(eventId, secondId);
  check("second user registers", reg2.ok === true && reg2.registeredCount === 2);
  const full = await events.registerForEvent(eventId, thirdId);
  check(
    "capacity-full maps to capacity-full",
    full.ok === false && full.reason === "capacity-full",
    JSON.stringify(full),
  );

  const eventAfter = await events.getEventById(eventId);
  check("authoritative count is 2", eventAfter?.registeredCount === 2);
  check("remaining is 0", eventAfter?.remaining === 0);

  console.log("\n== 6. cancellation RPC ==");
  const cancelled = await events.cancelRegistration(eventId, secondId);
  check("cancelRegistration succeeds", cancelled.ok === true, JSON.stringify(cancelled));
  check("cancellation returns committed count 1", cancelled.ok && cancelled.registeredCount === 1);
  const cancelAgain = await events.cancelRegistration(eventId, secondId);
  check("second cancellation is rejected", cancelAgain.ok === false, JSON.stringify(cancelAgain));
  const reg3 = await events.registerForEvent(eventId, thirdId);
  check("freed seat can be taken", reg3.ok === true && reg3.registeredCount === 2);

  const forUser = await events.listRegistrationsForUser(thirdId);
  check("listRegistrationsForUser returns the active registration", forUser.length === 1);
  const forEvent = await events.listRegistrationsForEvent(eventId);
  check(
    "listRegistrationsForEvent returns all 3 rows (2 active, 1 cancelled)",
    forEvent.length === 3 && forEvent.filter((r) => r.status === "registered").length === 2,
    `rows=${forEvent.length}`,
  );

  console.log("\n== 6b. concurrency through PostgREST ==");
  const stressSlug = `pgrest-stress-${suffix}`;
  const stressEvent = await events.createEvent(
    { ...eventInput, slug: stressSlug, title: "Stress Event", capacity: 10 },
    userId,
  );
  const stressId = stressEvent.ok ? stressEvent.event.id : null;
  const stressUsers = [];
  for (let i = 0; i < 50; i += 1) {
    const createdUser = await users.createUser({
      email: `pgrest-${suffix}-s${i}@example.com`,
      password,
      displayName: `Stress ${i}`,
    });
    if (createdUser.ok) stressUsers.push(createdUser.user.id);
  }
  const attempts = await Promise.all(
    stressUsers.map((id) => events.registerForEvent(stressId, id)),
  );
  const successes = attempts.filter((r) => r.ok).length;
  const capacityFull = attempts.filter((r) => !r.ok && r.reason === "capacity-full").length;
  check(
    "50 concurrent HTTP registrations: exactly 10 succeed",
    successes === 10,
    `got ${successes}`,
  );
  check("40 rejected as capacity-full", capacityFull === 40, `got ${capacityFull}`);
  const stressAfter = await events.getEventById(stressId);
  check("committed count is 10", stressAfter?.registeredCount === 10);
  const stressRows = await events.listRegistrationsForEvent(stressId);
  const activeRows = stressRows.filter((r) => r.status === "registered");
  check("10 active rows committed", activeRows.length === 10);
  check(
    "no duplicate active user/event pairs",
    new Set(activeRows.map((r) => r.userId)).size === activeRows.length,
  );

  console.log("\n== 7. browser-role denial ==");
  if (anonKey) {
    const anonRead = await fetch(`${baseUrl}/rest/v1/users?select=id&limit=1`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    });
    const anonBody = await anonRead.text();
    check(
      "anon role cannot read users",
      anonRead.status === 401 || anonRead.status === 403 || anonBody === "[]",
      `status=${anonRead.status}`,
    );
    const anonRpc = await fetch(`${baseUrl}/rest/v1/rpc/register_for_event`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_event_id: eventId,
        p_user_id: thirdId,
        p_now: new Date().toISOString(),
      }),
    });
    check(
      "anon role cannot execute register_for_event",
      anonRpc.status === 401 || anonRpc.status === 403,
      `status=${anonRpc.status}`,
    );
  } else {
    console.log("  (skipped: hosted mode has no anon key)");
  }

  console.log("\n== 8. network failure behaviour ==");
  const broken = createSupabaseEventStore({
    url: "http://127.0.0.1:1",
    serviceRoleKey: serviceKey,
  });
  let networkError = null;
  try {
    await broken.getEventById(eventId);
  } catch (error) {
    networkError = error;
  }
  check("unreachable database surfaces an error", networkError !== null);
  check(
    "network error does not leak the service-role key",
    networkError !== null && !String(networkError.message).includes(serviceKey),
  );

  console.log(`\n${checks - failures.length}/${checks} checks passed`);
  if (failures.length) {
    console.log("Failures:");
    for (const failure of failures) console.log(`  - ${failure}`);
    process.exitCode = 1;
  } else {
    console.log("PostgREST adapter integration: PASS");
  }
} catch (error) {
  const message = error?.stack || String(error);
  console.error(message);
  if (process.env.GITHUB_ACTIONS === "true") {
    console.log(
      `::error::${String(error?.message || error)
        .replace(/\n/g, " ")
        .slice(0, 800)}`,
    );
  }
  process.exitCode = 1;
} finally {
  if (proxyServer) proxyServer.close();
  if (postgrestProcess) postgrestProcess.kill("SIGTERM");
  if (workDir) await rm(workDir, { recursive: true, force: true });
}
