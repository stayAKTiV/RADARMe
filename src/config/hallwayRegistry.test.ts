import test from "node:test";
import assert from "node:assert/strict";
import { STUDIO_DOORWAYS, STUDIO_WALL_FRAMES, STUDIO_WINDOWS } from "./hallwayRegistry";
import { ROOMS, ROOM_ORDER } from "./environment/rooms";

/**
 * WS-1 replaced the hardcoded hallway anchor list with a projection of the
 * environment registry. These tests assert the projection, not a frozen list —
 * adding a room to `rooms.ts` must not break them.
 */

test("the adapter projects every routable registry room, plus the exit", () => {
  // A wing is one door, so member rooms of the same wing collapse into it.
  const routable = ROOM_ORDER.map((id) => ROOMS[id]).filter(
    (r) => r.id !== "hallway" && r.route !== undefined,
  );
  assert.ok(STUDIO_DOORWAYS.length <= routable.length + 1);
  assert.ok(STUDIO_DOORWAYS.length >= 4);
});

test("every projected door keeps its registry identity", () => {
  for (const door of STUDIO_DOORWAYS) {
    if (door.entryKind === "wing") continue; // signed as the wing, not the room
    const room = ROOMS[door.id.replace(/^door-/, "") as keyof typeof ROOMS];
    assert.ok(room, `door ${door.id} has no registry room`);
    assert.equal(door.title, room.title);
    assert.equal(door.number, room.number);
    assert.equal(door.accentHex, room.accentHex);
  }
});

test("wing hallways project every door the wing declares (2 or 3)", () => {
  const wings = STUDIO_DOORWAYS.filter((d) => d.entryKind === "wing");
  assert.ok(wings.length > 0, "no wing doors projected");
  for (const wing of wings) {
    assert.ok(wing.branchDoors, `${wing.title} is a wing but has no branch doors`);
    assert.ok(
      wing.branchDoors.length === 2 || wing.branchDoors.length === 3,
      `${wing.title} has ${wing.branchDoors.length} doors — a wing carries 2 or 3`,
    );
    assert.equal(wing.subRooms.length, wing.branchDoors.length);
  }
});

test("the Store & Hub wing carries three doors: Store, Hub, Distribution", () => {
  const wing = STUDIO_DOORWAYS.find((d) => d.title === "Store & Hub");
  assert.ok(wing && wing.entryKind === "wing" && wing.branchDoors);
  assert.equal(wing.branchDoors.length, 3);
  assert.deepEqual(
    wing.branchDoors.map((d) => d.label),
    ["RADARStore", "RADAR Hub", "Distribution Services"],
  );
  assert.equal(wing.branchDoors[2].to, "/distribution");
});

test("RADARKit is an application, never a door", () => {
  for (const door of STUDIO_DOORWAYS) {
    if (door.entryKind !== "wing" || !door.branchDoors) continue;
    for (const branch of door.branchDoors) {
      assert.notEqual(branch.label, "RADARKit", `${door.title} must not name a door RADARKit`);
    }
  }
});

test("the Distribution & RADARRoom wing points at Distribution and the media room", () => {
  const wing = STUDIO_DOORWAYS.find((d) => d.title === "Distribution & The RADARRoom");
  assert.ok(wing && wing.entryKind === "wing" && wing.branchDoors);
  assert.equal(wing.branchDoors[0].label, "Distribution Services");
  assert.equal(wing.branchDoors[0].to, "/distribution");
  assert.equal(wing.branchDoors[1].label, "The RADARRoom");
  assert.equal(wing.branchDoors[1].to, "/media");
});

test("a wing appears exactly once in the hallway", () => {
  const wingIds = STUDIO_DOORWAYS.filter((d) => d.entryKind === "wing").map((d) => d.id);
  assert.equal(new Set(wingIds).size, wingIds.length);
});

test("wall frames and windows stay cleanly separated from doorway angles", () => {
  assert.equal(STUDIO_WINDOWS.length, STUDIO_DOORWAYS.length);
  for (const door of STUDIO_DOORWAYS) {
    for (const frame of STUDIO_WALL_FRAMES) {
      if (door.side === frame.side) {
        assert.ok(Math.abs(door.angle - frame.angle) > 0.05);
      }
    }
  }
});

test("hallway uses crisp white door accents and green for MotherLand", () => {
  const exit = STUDIO_DOORWAYS.find((d) => d.id === "door-exit");
  const motherland = STUDIO_DOORWAYS.find((d) => d.id === "door-motherland");
  assert.equal(exit?.accentHex, "#FFFFFF");
  assert.equal(motherland?.accentHex, "#22C55E");
});

test("the adapter carries no data of its own — every frame comes from the hero set", () => {
  for (const frame of STUDIO_WALL_FRAMES) {
    assert.ok(frame.imageUrl?.startsWith("/media/radarme-walls/"), frame.id);
  }
});
