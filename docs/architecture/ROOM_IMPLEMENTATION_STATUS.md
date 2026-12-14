# RADARMe — Room Implementation Status Reconciliation

**Audited against:** `main` @ `d76a0f5`, plus `feat/world-runtime-and-radarroom`
**Date:** 2026-12-14

This document records what each destination in RADARMe **actually is** on the
current main branch — not what the brief or the registry copy claims. It exists
because several rooms were described as 3D environments when they are DOM pages,
and one room had two competing implementations.

---

## 1. The five categories

| Category | Meaning |
|---|---|
| **Complete 3D environment** | A real Three.js stage with its own scene, lighting and interaction. |
| **Registry-driven 3D shell** | A generic GL stage that renders whatever the registry declares, with no bespoke art. |
| **DOM-only route** | A React page. No WebGL. |
| **Incomplete prototype** | A stage that exists but is not mounted by any route. |
| **Unmerged branch / PR** | Work that is not on main. |

---

## 2. Per-room status

| Room | Route | Status | Evidence |
|---|---|---|---|
| **Studio Hallway** | `/` | **Complete 3D environment** | `StudioHallway3D.tsx` — the master visual reference. Doors, plaques, wall art, lighting. |
| **Wing Passage** | (overlay) | **Complete 3D environment** | `WingPassage3D.tsx` — enclosed corridor, accent-lit doors. |
| **RADARMusic** | `/radarmusic` | **Complete 3D environment** | `RadarMusicUniverseStage.tsx` — five celestial waypoints. |
| **The RADARRoom** | `/media` | **Complete 3D environment** | `RadarRoomGLStage.tsx` — rebuilt from the owner's reference (see `RADARROOM_REFERENCE.md`). |
| **RADARStore** | `/market` | **Registry-driven 3D shell** | `RegistryRoomStage.tsx` — generic GL stage, no bespoke art. |
| **RADAR Hub** | `/hub` | **DOM-only route** | No GL stage. |
| **Distribution Services** | `/distribution` | **DOM-only route** | No GL stage. Server-side HMAC cookie loader. |
| **MotherLand** | `/motherland` | **DOM-only route** | No GL stage. |
| **Exit** | (external) | **External** | Leaves the building. |

**Only four of the seven environments are GL.** RADAR Hub, Distribution and
MotherLand are DOM pages. Any document that calls them "3D environments" is
wrong.

---

## 3. The Store/Hub wing — three doors

The wing behind the Store/Hub plaque carries **three** doors, not two:

| Door | Label | Route | Access |
|---|---|---|---|
| A | **RADARStore** | `/market` | public |
| B | **RADAR Hub** | `/hub` | public |
| C | **Distribution Services** | `/distribution` | restricted |

### What changed
- `branchDoors` was typed as a fixed 2-tuple and `WingPassage3D` did
  `doors.slice(0, 2)` in three places, so a third door was silently dropped.
- The type is now `BranchDoorDestination[]` (variable length), the adapter
  projects **every** door the wing declares, and the renderer computes its
  layout from the door count — leaf width, spread, jambs, plaques and lights
  all derive from `doors.length`.

### RADARKit is not a door
`WINGS[1].doors[0]` was labelled **"RADARKit"** while pointing at
`/distribution`. That conflated the application with the room.

**RADARKit is an independent professional application**, introduced from
**inside Distribution Services**, opening `radarkit.radarcharts.net` externally.
It is not a room, not a door, and not a substitute name for the Distribution
room. The door is now labelled **"Distribution Services"**, and RADARKit appears
as a sub-link within it.

A contract test (`RADARKit is an application, never a door`) enforces this.

---

## 4. Orphaned code

| File | Lines | Status |
|---|---|---|
| `src/components/rooms/RadarRoomLoungeStage.tsx` | 571 | **Orphaned** — imported by no route. A competing duplicate of the RADARRoom. |
| `src/components/rooms/RoomCustomizerDock.tsx` | — | **Orphaned** — imported by nothing. |

`RadarRoomLoungeStage` should be deleted once the rebuilt `RadarRoomGLStage` is
confirmed in production. It is not deleted in this branch because the room
rework is still under owner review.

---

## 5. Open pull requests

| PR | Base | Status |
|---|---|---|
| #3 | `dd1945f` | **Stale** — base is not an ancestor of main. Cannot merge as-is. |
| #5 | `dd1945f` | **Stale** — same. |
| #6 | `b586975` | **Stale** — base is not an ancestor of main. |
| #7 | `b586975` | **Stale** — same. |
| #9 | — | **DO NOT TOUCH** (standing instruction). |

None of the stale PRs is a foundation for the world-runtime work.

---

## 6. What this means for the migration

- The registry in `src/config/environment/rooms.ts` is the **single source of
  truth**. No competing room definitions.
- `StudioHallway3D` is the **master visual reference** — do not rebuild it.
- There are **five independent `WebGLRenderer` instances** (hallway, wing,
  radarmusic, radarroom, registry shell). Each disposes correctly. The
  persistent World Controller is an **additive** migration, not a rewrite.
- The scene destruction on navigation is caused by `key={pathname}` in
  `__root.tsx`, which remounts the route subtree. The door animation is real;
  the spatial transition is not.
