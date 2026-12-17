# RADARMe owner deployment guide

This guide covers deployment of the Phase Two release candidate to the existing Render Node service. It does not perform a deployment. The candidate remains unmerged until the product owner approves the release.

## Release candidate

- Repository: `stayAKTiV/RADARMe`
- Review PR: [PR #23](https://github.com/stayAKTiV/RADARMe/pull/23)
- Branch: `review/phase-two-finalization`
- Current review candidate: `b48cd2319ce25ef237b609854e5c75fcb1cf0cf6`
- Status: PR #23 open; not merged and not deployed
- Target service: `https://radarme.onrender.com`
- Runtime: Node 22 with Nitro `node-server` preset

The repository gates passed before this guide was written:

- Typecheck: pass
- Lint: pass with five existing Fast Refresh warnings and zero errors
- Contract tests: 147/147 pass
- Migration validator: pass; no destructive DROP/seed statements and required foundation objects detected
- Production build: pass
- Playwright E2E: 26/26 pass across desktop and mobile Chromium emulation

The GitHub workflow also builds the Node bundle, verifies `dist/server/index.mjs`, runs a Node smoke test, runs E2E tests, and packages the verified bundle. The Render smoke check runs only for pushes or manual runs on `main`.

## Release decision before deployment

Complete these decisions first:

- Approve PR #23 and the merge to `main`.
- Decide whether the nine-image gallery rotation is acceptable temporarily. The hallway has 20 frame positions but only nine approved owner assets. Eleven approved assets remain outstanding.
- Keep RADAR Hub, Distribution Services, and MotherLand as functional DOM routes unless a separate approved GL conversion project exists. The candidate does not add fake 3D shells.
- Keep the RADARKit handoff disabled until the separate integration contract is signed. RADARKit is a pending external destination inside Distribution Services.
- Decide whether one Render instance is the supported topology. The JSON file store is not safe for concurrent multi-instance uniqueness races.

## Render service configuration

Open the existing Render service for RADARMe. Confirm these settings before merging or deploying:

| Setting | Required value |
|---|---|
| Runtime | Node |
| Node version | 22, matching CI |
| Build command | `npm ci --no-audit --no-fund && npm run build` |
| Start command | `npm start` |
| Preset | `NITRO_PRESET=node-server` |
| Health target | `GET /` returns HTTP 200 and contains `STAY AKTIV` |
| Service URL | `https://radarme.onrender.com` |

The repository does not contain a `render.yaml` or a persistent-disk declaration. Configure the disk in the Render service settings and record the mount path in the deployment change record.

## Persistent user storage

The Node runtime stores accounts in one JSON file. A persistent Render disk is required because the default filesystem can be replaced when the service is redeployed or restarted.

1. Attach a persistent disk to the Render service.
2. Choose a mount path, for example `/var/data/radarme`.
3. Set exactly one of these environment variables:

   ```text
   RADARME_DATA_DIR=/var/data/radarme
   ```

   or:

   ```text
   RADARME_DB_PATH=/var/data/radarme/users.json
   ```

   `RADARME_DB_PATH` takes precedence if both are set. Prefer `RADARME_DATA_DIR` when the disk path may change, because the application creates `users.json` inside that directory.

4. Redeploy or restart the service.
5. Confirm that the service account can create and update the file. The application writes atomically through a same-directory temporary file, fsyncs the file, renames it over the target, and creates the file with mode `0600`.
6. Do not manually edit `users.json` while the service is running.

### Persistence acceptance check

Perform this check with a test account or an approved staging account:

1. Register or identify an account before the restart.
2. Confirm login and profile/onboarding data work.
3. Record the current service revision.
4. Restart the service without changing the disk or environment variables.
5. Confirm the same account can still authenticate.
6. Confirm profile and onboarding values remain present.
7. Confirm the application logs do not show the ephemeral-storage or missing-path warning.

This is the production evidence still missing from the finalization report. Do not mark restart-surviving persistence complete until the check succeeds.

### Storage topology limitation

The file store reloads when it detects another write, but concurrent writers are last-write-wins. Two instances can race the same email or username. Do not scale this service horizontally without replacing the file store with a database or adding an owner-approved coordination design.

## Session secret

Set a stable private `RADARME_SESSION_SECRET` in the Render environment before the first production login. The value must contain at least 32 characters. A longer randomly generated value is preferred.

Generate a value locally with one of these commands:

```sh
openssl rand -base64 48
```

or:

```sh
python3 -c 'import secrets; print(secrets.token_urlsafe(48))'
```

Add the generated value to Render as a secret environment variable. Do not commit it, paste it into GitHub issues, or include it in deployment logs.

The application reads the secret once per process. Keep the value unchanged across restarts and deployments. Changing it invalidates existing sessions because old cookies can no longer be verified.

If the variable is missing or shorter than 32 characters, RADARMe generates a random per-process secret. That behavior fails closed against forged sessions, but users are signed out after restart and sessions are not shared between instances. Treat the warning as a deployment failure, not as an acceptable production configuration.

## Merge and deployment sequence

1. Review PR #23 and this guide.
2. Confirm the gallery rotation decision and RADARKit integration decision.
3. Configure the Render disk and environment variables without deploying application code yet.
4. Approve and merge PR #23 into `main` according to the repository’s release policy.
5. Allow the Render service to auto-deploy from `main`, or use the approved Render deployment control.
6. Watch the build and service logs.
7. Confirm the Node bundle, service health, persistence path, and session-secret warning state.
8. Perform the post-deployment checks below.

The GitHub `render` smoke-check job is only enabled for `main` pushes or manual workflow runs. Pull-request CI verifies the Node bundle locally but does not prove the live Render service or its disk configuration.

## Post-deployment checks

Run these checks after the service is healthy:

```sh
curl -L -sS -o /tmp/radarme-home.html -w '%{http_code}\n' https://radarme.onrender.com/
grep -q 'STAY AKTIV' /tmp/radarme-home.html
curl -L -sS -o /tmp/radarme-distribution.html -w '%{http_code}\n' https://radarme.onrender.com/distribution
```

Then verify through the browser:

- The hallway loads and the Store/Hub wing exposes three doors.
- The Distribution Services route remains access-controlled.
- A signed-out visitor cannot unlock Distribution through localStorage or a forged cookie.
- An approved account can sign in and retain its session after a service restart.
- Profile and onboarding changes survive the restart.
- RADARMusic shows all six destinations without label overlap at the supported responsive sizes.
- RADARKit remains pending and is not presented as a live hallway door.

Record the deployed commit SHA, Render deploy ID, disk mount path, restart-survival result, and the date of verification.

## Rollback

If the service fails health checks or persistence verification:

1. Stop further promotion.
2. Preserve the failing deploy ID and relevant logs.
3. Roll back to the last known-good `main` commit using the approved Render rollback process.
4. Do not delete or replace the persistent disk.
5. Recheck the storage environment variables and mount path before retrying.
6. If sessions fail after a secret change, restore the previous approved secret rather than generating a new one.
7. If the JSON file is suspected to be corrupt, preserve the `.corrupt-<timestamp>` file for investigation. Do not overwrite it with a manually reconstructed file without owner approval.

## Gallery asset handoff

The current approved files are local WebP assets in `public/media/radarme-walls/`, positions 01–09. Positions 10–20 are missing. Supply eleven approved assets with attribution and add them to `src/config/hallwayWallArt.ts` plus the local media directory in a separate reviewed change.

The current registry does not enforce a single pixel dimension or aspect ratio. Existing files range from square to portrait. For consistent display, provide artwork pre-cropped for the existing frame treatment and deliver final local assets as WebP. PNG or JPEG source files may be converted to WebP before review. Do not duplicate existing artwork and call it unique.

## Evidence to attach to the release record

Attach these items after deployment:

- Merged commit SHA.
- Render deploy ID and service URL.
- Successful GitHub workflow run.
- Persistent disk mount path, without exposing credentials.
- Confirmation that `RADARME_DB_PATH` or `RADARME_DATA_DIR` is set.
- Confirmation that `RADARME_SESSION_SECRET` is set, without revealing its value.
- Pre-restart and post-restart account verification.
- Health-check output and date.
- Any gallery or RADARKit owner decisions.

Do not claim physical-device validation from the Playwright mobile results. The release candidate has browser-emulation evidence only.

## Current status

This guide is preparation only. The Phase Two candidate is not deployed and not merged. The owner must approve the release and complete the Render configuration and restart-survival checks before calling production deployment complete.
