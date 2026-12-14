/**
 * RADARRoom — registry adapter
 * ============================
 *
 * The room's interactive props are NOT defined here. They are derived from the
 * single source of truth, `ROOMS.radarroom` in `src/config/environment/rooms.ts`.
 * Each prop id maps to a hotspot, and the hotspot names a destination; this
 * module joins the two so the 3D stage never carries its own copy of the
 * routing table.
 *
 * Adding a prop is therefore: add a hotspot + destination in the registry, add
 * a builder in `props.ts`, and add one line to `PROP_HOTSPOTS` below. Nothing
 * in the stage's lifecycle changes.
 */

import { ROOMS } from "@/config/environment/rooms";

export type RoomPropId = "tv" | "vinyl" | "boombox" | "telephone" | "portrait";

export interface RoomPropMeta {
  id: RoomPropId;
  label: string;
  ariaLabel: string;
  /** Internal route, when the destination is in-app. */
  to?: string;
  /** External URL, when the destination leaves the building. */
  externalUrl?: string;
  /** A local side-effect the stage performs on activation. */
  action?: "audio";
  /** True when the prop is hover-only (no navigation). */
  hoverOnly?: boolean;
}

/**
 * Which hotspot each 3D prop answers to. The portrait shares the ticker wall's
 * hotspot family — it is the framed artwork beside the band.
 */
const PROP_HOTSPOTS: Record<RoomPropId, string> = {
  tv: "hs-room-tv",
  vinyl: "hs-room-vinyl",
  boombox: "hs-room-boombox",
  telephone: "hs-room-telephone",
  portrait: "hs-room-ticker",
};

export const PROP_IDS: RoomPropId[] = ["tv", "vinyl", "boombox", "telephone", "portrait"];

function buildPropMeta(): Record<RoomPropId, RoomPropMeta> {
  const room = ROOMS.radarroom;
  const out = {} as Record<RoomPropId, RoomPropMeta>;

  for (const id of PROP_IDS) {
    const hotspot = room.hotspots.find((h) => h.id === PROP_HOTSPOTS[id]);
    const destination = hotspot?.destinationId
      ? room.destinations.find((d) => d.id === hotspot.destinationId)
      : undefined;

    out[id] = {
      id,
      label: destination?.label ?? hotspot?.label ?? id,
      ariaLabel: hotspot?.ariaLabel ?? destination?.label ?? id,
      to: destination?.kind === "internal" ? destination.to : undefined,
      externalUrl: destination?.kind === "external" ? destination.externalUrl : undefined,
      action: id === "boombox" ? "audio" : undefined,
      hoverOnly: hotspot?.interaction === "hover",
    };
  }

  return out;
}

/** The prop → destination map, derived from the registry at module load. */
export const ROOM_PROPS: Record<RoomPropId, RoomPropMeta> = buildPropMeta();

/** The room's own registry entry, for callers that need the raw record. */
export const RADARROOM = ROOMS.radarroom;
