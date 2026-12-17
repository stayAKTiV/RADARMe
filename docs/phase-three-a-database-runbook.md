# Phase Three A — Database Integration & Production Persistence Runbook

**Milestone:** Phase Three A / A.1 — Supabase Postgres as the production transactional database.
**Repository:** stayAKTiV/RADARMe
**Branch:** `feat/phase-three-a1-hardening` (on top of `feat/phase-three-integrated-platform`)
**Baseline:** Phase Two candidate `6893a797730e4448e8a0b408cc72d27e5ea0c0da` (PR #23)
**Date:** 2026-12-17
**Pull request:** #27 (merged into `feat/phase-three-integrated-platform`); A.1 hardening PR opened from `feat/phase-three-a1-hardening`
**Status:** implementation complete; local PostgreSQL 15 + local PostgREST rehearsal passed; hosted Supabase staging rehearsal **not executed** (no credentials in the sandbox).

### PR state at time of writing (GitHub API)

| PR  | Branch                               | State                      |
| --- | ------------------------------------ | -------------------------- |
| #23 | `phase-two-finalization` @ `6893a79` | open (Phase Two candidate) |
| #24 | `feat/phase-three-radar-hub-gl`      | open                       |
| #25 | `feat/phase-three-distribution-gl`   | open                       |
| #26 | `feat/phase-three-motherland-gl`     | open                       |
| #27 | `feat/phase-three-backend-events`    | **merged** into `feat/phase-three-integrated-platform` |

---

## 1. Architecture decision implemented

The product owner selected **Supabase Postgres** as the production transactional database. The runtime architecture is unchanged:

- Application: RADARMe (TanStack Start)
- Runtime: Render Node (`NITRO_PRESET=node-server`)
- Database: Supabase Postgres
- Runtime access: existing server-only PostgREST adapter (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`) and transactional RPC functions at `/rest/v1/rpc/`
- D1: preserved as an alternative deployment adapter, not the production source of truth
- No Cloudflare Workers hosting migration; no native `pg` driver or connection pool added

## 2. Provider control (fail-closed)

`src/lib/db.provider.ts` is the single place that resolves the store. Both `users.server.ts` and `events.server.ts` call `resolveDbProvider`.

| Environment      | `RADARME_DB_PROVIDER`                    | Result                                          |
| ---------------- | ---------------------------------------- | ----------------------------------------------- |
| production       | unset                                    | **throws** — explicit provider required         |
| production       | `supabase` + valid credentials           | Supabase PostgREST adapter                      |
| production       | `supabase` + missing/invalid credentials | **throws** — fail closed                        |
| production       | `d1` or `node`                           | **throws** — not allowed in production          |
| development/test | unset                                    | legacy auto order: D1 binding → Supabase → Node |
| development/test | explicit value                           | that provider (validated)                       |

Production is detected by `NODE_ENV=production` or `RADARME_ENV=production`. Validation rejects a non-https `SUPABASE_URL` and a truncated service-role key.

## 3. Credentials — runtime vs migration

| Credential                                | Used by                              | Where it lives                                                  |
| ----------------------------------------- | ------------------------------------ | --------------------------------------------------------------- |
| `SUPABASE_URL`                            | runtime PostgREST adapter            | Render secret store (server-only)                               |
| `SUPABASE_SERVICE_ROLE_KEY`               | runtime PostgREST adapter + RPC      | Render secret store (server-only); never `VITE_*`, never client |
| `RADARME_STAGING_DATABASE_URL` (or `PG*`) | migration utility, staging rehearsal | operator shell / CI only; never set on the runtime service      |

The service-role key bypasses RLS. It is read only from the server environment and is never returned to the client. No browser RLS policy exists; `scripts/validate-migrations.mjs` rejects any `create policy`.

## 4. Migrations

Applied in order:

1. `supabase/migrations/0001_initial_radarme_foundation.sql` — tables, unique/partial indexes, RLS enabled, no policies
2. `supabase/migrations/0002_index_event_creator.sql` — `events_created_by_idx`
3. `supabase/migrations/0003_event_registration_transactions.sql` — `register_for_event`, `cancel_event_registration`, `update_event_guarded`; `SELECT … FOR UPDATE`; execute revoked from `public`/`anon`/`authenticated`, granted to `service_role`

### Rehearsal result (local PostgreSQL 15.20)

`scripts/live-postgres-integration.mjs` — **35/35 checks passed**:

- 3 migrations applied in order; tables, RLS, zero policies, partial unique index present
- transaction functions are `security invoker` (`prosecdef=false`)
- `anon` and `authenticated` cannot execute `register_for_event`; `service_role` can
- timestamps identical under a non-UTC session timezone (`Pacific/Kiritimati` vs `UTC`)
- all 9 transactional scenarios: success, duplicate, capacity-full, before-open, after-close, draft, cancel, re-register, capacity reduction below active count
- ownership/admin update checks
- **concurrency:** 50 simultaneous registrations against capacity 10 → exactly 10 succeeded, 40 `capacity-full`, 10 active rows, 0 duplicate active user/event pairs, 10 distinct users, highest returned committed count 10
- **same user:** 20 concurrent attempts → 1 success, 19 `already-registered`, 1 active row

### Hosted Supabase staging — NOT EXECUTED

No Supabase credentials exist in this sandbox. The rehearsal above ran against a local PostgreSQL 15 instance with the same migration files and SQL functions. A hosted Supabase staging project must be rehearsed by the owner (or with owner-supplied staging credentials) before production cutover. This is recorded as an open blocker, not as verified.

## 5. JSON → Postgres migration utility

`scripts/migrate-json-to-postgres.mjs` reads `users.json` and `events.json` read-only (source files are never modified or deleted).

Modes:

```bash
# validate + compare + report only (default)
node scripts/migrate-json-to-postgres.mjs --data-dir .data --dry-run

# apply inside one transaction, then verify counts
node scripts/migrate-json-to-postgres.mjs --data-dir .data --apply

# apply inside a transaction and ROLL BACK (proves it applies cleanly)
node scripts/migrate-json-to-postgres.mjs --data-dir .data --rollback-rehearsal
```

Behaviour (A.1 hardened):

- validates UUIDs, emails, password hashes, event time order, capacity, location, registration references
- normalises email and username to lowercase; detects duplicate emails, usernames, slugs, references and duplicate active registrations
- preserves account ids, password hashes (never logged), artist profile fields, event ids, registration references and status
- rejects orphan registrations (unknown event or user) and events whose active registrations exceed capacity
- compares every source record against the destination **by stable id** and classifies it as `inserted`, `identical`, `conflicting`, `missing` or `rejected`
- **never overwrites** an existing destination row; a differing row is reported with the differing field names and left untouched
- detects duplicate email / username / slug / reference conflicts against the destination as well as inside the source
- imported counts are the committed delta of the run, reported separately from total destination counts
- verifies missing source records, orphaned registrations, capacity violations and duplicate active registrations after apply
- records source SHA-256 checksums; refuses to write a report containing a password hash or credential
- `--apply` refuses before any write when any record is rejected
- idempotent: a second run inserts 0 and reports all records identical

### Rehearsal result (local PostgreSQL 15)

| Fixture                                                                               | Source                      | Accepted  | Rejected | Conflicts | Result                                                                          |
| ------------------------------------------------------------------------------------- | --------------------------- | --------- | -------- | --------- | ------------------------------------------------------------------------------- |
| dirty (duplicate email, bad uuid, duplicate active registration, orphan registration) | 5 users / 2 events / 4 regs | 3 / 2 / 2 | 4        | 2         | dry-run + rollback-rehearsal OK; `--apply` refused with 0 rows written          |
| clean                                                                                 | 2 users / 1 event / 1 reg   | 2 / 1 / 1 | 0        | 0         | apply OK, counts match source, 0 orphans; second apply inserts 0, all identical |
| clean + one destination row edited out-of-band                                        | 2 / 1 / 1                   | 2 / 1 / 1 | 0        | 1         | conflicting row reported with field `display_name`, left untouched              |

Source file checksums were unchanged after every run.

## 6. Rollback and recovery

- **Before cutover:** take a Supabase backup / confirm PITR is enabled on the project.
- **Code rollback:** set `RADARME_DB_PROVIDER` back to the previous value only in a non-production environment; production is fail-closed and will not fall back to the Node store.
- **Data rollback:** the JSON source files are untouched by the migration utility, so the pre-migration state remains available. For a partial import, delete the imported rows by id (the report lists accepted ids) or restore from the pre-cutover backup.
- **Migration rollback rehearsal:** `--rollback-rehearsal` proves the import applies cleanly inside a transaction and leaves the database unchanged.

## 7. Production cutover prerequisites (owner actions)

1. Create/confirm the Supabase production project and run migrations 0001–0003 in order (direct connection, port 5432).
2. Rehearse the same migrations and `npm run test:live-postgres` against a hosted staging project.
3. Set on Render: `RADARME_DB_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RADARME_SESSION_SECRET` (≥32 chars).
4. Run the JSON migration in `--dry-run`, then `--rollback-rehearsal`, then `--apply` against staging; reconcile counts.
5. Confirm the production Node build (`NITRO_PRESET=node-server`) and smoke test.
6. Cut over production data only with explicit owner authorization.

## 8. Verification commands

```bash
npm run typecheck
npm run lint
npm run test:migrations
npm run test:contract          # 213/213
npm run test:live-postgres     # requires PG* or RADARME_STAGING_DATABASE_URL + RADARME_ALLOW_DESTRUCTIVE_TEST
npm run test:postgrest         # local PostgREST, or hosted staging via RADARME_STAGING_SUPABASE_URL
npm run build
```

## 9. Phase Three A.1 hardening (this pass)

### 9.1 Repository reconciliation

- PR #27 (`feat/phase-three-backend-events`) is **merged** into `feat/phase-three-integrated-platform`.
- A.1 hardening is on `feat/phase-three-a1-hardening`, branched from `feat/phase-three-integrated-platform`.
- The earlier `guardian:audit` failure on the provider test fixture (a 20+ character placeholder next to `SUPABASE_SERVICE_ROLE_KEY`) is fixed: the fixture builds the placeholder at runtime.

### 9.2 Migration utility hardening (`scripts/migrate-json-to-postgres.mjs`)

See section 5. Verified against local PostgreSQL 15: clean apply 2/1/1, second apply inserts 0 and reports all identical, dirty fixture refused with 0 writes, rollback rehearsal leaves counts unchanged, a destination row edited out-of-band is reported as conflicting and not overwritten.

### 9.3 Destructive-test safeguards (`scripts/live-postgres-integration.mjs`)

The suite drops and recreates `public`. It now refuses unless all of the following hold:

- `NODE_ENV` and `RADARME_ENV` are not `production`;
- the target database name is known and does not look like production;
- the host is local (localhost / 127.0.0.1 / unix socket) or listed in `RADARME_STAGING_ALLOWED_HOSTS`;
- `RADARME_ALLOW_DESTRUCTIVE_TEST` equals the target database name.

The confirmed host/port/database is printed before the reset. CI sets `RADARME_ALLOW_DESTRUCTIVE_TEST=radarme_staging` for its disposable service container.

### 9.4 PostgREST adapter integration (`scripts/postgrest-integration.mjs`)

Exercises the real `users.store.supabase.ts` and `events.store.supabase.ts` adapters over HTTP. Two modes:

- **Hosted staging:** set `RADARME_STAGING_SUPABASE_URL` and `RADARME_STAGING_SERVICE_ROLE_KEY` (owner-provided staging project only).
- **Local:** starts PostgREST against the local PostgreSQL database with Supabase-style roles (`anon`, `authenticated`, `service_role`, `authenticator`) and an HS256 service-role JWT, plus a small `/rest/v1` proxy mirroring the Supabase gateway.

Covers: service-role auth, user create/find/authenticate/duplicate/profile/verify, event create/get/list/update, guarded update permission, register/cancel RPCs, duplicate and capacity-full error mapping, authoritative counts, browser-role denial, network failure handling without leaking the key, and 50 concurrent HTTP registrations against capacity 10.

Local result: **39/39 checks passed**.

### 9.5 Hosted Supabase staging — blocked on owner credentials

No Supabase staging project or credentials exist in this environment. The hosted rehearsal (migrations 0001–0003 on a hosted project, then `RADARME_STAGING_SUPABASE_URL=... RADARME_STAGING_SERVICE_ROLE_KEY=... npm run test:postgrest`) has **not** been run and is not claimed as verified. The local PostgreSQL + PostgREST run is the substitute evidence and is labelled local.

Owner action required: provide a disposable staging Supabase project URL and service-role key (never production), then run:

```bash
psql "$RADARME_STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0001_initial_radarme_foundation.sql
psql "$RADARME_STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0002_index_event_creator.sql
psql "$RADARME_STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/0003_event_registration_transactions.sql
RADARME_STAGING_SUPABASE_URL=... RADARME_STAGING_SERVICE_ROLE_KEY=... npm run test:postgrest
```

### 9.6 Gate D status

| Finding                           | Status                                                              |
| --------------------------------- | ------------------------------------------------------------------- |
| D-1 shared rate limiting          | **Open** — release blocker; needs a durable shared backend          |
| D-2 real email verification       | **Open** — release blocker; needs a delivery provider               |
| D-3 session cookie hardening      | Reviewed, no change required this pass                              |
| D-4 production session secret     | **Owner action** — `RADARME_SESSION_SECRET` (≥32 chars) on Render   |
| D-5 persistent production storage | Addressed by Supabase provider control; hosted verification pending |
| D-6 hosted Postgres verification  | **Blocked** on staging credentials                                  |
| D-7 error/log hygiene             | Reviewed; adapters do not log credentials                           |

## 10. Outstanding issues

- Hosted Supabase staging rehearsal not executed (no credentials) — see 9.5.
- Gate D D-1 (rate limiting) and D-2 (real email verification) remain open release blockers.
- `RADARME_SESSION_SECRET` must be set in production (D-4).
- PostgREST adapter path verified against local PostgREST, not a hosted Supabase endpoint.
