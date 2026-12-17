# RADARMe — Implementation Blueprint
## Deliverable 9 — Target Architecture and Migration Plan

**Author:** RADARMe Principal Architect
**Date:** 2026-12-13
**Baseline:** `40575dc` on `main`
**Companion:** `PHASE_0_AUDIT.md` (Deliverables 1–7)

> This document distinguishes **[EXISTING]** (verified in the repository today) from **[PROPOSED]** (to be built). No proposed component is described as if it already exists.

---

## A. EXISTING ARCHITECTURE — what exists and how it works

**[EXISTING]** A persistent React shell (`AppShell` + `StudioFrameProvider`) sits above the router outlet and survives navigation. A data registry (`ROOMS`, `ROOM_ORDER` in `src/config/environment/rooms.ts`) declares eight environments; `src/config/hallwayScene.ts` derives every hallway door and wall image from it. Five independent WebGL stages each own a renderer, a scene, a camera and an animation loop, and each disposes cleanly on unmount. Navigation is TanStack Router file-based routing. The hallway animates a real door leaf and glides the camera, then calls `navigate()`.

**[EXISTING]** The route subtree is keyed by pathname, so every navigation remounts it. There is no runtime world controller, no transition manager, no scene lifecycle manager and no return portal.

## B. TARGET ARCHITECTURE — what RADARMe needs to become

**[PROPOSED]** A persistent application shell coordinating multiple registered environments through a single world controller.

```
Persistent Application Shell            [EXISTING — AppShell]
  ├─ Global HUD                         [EXISTING]
  ├─ Input Controller                   [PROPOSED]
  ├─ Camera Controller                  [PROPOSED]
  ├─ Audio Controller                   [EXISTING — studioAudio]
  ├─ Accessibility Controller           [PROPOSED]
  ├─ Session State                      [EXISTING — AuthProvider, hallwayState]
  └─ World Scene Controller             [PROPOSED]  ← the missing layer
       ├─ Environment Registry          [PARTIAL — data exists, runtime does not]
       ├─ Transition Manager            [PROPOSED]
       └─ Scene Lifecycle Manager       [PROPOSED]
            ├─ Main Hallway             [EXISTING]
            ├─ RADAR Room               [EXISTING]
            ├─ RADAR Hub                [PROPOSED — currently DOM]
            ├─ RADAR Store              [EXISTING]
            ├─ MotherLand               [PROPOSED — currently DOM]
            ├─ Distribution Services    [PROPOSED — currently DOM]
            └─ RADARMusic Universe      [EXISTING]
```

**[PROPOSED]** The world controller owns: current environment, destination environment, previous environment, entrance used, camera state, transition state, destination readiness, scene activation and deactivation, return navigation, and recovery after failure.

## C. MIGRATION STRATEGY — reaching the target without breaking what works

**[PROPOSED]** Five rules govern every step:

1. **Additive first.** The world controller is introduced *alongside* the router, not instead of it. Routes keep working throughout.
2. **One journey at a time.** Phase 2 proves hallway → room → hallway. Phase 3 proves hallway → RADARMusic → hallway. Nothing else moves until both pass.
3. **No environment is rewritten to prove the architecture.** The two proof journeys use the hallway and RADARMusic, both of which already exist.
4. **The registry stays the single source of truth.** New runtime state is *derived* from `ROOMS`; it never duplicates it.
5. **Every step is reversible.** Each phase lands on its own feature branch and can be reverted without touching the others.

**[PROPOSED]** The router is retained permanently for deep links, refresh recovery, external sharing and direct entry — exactly as the brief requires. Ordinary spatial navigation stops calling `navigate()` and starts asking the world controller to transition.

## D. COMPONENT OWNERSHIP

| Component | Decision | Reason |
| --- | --- | --- |
| `AppShell.tsx` | **Extend** | Already the persistent shell; add controller wiring, remove the pathname key |
| `StudioFrameProvider.tsx` | **Extend** | Already the persistent context; host world state |
| `StudioHallway3D.tsx` | **Preserve** | The master visual reference. Do not restyle. Expose lifecycle hooks only |
| `WingPassage3D.tsx` | **Preserve** | Works; revisit renderer sharing in Phase 7 |
| `RegistryRoomStage.tsx` | **Extend** | Add a return portal; keep the room shell and entry glide |
| `RadarMusicUniverseStage.tsx` | **Extend** | Add a return portal; add the sixth waypoint |
| `RadarRoomGLStage.tsx` | **Extend** | Add a return portal |
| `config/environment/rooms.ts` | **Preserve** | Single source of truth. Extend, never fork |
| `config/hallwayScene.ts` | **Preserve** | Correct derivation layer |
| `config/hallwayRegistry.ts` | **Preserve** | Compatibility adapter; do not add new consumers |
| `lib/universeMath.ts` | **Extend** | Add the remRADAR waypoint |
| `routes/*.tsx` | **Preserve** | Keep as deep-link entry points |
| `__root.tsx` | **Refactor** | Remove `key={pathname}`; move transition into the controller |
| `hub.index.tsx`, `motherland.index.tsx`, `distribution.tsx` | **Refactor later** | Phase 4 — DOM → GL, after the architecture is proven |

## E. NAVIGATION ARCHITECTURE

**[PROPOSED]** Two navigation modes coexist:

**Spatial navigation (primary).** The user focuses a door, the door opens, the camera passes through, the destination activates, the camera settles. The hallway scene is **deactivated, not destroyed** — its renderer, scene and camera are retained so the return is instant and the entrance is still behind the user.

**Route navigation (secondary).** Deep links, refresh, sharing and direct entry still resolve through the router. On arrival, the controller activates the matching environment directly, skipping the transition.

**[PROPOSED]** The controller exposes a single intent:

```
requestTransition({ from, to, entrance, cameraState })
  → validate destination is registered and ready
  → begin transition (door/portal animation)
  → activate destination scene
  → settle camera at arrival pose
  → deactivate (not dispose) origin scene
  → record previous environment + entrance for return
```

**[PROPOSED]** Return is the same call with `from` and `to` swapped, using the recorded entrance. The entrance remains in the destination scene as a physical object the user can turn around and walk through.

## F. RENDERER STRATEGY

**[PROPOSED]** Do **not** impose a single shared renderer in Phase 1. The audit shows five independent renderers that each dispose correctly; forcing one renderer now would be a large, risky rewrite for no proven gain.

**[PROPOSED]** Instead, Phase 1 introduces **lifecycle discipline**:

- Exactly one environment is *active* at a time.
- Inactive environments are **deactivated**: their animation loop is stopped and their canvas is hidden, but their scene and GPU resources are retained for a fast return.
- An environment is **disposed** only when the controller decides it will not be revisited in this session, or on memory pressure.
- The `WingPassage3D` overlay is the one place two renderers run at once; Phase 7 evaluates whether it should share the hallway renderer.

**[PROPOSED]** Phase 7 then measures whether a shared renderer is worth it, on evidence, not assumption.

## G. CAMERA STRATEGY

**[PROPOSED]** The camera controller owns position, orientation, movement and recovery per environment.

- **Per-environment camera state** is stored in the controller: position, yaw, pitch.
- **On entry**, the camera settles at the environment's declared arrival pose.
- **On return**, the camera is restored to the pose it had when the user left the hallway — so the entrance is behind them and the hallway looks as they left it.
- **Recovery**: if a transition is interrupted (unmount, error, context loss), the controller resets to a known-good pose rather than leaving the camera in a partial state.
- **360° navigation** is already implemented per stage (pointer drag, keyboard); the controller coordinates it rather than replacing it.

**[EXISTING]** `src/lib/hallwayState.ts` already persists the hallway angle in `sessionStorage`. **[PROPOSED]** This becomes one field of the controller's camera state.

## H. ENVIRONMENT INTEGRATION

**[PROPOSED]** Each environment is registered with: id, route, stage component, arrival camera pose, entrance definition, and readiness predicate. The registry is derived from `ROOMS` so there is one source of truth.

**[PROPOSED]** Integration order follows the roadmap: hallway and RADARMusic first (both exist), then RADAR Room, Store, Hub, MotherLand and Distribution.

## I. SECURITY

**[EXISTING]** Distribution Services is protected by a server-side loader that verifies an HttpOnly HMAC-signed session cookie and re-reads the account from the `users` table on every load. Frontend visibility is not the control.

**[PROPOSED]** The world controller must **not** become an authorisation layer. It may decide whether an entrance is *visible* or *interactive*, but the server loader remains the authority. A user who reaches `/distribution` by any path still hits the loader.

**[PROPOSED]** The `.env.example` committed-secret issue on `main` is fixed as a separate, small change.

## J. TESTING

**[EXISTING]** 14 contract suites (131 assertions) run via `scripts/run-contract-tests.mjs`, discovered by convention from any `*.test.ts` under `src/`. Playwright e2e covers the homepage.

**[PROPOSED]** The two critical journeys become contract tests, because they are pure state logic and need no browser:

- **Journey 1:** hallway → room → hallway. Assert the hallway scene is deactivated and not disposed; assert the return restores the recorded camera pose; assert the entrance still exists in the destination.
- **Journey 2:** hallway → RADARMusic → hallway. Same assertions, plus the white-light transition state resolves.

**[PROPOSED]** A Playwright e2e test then drives the real browser through both journeys.

## K. PERFORMANCE

**[PROPOSED]** Mobile is the constraint, iPhone 13 the reference device.

- One active render loop at a time.
- Inactive scenes retain resources but stop rendering.
- three.js stays out of the entry chunk (already achieved for `WingPassage3D`).
- No FPS or memory figure is claimed until measured on a real device.

## L. DEVELOPMENT SEQUENCE — the smallest safe sequence

| Step | Work | Branch | Gate |
| --- | --- | --- | --- |
| 0 | This audit | `docs/phase-0-audit` | Guardian review |
| 1 | World controller + scene lifecycle, no behaviour change | `feat/world-controller` | Contract tests + build |
| 2 | Remove `key={pathname}`; move transition into the controller | `feat/persistent-transition` | Journey 1 contract test |
| 3 | Return portal in `RegistryRoomStage` | `feat/room-return-portal` | Journey 1 e2e |
| 4 | Return portal + sixth waypoint in RADARMusic | `feat/radarmusic-return` | Journey 2 e2e |
| 5 | Integrate Hub, MotherLand, Distribution | `feat/environment-integration` | Full suite |
| 6 | Functional installations | per-environment | Full suite |
| 7 | Camera and mobile refinement | `feat/camera-ux` | Device check |
| 8 | Performance and stability | `perf/lifecycle` | Profiling |
| 9 | Final verification | — | Full audit |

**Steps 1–4 are the milestone.** Nothing else starts until both journeys pass.

---

## Per-change risk and rollback

| Change | Files | Risk | Test | Rollback |
| --- | --- | --- | --- | --- |
| World controller | new `src/lib/world/*`, `AppShell.tsx`, `StudioFrameProvider.tsx` | Medium — touches the shell | Contract + build | Revert branch; shell unchanged on `main` |
| Remove pathname key | `__root.tsx` | Medium — affects every route | e2e all routes | Revert one line |
| Room return portal | `RegistryRoomStage.tsx` | Low — additive | Journey 1 | Revert branch |
| RADARMusic return + waypoint | `RadarMusicUniverseStage.tsx`, `universeMath.ts`, `universeMath.test.ts` | Low | Journey 2 | Revert branch |
| Environment integration | 3 route files | High — replaces DOM pages | Full suite | Revert branch |

**[PROPOSED]** No speculative directories are created. `src/lib/world/` is created only when Step 1 begins, and only with the files Step 1 needs.
