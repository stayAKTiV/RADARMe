import "@tanstack/react-start/server-only";

/**
 * USD → NGN exchange-rate quotation service.
 * ==========================================
 *
 * Server-controlled. The browser never supplies the rate.
 *
 * Provider: an approved, documented FX endpoint configured by env:
 *   RADARSTORE_FX_URL   — JSON endpoint returning `{ rates: { NGN: number } }`
 *                         (default: https://open.er-api.com/v6/latest/USD)
 *   RADARSTORE_FX_SOURCE — label recorded on every transaction
 *                         (default: "open.er-api.com")
 *
 * If the provider is unreachable or returns no NGN rate, this returns
 * `{ ok: false }` — it never falls back to a fabricated rate. Checkout stays
 * disabled in that state.
 */

export const QUOTE_TTL_MS = 10 * 60 * 1000;

export interface FxQuote {
  ok: true;
  /** Integer kobo per USD (1 NGN = 100 kobo). */
  ngnKoboPerUsd: number;
  source: string;
  /** ISO timestamp of the rate observation. */
  timestamp: string;
  /** ISO timestamp after which the quote must be recalculated. */
  expiresAt: string;
}

export interface FxUnavailable {
  ok: false;
  reason: string;
}

export type FxResult = FxQuote | FxUnavailable;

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

export async function fetchUsdNgnQuote(now: Date = new Date()): Promise<FxResult> {
  const url = envValue("RADARSTORE_FX_URL") || "https://open.er-api.com/v6/latest/USD";
  const source = envValue("RADARSTORE_FX_SOURCE") || "open.er-api.com";

  let payload: unknown;
  try {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (!res.ok) return { ok: false, reason: `FX provider returned HTTP ${res.status}` };
    payload = await res.json();
  } catch (err) {
    return {
      ok: false,
      reason: `FX provider unreachable: ${err instanceof Error ? err.message : "unknown error"}`,
    };
  }

  const rates = (payload as { rates?: Record<string, unknown> } | null)?.rates;
  const ngn = rates && typeof rates.NGN === "number" ? rates.NGN : NaN;
  if (!Number.isFinite(ngn) || ngn <= 0) {
    return { ok: false, reason: "FX provider did not return a valid USD/NGN rate" };
  }

  // Convert to integer kobo per USD. Round to the nearest kobo.
  const ngnKoboPerUsd = Math.round(ngn * 100);
  if (!Number.isInteger(ngnKoboPerUsd) || ngnKoboPerUsd <= 0) {
    return { ok: false, reason: "FX rate could not be represented as integer kobo" };
  }

  const timestamp = now.toISOString();
  return {
    ok: true,
    ngnKoboPerUsd,
    source,
    timestamp,
    expiresAt: new Date(now.getTime() + QUOTE_TTL_MS).toISOString(),
  };
}
