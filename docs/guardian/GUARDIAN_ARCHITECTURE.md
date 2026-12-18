# Guardian — Architecture

**Status:** Phase 1 implemented (core engine, tested). Phases 2–3 designed.
**Companion docs:** [baseline audit](GUARDIAN_BASELINE_AUDIT.md) ·
[operations](GUARDIAN_OPERATIONS.md)

---

## 1. Position in RADARMe

Guardian is the **operational protection layer**. It is not the user-facing
assistant (`/intelligence` routes, `src/config/environment/assistant.ts`) and
it ships no client code. It observes the repository, CI/CD and application
health; classifies what it sees; triages work; and acts only inside its
granted permission level.

```
                         ┌──────────────────────────────────────────────┐
   events (webhook, CI,  │                GUARDIAN CORE                 │
   monitors, owner)  ───▶│  EventIngest      classify · dedupe · bound  │
                         │       │                                      │
                         │       ▼                                      │
                         │  TaskOrchestrator  DETECTED→…→COMPLETED      │
                         │       │        state machine + evidence      │
                         │       ▼                                      │
                         │  PermissionGate    L0–L3, fail closed        │
                         │       │                                      │
                         │       ▼                                      │
                         │  Tool registry     contract-tests, build, …  │
                         │       │            (bounded retries)         │
                         │       ▼                                      │
                         │  AuditLog          append-only decisions     │
                         │       │                                      │
                         │       ▼                                      │
                         │  Snapshot (v1)     restart-safe memory       │
                         └──────────────────────────────────────────────┘
                              │                │                 │
                       regression guard   cache policy     health policy
                       (baseline, waiver) (dry-run manifest) (P0–P4)
```

## 2. Modules (`src/guardian/`)

| Module            | Responsibility           | Key guarantees                                                                                             |
| ----------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `types.ts`        | Shared contracts         | severity P0–P4, permission levels, task states                                                             |
| `events.ts`       | `EventIngest`            | strict validation, id-dedup (replay), rate ceiling, kind→severity table                                    |
| `permissions.ts`  | `PermissionGate`         | four levels, fail closed, owner approval records, no self-escalation                                       |
| `tasks.ts`        | `TaskOrchestrator`       | enforced state machine; COMPLETED requires every verification criterion to have evidence                   |
| `audit.ts`        | `AuditLog`               | append-only; readers get copies                                                                            |
| `regression.ts`   | `RegressionGuard`        | baseline compare; classes: existing / flaky / environment / confirmedRegression; evidence-required waivers |
| `cachePolicy.ts`  | `CacheMaintenancePolicy` | inventory, quotas, staleness; dry-run deletion manifests; protected categories and keys                    |
| `health.ts`       | severity policy          | P0–P4 responses; auto-recovery only at P2/P3; P0/P1 escalate                                               |
| `retry.ts`        | `withBoundedRetries`     | bounded attempts (max 10), injectable delay, non-retryable classes fail fast                               |
| `webhooks.ts`     | `verifyWebhookDelivery`  | HMAC-SHA256 signature, timing-safe compare, fails closed without a secret                                  |
| `persistence.ts`  | snapshot v1              | strict load (unknown version/malformed → refuse), store interface, no second database                      |
| `toolRegistry.ts` | `GUARDIAN_TOOLS`         | only real integrations; each declares boundary + required level                                            |
| `index.ts`        | `GuardianCore`           | validate → dedupe → classify → triage; informational events never open tasks                               |

## 3. Permission model

| Level                 | May                                        | Implemented enforcement                                                             |
| --------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------- |
| L0 observe            | inspect, analyse, report                   | default for read-only tools                                                         |
| L1 recommend          | propose fixes, prepare tasks               | task creation, never execution                                                      |
| L2 approvedExecution  | run approved tests, reversible maintenance | gate checked on every transition to EXECUTING and beyond                            |
| L3 ownerAuthorization | production/destructive/irreversible work   | gate + explicit `ApprovalRecord` naming the task; mismatch or hollow record refused |

A P0/P1 event opens a task whose required level is `ownerAuthorization`:
Guardian can triage it but cannot advance it to APPROVED without the owner.

## 4. Event and webhook architecture (Phase 1 library, Phase 2 wiring)

Event families: `repository.*`, `cicd.*`, `application.*`, `maintenance.*`
(see the severity table in `events.ts`). Phase 2 wiring needs:

1. **Ingest endpoint** on the server that:
   - reads `GUARDIAN_WEBHOOK_SECRET` from the environment; **fails closed
     (503) when unset** — no secret, no endpoint;
   - verifies `X-Hub-Signature-256` via `verifyWebhookDelivery` over the raw
     body bytes;
   - deduplicates on the delivery id via `EventIngest`;
   - hands accepted events to `GuardianCore.handleEvent`.
2. **GitHub webhook configuration** (owner action: secret provisioning) for
   `workflow_run`, `push`, `pull_request`, `deployment_status`.
3. **Durable state store** adapter implementing `GuardianStateStore` on the
   existing D1/Node persistence stack (owner architecture decision on table
   placement — no second database).

## 5. Regression protection

`RegressionGuard` keeps a baseline of critical-path results at a verified
commit. Every later run is classified; **confirmed regressions** (baseline
pass → current fail, not flaky, not environment-shaped) set
`releaseReady: false`. Removing a baseline test also blocks release readiness.
Waivers require recorded evidence and are themselves audited.

Protected functionality to baseline in Phase 2 (from the master architecture):
RADAR Hub, Distribution Services, MotherLand, artist environments, the shared
renderer and WorldController, the environment registry, camera/navigation
state, authentication and access control (including the server-side
`/distribution` gate), persistent event/user data, distribution workflows, and
responsive mobile/desktop behaviour.

## 6. Phased plan

| Phase      | Scope                                                                                                                                                               | State                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1 — Core   | engine modules + 35 contract tests + docs                                                                                                                           | **implemented, tested locally**                    |
| 2 — Wiring | webhook endpoint + secrets, workflow-failure events, regression baseline job in CI, D1 snapshot adapter, cache executors, Guardian status page backed by real state | designed; needs owner decisions (secret, D1 table) |
| 3 — Depth  | resource-disposal audit suite, performance regression checks, full dashboard, live application monitors                                                             | designed                                           |

## 7. Known limitations (Phase 1)

- Guardian does not yet run anywhere: no daemon, no endpoint, no scheduled
  job. It is a tested library awaiting Phase 2 wiring.
- The only persistence adapter is in-memory (for tests). Durable storage
  requires the Phase 2 owner decision.
- No dashboard exists; no metrics are displayed anywhere (truthfulness
  contract: no decorative metrics without data sources).
- Local test success is **not** production verification.
