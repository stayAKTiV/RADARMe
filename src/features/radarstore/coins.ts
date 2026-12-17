/**
 * RADAR Coin economy — integer arithmetic only.
 * =============================================
 *
 * 1 RADAR Coin = USD $2.50 = 2,500 USD cents = 1,000 milli-coins.
 * Therefore 1 USD cent = 4 milli-coins:  coinMilli = usdCents * 4.
 *
 * No floating point is used for authoritative values. Display helpers format
 * milli-coins for the UI only.
 */

export const USD_CENTS_PER_COIN = 250;
export const MILLI_PER_COIN = 1000;
export const MILLI_PER_USD_CENT = 4;

/** Convert an integer USD-cent amount to integer milli-coins. */
export function usdCentsToCoinMilli(usdCents: number): number {
  if (!Number.isInteger(usdCents) || usdCents < 0) {
    throw new Error("usdCents must be a non-negative integer");
  }
  return usdCents * MILLI_PER_USD_CENT;
}

/** Convert integer milli-coins back to integer USD cents (exact). */
export function coinMilliToUsdCents(coinMilli: number): number {
  if (!Number.isInteger(coinMilli) || coinMilli < 0) {
    throw new Error("coinMilli must be a non-negative integer");
  }
  if (coinMilli % MILLI_PER_USD_CENT !== 0) {
    throw new Error("coinMilli is not an exact number of USD cents");
  }
  return coinMilli / MILLI_PER_USD_CENT;
}

/** Format milli-coins as a coin amount, e.g. 4800 -> "4.8", 14000 -> "14". */
export function formatCoins(coinMilli: number): string {
  const whole = Math.trunc(coinMilli / MILLI_PER_COIN);
  const frac = Math.abs(coinMilli % MILLI_PER_COIN);
  if (frac === 0) return String(whole);
  const fracStr = String(frac).padStart(3, "0").replace(/0+$/, "");
  return `${whole}.${fracStr}`;
}

/** Format integer USD cents as "$12.00". */
export function formatUsd(usdCents: number): string {
  const sign = usdCents < 0 ? "-" : "";
  const abs = Math.abs(usdCents);
  return `${sign}$${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * Convert a USD-cent amount to NGN kobo (1 NGN = 100 kobo) using an integer
 * rate expressed in kobo per USD. Rounds half-up to the nearest kobo.
 */
export function usdCentsToNgnKobo(usdCents: number, ngnKoboPerUsd: number): number {
  if (!Number.isInteger(usdCents) || usdCents < 0) throw new Error("usdCents must be an integer");
  if (!Number.isInteger(ngnKoboPerUsd) || ngnKoboPerUsd <= 0) {
    throw new Error("ngnKoboPerUsd must be a positive integer");
  }
  // usdCents * (kobo per USD) / 100, rounded half-up.
  return Math.floor((usdCents * ngnKoboPerUsd + 50) / 100);
}

/** Format NGN kobo as "₦75,000" (whole naira when exact, else 2 decimals). */
export function formatNgn(ngnKobo: number): string {
  const naira = Math.trunc(ngnKobo / 100);
  const kobo = Math.abs(ngnKobo % 100);
  const grouped = naira.toLocaleString("en-NG");
  return kobo === 0 ? `₦${grouped}` : `₦${grouped}.${String(kobo).padStart(2, "0")}`;
}
