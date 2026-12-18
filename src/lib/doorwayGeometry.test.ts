import test from "node:test";
import assert from "node:assert/strict";
import {
  DOORWAY_GEOMETRY,
  clampHallwayRadius,
  doorwayChordWidth,
  getWingDoorLayout,
  isWithinDoorwayApproach,
  isWithinDoorwayOpening,
} from "./doorwayGeometry";

const WALL_RADIUS = 18;

test("doorway chord matches the architectural opening width", () => {
  const halfWidth = Math.asin(DOORWAY_GEOMETRY.openingWidth / (2 * WALL_RADIUS));
  assert.ok(
    Math.abs(doorwayChordWidth(halfWidth, WALL_RADIUS) - DOORWAY_GEOMETRY.openingWidth) < 0.001,
  );
});

test("doorway collision accepts the clear opening and rejects wall-adjacent probes", () => {
  const opening = { angle: 0, halfWidth: 0.06 };
  assert.equal(
    isWithinDoorwayOpening({ radius: WALL_RADIUS, angle: 0, y: 1.5 }, opening, WALL_RADIUS),
    true,
  );
  assert.equal(
    isWithinDoorwayOpening({ radius: WALL_RADIUS, angle: 0.08, y: 1.5 }, opening, WALL_RADIUS),
    false,
  );
  assert.equal(
    isWithinDoorwayOpening(
      { radius: WALL_RADIUS - DOORWAY_GEOMETRY.interactionDepth - 0.01, angle: 0, y: 1.5 },
      opening,
      WALL_RADIUS,
    ),
    false,
  );
});

test("hallway radius collision keeps a visitor inside both walls", () => {
  assert.ok(Math.abs(clampHallwayRadius(5, 12.2, 18) - 12.32) < 0.000001);
  assert.ok(Math.abs(clampHallwayRadius(30, 12.2, 18) - 17.88) < 0.000001);
});

test("doorway approach range is finite and non-negative", () => {
  assert.equal(isWithinDoorwayApproach(-0.01), false);
  assert.equal(isWithinDoorwayApproach(DOORWAY_GEOMETRY.approachDistance), true);
  assert.equal(isWithinDoorwayApproach(DOORWAY_GEOMETRY.approachDistance + 0.01), false);
});

test("wing layout gives every registered door a distinct centered position", () => {
  const layouts = [0, 1, 2].map((index) => getWingDoorLayout(index, 3));
  assert.equal(new Set(layouts.map((layout) => layout.xCenter)).size, 3);
  assert.ok(layouts[0].xCenter < layouts[1].xCenter);
  assert.ok(layouts[1].xCenter < layouts[2].xCenter);
  assert.ok(Math.abs(layouts[1].xCenter) < 0.000001);
  const bayWidth = (2.6 - 0.12) / 3;
  const assemblyWidth = 1.16 * layouts[0].scaleX;
  assert.ok(assemblyWidth <= bayWidth - 0.079);
  assert.throws(() => getWingDoorLayout(3, 3), RangeError);
});

test("two-door wing centers separate full-size door assemblies and plaques", () => {
  const layouts = [0, 1].map((index) => getWingDoorLayout(index, 2));
  assert.ok(Math.abs(layouts[0].xCenter + layouts[1].xCenter) < 0.000001);
  assert.equal(layouts[0].scaleX, 1);
  assert.ok(layouts[1].xCenter - layouts[0].xCenter >= 1.16 + 0.079);
});
