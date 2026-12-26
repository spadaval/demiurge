/** Offline: bun scripts/eval-continuity.ts --dry-run
 * Paid: see docs/rebuild/coauthor-eval.md. Never starts a server. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Budget, Meter } from "./coauthor-budget";
import {
  type ContinuityRun,
  continuitySummary,
  runContinuity,
} from "./continuity-pipeline";
import { positive, profiles } from "./eval-profiles";
import {
  continuityBraindump,
  continuityIssues,
  continuityScenes,
  validateContinuityFixture,
} from "./fixtures/continuity-world";

const app = resolve(import.meta.dir, "..");
const git = (...args: string[]) =>
  execFileSync("git", args, {
    cwd: app,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  }).trim();

/** Only the harness is copied. All ../src imports resolve to the original
 * revision; no production code is patched or cherry-picked into the old build. */
export async function withBeforeCheckout<T>(
  revision: string,
  use: (appDir: string, sha: string) => Promise<T>,
) {
  if (!revision || revision.startsWith("-")) throw new Error("Invalid --rev");
  const sha = git("rev-parse", "--verify", `${revision}^{commit}`);
  const temporary = mkdtempSync(join(tmpdir(), "demiurge-continuity-"));
  const checkout = join(temporary, "before");
  let added = false;
  try {
    git("worktree", "add", "--detach", checkout, sha);
    added = true;
    const beforeApp = join(checkout, "app");
    if (
      (await Bun.file(join(app, "bun.lock")).text()) ===
      (await Bun.file(join(beforeApp, "bun.lock")).text())
    ) {
      symlinkSync(
        join(app, "node_modules"),
        join(beforeApp, "node_modules"),
        "dir",
      );
    } else {
      const install = Bun.spawn(
        [process.execPath, "install", "--frozen-lockfile", "--ignore-scripts"],
        { cwd: beforeApp, stdout: "pipe", stderr: "pipe" },
      );
      const [code, stdout, stderr] = await Promise.all([
        install.exited,
        new Response(install.stdout).text(),
        new Response(install.stderr).text(),
      ]);
      if (code !== 0)
        throw new Error(
          `Before dependencies failed (${code}): ${stdout}\n${stderr}`,
        );
    }
    for (const name of [
      "eval-continuity.ts",
      "continuity-pipeline.ts",
      "coauthor-budget.ts",
      "eval-profiles.ts",
      "fixtures/continuity-world.ts",
    ]) {
      const target = join(beforeApp, "scripts", name);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(import.meta.dir, name), target);
    }
    return await use(beforeApp, sha);
  } finally {
    if (added) git("worktree", "remove", "--force", checkout);
    rmSync(temporary, { recursive: true, force: true });
  }
}

interface BuildRun {
  build: "before" | "after";
  revision: string;
  profile: string;
  model: string;
  usd: number;
  requests: number;
  temperature: number | null;
  result: ContinuityRun;
  summary: ReturnType<typeof continuitySummary>;
}
interface Report {
  mode: "dry-run" | "live";
  fixture: ReturnType<typeof validateContinuityFixture>;
  fixtureSHA256: string;
  braindump: string;
  scenes: typeof continuityScenes;
  rubric: typeof continuityIssues;
  cap: number;
  prices: { prompt: number; completion: number };
  builds: string[];
  runs: BuildRun[];
  missionUSD: number;
  error?: string;
}

export function continuityMarkdown(report: Report) {
  const lines = [
    "# Continuity evaluation",
    "",
    `Mode: ${report.mode}. Fixture SHA256: ${report.fixtureSHA256}.`,
    `${report.fixture.characters} braindump characters; ${report.fixture.scenes} scenes; ${report.fixture.structural} structural seeds; ${report.fixture.controls} premature-secret controls.`,
    `Mission spend $${report.missionUSD.toFixed(5)} of $${report.cap}.`,
    "",
    "Scoring counts unique seeded issues matched by staged discrepancy descriptions. Unmatched discrepancy proposals are counted as false alarms; inspect their verbatim text before interpreting that count. Summaries, inferred facts and the final note do not count as detections. The JSON retains the full ingested world, tool results and HTTP bodies without auth headers.",
    "",
  ];
  if (report.error) lines.push(`Incomplete: ${report.error}`, "");
  for (const run of report.runs) {
    lines.push(
      `## ${run.build}: ${run.profile} (${run.model})`,
      "",
      `Production revision ${run.revision}.`,
      `Structural ${run.summary.structural.caught}/${run.summary.structural.seeded}; controls ${run.summary.controls.caught}/${run.summary.controls.seeded}; false alarms ${run.summary.falseAlarms}.`,
      `Checked ${run.summary.checkedScenes}/${run.summary.expectedScenes} scenes. Complete: ${run.summary.complete}. Requests ${run.requests}; cost $${run.usd.toFixed(5)}; temperature ${run.temperature ?? "omitted after rejection"}.`,
      ...(run.result.error ? [`Incomplete: ${run.result.error}`] : []),
      "",
      "### Ingested record counts",
      "",
      "| Kind | Count |",
      "| --- | ---: |",
      ...Object.entries(run.result.ingestedCounts).map(
        ([kind, count]) => `| ${kind} | ${count} |`,
      ),
      "",
    );
    for (const scene of run.result.scenes)
      lines.push(
        `### ${scene.id}`,
        "",
        "Verbatim Check scene result:",
        "",
        "```json",
        JSON.stringify(scene.output, null, 2),
        "```",
        "",
        "Inspectable score:",
        "",
        "```json",
        JSON.stringify(scene.score, null, 2),
        "```",
        "",
      );
  }
  lines.push(
    "## Seed rubric",
    "",
    ...report.rubric.map(
      (issue) =>
        `- ${issue.id} (${issue.kind}, ${issue.scene}): ${issue.truth}`,
    ),
    "",
  );
  return lines.join("\n");
}

async function main() {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean" },
      build: { type: "string", default: "both" },
      rev: { type: "string", default: "405ec020" },
      out: { type: "string" },
      cap: { type: "string", default: "5" },
      "input-price": { type: "string", default: "1" },
      "output-price": { type: "string", default: "4" },
      worker: { type: "boolean" },
    },
  });
  if (!["before", "after", "both"].includes(values.build))
    throw new Error("--build must be before, after or both.");
  const dry = Boolean(values["dry-run"]);
  if (!dry && !values.out)
    throw new Error("Live continuity runs require --out for the audit.");
  const report: Report = {
    mode: dry ? "dry-run" : "live",
    fixture: validateContinuityFixture(),
    fixtureSHA256: createHash("sha256")
      .update(continuityBraindump)
      .digest("hex"),
    braindump: continuityBraindump,
    scenes: continuityScenes,
    rubric: continuityIssues,
    cap: positive(values.cap),
    prices: {
      prompt: positive(values["input-price"]),
      completion: positive(values["output-price"]),
    },
    builds: values.build === "both" ? ["before", "after"] : [values.build],
    runs: [],
    missionUSD: 0,
  };
  if (report.cap > 5) throw new Error("The mission cap cannot exceed $5.");
  const base = values.out?.replace(/\.(json|md)$/, "");
  const save = async () => {
    if (!base) return;
    await Bun.write(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
    await Bun.write(`${base}.md`, `${continuityMarkdown(report)}\n`);
  };
  await save();
  try {
    if (report.builds.includes("before") && !values.worker) {
      await withBeforeCheckout(values.rev, async (beforeApp) => {
        const folder = mkdtempSync(join(tmpdir(), "continuity-report-"));
        try {
          const out = join(folder, "before");
          const args = [
            process.execPath,
            "scripts/eval-continuity.ts",
            "--worker",
            "--build",
            "before",
            "--out",
            out,
            "--cap",
            values.cap,
            "--input-price",
            values["input-price"],
            "--output-price",
            values["output-price"],
          ];
          if (dry) args.push("--dry-run");
          const child = Bun.spawn(args, {
            cwd: beforeApp,
            stdout: "inherit",
            stderr: "inherit",
          });
          const code = await child.exited;
          const childReport: Report = await Bun.file(`${out}.json`).json();
          report.runs.push(...childReport.runs);
          report.missionUSD = childReport.missionUSD;
          // Copy before output into the durable parent audit before temp cleanup.
          if (base) {
            await Bun.write(`${base}.before.json`, Bun.file(`${out}.json`));
            await Bun.write(`${base}.before.md`, Bun.file(`${out}.md`));
          }
          if (code !== 0)
            throw new Error(
              `Before runner exited ${code}: ${childReport.error ?? childReport.runs.find((r) => r.result.error)?.result.error ?? "see audit"}`,
            );
        } finally {
          rmSync(folder, { recursive: true, force: true });
        }
      });
      await save();
    }
    if (report.builds.includes("after") || values.worker) {
      if (!dry) {
        const dir = join(homedir(), ".local/state/demiurge");
        mkdirSync(dir, { recursive: true });
        const budget = new Budget(
          join(dir, "worldcrafter-4jvf.sqlite"),
          report.cap,
        );
        try {
          for (const profile of profiles()) {
            const meter = new Meter(profile, report.prices, budget);
            const entry: BuildRun = {
              build: values.worker ? "before" : "after",
              revision: git("rev-parse", "HEAD"),
              profile: profile.name,
              model: profile.model ?? "llama.cpp server default",
              usd: 0,
              requests: 0,
              temperature: 0,
              result: {
                initialCounts: {},
                ingestedCounts: {},
                anchors: [],
                scenes: [],
                audit: [],
              },
              summary: {
                structural: { caught: 0, seeded: report.fixture.structural },
                controls: { caught: 0, seeded: report.fixture.controls },
                falseAlarms: 0,
                checkedScenes: 0,
                expectedScenes: report.fixture.scenes,
                complete: false,
              },
            };
            report.runs.push(entry);
            await runContinuity(profile, meter.fetch, async (result) => {
              entry.result = result;
              entry.summary = continuitySummary(result);
              entry.usd = meter.spent;
              entry.requests = meter.requests;
              entry.temperature = meter.temperature ? 0 : null;
              report.missionUSD = budget.total();
              await save();
            });
            if (entry.result.error || meter.problem)
              throw new Error(meter.problem ?? entry.result.error);
          }
        } finally {
          budget.close();
        }
      }
    }
    console.log(
      `${values.worker ? "before" : values.build}: ${report.mode}; ${report.fixture.characters} characters, ${report.fixture.structural} structural seeds, ${report.fixture.controls} controls.${dry ? " No model requests or scores." : " See the saved report for scores."}`,
    );
  } catch (error) {
    report.error = String(error);
    process.exitCode = 1;
    console.error(report.error);
  } finally {
    await save();
  }
}
if (import.meta.main) await main();
