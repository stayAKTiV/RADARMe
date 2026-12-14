import { readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const clientDir = resolve("dist/client");
const assetsDir = resolve(clientDir, "assets");
const assets = await readdir(assetsDir);
const entry = assets.find((name) => /^index-[^/]+\.js$/.test(name));
const stylesheet = assets.find((name) => /^styles-[^/]+\.css$/.test(name));

if (!entry || !stylesheet) {
  throw new Error("Capacitor shell generation requires the emitted client entry and stylesheet.");
}

const shell = `<!doctype html>
<html lang="en" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
    <meta name="theme-color" content="#070709" />
    <meta name="mobile-web-app-capable" content="yes" />
    <title>RADARMe</title>
    <link rel="stylesheet" href="/assets/${stylesheet}" />
  </head>
  <body>
    <script type="module" src="/assets/${entry}"></script>
  </body>
</html>
`;

await writeFile(resolve(clientDir, "index.html"), shell);
console.log(`[RADARMe] Capacitor shell generated with ${entry}`);
