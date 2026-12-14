/**
 * RADARMe — Wing Definitions (Phase 0)
 * ====================================
 *
 * A wing is an enclosed cross-hallway with two or three doors. Wings exist so
 * that related destinations share one architectural moment instead of being
 * scattered as unrelated cards.
 *
 * Wing 01 — Store & Hub        : RADARStore (A) + RADAR Hub (B) + Distribution Services (C)
 * Wing 02 — Distribution & Room: Distribution Services (A) + The RADARRoom (B)
 *
 * RADARKit is NOT a room and NOT a door. It is an independent professional
 * application introduced from inside Distribution Services, opening
 * `RADARKIT_ORIGIN` externally. Naming a door "RADARKit" while pointing it at
 * the Distribution room conflated the app with the room; that is fixed here.
 *
 * Every door declares access and status. A door that leaves the building
 * declares `externalUrl`; a door that opens a room declares `to`.
 */

import type { EnvironmentWing } from "./types";

export const WINGS: EnvironmentWing[] = [
  {
    id: "wing-store-hub",
    number: "W1",
    title: "Store & Hub",
    subtitle: "Commerce, participation and distribution",
    description:
      "Three doors under one plaque: RADARStore for services and products, RADAR Hub for submissions and opportunities, and Distribution Services for release operations.",
    side: "right",
    angle: Math.PI * 0.5,
    accentHex: "#E5E7EB",
    returnTo: "hallway",
    doors: [
      {
        id: "wing-door-store",
        tag: "Door A · Store",
        label: "RADARStore",
        subtitle: "Services, merchandise, events and passes",
        description:
          "The premium showroom. Browse the service catalogue, order history and wallet presentation.",
        accentHex: "#E5E7EB",
        roomId: "radarstore",
        to: "/market",
        access: "public",
        status: "foundation",
        subLinks: [
          { label: "Service Catalogue", to: "/hub" },
          { label: "Orders & Wallet", to: "/hub/orders" },
        ],
      },
      {
        id: "wing-door-hub",
        tag: "Door B · Submissions",
        label: "RADAR Hub",
        subtitle: "Submissions, pitching and opportunities",
        description:
          "The participation centre. Submit music, pitch playlists, request marketing, apply for opportunities.",
        accentHex: "#7FC8F8",
        roomId: "radarhub",
        to: "/hub",
        access: "public",
        status: "foundation",
        subLinks: [
          { label: "Music Submissions", to: "/hub/distribution" },
          { label: "Playlist Pitch", to: "/hub/playlist-pitch" },
          { label: "Opportunities", to: "/intelligence/opportunities" },
        ],
      },
      {
        id: "wing-door-distribution",
        tag: "Door C · Distribution",
        label: "Distribution Services",
        subtitle: "Release operations and DSP delivery",
        description:
          "The restricted professional studio. Release operations, DSP delivery, and the RADARKit entrance.",
        accentHex: "#F59E0B",
        roomId: "distribution",
        to: "/distribution",
        access: "restricted",
        status: "foundation",
        subLinks: [{ label: "RADARKit", to: "https://radarkit.radarcharts.net" }],
      },
    ],
  },
  {
    id: "wing-radarkit",
    number: "W2",
    title: "Distribution & The RADARRoom",
    subtitle: "Creative operations, culture and community",
    description: "Two doors: one opens Distribution Services, one opens The RADARRoom lounge.",
    side: "left",
    angle: Math.PI * 1.5,
    accentHex: "#F59E0B",
    returnTo: "hallway",
    doors: [
      {
        id: "wing-door-radarkit",
        tag: "Door A · Distribution",
        label: "Distribution Services",
        subtitle: "Release operations and RADARKit",
        description:
          "Enters the restricted professional studio. RADARKit is introduced from inside it.",
        accentHex: "#FFFFFF",
        roomId: "distribution",
        to: "/distribution",
        access: "restricted",
        status: "foundation",
        subLinks: [{ label: "RADARKit", to: "https://radarkit.radarcharts.net" }],
      },
      {
        id: "wing-door-radarroom",
        tag: "Door B · Studio Room",
        label: "The RADARRoom",
        subtitle: "Retro lounge · broadcast · ticker wall",
        description:
          "The warm music lounge: television, vinyl, boombox, rotary telephone and the glowing ticker wall.",
        accentHex: "#F59E0B",
        roomId: "radarroom",
        to: "/media",
        access: "public",
        status: "foundation",
        subLinks: [
          { label: "Community Channel", to: "/motherland/feed" },
          { label: "Intelligence", to: "/intelligence" },
        ],
      },
    ],
  },
];

export function getWing(id: string): EnvironmentWing | undefined {
  return WINGS.find((w) => w.id === id);
}
