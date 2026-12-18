import "@tanstack/react-start/server-only";

/**
 * Flutterwave Standard hosted checkout — server client.
 * =====================================================
 *
 * Docs: https://developer.flutterwave.com/docs/collections-inflow/flutterwave-standard
 *       https://developer.flutterwave.com/docs/transaction-verification
 *       https://developer.flutterwave.com/docs/webhooks
 *
 * Secrets come from the server environment only:
 *   FLW_SECRET_KEY     — Flutterwave secret key (test or live)
 *   FLW_WEBHOOK_HASH   — the secret hash configured in the Flutterwave dashboard
 *   RADARSTORE_PUBLIC_URL — public origin used for the redirect URL
 *
 * Nothing here is called unless FLW_SECRET_KEY is configured. The caller
 * checks `isFlutterwaveConfigured()` first and returns a clear
 * "payment not configured" state otherwise.
 */

const FLW_BASE = "https://api.flutterwave.com/v3";

function envValue(key: string): string {
  const g = globalThis as { __env__?: Record<string, unknown> };
  const fromGlobal = g.__env__?.[key];
  if (typeof fromGlobal === "string" && fromGlobal.trim()) return fromGlobal.trim();
  if (typeof process !== "undefined") {
    const v = process.env[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

export function flutterwaveSecretKey(): string {
  return envValue("FLW_SECRET_KEY");
}

export function flutterwaveWebhookHash(): string {
  return envValue("FLW_WEBHOOK_HASH");
}

export function isFlutterwaveConfigured(): boolean {
  return flutterwaveSecretKey().length > 0;
}

export function publicBaseUrl(): string {
  return envValue("RADARSTORE_PUBLIC_URL") || "http://127.0.0.1:3000";
}

export interface CreateCheckoutInput {
  txRef: string;
  /** NGN amount in kobo. Flutterwave expects major units (naira). */
  ngnKobo: number;
  customerEmail: string;
  customerName: string;
  redirectUrl: string;
  meta: Record<string, string | number>;
}

export interface CreateCheckoutResult {
  ok: boolean;
  link?: string;
  error?: string;
}

export async function createFlutterwaveCheckout(
  input: CreateCheckoutInput,
): Promise<CreateCheckoutResult> {
  const secret = flutterwaveSecretKey();
  if (!secret)
    return { ok: false, error: "Flutterwave is not configured (FLW_SECRET_KEY missing)." };

  const amountNaira = input.ngnKobo / 100;
  const body = {
    tx_ref: input.txRef,
    amount: amountNaira,
    currency: "NGN",
    redirect_url: input.redirectUrl,
    customer: { email: input.customerEmail, name: input.customerName },
    customizations: {
      title: "RADAR Wallet",
      description: "RADAR Coin purchase",
    },
    meta: input.meta,
  };

  try {
    const res = await fetch(`${FLW_BASE}/payments`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as {
      status?: string;
      message?: string;
      data?: { link?: string };
    };
    if (!res.ok || json.status !== "success" || !json.data?.link) {
      return { ok: false, error: json.message || `Flutterwave returned HTTP ${res.status}` };
    }
    return { ok: true, link: json.data.link };
  } catch (err) {
    return {
      ok: false,
      error: `Flutterwave request failed: ${err instanceof Error ? err.message : "unknown error"}`,
    };
  }
}

export interface VerifyTransactionResult {
  ok: boolean;
  status?: string;
  amount?: number;
  currency?: string;
  txRef?: string;
  transactionId?: number;
  error?: string;
}

export async function verifyFlutterwaveTransaction(
  transactionId: string | number,
): Promise<VerifyTransactionResult> {
  const secret = flutterwaveSecretKey();
  if (!secret) return { ok: false, error: "Flutterwave is not configured." };

  try {
    const res = await fetch(
      `${FLW_BASE}/transactions/${encodeURIComponent(String(transactionId))}/verify`,
      {
        headers: { Authorization: `Bearer ${secret}` },
      },
    );
    const json = (await res.json()) as {
      status?: string;
      message?: string;
      data?: {
        status?: string;
        amount?: number;
        currency?: string;
        tx_ref?: string;
        id?: number;
      };
    };
    if (!res.ok || json.status !== "success" || !json.data) {
      return { ok: false, error: json.message || `Flutterwave verify returned HTTP ${res.status}` };
    }
    return {
      ok: true,
      status: json.data.status,
      amount: json.data.amount,
      currency: json.data.currency,
      txRef: json.data.tx_ref,
      transactionId: json.data.id,
    };
  } catch (err) {
    return {
      ok: false,
      error: `Flutterwave verify failed: ${err instanceof Error ? err.message : "unknown error"}`,
    };
  }
}

/**
 * Verify the `verif-hash` header against the configured webhook secret hash.
 * Uses a constant-time comparison.
 */
export function verifyWebhookHash(headerValue: string | null | undefined): boolean {
  const expected = flutterwaveWebhookHash();
  if (!expected || !headerValue) return false;
  if (headerValue.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ headerValue.charCodeAt(i);
  }
  return diff === 0;
}
