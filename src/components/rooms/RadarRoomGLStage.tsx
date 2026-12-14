import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useNavigate } from "@tanstack/react-router";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { studioAudio } from "@/lib/studioAudio";
import { RoomViewController, DEFAULT_ENVELOPE } from "@/lib/world/roomViewController";
import { buildRoomTextures, drawTicker, drawCrtStatic } from "./radarroom/textures";
import {
  buildMaterials,
  buildRoomShell,
  buildCrtTv,
  buildBoombox,
  buildVinylCrate,
  buildRotaryPhone,
  buildLavaLamp,
  buildFringedLamp,
  buildFramedArt,
  buildSeating,
  buildTickerWall,
} from "./radarroom/props";
import { ROOM_PROPS, PROP_IDS, type RoomPropId } from "./radarroom/registry";

function detectSoftwareWebGL(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") || probe.getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

/**
 * The RADARRoom — a warm retro music lounge.
 *
 * The room is the interface: a CRT television, a vinyl collection, a boombox,
 * a rotary telephone, framed music artwork, seating and an integrated ticker
 * wall, all built from the owner's reference render. There are no HUD buttons
 * and no instructional text.
 *
 * Touch and view are owned by `RoomViewController`: the whole screen is the
 * interaction surface, but the camera is bounded to a configurable envelope,
 * a drag can never activate a prop, and gestures starting in a safe-area inset
 * or on the return control are ignored.
 */
export function RadarRoomGLStage() {
  return (
    <ErrorBoundary
      fallback={
        <section
          aria-label="The RADARRoom"
          className="fixed inset-0 grid place-items-center bg-[#0e0c09] p-6 text-amber-50"
          data-testid="radarroom-gl-fallback"
        >
          <div className="max-w-md rounded-2xl border border-amber-500/25 bg-[#141109] p-6 text-center">
            <h1 className="font-display text-xl font-semibold">The RADARRoom</h1>
            <p className="mt-2 text-sm text-amber-100/75">
              The 3D room paused on this device. Step into the RADARRoom destinations directly.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {PROP_IDS.map((id) => {
                const meta = ROOM_PROPS[id];
                return meta.to ? (
                  <a
                    key={id}
                    href={meta.to}
                    className="inline-flex min-h-10 items-center rounded-full border border-amber-400/40 bg-amber-500/15 px-4 text-xs font-semibold text-amber-100 hover:bg-amber-500/25"
                  >
                    {meta.label}
                  </a>
                ) : null;
              })}
            </div>
          </div>
        </section>
      }
    >
      <RadarRoomGLCanvas />
    </ErrorBoundary>
  );
}

function RadarRoomGLCanvas() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a0705);

    const camera = new THREE.PerspectiveCamera(56, width / height, 0.1, 80);
    camera.rotation.order = "YXZ";

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: "high-performance",
      alpha: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const textures = buildRoomTextures();
    const mats = buildMaterials(textures);

    // ---- Room shell ----
    const shell = buildRoomShell(textures, mats);
    scene.add(shell.group);

    // ---- Props ----
    const propMeshes: THREE.Mesh[] = [];
    const propGroups: Partial<Record<RoomPropId, THREE.Group>> = {};

    /** Tag every pickable mesh with the prop it belongs to, for raycast lookup. */
    const tag = (id: RoomPropId, meshes: THREE.Mesh[]) => {
      for (const m of meshes) m.userData.propId = id;
      propMeshes.push(...meshes);
    };

    const crt = buildCrtTv(textures, mats, textures.ticker);
    crt.group.position.set(0.6, 0, shell.backZ + 0.95);
    scene.add(crt.group);
    propGroups.tv = crt.group;
    tag("tv", crt.pickables);

    const boombox = buildBoombox(mats);
    boombox.group.position.set(-2.9, 0, -1.4);
    boombox.group.rotation.y = 0.5;
    scene.add(boombox.group);
    propGroups.boombox = boombox.group;
    tag("boombox", boombox.pickables);

    const crate = buildVinylCrate(textures, mats);
    crate.group.position.set(2.9, 0, -4.6);
    crate.group.rotation.y = -0.35;
    scene.add(crate.group);
    propGroups.vinyl = crate.group;
    tag("vinyl", crate.pickables);

    const phone = buildRotaryPhone(mats);
    phone.group.position.set(2.2, 0.62, 0.6);
    phone.group.rotation.y = -0.5;
    scene.add(phone.group);
    propGroups.telephone = phone.group;
    tag("telephone", phone.pickables);

    const lava = buildLavaLamp(mats);
    lava.group.position.set(-0.9, 1.12, shell.backZ + 0.95);
    scene.add(lava.group);

    const lamp = buildFringedLamp(mats);
    lamp.group.position.set(-4.4, 0, -5.2);
    scene.add(lamp.group);

    const poster = buildFramedArt(textures, mats, "poster");
    poster.group.position.set(-4.4, 2.0, shell.backZ + 0.06);
    scene.add(poster.group);

    const portrait = buildFramedArt(textures, mats, "portrait");
    portrait.group.position.set(-2.6, 1.9, shell.backZ + 0.06);
    scene.add(portrait.group);
    propGroups.portrait = portrait.group;
    tag("portrait", portrait.pickables);

    const sofa = buildSeating(mats);
    sofa.group.position.set(0.2, 0, 2.6);
    sofa.group.rotation.y = Math.PI;
    scene.add(sofa.group);

    const ticker = buildTickerWall(textures, mats, textures.ticker, shell.backZ);
    scene.add(ticker.group);

    // ---- Lighting: layered, warm, with shadows ----
    scene.add(new THREE.AmbientLight(0x3a2a1c, 0.55));
    scene.add(new THREE.HemisphereLight(0xffe0b0, 0x2a1a10, 0.35));

    const key = new THREE.DirectionalLight(0xffd9a0, 1.1);
    key.position.set(3, 5, 4);
    key.castShadow = !isSoftwareGl;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 24;
    key.shadow.camera.left = -8;
    key.shadow.camera.right = 8;
    key.shadow.camera.top = 8;
    key.shadow.camera.bottom = -8;
    key.shadow.bias = -0.0006;
    scene.add(key);

    const ceilingFill = new THREE.PointLight(0x8899bb, 4, 18, 2);
    ceilingFill.position.set(0, 3.1, 0);
    scene.add(ceilingFill);

    // ---- Entry glide: camera steps in through the door ----
    const ENTRY_MS = reducedMotion ? 0 : 2600;
    const REST_Z = 3.35;
    const START_Z = 10.5;
    let entryT = ENTRY_MS === 0 ? 1 : 0;
    camera.position.set(0, 1.62, entryT >= 1 ? REST_Z : START_Z);
    let entryDone = entryT >= 1;

    // ---- View controller: the single owner of touch and camera ----
    const view = new RoomViewController({
      envelope: DEFAULT_ENVELOPE,
      showBoundary: false,
    });
    view.setViewport(width, height, { top: 0, right: 0, bottom: 0, left: 0 });

    let disposed = false;
    let frameId = 0;
    let hovered: RoomPropId | null = null;
    let tickerOffset = 0;
    let staticTick = 0;
    const start = performance.now();
    const clock = new THREE.Clock();

    const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    const redrawTicker = () => {
      drawTicker(textures.tickerCtx, textures.tickerCanvas, tickerOffset, "RADARME · STAY AKTIV");
      textures.ticker.needsUpdate = true;
    };
    redrawTicker();

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    function pickProp(clientX: number, clientY: number): RoomPropId | null {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(propMeshes, false);
      return hits.length ? ((hits[0].object.userData.propId as RoomPropId) ?? null) : null;
    }

    function activateProp(id: RoomPropId) {
      const meta = ROOM_PROPS[id];
      if (meta.action === "audio") studioAudio.nextTrack(1);
      if (meta.to) void navigateRef.current({ to: meta.to });
      if (meta.externalUrl) window.location.assign(meta.externalUrl);
    }

    const applyHover = (id: RoomPropId | null) => {
      if (id === hovered) return;
      if (hovered) propGroups[hovered]?.scale.setScalar(1);
      hovered = id;
      if (hovered) propGroups[hovered]?.scale.setScalar(1.04);
      renderer.domElement.style.cursor = hovered ? "pointer" : "";
    };

    // ---- Pointer handling, delegated to the view controller ----
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (!view.pointerDown(e.pointerId, e.clientX, e.clientY)) return;
      // Pointer capture keeps the drag alive past the canvas edge and lets a
      // touch-cancel be delivered cleanly on mobile Safari.
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        /* capture is best-effort */
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (view.isActive) {
        view.pointerMove(e.clientX, e.clientY);
      } else if (entryDone) {
        applyHover(pickProp(e.clientX, e.clientY));
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const outcome = view.pointerUp(e.clientX, e.clientY);
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        /* already released */
      }
      // A tap is the ONLY path to activation. A drag can never select.
      if (outcome.kind === "tap" && entryDone) {
        const id = pickProp(outcome.x, outcome.y);
        if (id) activateProp(id);
      }
    };

    const onPointerCancel = () => view.pointerCancel();

    const onResize = () => {
      if (disposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      view.setViewport(w, h);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(frameId);
    };

    const domEl = renderer.domElement;
    domEl.addEventListener("pointerdown", onPointerDown);
    domEl.addEventListener("pointermove", onPointerMove);
    domEl.addEventListener("pointerup", onPointerUp);
    domEl.addEventListener("pointercancel", onPointerCancel);
    domEl.addEventListener("lostpointercapture", onPointerCancel);
    window.addEventListener("resize", onResize);
    domEl.addEventListener("webglcontextlost", onContextLost);

    const tick = () => {
      if (disposed) return;
      frameId = requestAnimationFrame(tick);
      const dt = Math.min(0.08, Math.max(0.001, clock.getDelta()));
      const now = performance.now();

      if (!entryDone) {
        entryT = Math.min(1, (now - start) / ENTRY_MS);
        camera.position.z = lerp(START_Z, REST_Z, easeInOut(entryT));
        if (entryT >= 1) entryDone = true;
      }

      const pose = view.update(dt);
      camera.rotation.set(pose.pitch, pose.yaw, 0);

      // Ticker scroll + CRT static
      tickerOffset += reducedMotion ? 0 : dt * 90;
      staticTick++;
      if (!reducedMotion && staticTick % 3 === 0) {
        redrawTicker();
        drawCrtStatic(textures.crtStaticCtx, textures.crtStaticCanvas);
        textures.crtStatic.needsUpdate = true;
      }
      if (reducedMotion && staticTick % 60 === 0) {
        redrawTicker();
        drawCrtStatic(textures.crtStaticCtx, textures.crtStaticCanvas);
        textures.crtStatic.needsUpdate = true;
      }

      if (!reducedMotion) {
        const t = (now - start) / 1000;
        lava.material.emissiveIntensity = 1.25 + Math.sin(t * 1.7) * 0.25;
        lava.glow.intensity = 3.0 + Math.sin(t * 1.7) * 0.5;
        lamp.shadeMaterial.emissiveIntensity = 1.05 + Math.sin(t * 0.9) * 0.08;
      }

      renderer.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      domEl.removeEventListener("pointerdown", onPointerDown);
      domEl.removeEventListener("pointermove", onPointerMove);
      domEl.removeEventListener("pointerup", onPointerUp);
      domEl.removeEventListener("pointercancel", onPointerCancel);
      domEl.removeEventListener("lostpointercapture", onPointerCancel);
      window.removeEventListener("resize", onResize);
      domEl.removeEventListener("webglcontextlost", onContextLost);

      const seen = new Set<THREE.BufferGeometry>();
      const seenMats = new Set<THREE.Material>();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (!seen.has(obj.geometry)) {
            seen.add(obj.geometry);
            obj.geometry.dispose();
          }
          const m = obj.material;
          if (Array.isArray(m)) m.forEach((x) => seenMats.add(x));
          else if (m) seenMats.add(m);
        }
      });
      seenMats.forEach((m) => m.dispose());
      for (const t of Object.values(textures)) {
        if (t instanceof THREE.Texture) t.dispose();
        else if (Array.isArray(t)) t.forEach((x) => x.dispose());
      }
      renderer.dispose();
      container.innerHTML = "";
    };
  }, []);

  return (
    <section
      aria-label="The RADARRoom"
      className="fixed inset-0 overflow-hidden bg-[#0a0705] select-none"
      data-testid="radarroom-gl-stage"
    >
      <div
        ref={mountRef}
        className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
        data-testid="radarroom-gl-canvas"
      />

      {/* Keyboard-accessible room elements — never visible on screen */}
      <nav className="sr-only" aria-label="RADARRoom elements">
        {PROP_IDS.map((id) => {
          const meta = ROOM_PROPS[id];
          return meta.to ? (
            <a key={id} href={meta.to}>
              {meta.ariaLabel}
            </a>
          ) : (
            <button
              key={id}
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("radarme:open-mochi"))}
            >
              {meta.ariaLabel}
            </button>
          );
        })}
      </nav>
    </section>
  );
}
