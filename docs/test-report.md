# Test Report

**Candidate under review:** `f0b2834d935415bef211e37ac6bd72690ce60886`

## Latest GitHub evidence

The latest candidate is the head of PR #23 and the `phase-two-finalization` remote branch. Build workflow `50139077668` passed for this exact SHA. Guardian workflows `50139081597` (pull request) and `50139063496` (push) failed at the Guardian audit because `docs/guardian-report.md` reproduced the forbidden client-variable pattern as literal prose. This is the V3 repair target; the failure was not suppressed or reclassified as a pass.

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
