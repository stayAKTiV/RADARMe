# Phase Three: Supabase repository adapter

RADARMe now contains an opt-in server-only repository adapter for the approved Supabase project. It implements the existing `UserStore` account contract and does not introduce Supabase Auth or change the signed HttpOnly session implementation.

## Runtime selection

`src/lib/users.server.ts` selects stores in this order:

1. Cloudflare D1 when the `DB` binding is present.
2. Supabase PostgREST when both server-only variables are present.
3. The existing Node file-backed store as the local/development fallback.

This keeps the adapter available for rehearsal and controlled server deployments without silently migrating Render or changing production storage. No production switch, account migration, or data write was performed as part of this change.

## Server-only configuration

Set these variables only in the server runtime that is authorized to access the database:

```dotenv
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<server-only-service-role-key>
```

For the approved project, the project ref is `tdfswtsxauyyoyjgxjkl`, so the URL is expected to be `https://tdfswtsxauyyoyjgxjkl.supabase.co` when configuring that environment. The service-role key must be stored in the hosting provider’s secret manager or environment settings and must never be placed in `VITE_*` variables, committed to Git, returned by a server function, or imported from browser code.

**Do not add these variables to the existing Render production service yet.** Adding both variables immediately switches account persistence from the existing Node file store to Supabase. Because the new Supabase database currently has no accounts, existing users could no longer authenticate until an owner-approved account migration and rehearsal have completed. Configure Supabase first only in an isolated staging/rehearsal environment, then verify login, password changes, profiles, email verification, onboarding, rollback, and the final production-switch decision.

The adapter uses native server-side `fetch` against the Supabase PostgREST endpoint. No browser Supabase client is created and no browser-facing RLS policy is added. The database tables remain protected by RLS; the server repository is the controlled trust boundary for this phase.

## Contract behavior

The adapter preserves the domain behavior in `users.core.ts`:

- email normalization and validation;
- password hashing and verification using the existing password module;
- timing-safe dummy verification for unknown emails;
- UUID, timestamptz, jsonb genre-array, and boolean mappings;
- unique email and username conflicts mapped to existing account results;
- profile, verification, onboarding, password, lookup, and count operations.

The repository never returns `password_hash` in a `PublicUser` value.

## Transaction boundary and future events

The current adapter is intentionally limited to the existing account model. PostgREST requests are suitable for these single-row account operations, but a future event-registration repository must not compose capacity checks and registration inserts as independent browser or server requests. That work must use an authoritative Postgres transaction, most likely a narrowly scoped SQL function/RPC or a direct server-side Postgres connection, with a database constraint/locking strategy that prevents capacity races.

Before production adoption, the owner still needs to approve a migration rehearsal for existing accounts, choose the production runtime, configure secrets, and authorize the actual store switch. This implementation does not perform any of those actions.
