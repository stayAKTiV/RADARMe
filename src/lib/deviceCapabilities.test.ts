import assert from "node:assert/strict";
import test from "node:test";
import { isLowEndDevice } from "./deviceCapabilities";

test("software WebGL is always treated as low-end", () => {
  assert.equal(isLowEndDevice({ softwareWebGL: true }), true);
  assert.equal(
    isLowEndDevice({
      softwareWebGL: true,
      deviceMemory: 16,
      hardwareConcurrency: 16,
    }),
    true,
  );
});

test("devices with four GB of memory or fewer are low-end", () => {
  assert.equal(isLowEndDevice({ softwareWebGL: false, deviceMemory: 4 }), true);
  assert.equal(isLowEndDevice({ softwareWebGL: false, deviceMemory: 2 }), true);
  assert.equal(isLowEndDevice({ softwareWebGL: false, deviceMemory: 4.1 }), false);
});

test("devices with four logical cores or fewer are low-end", () => {
  assert.equal(isLowEndDevice({ softwareWebGL: false, hardwareConcurrency: 4 }), true);
  assert.equal(isLowEndDevice({ softwareWebGL: false, hardwareConcurrency: 2 }), true);
  assert.equal(isLowEndDevice({ softwareWebGL: false, hardwareConcurrency: 4.1 }), false);
});

test("a capable device is not classified as low-end", () => {
  assert.equal(
    isLowEndDevice({
      softwareWebGL: false,
      deviceMemory: 8,
      hardwareConcurrency: 8,
    }),
    false,
  );
});

test("missing optional capability signals do not force low-end classification", () => {
  assert.equal(isLowEndDevice({ softwareWebGL: false }), false);
});
