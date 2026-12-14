# RADARMe — Persistent 3D World Architecture & RADARRoom Rework

**Status:** Proposal for owner review. **No implementation has been merged.**
**Audited `main`:** `d76a0f5909bcb1819109559d652dcb1f02b699e2`
**Audit date:** 2026-12-14
**Branch:** `feat/world-runtime-and-radarroom` (scaffolding only, not wired, not pushed)

---

## 0. What this document is

The directive asks for the architecture and migration proposal **first**, before
any destructive change. This is that proposal. It contains:

1. The verified state of `main` and the open pull requests.
2. How route changes currently destroy and recreate scenes.
3. The exact source files involved and the migration risks.
4. The proposed persistent World Runtime architecture.
5. A phased, additive migration plan.
6. A room-implementation status audit.
7. The 3-door Store/Hub plan and the RADARKit boundary.
8. The RADARRoom touch/view-frame controller specification.
9. The RADARRoom reference-asset status.
10. Open questions for the owner.

**Nothing here is implemented.** Three draft modules exist on the branch
(`src/lib/world/types.ts`, `environmentRuntime.ts`, `worldController.ts`) and
**nothing imports them**. They are included so the proposal is concrete and
reviewable, not so that behaviour changes. They can be deleted without effect.

---

## 1. Verified baseline

| Fact | Value |
| --- | --- |
| `main` HEAD | `d76a0f5909bcb1819109559d652dcb1f02b699e2` |
| Remote branches | `main` only |
| Framework | TanStack Start + React 19 + Vite + TypeScript |
| Renderer library | `three` |
| Contract suites | `*.test.ts` under `src/`, run by `scripts/run-contract-tests.mjs` |
| E2E | Playwright, `tests/e2e/` |

### 1.1 Open pull requests and their overlap with `main`

Fetched from the GitHub API on 2026-12-14. "Overlap" counts changed files that
touch the 3D/navigation surface (`src/routes/index.tsx`,
`src/components/hallway/`, `src/components/rooms/`, `src/components/layout/`,
`src/config/environment/`, `src/config/hallway*`).

| PR | Title | Head | Files | Overlap | Assessment |
| --- | --- | --- | --- | --- | --- |
| #1 | ci: Cloudflare PR previews | `chore/cloudflare-pr-previews` | 9 | 0 | CI only. No conflict. |
| #3 | feat: MotherLand lakeside portal | `feature/registry-gl-rooms-04-06` | 5 | 1 | Base `dd1945f` — **stale**, not an ancestor of `main`. |
| #5 | feat: convert registry rooms + gallery | `feature/gl-rooms-gallery` | 14 | 8 | Base `dd1945f` — **stale**. Touches `routes/index.tsx`, `StudioHallway3D`, `AppShell`. |
| #6 | mobile fixes: room DOMs, door tags, music | `fix/room-dom-wiring-and-lint` | 25 | 13 | Base `b586975` — **stale**. Largest overlap; adds `RoomDomSpace`, `routeResolution`, `$.tsx`. |
| #7 | Room Shell + WebGL diagnosis + assets | `fix/webgl-diagnosis-and-mirrored-assets` | 100 | 22 | Base `b586975` — **stale**. Touches every GL stage. |
| #9 | fix(pwa): stale HTML / chunk imports | `fix/module-import-failure` | 4 | 0 | **DO NOT TOUCH** (standing instruction). |
| #15 | docs: agent operating directive | `docs/agent-operating-directive` | 5 | 0 | Docs only. |
| #16 | docs(phase-0): audit + blueprint | `docs/phase-0-audit` | 4 | 0 | Docs only. Base `40575dc`. |
| #17 | docs: GitHub push path | `docs/github-push-path` | 3 | 0 | Docs only. Stacked on #15. |

**Conclusion.** PRs #3, #5, #6 and #7 all branch from commits that are **not
ancestors of `main`** (`dd1945f`, `b586975`). They cannot be merged as-is; they
would need rebasing onto `d76a0f5` first, and each would conflict heavily with
the current stages. **None of them is a foundation for this work.** The World
Runtime must be built on `main` directly.

PR #16 already contains a Phase 0 audit and an implementation blueprint. This
proposal supersedes it where they differ, and reuses its verified findings.

---

## 2. How route changes currently destroy and recreate scenes

This is the central problem, and it is unchanged since the Phase 0 audit.

### 2.1 The mechanism, step by step

1. A visitor activates a door. `enterDoorwayOrWing()` in
   `src/routes/index.tsx` (line ~152) runs.
2. It calls `hallwayRef.current?.openDoorAndEnter(doorway.id)` — a **real** door
   leaf swing and camera glide inside `StudioHallway3D`.
3. It schedules `window.setTimeout(...)` — 620 ms normally, 1000 ms for
   RADARMusic, 900 ms for the exit.
4. The timeout callback calls `navigate({ to: doorway.route })`.
5. TanStack Router swaps the route. `src/routes/__root.tsx` line 235 renders
   `<div key={pathname} className="route-transition">`. **`key={pathname}`
   forces the entire route subtree to unmount and remount on every navigation.**
6. `StudioHallwayPage` unmounts → `StudioHallway3D`'s effect cleanup runs →
   `renderer.dispose()` (line ~2021) and the canvas is removed.
7. The destination stage mounts → **a brand-new** `WebGLRenderer`, scene,
   camera, lights and animation loop.

The door animation is genuine. **The spatial transition is not.** The visitor
watches a door open, then the world is torn down and rebuilt behind a
preloader.

### 2.2 Five independent renderers

`new THREE.WebGLRenderer(...)` appears in exactly five places:

| File | Line | Environment |
| --- | --- | --- |
| `src/components/hallway/StudioHallway3D.tsx` | 260 | hallway |
| `src/components/hallway/WingPassage3D.tsx` | 141 | wing passage (overlay) |
| `src/components/rooms/RadarMusicUniverseStage.tsx` | 111 | radarmusic |
| `src/components/rooms/RadarRoomGLStage.tsx` | 213 | radarroom |
| `src/components/rooms/RegistryRoomStage.tsx` | 164 | radarstore / radarhub / motherland / distribution |

There are 27 `.dispose()` call sites across the stages. **Each stage disposes
correctly** — this is not a leak. The problem is architectural: five renderers
where the blueprint calls for one persistent world.

### 2.3 Route → stage map (verified)

| Route | Component | Capability |
| --- | --- | --- |
| `/` | `StudioHallway3D` (via `routes/index.tsx`) | three |
| `/radarmusic` | `RadarMusicUniverseStage` | three |
| `/market` | `RegistryRoomStage roomId="radarstore"` | three |
| `/media` | `RadarRoomGLStage` | three |
| `/hub` | DOM (`hub.tsx` + children) | dom |
| `/distribution` | DOM, server-gated | dom |
| `/motherland` | DOM (`motherland.tsx` + children) | dom |
| exit | external `radarcharts.net` | external |

`RadarRoomLoungeStage.tsx` (571 lines) is **not imported by any route** — it is
an orphaned earlier implementation of the RADARRoom. See §6.

---

## 3. Source files and migration risks

### 3.1 Files the migration touches

| File | Lines | Role | Risk |
| --- | --- | --- | --- |
| `src/routes/__root.tsx` | 246 | `key={pathname}` remount | **High** — removing the key changes every route's mount behaviour |
| `src/routes/index.tsx` | 568 | door entry, timeouts, hallway page | **High** — the transition orchestration lives here |
| `src/components/hallway/StudioHallway3D.tsx` | 2048 | master visual reference | **Critical** — must not be rewritten |
| `src/components/hallway/WingPassage3D.tsx` | 667 | wing overlay, 2-door assumption | **High** — see §7 |
| `src/components/rooms/RegistryRoomStage.tsx` | 707 | generic registry shell | Medium |
| `src/components/rooms/RadarRoomGLStage.tsx` | 757 | RADARRoom | **High** — the rework target |
| `src/components/rooms/RadarMusicUniverseStage.tsx` | 569 | celestial room | Medium |
| `src/components/layout/AppShell.tsx` | 391 | shell, wing overlay host | **High** |
| `src/components/layout/StudioFrameProvider.tsx` | 65 | frame state | Medium |
| `src/config/environment/rooms.ts` | 755 | room registry | **High** — single source of truth |
| `src/config/environment/wings.ts` | 115 | wing/doors | **High** — 2-door assumption |
| `src/config/environment/types.ts` | 311 | contracts | **High** — `branchDoors` tuple |
| `src/config/hallwayRegistry.ts` | ~130 | adapter | Medium |
| `src/config/hallwayScene.ts` | 340 | scene derivation | Medium |

### 3.2 Named risks

**R1 — `key={pathname}` is load-bearing.** It is what makes the route
transition animation work and what guarantees a clean unmount. Removing it
without a replacement lifecycle manager will leak renderers and leave stale
scenes. It must be removed **only** in the same change that introduces the
persistent host.

**R2 — `StudioHallway3D` is 2048 lines and is the visual reference.** It must
not be rewritten. The migration wraps it; it does not replace it.

**R3 — The wing overlay is a second renderer on top of the hallway.** When a
wing opens, `WingPassage3D` creates its own renderer while the hallway's is
still alive. Two live WebGL contexts. This is the first thing the persistent
host must absorb.

**R4 — `branchDoors` is a fixed 2-tuple.** `StudioDoorway.branchDoors` is typed
`[BranchDoorDestination, BranchDoorDestination]`, and `WingPassage3D` does
`doors.slice(0, 2)` in three places. A 3-door wing is **structurally
impossible** today. See §7.

**R5 — Timeout-driven transitions.** `setTimeout` with 620/900/1000 ms is not
cancellable and not observable. A transition state machine replaces it, but the
door animation timings must be preserved exactly or the visual regresses.

**R6 — No GPU in the sandbox.** Every performance claim must be labelled
software-rasterised (SwiftShader). No FPS figure can be asserted from here.

**R7 — Stale PRs.** #3/#5/#6/#7 all touch these files from non-ancestor bases.
Any of them landing later will conflict. They should be closed or rebased
deliberately, not merged opportunistically.

---

## 4. Proposed architecture — the persistent World Runtime

### 4.1 Principle

**One renderer. One animation loop. One world.** Environments are *data* that
the world mounts and unmounts inside a single persistent canvas — not five
applications that each own a canvas.

### 4.2 Layers

```
┌──────────────────────────────────────────────────────────────┐
│ L4  INTELLIGENCE   one floating assistant, every room        │
├──────────────────────────────────────────────────────────────┤
│ L3  APPLICATION    existing routes + services (reused)       │
├──────────────────────────────────────────────────────────────┤
│ L2  NAVIGATION     environment registry · route map          │
│                    ┌────────────────────────────────────┐    │
│                    │  WORLD RUNTIME  (new)              │    │
│                    │  WorldController                   │    │
│                    │   · current / previous environment │    │
│                    │   · transition state machine       │    │
│                    │   · per-environment camera memory  │    │
│                    │   · return-to-hallway rule         │    │
│                    │   · navigation lock                │    │
│                    │  WorldRendererHost (one)           │    │
│                    │   · the single WebGLRenderer       │    │
│                    │   · the single rAF loop            │    │
│                    │   · asset load / dispose           │    │
│                    └────────────────────────────────────┘    │
├──────────────────────────────────────────────────────────────┤
│ L1  ENVIRONMENT    geometry · lighting · textures · hotspots │
│                    (each stage becomes a *scene module*)     │
└──────────────────────────────────────────────────────────────┘
```

### 4.3 The two new concepts

**`WorldController`** — framework-independent state machine. Owns:
current/previous environment, the in-flight transition, per-environment camera
memory, the navigation lock, and the return rule. No React, no DOM, no Three.js
import. Unit-testable on Node.

**`WorldRendererHost`** — the single owner of the `WebGLRenderer` and the
`requestAnimationFrame` loop. It mounts and unmounts *scene modules* into one
canvas. The controller never constructs a renderer; it asks the host to.

The seam is deliberate: `attachHost()` **refuses a second host**. That is the
mechanical guarantee against "another renderer" creeping back in.

### 4.4 Scene module contract (the shape each stage becomes)

Each existing stage keeps its geometry, lighting and textures. It gains a thin
adapter so the host can drive it:

```ts
interface SceneModule {
  id: EnvironmentId;
  /** Build into the shared scene graph. No renderer, no canvas, no rAF. */
  build(ctx: SceneBuildContext): Promise<void> | void;
  /** Per-frame update. The host owns the loop. */
  update(dt: number, camera: CameraState): void;
  /** Apply a camera state (arrival pose or restored memory). */
  applyCamera(camera: CameraState): void;
  /** Release every GPU resource this module created. */
  dispose(): void;
}
```

`SceneBuildContext` supplies the shared `THREE.Scene`, the shared camera, the
shared clock and the asset loader. **A scene module never creates a renderer.**

### 4.5 Transition state machine

```
idle ──request──▶ requested ──begin──▶ entering ──arrive──▶ arriving
                     │                    │                    │
                     │                    │                    ▼
                     └──cancel────────────┴──────────────▶ cancelled ──▶ idle
                                                               active
```

- `requested` — validated, navigation locked, destination marked `mounting`.
- `entering` — door leaf swings, camera glides (the existing animation).
- `arriving` — destination scene built, camera applied, cross-fade.
- `active` — lock released, destination is `current`.
- `cancelled` — origin restored, destination unmounted.

Every transition carries a monotonic `nonce`. A stale completion is ignored, so
a slow transition can never clobber a newer one. This replaces the
uncancellable `setTimeout`.

### 4.6 Camera memory

`WorldState.cameras` holds a `CameraState` per environment. Returning to a room
restores the view the visitor left. `resetCamera(id)` returns it to the arrival
pose. This is what makes the world feel *persistent* rather than re-entered.

### 4.7 What the draft modules already contain

On the branch, not wired:

| File | Contents |
| --- | --- |
| `src/lib/world/types.ts` | `EnvironmentId`, `EnvironmentCapability`, `CameraState`, `ArrivalPose`, `TransitionState`, `TransitionRecord`, `EnvironmentRuntime`, `WorldState`, `WorldRendererHost` |
| `src/lib/world/environmentRuntime.ts` | Derives every environment from `ROOMS`; capability map; arrival poses |
| `src/lib/world/worldController.ts` | The state machine, camera memory, host guard, return rule |

They import only `@/config/environment/*`. They are ~600 lines total and can be
deleted with zero effect on the app.

---

## 5. Phased additive migration

Each phase is a separate branch and PR. **No phase removes a working system
until its replacement is verified.**

### Phase 1 — World Controller, unwired (zero behaviour change)
- Land `src/lib/world/*` with contract tests.
- Nothing imports it. The app is byte-identical in behaviour.
- **Exit criteria:** contract tests green; `tsc`/`lint`/`build` clean; e2e 26/26.

### Phase 2 — Persistent host for the hallway only
- Introduce `WorldRendererHost` and mount `StudioHallway3D` through it.
- The hallway is the only environment on the host. Other routes unchanged.
- **Exit criteria:** hallway renders identically; no second renderer; e2e green.

### Phase 3 — Absorb the wing overlay
- `WingPassage3D` becomes a scene module on the shared host instead of a second
  renderer. This removes the two-live-contexts problem (R3).
- **Exit criteria:** wing opens and closes with one context; e2e green.

### Phase 4 — Route transitions through the controller
- Remove `key={pathname}` **in the same change** that routes navigation through
  `world.requestTransition()`.
- Prove **Journey 1** (hallway → room → hallway) and **Journey 2**
  (hallway → white light → RADARMusic → hallway) as contract tests.
- **Exit criteria:** both journeys pass; the shell never unmounts; e2e green.

### Phase 5 — Migrate the remaining GL stages
- `RadarMusicUniverseStage`, `RegistryRoomStage`, `RadarRoomGLStage` become
  scene modules, one at a time, each behind its own PR.
- **Exit criteria:** one renderer total; all rooms render; e2e green.

### Phase 6 — RADARRoom rework
- See §6 and §8. Depends on the owner-supplied reference.

**Rollback:** every phase is additive and independently revertable. Phase 4 is
the only one that changes existing behaviour, and it is gated on the two
journey tests.

---

## 6. Room implementation status audit

Five categories, as the directive requires.

### 6.1 Completed 3D environments

| Room | Route | Stage | Notes |
| --- | --- | --- | --- |
| Main Hallway | `/` | `StudioHallway3D` | **The only genuinely complete 3D environment.** 2048 lines, doors, windows, frames, STAY AKTIV installation, day/night. Registry status `live`. |

### 6.2 Generic registry-driven 3D shells

| Room | Route | Stage | Notes |
| --- | --- | --- | --- |
| RADARStore | `/market` | `RegistryRoomStage roomId="radarstore"` | Renders from registry data. Commerce is mock-backed. |
| RADARMusic | `/radarmusic` | `RadarMusicUniverseStage` | Bespoke celestial stage, not the generic shell — but registry status is `foundation`. |
| The RADARRoom | `/media` | `RadarRoomGLStage` | Bespoke, but incomplete against the target brief. See §6.4. |

`RegistryRoomStage` is the generic shell. It is currently used by **one** route
(`/market`). PRs #3/#5/#6 would extend it to `/hub`, `/distribution` and
`/motherland` — but they are stale (§1.1).

### 6.3 DOM-only application routes

| Room | Route | Notes |
| --- | --- | --- |
| RADAR Hub | `/hub` + 10 children | Full DOM application. No 3D. |
| Distribution Services | `/distribution` | DOM, **server-gated** by an HttpOnly HMAC-signed session cookie. |
| MotherLand | `/motherland` + 10 children | Full DOM application. No 3D. |

**These are not 3D environments and must not be described as such.** The
registry's `capabilityFor()` in the draft reflects this: `dom`.

### 6.4 Incomplete room prototypes

| File | Lines | Status |
| --- | --- | --- |
| `src/components/rooms/RadarRoomLoungeStage.tsx` | 571 | **Orphaned.** Not imported by any route. An earlier RADARRoom implementation with DOM hotspot pins. |
| `src/components/rooms/RoomCustomizerDock.tsx` | 524 | Used by the room stages; element customisation. |

`RadarRoomLoungeStage` is a **competing duplicate room representation**. It
should be removed once `RadarRoomGLStage` is verified as the replacement — not
before. It is the only other place the RADARRoom's five props are defined.

### 6.5 Unmerged feature branches and PRs

See §1.1. Four stale PRs (#3, #5, #6, #7) touch the 3D surface from
non-ancestor bases. None is mergeable without a rebase.

### 6.6 Competing hardcoded definitions (to unify)

The RADARRoom's interactive objects are defined in **three** places:

1. `src/config/environment/rooms.ts` — `hotspots` + `destinations` (registry).
2. `src/components/rooms/RadarRoomGLStage.tsx` — `ROOM_PROPS` (hardcoded).
3. `src/components/rooms/RadarRoomLoungeStage.tsx` — DOM hotspot pins (hardcoded).

The registry is authoritative. The rework must make the stage **read** the
registry and delete the other two definitions once verified.

---

## 7. The 3-door Store/Hub wing

### 7.1 Current state

`WINGS[0]` (`wing-store-hub`) has **two** doors: RADARStore (`/market`) and
RADAR Hub (`/hub`). Distribution Services is **not** in this wing — it is
reached from `wing-radarkit` (W2), where it is mislabelled as "RADARKit".

### 7.2 Required state

The Store/Hub wing must carry **three** doors:

| Door | Label | Route | Access |
| --- | --- | --- | --- |
| A | RADARStore | `/market` | public |
| B | RADAR Hub | `/hub` | public |
| C | Distribution Services | `/distribution` | **restricted** |

### 7.3 The type change

`StudioDoorway.branchDoors` is a fixed 2-tuple:

```ts
branchDoors?: [BranchDoorDestination, BranchDoorDestination];
```

It must become a variable-length list:

```ts
branchDoors?: BranchDoorDestination[];   // 2 or 3
```

`EnvironmentWing.doors` is already `WingDoor[]` and the contract test already
allows 2–3 (`environment.test.ts:147`). **Only the adapter and the renderer
assume two.**

### 7.4 The adapter change

`src/config/hallwayRegistry.ts` line ~74 does `wing.doors.slice(0, 2)`. It must
project all doors. The cast to a 2-tuple must go.

### 7.5 The renderer change

`WingPassage3D.tsx` assumes two doors in three places:
- line 51 / 316: `const doors = wing.branchDoors ?? []`
- line 324: `doors.slice(0, 2).forEach(...)`
- line 350: `const xCenter = idx === 0 ? -0.65 : 0.65;` — a hardcoded two-slot layout.

A 3-door layout needs a computed x-position per door (evenly spaced across the
2.6 m corridor width) and a narrower leaf. The corridor is 2.6 m wide; three
0.8 m doors plus jambs fit, but the leaf geometry must shrink from 1.0 m to
~0.78 m.

### 7.6 RADARKit boundary

**RADARKit is an independent professional application, not a room.** It is
introduced *from* Distribution Services, not a substitute name for it.

- `RADARKIT_ORIGIN = "https://radarkit.radarcharts.net"` already exists in
  `src/config/environment/assets.ts`.
- `ROOMS.distribution` already declares `dest-dist-radarkit` as a destination.
- **The bug:** `WINGS[1].doors[0]` is labelled "RADARKit" but has
  `roomId: "distribution"` and `to: "/distribution"`. It conflates the room
  with the app.

**Fix:** W2's Door A becomes "Distribution Services" → `/distribution`. RADARKit
remains a destination *inside* Distribution Services, opening
`RADARKIT_ORIGIN` externally. The wing title changes from "RADARKit & The
RADARRoom" to "Distribution & The RADARRoom".

---

## 8. RADARRoom touch and view-frame controller

### 8.1 Current behaviour (verified in `RadarRoomGLStage.tsx`)

- `pointerdown` on the canvas sets `dragging = true`.
- `pointermove` on **`window`** (not the canvas) updates `targetYaw`/`targetPitch`,
  clamped to yaw ±1.05 rad and pitch −0.3…+0.45 rad.
- `pointerup` on `window` ends the drag; if the pointer moved < 8 px and total
  movement < 12, it raycasts and activates a prop.
- No `pointercancel`, no `pointercapture`, no `touch-action` declaration, no
  safe-area handling.

### 8.2 Defects this causes

| Defect | Cause |
| --- | --- |
| Drag continues outside the canvas | `pointermove`/`pointerup` bound to `window` |
| No gesture cleanup on interruption | no `pointercancel` handler |
| Mobile Safari scroll/zoom fights the drag | no `touch-action: none` on the canvas |
| A drag can end on a prop and activate it | the 8 px threshold is measured from `downX`, not from the last move |
| Interface controls can be dragged through | no exclusion zones |

### 8.3 Proposed controller

A dedicated `RoomViewController` that separates five concerns:

1. **Full-screen touch input** — the whole viewport is the interaction surface.
2. **Allowed camera movement** — yaw/pitch clamped to a configurable envelope.
3. **Viewport boundaries** — responsive bounds recomputed on resize/orientation.
4. **Object selection** — raycast only on a confirmed tap.
5. **Tap vs drag recognition** — a movement threshold *and* a time threshold.

Plus:
- `setPointerCapture` on `pointerdown`, released on `pointerup`/`pointercancel`.
- `pointercancel` and `lostpointercapture` both end the gesture cleanly.
- `touch-action: none` on the canvas only — never on the page.
- Safe-area insets (`env(safe-area-inset-*)`) excluded from the interaction
  surface so the notch and home indicator never start a drag.
- Interface-control exclusion zones (the HUD, the return control) registered as
  rectangles the controller ignores.
- **Full-screen rendering preserved** — the boundary constrains *camera angles*,
  never the canvas size. The canvas stays `100% × 100%`; only the camera
  envelope is bounded.

### 8.4 The open question

**Is the boundary a visible frame or an invisible interaction boundary?**

- **Visible frame** — a drawn border/vignette showing the visitor where the
  view stops. Honest, but it crops the room visually and fights the
  "full-screen room" requirement.
- **Invisible boundary** — the camera simply stops at the envelope with no
  visual affordance. Keeps the room full-bleed, but the stop can feel abrupt.

**This must be answered by the owner before the visual treatment is finalised.**
The controller is written to support both: the envelope is data, and a
`showBoundary` flag decides whether it is drawn.

---

## 9. RADARRoom reference assets

**Not supplied.** The directive says "the owner will attach an existing
RADARRoom implementation". No such attachment exists in this conversation, and
a search of the workspace found no RADARRoom reference build.

What *does* exist in the repository, and can serve as a partial reference:

| Source | What it offers |
| --- | --- |
| `src/components/rooms/RadarRoomGLStage.tsx` (757 lines) | The current 3D room: CRT TV, vinyl, boombox, rotary telephone, framed art, ticker wall, entry glide, prop raycasting. |
| `src/components/rooms/RadarRoomLoungeStage.tsx` (571 lines) | An earlier DOM-overlay variant with hotspot pins. Orphaned. |
| `src/config/environment/rooms.ts` (`RADARROOM`) | The registry definition: 5 hotspots, 4 destinations, lighting, assets. |

**Everything in §6 and §8 that does not depend on the reference can proceed.**
The rework itself (adapting the supplied build's geometry, materials, lighting
and camera behaviour) **cannot start** until the reference is attached.

---

## 10. Open questions for the owner

1. **RADARRoom reference build** — please attach it. Without it, the rework
   cannot begin; the audit and the controller can.
2. **View boundary** — visible frame or invisible interaction boundary? (§8.4)
3. **Proposal approval** — approve Phase 1 (World Controller, unwired, zero
   behaviour change) to begin implementation?
4. **Stale PRs** — should #3, #5, #6 and #7 be closed, or rebased onto `main`?
   They cannot merge as-is.
5. **`RadarRoomLoungeStage`** — confirm it may be deleted once
   `RadarRoomGLStage` is verified as the replacement.

---

## 11. Verification performed for this proposal

| Check | Result |
| --- | --- |
| `main` HEAD | `d76a0f5909bcb1819109559d652dcb1f02b699e2` |
| Open PRs fetched | 9, all analysed for overlap |
| Renderer creation sites | 5, all identified |
| Route → stage map | Complete |
| Room status audit | Complete, 5 categories |
| RADARRoom reference | **Not found** |
| Implementation | **None merged.** Three draft modules on a branch, unwired. |

**Not run:** `typecheck`, `lint`, `test:contract`, `build`, `playwright` — this
proposal changes no source that the app imports, so the gates are unchanged
from `main`. They will be run on each implementation PR.

**Not verified:** real-device rendering, hardware GPU performance, and the live
deployment. The sandbox has no GPU.
