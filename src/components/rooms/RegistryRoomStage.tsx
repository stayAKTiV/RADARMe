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
    const accent = safeAccent(room.lighting.accentHex || room.accentHex);
    const accentColor = new THREE.Color(accent);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const bgColor = isMotherland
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

    // ---- Procedural shell textures ----
    const [wallCanvas, wallCtx] = makeCanvas(256, 256);
    wallCtx.fillStyle = isMotherland ? (day ? "#d9dfd4" : "#15231e") : day ? "#8f887c" : "#1b1611";
    wallCtx.fillRect(0, 0, 256, 256);
    speckle(wallCtx, 256, 256, 900, day ? 0.04 : 0.05);
    const wallTex = new THREE.CanvasTexture(wallCanvas);
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
    wallTex.repeat.set(4, 2);
    wallTex.colorSpace = THREE.SRGBColorSpace;

    const [floorCanvas, floorCtx] = makeCanvas(256, 256);
    floorCtx.fillStyle = isMotherland ? (day ? "#8e756d" : "#17110f") : day ? "#7a746a" : "#0b0908";
    floorCtx.fillRect(0, 0, 256, 256);
    speckle(floorCtx, 256, 256, 1400, day ? 0.05 : 0.07);
    const floorTex = new THREE.CanvasTexture(floorCanvas);
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(7, 8);
    floorTex.colorSpace = THREE.SRGBColorSpace;

    const loadedTextures: THREE.Texture[] = [wallTex, floorTex];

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
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      color: isMotherland ? (day ? 0xe7ede2 : 0x8ea99b) : 0xffffff,
      roughness: 0.95,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      color: isMotherland ? (day ? 0xb88d7f : 0x5d3830) : 0xffffff,
      roughness: 0.98,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: isMotherland ? (day ? 0x5b514b : 0x2c2224) : day ? 0x4a443c : 0x241f19,
      roughness: isMotherland ? 0.52 : 0.7,
      metalness: isMotherland ? 0.18 : 0,
    });
    const jambMat = new THREE.MeshStandardMaterial({
      color: isMotherland ? 0x8d6a78 : 0x8a5a22,
      roughness: isMotherland ? 0.42 : 0.6,
      metalness: isMotherland ? 0.28 : 0,
      emissive: isMotherland ? 0x4f3044 : 0x5c3a10,
      emissiveIntensity: isMotherland ? 0.22 : 0.35,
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
      const pavilionMat = new THREE.MeshStandardMaterial({
        color: day ? 0xd1b1b2 : 0x754b63,
        roughness: 0.46,
        metalness: 0.18,
        emissive: 0x301b2b,
        emissiveIntensity: day ? 0.06 : 0.22,
      });
      const pavilion = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.5, 0.08, 48), pavilionMat);
      pavilion.position.set(0, 0.06, -4.9);
      scene.add(pavilion);
      const pavilionRing = new THREE.Mesh(
        new THREE.TorusGeometry(2.35, 0.045, 12, 64),
        architecturalMat,
      );
      pavilionRing.rotation.x = Math.PI / 2;
      pavilionRing.position.set(0, 0.13, -4.9);
      scene.add(pavilionRing);
      const pavilionLight = new THREE.PointLight(0xdba7c0, day ? 2.2 : 3.8, 6, 2);
      pavilionLight.position.set(0, 1.6, -4.9);
      scene.add(pavilionLight);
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
      if (dest && hs.interaction === "select" && dest.status !== "pending") {
        artifact.userData.hsIndex = index;
        plinth.userData.hsIndex = index;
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
