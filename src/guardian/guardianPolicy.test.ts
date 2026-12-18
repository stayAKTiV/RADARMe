import test from "node:test";
import assert from "node:assert/strict";
import {
  CacheMaintenancePolicy,
  type CacheStoreDescriptor,
  type CleanupCandidate,
} from "./cachePolicy";
import { classifyHealthSeverity, evaluateHealth, respondToSeverity } from "./health";

const NOW = new Date("2026-12-18T00:00:00.000Z");

function store(overrides: Partial<CacheStoreDescriptor> = {}): CacheStoreDescriptor {
  return {
    store: "appCache.rooms",
    category: "application",
    entries: 10,
    bytes: 1024,
    ...overrides,
  };
}

function candidate(overrides: Partial<CleanupCandidate> = {}): CleanupCandidate {
  return {
    store: "build-cache",
    key: "vite-deps-2026-12-01",
    category: "build",
    owner: "vite",
    safeToRemove: true,
    lastUsedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

test("inventory flags stores over quota and stale stores", () => {
  const policy = new CacheMaintenancePolicy();
  const report = policy.inventory(
    [
      store({ store: "ok", quotaBytes: 2048 }),
      store({ store: "over", bytes: 4096, quotaBytes: 2048 }),
      store({ store: "stale", oldestEntryAt: "2026-01-01T00:00:00.000Z" }),
    ],
    NOW,
  );
  assert.deepEqual(report.overQuota, ["over"]);
  assert.deepEqual(report.staleStores, ["stale"]);
  assert.equal(report.totalBytes, 1024 + 4096 + 1024);
});

test("planCleanup keeps expired and stale candidates, refuses everything else", () => {
  const policy = new CacheMaintenancePolicy({ staleAfterSeconds: 60 * 60 * 24 * 7 });
  const plan = policy.planCleanup(
    [
      candidate({
        key: "expired-tmp",
        expiresAt: "2026-12-01T00:00:00.000Z",
        lastUsedAt: undefined,
      }),
      candidate({ key: "stale-build", lastUsedAt: "2026-11-01T00:00:00.000Z" }),
      candidate({ key: "recent-build", lastUsedAt: "2026-12-17T00:00:00.000Z" }),
    ],
    { now: NOW },
  );
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.deepEqual(
    plan.manifest.map((e) => `${e.store}:${e.key}:${e.reason}`),
    ["build-cache:expired-tmp:expired", "build-cache:stale-build:stale"],
  );
  const recent = `${"build-cache"}:recent-build`;
  assert.equal(
    plan.manifest.some((e) => `${e.store}:${e.key}` === recent),
    false,
  );
  assert.equal(
    plan.refused.some((r) => r.key === recent),
    false,
  );
  assert.equal(plan.dryRun, true);
});

test("planCleanup never touches protected categories or user-data-shaped keys", () => {
  const policy = new CacheMaintenancePolicy();
  const plan = policy.planCleanup(
    [
      candidate({ store: "d1-users", key: "sessions", category: "database", owner: "d1" }),
      candidate({
        store: "local",
        key: "user-preferences",
        owner: "appCache",
        lastUsedAt: "2026-01-01T00:00:00.000Z",
      }),
      candidate({
        store: "local",
        key: "auth-tokens",
        owner: "session",
        lastUsedAt: "2026-01-01T00:00:00.000Z",
      }),
    ],
    { now: NOW },
  );
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.manifest.length, 0);
  assert.deepEqual(plan.refused.map((r) => r.reason).sort(), [
    "protected_category",
    "protected_key",
    "protected_key",
  ]);
});

test("planCleanup refuses unknown owners and unsafe candidates", () => {
  const policy = new CacheMaintenancePolicy();
  const plan = policy.planCleanup(
    [candidate({ key: "a", owner: "unknown" }), candidate({ key: "b", safeToRemove: false })],
    { now: NOW },
  );
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.manifest.length, 0);
  assert.deepEqual(
    plan.refused.map((r) => r.reason),
    ["unknown_owner", "not_marked_safe"],
  );
});

test("manifest size is bounded", () => {
  const policy = new CacheMaintenancePolicy({ maxEntries: 2 });
  const plan = policy.planCleanup(
    [
      candidate({ key: "1", expiresAt: "2026-01-01T00:00:00.000Z", lastUsedAt: undefined }),
      candidate({ key: "2", expiresAt: "2026-01-01T00:00:00.000Z", lastUsedAt: undefined }),
      candidate({ key: "3", expiresAt: "2026-01-01T00:00:00.000Z", lastUsedAt: undefined }),
    ],
    { now: NOW },
  );
  assert.equal(plan.ok, false);
  if (!plan.ok) assert.equal(plan.reason, "manifest_budget_exceeded");
});

test("health severity ranks data-integrity and auth threats as P0", () => {
  assert.equal(classifyHealthSeverity("auth failures", "spike in unauthorized attempts"), "P0");
  assert.equal(classifyHealthSeverity("database connection"), "P1");
  assert.equal(classifyHealthSeverity("render memory trend"), "P2");
  assert.equal(classifyHealthSeverity("cache growth"), "P3");
  assert.equal(classifyHealthSeverity("something vague"), "P4");
});

test("response policy bounds autonomy by severity", () => {
  const p0 = respondToSeverity("P0");
  assert.equal(p0.autoRecoveryPermitted, false);
  assert.equal(p0.requiresOwnerApproval, true);
  assert.equal(p0.containment, "protectiveContainment");

  const p2 = respondToSeverity("P2");
  assert.equal(p2.autoRecoveryPermitted, true);
  assert.equal(p2.requiresOwnerApproval, false);
  assert.equal(p2.incidentRequired, false);
});

test("evaluateHealth reports the worst failing check and a healthy baseline", () => {
  const failing = evaluateHealth([
    { check: "cache growth", ok: false, at: "t" },
    { check: "database connection", ok: false, at: "t" },
    { check: "renderer lifecycle", ok: true, at: "t" },
  ]);
  assert.equal(failing.healthy, false);
  assert.equal(failing.worstSeverity, "P1");
  assert.equal(failing.responses[0].check, "database connection");

  const healthy = evaluateHealth([{ check: "api", ok: true, at: "t" }]);
  assert.equal(healthy.healthy, true);
  assert.equal(healthy.worstSeverity, "P4");
  assert.deepEqual(healthy.responses, []);
});
