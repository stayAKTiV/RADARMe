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
- **Follow-up fix:** the CI build workflow now runs `npm run typecheck` explicitly. The stale RADARMusic route-map gap was removed, and a contract assertion now guards against the obsolete Distribution description returning.

### Assets / performance / operational risks
- **Open / unmeasured:** large bundled media and texture memory use, WebGL frame scheduling while hidden, and low-memory mobile behavior have not been profiled. These are risks, not measured regressions.
- **Open / verify:** the service worker’s successful-navigation caching may reuse a root response; whether personalized data can enter that cache was not established in this pass. Review cache boundaries before making a privacy claim.
- **Open:** a weak example session-secret placeholder was noted in repository configuration; determine whether it is strictly example-only and ensure production requires a non-default secret. No secret values were copied into this report.
- **Follow-up fixes:** the observed Vite server-only import-protection warning was caused by rate-limiter initialization at module scope; initialization now occurs inside server-function handlers. The initially failing passage/gate assertions expected obsolete room labels and a three-door Store & Hub wing; they now assert the current two-door registry and the RADARKit/The RADARRoom wing. The two previously failing focused E2E tests and an account-registration/session-persistence check pass after those corrections. The full E2E suite remains incomplete in this audit session.

## Validation and status

- `npm run verify` — **passed** (typecheck, lint, migration checks, contract tests, production build).
- `git diff --check` — **passed** at the last inspection.
- Browser preview — **rendered locally after scene startup**, with the limitations above; remote Render preview remained unavailable during wake-up.
- Playwright E2E — three focused checks pass: wing navigation, signed-out Distribution gate, and account registration with session persistence after clearing local storage. The earlier CI run completed 50 tests successfully but failed four assertions across desktop/mobile Chromium; inspection confirms those failures were the stale gate and wing labels corrected in this follow-up. A complete CI rerun on the corrected branch is pending; mobile landscape and every hallway camera angle remain unverified.
- The initial hallway-audit commit is already pushed to the dedicated feature branch; these follow-up corrections and this report update are pending commit and push. No deployment has been triggered.

## Recommended next audit/fix slice

1. Rerun the complete E2E suite and verify short-height portrait/landscape plus two-/three-door wing spacing from more than one camera angle.
2. Add a static, keyboard-accessible destination inventory and complete focus return/containment behavior for the image detail dialog.
3. Resize the renderer with `ResizeObserver`/visual viewport changes and pause rendering when the document is hidden; profile representative mobile GPU/memory conditions.
4. Review any remaining route-map/handoff drift after the route-map correction.
5. Inspect service-worker cache keys and session-secret defaults as separate privacy/configuration checks.
