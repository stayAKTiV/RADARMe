/**
 * RADARMe — Shared Environment Contracts (Phase 0)
 * ================================================
 *
 * This file is the single source of truth for the *shape* of the building.
 * Every specialist build agent (3D, RADARMusic, Store/Hub, Distribution,
 * Community, Assistant, QA) codes against these types. Do not fork them.
 *
 * Layering rule (see docs/architecture/RADARME_MASTER_ARCHITECTURE.md):
 *
 *   L1 Environment layer  — geometry, lighting, textures, hotspots
 *   L2 Navigation layer   — this registry + route map + transitions
 *   L3 Application layer  — existing routes/services (never duplicated here)
 *   L4 Intelligence layer — the single floating assistant
 *
 * A room is *data*. Adding a room must never require a new hardcoded
 * architectural implementation.
 */

import type { HallwayWallSide } from "@/lib/hallwayMath";

/* ------------------------------------------------------------------ */
/* Identity                                                            */
/* ------------------------------------------------------------------ */

/** The eight architectural destinations plus the hallway spine. */
export type RoomId =
  | "hallway"
  | "radarmusic"
  | "radarstore"
  | "radarhub"
  | "distribution"
  | "motherland"
  | "radarroom"
  | "exit";

/** Public vs restricted. Restricted rooms must be enforced server-side. */
export type AccessTier = "public" | "restricted";

/**
 * Truthfulness contract. Never present `foundation` or `pending` as live.
 * - live       : implemented, routed, verified in this repository
 * - foundation : interface exists, backend/behaviour not yet verified
 * - pending    : designed only; no route or implementation yet
 */
export type EnvironmentStatus = "live" | "foundation" | "pending";

/** How a destination resolves when selected. */
export type DestinationKind = "internal" | "external" | "pending";

/* ------------------------------------------------------------------ */
/* Assets                                                              */
/* ------------------------------------------------------------------ */

export type AssetKind = "image" | "video" | "texture" | "logo" | "audio" | "data";

/** Who owns the asset. Drives attribution and replacement policy. */
export type AssetOwner = "RADARSite" | "RADARMe" | "RADARKit" | "owner-supplied";

export interface AssetRef {
  /** Stable id — used by the asset manifest and by tests. */
  id: string;
  /** Resolved URL or repo-relative source path. Never a bare relative path
   *  across origins — see docs/integrations/RADARSITE_INTEGRATION.md. */
  src: string;
  kind: AssetKind;
  owner: AssetOwner;
  /** Intrinsic size when known — used for responsive texture budgeting. */
  width?: number;
  height?: number;
  /** Human-readable credit. Required for owner-supplied and third-party art. */
  attribution?: string;
  /** Licence note. Required when owner is not RADARMe. */
  license?: string;
  /**
   * True when this is a clearly-labelled stand-in awaiting final artwork.
   * Placeholders must never be presented as final brand assets.
   */
  placeholder?: boolean;
  /** Optional mobile-specific variant (smaller texture / different crop). */
  mobileSrc?: string;
}

/** The full asset surface a room may draw on. */
export interface RoomAssetSet {
  /** Primary composition anchor (e.g. the RADARSite moon). */
  hero?: AssetRef;
  /** Ordered curated collection for wings and galleries. */
  collection?: AssetRef[];
  /** Desktop background variant. */
  desktop?: AssetRef;
  /** Mobile background variant. Falls back to `desktop` when absent. */
  mobile?: AssetRef;
  /** Shown when the primary asset fails to load. */
  fallback?: AssetRef;
  /** Environmental media (looping video, ambience). */
  video?: AssetRef;
  /** Repeating textures. */
  textures?: AssetRef[];
  /** Brand marks and logos. */
  logos?: AssetRef[];
}

/* ------------------------------------------------------------------ */
/* Lighting & atmosphere                                               */
/* ------------------------------------------------------------------ */

export interface RoomLighting {
  /** Base ambient intensity, 0–1. */
  ambient: number;
  /** Key light intensity, 0–1. */
  key: number;
  /** Accent colour used for signage and rim light. */
  accentHex: string;
  /** Fog / atmospheric density, 0–1. 0 disables fog. */
  atmosphere: number;
  /** Whether the room follows the global day/night device sync. */
  followsDeviceTheme: boolean;
}

/* ------------------------------------------------------------------ */
/* Hotspots                                                            */
/* ------------------------------------------------------------------ */

export type HotspotInteraction = "select" | "hover" | "proximity";

/** Optional 3D object shape for a standing hotspot exhibit. */
export type HotspotShape = "artifact" | "microphone" | "coin";

export interface Hotspot {
  id: string;
  /** Visible label rendered in the environment. */
  label: string;
  /** Accessible name — required, never empty. */
  ariaLabel: string;
  /** Local room-space position. Units are metres in room space. */
  position: { x: number; y: number; z: number };
  interaction: HotspotInteraction;
  /** Destination this hotspot opens, if any. */
  destinationId?: string;
  /** Must degrade gracefully under prefers-reduced-motion. */
  reducedMotionSafe: boolean;
  /** Optional 3D object shape; defaults to the generic artifact. */
  shape?: HotspotShape;
}

/* ------------------------------------------------------------------ */
/* Destinations                                                        */
/* ------------------------------------------------------------------ */

export interface Destination {
  id: string;
  label: string;
  /** One-line description revealed on focus. */
  description: string;
  kind: DestinationKind;
  /** Internal route. Required when kind === "internal". */
  to?: string;
  /** External URL. Required when kind === "external". */
  externalUrl?: string;
  status: EnvironmentStatus;
  /** True when the destination requires an authenticated, entitled session. */
  requiresAuth?: boolean;
  /** Why a destination is pending, or what is missing. Required when pending. */
  note?: string;
}

/* ------------------------------------------------------------------ */
/* Rooms                                                               */
/* ------------------------------------------------------------------ */

export interface EnvironmentRoom {
  id: RoomId;
  /** Display number, "01"–"08". */
  number: string;
  title: string;
  /** Two-line sign text rendered on the physical doorway. */
  signLabel: string;
  subtitle: string;
  description: string;
  /** Why this room exists. Every room must have a reason. */
  purpose: string;
  access: AccessTier;
  status: EnvironmentStatus;
  accentHex: string;
  lighting: RoomLighting;
  assets: RoomAssetSet;
  hotspots: Hotspot[];
  destinations: Destination[];
  /** Where the return control leads. Never leave a visitor trapped. */
  returnTo: RoomId;
  /** Route that renders this room's application layer, when it has one. */
  route?: string;
}

/* ------------------------------------------------------------------ */
/* Wings (enclosed cross-hallways)                                     */
/* ------------------------------------------------------------------ */

export interface WingDoor {
  id: string;
  label: string;
  roomId: RoomId;
  side: HallwayWallSide;
  position: number;
  status: EnvironmentStatus;
}

export interface Wing {
  id: string;
  label: string;
  description: string;
  doors: WingDoor[];
}
