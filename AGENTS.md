# RADARMe Repository Guidance

Keep the main branch in a working state. Do not rewrite published history with force pushes, rebases, or amended commits. Preserve existing product behavior unless a task explicitly authorizes a breaking change.

Before submitting changes, run the project lint, production build, and relevant Playwright end-to-end tests.

## Read first

Every agent working in this repository must read, in order:

1. `docs/architecture/AGENT_OPERATING_DIRECTIVE.md` — how we work, verified repo facts, corrections to the product brief
2. `docs/architecture/GITHUB_ACCESS.md` — which credential can push, and the two commit paths
3. `docs/architecture/AGENT_ROLES.md` — who owns which files, and what not to touch
4. `docs/architecture/RADARME_MASTER_ARCHITECTURE.md` — the four layers, the eight rooms
5. `docs/architecture/WORKSTREAMS.md` — build order and workstream ownership

## Non-negotiable

- **Never commit to `main`.** Every change lands on a feature branch and a PR.
- **No build may exist only locally.** If it is not pushed and visible in a PR, it does not exist.
- **Report real CI status.** Quote the workflow result. If it has not run, say "pending".
- **Only the Principal Architect changes `src/config/environment/`.** Request changes; do not self-serve.
- **PR #9 (`fix/module-import-failure`) is protected — do not touch.**
- **Never write a token, secret or credential into a file, commit, log or PR body.**

## Verify before opening a PR

```bash
npm run verify   # typecheck + lint + contract tests + build
```

State exactly which checks you ran and what they returned.
