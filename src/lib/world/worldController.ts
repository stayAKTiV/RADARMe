/**
 * RADARMe — World Controller
 * ==========================
 *
 * The single owner of world state: which environment is active, the in-flight
 * transition, per-environment camera memory, and the return-to-hallway rule.
 *
 * Framework-independent by design. No React, no DOM, no Three.js. The host
 * supplies the renderer through `WorldRendererHost`; the controller never
 * constructs one, which is what makes "one persistent renderer" enforceable
 * rather than aspirational.
 *
 * Route and renderer adapters drive this controller; they do not own competing
 * environment state. The controller remains framework-independent so its
 * transition rules can be verified without a browser.
 */

import {
  DEFAULT_CAMERA,
  cameraFromPose,
  type CameraState,
  type EnvironmentId,
  type EnvironmentRuntime,
  type TransitionRecord,
  type TransitionRequest,
  type TransitionState,
  type WorldRendererHost,
  type WorldState,
} from "./types";
import { ENVIRONMENT_RUNTIME, HOME_ENVIRONMENT, getEnvironmentRuntime } from "./environmentRuntime";

export type WorldListener = (state: WorldState) => void;

export interface WorldControllerOptions {
  /** Environment the world starts in. Defaults to the hallway. */
  start?: EnvironmentId;
  /** Clock, injectable for tests. */
  now?: () => number;
}

export class WorldController {
  private state: WorldState;
  private listeners = new Set<WorldListener>();
  private host: WorldRendererHost | null = null;
  private nonce = 0;
  private readonly now: () => number;

  constructor(options: WorldControllerOptions = {}) {
    const start = options.start ?? HOME_ENVIRONMENT;
    this.now = options.now ?? (() => Date.now());
    for (const rt of Object.values(ENVIRONMENT_RUNTIME)) rt.lifecycle = "unmounted";
    this.state = {
      current: start,
      previous: null,
      transition: null,
      cameras: {},
      locked: false,
      revision: 0,
    };
    ENVIRONMENT_RUNTIME[start].lifecycle = "active";
  }

  /* ---------------------------------------------------------------- */
  /* Observation                                                       */
  /* ---------------------------------------------------------------- */

  getState(): WorldState {
    return this.state;
  }

  get current(): EnvironmentId {
    return this.state.current;
  }

  get isLocked(): boolean {
    return this.state.locked;
  }

  subscribe(listener: WorldListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.state = { ...this.state, revision: this.state.revision + 1 };
    for (const listener of this.listeners) listener(this.state);
  }

  /* ---------------------------------------------------------------- */
  /* Renderer host                                                     */
  /* ---------------------------------------------------------------- */

  /**
   * Register the one renderer host. A second registration is refused — that is
   * the guard against a duplicate renderer creeping in.
   */
  attachHost(host: WorldRendererHost): void {
    if (this.host && this.host.id !== host.id) {
      throw new Error(
        `WorldController already has a renderer host (${this.host.id}); refusing ${host.id}. ` +
          "RADARMe runs one persistent renderer, not one per room.",
      );
    }
    this.host = host;
  }

  detachHost(): void {
    this.host = null;
  }

  get hostId(): string | null {
    return this.host?.id ?? null;
  }

  /* ---------------------------------------------------------------- */
  /* Camera memory                                                     */
  /* ---------------------------------------------------------------- */

  getCamera(id: EnvironmentId): CameraState {
    return this.state.cameras[id] ?? cameraFromPose(getEnvironmentRuntime(id).arrivalPose);
  }

  /** Record the live camera for an environment. Called by the stage each frame. */
  setCamera(id: EnvironmentId, camera: CameraState): void {
    this.state.cameras = { ...this.state.cameras, [id]: { ...camera } };
    // Camera updates are high-frequency; do not emit on every frame.
  }

  /** Reset an environment's camera to its arrival pose. */
  resetCamera(id: EnvironmentId): void {
    const next = { ...this.state.cameras };
    delete next[id];
    this.state.cameras = next;
    this.emit();
  }

  /* ---------------------------------------------------------------- */
  /* Transitions                                                       */
  /* ---------------------------------------------------------------- */

  /**
   * Request a transition. Returns the record, or null when the request is
   * refused (locked, same environment, or unknown id).
   *
   * Refusal is silent-by-design for the same-environment case: clicking the
   * door you are already behind should do nothing, not throw.
   */
  requestTransition(to: EnvironmentId, via?: string): TransitionRecord | null {
    if (!ENVIRONMENT_RUNTIME[to]) return null;
    if (this.state.locked) return null;
    if (to === this.state.current) return null;

    const record: TransitionRecord = {
      to,
      via,
      isReturn: to === getEnvironmentRuntime(this.state.current).returnTo,
      nonce: ++this.nonce,
      state: to === getEnvironmentRuntime(this.state.current).returnTo ? "returning" : "preparing",
      from: this.state.current,
      startedAt: this.now(),
    };

    this.state.transition = record;
    this.state.locked = true;
    ENVIRONMENT_RUNTIME[to].lifecycle = "mounting";
    this.emit();
    return record;
  }

  /** Advance the in-flight transition to a new state. */
  setTransitionState(state: TransitionState): void {
    const t = this.state.transition;
    if (!t) return;
    const allowed: Record<TransitionState, TransitionState[]> = {
      idle: [],
      preparing: ["transitioning", "recovering", "error"],
      transitioning: ["active", "returning", "recovering", "error"],
      active: [],
      returning: ["active", "recovering", "error"],
      recovering: ["preparing", "active", "error"],
      error: ["recovering"],
    };
    if (state === t.state || !allowed[t.state].includes(state)) {
      throw new Error(`Invalid world transition: ${t.state} -> ${state}`);
    }
    this.state.transition = { ...t, state };
    this.emit();
  }

  /**
   * Complete the in-flight transition: the destination becomes current, the
   * origin becomes previous, and the lock releases.
   *
   * A stale completion (nonce mismatch) is ignored, so a slow transition can
   * never clobber a newer one.
   */
  completeTransition(nonce?: number): boolean {
    const t = this.state.transition;
    if (!t) return false;
    if (nonce !== undefined && nonce !== t.nonce) return false;

    if (t.state !== "transitioning" && t.state !== "returning" && t.state !== "active") {
      return false;
    }
    const from = t.from;
    const to = t.to;

    ENVIRONMENT_RUNTIME[from].lifecycle = "suspended";
    ENVIRONMENT_RUNTIME[to].lifecycle = "active";

    this.state = {
      ...this.state,
      current: to,
      previous: from,
      transition: null,
      locked: false,
    };
    this.emit();
    return true;
  }

  /** Abandon the in-flight transition and stay where we are. */
  cancelTransition(): void {
    const t = this.state.transition;
    if (!t) return;
    ENVIRONMENT_RUNTIME[t.to].lifecycle = "unmounted";
    this.state = {
      ...this.state,
      transition: { ...t, state: "recovering" },
      locked: false,
    };
    this.emit();
    this.state = { ...this.state, transition: null };
    this.emit();
  }

  /* ---------------------------------------------------------------- */
  /* Navigation                                                        */
  /* ---------------------------------------------------------------- */

  /**
   * Return to the environment's declared `returnTo`. This is the "never leave a
   * visitor trapped" rule, expressed once.
   */
  requestReturn(): TransitionRecord | null {
    const target = getEnvironmentRuntime(this.state.current).returnTo;
    if (target === this.state.current) return null;
    return this.requestTransition(target, "return");
  }

  /** Jump without a transition. Used on first mount and on hard navigation. */
  syncTo(id: EnvironmentId): void {
    if (!ENVIRONMENT_RUNTIME[id]) return;
    if (id === this.state.current && !this.state.transition) return;
    const from = this.state.current;
    if (from !== id) ENVIRONMENT_RUNTIME[from].lifecycle = "suspended";
    ENVIRONMENT_RUNTIME[id].lifecycle = "active";
    this.state = {
      ...this.state,
      current: id,
      previous: from === id ? this.state.previous : from,
      transition: null,
      locked: false,
    };
    this.emit();
  }

  /* ---------------------------------------------------------------- */
  /* Lifecycle                                                         */
  /* ---------------------------------------------------------------- */

  /** Mark an environment ready (its stage has painted its first frame). */
  markReady(id: EnvironmentId): void {
    if (ENVIRONMENT_RUNTIME[id].lifecycle === "mounting") {
      ENVIRONMENT_RUNTIME[id].lifecycle = "ready";
      this.emit();
    }
  }

  /** The environment the visitor should return to, or null at home. */
  get returnTarget(): EnvironmentId | null {
    const target = getEnvironmentRuntime(this.state.current).returnTo;
    return target === this.state.current ? null : target;
  }

  /** Every environment's current lifecycle. Used by the contract tests. */
  lifecycles(): Record<EnvironmentId, EnvironmentRuntime["lifecycle"]> {
    return Object.fromEntries(
      Object.entries(ENVIRONMENT_RUNTIME).map(([id, rt]) => [id, rt.lifecycle]),
    ) as Record<EnvironmentId, EnvironmentRuntime["lifecycle"]>;
  }

  /** Tear down. Disposes the host and clears listeners. */
  dispose(): void {
    this.host?.dispose();
    this.host = null;
    this.listeners.clear();
    for (const rt of Object.values(ENVIRONMENT_RUNTIME)) rt.lifecycle = "unmounted";
  }
}

/** A fresh controller. One per app shell. */
export function createWorldController(options?: WorldControllerOptions): WorldController {
  return new WorldController(options);
}

export { DEFAULT_CAMERA };
