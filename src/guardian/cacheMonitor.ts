/**
 * RADARMe — Guardian Cache Monitor & Cleanup Executor
 * ===================================================
 *
 * Connects Guardian to the actual RADARMe resource lifecycle. The monitor
 * turns live cache observations (entry counts, sizes, hit/miss/eviction
 * statistics, growth) into the policy-layer inventory report and flags growth
 * trends. The executor applies a dry-run cleanup manifest produced by
 * `CacheMaintenancePolicy`/`CacheQuotaRecoveryPlanner` — never raw key lists —
 * through an allowlisted per-store applier, then independently verifies the
 * effect with a second measurement. Nothing here can touch persistent
 * application data or user content: only stores explicitly registered as
 * cleanable by their owning subsystem can be applied, and the executor
 * refuses any manifest naming an unregistered store.
 */

import {
  CacheMaintenancePolicy,
  type CacheStoreDescriptor,
  type DeletionManifestEntry,
} from "./cachePolicy";

export interface CacheStoreObservation extends CacheStoreDescriptor {
  hits?: number;
  misses?: number;
  evictions?: number;
}

export interface CacheTrend {
  store: string;
  /** Entry growth per observation window; negative means shrinking. */
  growthPerWindow: number;
  windows: number;
}

export interface CacheMonitorReport {
  inventory: ReturnType<CacheMaintenancePolicy["inventory"]>;
  hitRate: Record<string, number | undefined>;
  growth: CacheTrend[];
}

export interface CacheMonitorObservation {
  at: string;
  stores: CacheStoreObservation[];
}

export class CacheMonitor {
  private readonly policy = new CacheMaintenancePolicy();
  private history: CacheMonitorObservation[] = [];

  observe(observation: CacheMonitorObservation): CacheMonitorReport {
    this.history.push(observation);
    if (this.history.length > 50) this.history = this.history.slice(-50);
    return this.report();
  }

  report(): CacheMonitorReport {
    const latest = this.history[this.history.length - 1];
    if (!latest) {
      return {
        inventory: this.policy.inventory([]),
        hitRate: {},
        growth: [],
      };
    }
    const hitRate: Record<string, number | undefined> = {};
    for (const store of latest.stores) {
      const total = (store.hits ?? 0) + (store.misses ?? 0);
      hitRate[store.store] = total > 0 ? (store.hits ?? 0) / total : undefined;
    }
    return {
      inventory: this.policy.inventory(latest.stores),
      hitRate,
      growth: this.growthTrends(),
    };
  }

  private growthTrends(): CacheTrend[] {
    if (this.history.length < 2) return [];
    const latest = this.history[this.history.length - 1];
    const first = this.history[0];
    const span = Math.max(1, this.history.length - 1);
    const trends: CacheTrend[] = [];
    for (const store of latest.stores) {
      const firstStore = first.stores.find((s) => s.store === store.store);
      if (!firstStore) continue;
      trends.push({
        store: store.store,
        growthPerWindow: (store.entries - firstStore.entries) / span,
        windows: span,
      });
    }
    return trends;
  }
}

export interface CleanupApplier {
  readonly store: string;
  /** Deletes exactly the named keys; returns the keys actually deleted. */
  delete(keys: readonly string[]): Promise<string[]>;
  /** After-measurement of the store. */
  measure(): Promise<CacheStoreDescriptor>;
}

export type CleanupExecutionResult =
  | {
      ok: true;
      store: string;
      deletedKeys: string[];
      beforeBytes: number;
      afterBytes: number;
      beforeEntries: number;
      afterEntries: number;
      verified: boolean;
    }
  | { ok: false; store: string; reason: string };

export class CacheCleanupExecutor {
  private readonly appliers = new Map<string, CleanupApplier>();

  registerApplier(applier: CleanupApplier): void {
    if (this.appliers.has(applier.store)) {
      throw new Error(`applier already registered for store: ${applier.store}`);
    }
    this.appliers.set(applier.store, applier);
  }

  registeredStores(): string[] {
    return [...this.appliers.keys()];
  }

  /**
   * Applies one store's manifest entries. Only registered (subsystem-
   * declared cleanable) stores are eligible; anything else is refused
   * without attempting any deletion. Verification re-measures the store and
   * requires the entry count to have dropped by at least the manifest size.
   */
  async apply(
    store: string,
    manifest: readonly DeletionManifestEntry[],
  ): Promise<CleanupExecutionResult> {
    const applier = this.appliers.get(store);
    if (!applier) {
      return { ok: false, store, reason: "store_not_registered_for_cleanup" };
    }
    const entries = manifest.filter((entry) => entry.store === store);
    if (entries.length === 0) {
      return { ok: false, store, reason: "manifest_empty_for_store" };
    }
    const before = await applier.measure();
    let deleted: string[] = [];
    try {
      deleted = await applier.delete(entries.map((entry) => entry.key));
    } catch (error) {
      return {
        ok: false,
        store,
        reason: `delete_failed:${error instanceof Error ? error.message : String(error)}`,
      };
    }
    const after = await applier.measure();
    const verified =
      after.entries <= before.entries - entries.length && (after.bytes ?? 0) <= (before.bytes ?? 0);
    return {
      ok: true,
      store,
      deletedKeys: deleted,
      beforeBytes: before.bytes ?? 0,
      afterBytes: after.bytes ?? 0,
      beforeEntries: before.entries,
      afterEntries: after.entries,
      verified,
    };
  }
}
