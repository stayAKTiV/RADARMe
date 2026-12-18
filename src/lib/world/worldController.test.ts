import assert from "node:assert/strict";
import { WorldController } from "./worldController";

const world = new WorldController({ now: () => 100 });
assert.equal(world.current, "hallway");
assert.equal(world.requestTransition("hallway"), null, "same-room transitions are rejected");

const first = world.requestTransition("radarstore", "door-radarstore");
assert.ok(first);
assert.equal(first.state, "preparing");
assert.equal(world.requestTransition("radarmusic"), null, "duplicate transitions are rejected");
world.setTransitionState("transitioning");
assert.equal(world.completeTransition(first.nonce), true);
assert.equal(world.current, "radarstore");
assert.equal(world.returnTarget, "hallway");

world.setCamera("radarstore", {
  position: { x: 2, y: 1.62, z: 4 },
  yaw: 0.4,
  pitch: -0.1,
  fov: 57,
});
assert.deepEqual(world.getCamera("radarstore").position, { x: 2, y: 1.62, z: 4 });

const returning = world.requestReturn();
assert.ok(returning);
assert.equal(returning.state, "returning");
world.setTransitionState("active");
assert.equal(world.completeTransition(returning.nonce), true);
assert.equal(world.current, "hallway");

const interrupted = world.requestTransition("radarmusic");
assert.ok(interrupted);
world.cancelTransition();
assert.equal(world.current, "hallway");
assert.equal(world.isLocked, false);
assert.equal(world.requestTransition("radarmusic")?.state, "preparing");

assert.throws(
  () => world.setTransitionState("active"),
  /Invalid world transition/,
  "invalid state transitions are rejected",
);

const host = { id: "renderer-1", mount() {}, unmount() {}, applyCamera() {}, dispose() {} };
world.attachHost(host);
assert.throws(() => world.attachHost({ ...host, id: "renderer-2" }), /one persistent renderer/);
world.dispose();
