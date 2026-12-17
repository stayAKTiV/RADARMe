# RADARStore — Read-Only Audit (Phase A)

Date: 2026-12-18. Read-only inspection of `stayAKTiV/RADARMe` before any modification.

## 1. Repository and branch state

| Item | Value |
| --- | --- |
| Remote | `stayAKTiV/RADARMe` (public) |
| `main` HEAD | `41d131446074fb158df0d680489bf705c11527a3` |
| Open PRs | 20+ (see below); none merged into `main` |
| Phase Three candidate | PR #28 `feat/phase-three-integrated-platform`, head `f7a555b1ad11386692701ac0d8b27c7bfc042d03`, base `main` — **still open, unmerged** |
| Stack | TanStack Start 1.168 + React 19 + Vite 8 + TS 5.8, three.js, Tailwind v4 |
| Persistence | D1 (Workers) / durable JSON file (Node) / Supabase PostgREST (selected production provider, fail-closed) |
| Auth | `src/lib/session.server.ts` + `session.functions.ts` (`createServerFn`), HttpOnly signed cookie `radarme_session` |
| CI | `.github/workflows/build-deploy.yml`; `npm run verify` = typecheck + lint + contract tests + build |

**Baseline decision.** `main` (`41d1314`) is the authoritative state. PR #28 is an unmerged integration candidate that adds the shared `SharedWorldRenderer` / `WorldController` and the GL stages for Hub/Distribution/MotherLand. This work is branched from `main` as `feat/radarstore-redesign` and does **not** modify PR #28 or any other open PR. The RADARStore work is written so it does not depend on PR #28's files; when #28 lands, the same room registry and hotspot contract apply.

## 2. Existing RADARStore component map

| Area | File | State |
| --- | --- | --- |
| Route | `src/routes/market.tsx` | 20 lines; renders `<RegistryRoomStage roomId="radarstore" />` |
| Room definition | `src/config/environment/rooms.ts` (`RADARSTORE`, ~L206) | 3 hotspots: `hs-store-services` (x -3, y 1.4, z -5 → `/hub`), `hs-store-billboard` (x 0, y 3.2, z -9, hover only), `hs-store-orders` (x 3, y 1.4, z -5 → `/hub/orders`). Status `foundation`. |
| Renderer | `src/components/rooms/RegistryRoomStage.tsx` | Generic registry-driven GL room: procedural shell, pedestal + icosahedron artifact per standing hotspot, wall billboard for `y >= 2.5`, raycast pick/hover, entry glide, Escape/return. |
| Route map | `src/config/environment/routeMap.ts` | `/market` → roomId `radarstore`, status `foundation`, gap: "Commerce is mock-backed." |
| Feature registry | `src/features/registry.ts` | `radarstore` entry, `nav: false`, status `foundation` |
| Runtime | `src/lib/world/environmentRuntime.ts` | `radarstore` is a `three` capability, arrival pose `{0,1.62,4.5}` |
| Wing | `src/config/environment/wings.ts` | Store/Hub wing door → `radarstore` |
| Hub services | `src/routes/hub.index.tsx`, `hub.marketing.tsx`, `hub.distribution.tsx`, `hub.orders.tsx`, `hub.wallet.tsx`, `hub.consultation.tsx`, `hub.playlist-pitch.tsx`, `hub.editorial.tsx`, `hub.career-planner.tsx`, `hub.referrals.tsx`, `hub.support.tsx` | DOM pages under `/hub/*` |
| Shared hub UI | `src/components/hub/{ServicePage,PricingTier,OrderRow}.tsx` | `PricingTier` used by `hub.marketing` + `hub.distribution`; `OrderRow` used by `hub.orders` |
| Services layer | `src/services/{wallet,orders,articles,community}.service.ts` + `mocks/seed.ts` | In-memory mock arrays, `delay()` simulated latency |
| Room dock | `src/components/rooms/RoomCustomizerDock.tsx` | Reads `SEED_ORDERS` / `SEED_TRANSACTIONS` directly for a HUD |

## 3. Existing interaction and navigation map

- Hallway → Store/Hub wing → door → `/market` (RegistryRoomStage, `radarstore`).
- In-room: pointer drag = look; click on a standing exhibit = `activate(hsIndex)` → `navigate(dest.to)` or `window.open(externalUrl)`; hover raises emissive intensity; Escape returns to `ROOMS[room.returnTo].route` (on `main`, Escape is not wired in RegistryRoomStage; it is added in PR #28).
- Screen-reader nav: `sr-only` `<nav>` lists each hotspot's destination.
- No in-room overlay/panel system exists today: every hotspot leaves the room via route navigation.
- Mobile: pointer events only (no hover dependency for selection); no dedicated touch target beyond the 3D mesh.

## 4. Wallet and payment capability assessment

- `src/routes/hub.wallet.tsx`: hardcoded `TXNS` array and `$200.20` balance. Buttons have no handlers. Footer: "Payment processing will activate once billing is enabled."
- `src/services/wallet.service.ts`: in-memory `SEED_TRANSACTIONS`, USD only, `requestPayout` only. No persistence, no user association, no ledger.
- **No payment provider code exists** — grep for `flutterwave|paystack|stripe` across `src/` and `supabase/` returns nothing.
- No wallet/ledger/order tables in `supabase/migrations/` (only users, events, registrations).
- Auth exists and is server-authoritative (`readSession` re-reads the user row).

## 5. Service catalogue and pricing assessment

- No authoritative catalogue. Prices are hardcoded in three places: `hub.marketing.tsx` (`Spark $149`, `Momentum $499`), `hub.distribution.tsx` (tiers), `hub.orders.tsx` (order amounts), plus `PricingTier` display strings.
- These prices **conflict** with the official RADARCharts rate card (e.g. Momentum is $129 on the rate card, $499 in `hub.marketing`).
- The official rate card (`RADARCharts_Official_Rate_Card.html`, supplied) defines: 4 campaign packages, 16 individual services, 5 custom-quote services, and commercial restrictions (media spend separate, no outcome guarantees, playlist pitching from $35).

## 6. Billboard / feed capability assessment

- The "billboard" is a static wall plane in `RegistryRoomStage` showing the room's brand logo (`room.assets.logos[0]`). No rotation, no feed, no content model, no ad model.
- Feed-like data exists only as mock services: `articles.service.ts` (`SEED_ARTICLES`), `community.service.ts` (`SEED_COMMUNITY_POSTS`, `SEED_EVENTS`). No live CMS/API adapter is connected.

## 7. Visual design system and animation assessment

- Tokens: `src/styles.css` — oklch semantic tokens (`--background`, `--foreground`, `--surface`, `--gold`, `--hairline`, `elev-1`), fonts Syne / Archivo / Space Mono, dark default with `.light`.
- 3D language: procedural canvas textures, `MeshStandardMaterial`, ACES tone mapping, accent point light, fog, pedestal + floating icosahedron, entry glide, reduced-motion respected.
- Assets: `public/media/brand/stay-aktiv-mark.webp`, `public/media/framer-home/*`, `public/fonts/*`.
- **No official RADAR Coin artwork exists in the repository.** A clearly-labelled placeholder boundary is required.

## 8. Components to retain

- `RegistryRoomStage.tsx` (shared renderer, lifecycle, raycast, entry glide) — extended, not replaced.
- `src/config/environment/rooms.ts` room registry and `types.ts` contracts.
- `src/features/registry.ts`, `routeMap.ts`, `environmentRuntime.ts`.
- Auth/session (`session.server.ts`, `session.functions.ts`, `users.*`), `db.provider.ts`.
- `src/components/radar/*` primitives, `src/components/hub/ServicePage.tsx`.
- `PricingTier.tsx` and `OrderRow.tsx` — still imported by `hub.marketing`, `hub.distribution`, `hub.orders`; **not removed**.
- `src/services/articles.service.ts`, `community.service.ts` — reused as clearly-labelled demo feed sources.

## 9. Components to refactor

- `src/routes/market.tsx` — mount the RADARStore overlay layer (Services / Wallet panels) over the room.
- `src/config/environment/rooms.ts` `RADARSTORE` — hotspots become microphone (Services) and coin (Wallet); billboard hotspot becomes the live billboard; destinations point at in-room panels.
- `src/routes/hub.wallet.tsx` — replace hardcoded balance/transactions with the real wallet (server-backed, auth-gated) or an explicit signed-out state.
- `src/routes/hub.orders.tsx` — read real orders when signed in; keep mock only as clearly-labelled demo.
- `src/components/rooms/RoomCustomizerDock.tsx` — stop presenting `SEED_*` as a real balance (label as demo).

## 10. Components to remove or replace

- Hardcoded `TXNS` / `$200.20` in `hub.wallet.tsx` → replaced by wallet panel data.
- Hardcoded `ORDERS` in `hub.orders.tsx` → replaced by order service (server-backed when signed in).
- Conflicting package prices in `hub.marketing.tsx` / `hub.distribution.tsx` → driven from the single catalogue.
- `wallet.service.ts` / `orders.service.ts` mock arrays → kept only as demo fallback, clearly labelled; no longer the source of truth for RADARStore.
- Nothing is deleted outright: every file above has at least one importer (verified by grep).

## 11. Missing infrastructure

- Authoritative service catalogue (USD cents + milli-coins).
- Wallet ledger + orders persistence (tables + store).
- USD/NGN exchange-rate quotation service (no provider configured).
- Flutterwave checkout creation, webhook verification, transaction verification.
- Billboard feed adapter + advertising model.
- Official RADAR Coin asset.

## 12. Risks and dependencies

- PR #28 (unmerged) changes `RegistryRoomStage` to a shared renderer; this branch is based on `main`, so a later rebase is expected.
- No Flutterwave credentials or exchange-rate provider key in the environment → payment activation must stay disabled and be labelled.
- `hub.marketing` / `hub.distribution` prices conflict with the rate card; changing them is a commercial decision — the catalogue is authoritative for RADARStore, hub pages are flagged.
- `RoomCustomizerDock` reads seed data directly.

## 13. Proposed implementation sequence

1. Catalogue + coin math (`src/features/radarstore/`).
2. Wallet ledger store + server functions (auth-gated, integer milli-coins).
3. Flutterwave checkout + webhook route (env-gated, idempotent).
4. Services panel, Wallet panel, Billboard feed.
5. Room hotspots: microphone + coin + billboard; overlay layer in `market.tsx`.
6. Contract tests, typecheck, lint, build.
7. PR against `main`.
