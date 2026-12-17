import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";

import { readSession, SESSION_COOKIE } from "@/lib/session.server";
import {
  createCoinCheckout,
  getWalletSummary,
  purchaseService,
  verifyAndCredit,
  type CheckoutQuoteResult,
  type PurchaseResult,
  type VerifyResult,
  type WalletSummary,
} from "./wallet.service.server";

/**
 * RADAR Wallet server functions.
 * ==============================
 *
 * The only entry points from the browser. Every one resolves the signed-in
 * artist from the HttpOnly session cookie — the client never supplies a
 * userId, balance, price or exchange rate.
 */

async function requireUser() {
  const token = getCookie(SESSION_COOKIE);
  const verified = await readSession(token);
  if (!verified) throw new Error("Sign in to use your RADAR Wallet.");
  return verified.user;
}

export const getRadarWallet = createServerFn({ method: "GET" }).handler(
  async (): Promise<WalletSummary | { authenticated: false }> => {
    const token = getCookie(SESSION_COOKIE);
    const verified = await readSession(token);
    if (!verified) return { authenticated: false };
    return getWalletSummary(verified.user.id);
  },
);

export const createRadarCoinCheckout = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const coinMilli = (data as { coinMilli?: unknown })?.coinMilli;
    if (typeof coinMilli !== "number" || !Number.isInteger(coinMilli)) {
      throw new Error("Invalid coin amount.");
    }
    return { coinMilli };
  })
  .handler(async ({ data }): Promise<CheckoutQuoteResult> => {
    const user = await requireUser();
    return createCoinCheckout({
      userId: user.id,
      email: user.email,
      name: user.displayName || user.email,
      coinMilli: data.coinMilli,
    });
  });

export const verifyRadarCoinPayment = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const { reference, transactionId } = (data ?? {}) as {
      reference?: unknown;
      transactionId?: unknown;
    };
    if (typeof reference !== "string" || !reference) throw new Error("Missing payment reference.");
    if (typeof transactionId !== "string" && typeof transactionId !== "number") {
      throw new Error("Missing transaction id.");
    }
    return { reference, transactionId };
  })
  .handler(async ({ data }): Promise<VerifyResult> => {
    const user = await requireUser();
    return verifyAndCredit({
      reference: data.reference,
      transactionId: data.transactionId,
      userId: user.id,
    });
  });

export const purchaseRadarService = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    const { serviceId, idempotencyKey } = (data ?? {}) as {
      serviceId?: unknown;
      idempotencyKey?: unknown;
    };
    if (typeof serviceId !== "string" || !serviceId) throw new Error("Missing service id.");
    return {
      serviceId,
      idempotencyKey: typeof idempotencyKey === "string" ? idempotencyKey : undefined,
    };
  })
  .handler(async ({ data }): Promise<PurchaseResult> => {
    const user = await requireUser();
    return purchaseService({
      userId: user.id,
      serviceId: data.serviceId,
      idempotencyKey: data.idempotencyKey,
    });
  });
