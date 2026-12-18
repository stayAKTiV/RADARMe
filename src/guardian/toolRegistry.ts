/**
 * RADARMe — Guardian Tool Registry
 * ================================
 *
 * The integrations Guardian is allowed to use, each with the permission level
 * its execution requires. The registry is the authorization surface: an
 * action not listed here cannot be attempted, and listed tools declare the
 * boundary (what they may touch) rather than acquiring rights at runtime.
 *
 * Only tools that exist in this repository today are registered. Integrations
 * that require credentials or infrastructure that is not yet provisioned are
 * deliberately absent — see docs/guardian/GUARDIAN_ARCHITECTURE.md for the
 * requirement list rather than pretending they exist.
 */

import type { PermissionLevel } from "./types";

export interface ToolDefinition {
  id: string;
  description: string;
  requiredPermission: PermissionLevel;
  /** What the tool may read or touch, phrased as a boundary. */
  boundary: string;
  /** How Guardian invokes it in this repository. */
  invocation: string;
}

export const GUARDIAN_TOOLS: readonly ToolDefinition[] = [
  {
    id: "contract-tests",
    description: "Runs the architecture contract suites (node scripts/run-contract-tests.mjs).",
    requiredPermission: "approvedExecution",
    boundary: "Read-only over src/; executes bundled suites on Node.",
    invocation: "npm run test:contract",
  },
  {
    id: "typecheck",
    description: "TypeScript project validation.",
    requiredPermission: "approvedExecution",
    boundary: "Read-only; no emit.",
    invocation: "npm run typecheck",
  },
  {
    id: "lint",
    description: "ESLint over the repository.",
    requiredPermission: "approvedExecution",
    boundary: "Read-only; reports violations.",
    invocation: "npm run lint",
  },
  {
    id: "production-build",
    description: "Vite production build of the RADARMe bundle.",
    requiredPermission: "approvedExecution",
    boundary: "Writes dist/ only; never deploys.",
    invocation: "npm run build",
  },
  {
    id: "playwright-e2e",
    description: "End-to-end browser tests of the built application.",
    requiredPermission: "approvedExecution",
    boundary: "Starts a local server; touches nothing outside the repo.",
    invocation: "npm run test:e2e",
  },
  {
    id: "repository-inspection",
    description: "Git status, log, diff and branch inspection.",
    requiredPermission: "observe",
    boundary: "Read-only git commands; no push, no rewrite.",
    invocation: "git <read-subcommand>",
  },
  {
    id: "ci-status-inspection",
    description: "Reads GitHub Actions run status for the repository.",
    requiredPermission: "observe",
    boundary: "Read-only gh CLI calls; no issue, PR or release writes.",
    invocation: "gh run list --repo stayAKTiV/RADARMe",
  },
  {
    id: "deploy-smoke",
    description: "HTTP smoke check of the Render deployment.",
    requiredPermission: "observe",
    boundary: "GET requests to the public service URL; no mutations.",
    invocation: "curl -fsS https://radarme.onrender.com/",
  },
];

export function findTool(id: string): ToolDefinition | undefined {
  return GUARDIAN_TOOLS.find((tool) => tool.id === id);
}
