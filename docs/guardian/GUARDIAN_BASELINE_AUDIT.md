# Guardian — Repository Baseline Audit

**Date:** 2026-12-18
**Audited repository:** `stayAKTiV/RADARMe` at commit `41d1314` (main)
**Auditor:** Guardian build, Phase 0

This audit is evidence-based. Every row was verified against the actual code
and workflow definitions, not against configuration files or placeholders.

---

## 1. What was found

### Guardian itself

**There is no existing Guardian implementation.** A search across RADARMe,
RADARKit, dUMb, RADARMatrix, RADARSite and radar-vibe-queue finds no Guardian
agent, service, script, workflow or module. The only matches for "guardian" in
the ecosystem are a newspaper name and an interview transcript in RADARSite
content. The Guardian build is therefore **greenfield**, not an upgrade, and
the constraint "do not create a second Guardian system" is satisfied trivially
by building the one system.

### What exists and works (verified)

| Area                 | Evidence                                                                                                                                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application          | TanStack Start (Vite/Nitro), React 19, three.js 0.187; `src/server.ts`, `src/routes/`, `src/features/registry.ts`                                                                                                            |
| 3D environment layer | `src/lib/world/worldController.ts` (289 lines), `src/lib/world/environmentRuntime.ts`, shared renderer in `src/components/hallway/`                                                                                          |
| Cache subsystem      | `src/lib/appCache.ts` — `BoundedCache` (LRU, entry-bounded), localStorage quota guards, room preloader derived from the feature registry                                                                                     |
| Persistence          | Cloudflare D1 `UserStore` (`src/lib/users.store.ts`, schema ensured on first use) with a Node/SQLite twin (`users.store.node.ts`) behind a shared `UserStore` interface (`users.core.ts`) — one source of truth, two drivers |
| Auth                 | Session tokens + password hashing in `src/lib/session.server.ts`, `users.server.ts`, `password.ts`; server functions are the only route to secrets                                                                           |
| CI/CD                | `.github/workflows/build-deploy.yml`: lint → contract tests → production build → node smoke test → Playwright e2e → Render auto-deploy smoke on `main`                                                                       |
| Testing              | `scripts/run-contract-tests.mjs` (esbuild-bundled `node:test` suites under `src/`, zero new dependencies) + Playwright e2e + live checks in `tests/`                                                                         |
| Deploy target        | Render Node service (`radarme.onrender.com`, NITRO_PRESET=node-server); Cloudflare Worker build retained but Render is the verified target                                                                                   |
| Error handling       | `src/lib/error-capture.ts` + `error-page.ts` for SSR error normalisation                                                                                                                                                     |
| Docs discipline      | `docs/architecture/RADARME_MASTER_ARCHITECTURE.md` truthfulness contract (`live` / `foundation` / `pending`), enforced by contract tests                                                                                     |

### Gap analysis

| Area                    | Existing capability                             | Missing capability                                                    | Proposed upgrade                                                                                                            |
| ----------------------- | ----------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Guardian intelligence   | none                                            | everything                                                            | Guardian core engine (`src/guardian/`) — **Phase 1, implemented**                                                           |
| Repository monitoring   | CI reads the repo on push/PR                    | no continuous repository intelligence; no manifest of app structure   | project manifest generator + branch/PR watchers — **Phase 2**                                                               |
| CI/CD monitoring        | build-deploy.yml gates and smokes Render        | no consumer of workflow failures; failures are noticed by humans      | workflow-failure events into Guardian ingest — **Phase 2 (webhook secret provisioning required)**                           |
| Regression protection   | contract + e2e suites gate PRs                  | no baseline registry, no failure classification, no waiver discipline | `RegressionGuard` — **Phase 1, implemented**; wiring into CI — **Phase 2**                                                  |
| Cache management        | `BoundedCache` LRU bounds, localStorage guards  | no inventory, TTL policy, quotas, cleanup manifests, audits           | `CacheMaintenancePolicy` — **Phase 1, implemented**; executors per store — **Phase 2**                                      |
| Resource management     | manual disposal in WorldController              | no automated lifecycle verification of WebGL/listeners/loops          | disposal audit suite — **Phase 3**                                                                                          |
| Webhooks and events     | none                                            | no ingest endpoint, no signatures, no dedup                           | signature verification + event ingest — **Phase 1, implemented (library)**; endpoint wiring — **Phase 2 (secret required)** |
| Tool orchestration      | npm scripts, gh CLI available                   | no permission-gated tool registry                                     | `GUARDIAN_TOOLS` registry + `PermissionGate` — **Phase 1, implemented**                                                     |
| Security                | fail-closed server functions, no client secrets | no webhook validation, no operational audit trail                     | `verifyWebhookDelivery`, `AuditLog` — **Phase 1, implemented**                                                              |
| Audit logging           | none (CI logs only)                             | no decision record                                                    | append-only `AuditLog` — **Phase 1, implemented**                                                                           |
| Recovery workflows      | CI smoke retries                                | no bounded recovery, no escalation                                    | health policy + bounded retries — **Phase 1, implemented**; live monitors — **Phase 2/3**                                   |
| Operational persistence | none                                            | no restart-safe memory                                                | versioned snapshot + store interface — **Phase 1, implemented**; durable adapter — **Phase 2 (D1 decision required)**       |
| Dashboard               | none                                            | no operational UI                                                     | **Phase 3** — only once real data sources exist (truthfulness contract forbids decorative metrics)                          |

---

## 2. Constraints honoured

- No new dependencies (Guardian is pure TypeScript, tested with the existing
  contract runner).
- No second database: persistence is a versioned document behind a store
  interface; the durable adapter must be the existing D1/Node stack.
- No client-side Guardian code: `src/guardian/` imports nothing from the
  browser layers and is not imported by any route.
- No fabricated integrations: the tool registry lists only tools that exist in
  this repository today; missing integrations are documented requirements.

## 3. Verification of this audit

- `npm run typecheck` — clean
- `npm run lint` — clean
- `npm run test:contract` — 183/183 pass (35 of them new Guardian suites)
- `npm run build` — production bundle builds
