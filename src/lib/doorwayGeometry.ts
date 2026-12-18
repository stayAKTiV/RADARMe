/**
 * Pure doorway geometry and collision contracts shared by the hallway renderers.
 *
 * World units are metres. Keeping these values here prevents the visible opening,
 * invisible interaction volume, and approach pose from drifting apart.
 */

export const DOORWAY_GEOMETRY = {
  openingWidth: 1.9,
  openingHeight: 2.95,
  facadeDepth: 0.34,
  thresholdDepth: 0.4,
  interactionDepth: 0.55,
  interactionHeight: 3.2,
  approachDistance: 0.85,
  clearance: 0.12,
} as const;

export interface DoorwayOpening {
  angle: number;
  halfWidth: number;
  yBottom?: number;
  yTop?: number;
}

export interface DoorwayCollisionProbe {
  radius: number;
  angle: number;
  y: number;
}

/** Width on the circular wall chord occupied by a doorway opening. */
export function doorwayChordWidth(halfWidth: number, wallRadius: number): number {
  return 2 * wallRadius * Math.sin(Math.max(0, halfWidth));
}

/** Whether a camera/avatar probe is inside the clear vertical/angular opening. */
export function isWithinDoorwayOpening(
  probe: DoorwayCollisionProbe,
  opening: DoorwayOpening,
  wallRadius: number,
): boolean {
  const angularDistance = Math.abs(
    Math.atan2(Math.sin(probe.angle - opening.angle), Math.cos(probe.angle - opening.angle)),
  );
  const yBottom = opening.yBottom ?? 0;
  const yTop = opening.yTop ?? DOORWAY_GEOMETRY.openingHeight;
  return (
    Math.abs(probe.radius - wallRadius) <= DOORWAY_GEOMETRY.interactionDepth &&
    angularDistance <= opening.halfWidth &&
    probe.y >= yBottom &&
    probe.y <= yTop
  );
}

/** Keep a free-moving probe inside the annular hallway shell. */
export function clampHallwayRadius(
  radius: number,
  innerRadius: number,
  outerRadius: number,
): number {
  const min = innerRadius + DOORWAY_GEOMETRY.clearance;
  const max = outerRadius - DOORWAY_GEOMETRY.clearance;
  return Math.min(max, Math.max(min, radius));
}

/** True when the visitor is close enough to begin the physical doorway beat. */
export function isWithinDoorwayApproach(distance: number): boolean {
  return distance >= 0 && distance <= DOORWAY_GEOMETRY.approachDistance;
}

export interface WingDoorLayout {
  xCenter: number;
  hingeX: number;
  leafOffsetX: number;
  /** Horizontal scale needed to keep the visible door assembly inside its bay. */
  scaleX: number;
}

/** Evenly lay out every branch door; supports the registry's two- or three-door wings. */
export function getWingDoorLayout(
  index: number,
  count: number,
  corridorWidth = 2.6,
): WingDoorLayout {
  if (count < 1 || index < 0 || index >= count) throw new RangeError("Invalid wing door index");
  const sideClearance = 0.06;
  const bayWidth = (corridorWidth - sideClearance * 2) / count;
  const xCenter = -corridorWidth / 2 + sideClearance + bayWidth * (index + 0.5);
  const scaleX = Math.min(1, Math.max(0.45, (bayWidth - 0.08) / 1.16));
  const side = xCenter < 0 ? -1 : 1;
  return {
    xCenter,
    hingeX: xCenter - side * 0.5 * scaleX,
    leafOffsetX: side * 0.5 * scaleX,
    scaleX,
  };
}
