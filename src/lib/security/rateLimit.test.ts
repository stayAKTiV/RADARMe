import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryRateLimiter, createSupabaseRateLimiter } from "./rateLimit.server";

test("bounded limiter rejects after the configured limit and resets by window", async () => {
  const limiter = createMemoryRateLimiter();
  const first = await limiter.check("sign-in:artist@example.com", 2, 60, new Date(0));
  const second = await limiter.check("sign-in:artist@example.com", 2, 60, new Date(1_000));
  const third = await limiter.check("sign-in:artist@example.com", 2, 60, new Date(2_000));
  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
  assert.equal(third.allowed, false);
  const reset = await limiter.check("sign-in:artist@example.com", 2, 60, new Date(61_000));
  assert.equal(reset.allowed, true);
});

test("PostgREST limiter sends only the bounded RPC contract", async () => {
  let request: Request | undefined;
  const limiter = createSupabaseRateLimiter({
    url: "https://example.supabase.co",
    serviceRoleKey: "server-only-test-key-123456",
    fetchImpl: async (input, init) => {
      request = new Request(input, init);
      return new Response(JSON.stringify({ allowed: false, remaining: 0, retryAfterSeconds: 9 }), {
        status: 200,
      });
    },
  });
  const decision = await limiter.check("registration:ip", 3, 60, new Date(0));
  assert.equal(decision.allowed, false);
  assert.equal(new URL(request!.url).pathname, "/rest/v1/rpc/check_rate_limit");
  const body = (await request!.json()) as Record<string, unknown>;
  assert.deepEqual(body, {
    p_key: "registration:ip",
    p_limit: 3,
    p_window_seconds: 60,
    p_now: "1970-01-01T00:00:00.000Z",
  });
});
