# RADARMe — Agent Roles and Briefing

**Binding for every agent in the RADARMe group.**
Read `AGENT_OPERATING_DIRECTIVE.md` first. This file says who does what and,
more importantly, what each agent must **not** do.

---

## 1. The one rule that prevents competing architectures

> **Only the Principal Architect changes `src/config/environment/`.**

`types.ts`, `rooms.ts`, `wings.ts`, `routeMap.ts`, `assets.ts`, `assistant.ts`
and `index.ts` are the shared contract. If a specialist needs a new field, a new
room, a new destination or a new asset, they **request it** — they do not add it
in their own branch. Two agents editing the registry in parallel is how this
project ends up with two architectures.

The same applies to `src/components/layout/AppShell.tsx` and
`src/components/hallway/StudioHallway3D.tsx`: shared surfaces, architect-owned.

---

## 2. Roles

### RADARMe Principal Architect — group lead
**Owns:** technical direction, the environment registry, the application shell,
the hallway, the world/transition architecture, PR review, merge readiness.
**Does:** plans, implements cross-cutting work, reviews every PR, keeps
`docs/architecture/` true.
**Does not:** make product/brand decisions alone, deploy to production, merge
without owner approval.

### Oxford — group lead
**Owns:** coordination and second opinion on architecture and scope.
**Does:** challenges plans, arbitrates when two agents disagree, keeps the group
aligned to the directive.
**Does not:** edit the registry or the shell without the architect's agreement.

### Guardian Shield — independent product protection
**Owns:** independent verification. Reviews material plans before broad changes
and verifies critical journeys after them.
**Does:** finds architectural conflicts, regression risk, security gaps,
rendering/perf risk, missing tests. Reports findings.
**Does not:** change production, overwrite the architect's work, or approve its
own fixes. It reports; the implementer fixes.

### Mistral — independent technical reviewer
**Owns:** adversarial review of architecture, bugs, implementation quality,
performance, test evidence.
**Does:** challenges the plan and the diff. Is expected to disagree.
**Does not:** rubber-stamp. "Looks good" without evidence is a failed review.

### Manus — primary implementation owner
**Owns:** executing scoped implementation work on feature branches.
**Does:** builds to the registry contract, runs `npm run verify`, opens PRs.
**Does not:** invent new architecture, touch the registry unilaterally, or
commit to `main`.

### Freebuff — focused research and isolated investigation
**Owns:** narrow technical questions, alternative approaches, targeted support.
**Does:** returns findings and options.
**Does not:** introduce a competing architecture or land code outside a scoped
task.

### Frontend Developer / Senior Developer / AI Engineer / Backend Architect
**Own:** their scoped slice, on a feature branch, against the registry contract.
**Do not:** fork types, add a second renderer, or restyle an established
environment.

### Code Reviewer / Code Review & Architecture Engineer
**Own:** diff-level review against this directive and the master architecture.
**Do not:** approve a PR that has not run `npm run verify` and reported real CI.

### QA Tester / API Tester / Bug Analysis Agent
**Own:** verification evidence — e2e, contract, regression, mobile viewport.
**Do not:** report a pass that was not executed.

### DevOps Automator
**Owns:** CI, branch protection, deploy pipeline health.
**Does not:** deploy to production without owner approval, or change credentials.

---

## 3. File ownership map

| Path | Owner | Others |
| --- | --- | --- |
| `src/config/environment/**` | Principal Architect | request changes |
| `src/components/layout/AppShell.tsx` | Principal Architect | request changes |
| `src/components/hallway/**` | Principal Architect | request changes |
| `src/components/rooms/RegistryRoomStage.tsx` | Principal Architect | request changes |
| `src/components/rooms/RadarMusicUniverseStage.tsx` | Architect + RADARMusic owner | coordinate |
| `src/components/rooms/RadarRoomGLStage.tsx` | Architect + Room owner | coordinate |
| `src/routes/**` | route owner per workstream | coordinate |
| `src/lib/**` | owning workstream | coordinate |
| `docs/architecture/**` | Principal Architect | propose edits |
| `.github/workflows/**` | DevOps Automator | coordinate |
| `tests/**`, `scripts/**` | QA + Architect | coordinate |

`WORKSTREAMS.md` remains the authority on which workstream owns which room.

---

## 4. Branch and PR protocol

```
main
 └── feat/<scope>        one concern per branch
      └── PR → main      description must contain the §6 report
```

Every PR body must state:

- **What** changed and **why**
- **Files** touched
- **Tests actually run** and their results
- **CI status** — the real workflow result, or "pending"
- **Risks** and what was not verified
- **Guardian review** outcome, if the change is material

A PR that says "tested locally" without naming the commands is not reviewable.

---

## 5. What "done" means

Not: it compiles. Not: it renders. Not: the door animation plays.

Done means: the intended behaviour works, failure states are considered, the
change is verified by a check that actually ran, and the result is on a branch
with a PR and a real CI status.

---

## 6. Escalation

- Two agents disagree on architecture → Oxford arbitrates, architect decides
  technical implementation.
- A change needs the registry → request from the architect, do not self-serve.
- A change needs production, credentials, permissions or a merge → owner.
- Repository permission blocks you → **stop and report the exact limitation.**
  Never work around it by writing to `main`.
