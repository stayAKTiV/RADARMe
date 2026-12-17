import "@tanstack/react-start/server-only";

/**
 * RADAR Wallet — server-side business logic.
 * ==========================================
 *
 * Every authoritative calculation lives here: coin cost, balance check,
 * atomic debit + order creation, checkout quotation, payment verification and
 * idempotent crediting. The browser only ever receives results.
 */

import { getService } from "./catalog";
import {
  balanceMilli,
  entriesForUser,
  hasCompletedOrderDebit,
  hasCompletedPayment,
  newId,
  newReference,
  ordersForUser,
  type LedgerEntry,
  type WalletOrder,
} from "./wallet.core";
import { mutateWallet, readWallet } from "./wallet.store.server";
import { fetchUsdNgnQuote, QUOTE_TTL_MS } from "./fx.server";
import {
  createFlutterwaveCheckout,
  isFlutterwaveConfigured,
  publicBaseUrl,
  verifyFlutterwaveTransaction,
} from "./flutterwave.server";
import { usdCentsToNgnKobo } from "./coins";

export interface WalletSummary {
  authenticated: true;
  balanceMilli: number;
  usdCents: number;
  entries: LedgerEntry[];
  orders: WalletOrder[];
  paymentConfigured: boolean;
}

export function getWalletSummary(userId: string): WalletSummary {
  const data = readWallet();
  const bal = balanceMilli(data, userId);
  return {
    authenticated: true,
    balanceMilli: bal,
    usdCents: Math.floor(bal / 4),
    entries: entriesForUser(data, userId),
    orders: ordersForUser(data, userId),
    paymentConfigured: isFlutterwaveConfigured(),
  };
}

export interface CheckoutQuoteResult {
  ok: boolean;
  error?: string;
  reference?: string;
  coinMilli?: number;
  usdCents?: number;
  ngnKobo?: number;
  fxRateKoboPerUsd?: number;
  fxSource?: string;
  fxTimestamp?: string;
  quoteExpiresAt?: string;
  checkoutUrl?: string;
}

/**
 * Create a pending checkout: snapshot the FX rate, compute the NGN amount,
 * persist the pending record, then create the Flutterwave hosted checkout.
 */
export async function createCoinCheckout(input: {
  userId: string;
  email: string;
  name: string;
  coinMilli: number;
}): Promise<CheckoutQuoteResult> {
  if (!Number.isInteger(input.coinMilli) || input.coinMilli <= 0) {
    return { ok: false, error: "Choose a positive number of RADAR Coins." };
  }
  if (input.coinMilli % 4 !== 0) {
    return { ok: false, error: "Coin amount must be an exact number of USD cents." };
  }
  if (!isFlutterwaveConfigured()) {
    return {
      ok: false,
      error:
        "Card checkout is not configured yet. Set FLW_SECRET_KEY and FLW_WEBHOOK_HASH on the server to enable it.",
    };
  }

  const fx = await fetchUsdNgnQuote();
  if (!fx.ok) {
    return { ok: false, error: `Exchange rate unavailable: ${fx.reason}` };
  }

  const usdCents = input.coinMilli / 4;
  const ngnKobo = usdCentsToNgnKobo(usdCents, fx.ngnKoboPerUsd);
  const reference = newReference("RADARCOIN");
  const now = new Date().toISOString();

  await mutateWallet((data) => {
    data.checkouts.push({
      reference,
      userId: input.userId,
      coinMilli: input.coinMilli,
      usdCents,
      ngnKobo,
      fxRateKoboPerUsd: fx.ngnKoboPerUsd,
      fxSource: fx.source,
      fxTimestamp: fx.timestamp,
      quoteExpiresAt: fx.expiresAt,
      status: "pending",
      createdAt: now,
      updatedAt: now,
    });
  });

  const checkout = await createFlutterwaveCheckout({
    txRef: reference,
    ngnKobo,
    customerEmail: input.email,
    customerName: input.name,
    redirectUrl: `${publicBaseUrl()}/market?wallet=return&ref=${encodeURIComponent(reference)}`,
    meta: {
      userId: input.userId,
      coinMilli: input.coinMilli,
      usdCents,
    },
  });

  if (!checkout.ok || !checkout.link) {
    await mutateWallet((data) => {
      const c = data.checkouts.find((x) => x.reference === reference);
      if (c) {
        c.status = "failed";
        c.updatedAt = new Date().toISOString();
      }
    });
    return { ok: false, error: checkout.error || "Could not create checkout." };
  }

  return {
    ok: true,
    reference,
    coinMilli: input.coinMilli,
    usdCents,
    ngnKobo,
    fxRateKoboPerUsd: fx.ngnKoboPerUsd,
    fxSource: fx.source,
    fxTimestamp: fx.timestamp,
    quoteExpiresAt: fx.expiresAt,
    checkoutUrl: checkout.link,
  };
}

export interface VerifyResult {
  ok: boolean;
  credited?: boolean;
  error?: string;
  coinMilli?: number;
}

/**
 * Verify a Flutterwave transaction and credit the wallet idempotently.
 *
 * Checks: reference exists, belongs to the user, status successful, currency
 * NGN, amount matches the snapshot. Duplicate calls are no-ops.
 */
export async function verifyAndCredit(input: {
  reference: string;
  transactionId: string | number;
  userId?: string;
}): Promise<VerifyResult> {
  const data = readWallet();
  const checkout = data.checkouts.find((c) => c.reference === input.reference);
  if (!checkout) return { ok: false, error: "Unknown payment reference." };
  if (input.userId && checkout.userId !== input.userId) {
    return { ok: false, error: "This payment does not belong to your account." };
  }
  if (hasCompletedPayment(data, input.reference)) {
    return { ok: true, credited: false, coinMilli: checkout.coinMilli };
  }

  const verified = await verifyFlutterwaveTransaction(input.transactionId);
  if (!verified.ok) return { ok: false, error: verified.error || "Verification failed." };
  if (verified.status !== "successful") {
    return { ok: false, error: `Payment status is ${verified.status || "unknown"}.` };
  }
  if (verified.currency !== "NGN") {
    return { ok: false, error: `Unexpected currency: ${verified.currency}` };
  }
  if (verified.txRef !== input.reference) {
    return { ok: false, error: "Transaction reference mismatch." };
  }
  const expectedNaira = checkout.ngnKobo / 100;
  if (typeof verified.amount !== "number" || Math.abs(verified.amount - expectedNaira) > 0.01) {
    return { ok: false, error: "Transaction amount does not match the quotation." };
  }

  const now = new Date().toISOString();
  await mutateWallet((d) => {
    if (hasCompletedPayment(d, input.reference)) return;
    const c = d.checkouts.find((x) => x.reference === input.reference);
    if (!c) return;
    c.status = "completed";
    c.updatedAt = now;
    d.entries.push({
      id: newId("led"),
      userId: c.userId,
      kind: "coin_purchase",
      deltaMilli: c.coinMilli,
      status: "completed",
      description: `RADAR Coin purchase · ${c.coinMilli / 1000} coins`,
      paymentReference: c.reference,
      usdCents: c.usdCents,
      ngnKobo: c.ngnKobo,
      fxRateKoboPerUsd: c.fxRateKoboPerUsd,
      fxSource: c.fxSource,
      fxTimestamp: c.fxTimestamp,
      createdAt: now,
      updatedAt: now,
    });
  });

  return { ok: true, credited: true, coinMilli: checkout.coinMilli };
}

export interface PurchaseResult {
  ok: boolean;
  error?: string;
  code?: "INSUFFICIENT_BALANCE" | "CUSTOM_QUOTE" | "UNKNOWN_SERVICE" | "DUPLICATE";
  requiredMilli?: number;
  availableMilli?: number;
  shortfallMilli?: number;
  order?: WalletOrder;
}

/**
 * Atomic service purchase: verify balance, debit the wallet, create the order
 * and record the ledger entry in one serialised mutation. A retry with the
 * same idempotency key returns the existing order instead of debiting twice.
 */
export async function purchaseService(input: {
  userId: string;
  serviceId: string;
  idempotencyKey?: string;
}): Promise<PurchaseResult> {
  const service = getService(input.serviceId);
  if (!service) return { ok: false, code: "UNKNOWN_SERVICE", error: "Unknown service." };
  if (service.customQuote || service.coinMilli === null) {
    return {
      ok: false,
      code: "CUSTOM_QUOTE",
      error: "This service is quoted after review. Submit an enquiry instead.",
    };
  }
  const cost = service.coinMilli;

  return mutateWallet((data) => {
    if (input.idempotencyKey) {
      const existing = data.orders.find(
        (o) => o.userId === input.userId && o.reference === input.idempotencyKey,
      );
      if (existing) return { ok: true, order: existing };
    }

    const available = balanceMilli(data, input.userId);
    if (available < cost) {
      return {
        ok: false,
        code: "INSUFFICIENT_BALANCE" as const,
        error: "Insufficient RADAR Coins.",
        requiredMilli: cost,
        availableMilli: available,
        shortfallMilli: cost - available,
      };
    }

    const now = new Date().toISOString();
    const orderRef = input.idempotencyKey || newReference("RADARORD");
    if (hasCompletedOrderDebit(data, orderRef)) {
      const existing = data.orders.find((o) => o.reference === orderRef);
      if (existing) return { ok: true, order: existing };
    }

    const ledgerId = newId("led");
    const orderId = newId("ord");

    data.entries.push({
      id: ledgerId,
      userId: input.userId,
      kind: "service_debit",
      deltaMilli: -cost,
      status: "completed",
      description: `Service purchase · ${service.name}`,
      orderReference: orderRef,
      serviceId: service.id,
      usdCents: service.pricing.kind === "custom" ? undefined : service.pricing.usdCents,
      createdAt: now,
      updatedAt: now,
    });

    const order: WalletOrder = {
      id: orderId,
      reference: orderRef,
      userId: input.userId,
      serviceId: service.id,
      serviceName: service.name,
      usdCents: service.pricing.kind === "custom" ? 0 : service.pricing.usdCents,
      coinMilli: cost,
      status: "paid",
      ledgerEntryId: ledgerId,
      createdAt: now,
      updatedAt: now,
    };
    data.orders.push(order);
    return { ok: true, order };
  });
}

export { QUOTE_TTL_MS };
