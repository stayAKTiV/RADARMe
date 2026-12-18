import { createContext, useContext } from "react";
import * as THREE from "three";
import type { ResourceSnapshot } from "./resourceManager";

export interface SharedWorldRenderer {
  renderer: THREE.WebGLRenderer | null;
  resources: ResourceSnapshot;
  attachCanvas(container: HTMLElement): void;
  detachCanvas(container?: HTMLElement): void;
  registerFrameLoop(callback: (now: number) => void): () => void;
}

export const SharedWorldRendererContext = createContext<SharedWorldRenderer | null>(null);

export function useSharedWorldRenderer(): SharedWorldRenderer {
  const value = useContext(SharedWorldRendererContext);
  if (!value) {
    throw new Error("useSharedWorldRenderer must be used inside SharedWorldRendererProvider");
  }
  return value;
}
