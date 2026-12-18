import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { routeEntryForPath } from "@/config/environment/routeMap";
import { createWorldController, type WorldController } from "./worldController";
import type { EnvironmentId, WorldState } from "./types";

const WorldControllerContext = createContext<WorldController | null>(null);

export function WorldControllerProvider({ children }: { children: ReactNode }) {
  const controller = useMemo(() => createWorldController(), []);
  useEffect(() => () => controller.dispose(), [controller]);
  return (
    <WorldControllerContext.Provider value={controller}>{children}</WorldControllerContext.Provider>
  );
}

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

/** Synchronize deep links and ordinary route changes without remounting the shell. */
export function useSyncWorldRoute(pathname: string): EnvironmentId {
  const controller = useWorldController();
  const environment = routeEntryForPath(pathname)?.roomId ?? "hallway";
  useEffect(() => {
    const state = controller.getState();
    const transition = state.transition;

    // A route change is the router-side completion signal for a spatial
    // transition. Advance the controller before completing it so a direct
    // route activation cannot skip the validated lifecycle.
    if (transition?.to === environment) {
      if (transition.state === "preparing") controller.setTransitionState("transitioning");
      controller.completeTransition(transition.nonce);
      return;
    }

    // Browser back/forward or a hard link may invalidate a pending spatial
    // request. Release the lock and let syncTo establish the recovered state.
    if (transition && transition.to !== environment) controller.cancelTransition();
    controller.syncTo(environment);
  }, [controller, environment]);
  return environment;
}
