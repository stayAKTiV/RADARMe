/**
 * RADAR Wallet — pure ledger core.
 * =================================
 *
 * All amounts are integer milli-coins. A wallet balance is always derived from
 * the append-only ledger; it is never stored as a mutable number.
 */

export type LedgerKind =
  "coin_purchase" | "coin_credit" | "service_debit" | "refund" | "reversal" | "admin_adjustment";

export type LedgerStatus = "pending" | "completed" | "failed" | "reversed";

export interface LedgerEntry {
  id: string;
  userId: string;
  kind: LedgerKind;
  /** Signed milli-coins: positive credits the wallet, negative debits it. */
  deltaMilli: number;
  status: LedgerStatus;
  description: string;
  /** Payment provider reference (Flutterwave tx_ref) when applicable. */
  paymentReference?: string;
  /** Order reference when applicable. */
  orderReference?: string;
  /** Service id when applicable. */
  serviceId?: string;
  /** USD reference value in cents, preserved exactly. */
  usdCents?: number;
  /** NGN amount charged in kobo, preserved exactly. */
  ngnKobo?: number;
  /** Exchange rate snapshot: kobo per USD. */
  fxRateKoboPerUsd?: number;
  fxSource?: string;
  fxTimestamp?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WalletOrder {
  id: string;
  reference: string;
  userId: string;
  serviceId: string;
  serviceName: string;
  usdCents: number;
  coinMilli: number;
  status: "pending" | "paid" | "fulfilled" | "cancelled";
  ledgerEntryId: string;
  createdAt: string;
  updatedAt: string;
}

export interface PendingCheckout {
  reference: string;
  userId: string;
  coinMilli: number;
  usdCents: number;
  ngnKobo: number;
  fxRateKoboPerUsd: number;
  fxSource: string;
  fxTimestamp: string;
  quoteExpiresAt: string;
  status: "pending" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
}

export interface WalletData {
  entries: LedgerEntry[];
  orders: WalletOrder[];
  checkouts: PendingCheckout[];
}

export function emptyWalletData(): WalletData {
  return { entries: [], orders: [], checkouts: [] };
}

/** Available balance in milli-coins: sum of completed entries. */
export function balanceMilli(data: WalletData, userId: string): number {
  let total = 0;
  for (const e of data.entries) {
    if (e.userId !== userId) continue;
    if (e.status !== "completed") continue;
    total += e.deltaMilli;
  }
  return total;
}

export function entriesForUser(data: WalletData, userId: string): LedgerEntry[] {
  return data.entries
    .filter((e) => e.userId === userId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export function ordersForUser(data: WalletData, userId: string): WalletOrder[] {
  return data.orders
    .filter((o) => o.userId === userId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** True when a completed ledger entry already exists for this payment reference. */
export function hasCompletedPayment(data: WalletData, reference: string): boolean {
  return data.entries.some(
    (e) =>
      e.paymentReference === reference && e.status === "completed" && e.kind === "coin_purchase",
  );
}

/** True when a completed debit already exists for this order reference. */
export function hasCompletedOrderDebit(data: WalletData, orderReference: string): boolean {
  return data.entries.some(
    (e) =>
      e.orderReference === orderReference && e.status === "completed" && e.kind === "service_debit",
  );
}

export function newId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function newReference(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 12).toUpperCase();
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${rand}`;
}
