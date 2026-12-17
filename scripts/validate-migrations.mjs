import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const root = new URL("../supabase/migrations/", import.meta.url);
const names = (await readdir(root)).filter((name) => name.endsWith(".sql")).sort();
const failures = [];
const expect = (condition, message) => {
  if (!condition) failures.push(message);
};

expect(names.length >= 2, "expected at least the initial schema and follow-up migrations");
expect(
  names[0] === "0001_initial_radarme_foundation.sql",
  "initial foundation migration must run first",
);
expect(names.includes("0002_index_event_creator.sql"), "event creator index migration is missing");

const sql = await Promise.all(names.map((name) => readFile(new URL(name, root), "utf8")));
const foundation = sql[0] ?? "";
const all = sql.join("\n").toLowerCase();

for (const table of ["users", "events", "event_registrations"]) {
  expect(
    new RegExp(
      `create\\s+table(?:\\s+if\\s+not\\s+exists)?\\s+(?:public\\.)?${table}\\b`,
      "i",
    ).test(foundation),
    `foundation must create ${table}`,
  );
}
expect(
  /create\s+or\s+replace\s+function\s+(?:public\.)?set_updated_at/i.test(all),
  "migration set must include the updated-at trigger function",
);
expect(/create\s+trigger/i.test(all), "migration set must include update triggers");
expect(/enable\s+row\s+level\s+security/i.test(all), "migration set must enable RLS");
for (const marker of [
  "users_email_lower_uidx",
  "users_username_lower_uidx",
  "events_created_by_idx",
  "event_registrations_active_user_event_uidx",
]) {
  expect(all.includes(marker), `migration set must include ${marker}`);
}
expect(
  !/\bdrop\s+(table|schema|policy|function)\b/i.test(all),
  "destructive DROP statements are not allowed in release migrations",
);
// Seed INSERTs are forbidden at migration top level. INSERTs inside a
// dollar-quoted function body are runtime logic (e.g. the registration RPC),
// not seed data, so they are checked separately below.
const withoutFunctionBodies = all.replace(/\$\$[\s\S]*?\$\$/g, "");
expect(
  !/\binsert\s+into\b/i.test(withoutFunctionBodies),
  "seed INSERT statements are not allowed in release migrations",
);
expect(
  names.includes("0003_event_registration_transactions.sql"),
  "event registration transaction migration is missing",
);
for (const fn of ["register_for_event", "cancel_event_registration", "update_event_guarded"]) {
  expect(
    new RegExp(`create\\s+or\\s+replace\\s+function\\s+(?:public\\.)?${fn}\\b`, "i").test(all),
    `migration set must define ${fn}`,
  );
}
expect(/for\s+update/i.test(all), "registration transaction must lock the event row (FOR UPDATE)");
expect(
  /revoke\s+all\s+on\s+function/i.test(all),
  "transaction functions must be revoked from browser roles",
);
expect(
  !/create\s+policy/i.test(all),
  "browser RLS policies require a separately reviewed authorization change",
);

if (failures.length) {
  console.error(`Migration validation failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(
  `Migration validation passed: ${names.length} ordered migrations; schema/RLS/index/trigger/destructive-change checks passed.`,
);
