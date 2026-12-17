# Backend and Security Report

## Authentication

`session.server.ts` is server-only. Sessions are signed with `RADARME_SESSION_SECRET` when it is at least 32 characters; otherwise a random per-process secret is generated and a warning is emitted. Cookies are HttpOnly, SameSite=Lax, path `/`, Secure in production, and expire using `SESSION_TTL_SECONDS`. Sign-out deletes the root-path cookie. Verification re-reads the user row, so revoked/deleted users do not retain authorization. Protected mutations derive the user ID from the verified cookie, not request input. Distribution is server-gated; forged localStorage/cookie paths are covered by E2E.

**Production status:** `NOT VERIFIED` until a stable secret and deployed restart-survival check are recorded.

## Persistence

D1 is preferred, opt-in Supabase is second, and the Node file store is fallback. The Node store writes a same-directory temporary file, fsyncs, renames atomically, uses mode `0600`, reloads on file change, parks corrupt JSON, and rolls back failed write-through operations. Contract tests cover restart survival, uniqueness across restart, profile/onboarding persistence, and corruption recovery.

The store is not multi-instance transaction-safe. Concurrent writers can lose updates and race uniqueness checks. This is documented, not “fixed” with an unsafe lock. Production horizontal scale requires D1 or a database-backed transaction/unique-constraint design.

## Supabase foundation

Migrations create users, events, and event_registrations with constraints, indexes, updated-at trigger, and RLS enabled. No policies are intentionally present: browser access remains blocked until authorization rules are separately reviewed. The server-only account adapter uses PostgREST service-role access and controlled mocks; live Supabase was not connected.

Event repository/API/registration functionality is **NOT STARTED**. Capacity-sensitive registration must be implemented as an authenticated server endpoint calling a transaction or server-side RPC that locks/checks capacity and inserts atomically. A client-side count followed by insert is prohibited.

## Security follow-up

Add rate limiting and a real email-verification code/transport before treating enumeration and verification surfaces as production-complete. Keep the service-role key server-only and never add `VITE_*` aliases.
