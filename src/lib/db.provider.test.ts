import test from "node:test";
import assert from "node:assert/strict";

import { resolveDbProvider, validateSupabaseConfig } from "./db.provider";

const SUPABASE = {
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_" + "0123456789abcdefghijklmnop",
};

test("production requires an explicit provider", () => {
  const result = resolveDbProvider({
    env: { NODE_ENV: "production", ...SUPABASE },
    hasD1Binding: false,
    isWorkersRuntime: false,
  });
  assert.equal(result.ok, false);
  assert.match(result.ok === false ? result.error : "", /explicit database provider/i);
});

test("production selects supabase when explicitly configured", () => {
  const result = resolveDbProvider({
    env: { NODE_ENV: "production", RADARME_DB_PROVIDER: "supabase", ...SUPABASE },
    hasD1Binding: false,
    isWorkersRuntime: false,
  });
  assert.equal(result.ok, true);
  assert.equal(result.ok === true ? result.provider : "", "supabase");
});

test("production fails closed when supabase credentials are missing", () => {
  const result = resolveDbProvider({
    env: { NODE_ENV: "production", RADARME_DB_PROVIDER: "supabase" },
    hasD1Binding: false,
    isWorkersRuntime: false,
  });
  assert.equal(result.ok, false);
  assert.match(result.ok === false ? result.error : "", /SUPABASE_URL/);
});

test("production never falls back to the node store", () => {
  const result = resolveDbProvider({
    env: { NODE_ENV: "production", RADARME_DB_PROVIDER: "node" },
    hasD1Binding: false,
    isWorkersRuntime: false,
  });
  assert.equal(result.ok, false);
  assert.match(result.ok === false ? result.error : "", /not allowed in production/i);
});

test("production never selects d1", () => {
  const result = resolveDbProvider({
    env: { NODE_ENV: "production", RADARME_DB_PROVIDER: "d1" },
    hasD1Binding: true,
    isWorkersRuntime: false,
  });
  assert.equal(result.ok, false);
});

test("production rejects an unknown provider value", () => {
  const result = resolveDbProvider({
    env: { NODE_ENV: "production", RADARME_DB_PROVIDER: "sqlite" },
    hasD1Binding: false,
    isWorkersRuntime: false,
  });
  assert.equal(result.ok, false);
  assert.match(result.ok === false ? result.error : "", /not a supported provider/i);
});

test("development keeps the legacy auto order: d1, then supabase, then node", () => {
  const d1 = resolveDbProvider({
    env: { ...SUPABASE },
    hasD1Binding: true,
    isWorkersRuntime: false,
  });
  assert.equal(d1.ok === true ? d1.provider : "", "d1");

  const supabase = resolveDbProvider({
    env: { ...SUPABASE },
    hasD1Binding: false,
    isWorkersRuntime: false,
  });
  assert.equal(supabase.ok === true ? supabase.provider : "", "supabase");

  const node = resolveDbProvider({ env: {}, hasD1Binding: false, isWorkersRuntime: false });
  assert.equal(node.ok === true ? node.provider : "", "node");
});

test("development honours an explicit provider", () => {
  const node = resolveDbProvider({
    env: { RADARME_DB_PROVIDER: "node", ...SUPABASE },
    hasD1Binding: true,
    isWorkersRuntime: false,
  });
  assert.equal(node.ok === true ? node.provider : "", "node");
});

test("supabase url must be https", () => {
  const error = validateSupabaseConfig({
    url: "http://example.supabase.co",
    serviceRoleKey: "sb_secret_0123456789abcdefghijklmnop",
  });
  assert.match(error ?? "", /https/);
});

test("a truncated service-role key is rejected", () => {
  const error = validateSupabaseConfig({
    url: "https://example.supabase.co",
    serviceRoleKey: "short",
  });
  assert.match(error ?? "", /truncated/);
});
