import * as THREE from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";

/**
 * Authored PBR surfaces + HDRI image-based lighting for the RADARMe rooms.
 *
 * All maps are CC0 Poly Haven scans served from /public/textures/pbr and
 * /public/hdri. Every surface is a triplet (albedo, normal, roughness) so the
 * materials respond to the environment light instead of reading as flat paint.
 *
 * Loading is non-blocking: `createPbrSurface` returns a material immediately
 * with a flat placeholder colour, then swaps in the authored maps as they
 * arrive. Callers dispose the returned handle on unmount.
 */

export type PbrSurfaceId = "plaster" | "parquet" | "brick" | "terrazzo";

export interface PbrSurfaceOptions {
  /** Base tint multiplied over the albedo map (keeps the room's palette). */
  color?: THREE.ColorRepresentation;
  /** UV repeat for the albedo/normal/roughness maps. */
  repeat?: [number, number];
  roughness?: number;
  metalness?: number;
  normalScale?: number;
  /** Optional emissive tint (used for the store's warm brick). */
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
}

export interface PbrSurfaceHandle {
  material: THREE.MeshStandardMaterial;
  /** Resolves once every map for this surface has settled (loaded or failed). */
  ready: Promise<void>;
  dispose: () => void;
}

const BASE = "/textures/pbr";

const SURFACE_FILES: Record<PbrSurfaceId, { albedo: string; normal: string; rough: string }> = {
  plaster: {
    albedo: `${BASE}/plaster_albedo.jpg`,
    normal: `${BASE}/plaster_normal.jpg`,
    rough: `${BASE}/plaster_rough.jpg`,
  },
  parquet: {
    albedo: `${BASE}/parquet_albedo.jpg`,
    normal: `${BASE}/parquet_normal.jpg`,
    rough: `${BASE}/parquet_rough.jpg`,
  },
  brick: {
    albedo: `${BASE}/brick_albedo.jpg`,
    normal: `${BASE}/brick_normal.jpg`,
    rough: `${BASE}/brick_rough.jpg`,
  },
  terrazzo: {
    albedo: `${BASE}/terrazzo_albedo.jpg`,
    normal: `${BASE}/terrazzo_normal.jpg`,
    rough: `${BASE}/terrazzo_rough.jpg`,
  },
};

const textureLoader = new THREE.TextureLoader();

function loadMap(
  url: string,
  colorSpace: THREE.ColorSpace,
  repeat: [number, number],
  anisotropy: number,
): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    textureLoader.load(
      url,
      (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeat[0], repeat[1]);
        tex.colorSpace = colorSpace;
        tex.anisotropy = anisotropy;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      (err) => reject(err),
    );
  });
}

export function createPbrSurface(
  id: PbrSurfaceId,
  options: PbrSurfaceOptions = {},
  anisotropy = 4,
): PbrSurfaceHandle {
  const repeat = options.repeat ?? [1, 1];
  const material = new THREE.MeshStandardMaterial({
    color: options.color ?? 0xffffff,
    roughness: options.roughness ?? 1,
    metalness: options.metalness ?? 0,
    emissive: options.emissive ?? 0x000000,
    emissiveIntensity: options.emissiveIntensity ?? 0,
  });

  const files = SURFACE_FILES[id];
  const owned: THREE.Texture[] = [];
  let disposed = false;

  const ready = Promise.all([
    loadMap(files.albedo, THREE.SRGBColorSpace, repeat, anisotropy).then((t) => {
      if (disposed) {
        t.dispose();
        return;
      }
      owned.push(t);
      material.map = t;
      material.needsUpdate = true;
    }),
    loadMap(files.normal, THREE.NoColorSpace, repeat, anisotropy).then((t) => {
      if (disposed) {
        t.dispose();
        return;
      }
      owned.push(t);
      material.normalMap = t;
      material.normalScale = new THREE.Vector2(options.normalScale ?? 1, options.normalScale ?? 1);
      material.needsUpdate = true;
    }),
    loadMap(files.rough, THREE.NoColorSpace, repeat, anisotropy).then((t) => {
      if (disposed) {
        t.dispose();
        return;
      }
      owned.push(t);
      material.roughnessMap = t;
      material.roughness = 1;
      material.needsUpdate = true;
    }),
  ])
    .then(() => undefined)
    .catch(() => undefined);

  return {
    material,
    ready,
    dispose: () => {
      disposed = true;
      for (const t of owned) t.dispose();
      owned.length = 0;
      material.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/* HDRI image-based lighting                                           */
/* ------------------------------------------------------------------ */

export type HdriId = "studio_day" | "studio_night";

const hdrLoader = new HDRLoader();
const envCache = new Map<string, Promise<THREE.Texture>>();

/**
 * Loads a 1k studio HDRI, prefilters it through PMREM and returns the
 * environment texture. Results are cached per renderer + HDRI so switching
 * rooms never re-decodes the .hdr file.
 */
export function loadRoomEnvironment(
  renderer: THREE.WebGLRenderer,
  id: HdriId,
): Promise<THREE.Texture> {
  const key = `${id}:${renderer.capabilities.maxTextureSize}`;
  const cached = envCache.get(key);
  if (cached) return cached;

  const promise = new Promise<THREE.Texture>((resolve, reject) => {
    hdrLoader.load(
      `/hdri/${id}.hdr`,
      (hdr) => {
        const pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        const target = pmrem.fromEquirectangular(hdr);
        hdr.dispose();
        pmrem.dispose();
        resolve(target.texture);
      },
      undefined,
      (err) => reject(err),
    );
  });
  envCache.set(key, promise);
  return promise;
}

/**
 * Applies HDRI image-based lighting to a scene. Returns a cleanup that clears
 * the environment reference (the cached texture itself is shared).
 */
export function applyRoomEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  id: HdriId,
  intensity = 0.7,
): { ready: Promise<void>; dispose: () => void } {
  let disposed = false;
  const ready = loadRoomEnvironment(renderer, id)
    .then((tex) => {
      if (disposed) return;
      scene.environment = tex;
      scene.environmentIntensity = intensity;
    })
    .catch(() => undefined);

  return {
    ready,
    dispose: () => {
      disposed = true;
      scene.environment = null;
    },
  };
}
