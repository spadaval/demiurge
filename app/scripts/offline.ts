import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const BUILD_META_NAME = "demiurge-build";

const BUILD_META_PATTERN = new RegExp(
  `[ \\t]*<meta\\s+name="${BUILD_META_NAME}"\\s+content="[^"]*"\\s*\\/?>\\r?\\n?`,
  "g",
);

export interface OfflineShellBuild {
  readonly digest: string;
  readonly files: readonly string[];
}

/**
 * Stamps `index.html` with the release digest and generates `sw.js` from the
 * built assets and `offline-worker.js`. Idempotent when run again on the same
 * build output.
 */
export function buildOfflineShell(
  outDir: string,
  workerSource = readFileSync("src/app/offline-worker.js", "utf8"),
): OfflineShellBuild {
  const assets = readdirSync(join(outDir, "assets"))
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
  const indexPath = join(outDir, "index.html");
  const rawHtml = readFileSync(indexPath, "utf8").replace(
    BUILD_META_PATTERN,
    "",
  );
  if (!rawHtml.includes("</head>")) {
    throw new Error(`${indexPath} is missing </head> for the build stamp.`);
  }
  const hash = createHash("sha256").update(workerSource);
  for (const name of files) {
    hash
      .update(name)
      .update(name === "./" ? rawHtml : readFileSync(join(outDir, name)));
  }
  const digest = hash.digest("hex");
  const stampedHtml = rawHtml.replace(
    /([ \t]*)<\/head>/,
    `$1  <meta name="${BUILD_META_NAME}" content="${digest}" />\n$1</head>`,
  );
  writeFileSync(indexPath, stampedHtml);
  writeFileSync(
    join(outDir, "sw.js"),
    `const files = ${JSON.stringify(files)}, digest = "${digest}";\n${workerSource}`,
  );
  return { digest, files };
}

if (import.meta.main) {
  buildOfflineShell("dist");
}
