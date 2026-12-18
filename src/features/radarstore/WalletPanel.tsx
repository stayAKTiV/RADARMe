import { useCallback, useEffect, useMemo, useState } from "react";
import { X, Coins, ArrowDownRight, ArrowUpRight, Receipt, HelpCircle, Zap } from "lucide-react";
import { Button } from "@/components/radar";
import { CoinBanner } from "./CoinBanner";
import { formatCoins, formatUsd, formatNgn, usdCentsToCoinMilli } from "./coins";
import {
  createRadarCoinCheckout,
  getRadarWallet,
  verifyRadarCoinPayment,
} from "./wallet.functions";
import type { WalletSummary } from "./wallet.service.server";

const PACKAGES = [10, 20, 50, 100] as const;

export interface WalletPanelProps {
  onClose: () => void;
  /** Service the artist was trying to buy before funding the wallet. */
  pendingServiceId?: string | null;
  onFunded?: () => void;
}

type WalletState = WalletSummary | { authenticated: false } | null;

export function WalletPanel({ onClose, pendingServiceId, onFunded }: WalletPanelProps) {
  const [wallet, setWallet] = useState<WalletState>(null);
  const [loading, setLoading] = useState(true);
  const [coinAmount, setCoinAmount] = useState<number>(20);
  const [customCoins, setCustomCoins] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quote, setQuote] = useState<{
    reference: string;
    coinMilli: number;
    usdCents: number;
    ngnKobo: number;
    fxRateKoboPerUsd: number;
    fxSource: string;
    quoteExpiresAt: string;
    checkoutUrl: string;
  } | null>(null);
  const [tab, setTab] = useState<"wallet" | "history" | "help">("wallet");

  const refresh = useCallback(async () => {
    try {
      const res = await getRadarWallet();
      setWallet(res);
    } catch {
      setWallet({ authenticated: false });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Returning from Flutterwave: verify the payment server-side.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("ref");
    const txId = params.get("transaction_id");
    if (params.get("wallet") === "return" && ref && txId) {
      void (async () => {
        try {
          await verifyRadarCoinPayment({ data: { reference: ref, transactionId: txId } });
        } catch {
          // Verification failure is surfaced by the wallet state below.
        }
        await refresh();
        onFunded?.();
      })();
    }
  }, [refresh, onFunded]);

  const effectiveCoins = useMemo(() => {
    const custom = Number(customCoins);
    if (customCoins.trim() && Number.isFinite(custom) && custom > 0) return custom;
    return coinAmount;
  }, [coinAmount, customCoins]);

  const usdCents = Math.round(effectiveCoins * 250);
  const coinMilli = usdCentsToCoinMilli(usdCents);

  async function startCheckout() {
    setBusy(true);
    setError(null);
    try {
      const res = await createRadarCoinCheckout({ data: { coinMilli } });
      if (!res.ok || !res.checkoutUrl) {
        setError(res.error || "Checkout could not be started.");
        return;
      }
      setQuote({
        reference: res.reference!,
        coinMilli: res.coinMilli!,
        usdCents: res.usdCents!,
        ngnKobo: res.ngnKobo!,
        fxRateKoboPerUsd: res.fxRateKoboPerUsd!,
        fxSource: res.fxSource!,
        quoteExpiresAt: res.quoteExpiresAt!,
        checkoutUrl: res.checkoutUrl,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout could not be started.");
    } finally {
      setBusy(false);
    }
  }

  const signedIn = wallet !== null && "authenticated" in wallet && wallet.authenticated;
  const summary = signedIn ? (wallet as WalletSummary) : null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="RADAR Wallet"
      data-testid="radar-wallet-panel"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-sky-200/20 bg-gradient-to-b from-[#0a1220] via-[#0b0b12] to-[#07070a] text-white shadow-2xl sm:rounded-3xl">
        {/* Icy atmosphere */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            background:
              "radial-gradient(60% 45% at 50% 0%, rgba(125,211,252,0.18), transparent 70%), radial-gradient(40% 30% at 85% 20%, rgba(255,255,255,0.08), transparent 70%)",
          }}
        />
        <header className="relative flex items-center gap-3 border-b border-white/10 px-5 py-4">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-sky-200/15 text-sky-200">
            <Coins size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[10px] uppercase tracking-[0.28em] text-sky-200/60">
              RADARStore · Wallet
            </div>
            <h2 className="font-display text-lg font-semibold">RADAR Wallet</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full bg-white/5 hover:bg-white/10"
            aria-label="Close RADAR Wallet"
          >
            <X size={18} />
          </button>
        </header>

        <div className="relative min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {loading ? (
            <p className="py-10 text-center text-sm text-white/50">Loading wallet…</p>
          ) : !signedIn ? (
            <div className="py-10 text-center">
              <p className="text-sm text-white/70">
                Sign in to your artist account to open your RADAR Wallet.
              </p>
              <a
                href="/auth/login"
                className="mt-4 inline-flex h-11 items-center rounded-full bg-white px-5 text-sm font-semibold text-black"
              >
                Sign in
              </a>
            </div>
          ) : (
            <>
              {/* Live coin banner */}
              <CoinBanner />

              {/* Balance */}
              <section className="rounded-3xl border border-sky-200/20 bg-white/[0.04] p-5">
                <div className="text-[10px] uppercase tracking-[0.24em] text-sky-200/60">
                  Available balance
                </div>
                <div className="mt-1 font-display text-4xl font-semibold tracking-tight">
                  {formatCoins(summary!.balanceMilli)}{" "}
                  <span className="text-base font-medium text-white/50">RADAR COINS</span>
                </div>
                <div className="mt-1 text-xs text-white/55">
                  USD reference value{" "}
                  <span className="font-semibold text-white">{formatUsd(summary!.usdCents)}</span>
                </div>
                {pendingServiceId && (
                  <div className="mt-3 rounded-2xl border border-sky-200/20 bg-sky-200/10 p-3 text-xs text-sky-100">
                    Funding to complete your selected service. Return to Services after your coins
                    are credited.
                  </div>
                )}
              </section>

              {/* Tabs */}
              <div className="mt-4 flex gap-2">
                {(
                  [
                    ["wallet", "Buy coins"],
                    ["history", "History"],
                    ["help", "Help"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                      tab === key
                        ? "bg-sky-200 text-[#0a1220]"
                        : "bg-white/5 text-white/60 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {tab === "wallet" && (
                <section className="mt-4 space-y-4">
                  <div>
                    <div className="mb-2 text-[11px] uppercase tracking-[0.2em] text-white/45">
                      Suggested packages
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {PACKAGES.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => {
                            setCoinAmount(n);
                            setCustomCoins("");
                          }}
                          className={`rounded-2xl border p-3 text-left transition-colors ${
                            effectiveCoins === n
                              ? "border-sky-200/60 bg-sky-200/10"
                              : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                          }`}
                        >
                          <div className="font-display text-lg font-semibold">{n}</div>
                          <div className="text-[11px] text-white/50">{formatUsd(n * 250)}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="custom-coins"
                      className="mb-1 block text-[11px] uppercase tracking-[0.2em] text-white/45"
                    >
                      Custom amount (RADAR Coins)
                    </label>
                    <input
                      id="custom-coins"
                      inputMode="decimal"
                      value={customCoins}
                      onChange={(e) => setCustomCoins(e.target.value.replace(/[^0-9.]/g, ""))}
                      placeholder="e.g. 12.5"
                      className="h-11 w-full rounded-2xl border border-white/10 bg-white/[0.04] px-4 text-sm text-white outline-none focus:border-sky-200/50"
                    />
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm">
                    <div className="flex items-baseline justify-between">
                      <span className="text-white/60">USD reference</span>
                      <span className="font-semibold">{formatUsd(usdCents)}</span>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="text-white/60">RADAR Coins</span>
                      <span className="font-semibold text-sky-200">{formatCoins(coinMilli)}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-white/40">
                      Naira checkout amount is quoted at the current exchange rate before payment.
                    </div>
                  </div>

                  {!summary!.paymentConfigured && (
                    <div className="rounded-2xl border border-amber-400/25 bg-amber-400/10 p-3 text-xs text-amber-100">
                      Card checkout is not configured on this deployment. Set{" "}
                      <code>FLW_SECRET_KEY</code> and <code>FLW_WEBHOOK_HASH</code> on the server to
                      enable Flutterwave.
                    </div>
                  )}

                  <Button
                    variant="primary"
                    size="md"
                    className="w-full"
                    disabled={busy || !summary!.paymentConfigured}
                    onClick={() => void startCheckout()}
                  >
                    <Zap size={15} />
                    {busy ? "Preparing checkout…" : `Buy ${formatCoins(coinMilli)} RADAR Coins`}
                  </Button>

                  {error && (
                    <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-100">
                      {error}
                    </div>
                  )}

                  {quote && (
                    <div className="rounded-2xl border border-sky-200/25 bg-sky-200/[0.06] p-4 text-sm">
                      <div className="font-semibold">Checkout quotation</div>
                      <div className="mt-2 space-y-1 text-xs text-white/70">
                        <div className="flex justify-between">
                          <span>RADAR Coins</span>
                          <span className="text-white">{formatCoins(quote.coinMilli)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>USD reference</span>
                          <span className="text-white">{formatUsd(quote.usdCents)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Naira checkout</span>
                          <span className="text-white">{formatNgn(quote.ngnKobo)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Rate</span>
                          <span className="text-white">
                            ₦{(quote.fxRateKoboPerUsd / 100).toLocaleString("en-NG")} / USD ·{" "}
                            {quote.fxSource}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Quote expires</span>
                          <span className="text-white">
                            {new Date(quote.quoteExpiresAt).toLocaleTimeString()}
                          </span>
                        </div>
                      </div>
                      <a
                        href={quote.checkoutUrl}
                        className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-full bg-white text-sm font-semibold text-black"
                      >
                        Continue to Flutterwave
                      </a>
                    </div>
                  )}
                </section>
              )}

              {tab === "history" && (
                <section className="mt-4 space-y-4">
                  <div>
                    <div className="mb-2 text-[11px] uppercase tracking-[0.2em] text-white/45">
                      Recent transactions
                    </div>
                    {summary!.entries.length === 0 ? (
                      <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm text-white/50">
                        No transactions yet.
                      </p>
                    ) : (
                      <ul className="divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
                        {summary!.entries.map((e) => (
                          <li key={e.id} className="flex items-center gap-3 px-4 py-3">
                            <span
                              className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${
                                e.deltaMilli >= 0
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-white/5 text-white/60"
                              }`}
                            >
                              {e.deltaMilli >= 0 ? (
                                <ArrowDownRight size={14} />
                              ) : (
                                <ArrowUpRight size={14} />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-semibold">{e.description}</div>
                              <div className="truncate text-[11px] text-white/45">
                                {e.paymentReference || e.orderReference || e.id} ·{" "}
                                {new Date(e.createdAt).toLocaleDateString()}
                              </div>
                            </div>
                            <div
                              className={`text-right font-display text-sm font-semibold ${
                                e.deltaMilli >= 0 ? "text-emerald-300" : "text-white"
                              }`}
                            >
                              {e.deltaMilli >= 0 ? "+" : ""}
                              {formatCoins(e.deltaMilli)} coins
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-white/45">
                      <Receipt size={13} /> Service orders
                    </div>
                    {summary!.orders.length === 0 ? (
                      <p className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm text-white/50">
                        No service orders yet.
                      </p>
                    ) : (
                      <ul className="divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
                        {summary!.orders.map((o) => (
                          <li
                            key={o.id}
                            className="flex items-center justify-between gap-3 px-4 py-3"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold">{o.serviceName}</div>
                              <div className="truncate text-[11px] text-white/45">
                                {o.reference} · {o.status}
                              </div>
                            </div>
                            <div className="text-right text-sm font-semibold">
                              {formatCoins(o.coinMilli)} coins
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>
              )}

              {tab === "help" && (
                <section className="mt-4 space-y-3 text-sm text-white/70">
                  <div className="flex items-center gap-2 text-white">
                    <HelpCircle size={16} /> Wallet help
                  </div>
                  <p>
                    1 RADAR Coin = USD $2.50. Coins are prepaid credits usable for eligible RADAR
                    services. Nigerian customers pay the Naira equivalent at checkout; the USD value
                    is preserved on every transaction.
                  </p>
                  <p>
                    If a payment is pending or failed, keep your transaction reference and contact
                    RADARCharts support. A payment is only credited after server-side verification
                    with Flutterwave.
                  </p>
                  <p className="text-xs text-white/45">Support: hello@radarcharts.net</p>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
