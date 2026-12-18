import "@tanstack/react-start/server-only";

import { readSupabaseConfig } from "../db.provider";

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string, limit: number, windowSeconds: number, now?: Date): Promise<RateLimitDecision>;
}

type FetchLike = typeof fetch;

export function createSupabaseRateLimiter(config: {
  url: string;
  serviceRoleKey: string;
  fetchImpl?: FetchLike;
}): RateLimiter {
  const fetchImpl = config.fetchImpl ?? fetch;
  return {
    async check(key, limit, windowSeconds, now = new Date()) {
      const response = await fetchImpl(
        `${config.url.replace(/\/$/, "")}/rest/v1/rpc/check_rate_limit`,
        {
          method: "POST",
          headers: {
            apikey: config.serviceRoleKey,
            Authorization: `Bearer ${config.serviceRoleKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            p_key: key,
            p_limit: limit,
            p_window_seconds: windowSeconds,
            p_now: now.toISOString(),
          }),
        },
      );
      if (!response.ok) throw new Error("Shared rate-limit service unavailable");
      const body = (await response.json()) as RateLimitDecision;
      if (typeof body?.allowed !== "boolean") throw new Error("Invalid shared rate-limit response");
      return body;
    },
  };
}

export function createMemoryRateLimiter(): RateLimiter {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return {
    async check(key, limit, windowSeconds, now = new Date()) {
      const nowMs = now.getTime();
      const current = buckets.get(key);
      const resetAt =
        current && current.resetAt > nowMs ? current.resetAt : nowMs + windowSeconds * 1000;
      const count = current && current.resetAt > nowMs ? current.count + 1 : 1;
      buckets.set(key, { count, resetAt });
      return {
        allowed: count <= limit,
        remaining: Math.max(0, limit - count),
        retryAfterSeconds: Math.max(1, Math.ceil((resetAt - nowMs) / 1000)),
      };
    },
  };
}

let runtimeLimiter: RateLimiter | undefined;

/** Production is fail-closed on the shared Postgres limiter; local/test uses memory. */
export function getRuntimeRateLimiter(): RateLimiter {
  if (runtimeLimiter) return runtimeLimiter;
  const env = typeof process === "undefined" ? {} : process.env;
  const production = env.NODE_ENV === "production" || env.RADARME_ENV === "production";
  const supabase = readSupabaseConfig(env);
  if (production && !supabase)
    throw new Error("Shared rate limiting requires production Supabase configuration");
  runtimeLimiter = supabase ? createSupabaseRateLimiter(supabase) : createMemoryRateLimiter();
  return runtimeLimiter;
}
