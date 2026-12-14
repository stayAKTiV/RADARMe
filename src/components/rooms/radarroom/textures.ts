/**
 * RADARRoom — procedural textures
 * ==============================
 *
 * Every surface in the lounge is drawn to a canvas at runtime. No binary
 * texture assets, no network fetches, nothing to 404 — the room is entirely
 * self-contained, which is what lets it precache cleanly and render offline.
 *
 * The palette is taken from the owner's reference render: warm ochre stucco,
 * deep walnut, oxblood shag, brass, and the cold blue of a CRT.
 */

import * as THREE from "three";

export interface RoomTextures {
  stucco: THREE.CanvasTexture;
  stuccoBump: THREE.CanvasTexture;
  walnut: THREE.CanvasTexture;
  shag: THREE.CanvasTexture;
  shagBump: THREE.CanvasTexture;
  brass: THREE.CanvasTexture;
  crtStatic: THREE.CanvasTexture;
  crtStaticCtx: CanvasRenderingContext2D;
  crtStaticCanvas: HTMLCanvasElement;
  ticker: THREE.CanvasTexture;
  tickerCtx: CanvasRenderingContext2D;
  tickerCanvas: HTMLCanvasElement;
  albumArt: THREE.CanvasTexture[];
  posterArt: THREE.CanvasTexture;
  portraitArt: THREE.CanvasTexture;
  woodGrain: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  return [canvas, ctx];
}

function speckle(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  count: number,
  alpha: number,
  size = 2,
) {
  for (let i = 0; i < count; i++) {
    const l = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${l},${l},${l},${(Math.random() * alpha).toFixed(3)})`;
    ctx.fillRect(
      Math.random() * w,
      Math.random() * h,
      1 + Math.random() * size,
      1 + Math.random() * size,
    );
  }
}

/** Warm ochre stucco — the reference's corner walls. */
function buildStucco(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const [canvas, ctx] = makeCanvas(512, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "#c9a06a");
  grad.addColorStop(0.55, "#b98d55");
  grad.addColorStop(1, "#9d7442");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Trowel mottling — broad soft patches, then fine grit.
  for (let i = 0; i < 220; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 12 + Math.random() * 46;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const warm = Math.random() > 0.5;
    g.addColorStop(0, warm ? "rgba(214,178,124,0.16)" : "rgba(140,102,58,0.16)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, 512, 512, 2600, 0.05, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;

  // A matching bump map so the stucco catches the key light.
  const [bumpCanvas, bumpCtx] = makeCanvas(256, 256);
  bumpCtx.fillStyle = "#808080";
  bumpCtx.fillRect(0, 0, 256, 256);
  speckle(bumpCtx, 256, 256, 5200, 0.5, 2);
  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return [tex, bump];
}

/** Deep walnut for the TV stand, shelving and furniture frames. */
function buildWalnut(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = "#3a2416";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 90; i++) {
    const y = Math.random() * 512;
    const h = 1 + Math.random() * 5;
    ctx.strokeStyle = `rgba(${Math.random() > 0.5 ? "92,58,34" : "26,15,8"},${(
      0.1 +
      Math.random() * 0.3
    ).toFixed(2)})`;
    ctx.lineWidth = h;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) {
      ctx.lineTo(x, y + Math.sin((x + i * 40) * 0.02) * 4);
    }
    ctx.stroke();
  }
  speckle(ctx, 512, 512, 1200, 0.05, 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Oxblood shag rug — the reference's floor centrepiece. */
function buildShag(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const [canvas, ctx] = makeCanvas(512, 512);
  const grad = ctx.createRadialGradient(256, 256, 20, 256, 256, 300);
  grad.addColorStop(0, "#8e3a2c");
  grad.addColorStop(0.6, "#6f2a20");
  grad.addColorStop(1, "#4a1a14");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Shag pile: short strokes in every direction.
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const a = Math.random() * Math.PI * 2;
    const len = 3 + Math.random() * 7;
    ctx.strokeStyle = `rgba(${Math.random() > 0.5 ? "176,86,64" : "58,20,14"},${(
      0.12 +
      Math.random() * 0.3
    ).toFixed(2)})`;
    ctx.lineWidth = 1 + Math.random();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const [bumpCanvas, bumpCtx] = makeCanvas(256, 256);
  bumpCtx.fillStyle = "#808080";
  bumpCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const l = Math.random() > 0.5 ? 200 : 60;
    bumpCtx.fillStyle = `rgba(${l},${l},${l},0.5)`;
    bumpCtx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return [tex, bump];
}

/** Brushed brass for the lamp, trim and hardware. */
function buildBrass(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#b08d4f";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) {
    const y = Math.random() * 256;
    ctx.strokeStyle = `rgba(${Math.random() > 0.5 ? "232,206,150" : "120,92,44"},${(
      0.05 +
      Math.random() * 0.18
    ).toFixed(2)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + (Math.random() - 0.5) * 3);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** A generic wood-grain sheet for the crate and shelving. */
function buildWoodGrain(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = "#5a3a22";
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 60; i++) {
    const y = Math.random() * 256;
    ctx.strokeStyle = `rgba(${Math.random() > 0.5 ? "122,84,50" : "40,24,12"},${(
      0.1 +
      Math.random() * 0.25
    ).toFixed(2)})`;
    ctx.lineWidth = 1 + Math.random() * 3;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + (Math.random() - 0.5) * 8);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Album sleeves for the leaning record collection. */
function buildAlbumArt(): THREE.CanvasTexture[] {
  const palettes: Array<[string, string, string]> = [
    ["#1b1b1f", "#e8b23a", "#f4f1ea"],
    ["#2a1a2e", "#d94f70", "#f0e6d2"],
    ["#0f2a2a", "#4fd9c0", "#eaf4f0"],
    ["#2e1a10", "#e07a3a", "#f5e8d8"],
    ["#141a2e", "#5a7fd9", "#e8eef8"],
    ["#2e2a10", "#c9d94f", "#f4f4e8"],
  ];
  return palettes.map(([bg, accent, ink], i) => {
    const [canvas, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 256);
    // A simple geometric sleeve design, distinct per record.
    ctx.fillStyle = accent;
    if (i % 3 === 0) {
      ctx.beginPath();
      ctx.arc(128, 128, 78, 0, Math.PI * 2);
      ctx.fill();
    } else if (i % 3 === 1) {
      ctx.fillRect(28, 28, 200, 200);
      ctx.fillStyle = bg;
      ctx.fillRect(58, 58, 140, 140);
    } else {
      ctx.beginPath();
      ctx.moveTo(128, 30);
      ctx.lineTo(226, 210);
      ctx.lineTo(30, 210);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = ink;
    ctx.font = "bold 22px sans-serif";
    ctx.fillText("STAY AKTIV", 22, 236);
    ctx.font = "13px sans-serif";
    ctx.fillText(`VOL. ${String(i + 1).padStart(2, "0")}`, 22, 252);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

/** Framed music artwork — abstract, warm, gallery-hung. */
function buildPosterArt(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 320);
  const grad = ctx.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, "#3a2a1c");
  grad.addColorStop(1, "#160f0a");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 320);
  ctx.fillStyle = "#c98a3a";
  ctx.beginPath();
  ctx.arc(128, 120, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#7a4a1e";
  ctx.beginPath();
  ctx.moveTo(20, 320);
  ctx.quadraticCurveTo(128, 190, 236, 320);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(240,220,180,0.85)";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText("THE LAST DANCE", 24, 292);
  ctx.font = "12px sans-serif";
  ctx.fillText("RADAR SESSIONS · 1979", 24, 310);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** The founder portrait that hangs beside the ticker. */
function buildPortraitArt(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 336);
  const grad = ctx.createLinearGradient(0, 0, 0, 336);
  grad.addColorStop(0, "#2e261f");
  grad.addColorStop(1, "#15100c");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 336);
  ctx.fillStyle = "#8b6248";
  ctx.beginPath();
  ctx.ellipse(128, 124, 52, 68, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6b442a";
  ctx.beginPath();
  ctx.moveTo(36, 336);
  ctx.quadraticCurveTo(128, 208, 220, 336);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(168,140,111,0.4)";
  ctx.fillRect(0, 256, 256, 80);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildRoomTextures(): RoomTextures {
  const [stucco, stuccoBump] = buildStucco();
  stucco.repeat.set(3, 1.6);
  stuccoBump.repeat.set(3, 1.6);
  const [shag, shagBump] = buildShag();
  shagBump.repeat.set(4, 4);

  const [crtStaticCanvas, crtStaticCtx] = makeCanvas(160, 120);
  const crtStatic = new THREE.CanvasTexture(crtStaticCanvas);
  crtStatic.colorSpace = THREE.SRGBColorSpace;

  const [tickerCanvas, tickerCtx] = makeCanvas(1024, 128);
  const ticker = new THREE.CanvasTexture(tickerCanvas);
  ticker.colorSpace = THREE.SRGBColorSpace;

  return {
    stucco,
    stuccoBump,
    walnut: buildWalnut(),
    shag,
    shagBump,
    brass: buildBrass(),
    crtStatic,
    crtStaticCtx,
    crtStaticCanvas,
    ticker,
    tickerCtx,
    tickerCanvas,
    albumArt: buildAlbumArt(),
    posterArt: buildPosterArt(),
    portraitArt: buildPortraitArt(),
    woodGrain: buildWoodGrain(),
  };
}

/**
 * The integrated ticker wall. Drawn to a canvas the CRT screen also samples,
 * so the television and the wall band show the same broadcast — one source of
 * truth for the room's "channel".
 */
export function drawTicker(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  offset: number,
  headline: string,
) {
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = "#0b0805";
  ctx.fillRect(0, 0, w, h);

  // Amber scanline band
  ctx.fillStyle = "rgba(255,183,77,0.10)";
  ctx.fillRect(0, 0, w, h);

  ctx.font = "bold 46px sans-serif";
  ctx.textBaseline = "middle";
  const text = `  ${headline}  ·  RADARME  ·  STAY AKTIV  ·  `;
  const metrics = ctx.measureText(text);
  const span = Math.max(1, metrics.width);
  const y = h / 2;

  ctx.fillStyle = "#ffc766";
  for (let x = -((offset % span) + span); x < w + span; x += span) {
    ctx.fillText(text, x, y);
  }

  // Scanlines
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  for (let sy = 0; sy < h; sy += 4) ctx.fillRect(0, sy, w, 2);
}

/** CRT static, redrawn each frame the television is "tuned". */
export function drawCrtStatic(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) {
  ctx.fillStyle = "#7f96ad";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 900; i++) {
    const l = Math.floor(Math.random() * 255);
    ctx.fillStyle = `rgb(${l},${l},${l})`;
    ctx.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, 2, 1);
  }
  // A rolling bright band, like a mistuned set.
  const bandY = (performance.now() * 0.06) % canvas.height;
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  ctx.fillRect(0, bandY, canvas.width, 10);
}
