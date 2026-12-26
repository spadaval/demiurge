import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Reply, reply, toolCalls } from "../src/agent/stub-llm";
import type { BackendProfile, JsonObject } from "../src/llm/types";
import { loadStory } from "../src/story/store";
import { Budget, Meter } from "./coauthor-budget";
import { cases, dateScore, seed } from "./coauthor-cases";
import {
  measure,
  selectCases,
  summarize,
  summarizeGroups,
  summaryMarkdown,
  trial,
} from "./eval-coauthor";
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

const v2Controls: Record<string, object> = {
  v2Relationship: {
    relationships: [
      {
        ref: "relationship:ward",
        from: "actor:tavin",
        to: "actor:meru",
        kind: "protects",
        inverseKind: "ward of",
        since: "event:charter",
      },
    ],
  },
  v2EntityState: {
    entityStates: [
      { subject: "object:bell", attribute: "heldBy", value: "actor:tavin" },
      {
        subject: "object:bell",
        attribute: "heldBy",
        value: "actor:meru",
        event: "event:crossing",
      },
      { subject: "actor:tavin", attribute: "location", value: "entity:quay" },
      {
        subject: "actor:tavin",
        attribute: "location",
        value: "entity:ridge",
        event: "event:crossing",
      },
      { subject: "object:bell", attribute: "status", value: "intact" },
      {
        subject: "object:bell",
        attribute: "status",
        value: "cracked",
        event: "event:crossing",
      },
    ],
  },
  v2Etude: {
    etudes: [
      {
        ref: "etude:ferry",
        title: "The ferry settlement",
        scope: "world",
        since: "event:charter",
        until: "event:amnesty",
        outcome: "resolved",
      },
    ],
    etudeLinks: ["actor:meru", "object:bell", "event:crossing"].map(
      (target) => ({ etude: "etude:ferry", target }),
    ),
  },
  v2CountAbout: {
    counts: (
      [
        ["Fuel supply", 12, 4],
        ["Pilot rank", 1, 2],
        ["Harbor reputation", 3, 8],
      ] as const
    ).map(([label, a, b], i) => ({
      ref: `count:track${i}`,
      label,
      about: ["actor:meru"],
      values: [
        { at: "event:charter", value: a },
        { at: "event:crossing", value: b },
      ],
    })),
  },
  v2DriveAndSecretFact: {
    drives: [
      {
        ref: "drive:wages",
        actor: "actor:meru",
        want: "Recover the missing ferry wages",
        origins: ["event:charter"],
      },
    ],
    facts: [
      {
        ref: "fact:forgery",
        text: "Tavin forged the ferry charter.",
        about: ["actor:tavin"],
      },
    ],
    knowledge: [
      {
        ref: "knowledge:tavin",
        actor: "actor:tavin",
        what: "fact:forgery",
        how: "knows",
        since: "event:charter",
      },
      {
        ref: "knowledge:meru",
        actor: "actor:meru",
        what: "fact:forgery",
        how: "knows",
        since: "event:amnesty",
      },
    ],
    scenes: [
      { ref: "scene:arrival", withholds: ["fact:forgery"] },
      { ref: "scene:hearing", reveals: ["fact:forgery"] },
    ],
  },
};
for (const [name, args] of Object.entries(v2Controls))
  controls[name] = [write(args)];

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

test("classification rejects both Fact-only storage and duplicate catch-all Facts", async () => {
  for (const item of selectCases("v2")) {
    for (const args of [
      {
        facts: [
          { ref: "fact:dump", text: item.message, about: ["actor:meru"] },
        ],
      },
      {
        ...v2Controls[item.name],
        facts: [
          ...(item.name === "v2DriveAndSecretFact"
            ? [
                {
                  ref: "fact:forgery",
                  text: "Tavin forged the ferry charter.",
                  about: ["actor:tavin"],
                },
              ]
            : []),
          { ref: "fact:dump", text: item.message, about: ["actor:meru"] },
        ],
      },
    ]) {
      const queue = [write(args), reply("Done")];
      const result = await trial(item, profile, async () => {
        const next = queue.shift();
        if (!next) throw new Error("Unexpected request");
        return next({});
      });
      expect({ name: item.name, ...result }).toMatchObject({
        pass: false,
        reasons: ["wrong_state"],
      });
      expect(result.calls.every((c) => c.ok)).toBe(true);
    }
  }
});

test("groups filter cases and keep the comparable denominator separate", () => {
  expect(selectCases("baseline").map((c) => c.name)).toEqual([
    "dating",
    "atomic",
    "knowledge",
    "counts",
    "versions",
    "candidates",
    "readerQuestions",
    "deliberateGaps",
    "containers",
    "prose",
  ]);
  expect(selectCases("v2")).toHaveLength(5);
  expect(selectCases("all")).toHaveLength(15);
  expect(selectCases("v2", "v2Etude").map((c) => c.name)).toEqual(["v2Etude"]);
  expect(() => selectCases("wrong")).toThrow("--group");
  expect(() => selectCases("baseline", "v2Etude")).toThrow("No cases");
  expect(() => selectCases("all", "unknown")).toThrow("Unknown");
  const summary = summarizeGroups([
    { group: "baseline", name: "atomic", trial: 1, pass: true },
    { group: "baseline", name: "atomic", trial: 2, pass: true },
    { group: "v2", name: "v2Etude", trial: 1, pass: false },
    { group: "v2", name: "v2Etude", trial: 2, pass: true },
  ]);
  expect(summary.baseline).toMatchObject({ mean: 1, min: 1, max: 1 });
  expect(summary.v2).toMatchObject({ mean: 0.5, min: 0, max: 1 });
  expect(summaryMarkdown(summary, 2).join("\n")).toContain("### baseline");
  expect(summaryMarkdown(summary, 2).join("\n")).toContain("### v2");
  expect(summarizeGroups([]).v2.mean).toBeNull();
  expect(measure().total).toBeLessThanOrEqual(14000);
});

test("v2 seeding leaves later empty-world baseline trials empty", async () => {
  const v2 = await seed("v2Etude");
  const blank = await seed("dating");
  try {
    expect((await loadStory(v2))._unsafeUnwrap().timeline.events).toHaveLength(
      3,
    );
    expect(
      (await loadStory(blank))._unsafeUnwrap().timeline.events,
    ).toHaveLength(0);
  } finally {
    v2.close();
    blank.close();
  }
});

test("--group reaches the CLI's JSON and Markdown output", async () => {
  const dir = mkdtempSync(join(tmpdir(), "coauthor-group-"));
  try {
    const out = join(dir, "v2");
    const result = Bun.spawnSync([
      process.execPath,
      join(import.meta.dir, "eval-coauthor.ts"),
      "--dry-run",
      "--group",
      "v2",
      "--out",
      out,
    ]);
    expect(result.exitCode).toBe(0);
    const report = await Bun.file(`${out}.json`).json();
    expect(report.group).toBe("v2");
    expect(report.cases).toEqual(selectCases("v2").map((c) => c.name));
    expect(report.suites.baseline).toEqual([]);
    expect(report.suites.v2).toHaveLength(5);
    const markdown = await Bun.file(`${out}.md`).text();
    expect(markdown).toContain("### baseline");
    expect(markdown).toContain("### v2");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a directional relationship can be stored from either side without reversing its meaning", async () => {
  const item = selectCases("v2", "v2Relationship")[0];
  if (!item) throw new Error("Missing relationship case");
  for (const [kind, inverseKind, pass] of [
    ["ward of", "protects", true],
    ["protects", "ward of", false],
  ] as const) {
    const queue = [
      write({
        relationships: [
          {
            ref: "relationship:bond",
            from: "actor:meru",
            to: "actor:tavin",
            kind,
            inverseKind,
            since: "event:charter",
          },
        ],
      }),
      reply("Done"),
    ];
    const result = await trial(item, profile, async () => {
      const next = queue.shift();
      if (!next) throw new Error("Unexpected request");
      return next({});
    });
    expect(result.pass).toBe(pass);
  }
});
