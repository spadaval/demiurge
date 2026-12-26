/** Run from app with bun scripts/eval-coauthor.ts --measure-only.
 * See docs/rebuild/coauthor-eval.md for live profiles and pricing. */
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  CO_AUTHOR_TOOLS,
  coAuthorToolDefinition,
} from "../src/agent/co-author-tools";
import { defaultSystemPrompt, promptForTools } from "../src/agent/prompt";
import { createAgentRunner } from "../src/agent/runner";
import type { BackendProfile, Fetch } from "../src/llm/types";
import { loadStory } from "../src/story/store";
import { Budget, Meter } from "./coauthor-budget";
import { type CaseGroup, cases, score, seed } from "./coauthor-cases";
import { positive, profiles } from "./eval-profiles";
import { braindump, dates, roost } from "./fixtures/roost";

export function measure() {
  const prompt = promptForTools(defaultSystemPrompt("plan")).length;
  const definitions = CO_AUTHOR_TOOLS.map(coAuthorToolDefinition);
  const tools = Object.fromEntries(
    definitions.map((t) => [t.function.name, JSON.stringify(t).length]),
  );
  const schemas = Object.values(tools).reduce((sum, n) => sum + n, 0);
  const array = JSON.stringify(definitions).length;
  return {
    prompt,
    tools,
    schemas,
    total: prompt + schemas,
    array,
    wireTotal: prompt + array,
  };
}

export function summarize(
  rows: { name: string; trial: number; pass: boolean }[],
) {
  const names = [...new Set(rows.map((r) => r.name))];
  const trials = [...new Set(rows.map((r) => r.trial))];
  const passes = (name: string) =>
    rows.filter((r) => r.name === name && r.pass).length;
  const rates = trials.map(
    (n) => rows.filter((r) => r.trial === n && r.pass).length / names.length,
  );
  return {
    perCase: Object.fromEntries(names.map((name) => [name, passes(name)])),
    mean: rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null,
    min: rates.length ? Math.min(...rates) : null,
    max: rates.length ? Math.max(...rates) : null,
    rates,
  };
}

export function selectCases(group: string, selected?: string) {
  if (!["baseline", "v2", "all"].includes(group))
    throw new Error("--group must be baseline, v2 or all.");
  const names = selected
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (
    names &&
    (new Set(names).size !== names.length ||
      names.some((name) => !cases.some((c) => c.name === name)))
  )
    throw new Error(
      `Unknown or repeated case in --cases. Valid: ${cases.map((c) => c.name).join(", ")}.`,
    );
  const result = cases.filter(
    (c) =>
      (group === "all" || c.group === group) &&
      (!names || names.includes(c.name)),
  );
  if (!result.length)
    throw new Error("No cases selected by --group and --cases.");
  return result;
}

export function summarizeGroups(
  rows: { name: string; group: CaseGroup; trial: number; pass: boolean }[],
) {
  return {
    baseline: summarize(rows.filter((r) => r.group === "baseline")),
    v2: summarize(rows.filter((r) => r.group === "v2")),
  };
}

export function summaryMarkdown(
  summary: ReturnType<typeof summarizeGroups>,
  trials: number,
) {
  const pct = (n: number | null) =>
    n === null ? "unmeasured" : `${(n * 100).toFixed(2)}%`;
  return (["baseline", "v2"] as const).flatMap((group) => [
    `### ${group}`,
    "",
    `Mean ${pct(summary[group].mean)}. Min ${pct(summary[group].min)}. Max ${pct(summary[group].max)} across rounds.`,
    "",
    ...Object.entries(summary[group].perCase).map(
      ([name, count]) => `- ${name} ${count}/${trials}`,
    ),
    "",
  ]);
}

export async function trial(
  test: (typeof cases)[number],
  profile: BackendProfile,
  transport: Fetch,
) {
  const storage = await seed(test.name);
  try {
    const runner = createAgentRunner({
      storage,
      bindings: { plan: { profile }, prose: { profile } },
      fetch: transport,
      // Offer the same schemas as the browser. Bun has no browser sandbox.
      // Never execute model-generated JavaScript in a process with credentials.
      scripts: {
        run: async () => ({
          kind: "failed",
          message:
            "This trial requires direct tool calls. Use the tools individually.",
          printed: [],
        }),
      },
    });
    const session = (
      await runner.start({ role: "plan", scope: { kind: "world" } })
    )._unsafeUnwrap();
    const run = (await runner.send(session.id, test.message))._unsafeUnwrap();
    const calls = run.steps.flatMap((step) =>
      step.calls.map(({ call, result }) => ({
        name: call.function.name,
        args: call.function.arguments,
        ok: result.ok,
        ...(result.ok ? {} : { error: JSON.stringify(result.error) }),
      })),
    );
    const result = await score(test, storage, calls);
    const error = run.steps.find((step) => !step.response.ok)?.response;
    const problem =
      error && !error.ok
        ? [error.error.kind, error.error.status].filter(Boolean).join(" ")
        : undefined;
    const status = run.session.stopped ?? run.status;
    const reasons = [
      ...(run.status === "done" ? [] : [`run_status:${status}`]),
      ...(result.reasons ?? []),
    ];
    return {
      ...result,
      ...(reasons.length ? { reasons } : {}),
      pass: run.status === "done" && result.pass,
      status,
      models: [
        ...new Set(
          run.steps.flatMap(({ response }) =>
            response.ok && response.completion.model
              ? [response.completion.model]
              : [],
          ),
        ),
      ],
      problem,
    };
  } finally {
    storage.close();
  }
}

async function validate() {
  const world = roost();
  if (
    dates.length !== 40 ||
    new Set(dates.map((d) => d.id)).size !== 40 ||
    world.timeline.positions.length !== 40 ||
    world.actors.length + world.entities.length < 20 ||
    world.drives.length < 15 ||
    braindump.length < 9000
  )
    throw new Error("Incomplete fixture");
  for (const test of cases) {
    const storage = await seed(test.name);
    const story = (await loadStory(storage))._unsafeUnwrap();
    if (
      (await test.check(story, storage)) ||
      !test.tools.every((name) => CO_AUTHOR_TOOLS.some((t) => t.name === name))
    )
      throw new Error(`Invalid case ${test.name}`);
    storage.close();
  }
  return {
    events: dates.length,
    actors: world.actors.length,
    entities: world.entities.length,
    drives: world.drives.length,
    memberships: world.memberships.length,
    objects: world.objects.length,
    braindump: braindump.length,
  };
}

type Row = Awaited<ReturnType<typeof trial>> & {
  trial: number;
  name: string;
  group: CaseGroup;
  temperature: number | null;
  requests: number;
  usd: number;
};
interface Run {
  profile: string;
  model: string;
  rows: Row[];
  summary?: ReturnType<typeof summarizeGroups>;
  error?: string;
}

async function main() {
  const { values } = parseArgs({
    options: {
      "measure-only": { type: "boolean" },
      "dry-run": { type: "boolean" },
      trials: { type: "string", default: "5" },
      cases: { type: "string" },
      group: { type: "string", default: "all" },
      out: { type: "string" },
      cap: { type: "string", default: "5" },
      "input-price": { type: "string", default: "1" },
      "output-price": { type: "string", default: "4" },
    },
  });
  const trials = positive(values.trials);
  if (!Number.isSafeInteger(trials))
    throw new Error("--trials needs a whole number.");
  const dry = Boolean(values["measure-only"] || values["dry-run"]);
  const cap = positive(values.cap);
  if (cap > 5) throw new Error("The mission cap cannot exceed $5.");
  const prices = {
    prompt: positive(values["input-price"]),
    completion: positive(values["output-price"]),
  };
  const activeCases = selectCases(values.group, values.cases);
  const sizes = measure();
  const fixture = await validate();
  const runs: Run[] = [];
  const report = {
    mode: dry ? "measure-only" : "live",
    sizes,
    fixture,
    group: values.group,
    cases: activeCases.map((c) => c.name),
    suites: {
      baseline: activeCases
        .filter((c) => c.group === "baseline")
        .map((c) => c.name),
      v2: activeCases.filter((c) => c.group === "v2").map((c) => c.name),
    },
    trials,
    cap,
    prices,
    runs,
    missionUSD: 0,
  };
  const lines = [
    "# Co-author evaluation",
    "",
    `Mode ${report.mode}. N = ${trials} per case.`,
    `System prompt ${sizes.prompt} characters. Tool definitions ${sizes.schemas}. Combined ${sizes.total}.`,
    `Serialized tools array ${sizes.array}. Combined with prompt ${sizes.wireTotal}.`,
    "",
    ...Object.entries(sizes.tools).map(([name, n]) => `- ${name} ${n}`),
    "",
    `Fixture has ${fixture.events} events, ${fixture.actors} actors, ${fixture.entities} entities, ${fixture.drives} drives, ${fixture.memberships} memberships, ${fixture.objects} objects and ${fixture.braindump} characters of notes.`,
    `Cases include ${report.cases.join(", ")}.`,
    ...(dry ? summaryMarkdown(summarizeGroups([]), trials) : []),
  ];
  console.log(lines.join("\n"));
  async function save() {
    if (!values.out) return;
    const base = values.out.replace(/\.(json|md)$/, "");
    await Bun.write(`${base}.json`, `${JSON.stringify(report, null, 2)}\n`);
    await Bun.write(`${base}.md`, `${lines.join("\n")}\n`);
  }
  if (dry) return save();
  const targets = profiles();
  await save();
  const dir = join(homedir(), ".local/state/demiurge");
  mkdirSync(dir, { recursive: true });
  const budget = new Budget(join(dir, "worldcrafter-4jvf.sqlite"), cap);
  try {
    for (const profile of targets) {
      const meter = new Meter(profile, prices, budget);
      const run: Run = {
        profile: profile.name,
        model: profile.model ?? "llama.cpp server default",
        rows: [],
      };
      runs.push(run);
      const section = [`\n## ${run.profile} (${run.model})`];
      rounds: for (let n = 1; n <= trials; n++)
        for (const test of activeCases) {
          const { spent, requests } = meter;
          const result = await trial(test, profile, meter.fetch);
          run.rows.push({
            ...result,
            name: test.name,
            group: test.group,
            trial: n,
            temperature: meter.temperature ? 0 : null,
            usd: meter.spent - spent,
            requests: meter.requests - requests,
          });
          report.missionUSD = budget.total();
          const detail = result.reasons?.length
            ? ` [${result.reasons.join(", ")}]`
            : "";
          console.log(
            `${profile.name} ${n}/${trials} ${test.name} ${result.pass ? "pass" : "fail"}${detail} ($${report.missionUSD.toFixed(5)} mission spend)`,
          );
          if (result.problem || meter.problem) {
            run.error = meter.problem ?? result.problem ?? "Model error";
            process.exitCode = 1;
            section.push(`Incomplete run. ${run.error}.`);
            break rounds;
          }
          await save();
        }
      const models = [...new Set(run.rows.flatMap((row) => row.models))];
      if (models.length)
        section.push(`Provider reported ${models.join(", ")}.`);
      section.push(
        `Temperature ${meter.temperature ? "0" : "omitted after rejection"}. Mission spend $${report.missionUSD.toFixed(5)} of $${cap}.`,
      );
      if (!run.error) {
        const summary = summarizeGroups(run.rows);
        run.summary = summary;
        const atomicRows = run.rows.filter((r) => r.name === "atomic");
        const dateRows = run.rows.flatMap((r) =>
          r.dates ? [r.dates.correct] : [],
        );
        section.push(
          ...summaryMarkdown(summary, trials),
          ...(atomicRows.length
            ? [
                "",
                `Atomic full kind:id spelling ${atomicRows.filter((r) => r.fullRefs).length}/${atomicRows.length}.`,
              ]
            : []),
          ...(dateRows.length
            ? [
                "",
                `Correct dates by trial out of ${dates.length} were ${dateRows.join(", ")}.`,
              ]
            : []),
        );
      }
      lines.push(...section);
      console.log(section.join("\n"));
      await save();
      if (meter.problem) break;
    }
  } finally {
    budget.close();
  }
}
if (import.meta.main) await main();
