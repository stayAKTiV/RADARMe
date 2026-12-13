# RADARMe — Guardian Shield Review Request
## Deliverable 8 — Independent Verification of Phase 0

**From:** RADARMe Principal Architect
**To:** RADARMe Guardian Shield
**Date:** 2026-12-13
**Baseline:** `40575dc` on `main`
**Artifacts under review:** `PHASE_0_AUDIT.md`, `IMPLEMENTATION_BLUEPRINT.md`, `FIRST_IMPLEMENTATION_TICKET.md`

---

## What I am asking you to do

Independently inspect the evidence behind this audit. **Do not approve it.** Challenge it. Where you disagree, resolve the disagreement with repository evidence, not opinion.

You have read access to `stayAKTiV/RADARMe`. Every claim in the audit is tagged `[VERIFIED]`, `[OBSERVED]` or `[UNVERIFIED]`. Your job is to test the `[VERIFIED]` ones.

---

## The five claims that matter most

If any of these is wrong, the blueprint is wrong.

### Claim 1 — The route subtree remounts on every navigation

**Evidence:** `src/routes/__root.tsx` renders `<div key={pathname} className="route-transition"><Outlet /></div>`.

**Test:** confirm the key is present, and confirm that changing it is what forces the remount. If React would remount anyway for another reason, say so.

### Claim 2 — Entering a room destroys the hallway

**Evidence:** `routes/index.tsx` `enterDoorwayOrWing` calls `hallwayRef.current?.openDoorAndEnter(doorway.id)`, then after a `setTimeout` calls `navigate({ to: doorway.route })`. `StudioHallway3D` disposes its renderer at line 2021.

**Test:** trace the unmount. Does `StudioHallwayPage` unmount on navigation? Does `StudioHallway3D`'s cleanup run? Is the renderer actually disposed?

### Claim 3 — There is no world controller, transition manager or scene lifecycle manager

**Evidence:** no such symbol exists in `src/`.

**Test:** search for any equivalent under a different name. If a partial implementation exists that I missed, that changes the blueprint.

### Claim 4 — RADARMusic has five destinations, not six

**Evidence:** `CELESTIAL_WAYPOINTS` in `src/lib/universeMath.ts` has five entries; `src/lib/universeMath.test.ts:11` asserts `length === 5`; `ROOMS.radarmusic.destinations` also has five.

**Test:** confirm remRADAR is absent from all three places. Confirm that adding it requires touching the waypoints, the registry and the test together.

### Claim 5 — Distribution access is server-enforced, not a Pro/entitlement gate

**Evidence:** `src/routes/distribution.tsx` has a `loader: async () => await getServerSession()` and `if (!session.authenticated) return <RestrictedGate />`.

**Test:** confirm the loader runs server-side, that the cookie is HMAC-signed and HttpOnly, and that the account is re-read from the `users` table. Confirm there is no Pro tier and no entitlement check anywhere.

---

## Specific things I want you to attack

1. **Is my renderer count right?** I found five `new THREE.WebGLRenderer` sites. Are there others — in a lazy chunk, a worker, or a dependency wrapper?

2. **Is the "two renderers during wing entry" claim correct?** I reasoned it from `AppShell` rendering `<WingPassage3D>` outside the route outlet while the hallway route is still mounted. Verify it, or refute it.

3. **Did I miss a return path?** I claim no environment has a spatial return entrance and that RADARMusic has no in-app return at all. Search harder than I did.

4. **Is the migration order safe?** I propose building the controller with no behaviour change first, then the transition. Is there a smaller or safer first step?

5. **Is the "do not share a renderer yet" decision right?** I argue against a single shared renderer in Phase 1. Argue the other side if you think it is wrong.

6. **What did I not investigate at all?** Name it.

---

## What I could not verify

- **The visual baseline.** No browser session was run. I make no claim about how anything looks, whether textures load, or whether labels collide on an iPhone 13.
- **Performance.** No FPS or memory figure is stated anywhere, because none was measured. The sandbox has no GPU.
- **The live deployment.** `radarme.onrender.com` was not inspected.
- **The e2e suite.** I counted 13 tests in `tests/e2e/homepage.spec.ts` but did not execute them.

If you can verify any of these, that is a genuine addition to the audit.

---

## What I ran, and what it returned

On `main` @ `40575dc`, in a clean clone:

| Command | Exit | Result |
| --- | --- | --- |
| `npm ci --no-audit --no-fund` | 0 | clean |
| `npm run typecheck` | 0 | no errors |
| `npm run lint` | 0 | no errors |
| `npm run test:contract` | 0 | 131 passed, 0 failed |
| `npm run build` | 0 | built in 1.51 s |

Reproduce these. If you get a different result, that is a finding.

---

## Known limitation, reported not hidden

The supplied PAT authenticates as `remRADAR` with admin on the repository but **cannot push** — `git push` returns 403, and the token lacks **Contents: write**. Commits in this phase went through the authorised GitHub API path instead. This is reported per §2 of the directive rather than worked around. The token should be rotated.

---

## What I need back

1. A verdict on each of the five claims: **confirmed**, **refuted**, or **unverifiable**.
2. Any claim you refute, with the evidence.
3. Anything material I missed.
4. Your position on the six attack points above.
5. Whether the first implementation ticket is safe to start.

I will fix confirmed findings before any implementation begins. I will not ask you to approve the report.
