# Test Report

**Candidate under review:** `a0f31296d155a99167ccfaf9466497bbe14784af`

## Latest GitHub evidence

The latest candidate is the head of PR #23 and the `phase-two-finalization` remote branch. For exact SHA `a0f3129`, Guardian workflows `50145161450` (pull request) and `50145150356` (push) passed, and Render Node workflow `50145161689` passed. One Render check was intentionally skipped in pull-request context.

The complete local suite was rerun on exact SHA `a0f31296d155a99167ccfaf9466497bbe14784af`: Guardian V3 passed, typecheck passed, lint passed with five pre-existing warnings, migration validation passed, contract tests passed 147/147, both production builds passed, the Node smoke probe returned HTTP 200 with `STAY AKTIV`, and Playwright passed 26/26 across desktop and mobile Chromium emulation.

| Command/evidence | Result |
|---|---|
| `npm run guardian:audit` | PASS — V3 static architecture/security/persistence/migration/docs checks |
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
