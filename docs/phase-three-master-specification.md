# RADARMe Phase Three Master Specification

**Directive:** Close Phase Two properly. Protect the architecture. Verify the platform. Prepare Phase Three.
**Status:** `NOT STARTED` — specification only; no unrestricted feature expansion authorized.

## Objective

Turn the Phase Two shell into a verifiable platform without breaking the shared renderer, truthful route registry, server authorization boundary, or owner-controlled release process.

## Workstream A — backend foundation

1. Select D1 or Supabase Postgres as the production transactional store; do not horizontally scale the JSON store.
2. Keep account reads/writes behind the existing store interface. Add migration rehearsal, rollback, uniqueness, and restart evidence before switching production.
3. Add server-only event repository methods for create, list, update, and registration. Registration must call one transaction/RPC that authenticates the actor, locks or atomically checks capacity, rejects duplicates, inserts the registration, and returns the committed count.
4. Add reviewed RLS policies only if the access model is explicit. Service-role access remains server-only.
5. Add rate limiting and real email verification before production-complete auth status.

**Acceptance:** controlled tests cover authorization, uniqueness, capacity boundary, duplicate registration, concurrent registration, rollback, and error mapping; live integration is recorded separately from mocks.

## Workstream B — immersive environments

Convert Hub, Distribution Services, and MotherLand only when each route has real data and interaction contracts. Do not add fake 3D shells. Continue to use the single shared renderer/provider and controller-owned transitions. Every new stage must register frame work through the host and must not construct/dispose a renderer or schedule its own loop.

**Acceptance:** route registry, deep links, keyboard/touch, reduced motion, accessibility fallback, resize/DPR, interrupted transitions, and mobile/desktop browser evidence pass with no duplicate renderer.

## Workstream C — RADARKit integration contract

RADARKit remains a pending external destination until the owner signs a contract covering endpoint/authentication, artist identity, submission payload/schema, idempotency key, status polling/webhooks, retries/timeouts, privacy/data retention, failure UX, and rollback/disable behavior. Never expose service credentials to the browser.

**Acceptance:** contract tests use a controlled provider; no hallway door or “live” label appears before the provider is approved and operationally verified.

## Dependencies and ownership

- Product owner: approve topology, scope, gallery decision, RADARKit contract, release and migration windows.
- Backend owner: schema/RPC/repository, RLS, migration rehearsal, concurrency tests.
- Experience owner: immersive room requirements, accessibility and responsive acceptance.
- Release owner: protected main, CI requirements, tag/deploy/rollback evidence.
- Independent reviewer: security, authorization, migration and concurrency review.

## Milestones

1. **M3.0 decision gate:** approve topology and contracts; no code expansion.
2. **M3.1 transaction foundation:** migrations, repository/RPC, RLS, controlled concurrency tests.
3. **M3.2 account and event integration:** staging rehearsal, auth/event E2E, observability.
4. **M3.3 immersive conversion:** one route at a time, preserving DOM/accessibility fallback.
5. **M3.4 RADARKit pilot:** controlled provider, idempotency and failure testing.
6. **M3.5 release:** independent review, protected-main checks, migration approval, rollback rehearsal, production evidence.

## Non-goals

No production data migration, live Supabase switch, secret change, branch-protection change, mass route redesign, or removal of truthful DOM boundaries is included in this specification.
