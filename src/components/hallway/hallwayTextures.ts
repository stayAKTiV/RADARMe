/**
 * RADARMe — Hallway Textures (WS-1)
 * =================================
 *
 * Canvas-generated textures for the one-sided hallway. Everything here is
 * derived from the time-of-day engine, so the exterior genuinely changes with
 * the visitor's clock rather than flipping between two static images.
 *
 * All textures are generated once and cached by the caller. No network.
 */

import * as THREE from "three";
import type { SceneBoard, SceneDoor, SceneFrame } from "@/config/hallwayScene";
import { skyGradient, type TimeOfDay } from "@/lib/timeOfDay";

/* ------------------------------------------------------------------ */
/* Exterior sky                                                        */
/* ------------------------------------------------------------------ */

/**
 * The view through the glass: sky gradient, sun/moon, layered clouds, a
 * distant skyline of other buildings, and — at night — lit windows.
 */
export function createSkyTexture(tod: TimeOfDay, maxAnisotropy: number): THREE.CanvasTexture {
  const w = 2048;
  const h = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const g = skyGradient(tod);
  const d = tod.daylight;

  // Sky gradient. The horizon sits at 0.62 of the image; everything below it
  // is ground, and it must stay dark — a bright "ground" stop showed as a
  // white band between the floor edge and the skyline.
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, g.top);
  sky.addColorStop(0.3, g.mid);
  sky.addColorStop(0.62, g.horizon);
  sky.addColorStop(0.64, g.ground);
  sky.addColorStop(1, "#0a0c12");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Sun or moon, positioned by the real sun elevation.
  const sunX = w * (0.12 + (tod.sunAzimuth / Math.PI) * 0.76);
  const sunY = h * (0.62 - Math.max(-0.1, Math.sin(tod.sunElevation)) * 0.5);
  if (d > 0.08) {
    const sunR = 26 + d * 22;
    const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, sunR * 9);
    glow.addColorStop(0, `rgba(255,252,240,${0.95 * d})`);
    glow.addColorStop(0.18, `rgba(255,238,205,${0.5 * d})`);
    glow.addColorStop(0.55, `rgba(255,225,180,${0.14 * d})`);
    glow.addColorStop(1, "rgba(255,225,180,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = `rgba(255,255,250,${0.9 * d})`;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Moon.
    const moonX = w * 0.72;
    const moonY = h * 0.24;
    const glow = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, 190);
    glow.addColorStop(0, "rgba(226,238,255,0.55)");
    glow.addColorStop(0.4, "rgba(190,214,255,0.16)");
    glow.addColorStop(1, "rgba(190,214,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(240,246,255,0.95)";
    ctx.beginPath();
    ctx.arc(moonX, moonY, 30, 0, Math.PI * 2);
    ctx.fill();
    // Stars.
    for (let i = 0; i < 260; i++) {
      const sx = (i * 7919) % w;
      const sy = (i * 104729) % (h * 0.6);
      const a = 0.25 + ((i * 37) % 60) / 100;
      ctx.fillStyle = `rgba(255,255,255,${a * (1 - d)})`;
      ctx.fillRect(sx, sy, 1.6, 1.6);
    }
  }

  // Layered clouds — denser and warmer at golden hour.
  const cloudCount = 26;
  for (let i = 0; i < cloudCount; i++) {
    const cx = (i * 173 + 60) % w;
    const cy = 90 + ((i * 61) % 260);
    const rx = 110 + ((i * 37) % 150);
    const ry = 22 + ((i * 19) % 30);
    const warm = tod.warmth;
    const r = Math.round(255 - warm * 10);
    const gg = Math.round(252 - warm * 40);
    const b = Math.round(248 - warm * 90);
    const cg = ctx.createRadialGradient(cx, cy - 4, 6, cx, cy, rx);
    cg.addColorStop(0, `rgba(${r},${gg},${b},${0.5 + d * 0.35})`);
    cg.addColorStop(0.55, `rgba(${r},${gg},${b},${0.18 + d * 0.16})`);
    cg.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Distant ridge line.
  ctx.fillStyle = `rgba(${Math.round(90 + d * 40)},${Math.round(104 + d * 40)},${Math.round(126 + d * 30)},0.42)`;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let x = 0; x <= w; x += 48) {
    const y = h * 0.7 - Math.sin(x * 0.006) * 30 - Math.cos(x * 0.017) * 16;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();

  // The city outside: other buildings, in three depth bands.
  drawSkyline(ctx, w, h, 0.78, 0.34, d, tod, 0);
  drawSkyline(ctx, w, h, 0.86, 0.5, d, tod, 1);
  drawSkyline(ctx, w, h, 0.95, 0.72, d, tod, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function drawSkyline(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  baseY: number,
  alpha: number,
  daylight: number,
  tod: TimeOfDay,
  band: number,
) {
  const seed = band * 977 + 13;
  const buildingW = 26 + band * 10;
  const litChance = 0.55 + band * 0.12;
  const night = 1 - daylight;

  for (let x = -20; x < w + 20; x += buildingW) {
    const n = Math.abs(Math.sin((x + seed) * 0.017) * 0.5 + Math.cos((x + seed) * 0.031) * 0.5);
    const bh = (40 + n * 150) * (0.6 + band * 0.35);
    const top = h * baseY - bh;

    // Building body — darker and cooler with distance.
    const shade = Math.round(58 + band * 26 + daylight * 60);
    ctx.fillStyle = `rgba(${shade},${shade + 6},${shade + 16},${alpha})`;
    ctx.fillRect(x, top, buildingW - 3, bh + h * 0.3);

    // Lit windows at night, glazed reflections by day.
    const cols = Math.max(2, Math.floor((buildingW - 8) / 7));
    const rows = Math.max(3, Math.floor(bh / 11));
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const wx = x + 4 + c * 7;
        const wy = top + 6 + r * 11;
        const on = Math.abs(Math.sin((wx * 13 + wy * 7 + seed) * 0.7)) < litChance;
        if (!on) continue;
        if (night > 0.15) {
          const warm = 0.55 + Math.abs(Math.cos(wx * 0.3 + wy)) * 0.45;
          ctx.fillStyle = `rgba(255,${Math.round(196 + warm * 40)},${Math.round(120 + warm * 60)},${night * 0.85})`;
        } else {
          ctx.fillStyle = `rgba(255,255,255,${daylight * 0.22})`;
        }
        ctx.fillRect(wx, wy, 3.4, 4.6);
      }
    }
  }

  // A soft haze band between depth layers for atmospheric perspective.
  const haze = ctx.createLinearGradient(0, h * baseY - 120, 0, h * baseY + 40);
  haze.addColorStop(0, "rgba(0,0,0,0)");
  haze.addColorStop(
    1,
    `rgba(${Math.round(120 + daylight * 90)},${Math.round(140 + daylight * 80)},${Math.round(170 + daylight * 60)},${0.1 + band * 0.05})`,
  );
  ctx.fillStyle = haze;
  ctx.fillRect(0, h * baseY - 120, w, 160);
}

/* ------------------------------------------------------------------ */
/* Bird sprite                                                         */
/* ------------------------------------------------------------------ */

/** A single bird silhouette, drawn as a soft V. Used on instanced quads. */
export function createBirdTexture(): THREE.CanvasTexture {
  const s = 64;
  const canvas = document.createElement("canvas");
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, s, s);
  ctx.strokeStyle = "rgba(28,32,40,0.92)";
  ctx.lineWidth = 4.2;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(8, 40);
  ctx.quadraticCurveTo(24, 20, 32, 32);
  ctx.quadraticCurveTo(40, 20, 56, 40);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ------------------------------------------------------------------ */
/* Founder sigil                                                       */
/* ------------------------------------------------------------------ */

/**
 * The founder sigil — the mark carried on the keycard. Rendered as an engraved
 * brass plaque so it reads as architecture, not as a sticker.
 */
export function createSigilTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const s = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext("2d")!;

  // Plaque ground.
  const bg = ctx.createRadialGradient(s / 2, s / 2, s * 0.1, s / 2, s / 2, s * 0.62);
  bg.addColorStop(0, "#2a2620");
  bg.addColorStop(1, "#14120f");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);

  // Engraved ring.
  ctx.strokeStyle = "rgba(214,178,110,0.55)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s * 0.4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(214,178,110,0.22)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s * 0.355, 0, Math.PI * 2);
  ctx.stroke();

  // The mark: a radar sweep over a monogram R.
  const cx = s / 2;
  const cy = s / 2;
  const gold = "#d6b26e";

  ctx.save();
  ctx.translate(cx, cy);

  // Sweep arcs.
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = `rgba(214,178,110,${0.5 - i * 0.13})`;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, s * (0.13 + i * 0.075), -Math.PI * 0.75, Math.PI * 0.05);
    ctx.stroke();
  }

  // Monogram.
  ctx.fillStyle = gold;
  ctx.font = `600 ${Math.round(s * 0.3)}px "Oswald", "Archivo", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("R", 0, s * 0.012);

  // Sweep needle.
  ctx.strokeStyle = "rgba(214,178,110,0.75)";
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(Math.cos(-Math.PI * 0.32) * s * 0.3, Math.sin(-Math.PI * 0.32) * s * 0.3);
  ctx.stroke();

  ctx.restore();

  // Caption.
  ctx.fillStyle = "rgba(214,178,110,0.72)";
  ctx.font = `500 ${Math.round(s * 0.036)}px "DM Mono", monospace`;
  ctx.textAlign = "center";
  ctx.fillText("R A D A R C H A R T S   B Y   R E M", cx, s * 0.855);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/* ------------------------------------------------------------------ */
/* Door signage                                                        */
/* ------------------------------------------------------------------ */

function wrapSignTitle(ctx: CanvasRenderingContext2D, title: string, maxWidth: number): string[] {
  const words = title.trim().replace(/\s+/g, " ").split(" ");
  if (words.length === 0) return [""];

  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 2);
}

export interface ArchitecturalDoorSignData {
  accentHex: string;
  isExit?: boolean;
  isWing?: boolean;
  number: string;
  signLabel: string;
  subtitle: string;
}

export function createDoorSignTexture(
  door: SceneDoor,
  isDark: boolean,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  return createArchitecturalDoorSignTexture(door, isDark, maxAnisotropy);
}

/** Shared mounted-plaque token used by the main hallway and enclosed wings. */
export function createArchitecturalDoorSignTexture(
  door: ArchitecturalDoorSignData,
  isDark: boolean,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  // A wide, shallow architectural plaque rendered at 2x keeps small type and
  // edge details crisp when the visitor approaches the door.
  const SIGN_SCALE = 2;
  const w = 1024;
  const h = 384;
  const canvas = document.createElement("canvas");
  canvas.width = w * SIGN_SCALE;
  canvas.height = h * SIGN_SCALE;
  const ctx = canvas.getContext("2d")!;

  ctx.scale(SIGN_SCALE, SIGN_SCALE);

  // The doorway facade is rotated 180° toward the corridor. Pre-mirror the
  // texture so visitors read the plaque normally from the front face.
  ctx.translate(w, 0);
  ctx.scale(-1, 1);

  const accent = !isDark && door.accentHex.toUpperCase() === "#FFFFFF" ? "#18181b" : door.accentHex;
  const brass = isDark ? "#d5b06b" : "#9f7841";
  const ink = isDark ? "#f8f4eb" : "#231f1a";
  const muted = isDark ? "rgba(248,244,235,0.66)" : "rgba(35,31,26,0.68)";
  const x = 34;
  const innerW = w - x * 2;

  // Solid metal body, softened corners, recessed inner border, and four
  // fasteners make this read as a mounted sign rather than a floating label.
  const body = ctx.createLinearGradient(0, 0, 0, h);
  body.addColorStop(0, isDark ? "#35343a" : "#f0ebe2");
  body.addColorStop(0.48, isDark ? "#1d1f25" : "#d9d0c2");
  body.addColorStop(1, isDark ? "#0d0f14" : "#b9ad9c");
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(10, 10, w - 20, h - 20, 18);
  ctx.fill();

  ctx.strokeStyle = brass;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = isDark ? "rgba(255,255,255,0.16)" : "rgba(35,31,26,0.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  for (const [sx, sy] of [
    [31, 31],
    [w - 31, 31],
    [31, h - 31],
    [w - 31, h - 31],
  ]) {
    ctx.fillStyle = isDark ? "#8d8b86" : "#776b5b";
    ctx.beginPath();
    ctx.arc(sx, sy, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.24)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.fillStyle = isDark ? accent : brass;
  ctx.font = '500 18px "DM Mono", monospace';
  const tag = door.isExit
    ? "EXIT · LEAVES RADARME"
    : door.isWing
      ? `WING ${door.number} · TWO DESTINATIONS`
      : `ROOM ${door.number} · DIRECT ENTRY`;
  ctx.fillText(tag, x, 64);

  // Fit the title by wrapping words, never by passing maxWidth to fillText
  // (which horizontally compresses long names and creates the old overspace).
  ctx.fillStyle = ink;
  let titleSize = 58;
  let lines: string[] = [];
  do {
    ctx.font = `600 ${titleSize}px "Oswald", "Archivo", sans-serif`;
    lines = wrapSignTitle(ctx, door.signLabel.replace(/\n/g, " "), innerW);
    titleSize -= 2;
  } while (lines.some((line) => ctx.measureText(line).width > innerW) && titleSize >= 38);
  ctx.font = `600 ${titleSize}px "Oswald", "Archivo", sans-serif`;
  const titleY = lines.length > 1 ? 134 : 148;
  const titleLeading = titleSize * 0.92;
  lines.forEach((line, index) =>
    ctx.fillText(line.toUpperCase(), x, titleY + index * titleLeading),
  );

  const subtitle = door.subtitle.replace(/\s+/g, " ").trim();
  ctx.fillStyle = muted;
  ctx.font = '400 21px "Newsreader", Georgia, serif';
  const subtitleY = lines.length > 1 ? 252 : 226;
  ctx.fillText(subtitle, x, subtitleY, innerW - 190);

  ctx.fillStyle = isDark ? accent : brass;
  ctx.font = '500 16px "DM Mono", monospace';
  ctx.textAlign = "right";
  ctx.fillText(door.isExit ? "OPEN EXIT  →" : "ENTER  →", w - x, subtitleY);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createInformationBoardTexture(
  board: SceneBoard,
  isDark: boolean,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const w = 960;
  const h = 360;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const ink = isDark ? "#f8fafc" : "#17181d";
  const muted = isDark ? "rgba(226,232,240,0.72)" : "rgba(24,24,27,0.68)";
  const brass = isDark ? "#d5b06b" : "#9f7841";

  const body = ctx.createLinearGradient(0, 0, 0, h);
  body.addColorStop(0, isDark ? "#30323a" : "#eee8df");
  body.addColorStop(0.5, isDark ? "#181a21" : "#d8cec0");
  body.addColorStop(1, isDark ? "#0e1016" : "#b6a998");
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(8, 8, w - 16, h - 16, 18);
  ctx.fill();
  ctx.strokeStyle = brass;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = isDark ? "rgba(255,255,255,0.14)" : "rgba(35,31,26,0.16)";
  ctx.lineWidth = 1;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  ctx.fillStyle = brass;
  ctx.font = '500 18px "DM Mono", monospace';
  ctx.fillText("RADARME · DESTINATION BRIEF", 40, 58);
  ctx.fillStyle = ink;
  ctx.font = '600 48px "Oswald", "Archivo", sans-serif';
  ctx.fillText(board.title.toUpperCase(), 40, 112, w - 80);

  const columnW = 390;
  const drawColumn = (x: number, label: string, text: string) => {
    ctx.fillStyle = brass;
    ctx.font = '500 17px "DM Mono", monospace';
    ctx.fillText(label, x, 164);
    ctx.fillStyle = muted;
    ctx.font = '400 24px "Newsreader", Georgia, serif';
    ctx.fillText(text, x, 208, columnW);
  };
  drawColumn(40, board.leftLabel, board.leftText);
  drawColumn(510, board.rightLabel, board.rightText);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/* ------------------------------------------------------------------ */
/* Frame label                                                         */
/* ------------------------------------------------------------------ */

export function createFrameLabelTexture(
  frame: SceneFrame,
  isDark: boolean,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const w = 640;
  const h = 200;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  ctx.clearRect(0, 0, w, h);

  // Subtle architectural museum plaque card so titles read sharply in Day & Night
  ctx.fillStyle = isDark ? "rgba(12, 14, 20, 0.84)" : "rgba(255, 255, 255, 0.92)";
  ctx.strokeStyle = isDark ? "rgba(255, 255, 255, 0.22)" : "rgba(24, 24, 27, 0.18)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(6, 8, w - 12, h - 16, 14);
  ctx.fill();
  ctx.stroke();

  const ink = isDark ? "#f8fafc" : "#14151a";
  const muted = isDark ? "rgba(226, 232, 240, 0.78)" : "rgba(24, 24, 27, 0.72)";

  ctx.fillStyle = ink;
  ctx.font = '600 38px "Newsreader", Georgia, serif';
  ctx.fillText(frame.title, 26, 66, w - 52);

  ctx.fillStyle = muted;
  ctx.font = 'italic 400 28px "Newsreader", Georgia, serif';
  ctx.fillText(frame.artist, 26, 114, w - 52);

  ctx.fillStyle = isDark ? "rgba(255, 255, 255, 0.88)" : "#27272a";
  ctx.font = '500 22px "DM Mono", monospace';
  ctx.fillText(`${frame.era} · #${frame.number}`, 26, 160, w - 52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
