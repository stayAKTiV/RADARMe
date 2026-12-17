# Test Report

**Candidate under review:** `4c6b7543dc578fe3bc6d72c7a5d7b8b0bade5aa0`

## Latest GitHub evidence

The latest candidate is the head of PR #23 and the `phase-two-finalization` remote branch. The predecessor `f0b2834` passed build workflow `50139077668`; Guardian workflows `50139081597` (pull request) and `50139063496` (push) failed at the Guardian audit because `docs/guardian-report.md` reproduced the forbidden client-variable pattern as literal prose. The failure was not suppressed or reclassified as a pass. Fresh GitHub workflows for the current candidate are pending.

The complete local suite was rerun on exact SHA `4c6b7543dc578fe3bc6d72c7a5d7b8b0bade5aa0`: Guardian V3 passed, typecheck passed, lint passed with five pre-existing warnings, migration validation passed, contract tests passed 147/147, both production builds passed, the Node smoke probe returned HTTP 200 with `STAY AKTIV`, and Playwright passed 26/26 across desktop and mobile Chromium emulation.

| Command/evidence | Result |
|---|---|
| `npm run guardian:audit` | Required gate; V2 static architecture/security/persistence/migration/docs checks |
| `npm run typecheck` | PASS, zero TypeScript errors |
| `npm run lint` | PASS, zero errors; five existing Fast Refresh warnings are documented |
| `npm run test:migrations` | PASS, ordered schema/RLS/index/trigger checks; no DROP/seed |
| `npm run test:contract` | PASS, **147/147**, supported runner; includes four durable scenarios |
| `npm run build` | PASS, default Cloudflare module preset |
| `NITRO_PRESET=node-server npm run build` | PASS, Render target |
| Node bundle smoke | PASS, HTTP 200 and `STAY AKTIV` present |
| `npm run test:e2e` | PASS, **26/26**, desktop and mobile Chromium emulation |
| Physical iPhone/Android | NOT VERIFIED; no physical device evidence |
| Live Supabase | NOT VERIFIED; controlled adapter mocks only |
| Production disk/restart | NOT VERIFIED; deployment was not performed |
| Standalone durable Vitest/tsx invocation | NOT VERIFIED; unsupported invocation is not a pass claim |

No production migrations, data changes, secret changes, deployment, merge, or branch-protection changes were performed. Run the exact current gates again on the final branch tip after review because this closure adds Guardian and migration-validator code.
