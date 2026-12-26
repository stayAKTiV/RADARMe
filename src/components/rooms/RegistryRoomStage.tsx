import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { useNavigate } from "@tanstack/react-router";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ROOMS } from "@/config/environment/rooms";
import type { Destination, EnvironmentRoom, RoomId } from "@/config/environment/types";
import { useTheme } from "@/lib/theme";
import { createRoomTextureQueue } from "./roomTextureQueue";
import { useSharedWorldRenderer } from "@/lib/world/SharedWorldRendererContext";
import { configureSharedRenderer } from "@/lib/world/rendererConfig";
import {
  applyRoomEnvironment,
  createPbrSurface,
  type PbrSurfaceHandle,
} from "@/lib/world/roomMaterials";
import { useWorldController } from "@/lib/world/WorldControllerHooks";

/**
 * RegistryRoomStage — the L1 environment layer, rendered from data.
 *
 * Every room in src/config/environment/rooms.ts already declares how it must
 * look: lighting preset, accent, hotspots with room-space positions, and
 * destinations with a truthfulness status. This stage renders exactly what is
 * declared. Adding or editing a room never touches this file.
 */

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function safeAccent(hex: string): string {
  return HEX_RE.test(hex) ? hex : "#d9a441";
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
) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const l = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle =
      "rgba(" + l + "," + l + "," + l + "," + (Math.random() * alpha).toFixed(3) + ")";
    ctx.fillRect(x, y, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

function plaqueTexture(label: string, accent: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(320, 64);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 320, 64);
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 314, 58);
  ctx.fillStyle = "#171208";
  ctx.font = "700 30px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label.toUpperCase().slice(0, 22), 160, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function motherlandWallpaperTexture(day: boolean): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = day ? "#d9a9a6" : "#704752";
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = day ? "rgba(255,244,232,0.46)" : "rgba(255,221,213,0.20)";
  for (let y = 18; y < 512; y += 42) {
    for (let x = 18; x < 512; x += 42) {
      ctx.beginPath();
      ctx.arc(x + ((y / 42) % 2) * 12, y, 2 + ((x + y) % 4), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = day ? "rgba(63,35,45,0.38)" : "rgba(27,10,18,0.42)";
  for (let i = 0; i < 90; i++) {
    const x = (i * 83) % 512;
    const y = (i * 137) % 512;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(((i % 7) - 3) * 0.16);
    ctx.fillRect(-2, -7, 4 + (i % 3), 14 + (i % 5));
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.4, 1.4);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function radarStoreBrickTexture(day: boolean): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = day ? "#8d6248" : "#3a2417";
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = day ? "rgba(244,220,193,0.35)" : "rgba(12,7,4,0.55)";
  ctx.lineWidth = 6;
  for (let y = 0; y < 512; y += 52) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
    const offset = (y / 52) % 2 ? -38 : 0;
    for (let x = offset; x < 512; x += 76) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 52);
      ctx.stroke();
    }
  }
  ctx.fillStyle = day ? "rgba(255,229,192,0.10)" : "rgba(255,174,93,0.08)";
  for (let i = 0; i < 220; i++) {
    ctx.fillRect((i * 53) % 512, (i * 97) % 512, 1 + (i % 3), 1 + (i % 2));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.2, 1.3);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function roomSignTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(900, 220);
  ctx.fillStyle = "#f5e7c8";
  ctx.fillRect(0, 0, 900, 220);
  ctx.strokeStyle = "#9b5a28";
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 884, 204);
  ctx.fillStyle = "#9b4d20";
  ctx.font = "800 82px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(title, 450, 112);
  ctx.fillStyle = "#3a2417";
  ctx.font = "600 28px system-ui, sans-serif";
  ctx.fillText(subtitle, 450, 166);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function RegistryRoomStage({ roomId }: { roomId: RoomId }) {
  const room: EnvironmentRoom = ROOMS[roomId];
  return (
    <ErrorBoundary
      fallback={
        <section
          aria-label={room.title}
          className="fixed inset-0 grid place-items-center bg-[#0e0c09] p-6 text-amber-50"
          data-testid={"registry-room-fallback-" + roomId}
        >
          <div className="max-w-md rounded-2xl border border-amber-500/25 bg-[#141109] p-6 text-center">
            <h1 className="font-display text-xl font-semibold">{room.title}</h1>
            <p className="mt-2 text-sm text-amber-100/75">{room.description}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {room.destinations
                .filter((d) => d.status !== "pending")
                .map((d) =>
                  d.kind === "external" && d.externalUrl ? (
                    <a
                      key={d.id}
                      href={d.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-10 items-center rounded-full border border-amber-400/40 bg-amber-500/15 px-4 text-xs font-semibold text-amber-100 hover:bg-amber-500/25"
                    >
                      {d.label}
                    </a>
                  ) : d.to ? (
                    <a
                      key={d.id}
                      href={d.to}
                      className="inline-flex min-h-10 items-center rounded-full border border-amber-400/40 bg-amber-500/15 px-4 text-xs font-semibold text-amber-100 hover:bg-amber-500/25"
                    >
                      {d.label}
                    </a>
                  ) : null,
                )}
            </div>
          </div>
        </section>
      }
    >
      <RegistryRoomGL room={room} />
    </ErrorBoundary>
  );
}

function RegistryRoomGL({ room }: { room: EnvironmentRoom }) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sharedWorld = useSharedWorldRenderer();
  const world = useWorldController();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);
  const { theme } = useTheme();
  const themeRef = useRef(theme);
  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const day = room.lighting.followsDeviceTheme && themeRef.current === "light";
    const isMotherland = room.id === "motherland";
    const isRadarStore = room.id === "radarstore";
    const accent = safeAccent(room.lighting.accentHex || room.accentHex);
    const accentColor = new THREE.Color(accent);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const bgColor = isRadarStore
      ? new THREE.Color(day ? 0x9b765c : 0x1a0f09)
      : isMotherland
        ? day
          ? new THREE.Color(0xc8d0c4)
          : new THREE.Color(0x0b1512)
        : day
          ? new THREE.Color(0xb9b2a6)
          : new THREE.Color(0x0a0908);
    scene.background = bgColor;

    const camera = new THREE.PerspectiveCamera(56, width / height, 0.1, 80);
    camera.rotation.order = "YXZ";

    const renderer = sharedWorld.renderer as THREE.WebGLRenderer;
    if (!renderer) return;
    sharedWorld.attachCanvas(container);
    configureSharedRenderer(renderer, room.id);
    renderer.toneMappingExposure = day ? 1.0 : 1.12;
    renderer.setSize(width, height);

    if (room.lighting.atmosphere > 0.05) {
      scene.fog = new THREE.Fog(bgColor, 9, Math.max(12, 30 - room.lighting.atmosphere * 14));
    }

    // ---- Authored PBR shell surfaces (albedo + normal + roughness) ----
    // The room palette is preserved by tinting the authored maps, so the
    // store stays warm brick, Motherland stays blush plaster and the other
    // rooms keep their dark editorial plaster.
    const wallSurface = createPbrSurface(
      isRadarStore ? "brick" : "plaster",
      {
        color: isRadarStore
          ? day
            ? 0xc18b5c
            : 0x70472b
          : isMotherland
            ? day
              ? 0xe7ede2
              : 0x8ea99b
            : 0xffffff,
        repeat: [4, 2],
        normalScale: 0.8,
      },
      renderer.capabilities.getMaxAnisotropy(),
    );
    const floorSurface = createPbrSurface(
      isRadarStore ? "parquet" : isMotherland ? "terrazzo" : "parquet",
      {
        color: isRadarStore
          ? day
            ? 0x9c6b43
            : 0x4d2918
          : isMotherland
            ? day
              ? 0xb88d7f
              : 0x5d3830
            : 0xffffff,
        repeat: [7, 8],
        normalScale: 0.7,
      },
      renderer.capabilities.getMaxAnisotropy(),
    );
    const wallMat = wallSurface.material;
    const floorMat = floorSurface.material;
    const loadedTextures: THREE.Texture[] = [];
    const extraSurfaces: PbrSurfaceHandle[] = [];

    // ---- HDRI image-based lighting ----
    const env = applyRoomEnvironment(
      scene,
      renderer,
      day ? "studio_day" : "studio_night",
      isRadarStore ? 0.55 : 0.7,
    );

    // Room artwork streams through the same bounded priority queue the hallway
    // uses: at most 4 requests in flight, nearest exhibits first, the rest
    // behind the visible scene. Previously every wall mark fired at once.
    const texQueue = createRoomTextureQueue();
    const texLoader = new THREE.TextureLoader();
    // The visitor's resting eye position, which the entry glide settles at.
    const EYE_X = 0;
    const EYE_Z = 3.35;
    const distanceToEye = (x: number, z: number) => Math.hypot(x - EYE_X, z - EYE_Z);

    // ---- Materials ----
    const trimMat = new THREE.MeshStandardMaterial({
      color: isRadarStore
        ? day
          ? 0x523522
          : 0x21140d
        : isMotherland
          ? day
            ? 0x5b514b
            : 0x2c2224
          : day
            ? 0x4a443c
            : 0x241f19,
      roughness: isMotherland ? 0.52 : isRadarStore ? 0.64 : 0.7,
      metalness: isMotherland ? 0.18 : isRadarStore ? 0.08 : 0,
    });
    const jambMat = new THREE.MeshStandardMaterial({
      color: isRadarStore ? 0x9b5a28 : isMotherland ? 0x8d6a78 : 0x8a5a22,
      roughness: isMotherland ? 0.42 : isRadarStore ? 0.38 : 0.6,
      metalness: isMotherland ? 0.28 : isRadarStore ? 0.44 : 0,
      emissive: isMotherland ? 0x4f3044 : isRadarStore ? 0x3a1d0b : 0x5c3a10,
      emissiveIntensity: isMotherland ? 0.22 : isRadarStore ? 0.18 : 0.35,
    });

    // ---- Room shell (12 wide x 3.4 high x 14 deep, door wall at z=7) ----
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(12, 3.4), wallMat);
    backWall.position.set(0, 1.7, -7);
    scene.add(backWall);

    const frontLeft = new THREE.Mesh(new THREE.BoxGeometry(5.15, 3.4, 0.3), wallMat);
    frontLeft.position.set(-3.425, 1.7, 7);
    scene.add(frontLeft);

    const frontRight = new THREE.Mesh(new THREE.BoxGeometry(5.15, 3.4, 0.3), wallMat);
    frontRight.position.set(3.425, 1.7, 7);
    scene.add(frontRight);

    const frontTop = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.0, 0.3), wallMat);
    frontTop.position.set(0, 2.9, 7);
    scene.add(frontTop);

    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.4), wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-6, 1.7, 0);
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.4), wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(6, 1.7, 0);
    scene.add(rightWall);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 14), floorMat);
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 14),
      new THREE.MeshStandardMaterial({ color: day ? 0x6b655b : 0x0a0806, roughness: 1 }),
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 3.4;
    scene.add(ceiling);

    // Small construction details make the room read as a built interior rather
    // than four floating planes: a continuous skirting line, ceiling cove and
    // a restrained inset floor field. MOTHERLand gets a softer pavilion datum
    // in muted plum, sage and terracotta instead of a generic black-box room.
    const architecturalMat = new THREE.MeshStandardMaterial({
      color: isMotherland ? 0x8d6a78 : day ? 0x9a8b78 : 0x5f4939,
      roughness: 0.38,
      metalness: 0.42,
      emissive: isMotherland ? 0x2b1728 : 0x120d09,
      emissiveIntensity: isMotherland ? 0.18 : 0.08,
    });
    const skirting = new THREE.Mesh(new THREE.BoxGeometry(11.94, 0.13, 0.08), architecturalMat);
    skirting.position.set(0, 0.08, -6.92);
    scene.add(skirting);
    const leftSkirting = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.13, 13.84), architecturalMat);
    leftSkirting.position.set(-5.92, 0.08, 0);
    scene.add(leftSkirting);
    const rightSkirting = leftSkirting.clone();
    rightSkirting.position.x = 5.92;
    scene.add(rightSkirting);
    const cove = new THREE.Mesh(new THREE.BoxGeometry(11.94, 0.06, 0.12), architecturalMat);
    cove.position.set(0, 3.34, -6.92);
    scene.add(cove);
    const floorInset = new THREE.Mesh(
      new THREE.PlaneGeometry(isMotherland ? 9.2 : 10.4, isMotherland ? 7.2 : 10.8),
      new THREE.MeshStandardMaterial({
        color: isMotherland ? (day ? 0x6e4d4b : 0x2d1a1d) : day ? 0x62584f : 0x17100d,
        roughness: 0.88,
        metalness: 0.04,
      }),
    );
    floorInset.rotation.x = -Math.PI / 2;
    floorInset.position.set(0, 0.012, -0.3);
    scene.add(floorInset);

    if (isMotherland) {
      const wallpaper = motherlandWallpaperTexture(day);
      loadedTextures.push(wallpaper);
      const featureWall = new THREE.Mesh(
        new THREE.PlaneGeometry(10.9, 3.18),
        new THREE.MeshStandardMaterial({
          map: wallpaper,
          color: 0xffffff,
          roughness: 0.92,
          metalness: 0.02,
        }),
      );
      featureWall.position.set(0, 1.78, -6.84);
      scene.add(featureWall);

      const blushMat = new THREE.MeshStandardMaterial({
        color: day ? 0xe0a7a7 : 0x9a5f72,
        roughness: 0.55,
        metalness: 0.08,
      });
      const creamMat = new THREE.MeshStandardMaterial({
        color: day ? 0xf4e8dc : 0xcdb3aa,
        roughness: 0.62,
        metalness: 0.04,
      });
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xc3954d,
        roughness: 0.25,
        metalness: 0.9,
        emissive: 0x2e190a,
        emissiveIntensity: 0.12,
      });
      const warmGlowMat = new THREE.MeshStandardMaterial({
        color: 0xffc9a8,
        emissive: 0xff8d6f,
        emissiveIntensity: 0.72,
        roughness: 0.3,
      });

      // Back-wall vanity with a framed mirror and shelf display.
      const vanity = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.72, 0.62), creamMat);
      vanity.position.set(0, 0.78, -6.24);
      scene.add(vanity);
      const vanityTop = new THREE.Mesh(new THREE.BoxGeometry(5.42, 0.09, 0.72), goldMat);
      vanityTop.position.set(0, 1.17, -6.24);
      scene.add(vanityTop);
      const mirrorBack = new THREE.Mesh(new THREE.BoxGeometry(3.18, 1.66, 0.1), goldMat);
      mirrorBack.position.set(0, 2.18, -6.28);
      scene.add(mirrorBack);
      const mirror = new THREE.Mesh(
        new THREE.PlaneGeometry(2.92, 1.4),
        new THREE.MeshStandardMaterial({
          color: 0x927c79,
          roughness: 0.16,
          metalness: 0.62,
          emissive: 0x3b252c,
          emissiveIntensity: 0.18,
        }),
      );
      mirror.position.set(0, 2.18, -6.21);
      scene.add(mirror);
      const bulbGeometry = new THREE.SphereGeometry(0.075, 12, 8);
      for (let i = -3; i <= 3; i++) {
        const bulb = new THREE.Mesh(bulbGeometry, warmGlowMat);
        bulb.position.set(i * 0.39, 2.92, -6.15);
        scene.add(bulb);
        if (Math.abs(i) < 3) {
          const sideBulb = new THREE.Mesh(bulbGeometry, warmGlowMat);
          sideBulb.position.set(i < 0 ? -1.56 : 1.56, 2.18 + i * 0.26, -6.15);
          scene.add(sideBulb);
        }
      }

      const shelf = (y: number) => {
        const shelfMesh = new THREE.Mesh(new THREE.BoxGeometry(5.72, 0.1, 0.3), creamMat);
        shelfMesh.position.set(0, y, -6.42);
        scene.add(shelfMesh);
        const shelfLight = new THREE.Mesh(new THREE.BoxGeometry(5.35, 0.035, 0.06), warmGlowMat);
        shelfLight.position.set(0, y - 0.07, -6.22);
        scene.add(shelfLight);
      };
      shelf(3.06);
      shelf(3.42);

      // Upholstered bench and two softly rounded lounge chairs.
      const bench = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.3, 0.72), blushMat);
      bench.position.set(0, 0.56, -4.95);
      scene.add(bench);
      for (const x of [-1.15, 1.15]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.58, 10), goldMat);
        leg.position.set(x, 0.27, -4.95);
        scene.add(leg);
      }
      const chairGeometry = new THREE.SphereGeometry(0.95, 20, 14);
      for (const x of [-3.7, 3.7]) {
        const chairGroup = new THREE.Group();
        chairGroup.position.set(x, 0, -2.7);
        const seat = new THREE.Mesh(chairGeometry, blushMat);
        seat.scale.set(1.05, 0.48, 0.9);
        seat.position.y = 0.72;
        chairGroup.add(seat);
        const back = new THREE.Mesh(chairGeometry, blushMat);
        back.scale.set(1.0, 1.12, 0.34);
        back.position.set(0, 1.35, -0.35);
        chairGroup.add(back);
        const chairLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.7, 10), goldMat);
        chairLeg.position.set(0, 0.35, 0);
        chairGroup.add(chairLeg);
        scene.add(chairGroup);
      }

      const tableTop = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 1.18), creamMat);
      tableTop.position.set(0, 0.76, -1.25);
      scene.add(tableTop);
      for (const x of [-0.78, 0.78]) {
        const tableLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.72, 10), goldMat);
        tableLeg.position.set(x, 0.38, -1.25);
        scene.add(tableLeg);
      }

      // A small plant keeps the feminine salon connected to MOTHERLand's
      // existing green identity without turning the room into a jungle.
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.58, 18), blushMat);
      pot.position.set(-4.55, 0.31, -5.82);
      scene.add(pot);
      const leafMat = new THREE.MeshStandardMaterial({
        color: 0x3b8b68,
        roughness: 0.72,
        metalness: 0.02,
      });
      for (const [x, y, z, sx, sy] of [
        [-4.7, 1.0, -5.82, 0.22, 0.72],
        [-4.35, 1.15, -5.75, 0.26, 0.84],
        [-4.85, 1.35, -5.8, 0.2, 0.9],
      ] as const) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), leafMat);
        leaf.scale.set(sx, sy, 0.12);
        leaf.position.set(x, y, z);
        scene.add(leaf);
      }

      const vanityLight = new THREE.PointLight(0xffa681, day ? 2.8 : 4.4, 8, 2);
      vanityLight.position.set(0, 2.15, -5.55);
      scene.add(vanityLight);
      const shelfLight = new THREE.PointLight(0xffc0a0, day ? 1.4 : 2.4, 6, 2);
      shelfLight.position.set(0, 3.08, -5.55);
      scene.add(shelfLight);
    }

    if (isRadarStore) {
      const brickSurface = createPbrSurface(
        "brick",
        {
          color: day ? 0xd9a273 : 0x8a5a3a,
          repeat: [5, 2],
          normalScale: 1,
          roughness: 0.93,
          metalness: 0.03,
        },
        renderer.capabilities.getMaxAnisotropy(),
      );
      extraSurfaces.push(brickSurface);
      const brickFeature = new THREE.Mesh(
        new THREE.PlaneGeometry(11.4, 3.18),
        brickSurface.material,
      );
      brickFeature.position.set(0, 1.78, -6.84);
      scene.add(brickFeature);

      const woodMat = new THREE.MeshStandardMaterial({
        color: day ? 0x9a6038 : 0x553019,
        roughness: 0.76,
        metalness: 0.08,
      });
      const darkWoodMat = new THREE.MeshStandardMaterial({
        color: day ? 0x4b2a17 : 0x1d1009,
        roughness: 0.68,
        metalness: 0.12,
      });
      const recordColors = [0x8f3d2b, 0x31567b, 0x8b6a32, 0x46384d, 0x9b5c35, 0x293c35];
      const recordMats = recordColors.map(
        (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.04 }),
      );

      // Deep timber display racks with individually varied sleeve spines.
      for (const x of [-4.35, -1.45, 1.45, 4.35]) {
        const rack = new THREE.Group();
        rack.position.set(x, 0, -6.12);
        const width = 2.55;
        const uprights = new THREE.Mesh(new THREE.BoxGeometry(width, 2.5, 0.18), darkWoodMat);
        uprights.position.y = 1.25;
        rack.add(uprights);
        for (const y of [0.28, 1.02, 1.76, 2.5]) {
          const shelf = new THREE.Mesh(new THREE.BoxGeometry(width + 0.16, 0.12, 0.55), woodMat);
          shelf.position.set(0, y, 0.02);
          rack.add(shelf);
          for (let i = -8; i <= 8; i++) {
            const record = new THREE.Mesh(
              new THREE.BoxGeometry(0.095, 0.57, 0.05),
              recordMats[(Math.abs(i) + Math.round(y * 10)) % recordMats.length],
            );
            record.position.set(i * 0.07, y + 0.34, -0.23);
            record.rotation.z = ((i % 3) - 1) * 0.025;
            rack.add(record);
          }
        }
        scene.add(rack);
      }

      const signTexture = roomSignTexture("VINYL ECSTATIC", "RADARSTORE · NOW PLAYING");
      loadedTextures.push(signTexture);
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(4.7, 1.15),
        new THREE.MeshBasicMaterial({ map: signTexture }),
      );
      sign.position.set(0, 3.0, -6.58);
      scene.add(sign);

      const posterLabels = ["SOUNDGARDEN", "STONE PILOTS", "NOW PLAYING", "INDIE ROCK"];
      posterLabels.forEach((label, index) => {
        const posterTexture = roomSignTexture(label, "RADARSTORE ARCHIVE");
        loadedTextures.push(posterTexture);
        const poster = new THREE.Mesh(
          new THREE.PlaneGeometry(0.85, 1.12),
          new THREE.MeshBasicMaterial({ map: posterTexture }),
        );
        poster.position.set(-5.25 + (index % 2) * 1.25, 2.15 - Math.floor(index / 2) * 1.12, -6.55);
        scene.add(poster);
      });

      // Checkout/listening counter in front of the main record wall.
      const counter = new THREE.Mesh(new THREE.BoxGeometry(3.15, 0.88, 0.8), woodMat);
      counter.position.set(0, 0.62, -4.55);
      scene.add(counter);
      const counterTop = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.1, 0.9), architecturalMat);
      counterTop.position.set(0, 1.08, -4.55);
      scene.add(counterTop);
      const turntable = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.12, 0.62), darkWoodMat);
      turntable.position.set(0.55, 1.2, -4.55);
      scene.add(turntable);

      // Three warm hanging bulbs echo the reference image and add depth cues.
      for (const x of [-3.5, 0, 3.5]) {
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.35, 8), darkWoodMat);
        cord.position.set(x, 2.72, -2.2);
        scene.add(cord);
        const bulb = new THREE.Mesh(
          new THREE.SphereGeometry(0.13, 16, 10),
          new THREE.MeshStandardMaterial({
            color: 0xffc17f,
            emissive: 0xff8c48,
            emissiveIntensity: 1.15,
            roughness: 0.25,
          }),
        );
        bulb.position.set(x, 2.02, -2.2);
        scene.add(bulb);
        const light = new THREE.PointLight(0xffa15c, day ? 2.1 : 4.2, 5, 2);
        light.position.set(x, 1.98, -2.2);
        scene.add(light);
      }

      const storeWarmth = new THREE.PointLight(0xff8b45, day ? 1.5 : 3.2, 12, 2);
      storeWarmth.position.set(0, 2.4, -5.2);
      scene.add(storeWarmth);
    }

    // ---- Lighting, driven by the room's declared preset ----
    const L = room.lighting;
    scene.add(new THREE.AmbientLight(0xfff2dd, 0.35 + L.ambient * (day ? 2.4 : 1.2)));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.4 + L.key * (day ? 2.2 : 1.5));
    keyLight.position.set(3, 6, 4);
    scene.add(keyLight);
    const accentLight = new THREE.PointLight(accentColor, 12, 15, 2);
    accentLight.position.set(0, 2.8, -5);
    scene.add(accentLight);

    // ---- Hotspot exhibits, placed at their registered room-space positions ----
    interface Exhibit {
      glowMats: THREE.MeshStandardMaterial[];
      pickables: THREE.Mesh[];
      hoverables: THREE.Mesh[];
      index: number;
      baseY: number;
      artifact: THREE.Mesh | null;
    }
    const exhibits: Exhibit[] = [];
    const pickables: THREE.Mesh[] = [];
    const hoverables: THREE.Mesh[] = [];

    const clampZ = (z: number) => Math.max(-6.4, Math.min(5, z));
    const clampX = (x: number) => Math.max(-5.4, Math.min(5.4, x));

    // Every billboard in a room shows the same brand mark, so collect the faces
    // and fetch that one image once instead of once per hotspot.
    const billboardFaces: THREE.MeshStandardMaterial[] = [];
    let nearestBillboardX = 0;
    let nearestBillboardDist = Infinity;

    room.hotspots.forEach((hs, index) => {
      const dest: Destination | undefined = hs.destinationId
        ? room.destinations.find((d) => d.id === hs.destinationId)
        : undefined;

      if (hs.position.y >= 2.5) {
        // Wall-mounted exhibit: the architectural billboard.
        const group = new THREE.Group();
        const frame = new THREE.Mesh(new THREE.BoxGeometry(3.5, 1.85, 0.1), trimMat);
        const faceMat = new THREE.MeshStandardMaterial({
          color: day ? 0xd8d2c6 : 0x14100c,
          roughness: 0.35,
          metalness: 0.2,
          emissive: accentColor,
          emissiveIntensity: 0.08,
        });
        const face = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 1.65), faceMat);
        face.position.z = 0.06;
        group.add(frame, face);
        const edgeMat = new THREE.MeshStandardMaterial({
          color: accentColor,
          emissive: accentColor,
          emissiveIntensity: 0.7,
          roughness: 0.4,
        });
        const edgeTop = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.05, 0.12), edgeMat);
        edgeTop.position.set(0, 0.95, 0);
        const edgeBottom = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.05, 0.12), edgeMat);
        edgeBottom.position.set(0, -0.95, 0);
        group.add(edgeTop, edgeBottom);

        const plaque = new THREE.Mesh(
          new THREE.PlaneGeometry(1.4, 0.2),
          new THREE.MeshBasicMaterial({ map: plaqueTexture(hs.label, accent) }),
        );
        plaque.position.set(0, -1.12, 0.02);
        group.add(plaque);

        group.position.set(clampX(hs.position.x), 2.35, -6.9);
        scene.add(group);

        // Brand mark on the billboard face, when the registry supplies one.
        // The load itself is queued once, after every hotspot is placed.
        const logoRef = room.assets.logos?.[0];
        if (logoRef) {
          billboardFaces.push(faceMat);
          const d = distanceToEye(clampX(hs.position.x), -6.9);
          if (d < nearestBillboardDist) {
            nearestBillboardDist = d;
            nearestBillboardX = clampX(hs.position.x);
          }
        }

        const exhibit: Exhibit = {
          glowMats: [faceMat, edgeMat],
          pickables: [],
          hoverables: [face, edgeTop, edgeBottom],
          index,
          baseY: 2.35,
          artifact: null,
        };
        exhibits.push(exhibit);
        hoverables.push(face, edgeTop, edgeBottom);
        return;
      }

      // Standing exhibit: pedestal, glowing artifact, painted plaque.
      const group = new THREE.Group();
      const px = clampX(hs.position.x);
      const pz = clampZ(hs.position.z);

      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.92, 20), trimMat);
      plinth.position.y = 0.46;
      group.add(plinth);

      const artifactMat = new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 0.9,
        roughness: 0.3,
        metalness: 0.25,
      });
      const artifact = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 1), artifactMat);
      const baseY = Math.max(1.15, Math.min(2.2, hs.position.y));
      artifact.position.y = baseY;
      group.add(artifact);

      const ringMat = new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: 0.35,
        roughness: 0.5,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.015, 10, 40), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = baseY;
      group.add(ring);

      const glowDisc = new THREE.Mesh(
        new THREE.PlaneGeometry(1.5, 1.1),
        new THREE.MeshBasicMaterial({
          color: accentColor,
          transparent: true,
          opacity: 0.13,
          depthWrite: false,
        }),
      );
      glowDisc.rotation.x = -Math.PI / 2;
      glowDisc.position.y = 0.02;
      group.add(glowDisc);

      const plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(1.15, 0.2),
        new THREE.MeshBasicMaterial({ map: plaqueTexture(hs.label, accent) }),
      );
      plaque.position.set(0, baseY + 0.55, 0);
      group.add(plaque);

      group.position.set(px, 0, pz);
      scene.add(group);

      const exhibit: Exhibit = {
        glowMats: [artifactMat, ringMat],
        pickables: [],
        hoverables: [artifact, plinth],
        index,
        baseY,
        artifact,
      };
      // Hover highlighting and activation have separate eligibility rules:
      // every exhibit can be highlighted, while only live selectable routes
      // enter the click raycast list below.
      artifact.userData.hsIndex = index;
      plinth.userData.hsIndex = index;
      if (dest && hs.interaction === "select" && dest.status !== "pending") {
        exhibit.pickables.push(artifact, plinth);
        pickables.push(artifact, plinth);
      }
      hoverables.push(artifact, plinth);
      exhibits.push(exhibit);
    });

    // One queued fetch for the room's brand mark, applied to every billboard.
    // Priority keyed on the nearest billboard, so the wall the visitor opens on
    // completes first and the rest streams in behind the visible scene.
    const brandLogoRef = room.assets.logos?.[0];
    if (brandLogoRef && billboardFaces.length > 0) {
      texQueue.enqueue({
        key: `room-brand-logo-${brandLogoRef.src}`,
        distance: nearestBillboardDist === Infinity ? 0 : nearestBillboardDist,
        start: (done) => {
          texLoader.load(
            brandLogoRef.src,
            (tex) => {
              tex.colorSpace = THREE.SRGBColorSpace;
              for (const mat of billboardFaces) {
                mat.map = tex;
                mat.color.set(day ? 0xffffff : 0xe8e2d6);
                mat.emissiveIntensity = 0;
                mat.needsUpdate = true;
              }
              loadedTextures.push(tex);
              done();
            },
            undefined,
            () => done(),
          );
        },
      });
      void nearestBillboardX;
    }

    // ---- Entry glide: door opens, you walk in, it shuts behind you ----
    // A returning visitor with a saved controller camera re-enters at the pose
    // they left, so the room does not replay the arrival beat over them.
    const savedCamera = world.getState().cameras[room.id] ?? null;
    const ENTRY_MS = savedCamera || reducedMotion ? 0 : 2600;
    const REST_Z = 3.35;
    const START_Z = 10.5;
    const DOOR_OPEN = -1.35;
    let entryT = ENTRY_MS === 0 ? 1 : 0;
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-0.83, 0, 7);
    scene.add(doorPivot);
    const doorLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.66, 2.4, 0.09), trimMat);
    doorLeaf.position.set(0.83, 1.2, 0);
    doorPivot.add(doorLeaf);
    if (entryT >= 1) {
      if (savedCamera) {
        camera.position.set(savedCamera.position.x, savedCamera.position.y, savedCamera.position.z);
        camera.fov = savedCamera.fov;
        camera.updateProjectionMatrix();
      } else {
        camera.position.set(0, 1.62, REST_Z);
      }
      doorPivot.rotation.y = 0;
    } else {
      camera.position.set(0, 1.62, START_Z);
      doorPivot.rotation.y = DOOR_OPEN;
    }
    let entryDone = entryT >= 1;

    let yaw = savedCamera?.yaw ?? 0;
    let pitch = savedCamera?.pitch ?? 0;
    let targetYaw = yaw;
    let targetPitch = pitch;
    let dragging = false;
    let downX = 0;
    let downY = 0;
    let moved = 0;
    let lastX = 0;
    let lastY = 0;
    let disposed = false;
    let hoveredIndex = -1;
    const start = performance.now();
    const clock = new THREE.Clock();

    const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    function pick(clientX: number, clientY: number): number | null {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(pickables, false);
      return hits.length ? ((hits[0].object.userData.hsIndex as number) ?? null) : null;
    }

    function activate(hsIndex: number) {
      const hs = room.hotspots[hsIndex];
      if (!hs || !hs.destinationId) return;
      const dest = room.destinations.find((d) => d.id === hs.destinationId);
      if (!dest || dest.status === "pending") return;
      if (dest.kind === "external" && dest.externalUrl) {
        window.open(dest.externalUrl, "_blank", "noopener,noreferrer");
        return;
      }
      if (dest.to) void navigateRef.current({ to: dest.to });
    }

    const applyHover = (hsIndex: number | null) => {
      const next = hsIndex ?? -1;
      if (next === hoveredIndex) return;
      if (hoveredIndex >= 0 && exhibits[hoveredIndex]) {
        const ex = exhibits[hoveredIndex];
        ex.glowMats.forEach((m) => (m.emissiveIntensity = m.userData.baseGlow ?? 0.6));
      }
      hoveredIndex = next;
      if (hoveredIndex >= 0 && exhibits[hoveredIndex]) {
        const ex = exhibits[hoveredIndex];
        ex.glowMats.forEach((m) => {
          if (m.userData.baseGlow === undefined) m.userData.baseGlow = m.emissiveIntensity;
          m.emissiveIntensity = 1.5;
        });
      }
      renderer.domElement.style.cursor =
        hoveredIndex >= 0 && exhibits[hoveredIndex]?.pickables.length ? "pointer" : "";
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = 0;
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        moved += Math.abs(dx) + Math.abs(dy);
        lastX = e.clientX;
        lastY = e.clientY;
        targetYaw = Math.max(-1.05, Math.min(1.05, targetYaw - dx * 0.0026));
        targetPitch = Math.max(-0.3, Math.min(0.45, targetPitch + dy * 0.002));
      } else if (entryDone) {
        const rect = renderer.domElement.getBoundingClientRect();
        ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObjects(hoverables, false);
        applyHover(hits.length ? ((hits[0].object.userData.hsIndex as number) ?? null) : null);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      const stationary =
        Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) < 8 && moved < 12;
      if (entryDone && stationary) {
        const hsIndex = pick(e.clientX, e.clientY);
        if (hsIndex !== null) activate(hsIndex);
      }
    };

    const onResize = () => {
      if (disposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };

    // Escape always returns to the room's declared `returnTo`. A visitor is
    // never trapped in a registry room, and the destination comes from the
    // registry rather than a hardcoded route.
    const returnRoute = ROOMS[room.returnTo]?.route;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const target = e.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      )
        return;
      if (!returnRoute || returnRoute === room.route) return;
      e.preventDefault();
      void navigateRef.current({ to: returnRoute });
    };

    const domEl = renderer.domElement;
    domEl.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    domEl.addEventListener("webglcontextlost", onContextLost);

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.08, Math.max(0.001, clock.getDelta()));

      if (!entryDone) {
        entryT = Math.min(1, (now - start) / ENTRY_MS);
        const eased = easeInOut(entryT);
        camera.position.z = lerp(START_Z, REST_Z, eased);
        const shutT = clamp01((entryT - 0.42) / 0.58);
        doorPivot.rotation.y = DOOR_OPEN * (1 - shutT);
        if (entryT >= 1) entryDone = true;
      }

      const k = 1 - Math.exp(-7.5 * dt);
      yaw += (targetYaw - yaw) * k;
      pitch += (targetPitch - pitch) * k;
      camera.rotation.set(pitch, yaw, 0);

      if (!reducedMotion) {
        const t = (now - start) / 1000;
        for (const ex of exhibits) {
          if (ex.artifact) {
            ex.artifact.position.y = ex.baseY + Math.sin(t * 1.4 + ex.index * 1.3) * 0.05;
            ex.artifact.rotation.y += dt * 0.5;
          }
        }
      }

      renderer.render(scene, camera);
    };
    const unregisterFrameLoop = sharedWorld.registerFrameLoop(tick);

    return () => {
      disposed = true;
      unregisterFrameLoop();
      // Stop the pool: queued loads never start, in-flight ones are ignored.
      texQueue.cancel();
      if (entryDone) {
        world.setCamera(room.id, {
          yaw,
          pitch,
          position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
          fov: camera.fov,
        });
      }
      domEl.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      domEl.removeEventListener("webglcontextlost", onContextLost);
      const seen = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (!seen.has(obj.geometry)) {
            seen.add(obj.geometry);
            obj.geometry.dispose();
          }
          const m = obj.material;
          if (Array.isArray(m)) m.forEach((x) => mats.add(x));
          else if (m) mats.add(m);
        }
      });
      mats.forEach((m) => m.dispose());
      wallSurface.dispose();
      floorSurface.dispose();
      extraSurfaces.forEach((s) => s.dispose());
      env.dispose();
      for (const tex of loadedTextures) tex.dispose();
      sharedWorld.detachCanvas(container);
    };
  }, [room, sharedWorld, world]);

  return (
    <section
      aria-label={room.title}
      className="fixed inset-0 overflow-hidden bg-[#0a0908] select-none"
      data-testid={"registry-room-stage-" + room.id}
      data-reduced-motion={reducedMotion ? "true" : "false"}
    >
      <div
        ref={mountRef}
        className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        data-testid="registry-room-canvas"
      />

      {/* Screen-reader access to the room's declared elements */}
      <nav className="sr-only" aria-label={room.title + " elements"}>
        {room.hotspots.map((hs) => {
          const dest = hs.destinationId
            ? room.destinations.find((d) => d.id === hs.destinationId)
            : undefined;
          if (!dest || dest.status === "pending") return null;
          return dest.kind === "external" && dest.externalUrl ? (
            <a key={hs.id} href={dest.externalUrl} target="_blank" rel="noopener noreferrer">
              {hs.ariaLabel}
            </a>
          ) : dest.to ? (
            <a key={hs.id} href={dest.to}>
              {hs.ariaLabel}
            </a>
          ) : null;
        })}
      </nav>
    </section>
  );
}
