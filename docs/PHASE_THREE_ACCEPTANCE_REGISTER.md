# RADARMe — Phase Three Acceptance Register

**Branch:** `feat/phase-three-integrated-platform`
**Baseline:** Phase Two candidate `6893a79` (PR #23)
**Status:** release-candidate stage — no merge to `main`, no deploy, owner approval pending.
**Date:** 2026-12-17

Status vocabulary: NOT STARTED / IN PROGRESS / BLOCKED / IMPLEMENTED — NOT VERIFIED /
VERIFIED — PASS / VERIFIED — FAIL / ACCEPTED BY PRODUCT OWNER.

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Branch integration — commit graph and conflict resolution | **VERIFIED — PASS** | `feat/phase-three-integrated-platform` off `6893a79`; PR #24/#25/#26 cherry-picked cleanly (`6cde41c`, `99bcb18`, `1e6e740`); no conflicts; PR branches untouched; `main` untouched. See `docs/PHASE_THREE_INTEGRATION.md` §1. |
| 2 | Shared world — renderer and lifecycle contracts | **VERIFIED — PASS** | `npm run test:contract` (205/205) incl. `sharedRenderer.contract.test.ts`, `worldController.test.ts`; `npm run guardian:audit` enforces one `new THREE.WebGLRenderer`, one rAF loop, no stage-owned disposal. |
| 3 | Navigation — desktop/mobile E2E | **VERIFIED — PASS** | `npx playwright test` full suite: 54/54 after the hydration fix (desktop + mobile-chromium). Hub 36, distribution 8, motherland 10. |
| 4 | Hub — functional destinations and return | **VERIFIED — PASS** | `tests/e2e/radar-hub.spec.ts`; `radarHubStage.contract.test.ts`. |
| 5 | Distribution — server-side access tests | **VERIFIED — PASS** | `src/routes/distribution.tsx` loader `getServerSession` + `!session.authenticated` early return; stage lazy-loaded only after the gate; `distributionStage.contract.test.ts`; `tests/e2e/distribution-gl.spec.ts` unauthenticated case asserts no canvas. |
| 6 | MotherLand — environment and route verification | **VERIFIED — PASS** | `ROOMS.motherland` registry definition preserved; `motherLandStage.contract.test.ts`; `tests/e2e/motherland-gl.spec.ts` (10/10). |
| 7 | Backend — transaction and persistence tests | **VERIFIED — PASS** (local) | ICARUS slice merged: `supabase/migrations/0003_event_registration_transactions.sql`, `src/lib/events.*`, `events.store.node.test.ts`, `events.store.d1.test.ts`, `events.core.test.ts`; `npm run test:contract` 205/205; `npm run test:migrations` 3 ordered migrations. Hosted Supabase staging rehearsal **NOT VERIFIED** (no credentials). |
| 8 | Authentication — security and recovery tests | **IMPLEMENTED — NOT VERIFIED** | `docs/gate-d-auth-security-review.md`; contract tests in the merged slice. No live email delivery or hosted session test was run in this sandbox. |
| 9 | Database — migration and concurrency evidence | **VERIFIED — PASS** (local PostgreSQL 15 rehearsal) | `docs/phase-three-a-database-runbook.md`; `scripts/live-postgres-integration.mjs`; `scripts/migrate-json-to-postgres.mjs`. Hosted Supabase staging **NOT VERIFIED**. |
| 10 | Mobile — safe-area and interaction evidence | **IMPLEMENTED — NOT VERIFIED** | Browser emulation (mobile-chromium) passes; physical iPhone validation **NOT VERIFIED**. |
| 11 | Performance — renderer, cache and memory measurements | **NOT STARTED** | No runtime measurement harness was run in this slice. |
| 12 | Deployment — actual runtime evidence | **NOT VERIFIED** | No deploy performed; Render Node bundle built locally (`npm run build`). |
| 13 | B4 — Distribution release-management workflows | **IMPLEMENTED — NOT VERIFIED** | `DistributionStage` workspace panel links to `/hub/distribution`, `/network/artists`, `/hub/orders`, `/settings`; contract-tested; no dedicated E2E yet. |
| 14 | B6 — repository hygiene | **VERIFIED — PASS** | `test-results/.last-run.json` untracked; Playwright state ignored. |

## Verification commands run on the integration branch

| Command | Result |
| --- | --- |
| `npm ci` | PASS |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS (0 errors, 5 pre-existing warnings) |
| `npm run test:migrations` | PASS (3 ordered migrations) |
| `npm run test:contract` | PASS — 205/205 |
| `npm run guardian:audit` | PASS — 507 tracked files |
| `npm run build` | PASS |
| `npm run test:e2e` | PASS — 54/54 (desktop + mobile-chromium) |

## Open items for the product owner

1. Approve the Supabase Postgres production topology (decision recorded in
   `docs/phase-three-a-database-runbook.md`; no infrastructure provisioned).
2. Rehearse the hosted Supabase staging project with owner-supplied credentials.
3. Physical iPhone validation of the HUD safe-area requirements.
4. Performance budget measurement harness.
5. Review and merge the integration PR (not merged, not deployed).
