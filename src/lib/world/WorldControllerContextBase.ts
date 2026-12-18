import { createContext } from "react";
import type { WorldController } from "./worldController";

export const WorldControllerContext = createContext<WorldController | null>(null);
