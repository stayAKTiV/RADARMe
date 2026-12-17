/**
 * RADAR Hub GL stage — contract tests (Phase Three, Packet P1)
 * ===========================================================
 *
 * Machine-checkable definition of the RADAR Hub stage contract. See
 * docs/architecture/PHASE_THREE_ENVIRONMENT_AUDIT.md §4.
 *
 * Run: node scripts/run-contract-tests.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ROOMS } from "@/config/environment/rooms";
import { ENVIRONMENT_ROUTES, routeEntryForPath } from "@/config/environment/routeMap";

const SRC = join(process.cwd(), "src");
const STAGE_FILE = join(SRC, "components", "rooms", "RadarHubStage.tsx");
const REGISTRY_STAGE_FILE = join(SRC, "components", "rooms", "RegistryRoomStage.tsx");
const APPSHELL_FILE = join(SRC, "components", "layout", "AppShell.tsx");

const stageSource = readFileSync(STAGE_FILE, "utf8");
const registryStageSource = readFileSync(REGISTRY_STAGE_FILE, "utf8");
const appShellSource = readFileSync(APPSHELL_FILE, "utf8");

/* ------------------------------------------------------------------ */
/* Room entry                                                          */
/* ------------------------------------------------------------------ */

test("radarhub room entry is declared and complete", () => {
  const room = ROOMS.radarhub;
  assert.ok(room, "ROOMS.radarhub must exist");
  assert.equal(room.id, "radarhub");
  assert.equal(room.number, "04");
  assert.equal(room.title, "RADAR Hub");
  assert.equal(room.access, "public");
  assert.equal(room.route, "/hub");
  assert.equal(room.returnTo, "hallway");
  assert.ok(room.hotspots.length >= 2, "radarhub must declare its hotspots");
  assert.ok(room.destinations.length >= 1, "radarhub must declare its destinations");
  assert.match(room.accentHex, /^#[0-9A-Fa-f]{6}$/);
});

test("radarhub hotspots resolve to declared destinations", () => {
  const room = ROOMS.radarhub;
  const ids = new Set(room.destinations.map((d) => d.id));
  for (const hs of room.hotspots) {
    if (hs.destinationId) {
      assert.ok(ids.has(hs.destinationId), `${hs.id} -> unknown destination ${hs.destinationId}`);
    }
  }
});

test("radarhub returnTo resolves to a room with a route", () => {
  const room = ROOMS.radarhub;
  const target = ROOMS[room.returnTo];
  assert.ok(target, "returnTo must resolve to a declared room");
  assert.ok(target.route, "returnTo room must declare a route");
});

/* ------------------------------------------------------------------ */
/* Route mapping                                                       */
/* ------------------------------------------------------------------ */

test("/hub maps to radarhub as an environment route", () => {
  const entry = ENVIRONMENT_ROUTES.find((r) => r.roomId === "radarhub");
  assert.ok(entry, "radarhub must have an environment route entry");
  assert.equal(entry!.path, "/hub");
  assert.equal(entry!.environment, true);
  assert.equal(entry!.exists, true);
  assert.equal(entry!.access, "public");
  assert.equal(routeEntryForPath("/hub")?.roomId, "radarhub");
});

test("/hub subroutes stay DOM application routes", () => {
  const sub = routeEntryForPath("/hub/distribution");
  assert.ok(sub, "/hub/distribution must resolve");
  assert.equal(sub!.environment, false, "/hub/distribution must remain a DOM route");
  assert.equal(sub!.roomId, "radarhub");
});

/* ------------------------------------------------------------------ */
/* Renderer ownership                                                  */
/* ------------------------------------------------------------------ */

test("RadarHubStage constructs no renderer and schedules no frames", () => {
  assert.equal(
    stageSource.includes("new THREE.WebGLRenderer"),
    false,
    "RadarHubStage must not construct a WebGLRenderer",
  );
  assert.equal(
    stageSource.includes("requestAnimationFrame(") || stageSource.includes("cancelAnimationFrame("),
    false,
    "RadarHubStage must use the host-owned animation loop",
  );
  assert.equal(
    stageSource.includes("renderer.dispose()"),
    false,
    "RadarHubStage must not dispose the controller-owned renderer",
  );
});

test("RadarHubStage renders through RegistryRoomStage for radarhub", () => {
  assert.match(stageSource, /RegistryRoomStage/);
  assert.match(stageSource, /roomId="radarhub"/);
  assert.match(stageSource, /ROOMS\.radarhub/);
});

test("RegistryRoomStage borrows the shared renderer and host loop", () => {
  assert.match(registryStageSource, /useSharedWorldRenderer/);
  assert.match(registryStageSource, /attachCanvas/);
  assert.match(registryStageSource, /configureSharedRenderer/);
  assert.match(registryStageSource, /registerFrameLoop/);
  assert.equal(registryStageSource.includes("new THREE.WebGLRenderer"), false);
});

/* ------------------------------------------------------------------ */
/* Reduced motion                                                      */
/* ------------------------------------------------------------------ */

test("RegistryRoomStage honours prefers-reduced-motion and exposes it", () => {
  assert.match(registryStageSource, /prefers-reduced-motion: reduce/);
  assert.match(registryStageSource, /data-reduced-motion/);
});

/* ------------------------------------------------------------------ */
/* Escape-to-return                                                    */
/* ------------------------------------------------------------------ */

test("RegistryRoomStage returns to the declared returnTo on Escape", () => {
  assert.match(registryStageSource, /e\.key !== "Escape"/);
  assert.match(registryStageSource, /ROOMS\[room\.returnTo\]/);
});

test("RadarHubStage delegates Escape to the shared registry stage and offers a visible return control", () => {
  // B2: the shared RegistryRoomStage owns Escape-to-return; the wrapper must
  // not register a second window keydown listener.
  assert.equal(stageSource.includes('e.key !== "Escape"'), false);
  assert.equal(stageSource.includes("addEventListener(\"keydown\""), false);
  assert.match(stageSource, /radarhub-return-hallway/);
  assert.match(stageSource, /ROOMS\[room\.returnTo\]/);
});

/* ------------------------------------------------------------------ */
/* Mount point                                                         */
/* ------------------------------------------------------------------ */

test("AppShell mounts RadarHubStage on the exact /hub path only", () => {
  assert.match(appShellSource, /pathname === "\/hub"/);
  assert.match(appShellSource, /<RadarHubStage \/>/);
  assert.match(appShellSource, /isRadarHubRoom/);
});
