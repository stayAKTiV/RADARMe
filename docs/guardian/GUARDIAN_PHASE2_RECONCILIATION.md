# Guardian Phase 2 — PR #31 Reconciliation Report

Date: current build session. Authoritative baseline: `main` at `b2d02db`
(“merge: phase three corrective implementation”).

## 1. Repository state at audit time

- `main` carries the complete Phase Three integrated platform: GL rooms,
  registry-driven environments, Supabase/PostgREST persistence
  (`src/lib/db.provider.ts`, `src/lib/events.store.supabase.ts`,
  `src/lib/users.store.supabase.ts`), security controls
  (migration `0004_security_controls.sql`, server-side rate limiting), the
  shared 3D renderer stack (`src/lib/world/`), and the Guardian CI gate
  (`.github/workflows/radarme-guardian.yml` running `npm run guardian:audit`
  plus typecheck, lint, migration validation, contract tests and build).
- PR #31 (`vibe/guardian-core-a74294`, head `982ac87`) is a single squashed
  commit containing only `src/guardian/*` and `docs/guardian/*`.
- Divergence measured: PR #31 is **60 commits behind main** (merge base
  `41d1314`). It does **not** modify any file main has changed since.

## 2. Reconciliation findings

| Finding                                                                                                                                                           | Decision                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guardian modules are fully disjoint from current-main changes (0 colliding files)                                                                                 | Transplanted verbatim onto a fresh branch from current main; no rebase of published history                                                                                           |
| Permission gate validates approval records but never authenticates the approver, never expires approvals, scope is an unchecked free string, no replay protection | Corrected in Stage A (see §3)                                                                                                                                                         |
| Regression waivers are accepted but `RegressionGuard.compare()` never consults them — release readiness silently ignores waivers                                  | Corrected in Stage A                                                                                                                                                                  |
| Waiver acceptance required only a non-empty evidence array — no authenticated approval                                                                            | Corrected in Stage A                                                                                                                                                                  |
| Cache policy plans expired/stale deletion only; no quota-recovery computation, no LRU/active/protected entry classes                                              | Corrected in Stage A                                                                                                                                                                  |
| Persistence is an `InMemoryStateStore` stand-in                                                                                                                   | Replaced by a durable Supabase PostgREST adapter (Stage B) using the established `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` server env, plus migration `0005_guardian_operations.sql` |
| Tool registry is descriptive (`GUARDIAN_TOOLS` metadata only, no handlers)                                                                                        | Rebuilt as an executable, allowlisted registry with schemas, timeouts, retry budgets and verification handlers (Stage A/B)                                                            |
| No server runtime, webhook endpoint, incidents, or dashboard                                                                                                      | Implemented in Stages B–E                                                                                                                                                             |

## 3. Existing application code that must not be replaced

Everything outside `src/guardian/` is treated as authoritative product code.
Guardian integrates through these read-only observation points only:

- `src/lib/appCache.ts` — cache instrumentation (statistics added, behaviour
  preserved; eviction order unchanged).
- `src/lib/world/` — resource lifecycle statistics read from
  `resourceManager` counters; Guardian never creates a second renderer.
- `src/lib/db.provider.ts` / Supabase stores — Guardian reuses the same
  configuration discipline (`@tanstack/react-start/server-only`, service-role
  key from server env only).
- `src/server.ts` — the single integration seam for webhook ingestion and
  runtime bootstrap; the TanStack request pipeline is untouched.

## 4. Dependencies and migrations

- No new npm dependencies. Webhook HMAC, approvals and persistence use
  existing platform primitives (Web Crypto, PostgREST).
- New migration `supabase/migrations/0005_guardian_operations.sql` adds
  Guardian operational tables with RLS enabled and no public policies
  (service-role access only), consistent with migration `0004`.
- Required configuration (owner must provision; none assumed to exist):
  `GUARDIAN_WEBHOOK_SECRET` (GitHub webhook HMAC secret),
  `GUARDIAN_OWNER_IDENTITIES` (trusted owner identities able to approve
  privileged operations). Without them Guardian runs, ingests nothing and
  approves nothing — it fails closed.
