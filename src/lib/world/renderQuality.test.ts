import assert from "node:assert/strict";
import test from "node:test";
import { getRenderQualityProfile } from "./renderQuality";

test("selects the high profile for a capable desktop viewport", () => {
  const profile = getRenderQualityProfile({
    width: 1440,
    height: 900,
    devicePixelRatio: 1,
    hardwareConcurrency: 12,
  });

  assert.equal(profile.tier, "high");
  assert.equal(profile.maxDpr, 2);
  assert.equal(profile.maxAnisotropy, 16);
  assert.equal(profile.birdsEnabled, true);
});

test("selects the balanced profile for a small viewport with capable hardware", () => {
  const profile = getRenderQualityProfile({
    width: 768,
    height: 1024,
    devicePixelRatio: 2,
    hardwareConcurrency: 8,
  });

  assert.equal(profile.tier, "balanced");
  assert.equal(profile.maxDpr, 1.5);
  assert.equal(profile.maxAnisotropy, 8);
  assert.equal(profile.birdsEnabled, true);
});

test("selects the mobile profile for a constrained small device", () => {
  const profile = getRenderQualityProfile({
    width: 390,
    height: 844,
    devicePixelRatio: 3,
    hardwareConcurrency: 4,
  });

  assert.equal(profile.tier, "mobile");
  assert.equal(profile.maxDpr, 1.25);
  assert.equal(profile.maxAnisotropy, 4);
  assert.equal(profile.birdsEnabled, false);
});

test("save-data opts into the balanced profile on a desktop viewport", () => {
  const profile = getRenderQualityProfile({
    width: 1440,
    height: 900,
    devicePixelRatio: 1,
    hardwareConcurrency: 12,
    saveData: true,
  });

  assert.equal(profile.tier, "balanced");
  assert.equal(profile.contactShadowMode, "authored");
  assert.equal(profile.shadowMode, "off");
});
