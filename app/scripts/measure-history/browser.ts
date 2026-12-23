/**
 * Runs a measurement's page in headless Chrome: over the real storage, in a
 * browser of its own, for `scripts/measure-history.ts` and
 * `scripts/measure-sync.ts`.
 */
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openChrome } from "../chrome";

export const app = fileURLToPath(new URL("../../", import.meta.url));

/** The page `entry` with the app under `root`, whose log may be missing. */
export async function bundle(
  entry: string,
  root = app,
  logs = true,
): Promise<string> {
  const built = await Bun.build({
    entrypoints: [join(app, "scripts", entry)],
    target: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "measured-build",
        setup(build) {
          // The page is the same; the app under it is `root`'s.
          build.onResolve({ filter: /^~\// }, ({ path }) =>
            path === "~/storage/origin" && !logs
              ? { path, namespace: "no-log" }
              : { path: `${join(root, "src", path.slice(2))}.ts` },
          );
          build.onLoad({ filter: /.*/, namespace: "no-log" }, () => ({
            contents: "export const recordedAs = (storage) => storage;",
            loader: "js",
          }));
          // As vite.config.ts does.
          build.onLoad(
            { filter: /isomorphic-git\/index\.js$/ },
            async ({ path }) => ({
              contents: `import { Buffer } from "buffer/";\n${await Bun.file(path).text()}`,
              loader: "js",
            }),
          );
        },
      },
    ],
  });
  if (!built.success) throw new AggregateError(built.logs, "The build failed");
  const [output] = built.outputs;
  if (!output) throw new Error("The build wrote nothing");
  return output.text();
}

/**
 * A page of `script`, in a Chrome of its own with empty storage. `answer`
 * may answer what the page asks its server.
 */
export async function run<T>(
  script: string,
  use: (call: (code: string) => Promise<unknown>) => Promise<T>,
  answer?: (request: Request, path: string) => Promise<Response> | null,
): Promise<T> {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/page.js")
        return new Response(script, {
          headers: { "Content-Type": "text/javascript" },
        });
      return (
        answer?.(request, path) ??
        new Response(
          '<!doctype html><meta charset="utf-8"><script type="module" src="/page.js"></script>',
          { headers: { "Content-Type": "text/html" } },
        )
      );
    },
  });
  const chrome = await openChrome(server.url.href, "800,600");
  try {
    await chrome.page.until("!!window.measured", "the page to load");
    return await use((code) => chrome.page.evaluate(`measured.${code}`));
  } finally {
    await chrome.close();
    server.stop(true);
  }
}

/** Real words to write with, as a JSON list. */
export const loadWords = async () =>
  JSON.stringify(
    (await Bun.file(join(app, "../docs/philosophy.md")).text())
      .split(/[^\p{L}'’]+/u)
      .filter(Boolean),
  );

/** Writing days in the year, and those a measurement writes. */
export const YEAR_DAYS = 300;
export const SAMPLE_DAYS = [10, 150, 290];

export const median = (items: readonly number[]) => {
  const sorted = [...items].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
};
export const sum = (items: readonly number[]) =>
  items.reduce((a, b) => a + b, 0);
export const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
export const ms = (time: number) => `${time.toFixed(1)} ms`;
