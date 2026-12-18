import * as THREE from "three";
import type { EnvironmentId } from "./types";
import { detectRenderQualityProfile, type RenderQualityProfile } from "./renderQuality";

export function configureSharedRenderer(
  renderer: THREE.WebGLRenderer,
  environment: EnvironmentId,
  profile?: RenderQualityProfile,
) {
  const quality = profile ?? detectRenderQualityProfile(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.maxDpr));
  renderer.autoClear = true;
  renderer.shadowMap.enabled = quality.shadowMode !== "off";
  renderer.setRenderTarget(null);
  renderer.domElement.dataset.worldEnvironment = environment;
  renderer.domElement.dataset.renderQuality = quality.tier;
}
