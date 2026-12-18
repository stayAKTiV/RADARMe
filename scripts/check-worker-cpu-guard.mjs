/**
 * CI guard: fail the build if a module reachable from the root route starts
 * doing scrypt work at import time, or if the Worker config loses the
 * static-assets / observability settings that keep CPU within the free tier.
 *
 *   node scripts/check-worker-cpu-guard.mjs
 */
import { readFileSync, existsSync } from "node:fs";

const failures = [];

// 1. No top-level scryptSync call in password.ts (must be lazy).
const passwordPath = "src/lib/password.ts";
if (existsSync(passwordPath)) {
  const src = readFileSync(passwordPath, "utf8");
  const topLevelScrypt = /^(?!\s*(?:\/\/|\*)).*scryptSync\(/m.test(
    src.replace(/function\s+\w+\([^)]*\)[^{]*\{[\s\S]*?\n\}/g, ""),
  );
  if (topLevelScrypt) {
    failures.push(
      "src/lib/password.ts runs scryptSync at module load; keep DUMMY_HASH lazy so cold starts do not pay scrypt CPU.",
    );
  }
  if (/const\s+SCRYPT_N\s*=\s*(\d+)/.test(src)) {
    const n = Number(RegExp.$1);
    if (n > 8192) {
      failures.push(`SCRYPT_N=${n} is too high for the Workers free-tier 10 ms CPU limit (keep <= 8192).`);
    }
  }
}

// 2. wrangler.json must keep static assets bypassing the Worker and observability on.
const wranglerPath = "wrangler.json";
if (existsSync(wranglerPath)) {
  const cfg = JSON.parse(readFileSync(wranglerPath, "utf8"));
  if (!cfg.assets || cfg.assets.run_worker_first !== false) {
    failures.push('wrangler.json must set assets.run_worker_first=false so static files bypass the Worker.');
  }
  if (!cfg.observability?.enabled) {
    failures.push("wrangler.json must keep observability.enabled=true to measure Worker CPU.");
  }
}

// 3. The D1 store must not run DDL on every isolate start.
const storePath = "src/lib/users.store.ts";
if (existsSync(storePath)) {
  const src = readFileSync(storePath, "utf8");
  if (/ensureSchema\s*\(/.test(src)) {
    failures.push("src/lib/users.store.ts still calls ensureSchema(); schema belongs in migrations/.");
  }
}

if (failures.length > 0) {
  console.error("Worker CPU guard failed:\n - " + failures.join("\n - "));
  process.exit(1);
}
console.log("Worker CPU guard passed.");
