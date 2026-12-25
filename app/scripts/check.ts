/**
 * The whole of `bun run check`, run side by side: the type check, the linter
 * and the tests in a few processes, each with its own share of the files.
 * It prints only what failed. A lock keeps two checks from running at once on
 * one machine, since each needs a few gigabytes.
 *
 *   bun scripts/check.ts            everything
 *   bun scripts/check.ts rail wiki  only test files whose path matches
 */
import { spawn } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { Glob } from "bun";

const LOCK = "/tmp/demiurge-check.lock";
if (!process.env.DEMIURGE_CHECK_LOCKED && Bun.which("flock")) {
  const { exitCode } = Bun.spawnSync(
    ["flock", LOCK, process.execPath, ...process.argv.slice(1)],
    {
      stdio: ["inherit", "inherit", "inherit"],
      env: { ...process.env, DEMIURGE_CHECK_LOCKED: "1" },
    },
  );
  process.exit(exitCode);
}

/** Tests and the type check share the machine; this leaves it some room. */
const WORKERS = 7;
/** Small test files share a process; a big one gets its own. */
const BATCH_BYTES = 60_000;
const wanted = process.argv.slice(2);

/**
 * Files whose tests take far longer than the rest: how many runs to split
 * them into, or the name patterns to split them by.
 */
const SPLIT: Readonly<Record<string, number | readonly string[]>> = {
  "scripts/story.test.ts": 4,
  "src/undo/merge.test.ts": 3,
  "src/app/manuscript-titles.app.test.tsx": [
    "^memory: sidebar",
    "^indexeddb: sidebar",
  ],
};

/**
 * Name patterns that deal a file's tests into `ways` runs. The last run
 * takes whatever the others' patterns don't match, so none can be missed.
 */
function patterns(file: string, split: number | readonly string[]): string[] {
  if (typeof split !== "number")
    return [
      ...split,
      `^(?!${split.map((p) => `(?:${p.slice(1)})`).join("|")})`,
    ];
  const ways = split;
  const names = [
    ...readFileSync(file, "utf8").matchAll(
      /\b(?:test|it)\(\s*(["'])((?:(?!\1)[^\\\n])+)\1/g,
    ),
  ].map((found) => RegExp.escape(found[2] ?? ""));
  const groups = Array.from({ length: ways - 1 }, (_, way) =>
    names.filter((_, i) => i % ways === way),
  ).filter((group) => group.length > 0);
  if (groups.length === 0) return [""];
  const named = groups.map((group) => `(?:${group.join("|")})$`);
  return [...named, `^(?!.*(?:${named.join("|")}))`];
}

interface Batch {
  readonly name: string;
  readonly args: readonly string[];
}

/** Test files in batches, the biggest first so none is left for the end. */
function batches(): Batch[] {
  const made: { size: number; files: string[] }[] = [];
  const alone: Batch[] = [];
  const files = [...new Glob("{src,scripts}/**/*.test.{ts,tsx}").scanSync(".")]
    .filter((f) => wanted.length === 0 || wanted.some((w) => f.includes(w)))
    .map((file) => ({ file, size: statSync(file).size }))
    .sort((a, b) => b.size - a.size);
  for (const { file, size } of files) {
    const ways = SPLIT[file];
    if (ways) {
      patterns(file, ways).forEach((pattern, i) => {
        alone.push({
          name: `${file} part ${i + 1}`,
          args: [...(pattern ? ["-t", pattern] : []), `./${file}`],
        });
      });
      continue;
    }
    const last = made.at(-1);
    if (last && last.size + size <= BATCH_BYTES) {
      last.size += size;
      last.files.push(`./${file}`);
    } else made.push({ size, files: [`./${file}`] });
  }
  return [
    ...alone,
    ...made.map(({ files }) => ({
      name:
        files.length > 1
          ? `${files[0]} and ${files.length - 1} more`
          : `${files[0]}`,
      args: files,
    })),
  ];
}

const run = (name: string, command: readonly string[]) =>
  new Promise<boolean>((resolve) => {
    const [program = "", ...args] = command;
    const started = Date.now();
    let output = "";
    const child = spawn(program, args, {
      env: {
        ...process.env,
        NODE_OPTIONS: "--max-old-space-size=3072",
      },
    });
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (output += data));
    child.on("close", (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(0);
      const passed = output.match(/^\s*(\d+) pass$/m)?.[1];
      console.log(
        `${code === 0 ? "ok  " : "FAIL"} ${name} (${passed ? `${passed} passed, ` : ""}${seconds}s)`,
      );
      if (code !== 0) {
        const lines = output.split("\n");
        // A test run's passes would bury what failed.
        const kept = lines.filter((l) => !/^\s*\(pass\)|^\s*$/.test(l));
        console.log(kept.slice(-160).join("\n"));
      }
      resolve(code === 0);
    });
  });

const queue = batches();
async function worker(): Promise<boolean> {
  let good = true;
  for (let batch = queue.shift(); batch; batch = queue.shift())
    good =
      (await run(batch.name, [
        "bun",
        "test",
        "--timeout",
        "20000",
        ...batch.args,
      ])) && good;
  return good;
}

const results = await Promise.all([
  run("types", [
    "bunx",
    "tsc",
    "--noEmit",
    // Only what changed since the last run is checked again.
    "--incremental",
    "--tsBuildInfoFile",
    "node_modules/.cache/check.tsbuildinfo",
  ]),
  run("lint", ["bunx", "biome", "check"]),
  ...Array.from({ length: WORKERS }, worker),
]);
process.exit(results.every(Boolean) ? 0 : 1);
