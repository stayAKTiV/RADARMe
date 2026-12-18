/**
 * Durable Node store tests.
 * ========================
 *
 * The Node store is the production persistence path on the Render Node
 * service. These tests prove the two properties the in-memory Map store could
 * not deliver: rows survive a full store restart, and the email/username
 * UNIQUE guarantees hold against the persisted state.
 *
 * Each scenario runs against its own temp file (RADARME_DB_PATH), set before
 * the module is imported because the backing path is resolved per call.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "radarme-durable-"));
const dbPath = join(dir, "users.json");
process.env.RADARME_DB_PATH = dbPath;

const { createNodeStore, closeDb, corruptUserGenresForTest } = await import("./users.store.node");

function pinDbPath(): void {
  // Test bodies run after every suite bundle has been imported, and another
  // suite may have re-pointed the shared RADARME_DB_PATH in the meantime.
  // Re-pin it before any store is opened so each scenario uses its own file.
  process.env.RADARME_DB_PATH = dbPath;
}

test.after(async () => {
  closeDb();
  rmSync(dir, { recursive: true, force: true });
});

test("a created account is written to disk and survives a store restart", async () => {
  pinDbPath();
  const first = createNodeStore();
  const created = await first.createUser({
    email: "durable.artist@radarme.test",
    password: "correct-horse-battery",
    displayName: "Durable Artist",
  });
  assert.equal(created.ok, true);
  assert.ok(existsSync(dbPath), "the backing file must exist after a create");

  const raw = JSON.parse(readFileSync(dbPath, "utf8")) as Array<{ email: string }>;
  assert.equal(raw.length, 1);
  assert.equal(raw[0].email, "durable.artist@radarme.test");
  assert.ok(
    !JSON.stringify(raw).includes("correct-horse-battery"),
    "the plaintext password never reaches disk",
  );

  closeDb();

  const second = createNodeStore();
  const found = await second.findUserByEmail("Durable.Artist@Radarme.Test");
  assert.ok(found, "the account must survive a restart");
  assert.equal(found?.displayName, "Durable Artist");

  const authed = await second.authenticate("durable.artist@radarme.test", "correct-horse-battery");
  assert.ok(authed, "authentication works from the persisted row");
});

test("a profile update and onboarding flag persist across a restart", async () => {
  pinDbPath();
  const first = createNodeStore();
  const created = await first.createUser({
    email: "profile.flow@radarme.test",
    password: "correct-horse-battery",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const updated = await first.updateProfile(created.user.id, {
    displayName: "Profile Flow",
    username: "profile_flow",
    genres: ["afrobeats", "amapiano"],
  });
  assert.equal(updated.ok, true);
  const onboarded = await first.markOnboarded(created.user.id);
  assert.equal(onboarded, true);

  closeDb();

  const second = createNodeStore();
  const found = await second.findUserById(created.user.id);
  assert.ok(found);
  assert.equal(found?.username, "profile_flow");
  assert.deepEqual(found?.genres, ["afrobeats", "amapiano"]);
  assert.ok(found?.onboardedAt, "onboarded_at must survive the restart");
});

test("unique email and username constraints hold against persisted state", async () => {
  pinDbPath();
  const store = createNodeStore();
  const duplicateEmail = await store.createUser({
    email: "durable.artist@radarme.test",
    password: "another-good-password",
  });
  assert.equal(duplicateEmail.ok, false);
  if (!duplicateEmail.ok) assert.equal(duplicateEmail.reason, "already-exists");

  const created = await store.createUser({
    email: "handle.race@radarme.test",
    password: "correct-horse-battery",
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const taken = await store.updateProfile(created.user.id, { username: "profile_flow" });
  assert.equal(taken.ok, false);
  if (!taken.ok) assert.equal(taken.reason, "username-taken");

  closeDb();

  const second = createNodeStore();
  const stillTaken = await second.updateProfile(created.user.id, { username: "profile_flow" });
  assert.equal(stillTaken.ok, false, "the handle conflict must survive the restart");
});

test("a corrupt backing file degrades to an empty store instead of crashing", async () => {
  pinDbPath();
  const store = createNodeStore();
  await store.createUser({
    email: "corrupt.case@radarme.test",
    password: "correct-horse-battery",
  });
  closeDb();

  writeFileSync(dbPath, "{not json", "utf8");

  const recovered = createNodeStore();
  assert.equal(await recovered.countUsers(), 0, "a corrupt file starts an empty store");
  assert.ok(
    readdirSync(dir).some((f) => f.includes(".corrupt-")),
    "the damaged file is parked for recovery",
  );

  const created = await recovered.createUser({
    email: "fresh.after.corrupt@radarme.test",
    password: "correct-horse-battery",
  });
  assert.equal(created.ok, true, "the store keeps working after recovery");
});
