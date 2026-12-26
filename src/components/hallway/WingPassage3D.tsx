import { useEffect, useRef } from "react";
import * as THREE from "three";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import type { BranchDoorDestination, StudioDoorway } from "@/config/hallwayRegistry";
import { getWingDoorLayout } from "@/lib/doorwayGeometry";
import { createArchitecturalDoorSignTexture } from "./hallwayTextures";
import { useSharedWorldRenderer } from "@/lib/world/SharedWorldRendererContext";
import { configureSharedRenderer } from "@/lib/world/rendererConfig";
import { createPbrSurface } from "@/lib/world/roomMaterials";
import {
  drawInstagramPost,
  fetchInstagramFeed,
  loadFeedImage,
  type InstagramPost,
} from "@/lib/instagramFeed";

interface WingPassage3DProps {
  wing: StudioDoorway;
  onEnterRoute: (route: string) => void;
  onClose: () => void;
}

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

const PASSAGE_BANNER_SOURCES = [
  "/media/framer-home/shutter-hero.webp",
  "/media/radar-assets/playlist-lagos-live.jpg",
] as const;

function createBannerFallbackTexture(label: string, accent: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(640, 320);
  const gradient = ctx.createLinearGradient(0, 0, 640, 320);
  gradient.addColorStop(0, "#17131a");
  gradient.addColorStop(0.55, "#392126");
  gradient.addColorStop(1, accent);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 640, 320);
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  for (let x = -320; x < 720; x += 54) ctx.fillRect(x, 0, 2, 320);
  ctx.fillStyle = "#fff7e7";
  ctx.font = "700 30px system-ui, sans-serif";
  ctx.fillText("LIVE ON RADAR", 34, 62);
  ctx.fillStyle = "rgba(255,247,231,0.76)";
  ctx.font = "500 24px system-ui, sans-serif";
  ctx.fillText(label, 34, 106);
  ctx.fillStyle = accent;
  ctx.fillRect(34, 250, 190, 5);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createBannerOverlayTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(640, 320);
  const top = ctx.createLinearGradient(0, 0, 0, 82);
  top.addColorStop(0, "rgba(5,7,12,0.78)");
  top.addColorStop(1, "rgba(5,7,12,0)");
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, 640, 82);
  ctx.fillStyle = "#ff5b57";
  ctx.beginPath();
  ctx.arc(28, 30, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = "700 22px system-ui, sans-serif";
  ctx.fillText("LIVE · RADAR SIGNAL", 48, 38);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Enclosed wing passageway, fully in the studio's 3D language.
 * You open the door, walk down a narrow enclosed corridor that still reads as
 * the same hallway, and reach registry-defined accent-lit doors. No web-styled panels.
 */
export function WingPassage3D({ wing, onEnterRoute, onClose }: WingPassage3DProps) {
  const doors = wing.branchDoors ?? [];
  return (
    <ErrorBoundary
      fallback={
        <section
          role="dialog"
          aria-modal="true"
          aria-label={wing.title + " — passageway"}
          className="fixed inset-0 z-20 grid place-items-center bg-[#080604] p-6 text-amber-50"
          data-testid="wing-passage-fallback"
        >
          <div className="max-w-md rounded-2xl border border-amber-500/25 bg-[#141109] p-6 text-center">
            <h1 className="font-display text-xl font-semibold">{wing.title}</h1>
            <p className="mt-2 text-sm text-amber-100/75">
              The passageway paused on this device. Its doors are still reachable directly.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {doors.map((door) =>
                door.externalUrl ? (
                  <a
                    key={door.id}
                    href={door.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-10 items-center rounded-full border border-amber-400/40 bg-amber-500/15 px-4 text-xs font-semibold text-amber-100 hover:bg-amber-500/25"
                  >
                    {door.label}
                  </a>
                ) : (
                  <button
                    key={door.id}
                    type="button"
                    onClick={() => door.to && onEnterRoute(door.to)}
                    className="inline-flex min-h-10 items-center rounded-full border border-amber-400/40 bg-amber-500/15 px-4 text-xs font-semibold text-amber-100 hover:bg-amber-500/25"
                  >
                    {door.label}
                  </button>
                ),
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 inline-flex min-h-9 items-center rounded-full border border-white/20 px-4 font-mono text-[11px] uppercase tracking-[0.14em] text-white/85"
            >
              Return to Main Hallway
            </button>
          </div>
        </section>
      }
    >
      <WingPassageGL wing={wing} onEnterRoute={onEnterRoute} onClose={onClose} />
    </ErrorBoundary>
  );
}

function WingPassageGL({
  wing,
  onEnterRoute,
  onClose,
}: {
  wing: StudioDoorway;
  onEnterRoute: (route: string) => void;
  onClose: () => void;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sharedWorld = useSharedWorldRenderer();
  const enterRef = useRef(onEnterRoute);
  const closeRef = useRef(onClose);
  useEffect(() => {
    enterRef.current = onEnterRoute;
  }, [onEnterRoute]);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const isDark = !document.documentElement.classList.contains("light");
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDark ? 0x080a10 : 0xe8e3da);

    const camera = new THREE.PerspectiveCamera(58, width / height, 0.1, 60);
    camera.rotation.order = "YXZ";

    const renderer = sharedWorld.renderer as THREE.WebGLRenderer;
    if (!renderer) return;
    sharedWorld.attachCanvas(container);
    configureSharedRenderer(renderer, "hallway");
    renderer.toneMappingExposure = isDark ? 0.96 : 1.04;
    renderer.setSize(width, height);

    // ---- Procedural textures ----
    const [wallCanvas, wallCtx] = makeCanvas(256, 256);
    wallCtx.fillStyle = isDark ? "#17191f" : "#e4ddd2";
    wallCtx.fillRect(0, 0, 256, 256);
    speckle(wallCtx, 256, 256, 900, 0.05);
    const wallTex = new THREE.CanvasTexture(wallCanvas);
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
    wallTex.repeat.set(2, 1);
    wallTex.colorSpace = THREE.SRGBColorSpace;

    // Authored parquet floor (albedo + normal + roughness) replaces the
    // procedural canvas floor; the tint keeps the wing's dark/light palette.
    const floorSurface = createPbrSurface(
      "parquet",
      {
        color: isDark ? 0x5d5149 : 0x8f745d,
        repeat: [3, 10],
        normalScale: 0.7,
        roughness: 0.86,
        metalness: 0.08,
      },
      renderer.capabilities.getMaxAnisotropy(),
    );

    // ---- Materials ----
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      color: isDark ? 0x9aa0ad : 0xffffff,
      roughness: 0.9,
      metalness: 0.02,
    });
    const floorMat = floorSurface.material;
    const trimMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0x171a21 : 0x3a3028,
      roughness: 0.58,
      metalness: 0.18,
    });
    const jambMat = new THREE.MeshStandardMaterial({
      color: isDark ? 0xd8dde6 : 0xf4efe6,
      roughness: 0.42,
      metalness: 0.52,
      emissive: isDark ? 0x1c2433 : 0x181512,
      emissiveIntensity: isDark ? 0.24 : 0.08,
    });

    // ---- Enclosed corridor shell (2.6 wide x 2.9 high x 11 deep) ----
    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(11, 2.9), wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-1.3, 1.45, 0);
    scene.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(11, 2.9), wallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(1.3, 1.45, 0);
    scene.add(rightWall);

    const endWall = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.9), wallMat);
    endWall.position.set(0, 1.45, -5.5);
    scene.add(endWall);

    // Entry wall with a doorway behind the visitor (z = 5.5)
    const entryLeft = new THREE.Mesh(new THREE.BoxGeometry(0.75, 2.9, 0.3), wallMat);
    entryLeft.position.set(-0.925, 1.45, 5.5);
    scene.add(entryLeft);
    const entryRight = new THREE.Mesh(new THREE.BoxGeometry(0.75, 2.9, 0.3), wallMat);
    entryRight.position.set(0.925, 1.45, 5.5);
    scene.add(entryRight);
    const entryTop = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.6, 0.3), wallMat);
    entryTop.position.set(0, 2.6, 5.5);
    scene.add(entryTop);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 11), floorMat);
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 11),
      new THREE.MeshStandardMaterial({
        color: isDark ? 0x07090e : 0x302921,
        roughness: 0.98,
      }),
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 2.9;
    scene.add(ceiling);

    // Baseboards + corridor runner keep it reading as the same studio hallway
    const baseLeft = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 11), trimMat);
    baseLeft.position.set(-1.275, 0.06, 0);
    scene.add(baseLeft);
    const baseRight = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 11), trimMat);
    baseRight.position.set(1.275, 0.06, 0);
    scene.add(baseRight);
    const baseEnd = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.05), trimMat);
    baseEnd.position.set(0, 0.06, -5.475);
    scene.add(baseEnd);
    const runner = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 9.4),
      new THREE.MeshStandardMaterial({
        color: isDark ? 0x3a1715 : 0x6e3427,
        roughness: 0.96,
      }),
    );
    runner.rotation.x = -Math.PI / 2;
    runner.position.set(0, 0.011, -0.4);
    scene.add(runner);

    // ---- Integrated live visual banners (one on each passage wall) ----
    // These are deliberately Three.js surfaces, not DOM cards. The local
    // imagery keeps the passage reliable offline; the generated fallback is
    // already visible while an image is loading or if an asset is unavailable.
    const bannerTextures = new Set<THREE.Texture>();
    const bannerGlowMats: THREE.MeshStandardMaterial[] = [];
    const bannerOverlayTexture = createBannerOverlayTexture();
    bannerTextures.add(bannerOverlayTexture);
    const bannerLoader = new THREE.TextureLoader();
    let disposed = false;

    const addBanner = (
      side: "left" | "right",
      z: number,
      source: string,
      label: string,
      live?: {
        canvas: HTMLCanvasElement;
        ctx: CanvasRenderingContext2D;
        texture: THREE.CanvasTexture;
      },
    ) => {
      const accent = side === "left" ? "#d9a441" : "#79c7ff";
      const fallback = live ? live.texture : createBannerFallbackTexture(label, accent);
      bannerTextures.add(fallback);
      const screenMat = new THREE.MeshStandardMaterial({
        map: fallback,
        color: 0xffffff,
        roughness: 0.42,
        metalness: 0.08,
        emissive: new THREE.Color(accent),
        emissiveIntensity: isDark ? 0.16 : 0.06,
      });
      bannerGlowMats.push(screenMat);

      const group = new THREE.Group();
      group.position.set(side === "left" ? -1.245 : 1.245, 1.72, z);
      group.rotation.y = side === "left" ? Math.PI / 2 : -Math.PI / 2;

      const back = new THREE.Mesh(
        new THREE.BoxGeometry(1.98, 1.22, 0.08),
        new THREE.MeshStandardMaterial({
          color: isDark ? 0x111722 : 0x2b2521,
          roughness: 0.3,
          metalness: 0.72,
        }),
      );
      back.position.z = -0.035;
      group.add(back);

      const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.78, 0.89), screenMat);
      screen.position.z = 0.055;
      group.add(screen);

      const overlay = new THREE.Mesh(
        new THREE.PlaneGeometry(1.78, 0.89),
        new THREE.MeshBasicMaterial({
          map: bannerOverlayTexture,
          transparent: true,
          depthWrite: false,
        }),
      );
      overlay.position.z = 0.064;
      overlay.renderOrder = 2;
      group.add(overlay);

      const railMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(accent),
        emissive: new THREE.Color(accent),
        emissiveIntensity: isDark ? 0.8 : 0.35,
        roughness: 0.28,
        metalness: 0.7,
      });
      const railTop = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.045, 0.12), railMat);
      railTop.position.set(0, 0.64, 0.02);
      const railBottom = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.045, 0.12), railMat);
      railBottom.position.set(0, -0.64, 0.02);
      group.add(railTop, railBottom);
      scene.add(group);

      if (live) {
        // Live panel: the canvas texture is already on the screen; the static
        // image is drawn into it first as the offline fallback, then the
        // Instagram feed replaces it when a token is configured.
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          if (disposed) return;
          live.ctx.drawImage(img, 0, 0, 640, 320);
          live.texture.needsUpdate = true;
        };
        img.src = source;
        return;
      }

      bannerLoader.load(
        source,
        (texture) => {
          if (disposed) {
            texture.dispose();
            return;
          }
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
          const previous = screenMat.map;
          screenMat.map = texture;
          screenMat.needsUpdate = true;
          bannerTextures.add(texture);
          if (previous) {
            previous.dispose();
            bannerTextures.delete(previous);
          }
        },
        undefined,
        () => {
          // The deterministic canvas fallback remains on the screen.
        },
      );
    };

    addBanner("left", 1.25, PASSAGE_BANNER_SOURCES[0], "Visual stories from the studio");

    // Right wall: live Instagram panel. A canvas texture is the screen surface;
    // it shows the static fallback until the feed answers, then rotates posts.
    const socialCanvas = document.createElement("canvas");
    socialCanvas.width = 640;
    socialCanvas.height = 320;
    const socialCtx = socialCanvas.getContext("2d");
    const socialTexture = new THREE.CanvasTexture(socialCanvas);
    socialTexture.colorSpace = THREE.SRGBColorSpace;
    if (socialCtx) {
      const g = socialCtx.createLinearGradient(0, 0, 640, 320);
      g.addColorStop(0, "#17131a");
      g.addColorStop(0.55, "#392126");
      g.addColorStop(1, "#79c7ff");
      socialCtx.fillStyle = g;
      socialCtx.fillRect(0, 0, 640, 320);
      socialCtx.fillStyle = "#fff7e7";
      socialCtx.font = "700 30px system-ui, sans-serif";
      socialCtx.fillText("LIVE ON RADAR", 34, 62);
      socialCtx.fillStyle = "rgba(255,247,231,0.76)";
      socialCtx.font = "500 24px system-ui, sans-serif";
      socialCtx.fillText("Music, culture, and live moments", 34, 106);
    }
    addBanner("right", -1.35, PASSAGE_BANNER_SOURCES[1], "Music, culture, and live moments", {
      canvas: socialCanvas,
      ctx: socialCtx as CanvasRenderingContext2D,
      texture: socialTexture,
    });

    // Fetch the live feed once; rotate posts on the social panel every 8s.
    let socialTimer: ReturnType<typeof setInterval> | undefined;
    const socialAbort = new AbortController();
    if (socialCtx) {
      void fetchInstagramFeed(socialAbort.signal).then(async (feed) => {
        if (disposed || feed.source !== "instagram" || feed.posts.length === 0) return;
        const loaded: Array<{ post: InstagramPost; image: HTMLImageElement | null }> = [];
        for (const post of feed.posts) {
          const image = await loadFeedImage(post.imageUrl);
          if (disposed) return;
          loaded.push({ post, image });
        }
        if (loaded.length === 0) return;
        let index = 0;
        const show = () => {
          const item = loaded[index % loaded.length];
          drawInstagramPost(socialCtx, item.post, item.image, "#79c7ff");
          socialTexture.needsUpdate = true;
          index += 1;
        };
        show();
        socialTimer = setInterval(show, 8000);
      });
    }

    // ---- Lighting ----
    scene.add(
      new THREE.HemisphereLight(
        isDark ? 0x51688f : 0xfff6e8,
        isDark ? 0x100d0b : 0x675347,
        isDark ? 0.72 : 1.05,
      ),
    );
    scene.add(new THREE.AmbientLight(isDark ? 0x202633 : 0x8c7868, isDark ? 0.42 : 0.3));
    const pendantOne = new THREE.PointLight(isDark ? 0xffd9a0 : 0xfff1d6, isDark ? 12 : 9, 7, 2);
    pendantOne.position.set(0, 2.5, -2);
    scene.add(pendantOne);
    const pendantTwo = new THREE.PointLight(isDark ? 0xffd9a0 : 0xfff1d6, isDark ? 10 : 8, 7, 2);
    pendantTwo.position.set(0, 2.5, 3);
    scene.add(pendantTwo);
    const entrySpill = new THREE.PointLight(isDark ? 0x9ec5ff : 0xffe3c1, isDark ? 5 : 4, 5, 2);
    entrySpill.position.set(0, 1.8, 4.8);
    scene.add(entrySpill);

    const glowDiscOne = new THREE.Mesh(
      new THREE.CircleGeometry(0.09, 16),
      new THREE.MeshBasicMaterial({ color: 0xffe3b0 }),
    );
    glowDiscOne.rotation.x = Math.PI / 2;
    glowDiscOne.position.set(0, 2.88, -2);
    scene.add(glowDiscOne);
    const glowDiscTwo = new THREE.Mesh(
      new THREE.CircleGeometry(0.09, 16),
      new THREE.MeshBasicMaterial({ color: 0xffe3b0 }),
    );
    glowDiscTwo.rotation.x = Math.PI / 2;
    glowDiscTwo.position.set(0, 2.88, 3);
    scene.add(glowDiscTwo);

    // ---- Entry door (the one you came through; click it to go back) ----
    const backMeshes: THREE.Mesh[] = [];
    const entryPivot = new THREE.Group();
    entryPivot.position.set(-0.55, 0, 5.5);
    scene.add(entryPivot);
    const entryLeaf = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.3, 0.08), trimMat);
    entryLeaf.position.set(0.55, 1.15, 0);
    entryLeaf.userData.back = true;
    entryPivot.add(entryLeaf);
    backMeshes.push(entryLeaf);
    const entryJambLeft = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.4, 0.34), jambMat);
    entryJambLeft.position.set(-0.6, 1.2, 5.5);
    scene.add(entryJambLeft);
    const entryJambRight = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.4, 0.34), jambMat);
    entryJambRight.position.set(0.6, 1.2, 5.5);
    scene.add(entryJambRight);
    const entryJambTop = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.1, 0.34), jambMat);
    entryJambTop.position.set(0, 2.35, 5.5);
    scene.add(entryJambTop);

    // ---- Registry-defined branch doors at the end of the passage ----
    const doors = wing.branchDoors ?? [];
    const pickables: THREE.Mesh[] = [];
    const doorStates: Array<{
      hinge: THREE.Group;
      trim: THREE.MeshStandardMaterial;
      light: THREE.PointLight;
      swingSign: number;
    }> = [];

    doors.forEach((door: BranchDoorDestination, idx: number) => {
      const accent = safeAccent(door.accentHex);
      const layout = getWingDoorLayout(idx, doors.length);
      const xCenter = layout.xCenter;
      const scaleX = layout.scaleX;
      const accentColor = new THREE.Color(accent);

      const hinge = new THREE.Group();
      hinge.position.set(layout.hingeX, 0, -5.5);
      scene.add(hinge);
      const leafMat = new THREE.MeshStandardMaterial({
        color: isDark ? 0x0b0e14 : 0x181412,
        roughness: 0.72,
        metalness: 0.16,
      });
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(scaleX, 2.2, 0.07), leafMat);
      leaf.position.set(layout.leafOffsetX, 1.1, 0);
      leaf.userData.doorIndex = idx;
      hinge.add(leaf);
      pickables.push(leaf);

      const inset = new THREE.Mesh(
        new THREE.BoxGeometry(0.78 * scaleX, 1.72, 0.018),
        new THREE.MeshStandardMaterial({
          color: isDark ? 0x151a23 : 0x090807,
          roughness: 0.48,
          metalness: 0.26,
          emissive: accentColor,
          emissiveIntensity: 0.035,
        }),
      );
      inset.position.set(layout.leafOffsetX, 1.12, 0.041);
      hinge.add(inset);

      const trim = new THREE.MeshStandardMaterial({
        color: accentColor,
        emissive: accentColor,
        emissiveIntensity: isDark ? 0.42 : 0.18,
        roughness: 0.36,
        metalness: 0.62,
      });
      const stripLeft = new THREE.Mesh(new THREE.BoxGeometry(0.06 * scaleX, 2.36, 0.1), trim);
      stripLeft.position.set(xCenter - 0.55 * scaleX, 1.15, -5.48);
      stripLeft.userData.doorIndex = idx;
      scene.add(stripLeft);
      pickables.push(stripLeft);
      const stripRight = new THREE.Mesh(new THREE.BoxGeometry(0.06 * scaleX, 2.36, 0.1), trim);
      stripRight.position.set(xCenter + 0.55 * scaleX, 1.15, -5.48);
      stripRight.userData.doorIndex = idx;
      scene.add(stripRight);
      pickables.push(stripRight);
      const stripTop = new THREE.Mesh(new THREE.BoxGeometry(1.16 * scaleX, 0.06, 0.1), trim);
      stripTop.position.set(xCenter, 2.33, -5.48);
      stripTop.userData.doorIndex = idx;
      scene.add(stripTop);
      pickables.push(stripTop);

      const threshold = new THREE.Mesh(
        new THREE.BoxGeometry(1.16 * scaleX, 0.045, 0.22),
        new THREE.MeshStandardMaterial({
          color: isDark ? 0x9b7a48 : 0x70583e,
          roughness: 0.34,
          metalness: 0.7,
        }),
      );
      threshold.position.set(xCenter, 0.025, -5.38);
      scene.add(threshold);

      const plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(1.08 * scaleX, 0.4 * scaleX),
        new THREE.MeshBasicMaterial({
          map: createArchitecturalDoorSignTexture(
            {
              accentHex: accent,
              isWing: false,
              number: idx === 0 ? "A" : "B",
              signLabel: door.label,
              subtitle: door.subtitle,
            },
            isDark,
            Math.min(window.devicePixelRatio || 1, 2),
          ),
          side: THREE.DoubleSide,
        }),
      );
      // The shared hallway texture is pre-mirrored for its rotated facade;
      // wing plaques face the camera directly, so restore readable type here.
      plaque.scale.x = -1;
      plaque.position.set(xCenter, 2.62, -5.44);
      plaque.userData.doorIndex = idx;
      scene.add(plaque);
      pickables.push(plaque);

      const spill = new THREE.Mesh(
        new THREE.PlaneGeometry(1.1, 1.4),
        new THREE.MeshBasicMaterial({
          color: accentColor,
          transparent: true,
          opacity: isDark ? 0.16 : 0.1,
          depthWrite: false,
        }),
      );
      spill.rotation.x = -Math.PI / 2;
      spill.position.set(xCenter, 0.02, -4.8);
      scene.add(spill);

      const light = new THREE.PointLight(accentColor, isDark ? 4.5 : 2.6, 3.8, 2);
      light.position.set(xCenter, 1.55, -4.92);
      scene.add(light);

      doorStates.push({ hinge, trim, light, swingSign: layout.xCenter < 0 ? 1 : -1 });
    });

    // ---- Entry glide: door swings shut behind you as you walk in ----
    const ENTRY_MS = reducedMotion ? 0 : 2400;
    const REST_Z = 1.5;
    const START_Z = 4.5;
    const DOOR_OPEN = 1.2;
    let entryT = ENTRY_MS === 0 ? 1 : 0;
    if (entryT >= 1) {
      camera.position.set(0, 1.5, REST_Z);
      entryPivot.rotation.y = 0;
    } else {
      camera.position.set(0, 1.5, START_Z);
      entryPivot.rotation.y = DOOR_OPEN;
    }
    let entryDone = entryT >= 1;
    let returning = false;
    let returnStart = 0;

    let yaw = 0;
    let pitch = 0;
    let targetYaw = 0;
    let targetPitch = 0;
    let dragging = false;
    let downX = 0;
    let downY = 0;
    let moved = 0;
    let lastX = 0;
    let lastY = 0;
    let hoveredDoor = -1;
    const start = performance.now();
    const clock = new THREE.Clock();

    const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    function pick(clientX: number, clientY: number): { doorIndex: number; back: boolean } | null {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(pickables.concat(backMeshes), false);
      if (!hits.length) return null;
      const ud = hits[0].object.userData;
      if (ud.back) return { doorIndex: -1, back: true };
      if (typeof ud.doorIndex === "number") return { doorIndex: ud.doorIndex, back: false };
      return null;
    }

    function beginReturn() {
      if (returning) return;
      // Escape must always work: closing during the entry glide abandons the
      // animation rather than leaving the visitor locked in the passage.
      if (reducedMotion || !entryDone) {
        closeRef.current();
        return;
      }
      returning = true;
      returnStart = performance.now();
    }

    function activate(hit: { doorIndex: number; back: boolean }) {
      if (hit.back) {
        beginReturn();
        return;
      }
      const door = doors[hit.doorIndex];
      if (!door) return;
      if (door.externalUrl) {
        window.open(door.externalUrl, "_blank", "noopener,noreferrer");
        return;
      }
      if (door.to) enterRef.current(door.to);
    }

    const applyHover = (hit: { doorIndex: number; back: boolean } | null) => {
      const nextIndex = hit && !hit.back ? hit.doorIndex : -1;
      if (nextIndex === hoveredDoor) return;
      if (hoveredDoor >= 0 && doorStates[hoveredDoor]) {
        const st = doorStates[hoveredDoor];
        st.hinge.rotation.y = 0;
        st.trim.emissiveIntensity = 0.55;
        st.light.intensity = 4;
      }
      hoveredDoor = nextIndex;
      if (hoveredDoor >= 0 && doorStates[hoveredDoor]) {
        const st = doorStates[hoveredDoor];
        st.hinge.rotation.y = st.swingSign * 0.14;
        st.trim.emissiveIntensity = 1.1;
        st.light.intensity = 7;
      }
      renderer.domElement.style.cursor = hit ? "pointer" : "";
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
        targetYaw = Math.max(-0.85, Math.min(0.85, targetYaw - dx * 0.0026));
        targetPitch = Math.max(-0.25, Math.min(0.35, targetPitch + dy * 0.002));
      } else if (entryDone) {
        applyHover(pick(e.clientX, e.clientY));
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      const stationary =
        Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) < 8 && moved < 12;
      if (entryDone && !returning && stationary) {
        const hit = pick(e.clientX, e.clientY);
        if (hit) activate(hit);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") beginReturn();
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

      if (returning) {
        const returnT = Math.min(1, (now - returnStart) / 900);
        const eased = easeInOut(returnT);
        camera.position.z = lerp(REST_Z, START_Z, eased);
        entryPivot.rotation.y = DOOR_OPEN * eased;
        if (returnT >= 1) {
          returning = false;
          closeRef.current();
          return;
        }
      } else if (!entryDone) {
        entryT = Math.min(1, (now - start) / ENTRY_MS);
        const eased = easeInOut(entryT);
        camera.position.z = lerp(START_Z, REST_Z, eased);
        const shutT = clamp01(entryT / 0.45);
        entryPivot.rotation.y = DOOR_OPEN * (1 - shutT);
        if (entryT >= 1) entryDone = true;
      }

      const k = 1 - Math.exp(-7.5 * dt);
      yaw += (targetYaw - yaw) * k;
      pitch += (targetPitch - pitch) * k;
      camera.rotation.set(pitch, yaw, 0);

      const bannerPulse = 0.13 + (Math.sin(now * 0.0022) + 1) * 0.035;
      bannerGlowMats.forEach((material) => {
        material.emissiveIntensity = isDark ? bannerPulse : bannerPulse * 0.38;
      });

      renderer.render(scene, camera);
    };
    const unregisterFrameLoop = sharedWorld.registerFrameLoop(tick);

    return () => {
      disposed = true;
      socialAbort.abort();
      if (socialTimer) clearInterval(socialTimer);
      unregisterFrameLoop();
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
      wallTex.dispose();
      floorSurface.dispose();
      bannerTextures.forEach((texture) => texture.dispose());
      sharedWorld.detachCanvas(container);
    };
  }, [wing, sharedWorld]);

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-label={wing.title + " — enclosed passageway"}
      className="fixed inset-0 z-20 overflow-hidden bg-[#080604] select-none"
      data-testid="wing-passage-gl"
    >
      <div
        ref={mountRef}
        className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        data-testid="wing-passage-gl-canvas"
      />

      {/* Screen-reader access to the passage — never visible on screen */}
      <nav className="sr-only" aria-label="Passageway doors">
        {(wing.branchDoors ?? []).map((door) =>
          door.externalUrl ? (
            <a key={door.id} href={door.externalUrl} target="_blank" rel="noopener noreferrer">
              {door.label}
            </a>
          ) : (
            <button key={door.id} type="button" onClick={() => door.to && onEnterRoute(door.to)}>
              {door.label}
            </button>
          ),
        )}
        <button type="button" onClick={onClose}>
          Return to Main Hallway
        </button>
      </nav>
    </section>
  );
}
