# Gate D — Authentication and Security Review

**Scope:** Phase Three integrated platform, backend/reliability slice.
**Baseline:** `6893a79` (Phase Two candidate) + `feat/phase-three-integrated-platform` @ `825548e`.
**Reviewer:** Axiom (backend/reliability).
**Date:** 2026-12-17.
**Status:** review complete; no production change, no secret change, no deployment.

This review covers the authentication, session, authorization and access-policy
surfaces that the event-management vertical slice depends on. It records what
was verified in source and contract tests, what is a known gap, and what was
changed in this slice.

## 1. Authentication and session

| Item | Evidence | Status |
| --- | --- | --- |
| Session token is HMAC-SHA256 signed, base64url payload, verified with WebCrypto | `src/lib/sessionToken.ts`; `sessionToken.test.ts` | VERIFIED — PASS |
| Token verification is total: malformed, truncated, wrong-signature and expired tokens return `null`, never throw | `verifySession`; contract tests | VERIFIED — PASS |
| Session cookie is `HttpOnly`, `SameSite=Lax`, `path=/`, `Secure` in production, `maxAge = SESSION_TTL_SECONDS` (12h) | `src/lib/session.functions.ts` `COOKIE_OPTIONS` | VERIFIED — PASS |
| Sign-out deletes the root-path cookie | `signOutServer` | VERIFIED — PASS |
| Role and identity are re-read from the `users` row on every request; the token role is a rendering hint only | `readSession` in `session.server.ts` | VERIFIED — PASS |
| Protected mutations derive the user id from the verified cookie, never from request input | `requireUser` in `session.functions.ts`; `currentActor` in `events.functions.ts` | VERIFIED — PASS |
| Password hashing is scrypt (N=16384, r=8, p=1, 64-byte key, 16-byte salt), self-describing format, parameter bounds enforced | `src/lib/password.ts` | VERIFIED — PASS |
| Unknown-email sign-in pays a dummy scrypt verification (timing parity) | `verifyAgainstDummy` in all three user stores | VERIFIED — PASS |
| Sign-in failure message is uniform for unknown email / wrong password | `signInArtist` | VERIFIED — PASS |
| CSRF middleware is applied to every `serverFn` request | `src/start.ts` `createCsrfMiddleware({ filter: handlerType === "serverFn" })` | VERIFIED — PASS |
| Session secret must be ≥32 chars; otherwise a random per-process secret is generated and a warning is logged (fails closed, sessions do not survive restart) | `sessionSecret()` | VERIFIED — PASS (documented gap: production must set `RADARME_SESSION_SECRET`) |

## 2. Authorization and access policies

| Item | Evidence | Status |
| --- | --- | --- |
| Event create requires an authenticated actor; `created_by` is the session user id | `createEventServer` → `requireActor()` | VERIFIED — PASS |
| Event update requires owner or admin; checked in the handler and again in every store | `canManageEvent`; `updateEvent` in D1/Node/Supabase stores | VERIFIED — PASS |
| Draft events are not listed publicly and are not readable by non-owners (returns `not-found`, not `forbidden`, to avoid confirming existence) | `listEventsServer`; `getEventServer` + `canViewEvent` | VERIFIED — PASS |
| Registration requires an authenticated actor; the user id is the session user, never request input | `registerForEventServer` → `requireActor()` | VERIFIED — PASS |
| Cancellation is scoped to the caller's own active registration | `cancelRegistration(eventId, actor.id)` | VERIFIED — PASS |
| Registration is refused for draft, not-yet-open, closed and ended events | `registrationWindow`; store checks; contract tests | VERIFIED — PASS |
| Duplicate active registration is refused by a partial unique index (`event_id, user_id WHERE status='registered'`) and by the atomic insert | migration 0001; D1/Node/Supabase stores; contract tests | VERIFIED — PASS |
| Capacity is enforced atomically: D1 uses one conditional `INSERT ... SELECT ... WHERE`; Postgres uses `register_for_event` with `SELECT ... FOR UPDATE`; Node evaluates and writes synchronously | `events.store.d1.ts`, migration 0003, `events.store.node.ts`; concurrency tests | VERIFIED — PASS (D1/Node); IMPLEMENTED — NOT VERIFIED against live Postgres |
| Capacity cannot be lowered below the active registration count | `updateEvent` invariant check; `update_event_guarded` | VERIFIED — PASS |
| RLS is enabled on `users`, `events`, `event_registrations`; no browser policies exist | migration 0001; `validate-migrations.mjs` rejects `create policy` | VERIFIED — PASS |
| Transaction functions are `security invoker`, revoked from `public`/`anon`/`authenticated`, granted only to `service_role` | migration 0003 | VERIFIED — PASS (source); not applied to any database |
| Service-role key is read only from server env (`SUPABASE_SERVICE_ROLE_KEY`), never `VITE_*`, never returned to the client | `users.server.ts`, `events.server.ts` | VERIFIED — PASS |
| Event server functions are server-only (`createServerFn`); no browser Supabase client exists | `events.functions.ts`; `events.store.supabase.ts` imports `server-only` | VERIFIED — PASS |

## 3. Findings

| # | Severity | Finding | Status |
| --- | --- | --- | --- |
| D-1 | Medium | No rate limiting on sign-in, registration, `emailIsRegistered` or event registration. Brute-force and enumeration are bounded only by scrypt cost. | OPEN — documented; requires a shared limiter (KV/D1/Postgres) before production-complete auth. Not added in this slice because it needs infrastructure the owner has not approved. |
| D-2 | Medium | Email verification is a UI gate: `verifyArtistEmail` records the flag without checking a code, and there is no mail transport. Nothing authorises on `emailVerified`. | OPEN — documented in `session.functions.ts`; no authorization decision depends on it. |
| D-3 | Low | `emailIsRegistered` is an intentional enumeration surface (boolean only). | ACCEPTED — documented; rate limiting (D-1) is the mitigation. |
| D-4 | Low | Without `RADARME_SESSION_SECRET` (≥32 chars) sessions are per-process and do not survive restart. | OPEN — deployment prerequisite; fails closed. |
| D-5 | Low | Node file stores are last-write-wins across processes; uniqueness and capacity are safe within one process only. | ACCEPTED — documented; production horizontal scale requires D1 or Postgres. |
| D-6 | Low | Supabase event store and migration 0003 have not been executed against a live Postgres database. | OPEN — requires an owner-approved staging rehearsal. |
| D-7 | Info | Event error messages are uniform and do not leak database detail; `not-found` is used for drafts to avoid existence disclosure. | VERIFIED — PASS |

## 4. Changes made in this slice

- Added `src/lib/events.core.ts` (validation, permissions, window, error vocabulary, store contract).
- Added `src/lib/events.store.d1.ts`, `events.store.supabase.ts`, `events.store.node.ts` (atomic registration, authoritative counts, ownership checks).
- Added `src/lib/events.server.ts` (runtime store selection, server-only) and `src/lib/events.functions.ts` (authenticated `createServerFn` handlers; actor from session cookie only).
- Added `supabase/migrations/0003_event_registration_transactions.sql` (`register_for_event`, `cancel_event_registration`, `update_event_guarded`; row locks; execute revoked from browser roles).
- Extended `scripts/validate-migrations.mjs` to require the transaction functions, `FOR UPDATE`, and the revoke statements, while still rejecting top-level seed `INSERT`s and browser RLS policies.
- Added contract tests: `events.core.test.ts`, `events.store.d1.test.ts`, `events.store.node.test.ts`.

No change was made to `src/lib/world/**`, `src/components/rooms/**`, the GL routes, the database decision document, or any existing auth/session file.

## 5. Verification

| Command | Result |
| --- | --- |
| `npx tsc --noEmit -p .` | PASS — no errors |
| `node scripts/validate-migrations.mjs` | PASS — 3 ordered migrations |
| `node scripts/run-contract-tests.mjs` | PASS — 203/203 |
| `npm run lint` | PASS for all new files; 6 pre-existing prettier errors remain in `src/components/rooms/*` (not touched by this slice) |
| `npm run build` | PASS — exit 0 |

## 5a. Phase Three A addendum — service-role and RLS

- **Provider control is fail-closed.** `src/lib/db.provider.ts` requires `RADARME_DB_PROVIDER=supabase` in production and throws when it is missing, invalid, or when `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are absent. Production cannot select `d1` or `node`. Covered by `src/lib/db.provider.test.ts` (10 tests).
- **Service-role credential isolation.** `SUPABASE_SERVICE_ROLE_KEY` is read only from the server environment in `users.server.ts` / `events.server.ts` via `db.provider.ts`; it is never `VITE_*` and never returned to the client. The migration credential (`RADARME_STAGING_DATABASE_URL`) is separate and is not used at runtime.
- **RLS posture unchanged.** RLS is enabled on all three tables with zero policies; `validate-migrations.mjs` rejects any `create policy`. No browser access to the service-role credential was introduced.
- **RPC privileges verified on live PostgreSQL 15.** `anon` and `authenticated` cannot execute `register_for_event`; `service_role` can; functions are `security invoker`.
- **D-6 status:** migration 0003 and the transaction functions were executed and verified against a local PostgreSQL 15 instance (35/35 checks, including 50 concurrent registrations against capacity 10). A hosted Supabase staging rehearsal remains open — no credentials were available in the sandbox.

## 6. Residual risk

- Live Postgres transaction behaviour (row-lock contention, RPC error mapping) is unverified until a staging rehearsal is approved.
- Rate limiting and real email verification remain the two production-complete auth prerequisites.
- No production migration, secret change, infrastructure provisioning, merge or deploy was performed.
