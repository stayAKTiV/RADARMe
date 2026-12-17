import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const root = process.cwd();
const trackedFiles = execFileSync("git", ["ls-files"], { encoding: "utf8" })
  .trim()
  .split("\n")
  .filter(Boolean);
const filesToInspect = [...new Set([...trackedFiles, "scripts/validate-migrations.mjs"])].filter(
  (file) => {
    try {
      readFileSync(`${root}/${file}`);
      return true;
    } catch {
      return false;
    }
  },
);
const textFiles = filesToInspect.filter(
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
  "src/lib/world/SharedWorldRenderer.tsx",
  (content) =>
    (content.match(/new THREE\.WebGLRenderer/g) ?? []).length === 1 &&
    content.includes("requestAnimationFrame"),
  "shared renderer must own exactly one WebGLRenderer and the host-level frame loop",
);
requireFile(
  "src/lib/world/worldController.ts",
  (content) => content.includes("attachHost") && content.includes("dispose()"),
  "WorldController must own stage lifecycle and cancellation",
);
requireFile(
  "src/lib/session.functions.ts",
  (content) =>
    content.includes("httpOnly: true") &&
    content.includes('sameSite: "lax"') &&
    content.includes("secure:") &&
    content.includes("SESSION_TTL_SECONDS") &&
    content.includes('deleteCookie(SESSION_COOKIE, { path: "/" })'),
  "session cookies must be HttpOnly, SameSite=Lax, production-secure, expiring, and deletable",
);
requireFile(
  "src/lib/users.store.node.ts",
  (content) =>
    content.includes("fsync") &&
    content.includes("rename") &&
    content.includes("0o600") &&
    content.includes("corrupt-") &&
    content.includes("last-write-wins"),
  "Node persistence must retain atomic writes, private mode, corrupt recovery, and explicit multi-instance limitation",
);
requireFile(
  "DEVELOPMENT_STATE.md",
  (content) =>
    content.includes("review/phase-two-finalization") &&
    content.includes("147/147") &&
    content.includes("test:migrations") &&
    content.includes("PR #23"),
  "release state must describe the current candidate, supported test count, migration gate, and PR",
);
requireFile(
  "docs/GUARDIAN_AGENT.md",
  (content) =>
    content.includes("Guardian V2") &&
    content.includes("source-pattern") &&
    content.includes("runtime"),
  "Guardian documentation must distinguish source-pattern checks from runtime/integration evidence",
);
requireFile(
  "docs/PHASE_THREE_SUPABASE_ADAPTER.md",
  (content) =>
    content.includes("Do not add these variables") || content.includes("production switch"),
  "Supabase production-switch warning is missing",
);

const packageJson = JSON.parse(contents.get("package.json"));
for (const script of [
  "typecheck",
  "lint",
  "test:migrations",
  "test:contract",
  "build",
  "test:e2e",
]) {
  if (typeof packageJson.scripts?.[script] !== "string")
    failures.push(`package.json: required Guardian gate npm run ${script} is missing`);
}

for (const [file, content] of contents) {
  if (clientExposedServiceRoleKey.test(content))
    failures.push(`${file}: service-role key must not use a VITE_ client-exposed variable`);
  if (/SUPABASE_SERVICE_ROLE_KEY\s*[=:]\s*["'`]?([A-Za-z0-9_-]{20,})/i.test(content)) {
    failures.push(`${file}: possible Supabase service-role credential is committed`);
  }
}

const stageFiles = trackedFiles.filter((file) => /src\/lib\/world\/.*Stage\.tsx$/.test(file));
for (const file of stageFiles) {
  const content = contents.get(file) ?? "";
  if (/requestAnimationFrame|cancelAnimationFrame|renderer\.dispose\s*\(/.test(content))
    failures.push(`${file}: stage adapters must not own frame scheduling or renderer disposal`);
}
const renderer = contents.get("src/lib/world/SharedWorldRenderer.tsx") ?? "";
const controller = contents.get("src/lib/world/worldController.ts") ?? "";
if ((renderer.match(/new THREE\.WebGLRenderer/g) ?? []).length !== 1)
  failures.push("renderer architecture: expected exactly one WebGLRenderer constructor");
if (/requestAnimationFrame|cancelAnimationFrame|renderer\.dispose\s*\(/.test(controller))
  failures.push(
    "renderer architecture: WorldController must not duplicate host renderer ownership",
  );

for (const file of trackedFiles.filter((candidate) =>
  candidate.startsWith("supabase/migrations/"),
)) {
  const content = contents.get(file) ?? "";
  if (/DROP\s+(TABLE|SCHEMA)\b/i.test(content))
    failures.push(`${file}: destructive DROP requires Guardian review`);
  if (/INSERT\s+INTO\s+(users|events|event_registrations)\b/i.test(content))
    failures.push(`${file}: foundation migrations must not seed protected tables`);
}
const migrationValidator = contents.get("scripts/validate-migrations.mjs") ?? "";
for (const marker of [
  "event_registrations",
  "row\\s+level\\s+security",
  "drop\\s+",
  "insert\\s+into",
]) {
  if (!migrationValidator.includes(marker))
    failures.push(
      `scripts/validate-migrations.mjs: required migration safeguard marker is missing: ${marker}`,
    );
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`::error title=RADARMe Guardian::${failure}`);
  process.exit(1);
}

console.log(`RADARMe Guardian V2 audit passed: ${trackedFiles.length} tracked files checked.`);
console.log(
  "Invariants: server-only secrets, shared renderer ownership, signed sessions, durable-store safeguards, migration safety, and verification gates.",
);
