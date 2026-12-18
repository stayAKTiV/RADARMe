export type InputAction = "up" | "down" | "left" | "right" | "accept" | "back" | "primary";

export type InputSource = "keyboard" | "gamepad";

export interface InputVector {
  x: number;
  y: number;
}

export interface InputSnapshot {
  source: InputSource;
  vector: InputVector;
  actions: ReadonlySet<InputAction>;
  connected: boolean;
  focused: boolean;
}

export interface ControllerInputOptions {
  deadZone?: number;
  sensitivity?: number;
  remap?: Partial<Record<InputAction, number>>;
}

const DEFAULT_REMAP: Record<InputAction, number> = {
  accept: 0,
  back: 1,
  primary: 2,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
};

const KEY_ACTIONS: Record<string, InputAction> = {
  ArrowUp: "up",
  w: "up",
  W: "up",
  ArrowDown: "down",
  s: "down",
  S: "down",
  ArrowLeft: "left",
  a: "left",
  A: "left",
  ArrowRight: "right",
  d: "right",
  D: "right",
  Enter: "accept",
  " ": "accept",
  Escape: "back",
};

export function applyDeadZone(value: number, deadZone = 0.15): number {
  const magnitude = Math.abs(value);
  if (magnitude <= deadZone) return 0;
  const sign = Math.sign(value);
  return sign * Math.min(1, (magnitude - deadZone) / (1 - deadZone));
}

export function normalizeAxis(x: number, y: number, deadZone = 0.15): InputVector {
  const normalizedX = applyDeadZone(Number.isFinite(x) ? x : 0, deadZone);
  const normalizedY = applyDeadZone(Number.isFinite(y) ? y : 0, deadZone);
  const length = Math.hypot(normalizedX, normalizedY);
  if (length <= 1) return { x: normalizedX, y: normalizedY };
  return { x: normalizedX / length, y: normalizedY / length };
}

export function keyboardActions(keys: Iterable<string>): Set<InputAction> {
  const actions = new Set<InputAction>();
  for (const key of keys) {
    const action = KEY_ACTIONS[key];
    if (action) actions.add(action);
  }
  return actions;
}

export function gamepadSnapshot(
  pad: Gamepad | null,
  options: ControllerInputOptions = {},
): InputSnapshot {
  const deadZone = Math.min(0.9, Math.max(0, options.deadZone ?? 0.15));
  const sensitivity = Math.max(0, options.sensitivity ?? 1);
  const remap = { ...DEFAULT_REMAP, ...options.remap };
  if (!pad) {
    return {
      source: "gamepad",
      vector: { x: 0, y: 0 },
      actions: new Set(),
      connected: false,
      focused: typeof document === "undefined" || document.hasFocus(),
    };
  }

  const axes = normalizeAxis(
    (pad.axes[0] ?? 0) * sensitivity,
    (pad.axes[1] ?? 0) * sensitivity,
    deadZone,
  );
  const actions = new Set<InputAction>();
  for (const [action, index] of Object.entries(remap) as [InputAction, number][]) {
    if (pad.buttons[index]?.pressed) actions.add(action);
  }
  if (axes.x < -0.2) actions.add("left");
  if (axes.x > 0.2) actions.add("right");
  if (axes.y < -0.2) actions.add("up");
  if (axes.y > 0.2) actions.add("down");

  return {
    source: "gamepad",
    vector: { x: axes.x, y: axes.y },
    actions,
    connected: pad.connected,
    focused: typeof document === "undefined" || document.hasFocus(),
  };
}

export function resolveInputSnapshot(
  keyboardKeys: Iterable<string>,
  pad: Gamepad | null,
  options: ControllerInputOptions = {},
): InputSnapshot {
  const keyboard = keyboardActions(keyboardKeys);
  const gamepad = gamepadSnapshot(pad, options);
  if (
    gamepad.connected &&
    (gamepad.actions.size > 0 || gamepad.vector.x !== 0 || gamepad.vector.y !== 0)
  ) {
    return gamepad;
  }
  return {
    source: "keyboard",
    vector: {
      x: keyboard.has("left") ? -1 : keyboard.has("right") ? 1 : 0,
      y: keyboard.has("up") ? -1 : keyboard.has("down") ? 1 : 0,
    },
    actions: keyboard,
    connected: gamepad.connected,
    focused: gamepad.focused,
  };
}

export class ControllerInputManager {
  private readonly pressedKeys = new Set<string>();
  private connectedId: string | null = null;
  private pad: Gamepad | null = null;
  private readonly options: ControllerInputOptions;

  constructor(options: ControllerInputOptions = {}) {
    this.options = options;
  }

  keyDown(key: string): void {
    this.pressedKeys.add(key);
  }

  keyUp(key: string): void {
    this.pressedKeys.delete(key);
  }

  connect(pad: Gamepad): void {
    this.pad = pad;
    this.connectedId = pad.id;
  }

  disconnect(id?: string): void {
    if (!id || id === this.connectedId) {
      this.pad = null;
      this.connectedId = null;
    }
  }

  reconnect(pad: Gamepad): void {
    this.connect(pad);
  }

  snapshot(): InputSnapshot {
    return resolveInputSnapshot(this.pressedKeys, this.pad, this.options);
  }
}
