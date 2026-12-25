# Guardian — Operations Guide

**Status:** Phase 2 (runtime-integrated). Guardian runs inside the RADARMe
server runtime, ingests GitHub webhooks securely, persists its operational
memory to Supabase Postgres, gates releases against a recorded regression
baseline, and exposes live operational data to the owner at `/guardian`.

---

## 1. Verifying Guardian locally

```bash
npm run typecheck              # TypeScript, strict
npm run lint                   # ESLint + Prettier
npm run test:contract          # all suites, including src/guardian/*.test.ts
npm run test:migrations        # migration safety validation
npm run guardian:regression-gate  # compare contract results against the baseline
npm run guardian:audit         # repository invariant audit
npm run build                  # production bundle
```

Guardian adds **zero dependencies**; its suites run in the existing contract
runner (`node scripts/run-contract-tests.mjs`) and the regression gate runs in
the Guardian CI workflow (`.github/workflows/radarme-guardian.yml`).

## 2. Runtime integration

- `src/server.ts` intercepts `POST /api/guardian/webhook` before the TanStack
  pipeline and boots the process-wide runtime (`getGuardianRuntime`).
- The runtime singleton is held on `globalThis` under a Symbol registry key:
  hot reloads and repeated server-entry invocations reuse the same instance
  and never duplicate background workers.
- Background jobs run under a per-label single-worker rule and a global
  concurrency ceiling (`GuardianRuntime.runJob`).
- Server-only code is fenced with `@tanstack/react-start/server-only`
  (`runtime.singleton.server.ts`, `persistence.supabase.server.ts`,
  `webhookEndpoint.server.ts`); the dashboard reaches it only through
  `createServerFn` handlers (`dashboard.functions.ts`).

## 3. Required configuration (owner-provisioned; none assumed)

| Variable                                     | Effect when missing                                                                       |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `GUARDIAN_WEBHOOK_SECRET`                    | Every webhook delivery refused with 503 — Guardian fails closed                           |
| `GUARDIAN_OWNER_IDENTITIES`                  | Comma-separated owner emails; no approval or waiver can ever be authenticated             |
| `GUARDIAN_PERMISSION_LEVEL`                  | Defaults to `observe` (least privilege)                                                   |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Guardian state falls back to in-memory (non-durable) — production must configure Supabase |

The webhook secret must be registered with the GitHub repository webhook
(`https://<deployment>/api/guardian/webhook`, content type
`application/json`, events: push, pull_request, workflow_run,
deployment_status, release).

## 4. Approvals and waivers

Privileged operations require an authenticated approval:

```ts
import { ApprovalLedger, OwnerAllowlist, PermissionGate } from "@/guardian/permissions";

const ledger = new ApprovalLedger(new OwnerAllowlist(["rem"]));
const recorded = ledger.record({
  id: "gappr-1",
  taskId: "gtask-1",
  operation: "cache.applyCleanupManifest", // exactly the operation authorised
  scope: "apply media-cache cleanup manifest",
  approvedBy: "rem",
  approvedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  grantedTo: "guardian.core",
});
```

Rules enforced by the permission model:

- An approval authorises exactly one operation on exactly one task for one
  requester; mismatches are refused (`approval_operation_mismatch`,
  `approval_task_mismatch`, `approval_requester_mismatch`).
- Approvals expire and are single-use; a consumed approval cannot be replayed
  (`approval_already_used`).
- Only trusted, non-agent identities in the allowlist can issue approvals;
  an agent identity can never approve (`approver_is_agent`,
  `approver_not_trusted`), so Guardian cannot approve its own actions.
- Regression waivers use the same ledger with operation `regression.waiver`,
  require evidence, expire, and are audited; waived failures remain visible
  in every report, and expired waivers suppress nothing.

## 5. Webhook processing

Order of defence in `src/guardian/webhookEndpoint.ts`:

1. POST only.
2. Fail-closed secret check.
3. HMAC signature verification over the exact raw bytes (timing-safe).
4. Rate limiting (60 requests/minute per source; 429 with `retry-after`).
5. Delivery-id deduplication (replay defence) plus event-id dedup in ingest.
6. Payload mapping (`githubEvents.ts`); unrecognised events acknowledged and
   ignored. Failed processing lands in the dead-letter log and audit trail.

Event mapping: push → `repository.commit`; pull_request opened/updated →
`repository.pullRequest.opened`, merged/closed → `.merged`/`.closed`;
workflow_run completed (failure) → `cicd.build.failed` → corrective task;
deployment_status failure → `cicd.deployment.failed` (P1); release published →
`repository.release.created`.

## 6. Regression gate

- `npm run guardian:record-baseline` records the contract-suite results for
  the current verified commit into `docs/guardian/regression-baseline.json`.
- `npm run guardian:regression-gate` re-runs the suites and fails CI on any
  confirmed regression (baseline pass → current fail) or removed
  critical-path test. Existing baseline failures are reported but do not gate.
- The gate is wired into the Guardian CI workflow after the contract tests.

## 7. Durable state

Migration `supabase/migrations/0005_guardian_operations.sql` adds the
Guardian operational tables (`guardian_state`, `guardian_events`,
`guardian_webhook_deliveries`, `guardian_incidents`, `guardian_approvals`,
`guardian_audit`), all with RLS enabled and no public policies — service-role
access only. The runtime persists a versioned snapshot (tasks, incidents,
waivers, baseline, verified commit, bounded event log, audit tail) to
`guardian_state` on shutdown and restores it strictly on startup: an unknown
or malformed snapshot refuses to load rather than silently resetting memory.

## 8. Dashboard

`/guardian` (route `src/routes/guardian.tsx`) renders live operational data:
runtime status, permission level, open tasks/incidents, recent decisions,
regression baseline and waivers, and integration configuration. Access
requires a signed-in `admin` account whose email is in
`GUARDIAN_OWNER_IDENTITIES`; everyone else sees a restriction notice and no
operational data.

## 9. Verification levels

Capabilities are classified honestly:

- **Implemented and locally tested:** permission model, approval ledger,
  waiver logic, cache quota recovery, tool registry executor, runtime
  lifecycle and state restoration, incident management, webhook endpoint
  (HMAC, replay, rate limit, dedup, dead letter), regression gate logic,
  cache/resource monitors, dashboard data — all covered by
  `src/guardian/*.test.ts` (337 contract tests).
- **CI verified:** contract tests, migration validation, regression gate,
  invariant audit and build run in the Guardian workflow on this branch.
- **Hosted-staging verified: not yet.** Webhook delivery from real GitHub,
  Supabase persistence against the live database, and the dashboard behind a
  real session require owner-provisioned configuration and a deployment.
- **Production verified: not yet.** Deployment authority was not granted.
