/**
 * MotherLand GL stage — contract tests (Phase Three)
 * ==================================================
 *
 * Machine-checkable definition of the MotherLand stage contract, mirroring
 * radarHubStage.contract.test.ts.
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
const STAGE_FILE = join(SRC, "components", "rooms", "MotherLandStage.tsx");
const REGISTRY_STAGE_FILE = join(SRC, "components", "rooms", "RegistryRoomStage.tsx");
const APPSHELL_FILE = join(SRC, "components", "layout", "AppShell.tsx");

const stageSource = readFileSync(STAGE_FILE, "utf8");
const registryStageSource = readFileSync(REGISTRY_STAGE_FILE, "utf8");
const appShellSource = readFileSync(APPSHELL_FILE, "utf8");

/* Room entry */

test("motherland room entry is declared and complete", () => {
  const room = ROOMS.motherland;
  assert.ok(room, "ROOMS.motherland must exist");
  assert.equal(room.id, "motherland");
  assert.equal(room.number, "06");
  assert.equal(room.title, "MotherLand");
  assert.equal(room.access, "public");
  assert.equal(room.route, "/motherland");
  assert.equal(room.returnTo, "hallway");
  assert.ok(room.hotspots.length >= 2, "motherland must declare its hotspots");
  assert.ok(room.destinations.length >= 1, "motherland must declare its destinations");
  assert.match(room.accentHex, /^#[0-9A-Fa-f]{6}$/);
});

test("motherland hotspots resolve to declared destinations", () => {
  const room = ROOMS.motherland;
  const ids = new Set(room.destinations.map((d) => d.id));
  for (const hs of room.hotspots) {
    if (hs.destinationId) {
      assert.ok(ids.has(hs.destinationId), `${hs.id} -> unknown destination ${hs.destinationId}`);
    }
  }
});

test("motherland returnTo resolves to a room with a route", () => {
  const room = ROOMS.motherland;
  const target = ROOMS[room.returnTo];
  assert.ok(target, "returnTo must resolve to a declared room");
  assert.ok(target.route, "returnTo room must declare a route");
});

/* Route mapping */

test("/motherland maps to motherland as an environment route", () => {
  const entry = ENVIRONMENT_ROUTES.find(
    (r) => r.roomId === "motherland" && r.path === "/motherland",
  );
  assert.ok(entry, "motherland must have an environment route entry");
  assert.equal(entry!.environment, true);
  assert.equal(entry!.exists, true);
  assert.equal(entry!.access, "public");
  assert.equal(routeEntryForPath("/motherland")?.roomId, "motherland");
});

test("/motherland subroutes stay DOM application routes", () => {
  const sub = routeEntryForPath("/motherland/feed");
  assert.ok(sub, "/motherland/feed must resolve");
  assert.equal(sub!.environment, false, "/motherland/feed must remain a DOM route");
  assert.equal(sub!.roomId, "motherland");
});

/* Renderer ownership */

test("MotherLandStage constructs no renderer and schedules no frames", () => {
  assert.equal(stageSource.includes("new THREE.WebGLRenderer"), false);
  assert.equal(
    stageSource.includes("requestAnimationFrame(") || stageSource.includes("cancelAnimationFrame("),
    false,
  );
  assert.equal(stageSource.includes("renderer.dispose()"), false);
});

test("MotherLandStage renders through RegistryRoomStage for motherland", () => {
  assert.match(stageSource, /RegistryRoomStage/);
  assert.match(stageSource, /roomId="motherland"/);
  assert.match(stageSource, /ROOMS\.motherland/);
});

test("RegistryRoomStage borrows the shared renderer and host loop", () => {
  assert.match(registryStageSource, /useSharedWorldRenderer/);
  assert.match(registryStageSource, /attachCanvas/);
  assert.match(registryStageSource, /configureSharedRenderer/);
  assert.match(registryStageSource, /registerFrameLoop/);
  assert.equal(registryStageSource.includes("new THREE.WebGLRenderer"), false);
});

/* Reduced motion */

test("RegistryRoomStage honours prefers-reduced-motion and exposes it", () => {
  assert.match(registryStageSource, /prefers-reduced-motion: reduce/);
  assert.match(registryStageSource, /data-reduced-motion/);
});

/* Escape-to-return */

test("RegistryRoomStage returns to the declared returnTo on Escape", () => {
  assert.match(registryStageSource, /e\.key !== "Escape"/);
  assert.match(registryStageSource, /ROOMS\[room\.returnTo\]/);
});

test("MotherLandStage delegates Escape to the shared registry stage and offers a visible return control", () => {
  assert.equal(stageSource.includes('e.key !== "Escape"'), false);
  assert.equal(stageSource.includes("addEventListener(\"keydown\""), false);
  assert.match(stageSource, /motherland-return-hallway/);
  assert.match(stageSource, /ROOMS\[room\.returnTo\]/);
});

/* Mount point */

test("AppShell mounts MotherLandStage on the exact /motherland path only", () => {
  assert.match(appShellSource, /pathname === "\/motherland"/);
  assert.match(appShellSource, /<MotherLandStage \/>/);
  assert.match(appShellSource, /isMotherLandRoom/);
});
