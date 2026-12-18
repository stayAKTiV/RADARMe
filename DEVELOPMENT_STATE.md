# RADARMe — Development State

**Last updated:** 2026-12-17 — Phase Two closure audit
**Implementation branch:** `phase-two-finalization`
**Starting main SHA:** `41d131446074fb158df0d680489bf705c11527a3`
**Final implementation SHA:** `4c6b7543dc578fe3bc6d72c7a5d7b8b0bade5aa0`
**Status:** PR #23 open and mergeable; NOT merged, NOT deployed. Owner review pending.
**Latest CI:** For exact SHA `a0f31296d155a99167ccfaf9466497bbe14784af`, Guardian workflows `50145161450`/`50145150356` passed and Render Node workflow `50145161689` passed. One Render check was intentionally skipped in pull-request context.

---

## What this pass did

1. **Integrated the three open PRs onto one branch** (no merges into main):
   - PR #21 (`feat/persistent-worldcontroller-integration`) — merged first. Application-level `WorldControllerProvider` + `SharedWorldRendererProvider`, removal of `key={pathname}` route remounting, route↔world state sync, validated transition lifecycle, one contract-enforced shared `WebGLRenderer` (`src/lib/world/SharedWorldRenderer.tsx`; the only file allowed to construct one, enforced by `src/lib/world/sharedRenderer.contract.test.ts`).
   - PR #20 (`feat/phase-2-doorway-transitions`, includes PR #19) — four-frames-per-bay gallery, five information boards (two positions each), `DOORWAY_GEOMETRY`-derived doorway/opening/interaction volumes, wing-door layout for 2-or-3-door wings.
2. **Fixed the wing doorway escape regression** (the PR #20 E2E failure): `beginReturn()` ignored Escape during the 2.4s entry glide, so the passage stayed open. Escape now abandons the entry animation and closes immediately (`src/components/hallway/WingPassage3D.tsx`).
3. **Durable persistence** (production runtime is the **Render Node service**, not Cloudflare):
   - `src/lib/users.store.node.ts` rewritten from in-memory Maps to a durable file-backed store: atomic write (temp file → fsync → rename), 0600 perms, path via `RADARME_DB_PATH` (file) or `RADARME_DATA_DIR` (dir, `users.json` inside), default `<cwd>/.data/users.json` (gitignored).
   - Survives restarts; re-reads when another instance writes the file (mtime/size stat check); corrupt file is parked as `.corrupt-<ts>` and the store starts empty instead of crashing; failed write-throughs roll back the in-memory index.
   - New tests: `src/lib/users.store.node.durable.test.ts` (restart survival, UNIQUE email/username across restart, corruption recovery).
   - `wrangler.json`: removed the zero-UUID D1 placeholder (dead config — production does not run on Workers; D1 store code + stub tests remain valid for a future authorized Workers deploy).
4. **RADARMusic six destinations** — added `remRADAR` (https://radarcharts.net/remradar, verified live HTTP 200 on 2026-12-17) as the sixth destination in the room registry (`rooms.ts`), route map (`routeMap.ts`), and celestial waypoints (`universeMath.ts`, STAR 06). Star labels are now **always visible** (no hover-only); measured 6/6 visible, **0 label overlaps** at iPhone 13 (390×844) and 1440×900 via Playwright bounding-box checks.
5. **Controller camera-pose memory wired** into `RadarRoomGLStage` and `RegistryRoomStage`: settled poses are saved to the `WorldController` on unmount and restored on re-entry (no replayed arrival glide). The hallway keeps its existing `hallwayState` (sessionStorage) angle/anchor restore.

## Verification record (fresh, on this branch)

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | PASS (0 errors) |
| Lint | `npm run lint` | PASS (0 errors, 5 pre-existing `react-refresh` warnings in untouched route files) |
| Migration validator | `npm run test:migrations` | PASS — ordered foundation checks, RLS/index/trigger checks, no DROP/seed |
| Contract tests | `npm run test:contract` | PASS — **147/147** (supported runner; includes 4 durable scenarios) |
| Production build | `npm run build` | PASS (cloudflare-module default preset; node-server verified via `NITRO_PRESET=node-server` in CI) |
| Full verify | `npm run verify` | PASS |
| E2E desktop + mobile | `npm run test:e2e` | PASS — **26/26** (12 chromium + 14 mobile-chromium incl. the previously failing wing-escape test) |
| remRADAR URL | `curl -L https://radarcharts.net/remradar` | HTTP 200 (2026-12-17) |
| RADARMusic labels | Playwright bounding boxes | 6/6 visible, 0 overlaps @ 390×844 and 1440×900 |

**Not physically device-tested.** iPhone 13 and narrow-Android coverage here is browser emulation only (Playwright `mobile-chromium`, iPhone 13 device descriptors). No physical device was used in this pass.

## Acceptance statuses (no false greens)

| Area | Status |
| --- | --- |
| Persistent world lifecycle | **VERIFIED — PASS** (contract-enforced single renderer; route sync + validated transitions; 145 contract + 26 E2E pass) |
| Renderer ownership | **VERIFIED — PASS**: the provider owns the sole renderer and host-level loop; stages register callbacks and do not schedule/dispose independently. |
| Spatial navigation (physical entry + return) | **VERIFIED — PASS** for Hallway→wing→Hallway and door entry (E2E). Hallway→RADARMusic→physical-return journey is implemented (white-light beam + universe stage) but the physical walk-back-to-entrance beat inside RADARMusic is **NOT VERIFIED** by an automated test. |
| Camera pose preservation | **VERIFIED — PASS** for hallway (sessionStorage) + GL rooms (controller). RADARMusic orbital camera is not yet controller-tracked. |
| Recovery (refresh/deep links/interrupted) | **VERIFIED — PASS** at controller level (`useSyncWorldRoute` cancel/recover; `worldController.test.ts`); refresh/deep-link E2E not added this pass. |
| Gallery geometry | **VERIFIED — PASS** (4 frames/bay, 5 bays, 20 slots, 5 boards × 2 positions; contract-tested) |
| Artwork | **IMPLEMENTED — NOT COMPLETE**: 20 slots hang only **9 unique approved assets** (owner set has nine). Declared in `GALLERY_ASSET_SHORTFALL` (`src/config/hallwayWallArt.ts`) and machine-checked by contract test. **Owner must supply 11 more approved assets.** |
| Doorway escape regression | **VERIFIED — PASS** (E2E, desktop + mobile) |
| Durable persistence | **VERIFIED — PASS** in code + tests (restart survival). **PRODUCTION CAVEAT:** Render must mount a persistent disk and set `RADARME_DB_PATH`/`RADARME_DATA_DIR`, otherwise the default `.data` path is ephemeral. Owner action required. |
| Authentication / authorization | **VERIFIED — PASS** (server-side session re-read per call; forged cookie/localStorage rejected — E2E). Sessions use `RADARME_SESSION_SECRET`; without it a per-process random secret is used (fails closed, but sessions do not survive restarts). **Owner should set the secret in Render env.** |
| RADARMusic six destinations | **VERIFIED — PASS** |
| RADAR Room | **VERIFIED — PASS** (GL stage: TV, vinyl, boombox, telephone→Mochi, portrait; /media full-bleed) |
| RADAR Hub / MotherLand / Distribution immersive conversion | **NOT STARTED** — these render as functional DOM application routes from the registry (submissions, community, restricted studio with server-side gating); converting them to GL stages remains. No fake 3D shells were added. |
| Mobile / HUD | **VERIFIED — PASS** by emulation (portrait fit, Mochi, touch camera controls, safe areas — E2E). Physical-device testing **NOT DONE**. Audio/YouTube iframe only mounts on explicit user gesture. |
| Independent review | **NOT STARTED** — awaiting Manus. |

## Deployment reality (audited, corrected from earlier assumptions)

- Production runs on **Render** (Node, `node-server` preset, `radarme.onrender.com`), auto-deploys from `main`.
- Cloudflare Workers config (`wrangler.json`, cloudflare-module build) is maintained as the secondary target; **no D1 database exists** — the placeholder was removed. Do not deploy to Workers without provisioning real resources first.
- There is no staging environment beyond the Render service itself.

## Blockers / owner actions required

1. **Eleven approved artwork assets** for gallery frames 10–20 (or accept the documented rotation permanently).
2. **Render persistent disk** + `RADARME_DB_PATH` (or `RADARME_DATA_DIR`) env var for durable production persistence; then **restart the service once** and verify a pre-restart account still signs in.
3. **Set `RADARME_SESSION_SECRET`** in Render env for restart-surviving sessions.
4. No merge to `main`, no deploy, and no PR merge without product-owner approval (remRADAR).

## Exact next steps for Manus (integration lead)

1. Re-run the current release gates on `phase-two-finalization` independently — do not trust this document's results.
2. Review the PR #21 shared-renderer caveat above: decide whether the controller-owned rAF loop (single `requestAnimationFrame` driving the active scene) replaces per-stage loops.
3. Add refresh/deep-link and Hallway→RADARMusic→physical-return E2E coverage.
4. Verify mobile on a physical iPhone 13 / low-end Android; record device model + OS.
5. Reconcile with PR owners (leave PRs #19/#20/#21 open until this branch is accepted, then close with a reference to this branch).
6. Run the security review (auth, entitlements on /distribution, secret handling) against the integrated branch.
7. Prepare the release-candidate PR; obtain owner approval before any merge or deploy.

## Phase Two closure addendum

The authoritative candidate is PR #23 on `phase-two-finalization`. PR #22 is an ancestor of PR #23 and its implementation commits are represented there. Older overlapping PRs remain open for owner disposition. The supported durable test command is `npm run test:contract`; no standalone Vitest command is claimed as passing. The Node JSON store remains single-instance crash-safe but multi-instance last-write-wins; production horizontal scaling requires D1 or a transactional database-backed store. Supabase live connectivity, production migration execution, physical-device testing, and deployment remain `NOT VERIFIED`.

---

## Phase Three integration addendum (2026-12-17)

**Integration branch:** `feat/phase-three-integrated-platform` (off `phase-two-finalization` @ `6893a79`, PR #23 head).
**Status:** release-candidate stage. NOT merged to `main`, NOT deployed. Owner approval pending.

### What landed on the integration branch

- PR #24 (`9999c50`) → cherry-picked as `6cde41c`: registry-driven RADAR Hub GL stage on `/hub`.
- PR #25 (`6a39d97`) → cherry-picked as `99bcb18`: registry-driven Distribution Services GL stage on `/distribution` (server session gate preserved; lazy stage after the gate).
- PR #26 (`47d0396`) → cherry-picked as `1e6e740`: registry-driven MotherLand GL stage on `/motherland`.
- `825548e`: B2 — duplicate Escape listeners removed from the three stage wrappers (RegistryRoomStage owns Escape-to-return); B6 — `test-results/.last-run.json` untracked and Playwright state ignored.
- `d51c1af`: B4 — DistributionStage keeps release submission, catalogue, orders and account reachable as real routes; states DSP delivery and RADARKit are not live. Integration report at `docs/PHASE_THREE_INTEGRATION.md`.

### Verification on the integration branch

| Check | Result |
| --- | --- |
| `npm ci` | PASS |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS (0 errors, 5 pre-existing warnings) |
| `npm run test:migrations` | PASS (2 ordered migrations) |
| `npm run test:contract` | PASS — 187/187 |
| `npm run guardian:audit` | PASS (490 tracked files) |
| `npm run build` | PASS |
| `npm run test:e2e` (hub, distribution, motherland) | PASS — 28/28 (desktop + mobile-chromium) |

### Acceptance statuses (Phase Three slice)

| Area | Status |
| --- | --- |
| Branch integration | **VERIFIED — PASS** (3 cherry-picks, no conflicts, PR branches untouched) |
| Shared world (renderer/lifecycle) | **VERIFIED — PASS** (contract + Guardian) |
| Navigation (hub/distribution/motherland) | **VERIFIED — PASS** (E2E desktop + mobile emulation) |
| Distribution server-side access | **VERIFIED — PASS** (contract + E2E unauthenticated gate) |
| Distribution release workflows (B4) | **IMPLEMENTED — NOT VERIFIED** by E2E (contract-tested) |
| MotherLand environment/route | **VERIFIED — PASS** |
| Backend transactional slice (Gate C) | **NOT STARTED** in this slice — owned by ICARUS |
| Database decision document (Gate C) | **NOT STARTED** in this slice — owned by Oxford |
| Authentication hardening (Gate D) | **NOT STARTED** in this slice — owned by ICARUS |
| Mobile physical-device validation | **NOT VERIFIED** (browser emulation only) |
| Deployment | **NOT VERIFIED** — no deploy performed |
