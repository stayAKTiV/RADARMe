# RADARMe Guardian agent

Guardian is the RADARMe program’s regression-shield agent. Its purpose is to detect drift, broken invariants, failed verification, unsafe database changes, and accidental secret exposure before a change is promoted.

## Operational attachment

Guardian is attached to the RADARMe repository through [`.github/workflows/radarme-guardian.yml`](../.github/workflows/radarme-guardian.yml). It runs on:

- every pull request;
- pushes to `main` and `phase-two-finalization`;
- manual workflow dispatch;
- a nightly UTC schedule at 03:17.

The workflow runs the dependency-free `npm run guardian:audit` check, typecheck, lint, architecture contract tests, and production build. It also verifies that the checks do not generate repository changes. Existing Render deployment and end-to-end checks remain in the separate build/deploy workflow.

## Safety model

Guardian is always ready to evaluate supported repository events, but it is not an always-running process and it does not autonomously merge, deploy, provision infrastructure, rotate credentials, migrate accounts, or modify production data. A failed Guardian run blocks confidence in the change and leaves the owner a concrete review signal.

The installed `radarme-guardian` skill supplies the review policy and escalation rules. The repository workflow supplies deterministic enforcement. Together they form a governed monitor rather than an unconstrained autonomous agent.

## Protected invariants

Guardian checks and reviews:

- server-only Supabase service-role access;
- preservation of the existing authentication API and signed HttpOnly/SameSite sessions;
- one shared WebGL renderer, host-owned frame scheduling, and adapter ownership boundaries;
- atomic Node persistence primitives, private file mode, corrupt-file recovery, and the documented multi-instance limitation;
- D1 → opt-in Supabase → Node fallback precedence;
- migration safety and absence of foundation-table seed data;
- Supabase production-switch warnings;
- required typecheck, lint, migration, contract-test, build, and E2E gates;
- event-registration transaction requirements for future capacity handling.

## Supabase production guardrail

Do not add both `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the current Render production service until an owner-approved account migration rehearsal, login/profile verification, rollback plan, and production-switch decision are complete. Adding both variables changes the active account store from the existing Node file store to Supabase; the new Supabase database currently contains no accounts.

## Current baseline

## Guardian V3 evidence boundary

Guardian’s source-pattern checks are deterministic repository checks: they can prove ownership markers, forbidden client-secret patterns, migration text safeguards, required scripts, and documentation markers. They cannot prove live Supabase connectivity, production disk persistence, multi-instance transaction safety, physical-device behavior, or a deployed service. Those require runtime/integration/production evidence and are reported separately as `NOT VERIFIED` until executed.

The current candidate is `4c6b7543dc578fe3bc6d72c7a5d7b8b0bade5aa0` on `phase-two-finalization`, reviewed through PR #23. The predecessor `f0b2834` failed Guardian workflow `50139081597` because the report itself contained the forbidden client-variable pattern as literal prose; its build workflow `50139077668` passed. The current candidate has passed the complete local suite and awaits fresh GitHub workflows. PR #22 is represented by PR #23. The repository has the server-only Supabase account adapter and foundation migrations, but no production account migration or production store switch has occurred.
