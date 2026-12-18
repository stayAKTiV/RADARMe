import assert from "node:assert/strict";
import test from "node:test";
import {
  ControllerInputManager,
  applyDeadZone,
  gamepadSnapshot,
  normalizeAxis,
} from "./controllerInput";

function pad(overrides: Partial<Gamepad> = {}): Gamepad {
  return {
    axes: [0, 0],
    buttons: Array.from(
      { length: 16 },
      () => ({ pressed: false, touched: false, value: 0 }) as GamepadButton,
    ),
    connected: true,
    id: "test-pad",
    index: 0,
    mapping: "standard",
    timestamp: 1,
    vibrationActuator: null,
    hapticActuators: [],
    ...overrides,
  } as Gamepad;
}

test("dead-zone filtering removes analog drift and preserves full-axis input", () => {
  assert.equal(applyDeadZone(0.1, 0.15), 0);
  assert.ok(applyDeadZone(1, 0.15) > 0.99);
  assert.deepEqual(normalizeAxis(2, 0, 0), { x: 1, y: 0 });
});

test("buttons and analog axes map to the same actions", () => {
  const buttons = Array.from(
    { length: 16 },
    () => ({ pressed: false, touched: false, value: 0 }) as GamepadButton,
  );
  buttons[0] = { pressed: true, touched: true, value: 1 } as GamepadButton;
  const snapshot = gamepadSnapshot(pad({ axes: [-1, 0], buttons }));
  assert.equal(snapshot.vector.x, -1);
  assert.ok(snapshot.actions.has("left"));
  assert.ok(snapshot.actions.has("accept"));
});

test("manager survives disconnect and reconnect without stale input", () => {
  const manager = new ControllerInputManager();
  manager.connect(pad({ axes: [0.7, 0] }));
  assert.equal(manager.snapshot().connected, true);
  assert.ok(manager.snapshot().actions.has("right"));
  manager.disconnect();
  assert.equal(manager.snapshot().connected, false);
  assert.deepEqual(manager.snapshot().vector, { x: 0, y: 0 });
  manager.reconnect(pad({ axes: [0, -0.8] }));
  assert.ok(manager.snapshot().actions.has("up"));
});

test("keyboard fallback handles simultaneous movement and accept", () => {
  const manager = new ControllerInputManager();
  manager.keyDown("ArrowUp");
  manager.keyDown("d");
  manager.keyDown("Enter");
  const snapshot = manager.snapshot();
  assert.equal(snapshot.source, "keyboard");
  assert.deepEqual(snapshot.vector, { x: 1, y: -1 });
  assert.ok(snapshot.actions.has("accept"));
});

test("button remapping changes action ownership", () => {
  const buttons = Array.from(
    { length: 16 },
    () => ({ pressed: false, touched: false, value: 0 }) as GamepadButton,
  );
  buttons[7] = { pressed: true, touched: true, value: 1 } as GamepadButton;
  const snapshot = gamepadSnapshot(pad({ buttons }), { remap: { accept: 7 } });
  assert.ok(snapshot.actions.has("accept"));
  assert.equal(snapshot.actions.has("primary"), false);
});
