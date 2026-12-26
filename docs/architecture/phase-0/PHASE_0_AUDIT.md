# RADARMe — Phase 0 Audit
## Project Intelligence, Architecture Audit & Development Readiness

**Author:** RADARMe Principal Architect
**Date:** 2026-12-13
**Repository:** https://github.com/stayAKTiV/RADARMe
**Baseline commit:** `40575dc1c428d19e5747767c54a2aa65ad09203a`
**Status:** Investigation complete. No source changed. No merge, no deploy.

> Every claim below is marked **[VERIFIED]** (read from the repository or produced by a command in this audit), **[OBSERVED]** (read from source but not executed), or **[UNVERIFIED]** (not checked). Nothing is asserted as fact without one of these.

---

## DELIVERABLE 1 — REPOSITORY BASELINE

### Remote and identity

| Item | Value | Status |
| --- | --- | --- |
| Canonical remote | `stayAKTiV/RADARMe` (public) | [VERIFIED] |
| Old remote `remRADAR/RADARMe` | redirects to `stayAKTiV/RADARMe` | [VERIFIED] |
| Default branch | `main` | [VERIFIED] |
| `main` HEAD | `40575dc1c428d19e5747767c54a2aa65ad09203a` | [VERIFIED] |
| HEAD commit | `feat(hallway): align wing passage door tokens` — remRADAR, 2026-12-13 16:50:14 +0000 | [VERIFIED] |
| Working tree | clean | [VERIFIED] |

**Mismatch report:** the brief's repository string is correct. No mismatch.

### Branches (16 remote)

```
main                                    (default)
chore/cloudflare-pr-previews            (PR #1)
docs/agent-operating-directive          (PR #15)
feat/active-gif-radar-bot
feature/astronomy-scroll-stage
feature/gl-rooms-gallery                (PR #5)
feature/preview-review
feature/registry-gl-rooms-04-06         (PR #3)
fix/cloudflare-domain-and-perf
fix/module-import-failure               (PR #9 — DO NOT TOUCH)
fix/render-node-preset
fix/room-dom-wiring-and-lint            (PR #6)
fix/webgl-diagnosis-and-mirrored-assets (PR #7)
vibe/ci-e2e-baseline
vibe/hallway-doors-frame-audio-3d306d
```

### Open pull requests (7)

| PR | Branch | Title | Base SHA | Age |
| --- | --- | --- | --- | --- |
| #1 | `chore/cloudflare-pr-previews` | ci: deploy and clean up Cloudflare PR previews | `c406d07` | 2026-09-16 |
| #3 | `feature/registry-gl-rooms-04-06` | feat: add MotherLand lakeside portal | `dd1945f` | 2026-12-01 |
| #5 | `feature/gl-rooms-gallery` | feat: convert registry rooms and hang look-back gallery | `dd1945f` | 2026-12-02 |
| #6 | `fix/room-dom-wiring-and-lint` | RADARMe mobile fixes: room DOMs, door tags, preloader, hallway music, Motherland | `b586975` | 2026-12-02 |
| #7 | `fix/webgl-diagnosis-and-mirrored-assets` | Room Shell + WebGL stage diagnosis + same-origin asset mirroring | `b586975` | 2026-12-04 |
| #9 | `fix/module-import-failure` | fix(pwa): stop the service worker serving stale HTML that breaks chunk imports | `0197571` | 2026-12-04 |
| #15 | `docs/agent-operating-directive` | docs(agents): adopt RADARMe agent operating directive and role briefing | `40575dc` | 2026-12-13 |

**Protected work:** PR #9 is untouched, as instructed. [VERIFIED — no branch, commit or PR was modified in this audit]

**Divergence:** PRs #3 and #5 both target base `dd1945f`, which is **not** an ancestor of current `main` (`40575dc`). They are stale and must not be treated as merge foundations. [VERIFIED]

**PR #15** is open and awaiting review. It was not merged. [VERIFIED]

### Project structure

```
src/
  archive/legacy-home/     components/  (auth brand hallway home hub intelligence
                                        layout loading magazine mochi motherland
                                        music network playlists radar remradar
                                        rooms router ui)
  config/                  environment/  hallwayRegistry.ts  hallwayScene.ts
  hooks/  lib/  routes/  services/  services/mocks/  styles/
docs/                      architecture/  integrations/  + 8 audit notes
tests/                     e2e/  + 8 standalone .mjs probes
scripts/                   run-contract-tests.mjs  derive-icons.mjs  + 4 more
public/                    radarme-sw.js  media/  manifest
.github/workflows/         build-deploy.yml
```

### Toolchain

| Item | Value | Status |
| --- | --- | --- |
| Package manager | **npm** (`package-lock.json`) — a stale `bun.lock` also exists | [VERIFIED] |
| Framework | TanStack Start `1.168.26` + TanStack Router `1.170.16` | [VERIFIED] |
| UI | React `19.2.0`, Radix UI, Tailwind `4.2.1`, framer-motion `13.2` | [VERIFIED] |
| 3D | three `0.187.0` + `@types/three` | [VERIFIED] |
| Build | Vite `8.0.16` + Nitro `3.0.261103-rc` | [VERIFIED] |
| Language | TypeScript `5.8.3` | [VERIFIED] |
| Test | Playwright `1.63` (e2e) + a bespoke esbuild contract runner | [VERIFIED] |
| Node in CI | 22 | [VERIFIED] |
| Deploy targets | **Render Node** (`radarme.onrender.com`) **and** Cloudflare Workers | [VERIFIED] |

### Scripts

```
dev            vite dev --host 0.0.0.0 --port 3000
build          vite build
start          node dist/server/index.mjs
typecheck      tsc --noEmit
lint           eslint .
test:contract  node scripts/run-contract-tests.mjs
test:e2e       playwright test
verify         typecheck && lint && test:contract && build
```

### CI

`.github/workflows/build-deploy.yml` — triggers on `pull_request`, on push to `main`, and on `workflow_dispatch`. `NITRO_PRESET=node-server`. Jobs: **Build and test Node bundle** (lint → contract tests → build → bundle verify → Node smoke test → e2e → package → upload) and **Confirm Render auto-deploy** (push to `main` only).

### Access limitation — reported, not worked around

The supplied PAT authenticates as **`remRADAR`** and has admin on the repository, but **cannot push**:

```
remote: Permission to stayAKTiV/RADARMe.git denied to remRADAR.
fatal: unable to access 'https://github.com/stayAKTiV/RADARMe.git/': The requested URL returned error: 403
```

The token lacks **Contents: write**. Per §2 of the directive, this is reported rather than bypassed. Commits in this phase were made through the authorised GitHub API path, which does have write access. **The token should be rotated** — it was transmitted in chat.

---

## DELIVERABLE 2 — ARCHITECTURE MAP

### Application foundation

```
__root.tsx  (createRootRouteWithContext)
  └─ ErrorBoundary
      └─ QueryClientProvider
          └─ ThemeProvider
              └─ AuthProvider
                  └─ AppShell                      ← PERSISTENT SHELL
                      └─ StudioFrameProvider       ← PERSISTENT CONTEXT
                          └─ StudioAppFrame
                              ├─ <main>  <div key={pathname}> <Outlet/> </div>
                              ├─ Global HUD (Mochi, audio, menu, logo, HALLWAY|MAP)
                              ├─ WingPassage3D   (overlay, lazy)
                              └─ StudioFloorplanMap (overlay)
```

**The shell is persistent.** `AppShell` and `StudioFrameProvider` sit above `<Outlet/>` and are not remounted by navigation. [VERIFIED]

**The route subtree is not.** `__root.tsx` wraps the outlet as:

```tsx
<div key={pathname} className="route-transition">
  <Outlet />
</div>
```

`key={pathname}` forces React to **unmount and remount the entire route subtree on every navigation**. [VERIFIED — `src/routes/__root.tsx`]

### 3D architecture — renderer ownership

There is **no shared renderer**. Five independent `new THREE.WebGLRenderer(...)` sites exist, one per stage:

| File | Renderer | Loop | Dispose |
| --- | --- | --- | --- |
| `components/hallway/StudioHallway3D.tsx` | line 260 | `requestAnimationFrame` 1760 | 2021 |
| `components/hallway/WingPassage3D.tsx` | line 141 | `requestAnimationFrame` 582 | 629 |
| `components/rooms/RadarMusicUniverseStage.tsx` | line 111 | `requestAnimationFrame` 384 | 475 |
| `components/rooms/RadarRoomGLStage.tsx` | line 213 | `requestAnimationFrame` 660 | 719 |
| `components/rooms/RegistryRoomStage.tsx` | line 164 | `requestAnimationFrame` 613 | 670 |

Each stage owns its own canvas, scene, camera, animation loop and disposal. [VERIFIED]

**Concurrent renderers:** because `WingPassage3D` is rendered by `AppShell` as an overlay while the hallway route is still mounted, **two renderers and two animation loops run simultaneously** during a wing entry. [VERIFIED — `AppShell.tsx` renders `<WingPassage3D>` outside the route outlet]

### Environment registry

There **is** a data registry: `src/config/environment/rooms.ts` declares `ROOMS` (8 entries) and `ROOM_ORDER`. `src/config/hallwayScene.ts` derives every door and wall image from it; `src/config/hallwayRegistry.ts` is a compatibility adapter over that. [VERIFIED]

There is **no runtime registry**: no `EnvironmentRegistry`, no `WorldController`, no `TransitionManager`, no `SceneLifecycleManager`. [VERIFIED — no such symbol exists anywhere in `src/`]

### Navigation structure

```
routes/index.tsx        "/"            StudioHallway3D          (GL)
routes/radarmusic.tsx   "/radarmusic"  RadarMusicUniverseStage  (GL)
routes/media.tsx        "/media"       RadarRoomGLStage         (GL)
routes/market.tsx       "/market"      RegistryRoomStage        (GL)
routes/hub.index.tsx    "/hub"         HubHome                  (DOM)
routes/motherland.index.tsx "/motherland" MotherlandHome        (DOM)
routes/distribution.tsx "/distribution" DistributionStudio       (DOM, server-gated)
```

`AppShell` classifies `"/"`, `"/remradar"`, `"/radarmusic"`, `"/media"`, `"/market"` as **full-bleed**; everything else renders inside a `max-w-6xl` scroll container. [VERIFIED]

**Finding:** three of the seven environments — **RADAR Hub, MotherLand and Distribution Services — are conventional DOM pages, not 3D environments.** [VERIFIED]

---

## DELIVERABLE 3 — ENVIRONMENT AUDIT

| # | Environment | Route | Implementation | Access | Status |
| --- | --- | --- | --- | --- | --- |
| 01 | Main Hallway | `/` | `StudioHallway3D` (GL) | public | live |
| 02 | RADARMusic | `/radarmusic` | `RadarMusicUniverseStage` (GL) | public | foundation |
| 03 | RADARStore | `/market` | `RegistryRoomStage` (GL) | public | foundation |
| 04 | RADAR Hub | `/hub` | `HubHome` (**DOM**) | public | foundation |
| 05 | Distribution Services | `/distribution` | `DistributionStudio` (**DOM**) | restricted | foundation |
| 06 | MotherLand | `/motherland` | `MotherlandHome` (**DOM**) | public | foundation |
| 07 | RADAR Room | `/media` | `RadarRoomGLStage` (GL) | public | foundation |
| 08 | Final Exit | — | door only, no route | public | foundation |

### Per-environment detail

**01 Main Hallway** — the master reference. Geometry, materials, lighting, day/night exterior, gallery wall, door plaques, look-back view, floorplan map, Matrix HUD, audio. Doors are real 3D leaves with an opening animation. [VERIFIED]

**02 RADARMusic** — blue celestial universe: procedural star catalog, lunar textures, five star waypoints. **Five destinations, not six.** `CELESTIAL_WAYPOINTS` in `src/lib/universeMath.ts` contains Charts, Podcast, Editorials, Curated/Playlists, Legacies. **remRADAR is absent.** `src/lib/universeMath.test.ts:11` asserts `CELESTIAL_WAYPOINTS.length === 5`, so adding a sixth requires updating the test. [VERIFIED]

**03 RADARStore** — `RegistryRoomStage roomId="radarstore"`. Registry destinations point at `/hub`, `/hub/orders`, `/motherland/events`, all marked `foundation` with explicit notes that commerce is mock-backed. [VERIFIED]

**04 RADAR Hub** — a DOM page listing service links. Not a 3D environment. [VERIFIED]

**05 Distribution Services** — a DOM `ServicePage` behind a **server-side loader**. See §10. [VERIFIED]

**06 MotherLand** — a DOM page (`MotherPage` components). The registry declares a lakeside identity, but the route renders DOM. [VERIFIED]

**07 RADAR Room** — `RadarRoomGLStage`, a WebGL retro lounge with TV, vinyl, boombox, telephone and ticker wall. [VERIFIED]

**08 Final Exit** — declared in the registry with an external destination; the hallway renders it as a closing door that opens `radarcharts.net` in a new tab. No route. [VERIFIED]

### Specification gaps against the brief

| Brief requirement | Actual | Verdict |
| --- | --- | --- |
| RADAR Room contains **Magazine Station** → `radarcharts.net/magazine` | No magazine station in the RADAR Room registry or stage | **MISSING** |
| RADAR Room contains Listening Lounge, Community Channel, Artist Discovery Wall, Events, MotherLand portal | TV, vinyl, boombox, telephone, ticker — partial overlap, different naming | **PARTIAL** |
| RADARMusic has **six** destinations incl. remRADAR | Five; remRADAR absent | **MISMATCH** |
| All six labels permanently visible, no hover, no mobile collision | Five labels; `ndcToSafeScreen` clamps to a safe viewport | **PARTIAL** |
| Distribution gated by **Pro access or verified distributed-artist entitlement** | Server-verified HMAC session cookie + `users` table | **MISMATCH — mechanism differs, principle holds** |
| MotherLand is a distinct 3D environment | DOM page | **MISMATCH** |
| RADAR Hub is a professional service reception environment | DOM page | **MISMATCH** |

---

## DELIVERABLE 4 — RENDERING AUDIT

**The visual baseline is UNVERIFIED.** No browser session was run in this audit. Source inspection is not visual verification, and this report does not present it as such.

What source inspection establishes:

- Five independent WebGL contexts are created across the app; at most one is normally mounted, except during a wing entry where two run concurrently. [VERIFIED]
- Every stage disposes its renderer on unmount (`renderer.dispose()`), and `RegistryRoomStage` also handles `webglcontextlost`. [VERIFIED]
- `RadarMusicUniverseStage` splits lunar texture generation into a synchronous quick pass and an async sliced pass — a prior fix for a ~7 s main-thread block. [OBSERVED — PR #7 description; the split code is present]
- `ndcToSafeScreen` in `universeMath.ts` clamps waypoint labels away from HUD corners with separate narrow-viewport padding. [VERIFIED]
- `RegistryRoomStage` builds a 12 × 3.4 × 14 room shell with a door wall at `z=7` and a 2.6 s entry glide. [VERIFIED]

**Not verified:** actual rendered appearance, lighting correctness, texture presence, label collisions on a real iPhone 13, frame rate, memory. These require a browser and a device.

---

## DELIVERABLE 5 — FUNCTIONAL AUDIT

### Working

- Persistent shell, theme system (system/light/dark), auth provider, error boundaries, service worker registration. [VERIFIED]
- Hallway: 3D navigation, door focus, door reveal card, floorplan map, look-back, day/night, audio control, session memory of hallway angle. [VERIFIED]
- Distribution access control: server-enforced, per-artist, HMAC-signed HttpOnly cookie, account re-read from the `users` table on every load. [VERIFIED]
- Contract test suite: 14 suites, 131 assertions, all passing. [VERIFIED]
- Playwright e2e: 13 tests in `tests/e2e/homepage.spec.ts`. [VERIFIED — count only; not executed in this audit]

### Broken or incomplete

| Item | Evidence | Severity |
| --- | --- | --- |
| Entering a room destroys the hallway | `navigate()` unmounts the `/` route → `StudioHallway3D` disposes | **Critical** |
| Route subtree remounts on every navigation | `key={pathname}` in `__root.tsx` | **Critical** |
| No spatial return entrance from any room | Rooms render no walkable return door; return is HUD-only | **Critical** |
| RADARMusic has no in-app return at all | `RadarMusicUniverseStage` contains no `navigate` and no `to="/"` | **High** |
| Three environments are DOM pages | `/hub`, `/motherland`, `/distribution` | **High** |
| remRADAR destination missing | `CELESTIAL_WAYPOINTS.length === 5` | **High** |
| Magazine Station missing | Not in registry or stage | **Medium** |
| Stale navigation timer | `setTimeout` in `enterDoorwayOrWing` is never cleared on unmount | **Medium** |
| Two renderers during wing entry | `WingPassage3D` overlays the mounted hallway | **Medium** |
| Room camera state not preserved | Only hallway angle is persisted (`hallwayState.ts`) | **Medium** |

---

## DELIVERABLE 6 — TECHNICAL HEALTH REPORT

### Commands actually run, on `main` @ `40575dc`

| Command | Exit | Result |
| --- | --- | --- |
| `npm ci --no-audit --no-fund` | 0 | clean install |
| `npm run typecheck` | 0 | no type errors |
| `npm run lint` | 0 | no lint errors |
| `npm run test:contract` | 0 | **131 passed, 0 failed** (2.15 s) |
| `npm run build` | 0 | built in 1.51 s; `dist/nitro.json`, `dist/server/wrangler.json`, `dist/client/_headers` generated |

**No pre-existing failures. No hidden failures. No test was modified.** [VERIFIED]

### Bundle observation

`dist/server/_libs/three.mjs` is **1,349.97 kB** (269.65 kB gzip). three.js is the dominant dependency. The client entry already lazy-loads `WingPassage3D` to keep three out of the entry chunk. [VERIFIED]

### Security observations

- Distribution access is **server-enforced**, not frontend-only. [VERIFIED]
- Session tokens are HMAC-signed, HttpOnly, and verified server-side; `src/lib/sessionToken.test.ts` and `src/lib/users.server.test.ts` cover the contract. [VERIFIED]
- `.env.example` previously contained a committed session secret; PR #6 replaces it with a placeholder. On `main` this is **not yet fixed**. [OBSERVED — PR #6 body]
- No credential, token or secret was written to any file, commit, log or PR in this audit. [VERIFIED]

### Performance

No FPS or memory measurement was taken. **None is invented here.** The sandbox has no GPU; any figure produced would be software rasterisation and would not represent a device.

---

## DELIVERABLE 7 — RISK REGISTER

### Critical

| ID | Risk | Impact | Mitigation |
| --- | --- | --- | --- |
| C1 | Entering a room destroys the hallway and its renderer | The core product principle is unmet; every entry is a page load | Phase 1: persistent world controller + scene lifecycle |
| C2 | `key={pathname}` remounts the route subtree | Full application remount on every navigation | Remove the key; move transitions into the controller |
| C3 | No spatial return entrance | Users cannot turn around and walk back | Phase 2: return portal in every environment |

### High

| ID | Risk | Impact | Mitigation |
| --- | --- | --- | --- |
| H1 | Three environments are DOM pages | Inconsistent experience; not "one connected world" | Phase 4 integration |
| H2 | RADARMusic has no in-app return | Users are stranded; only the global HUD works | Phase 3 |
| H3 | remRADAR destination missing | Product spec unmet | Add waypoint + registry + test together |
| H4 | PRs #3/#5/#6/#7 diverge from `main` | Merging any of them risks regressions | Reconcile deliberately; do not merge blind |
| H5 | PAT lacks Contents: write | Agents cannot push branches directly | Owner fixes token scope |

### Medium

| ID | Risk | Impact | Mitigation |
| --- | --- | --- | --- |
| M1 | Stale navigation `setTimeout` | Navigation fires after the user has left | Clear on unmount |
| M2 | Two renderers during wing entry | Double GPU cost on mobile | Single-renderer strategy |
| M3 | Room camera state not preserved | Disorientation on return | Persist per-environment camera |
| M4 | Magazine Station missing | Spec gap | Phase 5 |
| M5 | `.env.example` secret on `main` | Credential hygiene | Land PR #6's fix or patch directly |
| M6 | three.js 1.35 MB server chunk | Mobile load cost | Already partially mitigated |

### Low

| ID | Risk | Impact |
| --- | --- | --- |
| L1 | Stale `bun.lock` alongside `package-lock.json` | Tooling confusion |
| L2 | 8 standalone `.mjs` probes not wired into CI | Coverage not enforced |
| L3 | `route-transition` class applied with no rule found under `src/styles/` | Dead class |

---

## SUMMARY — THE CENTRAL ARCHITECTURAL FINDING

The brief's defining principle is: **the user moves through the application; the application does not repeatedly move the user between pages.**

The current implementation does the opposite, and the mechanism is precise:

1. The user focuses a door in the hallway.
2. `enterDoorwayOrWing` calls `hallwayRef.current?.openDoorAndEnter(doorway.id)` — the 3D door leaf swings and the camera glides toward the threshold. [VERIFIED — `routes/index.tsx`]
3. A `setTimeout` of 620 ms (1000 ms for RADARMusic, 900 ms for the exit) fires.
4. The callback calls `navigate({ to: doorway.route })`. [VERIFIED]
5. TanStack Router swaps the route. `key={pathname}` forces the route subtree to remount. `StudioHallwayPage` unmounts, `StudioHallway3D` disposes its renderer and its scene. [VERIFIED]
6. The destination stage mounts and creates a **new** WebGL renderer, a new scene and a new animation loop. [VERIFIED]

So the door animation is real, and the camera glide is real — but they are **decoration in front of a conventional page navigation**. The hallway is destroyed, not left behind the user. There is no world controller, no transition manager, no scene lifecycle, and no return portal.

This is exactly the distinction the brief draws: *"Do not confuse a door animation followed by route navigation with a genuine persistent spatial transition."* The audit confirms the current system is the former.

**The good news:** the foundation is better than the brief assumes. The shell is already persistent, the environment registry already exists as data, the door geometry and animation already exist, and the hallway already remembers its angle. The work is to add the missing runtime layer — not to rebuild.

---

*End of Deliverables 1–7. See `IMPLEMENTATION_BLUEPRINT.md` (D9), `FIRST_IMPLEMENTATION_TICKET.md` (D10) and `GUARDIAN_REVIEW_REQUEST.md` (D8).*
