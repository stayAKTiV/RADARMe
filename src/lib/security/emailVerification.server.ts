import "@tanstack/react-start/server-only";

import { createHash, randomInt } from "node:crypto";

import { markEmailVerified } from "../users.server";
import { readSupabaseConfig } from "../db.provider";

export type VerificationDelivery =
  { ok: true; provider: string } | { ok: false; provider: string; reason: string };

export interface VerificationProvider {
  sendCode(input: { email: string; code: string }): Promise<VerificationDelivery>;
}

interface TokenRecord {
  userId: string;
  email: string;
  tokenHash: string;
  expiresAt: number;
  consumedAt?: number;
  /** Only set on the local test-double path, so a developer without an email
   * provider can still complete sign-up. Never set in production. */
  devCode?: string;
}

const localTokens = new Map<string, TokenRecord>();
const TOKEN_TTL_MS = 15 * 60 * 1000;
const CODE_LIMIT = 5;
const CODE_WINDOW_SECONDS = 15 * 60;

function env(): Record<string, string | undefined> {
  return typeof process === "undefined" ? {} : process.env;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function isProduction(): boolean {
  return env().NODE_ENV === "production" || env().RADARME_ENV === "production";
}

function config(): { url: string; key: string } | null {
  const value = readSupabaseConfig(env());
  return value ? { url: value.url, key: value.serviceRoleKey } : null;
}

function provider(): VerificationProvider {
  const url = env().RADARME_EMAIL_PROVIDER_URL?.trim();
  const token = env().RADARME_EMAIL_PROVIDER_TOKEN?.trim();
  if (url && token) {
    return {
      async sendCode(input) {
        const response = await fetch(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            to: input.email,
            template: "email-verification",
            code: input.code,
          }),
        });
        return response.ok
          ? { ok: true, provider: "configured-http" }
          : {
              ok: false,
              provider: "configured-http",
              reason: `provider-status-${response.status}`,
            };
      },
    };
  }

  return {
    async sendCode() {
      if (isProduction()) {
        return { ok: false, provider: "unconfigured", reason: "email-provider-not-configured" };
      }
      return { ok: true, provider: "local-test-double" };
    },
  };
}

async function insertSupabaseToken(record: TokenRecord, code: string): Promise<void> {
  const supabase = config();
  if (!supabase) return;
  const base = `${supabase.url}/rest/v1`;
  const headers = {
    apikey: supabase.key,
    Authorization: `Bearer ${supabase.key}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };
  const invalidate = await fetch(
    `${base}/email_verification_tokens?user_id=eq.${encodeURIComponent(record.userId)}&consumed_at=is.null`,
    { method: "PATCH", headers, body: JSON.stringify({ consumed_at: new Date().toISOString() }) },
  );
  if (!invalidate.ok) throw new Error("Could not rotate verification code");
  const response = await fetch(`${base}/email_verification_tokens`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      user_id: record.userId,
      token_hash: hashToken(code),
      expires_at: new Date(record.expiresAt).toISOString(),
    }),
  });
  if (!response.ok) throw new Error("Could not persist verification code");
}

export async function issueVerificationCode(input: {
  userId: string;
  email: string;
  limiter: {
    check(key: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean }>;
  };
  send?: VerificationProvider;
}): Promise<VerificationDelivery> {
  const decision = await input.limiter.check(
    `email-verification:${input.userId}`,
    CODE_LIMIT,
    CODE_WINDOW_SECONDS,
  );
  if (!decision.allowed)
    return { ok: false, provider: "rate-limit", reason: "verification-rate-limit" };
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const record: TokenRecord = {
    userId: input.userId,
    email: input.email,
    tokenHash: hashToken(code),
    expiresAt: Date.now() + TOKEN_TTL_MS,
  };
  if (config()) await insertSupabaseToken(record, code);
  else {
    record.devCode = code;
    localTokens.set(record.userId, record);
  }
  const delivery = await (input.send ?? provider()).sendCode({ email: input.email, code });
  if (!delivery.ok) {
    if (!config()) localTokens.delete(record.userId);
    throw new Error("Your account was created, but the verification email could not be sent.");
  }
  return delivery;
}

export async function confirmVerificationCode(input: {
  userId: string;
  code: string;
}): Promise<boolean> {
  if (!/^\d{6}$/.test(input.code)) return false;
  const supabase = config();
  if (supabase) {
    const response = await fetch(
      `${supabase.url}/rest/v1/email_verification_tokens?user_id=eq.${encodeURIComponent(input.userId)}&token_hash=eq.${hashToken(input.code)}&consumed_at=is.null&expires_at=gt.${encodeURIComponent(new Date().toISOString())}&select=id`,
      {
        method: "PATCH",
        headers: {
          apikey: supabase.key,
          Authorization: `Bearer ${supabase.key}`,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify({ consumed_at: new Date().toISOString() }),
      },
    );
    if (!response.ok || ((await response.json()) as unknown[]).length !== 1) return false;
  } else {
    const record = localTokens.get(input.userId);
    if (
      !record ||
      record.consumedAt ||
      record.expiresAt <= Date.now() ||
      record.tokenHash !== hashToken(input.code)
    ) {
      return false;
    }
    record.consumedAt = Date.now();
  }
  return markEmailVerified(input.userId);
}

export const verificationConstants = { TOKEN_TTL_MS, CODE_LIMIT, CODE_WINDOW_SECONDS } as const;

/**
 * Dev-only read-back of the pending code. With no email provider configured
 * there is nowhere the code could have been delivered, so showing it to the
 * signed-in developer is the honest alternative to a verification step that
 * can never be completed. Returns null in production and whenever tokens are
 * stored in Supabase rather than the local test-double.
 */
export async function readDevVerificationCode(userId: string): Promise<string | null> {
  if (isProduction() || config()) return null;
  const record = localTokens.get(userId);
  if (!record || record.consumedAt || record.expiresAt <= Date.now() || !record.devCode) {
    return null;
  }
  return record.devCode;
}
