/**
 * RADARMe — Guardian Resource Lifecycle Evidence
 * ==============================================
 *
 * Turns WorldResourceManager snapshots into maintenance warnings. Guardian
 * never creates a second renderer or animation loop — it only reads the
 * counters the shared renderer stack already records and flags evidence of
 * resource retention, budget pressure or renderer instability when
 * environments unload.
 *
 * This module is client-safe: it reads plain data, so it can be wired to a
 * WorldResourceManager in the browser and to recorded snapshots on the
 * server.
 */

import type { ResourceBudgets, ResourceSnapshot } from "@/lib/world/resourceManager";

export interface ResourceLifecycleWarning {
  check: string;
  severity: "P2" | "P3" | "P4";
  detail: string;
}

export interface ResourceLifecycleEvaluation {
  ok: boolean;
  warnings: ResourceLifecycleWarning[];
  evidence: {
    rendererInstances: number;
    animationLoops: number;
    disposedResources: number;
    contextLost: boolean;
    transitions: number;
    cacheEntries: number;
    cacheBytes: number;
  };
}

export function evaluateResourceLifecycle(
  snapshot: ResourceSnapshot,
  budgets: ResourceBudgets,
): ResourceLifecycleEvaluation {
  const warnings: ResourceLifecycleWarning[] = [];

  if (snapshot.rendererInstances > budgets.maxRenderers) {
    warnings.push({
      check: "renderer.instanceBudget",
      severity: "P2",
      detail: `${snapshot.rendererInstances} renderer instances exceed the budget of ${budgets.maxRenderers}`,
    });
  }
  if (snapshot.animationLoops > budgets.maxAnimationLoops) {
    warnings.push({
      check: "renderer.animationLoopBudget",
      severity: "P2",
      detail: `${snapshot.animationLoops} animation loops exceed the budget of ${budgets.maxAnimationLoops}`,
    });
  }
  if (snapshot.contextLost) {
    warnings.push({
      check: "renderer.contextLost",
      severity: "P2",
      detail: "WebGL context was reported lost without a recorded recovery",
    });
  }
  if (snapshot.cacheEntries > budgets.maxCacheEntries) {
    warnings.push({
      check: "assets.cacheEntryBudget",
      severity: "P3",
      detail: `${snapshot.cacheEntries} cached assets exceed the budget of ${budgets.maxCacheEntries}`,
    });
  }
  if (snapshot.cacheBytes > budgets.maxCacheBytes) {
    warnings.push({
      check: "assets.cacheByteBudget",
      severity: "P3",
      detail: `${snapshot.cacheBytes} cached asset bytes exceed the budget of ${budgets.maxCacheBytes}`,
    });
  }
  const transitionsWithDisposal = snapshot.disposedResources;
  if (snapshot.transitions > 0 && transitionsWithDisposal === 0) {
    warnings.push({
      check: "resources.disposalEvidence",
      severity: "P2",
      detail: `${snapshot.transitions} environment transitions recorded without any disposed resources`,
    });
  }

  return {
    ok: warnings.length === 0,
    warnings,
    evidence: {
      rendererInstances: snapshot.rendererInstances,
      animationLoops: snapshot.animationLoops,
      disposedResources: snapshot.disposedResources,
      contextLost: snapshot.contextLost,
      transitions: snapshot.transitions,
      cacheEntries: snapshot.cacheEntries,
      cacheBytes: snapshot.cacheBytes,
    },
  };
}
