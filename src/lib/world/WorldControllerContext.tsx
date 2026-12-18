import { useEffect, useMemo, type ReactNode } from "react";
import { createWorldController } from "./worldController";
import { WorldControllerContext } from "./WorldControllerContextBase";

export function WorldControllerProvider({ children }: { children: ReactNode }) {
  const controller = useMemo(() => createWorldController(), []);
  useEffect(() => () => controller.dispose(), [controller]);
  return (
    <WorldControllerContext.Provider value={controller}>{children}</WorldControllerContext.Provider>
  );
}
