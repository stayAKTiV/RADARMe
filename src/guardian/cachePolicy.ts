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
  reason: "stale" | "expired" | "overQuota";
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
