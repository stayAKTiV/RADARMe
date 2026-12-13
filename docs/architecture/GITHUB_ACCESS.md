# GitHub Access — Verified State and Fix

**Last verified:** 2026-12-13
**Repository:** `stayAKTiV/RADARMe` (the old `remRADAR/RADARMe` remote redirects here; no mismatch found)
**Status:** the token currently in circulation is **read-only**. Agent pushes fail. Use the API path until this is fixed.

---

## 1. What the current token can and cannot do

Verified by direct API probe, not inference.

| Operation | Endpoint | Result |
|---|---|---|
| Read identity | `GET /user` | `200` — `remRADAR` (id `310276257`) |
| Read repo | `GET /repos/stayAKTiV/RADARMe` | `200` |
| Read refs / commits / branches | `GET /git/ref/...`, `/commits`, `/branches` | `200` |
| List pull requests | `GET /pulls` | `200` |
| Clone over HTTPS | `git clone` | succeeds |
| **Create branch** | `POST /git/refs` | **`403`** |
| **Push a commit** | `git push` | **`403`** |
| **Create/update file** | `PUT /contents/...` | **`403`** |
| **Open pull request** | `POST /pulls` | **`403`** |

On every failure the response carried:

```
x-accepted-github-permissions: contents=write; contents=write,workflows=write
x-accepted-github-permissions: pull_requests=write
```

and the body:

```json
{"message":"Resource not accessible by personal access token","status":"403"}
```

**Conclusion:** the token holds read access only. It lacks `Contents: write`,
`Pull requests: write` and `Workflows: write`. It is not a partially-permissioned
write token — it is a read token.

Token metadata: fine-grained PAT, expires **2026-12-23 23:54:30 UTC**.

### The false positive to avoid

`GET /repos/stayAKTiV/RADARMe` returns:

```json
"permissions": {"admin": true, "maintain": true, "push": true, "triage": true, "pull": true}
```

This describes **the account's role** on the repository. `remRADAR` is an
administrator, so `push` is always `true`. It says nothing about the token's
grant. Do not use it to judge write access. Use a real write attempt and read
`x-accepted-github-permissions`.

---

## 2. Two credentials, one account

PRs #15 and #16 exist even though the PAT cannot create a ref. Explanation:

- The PAT authenticates as `remRADAR` and cannot create refs or PRs (probed, `403`).
- The commits on those branches are authored as
  `RADARMe Principal Architect <architect@radarcharts.net>` by a **different**
  credential held by the GitHub MCP integration.

So the MCP tools (`GITHUB_COMMIT_MULTIPLE_FILES`, `GITHUB_CREATE_A_PULL_REQUEST`)
have their own write-capable credential. The PAT is the weaker of the two.

---

## 3. Fixing it — permissions are editable

Fine-grained PAT permissions **can be changed after creation**, and the token
value is preserved. Regenerating is not required.

> Settings → Developer settings → Personal access tokens → **Fine-grained tokens**
> → select the token → **Edit** → change repository access and permission rows →
> **Update token**.

Docs: <https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens>

### ⚠ Known GitHub defect — check after saving

GitHub community discussion #188472 (March 2026) reports that the fine-grained
edit form can **silently revert "Only select repositories" to "All repositories"**
on save, because the radio button defaults to "All repositories" rather than
preserving the stored selection. An edit meant to add one permission can widen
the token to every repository the account owns.

**After clicking Update token, re-open the token and confirm Repository access
still says "Only select repositories" with exactly `stayAKTiV/RADARMe`. If it
widened, delete the token and create a fresh one.**

### Required settings

1. <https://github.com/settings/tokens?type=beta>
2. Select the agent token (identify by **Last used** — 2026-12-13)
3. **Edit**
4. **Repository access:** Only select repositories → **`stayAKTiV/RADARMe`**
5. **Repository permissions:**

   | Permission | Setting | Needed for |
   |---|---|---|
   | **Contents** | **Read and write** | push branches, commit |
   | **Pull requests** | **Read and write** | open and update PRs |
   | **Metadata** | Read-only | mandatory, auto-selected |
   | **Workflows** | Read and write | only if `.github/workflows/*` is ever pushed |
   | **Actions** | Read-only | read CI run status and logs |

   Everything else: **No access**.
6. **Update token**
7. Re-open and re-verify repository access (see the defect above)

Replace the value in the agent environment. Do not commit it.

---

## 4. Which path to use

### Before you start — test the credential

```bash
# read test
curl -sS -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $GH_TOKEN" \
  https://api.github.com/repos/stayAKTiV/RADARMe/git/ref/heads/main

# write test (authoritative) — delete the ref afterwards if it is created
curl -sS -o /dev/null -w '%{http_code}\n' -X POST \
  -H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" \
  https://api.github.com/repos/stayAKTiV/RADARMe/git/refs \
  -d '{"ref":"refs/heads/probe/write-test","sha":"<main-sha>"}'
```

`201` → Path 1. `403` → Path 2.

### Path 1 — direct git push (after the fix)

```bash
git clone "https://x-access-token:${GH_TOKEN}@github.com/stayAKTiV/RADARMe.git"
cd RADARMe
git checkout -b feat/<scope>
git commit -am "feat(<scope>): ..."
git push origin feat/<scope>
```

Requirements: Contents write. `Workflows` write too, if the branch touches
`.github/workflows/`.

### Path 2 — API commit path (fallback, works today)

The GitHub MCP tools carry their own write credential.

```
GITHUB_COMMIT_MULTIPLE_FILES({
  owner: "stayAKTiV", repo: "RADARMe",
  branch: "feat/<scope>", base_branch: "main",   # base_branch only when creating the branch
  message: "feat(<scope>): ...",
  upserts: [{ path: "src/...", content: "<entire file>" }],
  author: { name: "RADARMe Principal Architect", email: "architect@radarcharts.net" }
})

GITHUB_CREATE_A_PULL_REQUEST({
  owner: "stayAKTiV", repo: "RADARMe",
  title: "...", head: "feat/<scope>", base: "main", body: "..."
})
```

Constraints:

1. **Whole-file content only.** No diff application — send the complete file.
2. **No real git history.** No rebase, amend or force-push. Each write is a new
   commit on the tip.
3. **Set the commit identity** via `author`/`committer`.
4. **Races:** the tool retries on `422 not a fast forward`; keep `max_retries` ≥ 3.

### CI is identical either way

Every branch push triggers `.github/workflows/build-deploy.yml` regardless of how
the commit was created. The API path does **not** bypass CI, review or
protection rules. Report the workflow run, not an assumption.

---

## 5. Security

- The token supplied on 2026-12-13 was pasted into a chat and used in shell
  commands. **Treat it as exposed.** Rotate it regardless of the permission fix.
- It appears in no file, commit, log or PR body.
- Never echo the token. Pass it through an environment variable and filter
  command output.
- No API path was ever pointed at `main`. Every write attempt in the log above
  was rejected by GitHub before it landed.
