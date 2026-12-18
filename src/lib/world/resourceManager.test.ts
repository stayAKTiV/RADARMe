import assert from "node:assert/strict";
import test from "node:test";
import { WorldResourceManager } from "./resourceManager";

test("enforces one renderer and one animation loop", () => {
  const manager = new WorldResourceManager();
  manager.registerRenderer();
  manager.registerAnimationLoop();
  assert.throws(() => manager.registerRenderer(), /Renderer budget exceeded/);
  assert.throws(() => manager.registerAnimationLoop(), /Animation-loop budget exceeded/);
  manager.disposeRenderer();
  manager.disposeAnimationLoop();
  assert.equal(manager.snapshot().rendererInstances, 0);
  assert.equal(manager.snapshot().animationLoops, 0);
});

test("evicts least-recently-used assets within entry and byte budgets", () => {
  const manager = new WorldResourceManager({ maxCacheEntries: 2, maxCacheBytes: 100 });
  manager.cacheAsset("old", 40, 1);
  manager.cacheAsset("fresh", 40, 2);
  manager.touchAsset("fresh", 3);
  const evicted = manager.cacheAsset("new", 40, 4);
  assert.deepEqual(evicted, ["old"]);
  assert.equal(manager.snapshot().cacheEntries, 2);
  assert.equal(manager.snapshot().cacheBytes, 80);
});

test("records scene counts, transitions, disposal, and WebGL recovery", () => {
  const manager = new WorldResourceManager();
  manager.setSceneCounts({
    activeSceneObjects: 12,
    geometries: 8,
    materials: 5,
    textures: 4,
    drawCalls: 18,
  });
  manager.markTransition(42);
  manager.markContextLost();
  assert.equal(manager.snapshot().contextLost, true);
  manager.markContextRestored();
  manager.disposeAnimationLoop();
  const snapshot = manager.snapshot();
  assert.deepEqual(snapshot.transitionMs, [42]);
  assert.equal(snapshot.activeSceneObjects, 12);
  assert.equal(snapshot.contextLost, false);
  assert.equal(snapshot.disposedResources, 1);
});
