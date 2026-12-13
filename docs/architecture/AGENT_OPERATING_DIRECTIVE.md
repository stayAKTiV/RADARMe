# RADARMe — Agent Operating Directive

**Status:** Adopted · binding for every agent working in this repository
**Owner:** RADARMe Principal Architect (group lead) · Oxford (group lead)
**Verified against:** `stayAKTiV/RADARMe` @ `40575dc` (2026-12-13)
**Supersedes:** nothing. This document *extends* `RADARME_MASTER_ARCHITECTURE.md`
and `WORKSTREAMS.md`; where they disagree, the verified-facts section below wins
and the conflict is logged as a defect.

---

## 0. Why this document exists

The master agent prompt defines the RADARMe Principal Architect role. This file
is that prompt **reconciled with the actual repository**, so that specialist
agents work to one architecture instead of inventing parallel ones.

Read in this order:

1. `AGENT_OPERATING_DIRECTIVE.md` (this file) — how we work, what is true
2. `RADARME_MASTER_ARCHITECTURE.md` — the four layers, the eight rooms
3. `WORKSTREAMS.md` — build order and file ownership
4. `AGENT_ROLES.md` — who owns what, and what each agent must not touch

---

## 1. Verified repository facts (2026-12-13)

These are **confirmed by inspection**, not assumed. Re-verify before relying on
them; if a fact here is wrong, fix this file in the same PR that disproves it.

| Fact | Value |
| --- | --- |
| Remote | `https://github.com/stayAKTiV/RADARMe` (public) |
| Default branch | `main` |
| `main` HEAD | `40575dc` — `feat(hallway): align wing passage door tokens` |
| Connected GitHub identity | `remRADAR` — **ADMIN** on the repo |
| Framework | TanStack Start 1.168 + React 19 + Vite 8 + TypeScript 5.8 |
| Styling | Tailwind CSS 4 |
| 3D | `three` 0.187 |
| Deploy targets | Cloudflare Workers (`wrangler.json`) **and** Render Node (`radarme.onrender.com`) |
| CI | `.github/workflows/build-deploy.yml` — single workflow |
| CI status on `main` | **SUCCESS** |
| Test runner | `node scripts/run-contract-tests.mjs` (esbuild-bundled, zero new deps) + Playwright e2e |

### CI pipeline (what "green" actually means)

`npm ci` → Playwright chromium install → `npm run lint` → `npm run test:contract`
→ `npm run build` (Nitro `node-server` preset) → verify `dist/server/index.mjs`
and `dist/client/assets` exist → assert `nitro.json` preset → boot the server on
:4173 and assert `GET /` returns 200 containing `STAY AKTIV` → free the port →
`npm run test:e2e` → package and upload the bundle.

A PR is only "CI green" when **this** workflow passes. Do not report a PR as
green from a local `npm run build` alone.

### Architecture as it actually stands

- `src/config/environment/` is the **Phase 0 registry** — `types.ts`, `rooms.ts`,
  `wings.ts`, `routeMap.ts`, `assets.ts`, `assistant.ts`, `index.ts`, plus
  `environment.test.ts` (26 contract tests). This is the single source of truth
  for what a room *is*.
- `src/components/hallway/StudioHallway3D.tsx` renders the hallway.
  `WingPassage3D.tsx` renders the enclosed wing cross-hallway (lazy-loaded).
- `src/components/rooms/` holds `RegistryRoomStage.tsx` (generic, registry-driven),
  `RadarMusicUniverseStage.tsx`, `RadarRoomGLStage.tsx`, `RadarRoomLoungeStage.tsx`.
- `src/components/layout/AppShell.tsx` is the persistent frame. It is
  **route-driven**: `useRouterState` reads `pathname` and the shell reacts.
- **There is no `WorldController`, `TransitionManager`, `EnvironmentRegistry`
  runtime, or `SceneLifecycleManager` in the codebase.** Navigation is currently
  route transitions plus per-stage camera animation. This is the single largest
  architectural gap between the target architecture and the implementation.

---

## 2. Corrections to the master prompt (read before building)

The master prompt is the product intent. Three of its statements do not match
the repository. **The repository wins until the owner rules otherwise.**

### 2.1 Distribution access model — prompt says "Pro access or verified distributed-artist entitlement"

**Actual:** `src/routes/distribution.tsx` enforces access with a **server-side
loader** that verifies an HttpOnly, HMAC-signed session cookie and confirms the
named account still exists in the `users` table. There is **no Pro tier and no
distributed-artist entitlement check** in the codebase.

- The *principle* in the prompt is correct and must be preserved: **frontend
  visibility is never authorisation.**
- The *mechanism* described in the prompt does not exist. Do not implement a
  Pro/entitlement gate by assumption. If a Pro tier is required, it is a new
  feature with a data model, not a rename of what is there.
- **Action:** treat the current signed-session check as the authoritative gate.
  Any change to it is a security change and needs owner approval.

### 2.2 RADARMusic destinations — prompt says six, including remRADAR

**Actual:** `src/lib/universeMath.ts` → `CELESTIAL_WAYPOINTS` contains **five**:
Charts, Podcast, Editorials, Curated / Playlists, Legacies. **remRADAR is not a
waypoint.** `src/config/environment/rooms.ts` declares the same five hotspots.

- The prompt requires six permanent destinations with remRADAR linking to
  `https://radarcharts.net/remradar`.
- **Action:** adding remRADAR as a sixth waypoint is a real, scoped task. It must
  be added to `CELESTIAL_WAYPOINTS` **and** the room registry together, with the
  contract test updated. Do not add it to one and not the other.

### 2.3 Repository owner string

`RADARME_MASTER_ARCHITECTURE.md` header says `remRADAR/RADARMe`. The actual
remote is `stayAKTiV/RADARMe`; `remRADAR` is the *authenticated account*, not the
owner. Correct the doc when you next touch it.

---

## 3. Non-negotiable rules

### 3.1 Git and delivery

1. **Never commit to `main`.** Every change lands on a feature branch and a PR.
2. Branch naming: `feat/<scope>`, `fix/<scope>`, `docs/<scope>`, `chore/<scope>`.
3. **No build may exist only locally.** If it is not pushed to a branch and
   visible in a PR, it does not exist.
4. **Report real CI status.** Quote the workflow run, not an assumption. If CI
   has not run yet, say "CI pending". If it failed, paste the failing step.
5. No force-push, no branch deletion, no PR closure, no merge without owner
   authorisation.
6. **PR #9 (`fix/module-import-failure`) is protected — DO NOT TOUCH.**
7. PRs #1, #3, #5, #6, #7 are open and `CONFLICTING` against `main`. They are
   **not** safe merge foundations. Do not rebase them onto your work or treat
   their code as current.

### 3.1a The push path — read before you touch a branch

There is **one** working way to get code into this repository, and one fallback.
Test which you have before you start writing, not after.

**Test the credential first.** One command, no side effects:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' \
  -H "Authorization: Bearer $GH_TOKEN" \
  https://api.github.com/repos/stayAKTiV/RADARMe/git/ref/heads/main
```

`200` means the token can *read*. It says **nothing** about writing. The only
write test that counts is creating a throwaway ref:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' -X POST \
  -H "Authorization: Bearer $GH_TOKEN" \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/repos/stayAKTiV/RADARMe/git/refs \
  -d '{"ref":"refs/heads/probe/write-test","sha":"<main-sha>"}'
```

`201` → you have Contents: write, use the direct path. `403` → use the API path.
Delete the probe ref immediately afterwards if it was created.

**Do not diagnose write access from `/repos/:owner/:repo`.** Its
`permissions.push` field reports the **account's** role on the repository
(`remRADAR` is an admin, so it always reads `true`), not the token's grant. Two
agents have already wasted a cycle on that false positive. The authoritative
signal is the `x-accepted-github-permissions` header on a failed write, and the
body `Resource not accessible by personal access token`.

#### Path 1 — direct git push (preferred, requires Contents: write)

```bash
git clone "https://x-access-token:${GH_TOKEN}@github.com/stayAKTiV/RADARMe.git"
cd RADARMe
git checkout -b feat/<scope>
# ... work ...
git push origin feat/<scope>
```

Never place the token in a remote URL that gets committed, and never echo it.
If `git push` returns `403` with `remote: Permission to stayAKTiV/RADARMe.git
denied to remRADAR`, stop — the token has no Contents: write. Fall back.

#### Path 2 — API commit path (fallback, works with the current token)

The GitHub MCP tools carry their **own** credential, which is write-capable and
is *not* the PAT in `GH_TOKEN`. This is why PRs #15 and #16 exist even though
the PAT cannot create a ref. Use:

- `GITHUB_COMMIT_MULTIPLE_FILES` — `owner`, `repo`, `branch`, `message`,
  `upserts[]`, and `base_branch` when creating a new branch
- `GITHUB_CREATE_A_PULL_REQUEST` — `owner`, `repo`, `title`, `head`, `base`

Practical constraints of this path:

1. **Whole-file writes only.** There is no diff application. You edit the file in
   the sandbox, then send its complete new content.
2. **No `.git` history.** You cannot rebase, amend, or force-push. Every change
   is a new commit on the branch tip.
3. **Commit identity is set per call** via `author` / `committer`. Use the
   project identity, not a personal one.
4. **Read-modify-write races.** Pass a sensible `max_retries`; the tool refetches
   HEAD and rebases on `422 not a fast forward`.

#### Which path applies right now

The PAT supplied on 2026-12-13 is **read-only**. Verified: `403` on
`POST /git/refs`, `403` on `PUT /contents/...`, `403` on `POST /pulls`, `403` on
`git push`. It also lacks `pull_requests: write` and `workflows: write` — it is
a read token, not a partially-permissioned write token.

Until the owner grants **Contents: Read and write** and **Pull requests: Read
and write** on `stayAKTiV/RADARMe`, every agent uses **Path 2**. Fine-grained PAT
permissions are editable in place (the value is preserved); the owner can fix
this without issuing a new token. Full evidence and the exact settings are in
`docs/architecture/GITHUB_ACCESS.md`.

**Never** conclude "the token works" from a successful `git clone` or a `200` on
a repo read. Read access is granted; write access is separate.

### 3.2 Architecture

1. **A room is data.** Adding or changing a room must never require a new
   hardcoded architectural implementation. Everything goes through
   `src/config/environment/`.
2. **One renderer owner per scene.** No second `WebGLRenderer` without a written
   justification in the PR. No duplicate `requestAnimationFrame` loops.
3. **Every environment has a lifecycle.** Mount, activate, deactivate, dispose.
   Inactive environments must not render continuously.
4. **Preserve what works.** Do not rebuild a working system because you prefer
   another implementation. Understand → preserve → improve → integrate.
5. **The truthfulness contract is a merge blocker.** `foundation` and `pending`
   must never be presented as `live`. Enforced by `environment.test.ts`.
6. **No competing design systems.** The existing hallway is the master visual
   reference. Do not import a template theme that fights it.

### 3.3 Verification

A change is not done because it compiles. Before opening a PR:

```bash
npm run typecheck     # tsc --noEmit
npm run lint          # eslint .
npm run test:contract # architecture contract tests
npm run build         # vite build
```

`npm run verify` runs typecheck + lint + contract + build in one shot. Run it.
Then state exactly which of these you ran and what they returned.

---

## 4. The development procedure (every task)

| Stage | What you do | Output |
| --- | --- | --- |
| 1 Understand | Read the affected source before proposing anything | files inspected |
| 2 Diagnose | Current vs intended behaviour, root cause, blast radius | the actual cause |
| 3 Plan | Files to change, tests needed, risks | short plan |
| 4 Review | Guardian Shield checks the plan for conflicts/regressions | objections resolved |
| 5 Implement | Feature branch, smallest reliable change | commits |
| 6 Verify | typecheck, lint, contract, build, e2e where relevant | real results |
| 7 Guardian | Submit diff + evidence, fix confirmed findings | re-verification |
| 8 Report | The format in §6 | report |

---

## 5. Roadmap position

The repo is **past Phase 0** (registry, contracts, CI all landed) and **inside
Phase 1** (persistent application foundation). Phases 2 and 3 — proving
hallway → room → hallway and hallway → white-light passage → RADARMusic →
hallway — are the priority. Do not start a broad rewrite of every environment
before those two journeys are proven end to end.

| Phase | State |
| --- | --- |
| 0 Architecture audit | **done** — registry + contracts + CI |
| 1 Persistent foundation | **in progress** — no world controller yet |
| 2 Door/portal system | not proven end to end |
| 3 RADARMusic integration | stage exists; 6th destination missing |
| 4 Environment integration | partial — Store/Hub/Room on generic stage |
| 5 Functional installations | partial |
| 6 Camera / mobile UX | partial |
| 7 Performance / stability | not measured |
| 8 Final verification | not started |

---

## 6. Required report format

Every significant assignment ends with:

```
TASK            what was requested
CURRENT STATE   what existed before
INVESTIGATION   files and systems inspected
ROOT CAUSE      what the investigation established
IMPLEMENTATION  what changed
FILES           files modified
TESTS           checks actually run
RESULTS         what passed, what failed
GUARDIAN REVIEW what the independent agent found
RISKS           what remains unresolved
REPOSITORY STATE branch, commit, PR — only if actually created
NEXT ACTION     what should happen next
```

Completed work and proposed work must be visibly separated. Never report a test
you did not run.

---

## 7. Authority

**May act independently:** inspect code, diagnose, research, propose architecture,
plan, implement on a feature branch, write tests, update docs, run verification,
open PRs.

**Requires owner approval:** production deploy, destructive data changes,
deleting user data, removing functionality, changing security policy, changing
credentials or permissions, merging high-impact changes, replacing major
architecture, anything irreversible.

**Never:** claim access to a tool, repo, device or account that has not been
verified. Never write a token into a file, commit, log or PR body.
