/**
 * RADARRoom — prop builders
 * =========================
 *
 * Each builder takes the scene and the shared texture set and returns a group
 * plus the meshes that should be raycast-pickable. Nothing here knows about
 * React, routing or the registry — the stage wires those in. That separation is
 * what lets a new prop be added without touching the stage's lifecycle.
 *
 * Geometry follows the owner's reference render: a warm retro lounge with a
 * CRT on a three-tier stand, a boombox, a leaning vinyl collection, a rotary
 * telephone, a lava lamp, a fringed table lamp, framed music artwork, seating,
 * and an integrated ticker wall.
 */

import * as THREE from "three";
import type { RoomTextures } from "./textures";

export interface BuiltProp {
  group: THREE.Group;
  pickables: THREE.Mesh[];
}

export interface RoomMaterials {
  stucco: THREE.MeshStandardMaterial;
  walnut: THREE.MeshStandardMaterial;
  shag: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  darkMetal: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  cream: THREE.MeshStandardMaterial;
  oxblood: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
}

export function buildMaterials(tex: RoomTextures): RoomMaterials {
  return {
    stucco: new THREE.MeshStandardMaterial({
      map: tex.stucco,
      bumpMap: tex.stuccoBump,
      bumpScale: 0.06,
      roughness: 0.96,
    }),
    walnut: new THREE.MeshStandardMaterial({ map: tex.walnut, roughness: 0.62, metalness: 0.05 }),
    shag: new THREE.MeshStandardMaterial({
      map: tex.shag,
      bumpMap: tex.shagBump,
      bumpScale: 0.12,
      roughness: 1,
    }),
    brass: new THREE.MeshStandardMaterial({
      map: tex.brass,
      color: 0xd8b878,
      roughness: 0.34,
      metalness: 0.82,
    }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.5, metalness: 0.4 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xb8b4ae, roughness: 0.28, metalness: 0.85 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xd8cdb6, roughness: 0.7 }),
    oxblood: new THREE.MeshStandardMaterial({ color: 0x6e2a20, roughness: 0.85 }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x9fb8c8,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.35,
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Room shell                                                          */
/* ------------------------------------------------------------------ */

export interface RoomShell {
  group: THREE.Group;
  /** The wall the ticker and TV sit against. */
  backZ: number;
}

/**
 * The architectural shell: stucco walls with a baseboard, a ceiling, a floor
 * and the shag rug. The reference shows a corner — two walls meeting — so the
 * room is built as a corner rather than a flat backdrop, which is what gives
 * it depth.
 */
export function buildRoomShell(tex: RoomTextures, mats: RoomMaterials): RoomShell {
  const group = new THREE.Group();
  const W = 12;
  const H = 3.4;
  const D = 14;
  const backZ = -7;

  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mats.stucco);
  backWall.position.set(0, H / 2, backZ);
  group.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(D, H), mats.stucco);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-W / 2, H / 2, 0);
  group.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(D, H), mats.stucco);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.set(W / 2, H / 2, 0);
  group.add(rightWall);

  // Front wall with a doorway, so the room reads as enclosed.
  const frontLeft = new THREE.Mesh(new THREE.BoxGeometry(5.15, H, 0.3), mats.stucco);
  frontLeft.position.set(-3.425, H / 2, D / 2);
  group.add(frontLeft);
  const frontRight = new THREE.Mesh(new THREE.BoxGeometry(5.15, H, 0.3), mats.stucco);
  frontRight.position.set(3.425, H / 2, D / 2);
  group.add(frontRight);
  const frontTop = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.0, 0.3), mats.stucco);
  frontTop.position.set(0, 2.9, D / 2);
  group.add(frontTop);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.95 }),
  );
  floor.rotation.x = -Math.PI / 2;
  group.add(floor);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ color: 0x1a120c, roughness: 1 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = H;
  group.add(ceiling);

  // Baseboard — the reference has a clear dark skirting line.
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x2e2016, roughness: 0.7 });
  const skirtBack = new THREE.Mesh(new THREE.BoxGeometry(W, 0.16, 0.06), skirtMat);
  skirtBack.position.set(0, 0.08, backZ + 0.03);
  group.add(skirtBack);
  const skirtLeft = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, D), skirtMat);
  skirtLeft.position.set(-W / 2 + 0.03, 0.08, 0);
  group.add(skirtLeft);
  const skirtRight = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, D), skirtMat);
  skirtRight.position.set(W / 2 - 0.03, 0.08, 0);
  group.add(skirtRight);

  // Shag rug
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 7.8), mats.shag);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0.2, 0.014, -0.6);
  group.add(rug);

  return { group, backZ };
}

/* ------------------------------------------------------------------ */
/* CRT television on a three-tier stand                                */
/* ------------------------------------------------------------------ */

export interface CrtProp extends BuiltProp {
  screenMaterial: THREE.MeshBasicMaterial;
  screenLight: THREE.PointLight;
}

/**
 * The reference's centrepiece: a woodgrain CRT on a three-tier stand, with a
 * dial panel, rabbit-ear antenna and a warm screen glow. The screen samples
 * the shared ticker canvas, so the TV and the wall band show one broadcast.
 */
export function buildCrtTv(
  tex: RoomTextures,
  mats: RoomMaterials,
  tickerTex: THREE.Texture,
): CrtProp {
  const group = new THREE.Group();
  const pickables: THREE.Mesh[] = [];

  // Three-tier stand
  const standMat = mats.walnut;
  const tierH = 0.34;
  for (let i = 0; i < 3; i++) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.07, 1.15), standMat);
    shelf.position.set(0, 0.12 + i * tierH, 0);
    group.add(shelf);
  }
  // Stand legs
  for (const sx of [-1.18, 1.18]) {
    for (const sz of [-0.5, 0.5]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.12, 0.09), standMat);
      leg.position.set(sx, 0.56, sz);
      group.add(leg);
    }
  }
  // Records stacked on the lower tiers
  for (let i = 0; i < 5; i++) {
    const sleeve = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.34, 0.02),
      new THREE.MeshStandardMaterial({
        map: tex.albumArt[i % tex.albumArt.length],
        roughness: 0.8,
      }),
    );
    sleeve.position.set(-0.9 + i * 0.06, 0.32, 0.42);
    sleeve.rotation.x = -0.12;
    group.add(sleeve);
  }

  // TV body
  const tvBody = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.25, 1.0), mats.walnut);
  tvBody.position.set(0, 1.78, 0);
  group.add(tvBody);
  pickables.push(tvBody);

  // Bezel
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 0.06), mats.darkMetal);
  bezel.position.set(-0.1, 1.8, 0.5);
  group.add(bezel);

  // Screen — samples the ticker
  const screenMaterial = new THREE.MeshBasicMaterial({ map: tickerTex });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.82), screenMaterial);
  screen.position.set(-0.1, 1.8, 0.535);
  group.add(screen);
  pickables.push(screen);

  // Dial panel
  const dialPanel = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.9, 0.05), mats.darkMetal);
  dialPanel.position.set(0.66, 1.8, 0.52);
  group.add(dialPanel);
  for (let i = 0; i < 2; i++) {
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 16), mats.brass);
    knob.rotation.x = Math.PI / 2;
    knob.position.set(0.66, 2.0 - i * 0.34, 0.55);
    group.add(knob);
  }

  // Rabbit-ear antenna
  const antennaMat = mats.chrome;
  for (const dir of [-1, 1]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.9, 8), antennaMat);
    rod.position.set(dir * 0.22, 2.75, -0.1);
    rod.rotation.z = dir * 0.5;
    group.add(rod);
  }

  const screenLight = new THREE.PointLight(0xbcd8ff, 6, 5.5, 2);
  screenLight.position.set(-0.1, 1.8, 0.9);
  group.add(screenLight);

  return { group, pickables, screenMaterial, screenLight };
}

/* ------------------------------------------------------------------ */
/* Boombox                                                             */
/* ------------------------------------------------------------------ */
export function buildBoombox(mats: RoomMaterials): BuiltProp {
  const group = new THREE.Group();
  const pickables: THREE.Mesh[] = [];

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.52, 0.34), mats.chrome);
  body.position.y = 0.26;
  group.add(body);
  pickables.push(body);

  const speakerGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.06, 24);
  const speakerMat = new THREE.MeshStandardMaterial({ color: 0x141210, roughness: 0.75 });
  for (const sx of [-0.32, 0.32]) {
    const sp = new THREE.Mesh(speakerGeo, speakerMat);
    sp.rotation.x = Math.PI / 2;
    sp.position.set(sx, 0.24, 0.18);
    group.add(sp);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 8, 24), mats.brass);
    ring.position.set(sx, 0.24, 0.2);
    group.add(ring);
  }

  // Cassette deck window
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.02), mats.glass);
  deck.position.set(0, 0.3, 0.18);
  group.add(deck);

  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.05, 0.05), mats.darkMetal);
  handle.position.set(0, 0.58, 0);
  group.add(handle);

  return { group, pickables };
}

/* ------------------------------------------------------------------ */
/* Vinyl crate + leaning records                                       */
/* ------------------------------------------------------------------ */

export function buildVinylCrate(tex: RoomTextures, mats: RoomMaterials): BuiltProp {
  const group = new THREE.Group();
  const pickables: THREE.Mesh[] = [];

  // Crate
  const crateMat = new THREE.MeshStandardMaterial({ map: tex.woodGrain, roughness: 0.8 });
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.7), crateMat);
  crate.position.y = 0.25;
  group.add(crate);
  pickables.push(crate);

  // Records standing in the crate
  for (let i = 0; i < 7; i++) {
    const sleeve = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.44, 0.44),
      new THREE.MeshStandardMaterial({
        map: tex.albumArt[i % tex.albumArt.length],
        roughness: 0.8,
      }),
    );
    sleeve.position.set(-0.3 + i * 0.1, 0.5, 0);
    sleeve.rotation.z = (Math.random() - 0.5) * 0.06;
    group.add(sleeve);
  }

  // A record leaning against the crate
  const lean = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 0.03, 40),
    new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.3 }),
  );
  lean.rotation.x = Math.PI / 2;
  lean.rotation.z = 0.18;
  lean.position.set(0.75, 0.5, 0.1);
  group.add(lean);
  pickables.push(lean);

  const label = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.17, 0.04, 24),
    new THREE.MeshStandardMaterial({ color: 0xf0e6d2, roughness: 0.6 }),
  );
  label.rotation.x = Math.PI / 2;
  label.rotation.z = 0.18;
  label.position.set(0.75, 0.5, 0.12);
  group.add(label);

  return { group, pickables };
}

/* ------------------------------------------------------------------ */
/* Rotary telephone                                                    */
/* ------------------------------------------------------------------ */

export function buildRotaryPhone(mats: RoomMaterials): BuiltProp {
  const group = new THREE.Group();
  const pickables: THREE.Mesh[] = [];

  const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.17, 0.34), mats.cream);
  base.position.y = 0.085;
  group.add(base);
  pickables.push(base);

  const handset = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.09, 0.11), mats.cream);
  handset.position.set(0, 0.21, -0.05);
  group.add(handset);

  const dial = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.1, 0.03, 20),
    new THREE.MeshStandardMaterial({ color: 0x241f1a, roughness: 0.5 }),
  );
  dial.rotation.x = Math.PI / 2;
  dial.position.set(0, 0.11, 0.14);
  group.add(dial);

  // Finger holes
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.035, 8),
      new THREE.MeshStandardMaterial({ color: 0x0a0a0a }),
    );
    hole.rotation.x = Math.PI / 2;
    hole.position.set(Math.cos(a) * 0.07, 0.11, 0.14 + Math.sin(a) * 0.07);
    group.add(hole);
  }

  return { group, pickables };
}

/* ------------------------------------------------------------------ */
/* Lava lamp                                                           */
/* ------------------------------------------------------------------ */

export interface LavaProp extends BuiltProp {
  glow: THREE.PointLight;
  material: THREE.MeshStandardMaterial;
}

export function buildLavaLamp(mats: RoomMaterials): LavaProp {
  const group = new THREE.Group();
  const pickables: THREE.Mesh[] = [];

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.1, 20), mats.brass);
  base.position.y = 0.05;
  group.add(base);

  const material = new THREE.MeshStandardMaterial({
    color: 0xff7a1a,
    emissive: 0xff5e00,
    emissiveIntensity: 1.4,
    roughness: 0.3,
    transparent: true,
    opacity: 0.92,
  });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.44, 20), material);
  body.position.y = 0.32;
  group.add(body);
  pickables.push(body);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.13, 20), mats.brass);
  cap.position.y = 0.6;
  group.add(cap);

  const glow = new THREE.PointLight(0xff6a10, 3.2, 3.2, 2);
  glow.position.y = 0.34;
  group.add(glow);

  return { group, pickables, glow, material };
}

/* ------------------------------------------------------------------ */
/* Fringed table lamp                                                  */
/* ------------------------------------------------------------------ */

export interface LampProp extends BuiltProp {
  light: THREE.PointLight;
  shadeMaterial: THREE.MeshStandardMaterial;
}

export function buildFringedLamp(mats: RoomMaterials): LampProp {
  const group = new THREE.Group();
  const pickables: THREE.Mesh[] = [];

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.09, 20), mats.walnut);
  base.position.y = 0.045;
  group.add(base);

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.2, 12), mats.brass);
  pole.position.y = 0.69;
  group.add(pole);

  const shadeMaterial = new THREE.MeshStandardMaterial({
    color: 0xffc766,
    emissive: 0xffb347,
    emissiveIntensity: 1.1,
    side: THREE.DoubleSide,
    roughness: 0.85,
  });
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.54, 28, 1, true), shadeMaterial);
  shade.position.y = 1.5;
  group.add(shade);
  pickables.push(shade);

  // Fringe — the reference's lamp has a clear fringed skirt.
  const fringeMat = new THREE.MeshStandardMaterial({
    color: 0xd8a24a,
    emissive: 0x8a5a1a,
    emissiveIntensity: 0.4,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  const fringe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.5, 0.16, 28, 1, true),
    fringeMat,
  );
  fringe.position.y = 1.2;
  group.add(fringe);

  const light = new THREE.PointLight(0xffd9a0, 26, 13, 2);
  light.position.y = 1.5;
  group.add(light);

  return { group, pickables, light, shadeMaterial };
}

/* ------------------------------------------------------------------ */
/* Framed music artwork                                                */
/* ------------------------------------------------------------------ */

export function buildFramedArt(
  tex: RoomTextures,
  mats: RoomMaterials,
  which: "poster" | "portrait",
): BuiltProp {
  const group = new THREE.Group();
  const pickables: THREE.Mesh[] = [];

  const isPoster = which === "poster";
  const w = isPoster ? 1.0 : 1.06;
  const h = isPoster ? 1.28 : 1.38;

  const frame = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.07), mats.walnut);
  group.add(frame);
  pickables.push(frame);

  const art = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 0.14, h - 0.14),
    new THREE.MeshStandardMaterial({
      map: isPoster ? tex.posterArt : tex.portraitArt,
      roughness: 0.9,
    }),
  );
  art.position.z = 0.045;
  group.add(art);

  return { group, pickables };
}

/* ------------------------------------------------------------------ */
/* Seating                                                             */
/* ------------------------------------------------------------------ */

export function buildSeating(mats: RoomMaterials): BuiltProp {
  const group = new THREE.Group();
  const pickables: THREE.Mesh[] = [];

  // A low mid-century sofa: walnut frame, oxblood cushions.
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 0.95), mats.walnut);
  frame.position.y = 0.3;
  group.add(frame);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.24, 0.8), mats.oxblood);
  seat.position.y = 0.55;
  group.add(seat);
  pickables.push(seat);

  const back = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.6, 0.22), mats.oxblood);
  back.position.set(0, 0.9, -0.36);
  group.add(back);

  for (const sx of [-1.05, 1.05]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.34, 0.9), mats.walnut);
    arm.position.set(sx, 0.72, 0);
    group.add(arm);
  }
  for (const sx of [-1.05, 1.05]) {
    for (const sz of [-0.36, 0.36]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.3, 10), mats.brass);
      leg.position.set(sx, 0.15, sz);
      group.add(leg);
    }
  }

  return { group, pickables };
}

/* ------------------------------------------------------------------ */
/* Ticker wall                                                         */
/* ------------------------------------------------------------------ */

export interface TickerProp extends BuiltProp {
  bandMaterial: THREE.MeshBasicMaterial;
  glow: THREE.PointLight;
}

/**
 * The integrated ticker wall: a dark band across the back wall carrying the
 * scrolling broadcast, with the founder card beside it. The band samples the
 * same canvas the CRT does.
 */
export function buildTickerWall(
  tex: RoomTextures,
  mats: RoomMaterials,
  tickerTex: THREE.Texture,
  backZ: number,
): TickerProp {
  const group = new THREE.Group();
  const pickables: THREE.Mesh[] = [];

  const bandMaterial = new THREE.MeshBasicMaterial({ map: tickerTex });
  const band = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 1.05), bandMaterial);
  band.position.set(0, 2.55, backZ + 0.04);
  group.add(band);
  pickables.push(band);

  // Frame around the band
  const frameMat = mats.darkMetal;
  const top = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.08, 0.1), frameMat);
  top.position.set(0, 3.12, backZ + 0.06);
  group.add(top);
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.08, 0.1), frameMat);
  bottom.position.set(0, 1.98, backZ + 0.06);
  group.add(bottom);

  const glow = new THREE.PointLight(0xffc766, 4, 6, 2);
  glow.position.set(0, 2.4, backZ + 0.8);
  group.add(glow);

  return { group, pickables, bandMaterial, glow };
}
