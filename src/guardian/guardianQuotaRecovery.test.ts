import test from "node:test";
import assert from "node:assert/strict";
import {
  CacheMaintenancePolicy,
  CacheQuotaRecoveryPlanner,
  type CacheEntryDescriptor,
  type CacheStoreDescriptor,
} from "./cachePolicy";

const NOW = new Date("2026-12-18T12:00:00.000Z");

function entry(overrides: Partial<CacheEntryDescriptor> = {}): CacheEntryDescriptor {
  return {
    store: "media-cache",
    key: "asset-a",
    category: "asset",
    owner: "appCache.preloader",
    bytes: 100,
    state: "stale",
    lastUsedAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

test("inventory flags stores over quota and stale stores", () => {
  const policy = new CacheMaintenancePolicy();
  const stores: CacheStoreDescriptor[] = [
    { store: "media-cache", category: "asset", entries: 10, bytes: 500, quotaBytes: 400 },
    { store: "warm-images", category: "browser", entries: 5, bytes: 100 },
    {
      store: "old-tmp",
      category: "temporary",
      entries: 2,
      bytes: 10,
      oldestEntryAt: "2026-01-01T00:00:00.000Z",
    },
  ];
  const report = policy.inventory(stores, NOW);
  assert.deepEqual(report.overQuota, ["media-cache"]);
  assert.deepEqual(report.staleStores, ["old-tmp"]);
  assert.equal(report.totalBytes, 610);
});

test("quota recovery selects expired entries before stale, stale before LRU", () => {
  const planner = new CacheQuotaRecoveryPlanner({ now: NOW });
  const entries: CacheEntryDescriptor[] = [
    entry({
      key: "lru-fresh",
      lastUsedAt: "2026-12-17T00:00:00.000Z",
      state: "active",
      bytes: 300,
    }),
    entry({ key: "stale-one", bytes: 100 }),
    entry({
      key: "expired-one",
      expiresAt: "2026-12-01T00:00:00.000Z",
      lastUsedAt: "2026-12-17T00:00:00.000Z",
      state: "stale",
      bytes: 150,
    }),
    entry({ key: "stale-two", bytes: 100 }),
  ];
  const plan = planner.planQuotaRecovery(
    { store: "media-cache", category: "asset", quotaBytes: 100, currentBytes: 650 },
    entries,
    { now: NOW },
  );
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.equal(plan.bytesToRecover, 550);
  assert.deepEqual(
    plan.manifest.map((m) => `${m.key}:${m.reason}`),
    ["expired-one:expired", "stale-one:stale", "stale-two:stale", "lru-fresh:lru"],
  );
  assert.equal(plan.estimatedRecoveredBytes, 650);
  assert.equal(plan.shortfall, false);
  assert.equal(plan.dryRun, true);
});

test("quota recovery never selects protected, active or unknown-owner entries", () => {
  const planner = new CacheQuotaRecoveryPlanner({ now: NOW });
  const entries: CacheEntryDescriptor[] = [
    entry({ key: "user-session-data", owner: "auth.session", state: "stale" }),
    entry({ key: "protected-mark", isProtected: true, state: "stale" }),
    entry({ key: "in-flight", activeUse: true, state: "active" }),
    entry({ key: "mystery", owner: "unknown", state: "unknownOwner" }),
    entry({
      key: "unmarked",
      owner: "appCache.preloader",
      state: "stale",
      lastUsedAt: "2026-12-17T00:00:00.000Z",
    }),
  ];
  const plan = planner.planQuotaRecovery(
    { store: "media-cache", category: "asset", quotaBytes: 0, currentBytes: 600 },
    entries,
    { now: NOW },
  );
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.deepEqual(
    plan.manifest.map((m) => m.key),
    ["unmarked"],
  );
  assert.equal(plan.manifest[0].reason, "lru");
  assert.deepEqual(
    plan.skipped.map((s) => s.reason),
    ["protected_key", "protected_entry", "active_entry", "unknown_owner"],
  );
  assert.equal(plan.shortfall, true);
});

test("quota recovery stops once the recovery target is met", () => {
  const planner = new CacheQuotaRecoveryPlanner({ now: NOW });
  const entries: CacheEntryDescriptor[] = [
    entry({ key: "stale-big", bytes: 400 }),
    entry({ key: "stale-small", bytes: 50 }),
  ];
  const plan = planner.planQuotaRecovery(
    { store: "media-cache", category: "asset", quotaBytes: 250, currentBytes: 650 },
    entries,
    { now: NOW },
  );
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.equal(plan.bytesToRecover, 400);
  assert.deepEqual(
    plan.manifest.map((m) => m.key),
    ["stale-big"],
  );
  assert.equal(plan.estimatedRecoveredBytes, 400);
  assert.equal(plan.shortfall, false);
});

test("quota recovery refuses stores that are not over quota and protected categories", () => {
  const planner = new CacheQuotaRecoveryPlanner({ now: NOW });
  const notOver = planner.planQuotaRecovery(
    { store: "s", category: "asset", quotaBytes: 500, currentBytes: 400 },
    [],
    { now: NOW },
  );
  assert.equal(notOver.ok, false);
  if (!notOver.ok) assert.equal(notOver.reason, "not_over_quota");

  const database = planner.planQuotaRecovery(
    { store: "users", category: "database", quotaBytes: 0, currentBytes: 999 },
    [],
    { now: NOW },
  );
  assert.equal(database.ok, false);
  if (!database.ok) assert.equal(database.reason, "protected_category");
});

test("routine cleanup planning still refuses unsafe candidates", () => {
  const policy = new CacheMaintenancePolicy();
  const plan = policy.planCleanup(
    [
      {
        store: "media-cache",
        key: "session-cache",
        category: "browser",
        owner: "auth",
        safeToRemove: true,
        lastUsedAt: "2026-01-01T00:00:00.000Z",
      },
      {
        store: "media-cache",
        key: "old-asset",
        category: "asset",
        owner: "appCache.preloader",
        safeToRemove: true,
        lastUsedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    { now: NOW },
  );
  assert.ok(plan.ok);
  if (!plan.ok) return;
  assert.deepEqual(
    plan.manifest.map((m) => m.key),
    ["old-asset"],
  );
  assert.equal(plan.refused[0].reason, "protected_key");
});
