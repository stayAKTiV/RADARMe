import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import type { WorldRendererHost } from "./types";
import { useWorldController } from "./WorldControllerHooks";
import { WorldResourceManager, type ResourceSnapshot } from "./resourceManager";
import { SharedWorldRendererContext, type SharedWorldRenderer } from "./SharedWorldRendererContext";

/**
 * Owns the only WebGLRenderer used by the spatial world. Environment adapters
 * borrow its canvas and renderer while they build/dispose their own scene data.
 */
export function SharedWorldRendererProvider({ children }: { children: ReactNode }) {
  const controller = useWorldController();
  const holderRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  // Route transitions can briefly keep the hallway alive while an overlay
  // stage mounts. Keep one RAF, but fan its timestamp out to each stage.
  const frameCallbacksRef = useRef(new Set<(now: number) => void>());
  const frameCallbacks = frameCallbacksRef.current;
  const frameIdRef = useRef<number | null>(null);
  const resourceManagerRef = useRef(new WorldResourceManager());
  const [renderer, setRenderer] = useState<THREE.WebGLRenderer | null>(null);
  const [resources, setResources] = useState<ResourceSnapshot>(
    resourceManagerRef.current.snapshot(),
  );

  useLayoutEffect(() => {
    if (rendererRef.current) return;
    const resourceManager = resourceManagerRef.current;
    const instance = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      alpha: false,
      stencil: true,
      preserveDrawingBuffer: false,
    });
    resourceManager.registerRenderer();
    instance.outputColorSpace = THREE.SRGBColorSpace;
    instance.toneMapping = THREE.ACESFilmicToneMapping;
    rendererRef.current = instance;
    setRenderer(instance);

    const tick = (now: number) => {
      frameIdRef.current = window.requestAnimationFrame(tick);
      for (const callback of [...frameCallbacks]) callback(now);
    };
    resourceManager.registerAnimationLoop();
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
        frameCallbacks.clear();
        resourceManager.disposeAnimationLoop();
        resourceManager.disposeRenderer();
        setResources(resourceManager.snapshot());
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
      frameCallbacks.clear();
      resourceManager.disposeAnimationLoop();
      resourceManager.disposeRenderer();
      setResources(resourceManager.snapshot());
      instance.dispose();
      rendererRef.current = null;
    };
  }, [controller, frameCallbacks]);

  const value = useMemo<SharedWorldRenderer>(
    () => ({
      renderer,
      resources,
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
        frameCallbacksRef.current.add(callback);
        return () => {
          frameCallbacksRef.current.delete(callback);
        };
      },
    }),
    [renderer, resources],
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
