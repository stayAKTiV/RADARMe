/**
 * RADARMe — Environment Runtime Registry
 * ======================================
 *
 * Derives the runtime view of every environment from the ONE source of truth:
 * `@/config/environment/rooms`. Nothing here invents a room, a route or a
 * capability — it projects what the registry already declares.
 *
 * This is the adapter the directive asks for: the registry stays authoritative,
 * the runtime gets a shape it can drive.
 */

import { ROOMS, ROOM_ORDER } from "@/config/environment/rooms";
import type { RoomId } from "@/config/environment/types";
import type {
  ArrivalPose,
  EnvironmentCapability,
  EnvironmentId,
  EnvironmentRuntime,
} from "./types";

/* ------------------------------------------------------------------ */
/* Capability mapping                                                  */
/* ------------------------------------------------------------------ */

/**
 * Which environments are real WebGL stages today.
 *
 * This is a *fact about the current implementation*, not a design wish. When a
 * DOM room becomes a GL stage, it moves from `dom` to `three` here and nowhere
 * else. The contract test asserts this list matches the stages that exist.
 */
const THREE_ENVIRONMENTS: ReadonlySet<RoomId> = new Set<RoomId>([
  "hallway",
  "radarmusic",
  "radarstore",
  "radarhub",
  "radarroom",
]);

/** Environments that leave RADARMe. */
const EXTERNAL_ENVIRONMENTS: ReadonlySet<RoomId> = new Set<RoomId>(["exit"]);

export function capabilityFor(id: EnvironmentId): EnvironmentCapability {
  if (EXTERNAL_ENVIRONMENTS.has(id)) return "external";
  if (THREE_ENVIRONMENTS.has(id)) return "three";
  return "dom";
}

/* ------------------------------------------------------------------ */
/* Arrival poses                                                       */
/* ------------------------------------------------------------------ */

/**
 * Where the visitor lands in each environment.
 *
 * Only the pose is new data — everything else is projected from the registry.
 * A room without an explicit pose gets the neutral standing pose, which is what
 * every stage already defaults to.
 */
const ARRIVAL_POSES: Partial<Record<RoomId, ArrivalPose>> = {
  hallway: { position: { x: 0, y: 1.62, z: 0 }, yaw: 0, pitch: 0, fov: 58 },
  radarmusic: { position: { x: 0, y: 1.6, z: 6 }, yaw: 0, pitch: 0.05, fov: 60 },
  radarstore: { position: { x: 0, y: 1.62, z: 4.5 }, yaw: 0, pitch: 0, fov: 56 },
  radarroom: { position: { x: 0, y: 1.62, z: 3.2 }, yaw: 0, pitch: 0, fov: 56 },
};

const NEUTRAL_POSE: ArrivalPose = {
  position: { x: 0, y: 1.62, z: 0 },
  yaw: 0,
  pitch: 0,
  fov: 56,
};

export function arrivalPoseFor(id: EnvironmentId): ArrivalPose {
  return ARRIVAL_POSES[id] ?? NEUTRAL_POSE;
}

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

function buildRuntime(id: RoomId): EnvironmentRuntime {
  const room = ROOMS[id];
  const capability = capabilityFor(id);
  return {
    id,
    capability,
    arrivalPose: arrivalPoseFor(id),
    returnTo: room.returnTo,
    route: room.route,
    externalUrl:
      capability === "external"
        ? room.destinations.find((d) => d.kind === "external")?.externalUrl
        : undefined,
    lifecycle: "unmounted",
  };
}

/** Every environment, keyed by id. Derived — never hand-maintained. */
export const ENVIRONMENT_RUNTIME: Record<RoomId, EnvironmentRuntime> = ROOM_ORDER.reduce(
  (acc, id) => {
    acc[id] = buildRuntime(id);
    return acc;
  },
  {} as Record<RoomId, EnvironmentRuntime>,
);

/** Ordered ids, matching the registry's canonical build order. */
export const ENVIRONMENT_ORDER: RoomId[] = [...ROOM_ORDER];

export function getEnvironmentRuntime(id: EnvironmentId): EnvironmentRuntime {
  return ENVIRONMENT_RUNTIME[id];
}

/** The environment every visitor starts in. */
export const HOME_ENVIRONMENT: EnvironmentId = "hallway";

/** Environments that render a WebGL stage. */
export function threeEnvironments(): RoomId[] {
  return ENVIRONMENT_ORDER.filter((id) => capabilityFor(id) === "three");
}

/** Environments that render a DOM application route. */
export function domEnvironments(): RoomId[] {
  return ENVIRONMENT_ORDER.filter((id) => capabilityFor(id) === "dom");
}
