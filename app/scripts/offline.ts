import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = "dist";
const assets = readdirSync(join(out, "assets"))
  .sort()
  .filter((name) => /\.(?:js|css|woff2?|svg|png)$/.test(name));
const files = [
  "./",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png",
  "mark.svg",
  ...assets.map((name) => `assets/${name}`),
];
const worker = readFileSync("src/app/offline-worker.js", "utf8");
const hash = createHash("sha256").update(worker);
for (const name of files)
  hash
    .update(name)
    .update(readFileSync(join(out, name === "./" ? "index.html" : name)));
writeFileSync(
  join(out, "sw.js"),
  `const files = ${JSON.stringify(files)}, digest = "${hash.digest("hex")}";\n${worker}`,
);
