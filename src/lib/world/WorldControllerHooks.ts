import { useContext, useEffect, useSyncExternalStore } from "react";
import { routeEntryForPath } from "@/config/environment/routeMap";
import { WorldControllerContext } from "./WorldControllerContextBase";
import type { EnvironmentId, WorldState } from "./types";
import type { WorldController } from "./worldController";

export function useWorldController(): WorldController {
  const controller = useContext(WorldControllerContext);
  if (!controller)
    throw new Error("useWorldController must be used inside WorldControllerProvider");
  return controller;
}

export function useWorldState(): WorldState {
  const controller = useWorldController();
  return useSyncExternalStore(
    (listener) => controller.subscribe(listener),
    () => controller.getState(),
    () => controller.getState(),
  );
}

export function useSyncWorldRoute(pathname: string): EnvironmentId {
  const controller = useWorldController();
  const environment = routeEntryForPath(pathname)?.roomId ?? "hallway";
  useEffect(() => {
    const transition = controller.getState().transition;
    if (transition?.to === environment) {
      if (transition.state === "preparing") controller.setTransitionState("transitioning");
      controller.completeTransition(transition.nonce);
      return;
    }
    if (transition && transition.to !== environment) controller.cancelTransition();
    controller.syncTo(environment);
  }, [controller, environment]);
  return environment;
}
