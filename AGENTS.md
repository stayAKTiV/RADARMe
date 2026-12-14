# RADARMe Repository Guidance

Keep the main branch in a working state. Do not rewrite published history with force pushes, rebases, or amended commits. Preserve existing product behavior unless a task explicitly authorizes a breaking change.

Before submitting changes, run the project lint, production build, and relevant Playwright end-to-end tests.

## Adding a build

New builds and features are registered in `src/features/registry.ts`. The Studio
menu (`AppShell.tsx`) and the cache preloader (`appCache.ts`) both derive from
it, so a new feature touches its own folder plus one registry entry — not core
files. The full walkthrough, including routes, nav, precache and the pre-ship
checklist, is in [`docs/ADDING_A_BUILD.md`](docs/ADDING_A_BUILD.md).

`playwright.config.ts` uses Playwright's own browser by default. Set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` only if your machine keeps Chromium
elsewhere; never hardcode a browser path in the config.
