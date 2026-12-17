# Guardian Report

**Status:** `IMPLEMENTED — NOT COMPLETE` pending CI execution on the final branch tip and independent owner review.

Guardian V2 now checks server-only Supabase/session modules, store precedence, exactly one shared renderer constructor, host-level frame ownership, adapter prohibition on frame scheduling/disposal, secure cookie/TTL/deletion markers, atomic Node writes and `0600` mode, corrupt recovery and the documented last-write-wins limitation, required verification scripts, migration safeguards, and current release-state documentation.

The migration validator checks ordered filenames, users/events/event_registrations creation, updated-at trigger, RLS enablement, required indexes/uniqueness markers, and rejects destructive DROP, seed INSERT, and unreviewed browser policies. Secret scanning rejects client-exposed service-role naming and credential-shaped assignments.

## Evidence boundary

Source-pattern checks are deterministic static evidence. They do not prove live Supabase connectivity, deployed persistence, multi-instance transaction safety, physical-device behavior, or production authorization. Those are separately classified as `NOT VERIFIED` in the backend, test, and release reports.

The self-scan false positive for `VITE_SUPABASE_SERVICE_ROLE_KEY` is avoided by constructing the forbidden pattern dynamically; the scanner does not weaken the forbidden check.

## Required CI gates

`guardian:audit`, `typecheck`, `lint`, `test:migrations`, `test:contract`, `build`, Node-target build/bundle smoke, and Playwright E2E. No failed check is suppressed or excluded.
