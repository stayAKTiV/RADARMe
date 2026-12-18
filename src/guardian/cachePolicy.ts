/**
 * RADARMe — Guardian Cache & Cleanup Policy
 * =========================================
 *
 * Decides what Guardian may clean, and refuses everything else. The policy
 * distinguishes cache categories (browser, application, server, build, CDN,
 * temporary, asset, database-related) and treats some as never-cleanable:
 * user data, production records, migrations, source and credentials are never
 * cleanup targets.
 *
 * Cleanup always runs as a dry-run plan first; the deletion manifest it
 * produces is the only thing an executor may act on, and each candidate must
 * declare a known owner and an explicit safeToRemove flag.
 */

export type CacheCategory =
  "browser" | "application" | "server" | "build" | "cdn" | "temporary" | "asset" | "database";

export interface CacheStoreDescriptor {
  store: string;
  category: CacheCategory;
  entries: number;
  bytes?: number;
  /** Optional per-store quota in bytes. */
  quotaBytes?: number;
  oldestEntryAt?: string;
  ttlSeconds?: number;
}

export interface CacheInventoryReport {
  stores: CacheStoreDescriptor[];
  overQuota: string[];
  staleStores: string[];
  totalBytes: number;
}

export interface CleanupCandidate {
  store: string;
  key: string;
  category: CacheCategory;
  /** Known owner, e.g. `appCache.preloader` or `unknown`. */
  owner: string;
  /** Explicitly confirmed safe to remove by the owning subsystem. */
  safeToRemove: boolean;
  lastUsedAt?: string;
  expiresAt?: string;
}

export interface DeletionManifestEntry {
  store: string;
  key: string;
  reason: "stale" | "expired" | "overQuota" | "lru";
  /** Estimated bytes reclaimed by deleting this entry, when known. */
  bytes?: number;
}

export type CleanupPlanResult =
  | {
      ok: true;
      manifest: DeletionManifestEntry[];
      refused: Array<{ key: string; reason: string }>;
      dryRun: boolean;
    }
  | { ok: false; reason: string };

/** Categories Guardian must never clear as routine maintenance. */
const PROTECTED_CATEGORIES: readonly CacheCategory[] = ["database"];

const PROTECTED_KEY_PATTERNS = [
  /user/i,
  /session/i,
  /credential/i,
  /secret/i,
  /migration/i,
  /auth/i,
];

export interface CleanupOptions {
  /** Now, for expiry/staleness checks. Defaults to the current time. */
  now?: Date;
  /** Age beyond which a candidate counts as stale. */
  staleAfterSeconds?: number;
  /** Hard ceiling on manifest size per plan. */
  maxEntries?: number;
}

export class CacheMaintenancePolicy {
  private readonly staleAfterSeconds: number;
  private readonly maxEntries: number;

  constructor(options: CleanupOptions = {}) {
    this.staleAfterSeconds = options.staleAfterSeconds ?? 60 * 60 * 24 * 30;
    this.maxEntries = Math.max(1, options.maxEntries ?? 500);
  }

  inventory(stores: CacheStoreDescriptor[], now = new Date()): CacheInventoryReport {
    const overQuota = stores
      .filter((s) => s.quotaBytes !== undefined && (s.bytes ?? 0) > s.quotaBytes)
      .map((s) => s.store);
    const staleStores = stores
      .filter((s) => {
        if (s.ttlSeconds !== undefined) {
          return s.ttlSeconds <= 0;
        }
        if (s.oldestEntryAt === undefined) return false;
        const ageSeconds = (now.getTime() - Date.parse(s.oldestEntryAt)) / 1000;
        return ageSeconds > this.staleAfterSeconds;
      })
      .map((s) => s.store);
    return {
      stores,
      overQuota,
      staleStores,
      totalBytes: stores.reduce((sum, s) => sum + (s.bytes ?? 0), 0),
    };
  }

  /**
   * Builds a deletion manifest from candidates. The result is a dry-run plan:
   * nothing has been removed until an authorised executor applies the
   * manifest. Protected categories, unknown owners and unsafe candidates are
   * refused with reasons.
   */
  planCleanup(candidates: CleanupCandidate[], options: CleanupOptions = {}): CleanupPlanResult {
    const now = options.now ?? new Date();
    const manifest: DeletionManifestEntry[] = [];
    const refused: Array<{ key: string; reason: string }> = [];

    for (const candidate of candidates) {
      const label = `${candidate.store}:${candidate.key}`;
      if (PROTECTED_CATEGORIES.includes(candidate.category)) {
        refused.push({ key: label, reason: "protected_category" });
        continue;
      }
      if (PROTECTED_KEY_PATTERNS.some((p) => p.test(candidate.key))) {
        refused.push({ key: label, reason: "protected_key" });
        continue;
      }
      if (!candidate.owner || candidate.owner === "unknown") {
        refused.push({ key: label, reason: "unknown_owner" });
        continue;
      }
      if (!candidate.safeToRemove) {
        refused.push({ key: label, reason: "not_marked_safe" });
        continue;
      }
      let reason: DeletionManifestEntry["reason"] | undefined;
      if (candidate.expiresAt !== undefined) {
        if (Date.parse(candidate.expiresAt) <= now.getTime()) {
          reason = "expired";
        }
      } else if (candidate.lastUsedAt !== undefined) {
        const ageSeconds = (now.getTime() - Date.parse(candidate.lastUsedAt)) / 1000;
        if (ageSeconds > this.staleAfterSeconds) {
          reason = "stale";
        }
      } else {
        refused.push({ key: label, reason: "no_expiry_or_last_used" });
        continue;
      }
      if (reason) {
        if (manifest.length >= this.maxEntries) {
          return { ok: false, reason: "manifest_budget_exceeded" };
        }
        manifest.push({ store: candidate.store, key: candidate.key, reason });
      }
    }

    return { ok: true, manifest, refused, dryRun: true };
  }
}

/**
 * Quota recovery.
 * ===============
 *
 * Guardian does not clear caches wholesale. When a store is over quota the
 * planner computes exactly how much space must be recovered and selects
 * eligible entries in a fixed policy order:
 *
 *   1. expired entries
 *   2. stale entries (unused beyond the staleness window)
 *   3. least-recently-used entries
 *
 * Entries that are protected (category, key pattern, or explicit protection
 * flag), currently in active use, or whose owner is unknown are never
 * selected. The plan is always a dry-run manifest: nothing is deleted until
 * an authorised executor applies it, and the executor verifies afterwards.
 */

export type CacheEntryState = "active" | "stale" | "expired" | "protected" | "unknownOwner";

export interface CacheEntryDescriptor {
  store: string;
  key: string;
  category: CacheCategory;
  /** Known owner, e.g. `appCache.preloader` or `unknown`. */
  owner: string;
  bytes: number;
  state: CacheEntryState;
  lastUsedAt?: string;
  expiresAt?: string;
  /** Explicit protection marker from the owning subsystem. */
  isProtected?: boolean;
  /** True when an operation is currently reading or writing this entry. */
  activeUse?: boolean;
}

export interface QuotaRecoveryTarget {
  store: string;
  category: CacheCategory;
  quotaBytes: number;
  currentBytes: number;
}

export interface QuotaRecoveryPlan {
  ok: true;
  store: string;
  quotaBytes: number;
  currentBytes: number;
  /** Space that must be recovered to return the store within quota. */
  bytesToRecover: number;
  /** Space the selected manifest actually recovers. */
  estimatedRecoveredBytes: number;
  /** True when the plan falls short of the recovery target. */
  shortfall: boolean;
  manifest: DeletionManifestEntry[];
  skipped: Array<{ key: string; reason: string }>;
  dryRun: true;
}

export interface QuotaRecoveryOptions {
  now?: Date;
  maxEntries?: number;
  /** Age beyond which an entry counts as stale for recovery purposes. */
  staleAfterSeconds?: number;
}

export class CacheQuotaRecoveryPlanner {
  private readonly maxEntries: number;
  private readonly staleAfterSeconds: number;

  constructor(options: QuotaRecoveryOptions = {}) {
    this.maxEntries = Math.max(1, options.maxEntries ?? 500);
    this.staleAfterSeconds = Math.max(1, options.staleAfterSeconds ?? 60 * 60 * 24 * 30);
  }

  /**
   * Builds a dry-run recovery manifest for one over-quota store. Refuses
   * stores that are not over quota, protected categories, and any candidate
   * that is protected, active, or unowned.
   */
  planQuotaRecovery(
    target: QuotaRecoveryTarget,
    entries: readonly CacheEntryDescriptor[],
    options: QuotaRecoveryOptions = {},
  ): QuotaRecoveryPlan | { ok: false; reason: string } {
    const now = options.now ?? new Date();
    if (PROTECTED_CATEGORIES.includes(target.category)) {
      return { ok: false, reason: "protected_category" };
    }
    const bytesToRecover = target.currentBytes - target.quotaBytes;
    if (bytesToRecover <= 0) {
      return { ok: false, reason: "not_over_quota" };
    }

    const manifest: DeletionManifestEntry[] = [];
    const skipped: Array<{ key: string; reason: string }> = [];
    const eligible: Array<{
      entry: CacheEntryDescriptor;
      reason: DeletionManifestEntry["reason"] | undefined;
    }> = [];

    for (const entry of entries) {
      if (entry.store !== target.store) continue;

      const refuse = (reason: string): void => {
        skipped.push({ key: entry.key, reason });
      };

      if (entry.category !== target.category) {
        refuse("category_mismatch");
        continue;
      }
      if (entry.isProtected === true || entry.state === "protected") {
        refuse("protected_entry");
        continue;
      }
      if (entry.activeUse === true) {
        refuse("active_entry");
        continue;
      }
      if (!entry.owner || entry.owner === "unknown" || entry.state === "unknownOwner") {
        refuse("unknown_owner");
        continue;
      }
      if (PROTECTED_KEY_PATTERNS.some((p) => p.test(entry.key))) {
        refuse("protected_key");
        continue;
      }
      if (entry.bytes <= 0) {
        refuse("no_size_signal");
        continue;
      }

      let reason: DeletionManifestEntry["reason"] | undefined;
      if (entry.expiresAt !== undefined && !Number.isNaN(Date.parse(entry.expiresAt))) {
        if (Date.parse(entry.expiresAt) <= now.getTime()) reason = "expired";
      }
      if (
        !reason &&
        entry.lastUsedAt !== undefined &&
        !Number.isNaN(Date.parse(entry.lastUsedAt))
      ) {
        const ageSeconds = (now.getTime() - Date.parse(entry.lastUsedAt)) / 1000;
        if (ageSeconds > this.staleAfterSeconds) reason = "stale";
      }
      eligible.push({ entry, reason });
    }

    // Fixed policy order: expired first, then stale, then least-recently-used
    // for entries retained without expiry or staleness.
    const priority: Record<DeletionManifestEntry["reason"], number> = {
      expired: 0,
      stale: 1,
      lru: 2,
      overQuota: 3,
    };
    eligible.sort((a, b) => {
      const aRank = priority[a.reason ?? "lru"];
      const bRank = priority[b.reason ?? "lru"];
      if (aRank !== bRank) return aRank - bRank;
      const aUsed = a.entry.lastUsedAt ? Date.parse(a.entry.lastUsedAt) : Infinity;
      const bUsed = b.entry.lastUsedAt ? Date.parse(b.entry.lastUsedAt) : Infinity;
      return aUsed - bUsed;
    });

    let recovered = 0;
    for (const { entry, reason } of eligible) {
      if (recovered >= bytesToRecover) break;
      if (manifest.length >= this.maxEntries) {
        return { ok: false, reason: "manifest_budget_exceeded" };
      }
      manifest.push({
        store: entry.store,
        key: entry.key,
        reason: reason ?? "lru",
        bytes: entry.bytes,
      });
      recovered += entry.bytes;
    }

    return {
      ok: true,
      store: target.store,
      quotaBytes: target.quotaBytes,
      currentBytes: target.currentBytes,
      bytesToRecover,
      estimatedRecoveredBytes: recovered,
      shortfall: recovered < bytesToRecover,
      manifest,
      skipped,
      dryRun: true,
    };
  }
}
