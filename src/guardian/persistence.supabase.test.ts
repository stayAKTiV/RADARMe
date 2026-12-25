import test from "node:test";
import assert from "node:assert/strict";

import {
  createSupabaseGuardianStateStore,
  GuardianStateStoreError,
} from "./persistence.supabase.server";
import { serializeSnapshot, type GuardianSnapshot } from "./persistence";

const SNAPSHOT: GuardianSnapshot = {
  version: 2,
  savedAt: "2026-12-18T00:00:00.000Z",
  tasks: [],
  waivers: [],
  audit: [],
};

function recordingFetch(response: { status: number; body?: unknown }) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(response.body ?? []), {
      status: response.status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { impl, calls };
}

test("save upserts the snapshot through PostgREST with the service role", async () => {
  const { impl, calls } = recordingFetch({ status: 201 });
  const store = createSupabaseGuardianStateStore({
    url: "https://supabase.example",
    serviceRoleKey: "service-role-key-for-tests-123456",
    fetchImpl: impl,
  });
  await store.save(SNAPSHOT);
  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.ok(call.url.startsWith("https://supabase.example/rest/v1/guardian_state"));
  assert.equal(
    (call.init.headers as Record<string, string>).apikey,
    "service-role-key-for-tests-123456",
  );
  assert.match(
    String((call.init.headers as Record<string, string>)["Prefer"] ?? ""),
    /merge-duplicates/,
  );
  const body = JSON.parse(String(call.init.body)) as { id: string; snapshot: string };
  assert.equal(body.id, "guardian-singleton");
  assert.ok(body.snapshot.includes('"version": 2'));
});

test("load deserialises the stored snapshot strictly", async () => {
  const { impl } = recordingFetch({
    status: 200,
    body: [{ snapshot: serializeSnapshot(SNAPSHOT) }],
  });
  const store = createSupabaseGuardianStateStore({
    url: "https://supabase.example",
    serviceRoleKey: "service-role-key-for-tests-123456",
    fetchImpl: impl,
  });
  const loaded = await store.load();
  assert.ok(loaded);
  assert.equal(loaded?.version, 2);
});

test("a stored snapshot with an unsupported version refuses to load", async () => {
  const corrupted = serializeSnapshot(SNAPSHOT).replace('"version": 2', '"version": 1');
  const { impl } = recordingFetch({ status: 200, body: [{ snapshot: corrupted }] });
  const store = createSupabaseGuardianStateStore({
    url: "https://supabase.example",
    serviceRoleKey: "service-role-key-for-tests-123456",
    fetchImpl: impl,
  });
  await assert.rejects(() => store.load(), /unsupported version/);
});

test("a failed save raises a GuardianStateStoreError", async () => {
  const { impl } = recordingFetch({ status: 500 });
  const store = createSupabaseGuardianStateStore({
    url: "https://supabase.example",
    serviceRoleKey: "service-role-key-for-tests-123456",
    fetchImpl: impl,
  });
  await assert.rejects(
    () => store.save(SNAPSHOT),
    (error: unknown) => error instanceof GuardianStateStoreError,
  );
});

test("without configuration the store fails closed", () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    assert.throws(() => createSupabaseGuardianStateStore(), /SUPABASE_URL/);
  } finally {
    if (previousUrl !== undefined) process.env.SUPABASE_URL = previousUrl;
    if (previousKey !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }
});
