import test from "node:test";
import assert from "node:assert/strict";

import {
  coinMilliToUsdCents,
  formatCoins,
  formatNgn,
  formatUsd,
  usdCentsToCoinMilli,
  usdCentsToNgnKobo,
} from "./coins";
import { SERVICE_CATALOGUE, getService } from "./catalog";
import { balanceMilli, emptyWalletData, hasCompletedPayment, type WalletData } from "./wallet.core";
import { activeAds, isSafeDestination, type AdCampaign } from "./feed";

test("coin economy: USD cents to milli-coins at 4 per cent", () => {
  assert.equal(usdCentsToCoinMilli(1200), 4800);
  assert.equal(usdCentsToCoinMilli(2500), 10000);
  assert.equal(usdCentsToCoinMilli(3500), 14000);
  assert.equal(usdCentsToCoinMilli(4900), 19600);
  assert.equal(usdCentsToCoinMilli(12900), 51600);
  assert.equal(usdCentsToCoinMilli(29900), 119600);
  assert.equal(usdCentsToCoinMilli(59900), 239600);
});

test("coin economy: fractional balances are not rounded to whole numbers", () => {
  assert.equal(formatCoins(4800), "4.8");
  assert.equal(formatCoins(10000), "10");
  assert.equal(formatCoins(14000), "14");
  assert.equal(formatCoins(19600), "19.6");
  assert.equal(formatCoins(51600), "51.6");
  assert.equal(formatCoins(119600), "119.6");
  assert.equal(formatCoins(239600), "239.6");
  assert.equal(formatCoins(1234), "1.234");
});

test("coin economy: exact round-trip and rejection of non-cent values", () => {
  assert.equal(coinMilliToUsdCents(4800), 1200);
  assert.equal(coinMilliToUsdCents(239600), 59900);
  assert.throws(() => coinMilliToUsdCents(4801));
});

test("formatting: USD and NGN", () => {
  assert.equal(formatUsd(1200), "$12.00");
  assert.equal(formatUsd(59900), "$599.00");
  assert.equal(formatNgn(7500000), "₦75,000");
});

test("NGN conversion: integer kobo with half-up rounding", () => {
  assert.equal(usdCentsToNgnKobo(5000, 150000), 7500000);
  assert.equal(usdCentsToNgnKobo(1200, 150000), 1800000);
  assert.equal(usdCentsToNgnKobo(1, 150001), 1500);
});

const EXPECTED: Array<[string, number]> = [
  ["campaign-signal", 4900],
  ["campaign-momentum", 12900],
  ["campaign-breakthrough", 29900],
  ["campaign-takeover", 59900],
  ["release-announcement", 1200],
  ["social-feature", 1500],
  ["artist-profile", 2500],
  ["release-strategy-review", 2500],
  ["consultation-30", 2000],
  ["consultation-60", 3500],
  ["artist-brand-audit", 5000],
  ["epk-review", 2500],
  ["epk-development", 7500],
  ["creative-single", 2000],
  ["creative-pack-3", 4500],
  ["campaign-planning", 5000],
  ["social-campaign-7", 7500],
  ["social-campaign-14", 12500],
  ["meta-ads", 3500],
  ["youtube-ads", 3500],
  ["playlist-pitching", 3500],
];

test("rate card: every fixed/from service matches the official USD price", () => {
  for (const [id, cents] of EXPECTED) {
    const s = getService(id);
    assert.ok(s, `missing service ${id}`);
    assert.equal(s.pricing.kind === "custom" ? null : s.pricing.usdCents, cents, id);
    assert.equal(s.coinMilli, cents * 4, id);
  }
});

test("rate card: playlist pitching is never below $35", () => {
  const s = getService("playlist-pitching");
  assert.ok(s);
  assert.ok(s.pricing.kind !== "custom" && s.pricing.usdCents >= 3500);
});

test("rate card: five custom-quote services have no fixed coin value", () => {
  const custom = SERVICE_CATALOGUE.filter((s) => s.customQuote);
  assert.deepEqual(
    custom.map((s) => s.id).sort(),
    [
      "artist-store-development",
      "platform-admin",
      "portfolio-website",
      "store-troubleshooting",
      "website-maintenance",
    ].sort(),
  );
  for (const s of custom) {
    assert.equal(s.pricing.kind, "custom");
    assert.equal(s.coinMilli, null);
  }
});

test("rate card: ids are unique", () => {
  const ids = SERVICE_CATALOGUE.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("wallet ledger: balance derives from completed entries only", () => {
  const data: WalletData = emptyWalletData();
  data.entries.push(
    {
      id: "1",
      userId: "u1",
      kind: "coin_purchase",
      deltaMilli: 20000,
      status: "completed",
      description: "buy",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "2",
      userId: "u1",
      kind: "service_debit",
      deltaMilli: -4800,
      status: "completed",
      description: "buy service",
      createdAt: "2026-01-02T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
    },
    {
      id: "3",
      userId: "u1",
      kind: "coin_purchase",
      deltaMilli: 50000,
      status: "pending",
      description: "pending",
      createdAt: "2026-01-03T00:00:00Z",
      updatedAt: "2026-01-03T00:00:00Z",
    },
    {
      id: "4",
      userId: "u2",
      kind: "coin_purchase",
      deltaMilli: 99999,
      status: "completed",
      description: "other user",
      createdAt: "2026-01-03T00:00:00Z",
      updatedAt: "2026-01-03T00:00:00Z",
    },
  );
  assert.equal(balanceMilli(data, "u1"), 15200);
  assert.equal(balanceMilli(data, "u2"), 99999);
});

test("wallet ledger: completed payment detection is idempotent", () => {
  const data: WalletData = emptyWalletData();
  data.entries.push({
    id: "1",
    userId: "u1",
    kind: "coin_purchase",
    deltaMilli: 20000,
    status: "completed",
    description: "buy",
    paymentReference: "RADARCOIN-1",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
  });
  assert.equal(hasCompletedPayment(data, "RADARCOIN-1"), true);
  assert.equal(hasCompletedPayment(data, "RADARCOIN-2"), false);
});

test("billboard: destinations accept internal routes and https only", () => {
  assert.equal(isSafeDestination("/market?service=campaign-signal"), true);
  assert.equal(isSafeDestination("https://radarcharts.net/article"), true);
  assert.equal(isSafeDestination("http://insecure.example"), false);
  assert.equal(isSafeDestination("javascript:alert(1)"), false);
  assert.equal(isSafeDestination("//evil.example"), false);
});

test("billboard: only approved, active, in-window campaigns are shown", () => {
  const now = new Date("2026-12-18T00:00:00Z");
  const base: AdCampaign = {
    id: "a1",
    advertiser: "RADAR",
    title: "Campaign",
    description: "desc",
    destinationUrl: "https://radarcharts.net",
    startsAt: "2026-12-01T00:00:00Z",
    endsAt: "2026-12-31T00:00:00Z",
    priority: 10,
    active: true,
    placement: "billboard",
    approvalStatus: "approved",
    impressions: 0,
    clicks: 0,
  };
  const ads: AdCampaign[] = [
    base,
    { ...base, id: "a2", approvalStatus: "pending" },
    { ...base, id: "a3", active: false },
    { ...base, id: "a4", endsAt: "2026-12-01T00:00:00Z" },
    { ...base, id: "a5", destinationUrl: "javascript:alert(1)" },
  ];
  assert.deepEqual(
    activeAds(ads, now).map((a) => a.id),
    ["a1"],
  );
});
