# Test Report

**Candidate under review:** `b48cd2319ce25ef237b609854e5c75fcb1cf0cf6`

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
