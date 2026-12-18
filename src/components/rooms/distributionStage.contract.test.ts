/**
 * Distribution Services GL stage — contract tests (Phase Three)
 * ============================================================
 *
 * Machine-checkable definition of the Distribution Services stage contract,
 * including the restricted-access boundary. See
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
const STAGE_FILE = join(SRC, "components", "rooms", "DistributionStage.tsx");
const REGISTRY_STAGE_FILE = join(SRC, "components", "rooms", "RegistryRoomStage.tsx");
const ROUTE_FILE = join(SRC, "routes", "distribution.tsx");
const APPSHELL_FILE = join(SRC, "components", "layout", "AppShell.tsx");

const stageSource = readFileSync(STAGE_FILE, "utf8");
const registryStageSource = readFileSync(REGISTRY_STAGE_FILE, "utf8");
const routeSource = readFileSync(ROUTE_FILE, "utf8");
const appShellSource = readFileSync(APPSHELL_FILE, "utf8");

/* ------------------------------------------------------------------ */
/* Room entry                                                          */
/* ------------------------------------------------------------------ */

test("distribution room entry is declared and complete", () => {
  const room = ROOMS.distribution;
  assert.ok(room, "ROOMS.distribution must exist");
  assert.equal(room.id, "distribution");
  assert.equal(room.number, "05");
  assert.equal(room.access, "restricted");
  assert.equal(room.route, "/distribution");
  assert.equal(room.returnTo, "hallway");
  assert.ok(room.hotspots.length >= 2, "distribution must declare its hotspots");
  assert.ok(room.destinations.length >= 1, "distribution must declare its destinations");
  assert.match(room.accentHex, /^#[0-9A-Fa-f]{6}$/);
});

test("distribution hotspots resolve to declared destinations", () => {
  const room = ROOMS.distribution;
  const ids = new Set(room.destinations.map((d) => d.id));
  for (const hs of room.hotspots) {
    if (hs.destinationId) {
      assert.ok(ids.has(hs.destinationId), `${hs.id} -> unknown destination ${hs.destinationId}`);
    }
  }
});

test("distribution returnTo resolves to a room with a route", () => {
  const room = ROOMS.distribution;
  const target = ROOMS[room.returnTo];
  assert.ok(target, "returnTo must resolve to a declared room");
  assert.ok(target.route, "returnTo room must declare a route");
});

/* ------------------------------------------------------------------ */
/* Route mapping                                                       */
/* ------------------------------------------------------------------ */

test("/distribution maps to distribution as a restricted environment route", () => {
  const entry = ENVIRONMENT_ROUTES.find((r) => r.roomId === "distribution");
  assert.ok(entry, "distribution must have an environment route entry");
  assert.equal(entry!.path, "/distribution");
  assert.equal(entry!.environment, true);
  assert.equal(entry!.exists, true);
  assert.equal(entry!.access, "restricted");
  assert.equal(routeEntryForPath("/distribution")?.roomId, "distribution");
});

test("/hub/distribution stays a DOM application route, not the studio", () => {
  const sub = routeEntryForPath("/hub/distribution");
  assert.ok(sub, "/hub/distribution must resolve");
  assert.equal(sub!.environment, false, "/hub/distribution must remain a DOM route");
  assert.equal(sub!.roomId, "radarhub");
});

/* ------------------------------------------------------------------ */
/* Renderer ownership                                                  */
/* ------------------------------------------------------------------ */

test("DistributionStage constructs no renderer and schedules no frames", () => {
  assert.equal(
    stageSource.includes("new THREE.WebGLRenderer"),
    false,
    "DistributionStage must not construct a WebGLRenderer",
  );
  assert.equal(
    stageSource.includes("requestAnimationFrame(") || stageSource.includes("cancelAnimationFrame("),
    false,
    "DistributionStage must use the host-owned animation loop",
  );
  assert.equal(
    stageSource.includes("renderer.dispose()"),
    false,
    "DistributionStage must not dispose the controller-owned renderer",
  );
});

test("DistributionStage renders through RegistryRoomStage for distribution", () => {
  assert.match(stageSource, /RegistryRoomStage/);
  assert.match(stageSource, /roomId="distribution"/);
  assert.match(stageSource, /ROOMS\.distribution/);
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

test("DistributionStage delegates Escape to the shared registry stage and offers a visible return control", () => {
  assert.equal(stageSource.includes('e.key !== "Escape"'), false);
  assert.equal(stageSource.includes('addEventListener("keydown"'), false);
  assert.match(stageSource, /distribution-return-hallway/);
  assert.match(stageSource, /ROOMS\[room\.returnTo\]/);
});

/* ------------------------------------------------------------------ */
/* Access gate — server-enforced, stage only after the gate            */
/* ------------------------------------------------------------------ */

test("the /distribution route keeps the server session loader", () => {
  assert.match(routeSource, /getServerSession/);
  assert.match(routeSource, /loader:\s*async\s*\(\)\s*=>\s*await\s+getServerSession\(\)/);
});

test("the GL stage is only reachable after the unauthenticated early return", () => {
  const gateIdx = routeSource.indexOf("if (!session.authenticated) return <RestrictedGate />");
  assert.ok(gateIdx >= 0, "the route must keep the !session.authenticated gate");
  const stageIdx = routeSource.indexOf("<DistributionStage />");
  assert.ok(stageIdx > gateIdx, "DistributionStage must be referenced only after the gate");
  assert.match(routeSource, /lazy\(/);
  assert.match(routeSource, /<Suspense/);
});

test("AppShell does not mount the Distribution stage (the route owns the gate)", () => {
  assert.equal(
    appShellSource.includes("DistributionStage"),
    false,
    "AppShell must not mount DistributionStage — it would bypass the server gate",
  );
});

/* ------------------------------------------------------------------ */
/* B4 — release-management workflows stay reachable                    */
/* ------------------------------------------------------------------ */

test("DistributionStage keeps release, catalogue and account destinations reachable", () => {
  assert.match(stageSource, /distribution-workspace/);
  assert.match(stageSource, /room\.destinations/);
  assert.match(stageSource, /distribution-destination-orders/);
  assert.match(stageSource, /distribution-destination-account/);
  assert.match(stageSource, /to="\/hub\/orders"/);
  assert.match(stageSource, /to="\/settings"/);
});

test("DistributionStage does not present DSP delivery or RADARKit as live", () => {
  assert.match(stageSource, /not live/);
  assert.match(stageSource, /DSP delivery and the\s+RADARKit handoff are not live/);
  const room = ROOMS.distribution;
  const radarkit = room.destinations.find((d) => d.id === "dest-dist-radarkit");
  assert.ok(radarkit, "RADARKit destination must remain declared");
  assert.equal(radarkit!.status, "pending");
});
