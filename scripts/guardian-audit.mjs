import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const root = process.cwd();
const trackedFiles = execFileSync("git", ["ls-files"], { encoding: "utf8" })
  .trim()
  .split("\n")
  .filter(Boolean);
const textFiles = trackedFiles.filter(
  (file) => !/\.(png|jpe?g|gif|webp|woff2?|ttf|ico)$/i.test(file),
);
const contents = new Map(textFiles.map((file) => [file, readFileSync(`${root}/${file}`, "utf8")]));
const failures = [];
const clientExposedServiceRoleKey = new RegExp(
  ["VITE", "SUPABASE", "SERVICE", "ROLE", "KEY"].join("_"),
  "i",
);

function requireFile(file, predicate, message) {
  const content = contents.get(file);
  if (!content) {
    failures.push(`${file}: file is missing`);
    return;
  }
  if (!predicate(content)) failures.push(`${file}: ${message}`);
}

requireFile(
  "src/lib/users.store.supabase.ts",
  (content) => content.includes("@tanstack/react-start/server-only"),
  "Supabase repository must remain server-only",
);
requireFile(
  "src/lib/users.store.supabase.ts",
  (content) => content.includes("SUPABASE_SERVICE_ROLE_KEY"),
  "server-only Supabase key configuration is missing",
);
requireFile(
  "src/lib/session.server.ts",
  (content) => content.includes("@tanstack/react-start/server-only"),
  "signed-session implementation must remain server-only",
);
requireFile(
  "src/lib/users.server.ts",
  (content) =>
    content.indexOf("createD1Store") < content.indexOf("getSupabaseConfig") &&
    content.indexOf("getSupabaseConfig") < content.indexOf("loadNodeStore"),
  "store precedence must remain D1, opt-in Supabase, then Node fallback",
);
requireFile(
  "docs/PHASE_THREE_SUPABASE_ADAPTER.md",
  (content) =>
    content.includes("Do not add these variables") || content.includes("production switch"),
  "Supabase production-switch warning is missing",
);

const packageJson = JSON.parse(contents.get("package.json"));
for (const script of ["typecheck", "lint", "test:contract", "build"]) {
  if (typeof packageJson.scripts?.[script] !== "string") {
    failures.push(`package.json: required Guardian gate npm run ${script} is missing`);
  }
}

for (const [file, content] of contents) {
  if (clientExposedServiceRoleKey.test(content)) {
    failures.push(`${file}: service-role key must not use a VITE_ client-exposed variable`);
  }
  if (
    /SUPABASE_SERVICE_ROLE_KEY\s*[=:]\s*["'`]?(eyJ[A-Za-z0-9_-]{20,}|sb_secret_[A-Za-z0-9_-]{10,})/i.test(
      content,
    )
  ) {
    failures.push(`${file}: possible Supabase service-role credential is committed`);
  }
}

for (const file of trackedFiles.filter((candidate) =>
  candidate.startsWith("supabase/migrations/"),
)) {
  const content = contents.get(file) ?? "";
  if (/DROP\s+(TABLE|SCHEMA)\b/i.test(content))
    failures.push(`${file}: destructive DROP requires Guardian review`);
  if (/INSERT\s+INTO\s+(users|events|event_registrations)\b/i.test(content)) {
    failures.push(`${file}: foundation migrations must not seed protected tables`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`::error title=RADARMe Guardian::${failure}`);
  process.exit(1);
}

console.log(`RADARMe Guardian audit passed: ${trackedFiles.length} tracked files checked.`);
console.log(
  "Invariants: server-only secrets, signed sessions, store precedence, migration safety, and verification gates.",
);
