import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import * as THREE from "three";
import type { EnvironmentId, WorldRendererHost } from "./types";
import { useWorldController } from "./WorldControllerContext";

export interface SharedWorldRenderer {
  renderer: THREE.WebGLRenderer | null;
  attachCanvas(container: HTMLElement): void;
  detachCanvas(container?: HTMLElement): void;
  registerFrameLoop(callback: (now: number) => void): () => void;
}

const SharedWorldRendererContext = createContext<SharedWorldRenderer | null>(null);

/**
 * Owns the only WebGLRenderer used by the spatial world. Environment adapters
 * borrow its canvas and renderer while they build/dispose their own scene data.
 */
export function SharedWorldRendererProvider({ children }: { children: ReactNode }) {
  const controller = useWorldController();
  const holderRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const frameCallbackRef = useRef<((now: number) => void) | null>(null);
  const frameIdRef = useRef<number | null>(null);
  const [renderer, setRenderer] = useState<THREE.WebGLRenderer | null>(null);

  useLayoutEffect(() => {
    if (rendererRef.current) return;
    const instance = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      alpha: false,
      stencil: true,
      preserveDrawingBuffer: false,
    });
    instance.outputColorSpace = THREE.SRGBColorSpace;
    instance.toneMapping = THREE.ACESFilmicToneMapping;
    rendererRef.current = instance;
    setRenderer(instance);

    const tick = (now: number) => {
      frameIdRef.current = window.requestAnimationFrame(tick);
      frameCallbackRef.current?.(now);
    };
    frameIdRef.current = window.requestAnimationFrame(tick);

    const host: WorldRendererHost = {
      id: "radarme-shared-webgl-renderer",
      mount: (environment) => {
        if (environment.id) controller.markReady(environment.id);
      },
      unmount: () => {},
      applyCamera: () => {},
      resize: () => {},
      dispose: () => {
        if (frameIdRef.current !== null) {
          window.cancelAnimationFrame(frameIdRef.current);
          frameIdRef.current = null;
        }
        frameCallbackRef.current = null;
        rendererRef.current?.dispose();
        rendererRef.current = null;
      },
    };
    controller.attachHost(host);
    if (holderRef.current) holderRef.current.appendChild(instance.domElement);

    return () => {
      controller.detachHost();
      if (frameIdRef.current !== null) {
        window.cancelAnimationFrame(frameIdRef.current);
        frameIdRef.current = null;
      }
      frameCallbackRef.current = null;
      instance.dispose();
      rendererRef.current = null;
    };
  }, [controller]);

  const value = useMemo<SharedWorldRenderer>(
    () => ({
      renderer,
      attachCanvas(container) {
        const canvas = rendererRef.current?.domElement;
        if (!canvas) return;
        if (canvas.parentElement !== container) container.appendChild(canvas);
      },
      detachCanvas(container) {
        const canvas = rendererRef.current?.domElement;
        const holder = holderRef.current;
        if (!canvas || !holder) return;
        if (!container || canvas.parentElement === container) holder.appendChild(canvas);
      },
      registerFrameLoop(callback) {
        if (frameCallbackRef.current) {
          throw new Error("Only one active spatial stage may register a frame loop");
        }
        frameCallbackRef.current = callback;
        return () => {
          if (frameCallbackRef.current === callback) frameCallbackRef.current = null;
        };
      },
    }),
    [renderer],
  );

  return (
    <SharedWorldRendererContext.Provider value={value}>
      {children}
      <div
        ref={holderRef}
        aria-hidden="true"
        className="pointer-events-none fixed -left-[99999px] h-px w-px overflow-hidden"
      />
    </SharedWorldRendererContext.Provider>
  );
}

export function useSharedWorldRenderer(): SharedWorldRenderer {
  const value = useContext(SharedWorldRendererContext);
  if (!value)
    throw new Error("useSharedWorldRenderer must be used inside SharedWorldRendererProvider");
  return value;
}

export function configureSharedRenderer(renderer: THREE.WebGLRenderer, environment: EnvironmentId) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.autoClear = true;
  renderer.shadowMap.enabled = false;
  renderer.setRenderTarget(null);
  renderer.domElement.dataset.worldEnvironment = environment;
}
