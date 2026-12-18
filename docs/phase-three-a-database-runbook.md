# Phase Three A — Database Integration & Production Persistence Runbook

**Milestone:** Phase Three A — Supabase Postgres as the production transactional database.
**Repository:** stayAKTiV/RADARMe
**Branch:** `feat/phase-three-backend-events` (on top of `feat/phase-three-integrated-platform`)
**Baseline:** Phase Two candidate `6893a797730e4448e8a0b408cc72d27e5ea0c0da` (PR #23)
**Date:** 2026-12-17
**Pull request:** #27 — https://github.com/stayAKTiV/RADARMe/pull/27 (base `feat/phase-three-integrated-platform`)
**Tested commit SHA:** `ffdc5f6b2fd77c0937d1f9d331fe262cd7a89e1f`
**Status:** implementation complete; local PostgreSQL 15 rehearsal passed; hosted Supabase staging rehearsal **not executed** (no credentials in the sandbox).

### PR state at time of writing (GitHub API)

| PR | Branch | State |
| --- | --- | --- |
| #23 | `phase-two-finalization` @ `6893a79` | open (Phase Two candidate) |
| #24 | `feat/phase-three-radar-hub-gl` | open |
| #25 | `feat/phase-three-distribution-gl` | open |
| #26 | `feat/phase-three-motherland-gl` | open |
| #27 | `feat/phase-three-backend-events` | open (this slice) |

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

| Environment | `RADARME_DB_PROVIDER` | Result |
| --- | --- | --- |
| production | unset | **throws** — explicit provider required |
| production | `supabase` + valid credentials | Supabase PostgREST adapter |
| production | `supabase` + missing/invalid credentials | **throws** — fail closed |
| production | `d1` or `node` | **throws** — not allowed in production |
| development/test | unset | legacy auto order: D1 binding → Supabase → Node |
| development/test | explicit value | that provider (validated) |

Production is detected by `NODE_ENV=production` or `RADARME_ENV=production`. Validation rejects a non-https `SUPABASE_URL` and a truncated service-role key.

## 3. Credentials — runtime vs migration

| Credential | Used by | Where it lives |
| --- | --- | --- |
| `SUPABASE_URL` | runtime PostgREST adapter | Render secret store (server-only) |
| `SUPABASE_SERVICE_ROLE_KEY` | runtime PostgREST adapter + RPC | Render secret store (server-only); never `VITE_*`, never client |
| `RADARME_STAGING_DATABASE_URL` (or `PG*`) | migration utility, staging rehearsal | operator shell / CI only; never set on the runtime service |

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
# validate + report only (default)
node scripts/migrate-json-to-postgres.mjs --data-dir .data --dry-run

# apply inside one transaction, then verify counts
node scripts/migrate-json-to-postgres.mjs --data-dir .data --apply

# apply inside a transaction and ROLL BACK (proves it applies cleanly)
node scripts/migrate-json-to-postgres.mjs --data-dir .data --rollback-rehearsal
```

Behaviour:

- validates UUIDs, emails, password hashes, event time order, capacity, location, registration references
- normalises email and username to lowercase; detects duplicate emails, usernames, slugs, references and duplicate active registrations
- preserves account ids, password hashes (never logged), artist profile fields, event ids, registration references and status
- rejects orphan registrations (unknown event or user) and events whose active registrations exceed capacity
- `--apply` refuses before any write when any record is rejected
- idempotent: `on conflict (id) do nothing`; re-running does not duplicate rows
- writes a reconciliation report (`migration-report.json` by default)

### Rehearsal result (local PostgreSQL 15)

| Fixture | Source | Accepted | Rejected | Conflicts | Result |
| --- | --- | --- | --- | --- | --- |
| dirty (duplicate email, bad uuid, duplicate active registration, orphan registration) | 5 users / 2 events / 4 regs | 3 / 2 / 2 | 4 | 2 | dry-run + rollback-rehearsal OK; `--apply` refused with 0 rows written |
| clean | 2 users / 1 event / 1 reg | 2 / 1 / 1 | 0 | 0 | apply OK, counts match source, 0 orphans; second apply idempotent (still 2/1/1) |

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
npm run test:live-postgres     # requires PG* or RADARME_STAGING_DATABASE_URL
npm run build
```

## 9. Outstanding issues

- Hosted Supabase staging rehearsal not executed (no credentials).
- Gate D D-1 (rate limiting) and D-2 (real email verification) remain open release blockers.
- `RADARME_SESSION_SECRET` must be set in production (D-4).
- Supabase PostgREST adapter path was exercised only through the SQL functions and contract tests, not against a live Supabase endpoint.
