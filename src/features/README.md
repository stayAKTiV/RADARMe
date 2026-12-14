# Features

One folder per build/feature, plus `registry.ts`.

```
src/features/
  registry.ts        ← the only file you edit to register a feature
  README.md          ← this file
  <feature-id>/      ← your feature's components, hooks, styles
```

## The rule

A new feature touches **its own folder** and **one entry in `registry.ts`**.
It does not touch `AppShell.tsx`, `appCache.ts`, or `radarme-sw.js`.

## What the registry drives

| Consumer | What it reads |
| --- | --- |
| `src/components/layout/AppShell.tsx` | `navFeatures()` → the Studio menu |
| `src/lib/appCache.ts` | `precacheMap()` → route → media to warm |

Both derive from `FEATURES`, so a registered feature appears in the menu and
gets its media warmed without any further wiring.

## Adding a feature

1. Create `src/features/<feature-id>/` with your components.
2. Add a route file in `src/routes/` (see `src/routes/README.md`).
3. Add one entry to `FEATURES` in `registry.ts`.
4. If it needs offline media, list the URLs in `precache`.

Full walkthrough, including the service-worker precache list and the pre-ship
checklist: [`docs/ADDING_A_BUILD.md`](../../docs/ADDING_A_BUILD.md).
