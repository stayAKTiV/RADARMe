import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd(), "src");
const rendererSites: string[] = [];
const adapterFiles: string[] = [];

function walk(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".tsx")) {
      const source = readFileSync(full, "utf8");
      if (source.includes("new THREE.WebGLRenderer")) rendererSites.push(full);
      if (
        /StudioHallway3D|WingPassage3D|RadarMusicUniverseStage|RadarRoomGLStage|RegistryRoomStage/.test(
          entry.name,
        )
      ) {
        adapterFiles.push(full);
      }
    }
  }
}

walk(root);
assert.deepEqual(
  rendererSites.map((file) => file.replace(root, "src")),
  ["src/lib/world/SharedWorldRenderer.tsx"],
  "all spatial environments must use the single shared renderer host",
);

for (const file of adapterFiles) {
  const source = readFileSync(file, "utf8");
  assert.equal(
    source.includes("requestAnimationFrame(") || source.includes("cancelAnimationFrame("),
    false,
    `${file} must use the shared host animation loop rather than schedule its own frames`,
  );
  assert.equal(
    source.includes("renderer.dispose()"),
    false,
    `${file} must not dispose the controller-owned renderer`,
  );
}
