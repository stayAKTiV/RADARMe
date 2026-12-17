import assert from "node:assert/strict";

import { hashPassword } from "./password";
import { createSupabaseStore, hasSupabaseServerConfig } from "./users.store.supabase";

type StoredRow = {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  role: "artist" | "admin";
  created_at: string;
  updated_at: string;
  username: string | null;
  artist_role: string;
  city: string;
  genres: string[];
  onboarded_at: string | null;
  email_verified: boolean;
};

const now = new Date().toISOString();
const rows: StoredRow[] = [
  {
    id: "00000000-0000-0000-0000-000000000001",
    email: "artist@example.com",
    password_hash: hashPassword("correct horse battery staple"),
    display_name: "Test Artist",
    role: "artist",
    created_at: now,
    updated_at: now,
    username: null,
    artist_role: "DJ",
    city: "Dublin",
    genres: ["house"],
    onboarded_at: null,
    email_verified: false,
  },
];

const mockFetch: typeof fetch = async (input, init) => {
  const url = new URL(String(input));
  const method = init?.method ?? "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  const idFilter = url.searchParams.get("id")?.replace(/^eq\./, "");
  const emailFilter = url.searchParams.get("email")?.replace(/^eq\./, "");
  const matches = rows.filter(
    (row) => (!idFilter || row.id === idFilter) && (!emailFilter || row.email === emailFilter),
  );

  if (method === "GET" && url.searchParams.get("select") === "id") {
    return new Response(JSON.stringify(matches.map(({ id }) => ({ id }))), {
      status: 200,
      headers: { "content-range": `0-0/${rows.length}` },
    });
  }

  if (method === "GET") return Response.json(matches.slice(0, 1));

  if (method === "POST") {
    if (rows.some((row) => row.email === body.email)) {
      return Response.json({ code: "23505", message: "duplicate key" }, { status: 409 });
    }
    rows.push(body as StoredRow);
    return Response.json([body], { status: 201 });
  }

  if (method === "PATCH") {
    const row = matches[0];
    if (!row) return Response.json([], { status: 200 });
    if (body.username && rows.some((candidate) => candidate.username === body.username)) {
      return Response.json({ code: "23505", message: "duplicate username" }, { status: 409 });
    }
    Object.assign(row, body, { updated_at: now });
    return Response.json([row]);
  }

  return new Response("method not implemented", { status: 405 });
};

assert.equal(hasSupabaseServerConfig({}), false);
assert.equal(
  hasSupabaseServerConfig({
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test",
  }),
  true,
);

const store = createSupabaseStore({
  url: "https://example.supabase.co",
  serviceRoleKey: "server-only-test-key",
  fetchImpl: mockFetch,
});

const found = await store.findUserByEmail(" ARTIST@EXAMPLE.COM ");
assert.equal(found?.email, "artist@example.com");
assert.deepEqual(found?.genres, ["house"]);
assert.equal(found?.emailVerified, false);

assert.equal(await store.authenticate("artist@example.com", "wrong password"), null);
assert.equal(
  (await store.authenticate("artist@example.com", "correct horse battery staple"))?.id,
  found?.id,
);
assert.equal(await store.authenticate("missing@example.com", "wrong password"), null);

const created = await store.createUser({
  email: "new@example.com",
  password: "a sufficiently long password",
});
assert.equal(created.ok, true);
const duplicate = await store.createUser({
  email: "NEW@example.com",
  password: "a sufficiently long password",
});
assert.equal(duplicate.ok, false);
if (!duplicate.ok) assert.equal(duplicate.reason, "already-exists");
assert.equal(await store.countUsers(), 2);

if (created.ok) {
  const updated = await store.updateProfile(created.user.id, {
    displayName: "New Artist",
    username: "new_artist",
    genres: ["ambient"],
  });
  assert.equal(updated.ok, true);
  if (updated.ok) {
    assert.equal(updated.user.displayName, "New Artist");
    assert.deepEqual(updated.user.genres, ["ambient"]);
  }
  assert.equal(await store.markEmailVerified(created.user.id), true);
  assert.equal(await store.markOnboarded(created.user.id), true);
  assert.equal(
    await store.setPassword(created.user.id, "another sufficiently long password"),
    true,
  );
}

const missing = await store.updateProfile("missing", { username: "missing_user" });
assert.equal(missing.ok, false);
if (!missing.ok) assert.equal(missing.reason, "not-found");
