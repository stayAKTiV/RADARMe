# Guardian Report

**Status:** `IMPLEMENTED — NOT COMPLETE`; the latest CI Guardian run failed on a documentation self-scan false positive, while the latest build workflow passed.

Guardian V3 checks server-only Supabase/session modules, store precedence, exactly one shared renderer constructor, host-level frame ownership, adapter prohibition on frame scheduling/disposal, secure cookie/TTL/deletion markers, atomic Node writes and `0600` mode, corrupt recovery and the documented last-write-wins limitation, required verification scripts, migration safeguards, and current release-state documentation.

The migration validator checks ordered filenames, users/events/event_registrations creation, updated-at trigger, RLS enablement, required indexes/uniqueness markers, and rejects destructive DROP, seed INSERT, and unreviewed browser policies. Secret scanning rejects client-exposed service-role naming and credential-shaped assignments.

## Evidence boundary

Source-pattern checks are deterministic static evidence. They do not prove live Supabase connectivity, deployed persistence, multi-instance transaction safety, physical-device behavior, or production authorization. Those are separately classified as `NOT VERIFIED` in the backend, test, and release reports.

The latest failure came from this report reproducing the scanner’s forbidden client-variable pattern as literal prose. The repair removes that literal from documentation and leaves the scanner’s forbidden check unchanged.

## Required CI gates

`guardian:audit`, `typecheck`, `lint`, `test:migrations`, `test:contract`, `build`, Node-target build/bundle smoke, and Playwright E2E. No failed check is suppressed or excluded.
