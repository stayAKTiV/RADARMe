/**
 * RADARMe — owner-supplied hallway wall art
 *
 * These assets are imported from RADARMewalls(1).zip and served locally. The
 * hallway never resolves its wall photographs from RADARSite or another feed.
 */

export interface HallwayWallImage {
  src: string;
  title: string;
  artist: string;
  era: string;
  originalName: string;
}

export const HALLWAY_WALL_IMAGES: HallwayWallImage[] = [
  {
    src: "/media/radarme-walls/01-xscape-experience.webp",
    title: "Xscape Experience",
    artist: "RADARCharts by REM",
    era: "OWNER WALL SET · 01",
    originalName: "IMG_1679.JPG",
  },
  {
    src: "/media/radarme-walls/02-radar-statue-city.webp",
    title: "RADAR City",
    artist: "RADARCharts by REM",
    era: "OWNER WALL SET · 02",
    originalName: "6ACC6F03-6BF3-4BFE-B317-8F1FBBCCE411.PNG",
  },
  {
    src: "/media/radarme-walls/03-last-dance.webp",
    title: "The Last Dance",
    artist: "RADARCharts by REM",
    era: "OWNER WALL SET · 03",
    originalName: "Photoroom_20260904_50142 PM.PNG",
  },
  {
    src: "/media/radarme-walls/04-motherland-radar.webp",
    title: "The MotherLand RADAR",
    artist: "RADARCharts by REM",
    era: "OWNER WALL SET · 04",
    originalName: "E2B739C8-9E06-427F-B539-AB883849E4FB.PNG",
  },
  {
    src: "/media/radarme-walls/05-live-crowd.webp",
    title: "Live Crowd",
    artist: "RADARCharts by REM",
    era: "OWNER WALL SET · 05",
    originalName: "IMG_3202.JPG",
  },
  {
    src: "/media/radarme-walls/06-motherland-forest-lagoon.webp",
    title: "MotherLand Forest",
    artist: "RADARCharts by REM",
    era: "OWNER WALL SET · 06",
    originalName: "Banners  - 4.PNG",
  },
  {
    src: "/media/radarme-walls/07-zumzy-brown.webp",
    title: "Zumzy Brown",
    artist: "RADARCharts by REM",
    era: "OWNER WALL SET · 07",
    originalName: "IMG_2351.JPG",
  },
  {
    src: "/media/radarme-walls/08-portrait-skyline.webp",
    title: "Portrait in the City",
    artist: "RADARCharts by REM",
    era: "OWNER WALL SET · 08",
    originalName: "Untitled design.PNG",
  },
  {
    src: "/media/radarme-walls/09-radar-friends.webp",
    title: "RADAR Friends",
    artist: "RADARCharts by REM",
    era: "OWNER WALL SET · 09",
    originalName: "IMG_0615.jpg",
  },
];

/**
 * Gallery asset shortfall — the documented missing-asset fallback.
 *
 * The gallery brief requires twenty frame positions with twenty unique
 * approved artwork assets. Only nine owner-supplied assets exist
 * (RADARMewalls(1) zip), so the 20 frame slots cycle the nine approved
 * images. This is NOT a complete gallery: eleven approved assets are missing.
 * No unapproved or synthetic artwork is substituted. When the owner supplies
 * the remaining eleven, append them to HALLWAY_WALL_IMAGES and this rotation
 * resolves to one unique asset per slot with no other change.
 */
export const GALLERY_ASSET_SHORTFALL = {
  requiredUniqueAssets: 20,
  approvedAssets: HALLWAY_WALL_IMAGES.length,
  missingAssets: 20 - HALLWAY_WALL_IMAGES.length,
  note: "Frames cycle the nine approved owner assets until the remaining eleven arrive.",
} as const;

