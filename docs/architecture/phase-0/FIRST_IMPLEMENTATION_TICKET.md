# RADARMe — First Implementation Ticket
## Deliverable 10 — Persistent Spatial Navigation Foundation

**Author:** RADARMe Principal Architect
**Date:** 2026-12-13
**Baseline:** `40575dc` on `main`
**Proposed branch:** `feat/world-controller`
**Depends on:** Guardian review of `PHASE_0_AUDIT.md` and `IMPLEMENTATION_BLUEPRINT.md`

---

## TASK

Introduce the missing runtime layer — a world controller with scene lifecycle — **without changing any user-visible behaviour**. This ticket adds the foundation only. It does not yet make the hallway persist across a room entry; that is the next ticket.

**Why this order:** the audit established that the hallway is destroyed because `navigate()` unmounts the route and `key={pathname}` forces a remount. Fixing that requires somewhere for the hallway's state to live. Building the controller first, with no behaviour change, means the risky part (the transition) lands on a foundation that is already tested.

---

## CURRENT STATE

- `AppShell` and `StudioFrameProvider` are persistent. [VERIFIED]
- `__root.tsx` wraps the outlet in `<div key={pathname}>`, remounting the route subtree on every navigation. [VERIFIED]
- `routes/index.tsx` `enterDoorwayOrWing` animates the door, then calls `navigate()` after a `setTimeout`. [VERIFIED]
- Five stages each own a renderer, scene, camera and loop, and each disposes on unmount. [VERIFIED]
- No world controller, transition manager or scene lifecycle manager exists. [VERIFIED]
- `ROOMS` / `ROOM_ORDER` in `src/config/environment/rooms.ts` is the data registry. [VERIFIED]

---

## SCOPE — what this ticket does

1. **Create `src/lib/world/`** with the minimum the controller needs:
   - `types.ts` — `EnvironmentId`, `TransitionState`, `CameraState`, `EnvironmentRuntime`.
   - `environmentRuntime.ts` — derives a runtime registry from `ROOMS` (id, route, arrival pose, entrance). **Derives; does not duplicate.**
   - `worldController.ts` — a framework-agnostic store holding: current environment, previous environment, entrance used, per-environment camera state, transition state, readiness.
   - `worldController.test.ts` — contract suite (auto-discovered by `run-contract-tests.mjs`).

2. **Wire the controller into `StudioFrameProvider`** so it is available to every route, alongside the existing studio frame state. No existing field changes.

3. **Add lifecycle hooks to the stages** — an `active` prop that stops the animation loop when false, without disposing. Default `true`, so behaviour is unchanged.

4. **Do not** remove `key={pathname}`. **Do not** change `enterDoorwayOrWing`. **Do not** add a return portal. Those are the next ticket.

---

## OUT OF SCOPE

- Changing navigation behaviour
- Removing the pathname key
- Return portals
- The sixth RADARMusic waypoint
- Converting Hub / MotherLand / Distribution to GL
- Any visual change

---

## FILES EXPECTED TO CHANGE

| File | Change |
| --- | --- |
| `src/lib/world/types.ts` | new |
| `src/lib/world/environmentRuntime.ts` | new |
| `src/lib/world/worldController.ts` | new |
| `src/lib/world/worldController.test.ts` | new |
| `src/components/layout/StudioFrameProvider.tsx` | extend — expose controller |
| `src/components/layout/StudioFrameContext.tsx` | extend — add controller to the context type |
| `src/components/rooms/RegistryRoomStage.tsx` | add `active` prop, default true |
| `src/components/rooms/RadarMusicUniverseStage.tsx` | add `active` prop, default true |
| `src/components/rooms/RadarRoomGLStage.tsx` | add `active` prop, default true |

**Not touched:** `src/config/environment/**`, `StudioHallway3D.tsx`, `__root.tsx`, `routes/index.tsx`, PR #9.

---

## REQUIRED TESTS

Contract suite `worldController.test.ts` must assert:

1. The runtime registry contains exactly the environments declared in `ROOMS` — no more, no fewer.
2. Every runtime entry's route matches its `ROOMS` entry.
3. `requestTransition` from hallway to a registered environment sets `current`, records `previous` and the entrance.
4. Returning restores the recorded camera state for the origin environment.
5. An unregistered destination is rejected and leaves state unchanged.
6. An interrupted transition resets to a known-good state rather than a partial one.
7. Deactivating an environment stops its loop flag but does not mark it disposed.

Plus the existing 131 assertions must still pass.

---

## VERIFICATION COMMANDS

```
npm run typecheck
npm run lint
npm run test:contract
npm run build
```

All four must exit 0. The exact output is reported in the PR.

---

## RISKS

| Risk | Mitigation |
| --- | --- |
| Touching the shell could regress every route | Controller is additive; no existing field changes; full e2e run |
| A second source of truth for environments | Runtime registry is derived from `ROOMS`; a contract test asserts they match |
| The `active` prop could stop a loop that should run | Defaults to `true`; no caller passes `false` in this ticket |
| Scope creep into the transition | Explicitly out of scope; the next ticket owns it |

---

## ROLLBACK

Revert the branch. `main` is untouched. The controller is additive, so no revert path is needed beyond deleting the branch.

---

## DEFINITION OF DONE

- [ ] `src/lib/world/` exists with the four files above
- [ ] The controller is reachable from every route via `useStudioFrame()`
- [ ] Stages accept `active` and stop their loop when false, without disposing
- [ ] `worldController.test.ts` passes with all 7 assertions
- [ ] The existing 131 contract assertions still pass
- [ ] typecheck, lint and build all exit 0
- [ ] No user-visible behaviour changed
- [ ] PR opened against `main` with the required report format and real CI status
- [ ] Guardian Shield has reviewed the diff

---

## NEXT TICKET (not this one)

`feat/persistent-transition` — remove `key={pathname}`, route `enterDoorwayOrWing` through the controller, and prove **Journey 1: hallway → room → hallway** with the hallway deactivated rather than destroyed.
