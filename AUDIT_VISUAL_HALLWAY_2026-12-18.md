# RADARMe repository audit — visual language and hallway fixes

**Date:** 2026-12-18
**Branch:** `feature/hallway-design-audit` (based on `origin/main`, `528efff`)
**Scope:** repository design/3D interface, responsive and accessibility behavior, architecture/build, and asset/performance risks. This is a code-and-preview audit, not a security certification or full device matrix.

## Executive summary

The repository presents a hybrid visual system: an editorial, high-contrast STAY AKTIV brand shell around a navigable Three.js gallery. The hallway’s intended visual language is warm architectural lighting, cream surfaces, black frames, restrained brass accents, and compact wayfinding. The principal confirmed visual defect was geometric: doors and plaque assemblies in a 2.6-unit wing corridor were wider than their allocated positions, causing adjacent assemblies to crowd/overlap. The layout now allocates even bays and scales the complete horizontal door assembly to fit. A local browser preview rendered the hallway after its initial scene-load delay; the visible plaque is positioned above and centered over its doorway. Fine alignment across every wing/camera angle still needs mobile and interaction-level E2E confirmation.

## Findings and fixes started

### Visual language / core design
- **Finding:** shared CSS declared Space Grotesk and Inter while the app loads Archivo; global gold/glow tokens were neutral white rather than the warm brass used by the hallway’s stated palette. This diluted consistency between the gallery and surrounding interface.
- **Change:** shared display/body tokens now use the loaded Archivo family, and shared gold/glow tokens use brass-toned values. Hallway-specific display/serif/mono tokens remain distinct.
- **Finding:** primary hallway wayfinding plaques were visually oversized relative to their supporting geometry.
- **Change:** the main hallway plaque was reduced while retaining its texture aspect ratio and moved slightly upward.

### 3D hallway / door geometry
- **Finding:** the wing corridor is 2.6 units wide; previous door centers were approximately ±0.433 units while frames were 1.16 units wide and plaques 1.08 units wide, so neighboring assemblies could intrude into one another’s space.
- **Change:** `getWingDoorLayout` now evenly allocates usable corridor width, computes horizontal scale per bay, and uses consistent center/hinge/leaf offsets. Door leaves, trim, thresholds, and plaques apply the same scale. Geometry tests cover two- and three-door cases.
- **Preview evidence:** local browser preview at `/` eventually rendered the 3D hallway. The observed view showed the visible plaque above and centered on its doorway. A first capture was blank because the scene had not completed loading. The deployed Render URL was previously observed only on its wake screen, so it did not provide usable comparison evidence. The supplied narrow portrait screenshot remains the reference for checking crowded tags.

### Responsive / accessibility
- **Finding:** Hallway/Map controls exposed tab semantics without implementing a complete tablist/tabpanel pattern.
- **Change:** replaced incomplete tab semantics with a labeled group and `aria-pressed` state.
- **Finding:** the registry room assigned hover hotspot indices only in some interaction cases, risking inconsistent hover/focus state for inert/non-clickable artifacts.
- **Change:** hover indices now apply to hoverable artifact/plinth meshes regardless of click eligibility; navigation remains gated by destination and interaction type.
- **Open:** no static accessible inventory of 3D hallway destinations was confirmed; the custom image detail dialog lacks complete focus management; canvas resize is tied to window resize rather than container/visualViewport changes; short-height portrait HUD overlap is a risk. These require additional product/design decisions and focused tests.

### Architecture / build
- **Strengths:** React 19 + TanStack Start/Router, TypeScript, Vite/Nitro and shared room registry/stage architecture are documented; contract suites are discovered by convention. `npm run verify` includes typecheck, lint, migration and contract tests, and production build.
- **Change:** a pre-existing Prettier-only violation in `RadarRoomLoungeStage.tsx` was minimally formatted so it no longer blocks the repository verification gate.
- **Open:** CI’s build workflow should be checked for explicit typecheck parity with local `verify`; current verification passed, but that does not establish CI equivalence. The route map has a stale RADARMusic description saying the route still renders distribution content, while handoff docs say a celestial room exists. Resolve the doc/code mismatch before treating route-map text as authoritative.

### Assets / performance / operational risks
- **Open / unmeasured:** large bundled media and texture memory use, WebGL frame scheduling while hidden, and low-memory mobile behavior have not been profiled. These are risks, not measured regressions.
- **Open / verify:** the service worker’s successful-navigation caching may reuse a root response; whether personalized data can enter that cache was not established in this pass. Review cache boundaries before making a privacy claim.
- **Open:** a weak example session-secret placeholder was noted in repository configuration; determine whether it is strictly example-only and ensure production requires a non-default secret. No secret values were copied into this report.
- **Open:** E2E coverage for 3D rooms remains incomplete. A later full-suite attempt started and ran partway, then was terminated before completion. It emitted a Vite import-protection warning: `session.functions.ts` imports `rateLimit.server` through the route/client graph; verify the intended server-function boundary.

## Validation and status

- `npm run verify` — **passed** (typecheck, lint, migration checks, contract tests, production build).
- `git diff --check` — **passed** at the last inspection.
- Browser preview — **rendered locally after scene startup**, with the limitations above; remote Render preview remained unavailable during wake-up.
- Playwright E2E — **partial; not a full-suite pass**. The first attempt collided with the already-running Vite process. The retry reached tests and passed multiple authenticated room-stage, Escape-return, reduced-motion, forged-session, and mobile portrait checks. Two assertions failed: the Store/Hub/Distribution passage test expects a `Distribution Services` button where the rendered Store & Hub passage exposes `RADARStore` and `RADAR Hub`; the unauthenticated Distribution route test expects a `RADARMusic Distribution Services` heading that is not present. These look like test/route-contract drift and need deliberate resolution. The 54-test suite was terminated before completion; it was not visually validated at all mobile dimensions or hallway camera angles.
- Changes are local and uncommitted on the dedicated feature branch. Nothing was pushed or deployed.

## Recommended next audit/fix slice

1. Resolve whether the two failed E2E expectations are stale or expose route behavior regressions; then rerun the complete suite and verify short-height portrait/landscape plus two-/three-door wing spacing from more than one camera angle.
2. Add a static, keyboard-accessible destination inventory and complete focus return/containment behavior for the image detail dialog.
3. Resize the renderer with `ResizeObserver`/visual viewport changes and pause rendering when the document is hidden; profile representative mobile GPU/memory conditions.
4. Correct route-map/handoff drift and align CI typecheck with local verification.
5. Inspect service-worker cache keys and session-secret defaults as separate privacy/configuration checks.
