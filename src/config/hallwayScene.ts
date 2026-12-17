/**
 * RADARMe — Hallway Scene Model (WS-1)
 * ====================================
 *
 * The 3D hallway no longer owns its own hardcoded anchor list. It renders
 * whatever this module derives from the environment registry (`ROOMS`,
 * `WINGS`). Adding a room to `rooms.ts` adds a door to the hallway. Nothing
 * in the renderer needs to change.
 *
 * ARCHITECTURAL RULES ENCODED HERE (WS-1 brief):
 *
 *  1. ONE-SIDED. Every door sits on the outer wall. The inner wall is the
 *     gallery face — it never carries a door. A visitor never has to choose
 *     between left and right.
 *
 *  2. RHYTHM. Four wall images, then a door. Repeated per bay. This shortens
 *     the walk between destinations without collapsing the experience.
 *
 *  3. SIGIL. A hallway that carries a single passage puts the founder sigil on
 *     its empty wall. A hallway with two or more passages carries the sigil on
 *     the wall face that has no door — which, in a one-sided hallway, is the
 *     inner gallery wall.
 *
 *  4. EXIT. The door that leaves the building is a closing door: it swings shut
 *     behind the visitor and can be reopened to come back.
 *
 * Everything here is pure data + pure math. No THREE, no DOM. Unit-testable.
 */

import { ROOMS, ROOM_ORDER } from "@/config/environment/rooms";
import { WINGS } from "@/config/environment/wings";
import { HALLWAY_WALL_IMAGES } from "@/config/hallwayWallArt";
import type { EnvironmentRoom, RoomId } from "@/config/environment/types";
import { DOORWAY_GEOMETRY } from "@/lib/doorwayGeometry";

/* ------------------------------------------------------------------ */
/* Geometry constants                                                  */
/* ------------------------------------------------------------------ */

export const HALLWAY_R_OUTER = 18;
export const HALLWAY_R_INNER = 12.2;
export const HALLWAY_WALL_HEIGHT = 6.2;

/** Wall images between two doors. The gallery brief requires four per bay. */
export const FRAMES_PER_BAY = 4;

/** A bay is one door plus the frames that precede it. */
export const UNITS_PER_BAY = FRAMES_PER_BAY + 1;

export type HallwayWallSide = "outer" | "inner";

/* ------------------------------------------------------------------ */
/* Scene types                                                         */
/* ------------------------------------------------------------------ */

export interface SceneDoor {
  id: string;
  kind: "door";
  /** Registry room this door opens. */
  roomId: RoomId;
  number: string;
  title: string;
  signLabel: string;
  subtitle: string;
  description: string;
  accentHex: string;
  /** Internal route, when the door opens an in-app room. */
  route?: string;
  /** External URL, when the door leaves the building. */
  externalUrl?: string;
  /** True for the door that leaves RADARMe. Renders as a closing door. */
  isExit: boolean;
  /** True when the door opens a wing (a cross-hallway with its own doors). */
  isWing: boolean;
  wingId?: string;
  /** "room" for a direct door, "wing" for a two-door cross-hallway. */
  entryKind: "room" | "wing";
  /** Destinations reachable through this door. */
  subRooms: Array<{ label: string; to: string; externalUrl?: string }>;
  /** Always "outer" — the one-sided rule. */
  side: HallwayWallSide;
  /** Centre angle in radians. */
  angle: number;
  /** Angular half-width of the door opening. */
  halfWidth: number;
  /** Bay index this door terminates. */
  bayIndex: number;
}

export interface SceneFrame {
  id: string;
  kind: "frame";
  number: string;
  title: string;
  artist: string;
  era: string;
  note: string;
  imageUrl: string;
  /** Always "outer" — frames share the gallery wall with the doors. */
  side: HallwayWallSide;
  angle: number;
  bayIndex: number;
  /** Position within the bay, 1..FRAMES_PER_BAY. */
  slotInBay: number;
}

export interface SceneBoard {
  id: string;
  kind: "board";
  title: string;
  leftLabel: string;
  leftText: string;
  rightLabel: string;
  rightText: string;
  side: HallwayWallSide;
  angle: number;
  bayIndex: number;
}

export interface SceneWindow {
  id: string;
  kind: "window";
  angle: number;
  width: number;
  height: number;
  sillY: number;
  label: string;
  /** Always "inner" — the glazed face opposite the gallery wall. */
  side: HallwayWallSide;
}

export interface SceneSigil {
  /** Where the founder sigil is mounted. */
  side: HallwayWallSide;
  angle: number;
  /** Why this wall carries the sigil. Rendered in the accessibility label. */
  reason: string;
  /** True when this hallway has exactly one passage. */
  singlePassage: boolean;
}

export type SceneAnchor = SceneDoor | SceneFrame;

export interface HallwayScene {
  doors: SceneDoor[];
  frames: SceneFrame[];
  boards: SceneBoard[];
  windows: SceneWindow[];
  sigil: SceneSigil;
  /** Total angular span covered by the bay rhythm. */
  span: number;
  /** Angle the visitor starts at. */
  entryAngle: number;
}

/* ------------------------------------------------------------------ */
/* Owner-supplied imagery — imported from RADARMewalls(1).zip            */
/* ------------------------------------------------------------------ */

/**
 * Backwards-compatible export name for registry adapters and tests. The
 * values now come exclusively from the supplied nine-image local collection.
 */
export const HALLWAY_HERO_IMAGES = HALLWAY_WALL_IMAGES;

/* ------------------------------------------------------------------ */
/* Derivation                                                          */
/* ------------------------------------------------------------------ */

/**
 * Rooms that get a door in the hallway, in registry order.
 *
 * Two rules shape this list:
 *
 *  - A WING IS ONE DOOR. When several rooms belong to the same wing, only the
 *    first of them (in registry order) carries the door; the rest are reached
 *    through it. Otherwise the same cross-hallway would appear twice.
 *
 *  - THE EXIT IS ALWAYS ITS OWN DOOR. It has no internal route, but the brief
 *    requires the door that leaves the building to be present and to behave as
 *    a closing door — so it is never absorbed into a wing.
 */
function hallwayRooms(): EnvironmentRoom[] {
  const candidates = ROOM_ORDER.map((id) => ROOMS[id]).filter(
    (room) => room.id !== "hallway" && (room.route !== undefined || room.id === "exit"),
  );

  const claimedWings = new Set<string>();
  const kept: EnvironmentRoom[] = [];

  for (const room of candidates) {
    if (room.id === "exit") {
      kept.push(room);
      continue;
    }
    const wing = wingForRoom(room.id);
    if (wing) {
      if (claimedWings.has(wing.id)) continue; // already represented by an earlier door
      claimedWings.add(wing.id);
    }
    kept.push(room);
  }

  return kept;
}

/**
 * A room is a wing when a wing in the registry points at it.
 *
 * The exit is excluded: it is the door that leaves the building, and it must
 * render as a single closing door rather than as a two-door cross-hallway.
 */
function wingForRoom(roomId: RoomId) {
  if (roomId === "exit") return undefined;
  return WINGS.find((w) => w.doors.some((d) => d.roomId === roomId));
}

/**
 * Build the hallway scene from the registry.
 *
 * The bay rhythm is: [frame][frame][frame][frame][door] repeated. Doors are evenly
 * distributed around the ring, so each destination approach has the same
 * four-image gallery rhythm.
 */
export function buildHallwayScene(): HallwayScene {
  const rooms = hallwayRooms();
  const bayCount = rooms.length;
  const baySpan = (Math.PI * 2) / bayCount;
  const unitSpan = baySpan / UNITS_PER_BAY;

  const doors: SceneDoor[] = [];
  const frames: SceneFrame[] = [];
  const boards: SceneBoard[] = [];
  let frameCounter = 1;

  rooms.forEach((room, bayIndex) => {
    const bayStart = bayIndex * baySpan;

    // Four frames lead up to the door at the end of the bay.
    for (let slot = 1; slot <= FRAMES_PER_BAY; slot++) {
      const hero = HALLWAY_HERO_IMAGES[(frameCounter - 1) % HALLWAY_HERO_IMAGES.length];
      frames.push({
        id: `frame-${room.id}-${slot}`,
        kind: "frame",
        number: String(frameCounter).padStart(2, "0"),
        title: hero.title,
        artist: hero.artist,
        era: hero.era,
        note: `Wall image ${frameCounter} of the ${room.title} approach.`,
        imageUrl: hero.src,
        side: "outer",
        angle: bayStart + slot * unitSpan,
        bayIndex,
        slotInBay: slot,
      });
      frameCounter++;
    }

    const wing = wingForRoom(room.id);
    const boardCopy = boardContentFor(room.id, wing);
    boards.push({
      id: `board-${room.id}`,
      kind: "board",
      ...boardCopy,
      side: "outer",
      // The board is mounted above the gallery rhythm in the first unit of the
      // bay. Its angle is derived from the same bay span as frames and doors.
      angle: bayStart + unitSpan * 0.5,
      bayIndex,
    });
    const isExit = room.id === "exit";
    const doorAngle = bayStart + UNITS_PER_BAY * unitSpan;

    // A wing door is signed as the wing, not as its first member room.
    const title = wing ? wing.title : room.title;
    const subtitle = wing ? wing.subtitle : room.subtitle;
    const description = wing ? wing.description : room.description;
    const accentHex = wing ? wing.accentHex : room.accentHex;
    const number = wing ? wing.number : room.number;
    const signLabel = wing ? wing.title : room.signLabel;

    doors.push({
      id: `door-${room.id}`,
      kind: "door",
      roomId: room.id,
      number,
      title,
      signLabel,
      subtitle,
      description,
      accentHex,
      route: wing ? undefined : room.route,
      externalUrl: room.destinations.find((d) => d.kind === "external")?.externalUrl,
      isExit,
      isWing: Boolean(wing),
      wingId: wing?.id,
      entryKind: wing ? "wing" : "room",
      subRooms: wing
        ? wing.doors.map((d) => ({ label: d.label, to: d.to ?? "", externalUrl: d.externalUrl }))
        : room.destinations
            .filter((d) => d.kind === "external" && d.externalUrl)
            .map((d) => ({ label: d.label, to: "", externalUrl: d.externalUrl })),
      side: "outer",
      angle: doorAngle,
      halfWidth: Math.asin(DOORWAY_GEOMETRY.openingWidth / (2 * HALLWAY_R_OUTER)),
      bayIndex,
    });
  });

  // The glazed face opposite the gallery wall. One window per bay, centred in
  // the bay so it reads as a rhythm rather than a scatter.
  const windows: SceneWindow[] = rooms.map((room, bayIndex) => ({
    id: `window-${room.id}`,
    kind: "window",
    angle: bayIndex * baySpan + baySpan * 0.5,
    width: 3.4,
    height: 3.6,
    sillY: 0.85,
    label: `${room.title} bay`,
    side: "inner",
  }));

  const singlePassage = doors.length === 1;

  return {
    doors,
    frames,
    boards,
    windows,
    sigil: {
      side: "inner",
      // Opposite the entry point, so it is the face you meet when you turn around.
      angle: Math.PI,
      reason: singlePassage
        ? "This hallway carries a single passage, so the founder sigil marks its wall."
        : "The gallery wall carries no door, so the founder sigil marks it.",
      singlePassage,
    },
    span: Math.PI * 2,
    entryAngle: 0,
  };
}

function boardContentFor(
  roomId: RoomId,
  wing: ReturnType<typeof wingForRoom>,
): Omit<SceneBoard, "id" | "kind" | "side" | "angle" | "bayIndex"> {
  if (roomId === "radarmusic") {
    return {
      title: "RADARMusic",
      leftLabel: "DISCOVER",
      leftText: "Charts · Podcast · Editorials",
      rightLabel: "RETURN",
      rightText: "Curated · Legacies · remRADAR",
    };
  }
  if (roomId === "motherland") {
    return {
      title: "MotherLand",
      leftLabel: "COMMUNITY",
      leftText: "Creators · Mentorship · Events",
      rightLabel: "DISCOVER",
      rightText: "Learning · Challenges · Recognition",
    };
  }
  if (roomId === "exit") {
    return {
      title: "RADARCharts",
      leftLabel: "EXIT",
      leftText: "Continue to radarcharts.net",
      rightLabel: "REM",
      rightText: "Royal Empire Management",
    };
  }
  if (wing?.id === "wing-radarkit") {
    return {
      title: "Distribution",
      leftLabel: "OPERATIONS",
      leftText: "Artist workspace · Distribution",
      rightLabel: "RADARRoom",
      rightText: "Culture · Listening · Community",
    };
  }
  return {
    title: "Store & Hub",
    leftLabel: "STORE",
    leftText: "Services · Products · Orders",
    rightLabel: "HUB",
    rightText: "Submissions · Opportunities · Support",
  };
}

/** Flattened anchor list — what the renderer raycasts against. */
export function sceneAnchors(scene: HallwayScene): SceneAnchor[] {
  return [...scene.doors, ...scene.frames];
}

/** Look up a door by the room it opens. */
export function doorForRoom(scene: HallwayScene, roomId: RoomId): SceneDoor | undefined {
  return scene.doors.find((d) => d.roomId === roomId);
}

/** The door that leaves the building, if the registry declares one. */
export function exitDoor(scene: HallwayScene): SceneDoor | undefined {
  return scene.doors.find((d) => d.isExit);
}

/* ------------------------------------------------------------------ */
/* Look-back gallery — the wall face behind the visitor                */
/* ------------------------------------------------------------------ */

/**
 * The same owner-supplied collection is available to any look-back gallery
 * renderer. Keeping this derived from the single source of truth prevents the
 * hallway from silently falling back to the retired hero set.
 */
export const BACK_GALLERY_SRCS: string[] = HALLWAY_WALL_IMAGES.map(({ src }) => src);
