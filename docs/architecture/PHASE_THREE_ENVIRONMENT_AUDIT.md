# RADARMe — Phase Three Environment Audit

**Packet:** P1 — WS-B (3D World / Environment)
**Branch:** `feat/phase-three-radar-hub-gl` (off `phase-two-finalization` @ `82e1a5de374a4221c920fe839ad6f3852b12b099`)
**Date:** 2026-12-17
**Scope:** environment registry audit + RADAR Hub GL stage. No merge, no deploy.

---

## 1. What the registry already declares for `radarhub`

`src/config/environment/rooms.ts` already contains a complete Room 04 entry. Nothing
had to be added to the registry for this packet.

| Field          | Declared value                                                                                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`           | `radarhub`                                                                                                                                                                                                                                                               |
| `number`       | `04`                                                                                                                                                                                                                                                                     |
| `title`        | `RADAR Hub`                                                                                                                                                                                                                                                              |
| `signLabel`    | `RADAR Hub\nSubmissions & Opportunities`                                                                                                                                                                                                                                 |
| `subtitle`     | `Reception · submission stations · opportunities`                                                                                                                                                                                                                        |
| `access`       | `public`                                                                                                                                                                                                                                                                 |
| `status`       | `foundation`                                                                                                                                                                                                                                                             |
| `accentHex`    | `#7FC8F8`                                                                                                                                                                                                                                                                |
| `lighting`     | ambient `0.3`, key `0.7`, accent `#7FC8F8`, atmosphere `0.14`, `followsDeviceTheme: true`                                                                                                                                                                                |
| `assets`       | `{}` (no hero, no logos, no textures)                                                                                                                                                                                                                                    |
| `hotspots`     | 2 — `hs-hub-ballot` (Ballot Box, `select`, → `dest-hub-music`), `hs-hub-opportunities` (Opportunity Wall, `select`, → `dest-hub-opportunities`)                                                                                                                          |
| `destinations` | 6 — `dest-hub-music` (`/hub/distribution`), `dest-hub-playlist` (`/hub/playlist-pitch`), `dest-hub-marketing` (`/hub/marketing`), `dest-hub-editorial` (`/hub/editorial`), `dest-hub-opportunities` (`/intelligence/opportunities`), `dest-hub-support` (`/hub/support`) |
| `returnTo`     | `hallway`                                                                                                                                                                                                                                                                |
| `route`        | `/hub`                                                                                                                                                                                                                                                                   |

`src/config/environment/routeMap.ts` declares `/hub` as an environment route
(`roomId: "radarhub"`, `exists: true`, `environment: true`, `access: "public"`,
`status: "foundation"`), and the `/hub/*` application routes as `environment: false`.
`src/config/environment/wings.ts` exposes the room through the Store & Hub wing
(`wing-door-hub`, `to: "/hub"`).

## 2. What a registry-driven GL stage needs

A room can be rendered by `RegistryRoomStage` when the registry supplies:

1. **Identity** — `id`, `title`, `description` (used for the section label and the
   error-boundary fallback).
2. **Lighting preset** — `lighting.ambient`, `lighting.key`, `lighting.accentHex`,
   `lighting.atmosphere`, `lighting.followsDeviceTheme`. The stage derives ambient,
   key and accent lights, fog density and day/night exposure from these.
3. **Hotspots with room-space positions** — each hotspot becomes a standing exhibit
   (pedestal + artifact + plaque) or, when `position.y >= 2.5`, a wall billboard.
   `interaction: "select"` plus a non-pending destination makes the exhibit pickable.
4. **Destinations** — `kind` (`internal` → `to`, `external` → `externalUrl`),
   `status` (a `pending` destination is never rendered as live), `label`.
5. **Return path** — `returnTo` must resolve to a room with a `route`; the stage
   uses it for Escape-to-return.
6. **Route** — `route` is the path the room is mounted on.

The stage itself needs no per-room code: it reads `ROOMS[roomId]` and renders what
is declared. `RegistryRoomStage` already borrows the single shared
`THREE.WebGLRenderer` (`useSharedWorldRenderer` → `attachCanvas` →
`configureSharedRenderer`) and registers its frame callback with the host-owned
rAF loop (`registerFrameLoop`). It never constructs a renderer or schedules frames.

## 3. Gaps found

| #   | Gap                                                                                                       | Impact                                                                           | Resolution in this packet                                                             |
| --- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| G1  | `radarhub` had no GL mount. `/hub` rendered the DOM `HubHome` page.                                       | Room 04 was DOM-only.                                                            | Mounted `RadarHubStage` on the exact `/hub` path.                                     |
| G2  | `RegistryRoomStage` had no Escape-to-return handler.                                                      | A visitor could not leave a registry room by keyboard.                           | Added a registry-driven Escape handler (`ROOMS[room.returnTo].route`).                |
| G3  | `RegistryRoomStage` did not expose reduced-motion state to the DOM.                                       | Reduced-motion behaviour was internal only and untestable.                       | Added `data-reduced-motion` on the stage section, synced to `prefers-reduced-motion`. |
| G4  | `radarhub.assets` is empty.                                                                               | No brand mark on the Hub billboard; the stage renders the procedural shell only. | Left as declared — no invented asset. Tracked as an owner-input gap.                  |
| G5  | `radarhub.status` is `foundation`; submission forms have no verified backend.                             | The room must not claim live submission.                                         | Status left unchanged; destinations keep their `foundation` status.                   |
| G6  | `src/lib/world/environmentRuntime.ts` lists `radarhub` as `dom` capability.                               | The runtime capability map is now stale for Room 04.                             | **Not changed** — `src/lib/world/**` is frozen for WS-B. Filed as a WS-C request.     |
| G7  | `src/routes/**` is owned by the Lead, so `/hub` could not be re-pointed at the stage from its route file. | Needed a mount point.                                                            | Smallest additive edit in `src/components/layout/AppShell.tsx` (see §5).              |

## 4. Proposed stage contract

A Phase Three GL room stage must satisfy all of the following. The contract test
`src/components/rooms/radarHubStage.contract.test.ts` enforces them for RADAR Hub.

1. **Registry-driven.** The stage reads its room from `ROOMS` and renders through
   `RegistryRoomStage`; it declares no room data of its own.
2. **Single renderer.** No `new THREE.WebGLRenderer` anywhere in the stage file.
   The renderer is borrowed from `useSharedWorldRenderer`.
3. **Host-owned loop.** No `requestAnimationFrame` / `cancelAnimationFrame` in the
   stage file; frames come from `registerFrameLoop`.
4. **No renderer disposal.** The stage never calls `renderer.dispose()`.
5. **Route mapping.** The room's `route` in `rooms.ts` matches its environment
   route entry in `routeMap.ts`, and that entry has `environment: true`.
6. **Reduced motion.** The stage honours `prefers-reduced-motion: reduce` and
   exposes the state via `data-reduced-motion`.
7. **Escape-to-return.** Escape navigates to `ROOMS[room.returnTo].route`; a
   visible return control does the same.
8. **No fake shell.** A room is only mounted as GL when its registry entry exists
   and its stage is real; unstarted rooms stay DOM.

## 5. Mount-point deviation (recorded)

`src/routes/**` is outside the WS-B write boundary, so `/hub` could not be
re-pointed from `src/routes/hub.index.tsx`. The stage is mounted from
`src/components/layout/AppShell.tsx`:

- `isRadarHubRoom = pathname === "/hub"` (exact match only),
- `/hub` is added to the full-bleed route list,
- when `isRadarHubRoom`, `<RadarHubStage />` is rendered in place of the route
  children.

`/hub/*` subroutes (`/hub/distribution`, `/hub/playlist-pitch`, …) are unaffected
and remain DOM application pages. This is the only file touched outside the
declared WS-B scope; it is an additive, three-line change and is called out in the
PR body for Lead review.

## 6. Out of scope / next

- Distribution Services GL and MotherLand GL are separate packets (Gate 3).
- `environmentRuntime.ts` capability map update is a WS-C request (G6).
- Hub brand artwork is an owner-input gap (G4).

## 7. Mount detail — lazy chunk

`RadarHubStage` is `lazy()`-imported in `AppShell` and rendered inside a
`<Suspense fallback={null}>` boundary, mirroring `WingPassage3D`. It pulls in
`three`, so keeping it out of the AppShell entry chunk means the hallway and
DOM routes do not pay for it at load. The homepage E2E hallway mount is
unchanged by this packet.
