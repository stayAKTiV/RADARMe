# Guardian — Operations Guide

**Status:** Phase 1 (core library). Guardian is not yet wired to a runtime;
this document describes what exists today, how to verify it, and exactly what
is required to bring it online.

---

## 1. Verifying Guardian locally

```bash
npm run typecheck        # TypeScript, strict
npm run lint             # ESLint + Prettier
npm run test:contract    # all suites, including src/guardian/*.test.ts
npm run build            # production bundle
```

Guardian adds **zero dependencies**; its suites run in the existing contract
runner (`node scripts/run-contract-tests.mjs`) and are picked up by CI
automatically — no workflow changes were needed.

## 2. Using the library

```ts
import { GuardianCore } from "@/guardian";

const guardian = new GuardianCore({ permissionLevel: "approvedExecution" });
const { ingest, task } = guardian.handleEvent({
  id: "run-1234",
  kind: "cicd.build.failed",
  source: "github-actions",
  occurredAt: new Date().toISOString(),
  payload: { conclusion: "failure" },
});
// ingest.status === "accepted"; task.state === "TRIAGED", task.severity === "P2"
```

Rules encoded in the core:

- Malformed events are rejected before triage; replays (same event id) are
  dropped; a producer exceeding the per-window ceiling is rate-limited.
- Informational events (`build.passed`, `commit`, …) are audited but never
  open tasks.
- P0/P1 events open tasks requiring **owner authorization**; Guardian can
  triage but not approve them.
- A task cannot reach COMPLETED without evidence covering every verification
  criterion. Tool success alone is not completion.

## 3. Configuration

| Setting             | Where                             | Today                                                              |
| ------------------- | --------------------------------- | ------------------------------------------------------------------ |
| Permission level    | `GuardianCore` config             | fixed at construction; escalation is impossible by design          |
| Webhook secret      | `GUARDIAN_WEBHOOK_SECRET` env var | **not provisioned** — Phase 2 endpoint must fail closed without it |
| Durable state store | `GuardianStateStore` adapter      | in-memory only; D1 adapter pending owner decision                  |

## 4. What requires owner approval before it can proceed

1. **Webhook secret provisioning** and GitHub webhook configuration
   (Level 3: credential change).
2. **D1 table for Guardian snapshots** — uses the existing `radarme-users`
   database; schema addition to a production database is a Level 3 action.
3. **Any P0/P1 recovery action** Guardian triages — always
   `ownerAuthorization`.
4. **Protected-branch merges and production deploys** — outside Guardian's
   powers at every phase.

## 5. Test coverage map

| Behaviour                                                                                                                                           | Suite                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Event validation, unknown categories, replay, rate ceiling, severity mapping                                                                        | `guardianEvents.test.ts`      |
| Permission levels, fail-closed, approval records, self-escalation refusal                                                                           | `guardianPermissions.test.ts` |
| Task lifecycle, unverified completion, partial evidence, illegal transitions, owner-level gating, audit trail                                       | `guardianTasks.test.ts`       |
| Regression classification (existing/flaky/environment/confirmed), removed tests, waiver evidence                                                    | `guardianRegression.test.ts`  |
| Cache inventory, stale/quota detection, protected categories and keys, unknown owners, manifest budget                                              | `guardianPolicy.test.ts`      |
| Health severity, bounded autonomy, worst-severity reporting                                                                                         | `guardianPolicy.test.ts`      |
| Webhook signatures (valid, tampered, wrong secret, missing secret/header, malformed)                                                                | `guardianWebhooks.test.ts`    |
| Core triage, informational events, owner-level task creation, replay drop, bounded retries, audit immutability, snapshot round-trip and strict load | `guardianCore.test.ts`        |

Simulated failure conditions covered: invalid webhook signature, webhook
replay, CI build failure, unauthenticated recovery attempt, cache threshold
breach, unknown-owner cleanup, failed tool execution (retry exhaustion),
regression in a critical path, corrupt operational snapshot.

## 6. Runbook (once Phase 2 wiring lands — none of this is live yet)

- **CI build failed** → `cicd.build.failed` event → P2 task, Guardian may run
  verification tools itself (contract tests, typecheck) and report evidence.
- **Deployment failed** → P1 task, owner approval required for any recovery.
- **Cache threshold exceeded** → P3 task; Guardian produces a **dry-run
  deletion manifest**; application requires explicit approval + executor.
- **Authentication failure spike** → P0, protective containment
  recommendation only; immediate escalation.

## 7. Evidence

- Commit implementing Phase 1: see the PR this document ships in.
- Checks run locally on 2026-12-18: typecheck ✅, lint ✅,
  contract tests **183/183** ✅ (35 new), production build ✅.
- Not verified: any behaviour in production or staging (nothing is deployed).
