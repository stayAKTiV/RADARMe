/**
 * RADARMe — World Runtime Contracts
 * =================================
 *
 * The persistent-world layer. This file defines the *shape* of the runtime that
 * owns the shared WebGL renderer, the animation lifecycle, the active
 * environment, transitions, camera state and return-to-hallway behaviour.
 *
 * Layering (see docs/architecture/PERSISTENT_WORLD_RUNTIME_PROPOSAL.md):
 *
 *   L1 Environment  — geometry, lighting, textures, hotspots (per stage)
 *   L2 Navigation   — environment registry + route map + transitions
 *   L3 Application  — existing routes/services (never duplicated here)
 *   L4 Intelligence — the single floating assistant
 *
 * The World Runtime sits *between* L1 and L2. It is framework-independent: no
 * React, no DOM, no Three.js import. That is deliberate — it is unit-testable
 * on Node and it can never become a second renderer.
 *
 * HARD RULE: this module must never import `three`, `react` or any component.
 * The renderer is *owned* by the runtime conceptually, but the concrete
 * `WebGLRenderer` instance is supplied by the host (see `WorldRendererHost`).
 */

import type { RoomId } from "@/config/environment/types";

/* ------------------------------------------------------------------ */
/* Identity                                                            */
/* ------------------------------------------------------------------ */

/** An environment is a room. One vocabulary, no parallel id space. */
export type EnvironmentId = RoomId;

/**
 * How an environment is rendered. This is the only place the distinction
 * between a GL room and a DOM page is allowed to live.
 *
 * - three    : a WebGL stage (hallway, radarmusic, radarstore, radarroom)
 * - dom      : a DOM application route (radarhub, motherland, distribution)
 * - external : leaves RADARMe entirely (exit)
 */
export type EnvironmentCapability = "three" | "dom" | "external";

/** Lifecycle of a single environment inside the world. */
export type EnvironmentLifecycle =
  "unmounted" | "mounting" | "ready" | "active" | "suspended" | "disposing";

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Per-environment camera state. Persisted across transitions so returning to a
 * room restores the view the visitor left, instead of snapping to a default.
 */
export interface CameraState {
  /** Horizontal look angle, radians. */
  yaw: number;
  /** Vertical look angle, radians. */
  pitch: number;
  /** Eye position in room space. */
  position: Vec3;
  /** Vertical field of view, degrees. */
  fov: number;
}

/** Where a visitor arrives when they enter an environment. */
export interface ArrivalPose {
  position: Vec3;
  yaw: number;
  pitch: number;
  fov?: number;
}

/* ------------------------------------------------------------------ */
/* Transitions                                                         */
/* ------------------------------------------------------------------ */

/**
 * The transition lifecycle. A transition is a *state machine*, not a timeout.
 *
 *   idle ──request──▶ requested ──begin──▶ entering ──arrive──▶ arriving
 *                        │                    │                    │
 *                        │                    │                    ▼
 *                        └──cancel────────────┴──────────────▶ cancelled ──▶ idle
 *                                                                  active
 */
export type TransitionState =
  "idle" | "preparing" | "transitioning" | "active" | "returning" | "recovering" | "error";

export interface TransitionRequest {
  /** Where the visitor wants to go. */
  to: EnvironmentId;
  /** Which door/hotspot initiated it, for the door animation. */
  via?: string;
  /** True when the visitor is returning to the hallway. */
  isReturn?: boolean;
  /** Monotonic id so a stale completion cannot clobber a newer request. */
  nonce: number;
}

export interface TransitionRecord extends TransitionRequest {
  state: TransitionState;
  /** Environment the visitor is leaving. */
  from: EnvironmentId;
  /** Wall-clock ms when the transition began. */
  startedAt: number;
}

/* ------------------------------------------------------------------ */
/* Environment runtime                                                 */
/* ------------------------------------------------------------------ */

export interface EnvironmentRuntime {
  id: EnvironmentId;
  capability: EnvironmentCapability;
  /** Where the visitor lands on entry. */
  arrivalPose: ArrivalPose;
  /** Where the return control leads. Never leave a visitor trapped. */
  returnTo: EnvironmentId;
  /** Route that renders this environment's application layer, when it has one. */
  route?: string;
  /** External URL for `external` capability. */
  externalUrl?: string;
  lifecycle: EnvironmentLifecycle;
}

/* ------------------------------------------------------------------ */
/* World state                                                         */
/* ------------------------------------------------------------------ */

export interface WorldState {
  /** The environment the visitor is in. */
  current: EnvironmentId;
  /** The environment they came from, for the return control. */
  previous: EnvironmentId | null;
  /** The in-flight transition, when one is running. */
  transition: TransitionRecord | null;
  /** Per-environment camera memory. */
  cameras: Partial<Record<EnvironmentId, CameraState>>;
  /** True while a transition is running — navigation is locked. */
  locked: boolean;
  /** Monotonic counter, bumped on every state change. */
  revision: number;
}

/* ------------------------------------------------------------------ */
/* Renderer host                                                       */
/* ------------------------------------------------------------------ */

/**
 * The host supplies the concrete renderer. The runtime never constructs one.
 *
 * This is the seam that makes "one persistent renderer" enforceable: there is
 * exactly one host per world, and the runtime refuses a second registration.
 */
export interface WorldRendererHost {
  /** Stable id, used to detect a duplicate host. */
  readonly id: string;
  /** Called when the runtime wants the host to mount an environment. */
  mount(environment: EnvironmentRuntime): void | Promise<void>;
  /** Called when the runtime wants the host to unmount an environment. */
  unmount(environment: EnvironmentRuntime): void | Promise<void>;
  /** Called when the runtime wants the host to apply a camera state. */
  applyCamera(environment: EnvironmentId, camera: CameraState): void;
  /** Called when the runtime wants the host to resize. */
  resize?(): void;
  /** Called on teardown. Must dispose the renderer and every GPU resource. */
  dispose(): void;
}

/* ------------------------------------------------------------------ */
/* Defaults                                                            */
/* ------------------------------------------------------------------ */

export const DEFAULT_CAMERA: CameraState = {
  yaw: 0,
  pitch: 0,
  position: { x: 0, y: 1.62, z: 0 },
  fov: 56,
};

export function cameraFromPose(pose: ArrivalPose): CameraState {
  return {
    yaw: pose.yaw,
    pitch: pose.pitch,
    position: { ...pose.position },
    fov: pose.fov ?? DEFAULT_CAMERA.fov,
  };
}
