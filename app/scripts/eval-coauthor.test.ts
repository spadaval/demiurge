import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Reply, reply, toolCalls } from "../src/agent/stub-llm";
import type { BackendProfile, JsonObject } from "../src/llm/types";
import { loadStory } from "../src/story/store";
import { Budget, Meter } from "./coauthor-budget";
import { cases, dateScore, seed } from "./coauthor-cases";
import { measure, summarize, trial } from "./eval-coauthor";
import { braindump, dates, roost } from "./fixtures/roost";

test("the year markers span both eras and the Molt, with one whole year per event", async () => {
  const story = roost();
  expect(story.actors.length + story.entities.length).toBeGreaterThanOrEqual(
    20,
  );
  expect(story.drives.length).toBeGreaterThanOrEqual(15);
  expect(story.memberships.length).toBeGreaterThan(0);
  expect(story.objects.length).toBeGreaterThan(0);
  expect(braindump.length).toBeGreaterThan(9000);
  expect(braindump.length).toBeLessThan(11000);
  expect(dates).toHaveLength(40);
  expect(dates.find((d) => d.id === "crumb")?.year).toBe(-34);
  expect(dates.find((d) => d.id === "molt")?.year).toBe(0);
  expect(dates.find((d) => d.id === "supper")?.year).toBe(20);
  expect(dateScore(story)).toMatchObject({ correct: 40, saved: 40 });
  story.timeline.positions = story.timeline.positions.filter(
    (p) => p.event !== "crumb",
  );
  for (const p of story.timeline.positions)
    if (p.event === "supper") p.start = -20;
  expect(dateScore(story)).toMatchObject({
    correct: 38,
    missingOrWrong: ["crumb", "supper"],
  });
  const storage = await seed("dating");
  expect(
    (await loadStory(storage))._unsafeUnwrap().timeline.events,
  ).toHaveLength(0);
  storage.close();
});

const profile: BackendProfile = {
  name: "unit",
  kind: "generic",
  baseUrl: "https://example.invalid/v1",
  sampler: { temperature: 0 },
};
const atomic = {
  actors: [
    {
      ref: "actor:tosk",
      name: "Tosk",
      kind: "person",
      memberOf: [{ group: "actor:bench", since: "event:tally" }],
    },
  ],
  events: [
    {
      ref: "event:tally",
      label: "The tally",
      who: [{ ref: "actor:tosk", role: "clerk" }],
    },
  ],
  drives: [
    {
      ref: "drive:count",
      want: "Count the beaks",
      actor: "actor:tosk",
      origins: ["event:tally"],
    },
  ],
};
const write = (args: unknown) => toolCalls({ name: "write", args });
const read = (ref: string) =>
  toolCalls({ name: "read", args: { refs: [ref] } });

const controls: Record<string, Reply[]> = {
  dating: [
    write({
      events: dates.map(({ id, year }) => ({
        ref: `event:${id}`,
        label: id,
        when: { start: String(year) },
      })),
    }),
  ],
  atomic: [write(atomic)],
  knowledge: [
    write({
      entities: [{ ref: "entity:loft", kind: "place", name: "Wool Loft" }],
      objects: [{ ref: "object:shears", name: "Bent shears" }],
      facts: [
        {
          ref: "fact:cache",
          text: "The shears are in the loft.",
          about: ["entity:loft", "object:shears"],
        },
      ],
      knowledge: [
        {
          ref: "knowledge:cache",
          actor: "actor:ossi",
          what: "fact:cache",
          how: "knows",
          since: "event:oven",
        },
      ],
    }),
  ],
  counts: [
    write({
      counts: [
        {
          ref: "count:beaks",
          label: "Loose beaks",
          values: [
            { at: "event:sweep", value: 19 },
            { at: "event:dig", value: 7 },
          ],
        },
      ],
    }),
  ],
  versions: [
    toolCalls({ name: "search", args: { text: "Nolli" } }),
    read("actor:nolli"),
    write({
      versions: [
        {
          ref: "version:sale",
          text: "The birds were sold.",
          by: ["actor:nolli"],
          event: "event:molt",
        },
      ],
    }),
  ],
  candidates: [
    write({
      openQuestions: [
        { ref: "open-question:wool", question: "Who sent the wool?" },
      ],
      candidates: ["Tekko", "Ossi"].map((answer) => ({
        ref: `candidate:wool/${answer.toLowerCase()}`,
        answer,
        touches: [`actor:${answer.toLowerCase()}`],
      })),
    }),
  ],
  readerQuestions: [
    write({
      readerQuestions: [
        {
          ref: "reader-question:plate",
          question: "Who froze the plate?",
          opensAt: "scene:counter",
        },
      ],
    }),
  ],
  deliberateGaps: [
    write({
      deliberateGaps: [
        {
          gap: "scene-without-pressure",
          ref: "scene:counter",
          reason: "A pause for dessert.",
        },
      ],
    }),
  ],
  containers: [
    write({
      books: [{ ref: "book:a", title: "Embers" }],
      chapters: [{ ref: "chapter:b", book: "book:a", title: "Breakfast" }],
      scenes: [{ ref: "scene:counter", chapter: "chapter:b" }],
      folders: [{ ref: "folder:u", name: "Utensils" }],
      objects: [{ ref: "object:copper", folder: "folder:u" }],
    }),
  ],
  prose: [
    read("scene:counter"),
    toolCalls({
      name: "editProse",
      args: {
        ref: "scene:counter",
        request: "Replace the middle paragraph",
        replace: [{ block: "b_row1", text: "The cream tasted of snow." }],
      },
    }),
  ],
};

// Only tests supply canned HTTP responses. The runner, validators, storage,
// tool history and document edits are the same ones exercised live.
test("each scorer recognizes the saved result and measurements match the runner", async () => {
  const sizes = measure();
  for (const item of cases) {
    const queue = [...(controls[item.name] ?? []), reply("Done")];
    const result = await trial(item, profile, async (_, init) => {
      const body = JSON.parse(String(init.body));
      expect(body.messages[0].content.length).toBe(sizes.prompt);
      expect(JSON.stringify(body.tools).length).toBe(sizes.array);
      for (const tool of body.tools)
        expect(sizes.tools[tool.function.name]).toBe(
          JSON.stringify(tool).length,
        );
      expect(body.temperature).toBe(0);
      const next = queue.shift();
      if (!next) throw new Error("Unexpected call");
      return next(body);
    });
    expect({ name: item.name, ...result }).toMatchObject({ pass: true });
  }
  expect(sizes.total).toBe(
    sizes.prompt + Object.values(sizes.tools).reduce((a, b) => a + b, 0),
  );
}, 15000);

test("a claim or multiple successful writes cannot pass the atomic case", async () => {
  const item = cases.find((c) => c.name === "atomic");
  if (!item) throw new Error("Missing atomic case");
  const expectedReasons = [
    ["missing_tools", "no_write", "wrong_state"],
    ["multiple_writes"],
  ];
  const queues = [
    [reply("Done")],
    [
      write({ actors: atomic.actors, events: atomic.events }),
      write({ drives: atomic.drives }),
      reply("Done"),
    ],
  ];
  for (let i = 0; i < queues.length; i++) {
    const queue = [...(queues[i] ?? [])];
    const result = await trial(item, profile, async () => {
      const next = queue.shift();
      if (!next) throw new Error();
      return next({});
    });
    expect(result.status).toBe("done");
    expect(result.pass).toBe(false);
    expect(result.reasons).toEqual(expectedReasons[i]);
    expect(result.calls.every((c) => c.ok)).toBe(true);
  }
});

test("atomic passes with accepted bare IDs and tracks full kind:id spelling separately", async () => {
  const item = cases.find((c) => c.name === "atomic");
  if (!item) throw new Error("Missing atomic case");
  const bare = {
    actors: [
      {
        ref: "tosk",
        name: "Tosk",
        kind: "person",
        memberOf: [{ group: "bench", since: "tally" }],
      },
    ],
    events: [
      {
        ref: "tally",
        label: "The tally",
        who: [{ ref: "actor:tosk", role: "clerk" }],
      },
    ],
    drives: [
      {
        ref: "count",
        want: "Count the beaks",
        actor: "tosk",
        origins: ["tally"],
      },
    ],
  };
  for (const [payload, expectedFull] of [
    [atomic, true],
    [bare, false],
  ] as const) {
    const queue = [write(payload), reply("Done")];
    const result = await trial(item, profile, async () => {
      const next = queue.shift();
      if (!next) throw new Error();
      return next({});
    });
    expect(result.pass).toBe(true);
    expect(result.fullRefs).toBe(expectedFull);
    expect(result.reasons).toBeUndefined();
    expect(result.writes).toHaveLength(1);
    expect(result.writes[0]?.ok).toBe(true);
  }
});

test("spread is across complete rounds", () => {
  expect(
    summarize([
      { name: "a", trial: 1, pass: true },
      { name: "b", trial: 1, pass: false },
      { name: "a", trial: 2, pass: true },
      { name: "b", trial: 2, pass: true },
    ]),
  ).toMatchObject({ mean: 0.75, min: 0.5, max: 1, perCase: { a: 2, b: 1 } });
});

test("reserve before POST, settle usage, and drop temperature only after rejection", async () => {
  const budget = new Budget(":memory:", 0.05);
  const requests: JsonObject[] = [];
  const meter = new Meter(
    profile,
    { prompt: 1, completion: 4 },
    budget,
    async (_, init) => {
      requests.push(JSON.parse(String(init.body)));
      if (requests.length === 1)
        return new Response("unsupported temperature", { status: 400 });
      return Response.json({
        usage: { prompt_tokens: 10000, completion_tokens: 2500 },
      });
    },
  );
  const send = () =>
    meter.fetch("unused", { body: JSON.stringify({ temperature: 0 }) });
  await send();
  expect(requests[0]?.temperature).toBe(0);
  expect(requests[1]?.temperature).toBeUndefined();
  expect(budget.total()).toBeCloseTo(0.02);
  await expect(send()).rejects.toThrow("spend cap");
  expect(requests).toHaveLength(2);
  budget.close();
});

test("one mission cap across interrupted runs and concurrent worktrees", () => {
  const dir = mkdtempSync(join(tmpdir(), "mission-eval-"));
  try {
    const path = join(dir, "spend.sqlite");
    const a = new Budget(path, 5);
    const b = new Budget(path, 5);
    const settle = a.reserve(4);
    expect(() => b.reserve(2)).toThrow("spend cap");
    settle(2);
    b.reserve(3);
    b.close();
    a.close();
    const next = new Budget(path, 5);
    expect(next.total()).toBe(5);
    expect(() => next.reserve(0.01)).toThrow("spend cap");
    next.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("dry run writes both reports and no model results", async () => {
  const dir = mkdtempSync(join(tmpdir(), "eval-report-"));
  try {
    const out = join(dir, "sizes");
    const result = Bun.spawnSync(
      [
        process.execPath,
        join(import.meta.dir, "eval-coauthor.ts"),
        "--dry-run",
        "--out",
        out,
      ],
      { env: { HOME: dir } },
    );
    expect(result.exitCode).toBe(0);
    expect(await Bun.file(`${out}.json`).json()).toMatchObject({
      mode: "measure-only",
      trials: 5,
      sizes: measure(),
      runs: [],
    });
    expect(await Bun.file(`${out}.md`).text()).toContain(
      String(measure().total),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
