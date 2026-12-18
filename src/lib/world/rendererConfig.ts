import * as THREE from "three";
import type { EnvironmentId } from "./types";

export function configureSharedRenderer(renderer: THREE.WebGLRenderer, environment: EnvironmentId) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.autoClear = true;
  renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(null);
  renderer.domElement.dataset.worldEnvironment = environment;
}
