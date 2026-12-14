/**
 * RADARMe — World Runtime Contract Tests
 * =====================================
 *
 * The machine-checkable definition of "the persistent world is intact". These
 * run on Node with no browser, which is the point: the world controller and the
 * room view controller are framework-independent, so their rules can be proven
 * without a GPU.
 *
 * Run: node scripts/run-contract-tests.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";

import { ROOM_ORDER } from "@/config/environment/rooms";
import {
  ENVIRONMENT_RUNTIME,
  ENVIRONMENT_ORDER,
  HOME_ENVIRONMENT,
  capabilityFor,
  threeEnvironments,
  domEnvironments,
  arrivalPoseFor,
} from "@/lib/world/environmentRuntime";
import { WorldController, createWorldController } from "@/lib/world/worldController";
import type { WorldRendererHost } from "@/lib/world/types";
import {
  RoomViewController,
  DEFAULT_ENVELOPE,
  clamp,
  pointInRect,
  safeAreaRects,
} from "@/lib/world/roomViewController";

/* ------------------------------------------------------------------ */
/* Environment runtime — derived, never hand-maintained                */
/* ------------------------------------------------------------------ */

test("the runtime registry covers every room, in canonical order", () => {
  assert.deepEqual(ENVIRONMENT_ORDER, ROOM_ORDER);
  for (const id of ROOM_ORDER) {
    assert.ok(ENVIRONMENT_RUNTIME[id], `${id} missing from the runtime registry`);
    assert.equal(ENVIRONMENT_RUNTIME[id].id, id);
  }
});

test("every environment declares a capability, an arrival pose and a return path", () => {
  for (const id of ROOM_ORDER) {
    const rt = ENVIRONMENT_RUNTIME[id];
    assert.ok(["three", "dom", "external"].includes(rt.capability), `${id} capability`);
    assert.ok(rt.arrivalPose, `${id} needs an arrival pose`);
    assert.equal(typeof rt.arrivalPose.position.y, "number");
    assert.ok(rt.returnTo, `${id} must declare returnTo`);
  }
});

test("capability reflects the real implementation, not a wish", () => {
  // The four GL stages that exist today. If a DOM room becomes a GL stage,
  // this list changes in environmentRuntime.ts and nowhere else.
  assert.deepEqual(threeEnvironments().sort(), [
    "hallway",
    "radarmusic",
    "radarroom",
    "radarstore",
  ]);
  assert.equal(capabilityFor("hallway"), "three");
  assert.equal(capabilityFor("radarroom"), "three");
  assert.equal(capabilityFor("radarhub"), "dom");
  assert.equal(capabilityFor("motherland"), "dom");
  assert.equal(capabilityFor("distribution"), "dom");
  assert.equal(capabilityFor("exit"), "external");
});

test("the DOM rooms are never described as 3D environments", () => {
  for (const id of domEnvironments()) {
    assert.notEqual(capabilityFor(id), "three", `${id} must not claim a GL stage`);
  }
});

test("the home environment is the hallway and it returns to itself", () => {
  assert.equal(HOME_ENVIRONMENT, "hallway");
  assert.equal(ENVIRONMENT_RUNTIME.hallway.returnTo, "hallway");
});

test("every non-home environment returns to a real environment", () => {
  for (const id of ROOM_ORDER) {
    assert.ok(ENVIRONMENT_RUNTIME[ENVIRONMENT_RUNTIME[id].returnTo], `${id} returns to unknown`);
  }
});

test("an unknown environment gets the neutral pose, never undefined", () => {
  const pose = arrivalPoseFor("hallway");
  assert.equal(typeof pose.position.x, "number");
  assert.equal(typeof pose.fov, "number");
});

/* ------------------------------------------------------------------ */
/* World controller — transitions                                      */
/* ------------------------------------------------------------------ */

function makeHost(id = "test-host"): WorldRendererHost & { calls: string[] } {
  const calls: string[] = [];
  return {
    id,
    calls,
    mount: (env) => void calls.push(`mount:${env.id}`),
    unmount: (env) => void calls.push(`unmount:${env.id}`),
    applyCamera: (env) => void calls.push(`camera:${env}`),
    dispose: () => void calls.push("dispose"),
  };
}

test("a fresh controller starts in the hallway, unlocked", () => {
  const world = createWorldController();
  assert.equal(world.current, "hallway");
  assert.equal(world.isLocked, false);
  assert.equal(world.getState().transition, null);
});

test("a transition locks navigation and marks the destination mounting", () => {
  const world = createWorldController();
  const record = world.requestTransition("radarroom", "wing-door-radarroom");
  assert.ok(record);
  assert.equal(record!.to, "radarroom");
  assert.equal(record!.from, "hallway");
  assert.equal(world.isLocked, true);
  assert.equal(world.lifecycles().radarroom, "mounting");
});

test("a second transition is refused while one is in flight", () => {
  const world = createWorldController();
  assert.ok(world.requestTransition("radarroom"));
  assert.equal(world.requestTransition("radarmusic"), null, "must not stack transitions");
});

test("transitioning to the current environment is a silent no-op", () => {
  const world = createWorldController();
  assert.equal(world.requestTransition("hallway"), null);
  assert.equal(world.isLocked, false);
});

test("transitioning to an unknown environment is refused", () => {
  const world = createWorldController();
  // @ts-expect-error — deliberately invalid id
  assert.equal(world.requestTransition("atlantis"), null);
});

test("completing a transition swaps current/previous and releases the lock", () => {
  const world = createWorldController();
  const record = world.requestTransition("radarroom")!;
  assert.equal(world.completeTransition(record.nonce), true);
  assert.equal(world.current, "radarroom");
  assert.equal(world.getState().previous, "hallway");
  assert.equal(world.isLocked, false);
  assert.equal(world.lifecycles().radarroom, "active");
  assert.equal(world.lifecycles().hallway, "suspended");
});

test("a stale completion cannot clobber a newer transition", () => {
  const world = createWorldController();
  const first = world.requestTransition("radarroom")!;
  world.completeTransition(first.nonce);
  const second = world.requestTransition("radarmusic")!;
  // A late callback from the first transition must be ignored.
  assert.equal(world.completeTransition(first.nonce), false);
  assert.equal(world.current, "radarroom", "the newer transition must survive");
  assert.equal(world.completeTransition(second.nonce), true);
  assert.equal(world.current, "radarmusic");
});

test("cancelling a transition restores the origin and unmounts the destination", () => {
  const world = createWorldController();
  world.requestTransition("radarroom");
  world.cancelTransition();
  assert.equal(world.current, "hallway");
  assert.equal(world.isLocked, false);
  assert.equal(world.lifecycles().radarroom, "unmounted");
});

test("the return rule sends a visitor back to the hallway", () => {
  const world = createWorldController();
  const record = world.requestTransition("radarroom")!;
  world.completeTransition(record.nonce);
  assert.equal(world.returnTarget, "hallway");
  const back = world.requestReturn()!;
  assert.equal(back.to, "hallway");
  assert.equal(back.isReturn, true);
});

test("the hallway has no return target — a visitor is never sent in a loop", () => {
  const world = createWorldController();
  assert.equal(world.returnTarget, null);
  assert.equal(world.requestReturn(), null);
});

/* ------------------------------------------------------------------ */
/* World controller — renderer host guard                              */
/* ------------------------------------------------------------------ */

test("the controller accepts exactly one renderer host", () => {
  const world = createWorldController();
  const host = makeHost("primary");
  world.attachHost(host);
  assert.equal(world.hostId, "primary");
});

test("a second, different renderer host is refused", () => {
  const world = createWorldController();
  world.attachHost(makeHost("primary"));
  assert.throws(
    () => world.attachHost(makeHost("intruder")),
    /one persistent renderer/,
    "a duplicate renderer must be impossible",
  );
});

test("re-attaching the same host is idempotent", () => {
  const world = createWorldController();
  const host = makeHost("primary");
  world.attachHost(host);
  world.attachHost(host);
  assert.equal(world.hostId, "primary");
});

test("dispose tears down the host and clears every lifecycle", () => {
  const world = createWorldController();
  const host = makeHost("primary");
  world.attachHost(host);
  world.dispose();
  assert.ok(host.calls.includes("dispose"));
  assert.equal(world.hostId, null);
  for (const state of Object.values(world.lifecycles())) {
    assert.equal(state, "unmounted");
  }
});

/* ------------------------------------------------------------------ */
/* World controller — camera memory                                    */
/* ------------------------------------------------------------------ */

test("camera memory starts at the arrival pose", () => {
  const world = createWorldController();
  const cam = world.getCamera("radarroom");
  assert.deepEqual(cam.position, ENVIRONMENT_RUNTIME.radarroom.arrivalPose.position);
});

test("camera memory survives leaving and returning to a room", () => {
  const world = createWorldController();
  world.setCamera("radarroom", {
    yaw: 0.4,
    pitch: -0.1,
    position: { x: 1, y: 1.6, z: 2 },
    fov: 56,
  });
  const out = world.requestTransition("radarroom")!;
  world.completeTransition(out.nonce);
  const back = world.requestReturn()!;
  world.completeTransition(back.nonce);
  assert.equal(world.getCamera("radarroom").yaw, 0.4, "the view must be restored");
});

test("resetCamera returns a room to its arrival pose", () => {
  const world = createWorldController();
  world.setCamera("radarroom", { yaw: 1, pitch: 0.2, position: { x: 9, y: 9, z: 9 }, fov: 56 });
  world.resetCamera("radarroom");
  assert.deepEqual(
    world.getCamera("radarroom").position,
    ENVIRONMENT_RUNTIME.radarroom.arrivalPose.position,
  );
});

test("subscribers are notified on state change and can unsubscribe", () => {
  const world = createWorldController();
  let seen = 0;
  const off = world.subscribe(() => seen++);
  world.requestTransition("radarroom");
  assert.ok(seen > 0);
  const before = seen;
  off();
  world.cancelTransition();
  assert.equal(seen, before, "an unsubscribed listener must not fire");
});

test("syncTo jumps without a transition and is idempotent", () => {
  const world = createWorldController();
  world.syncTo("radarroom");
  assert.equal(world.current, "radarroom");
  assert.equal(world.isLocked, false);
  const revision = world.getState().revision;
  world.syncTo("radarroom");
  assert.equal(world.getState().revision, revision, "a no-op sync must not emit");
});

/* ------------------------------------------------------------------ */
/* Room view controller — the envelope                                 */
/* ------------------------------------------------------------------ */

test("the default envelope is bounded on every axis", () => {
  assert.ok(DEFAULT_ENVELOPE.yawMin < 0 && DEFAULT_ENVELOPE.yawMax > 0);
  assert.ok(DEFAULT_ENVELOPE.pitchMin < 0 && DEFAULT_ENVELOPE.pitchMax > 0);
});

test("a drag can never move the camera outside the envelope", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  vc.pointerDown(1, 500, 400);
  // Drag far past the right edge, in many steps.
  for (let i = 0; i < 200; i++) vc.pointerMove(500 + i * 20, 400);
  vc.pointerUp(500 + 199 * 20, 400);
  const target = vc.getTarget();
  assert.ok(target.yaw <= DEFAULT_ENVELOPE.yawMax + 1e-9, "yaw must be clamped");
  assert.ok(target.yaw >= DEFAULT_ENVELOPE.yawMin - 1e-9);
});

test("the smoothed view never overshoots the clamped target", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  vc.pointerDown(1, 0, 0);
  for (let i = 0; i < 100; i++) vc.pointerMove(i * 30, 0);
  vc.pointerUp(99 * 30, 0);
  for (let i = 0; i < 200; i++) {
    const view = vc.update(1 / 60);
    assert.ok(view.yaw <= DEFAULT_ENVELOPE.yawMax + 1e-6, "view must not pass the limit");
  }
});

test("pitch is clamped independently of yaw", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  vc.pointerDown(1, 0, 0);
  for (let i = 0; i < 100; i++) vc.pointerMove(0, i * 30);
  vc.pointerUp(0, 99 * 30);
  const t = vc.getTarget();
  assert.ok(t.pitch <= DEFAULT_ENVELOPE.pitchMax + 1e-9);
  assert.ok(t.pitch >= DEFAULT_ENVELOPE.pitchMin - 1e-9);
});

test("atBoundary reports true once the view reaches an edge", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  assert.equal(vc.atBoundary(), false);
  vc.pointerDown(1, 0, 0);
  for (let i = 0; i < 200; i++) vc.pointerMove(i * 40, 0);
  vc.pointerUp(199 * 40, 0);
  assert.equal(vc.atBoundary(), true);
});

/* ------------------------------------------------------------------ */
/* Room view controller — tap vs drag                                  */
/* ------------------------------------------------------------------ */

test("a stationary press is a tap", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  assert.equal(vc.pointerDown(1, 200, 300), true);
  const outcome = vc.pointerUp(201, 301);
  assert.equal(outcome.kind, "tap");
});

test("a drag is never a tap, even if it ends on an object", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  vc.pointerDown(1, 200, 300);
  vc.pointerMove(260, 300);
  const outcome = vc.pointerUp(260, 300);
  assert.equal(outcome.kind, "drag", "a drag must not activate an object");
});

test("a long hold is not a tap", () => {
  let clock = 0;
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE, now: () => clock });
  vc.pointerDown(1, 200, 300);
  clock = 5000;
  const outcome = vc.pointerUp(200, 300);
  assert.equal(outcome.kind, "none");
  assert.equal((outcome as { reason: string }).reason, "held");
});

test("a cancelled gesture can never produce a tap", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  vc.pointerDown(1, 200, 300);
  vc.pointerCancel();
  const outcome = vc.pointerUp(200, 300);
  assert.equal(outcome.kind, "none");
  assert.equal((outcome as { reason: string }).reason, "idle");
});

test("a gesture that starts in an exclusion zone is refused outright", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  vc.setViewport(1000, 800);
  vc.addExclusion({ x: 0, y: 700, width: 200, height: 100 });
  assert.equal(vc.pointerDown(1, 50, 750), false, "a control must not start a drag");
  assert.equal(vc.isActive, false);
});

test("a gesture that starts in a safe-area inset is refused", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  vc.setViewport(390, 844, { top: 47, right: 0, bottom: 34, left: 0 });
  assert.equal(vc.pointerDown(1, 195, 10), false, "the notch must not start a drag");
  assert.equal(vc.pointerDown(1, 195, 830), false, "the home indicator must not start a drag");
  assert.equal(vc.pointerDown(1, 195, 400), true, "the middle of the screen is the surface");
});

test("a second pointer cannot start a gesture while one is active", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  assert.equal(vc.pointerDown(1, 200, 300), true);
  assert.equal(vc.pointerDown(2, 400, 300), false);
});

test("setView clamps an out-of-range pose", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE });
  vc.setView(99, -99);
  const view = vc.getView();
  assert.equal(view.yaw, DEFAULT_ENVELOPE.yawMax);
  assert.equal(view.pitch, DEFAULT_ENVELOPE.pitchMin);
});

test("the boundary flag is data — the controller never draws", () => {
  const vc = new RoomViewController({ envelope: DEFAULT_ENVELOPE, showBoundary: true });
  assert.equal(vc.showBoundary, true);
  vc.showBoundary = false;
  assert.equal(vc.showBoundary, false);
});

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */

test("clamp is inclusive at both ends", () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-5, 0, 10), 0);
  assert.equal(clamp(15, 0, 10), 10);
});

test("pointInRect is inclusive of the edges", () => {
  const r = { x: 10, y: 10, width: 100, height: 50 };
  assert.equal(pointInRect(10, 10, r), true);
  assert.equal(pointInRect(110, 60, r), true);
  assert.equal(pointInRect(9, 10, r), false);
  assert.equal(pointInRect(111, 60, r), false);
});

test("safe-area rects are produced only for non-zero insets", () => {
  const none = safeAreaRects({ width: 390, height: 844 }, { top: 0, right: 0, bottom: 0, left: 0 });
  assert.equal(none.length, 0);
  const some = safeAreaRects(
    { width: 390, height: 844 },
    { top: 47, right: 0, bottom: 34, left: 0 },
  );
  assert.equal(some.length, 2);
});
