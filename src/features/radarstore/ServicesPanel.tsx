import { useMemo, useState } from "react";
import { X, Mic, ChevronLeft, Coins, Info } from "lucide-react";
import { Button } from "@/components/radar";
import {
  CATEGORY_LABELS,
  COMMERCIAL_RESTRICTIONS,
  SERVICE_CATALOGUE,
  servicesByCategory,
  type ServiceItem,
} from "./catalog";
import { formatCoins, formatUsd } from "./coins";
import { purchaseRadarService } from "./wallet.functions";

export interface ServicesPanelProps {
  onClose: () => void;
  /** Called when the artist needs to fund the wallet; preserves the service. */
  onFundWallet: (serviceId: string) => void;
  /** Wallet balance in milli-coins, or null when signed out. */
  balanceMilli: number | null;
  signedIn: boolean;
  onPurchased?: () => void;
}

function priceLabel(s: ServiceItem): string {
  if (s.pricing.kind === "custom") return "Custom quote";
  if (s.pricing.kind === "from") return `From ${formatUsd(s.pricing.usdCents)}`;
  return formatUsd(s.pricing.usdCents);
}

export function ServicesPanel({
  onClose,
  onFundWallet,
  balanceMilli,
  signedIn,
  onPurchased,
}: ServicesPanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [shortfall, setShortfall] = useState<{
    required: number;
    available: number;
    shortfall: number;
  } | null>(null);

  const groups = useMemo(() => servicesByCategory(), []);
  const selected = selectedId ? (SERVICE_CATALOGUE.find((s) => s.id === selectedId) ?? null) : null;

  async function buy(service: ServiceItem) {
    if (!signedIn) {
      setMessage("Sign in to purchase with RADAR Coins.");
      return;
    }
    setBusy(true);
    setMessage(null);
    setShortfall(null);
    try {
      const result = await purchaseRadarService({
        data: { serviceId: service.id, idempotencyKey: `ui-${service.id}-${Date.now()}` },
      });
      if (result.ok) {
        setMessage(`Order confirmed · ${service.name}.`);
        onPurchased?.();
      } else if (result.code === "INSUFFICIENT_BALANCE") {
        setShortfall({
          required: result.requiredMilli ?? 0,
          available: result.availableMilli ?? 0,
          shortfall: result.shortfallMilli ?? 0,
        });
      } else {
        setMessage(result.error || "Purchase could not be completed.");
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Purchase could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="RADAR Services"
      data-testid="radar-services-panel"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#0b0b0d] text-white shadow-2xl sm:rounded-3xl">
        <header className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
          {selected ? (
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setMessage(null);
                setShortfall(null);
              }}
              className="grid h-10 w-10 place-items-center rounded-full bg-white/5 hover:bg-white/10"
              aria-label="Back to services"
            >
              <ChevronLeft size={18} />
            </button>
          ) : (
            <span className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-sky-200">
              <Mic size={18} />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[10px] uppercase tracking-[0.28em] text-white/50">
              RADARStore · Services
            </div>
            <h2 className="truncate font-display text-lg font-semibold">
              {selected ? selected.name : "RADAR Services"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full bg-white/5 hover:bg-white/10"
            aria-label="Close RADAR Services"
          >
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {!selected ? (
            <div className="space-y-6">
              <p className="text-sm text-white/60">
                Official RADARCharts rate card. Prices in USD; RADAR Coin equivalents at 1 coin =
                $2.50.
              </p>
              {groups.map((g) => (
                <section key={g.category}>
                  <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">
                    {CATEGORY_LABELS[g.category]}
                  </h3>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {g.items.map((s) => (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(s.id)}
                          className="flex w-full items-start justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-left transition-colors hover:bg-white/[0.07]"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-semibold">{s.name}</span>
                            <span className="mt-0.5 block text-[11px] text-white/50">
                              {s.customQuote
                                ? "Custom quotation"
                                : `${formatCoins(s.coinMilli ?? 0)} RADAR Coins`}
                            </span>
                          </span>
                          <span className="shrink-0 text-right text-sm font-semibold text-sky-200">
                            {priceLabel(s)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                <div className="mb-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-white/45">
                  <Info size={13} /> Commercial terms
                </div>
                <ul className="space-y-1 text-xs text-white/55">
                  {COMMERCIAL_RESTRICTIONS.map((r) => (
                    <li key={r}>· {r}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-white/70">{selected.description}</p>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-white/45">
                    USD price
                  </div>
                  <div className="mt-1 font-display text-xl font-semibold">
                    {priceLabel(selected)}
                  </div>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="text-[10px] uppercase tracking-[0.2em] text-white/45">
                    RADAR Coins
                  </div>
                  <div className="mt-1 font-display text-xl font-semibold text-sky-200">
                    {selected.customQuote
                      ? "After quote"
                      : `${formatCoins(selected.coinMilli ?? 0)}`}
                  </div>
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-3 text-xs text-white/60">
                <span className="font-semibold text-white/80">Eligibility: </span>
                {selected.eligibility}
              </div>

              {balanceMilli !== null && !selected.customQuote && (
                <div className="text-xs text-white/55">
                  Wallet balance:{" "}
                  <span className="font-semibold text-white">
                    {formatCoins(balanceMilli)} RADAR Coins
                  </span>
                </div>
              )}

              {selected.customQuote ? (
                <div className="rounded-2xl border border-amber-400/25 bg-amber-400/10 p-3 text-xs text-amber-100">
                  This service is quoted after review. Its RADAR Coin value is calculated only after
                  an approved USD quotation exists.
                </div>
              ) : (
                <Button
                  variant="primary"
                  size="md"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void buy(selected)}
                >
                  <Coins size={15} />
                  {busy
                    ? "Processing…"
                    : `Purchase · ${formatCoins(selected.coinMilli ?? 0)} coins`}
                </Button>
              )}

              {shortfall && (
                <div className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm">
                  <div className="font-semibold text-rose-100">Insufficient RADAR Coins</div>
                  <div className="mt-1 text-xs text-rose-100/80">
                    Required {formatCoins(shortfall.required)} · Available{" "}
                    {formatCoins(shortfall.available)} · Shortfall{" "}
                    {formatCoins(shortfall.shortfall)}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-3"
                    onClick={() => onFundWallet(selected.id)}
                  >
                    Fund wallet
                  </Button>
                </div>
              )}

              {message && (
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-sm text-white/80">
                  {message}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
