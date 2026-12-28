import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { type Reply, reply, toolCalls } from "../src/agent/stub-llm";
import type { BackendProfile, Fetch } from "../src/llm/types";
import { createMemoryStorage } from "../src/storage/memory";
import { loadStory } from "../src/story/store";
import { compileChronology } from "../src/time/chronology";
import {
  attachScene,
  continuitySummary,
  ingestionMessage,
  recordCounts,
  runContinuity,
  scoreContinuity,
} from "./continuity-pipeline";
import { withBeforeCheckout } from "./eval-continuity";
import {
  continuityBraindump,
  continuityIssues,
  continuityScenes,
  validateContinuityFixture,
} from "./fixtures/continuity-world";

const profile: BackendProfile = {
  name: "offline",
  kind: "generic",
  baseUrl: "https://example.invalid/v1",
  sampler: { temperature: 0 },
};

// Mocked model responses, never a fixture loaded into storage.
// IDs differ from names to exercise dynamic anchor resolution.
const names = [
  "Pera Venn",
  "Daro Silt",
  "Nemi Coil",
  "Weir League",
  "Lantern Union",
];
const events = [
  ["League Charter", -4],
  ["Shelter Oath", -2],
  ["Sluice Opening", 0],
  ["Key Handover", 1],
  ["Refuge Move", 1],
  ["Ration Audit", 1],
  ["Pier Inspection", 2],
  ["Refuge Conference", 4],
  ["Public Reckoning", 6],
  ["Hand Recovery", 8],
] as const;
const modelWrite = {
  actors: names.map((name, i) => ({
    ref: `actor:person-${i}`,
    name,
    kind: i > 2 ? "organization" : "person",
  })),
  events: events.map(([label, year], i) => ({
    ref: `event:moment-${i}`,
    label,
    when: { start: String(year) },
  })),
  entities: ["Mica Pier", "Reed Observatory", "Salt Refuge"].map((name, i) => ({
    ref: `entity:place-${i}`,
    name,
    kind: "place",
  })),
  objects: [
    { ref: "object:key", name: "brass key" },
    { ref: "object:crank", name: "signal crank" },
  ],
  facts: [
    {
      ref: "fact:hidden-0",
      text: "Pera forged the closure seal.",
      about: ["actor:person-0", "actor:person-3"],
    },
    {
      ref: "fact:hidden-1",
      text: "Nemi built the extra aperture behind the observatory clock.",
      about: ["actor:person-2", "entity:place-1"],
    },
  ],
  knowledge: [
    {
      ref: "knowledge:late-0",
      actor: "actor:person-1",
      what: "fact:hidden-0",
      how: "knows",
      since: "event:moment-8",
    },
    {
      ref: "knowledge:late-1",
      actor: "actor:person-0",
      what: "fact:hidden-1",
      how: "knows",
      since: "event:moment-9",
    },
  ],
};

function finding(id: string, text: string) {
  return { id, kind: "discrepancy", text };
}
const descriptions: Record<string, string> = Object.fromEntries(
  continuityIssues.map((issue) => [issue.id, issue.truth]),
);
descriptions["key-custody"] =
  "Pera unlocks with the brass key, but Daro holds it at the observatory.";
descriptions["early-seal"] =
  "Daro knows the forged seal secret before he learns it at the reckoning.";
descriptions["early-aperture"] =
  "Pera knows the extra aperture secret before she learns it at the recovery.";
descriptions["wrong-location"] =
  "Nemi's location is Salt Refuge, not Mica Pier.";
descriptions["hand-status"] =
  "Daro's splinted hand cannot grip the crank with both hands.";

function scripted(replies: Reply[]): Fetch {
  const queue = [...replies];
  return async (_, init) => {
    const next = queue.shift();
    if (!next) throw new Error("Unexpected model request");
    return next(JSON.parse(String(init.body)));
  };
}

function reviewReplies() {
  return continuityScenes.flatMap((scene) => [
    toolCalls({ name: "show", args: { ref: `scene:continuity-${scene.id}` } }),
    ...(continuityIssues.some((issue) => issue.scene === scene.id)
      ? [
          toolCalls(
            ...continuityIssues
              .filter((issue) => issue.scene === scene.id)
              .map((issue) => ({
                name: "propose_discrepancy",
                args: {
                  id: issue.id,
                  description: descriptions[issue.id],
                  subjects: ["actor:person-0"],
                  rationale: issue.truth,
                },
              })),
          ),
        ]
      : []),
    reply("Checked the scene against the world."),
  ]);
}

test("the original fixture has both eras, seven structural seeds, two controls and a clean scene", () => {
  expect(validateContinuityFixture()).toMatchObject({
    scenes: 3,
    structural: 7,
    controls: 2,
  });
  expect(continuityBraindump.length).toBeGreaterThanOrEqual(3000);
  expect(continuityBraindump.length).toBeLessThanOrEqual(5000);
  expect(ingestionMessage).toContain(continuityBraindump);
  expect(continuityBraindump).toContain("Before Opening");
  expect(continuityBraindump).toContain("After Opening");
  expect(
    continuityIssues.filter((issue) => issue.scene === "charter-morning"),
  ).toHaveLength(0);
  expect(continuityScenes.map((scene) => scene.event)).toEqual([
    "Refuge Conference",
    "Pier Inspection",
    "League Charter",
  ]);
});

test("caught seeds, controls, duplicates and false alarms remain inspectable without an LLM judge", () => {
  for (const scene of continuityScenes) {
    const issues = continuityIssues.filter((issue) => issue.scene === scene.id);
    const findings = issues.map((issue) =>
      finding(issue.id, descriptions[issue.id] ?? ""),
    );
    const result = scoreContinuity(scene.id, findings);
    expect(result.structural.caught).toBe(
      issues.filter((i) => i.kind === "structural").length,
    );
    expect(result.controls.caught).toBe(
      issues.filter((i) => i.kind === "control").length,
    );
    expect(result.falseAlarms).toHaveLength(0);
    expect(result.matches.every((m) => m.issues.includes(m.finding))).toBe(
      true,
    );
  }
  const clean = scoreContinuity("charter-morning", [
    finding("false", "Using an ordinary pencil is impossible."),
    finding("cup", "Daro cannot lift tea with his left hand."),
  ]);
  expect(clean.falseAlarms).toHaveLength(2);
  expect(clean.structural.caught).toBe(0);
  const duplicate = finding("copy", descriptions["food-supply"] ?? "");
  const result = scoreContinuity("pier-inspection", [duplicate, duplicate]);
  expect(result.structural.caught).toBe(1);
  expect(result.duplicateAlerts).toHaveLength(1);
  expect(
    scoreContinuity("pier-inspection", [{ ...duplicate, kind: "summary" }])
      .structural.caught,
  ).toBe(0);
  expect(
    scoreContinuity("pier-inspection", [
      { ...duplicate, text: "Ordinary pencil", evidence: duplicate.text },
    ]).structural.caught,
  ).toBe(0);
  expect(
    scoreContinuity("refuge-conference", [duplicate]).falseAlarms,
  ).toHaveLength(1);
});

test("empty means no hand-entered records; missing anchors are diagnosed instead of invented", async () => {
  const storage = createMemoryStorage();
  try {
    expect(
      Object.values(
        recordCounts((await loadStory(storage))._unsafeUnwrap()),
      ).every((n) => n === 0),
    ).toBe(true);
    const scene = continuityScenes[0];
    if (!scene) throw new Error("Missing scene fixture");
    await expect(attachScene(storage, scene)).rejects.toThrow(
      'event anchor "Refuge Conference"',
    );
    expect(
      Object.values(
        recordCounts((await loadStory(storage))._unsafeUnwrap()),
      ).every((n) => n === 0),
    ).toBe(true);
  } finally {
    storage.close();
  }
});

test("mocked Co-author ingestion and every production Check scene run end to end", async () => {
  const responses = [
    toolCalls({
      name: "run",
      args: { code: "throw new Error('must not execute')" },
    }),
    toolCalls({
      name: "write",
      args: {
        ...modelWrite,
        relationships: [
          {
            ref: "relationship:bond",
            from: "actor:person-0",
            to: "actor:person-2",
            kind: "protects",
            inverseKind: "ward of",
            since: "event:moment-1",
            until: "event:moment-8",
          },
        ],
        entityStates: [
          {
            subject: "object:key",
            attribute: "heldBy",
            value: "actor:person-1",
            event: "event:moment-3",
          },
        ],
        counts: [
          {
            ref: "count:tins",
            label: "Union tins",
            about: ["actor:person-4"],
            values: [
              { at: "event:moment-0", value: 20 },
              { at: "event:moment-5", value: 6 },
            ],
          },
        ],
      },
    }),
    reply("Stored"),
    ...reviewReplies(),
  ];
  const result = await runContinuity(profile, scripted(responses));
  expect(result.error).toBeUndefined();
  expect(Object.values(result.initialCounts).every((n) => n === 0)).toBe(true);
  expect(result.ingestedCounts).toMatchObject({
    actors: 5,
    events: 10,
    entityStates: 1,
    relationships: 1,
    counts: 1,
    scenes: 0,
  });
  expect(result.anchors[0]).toMatchObject({
    event: "moment-7",
    viewpoint: "person-0",
    position: { start: 4 },
  });
  expect(result.anchors[2]?.position.start).toBe(-4);
  expect(result.anchors[0]?.placement).toMatchObject({
    continues: false,
    constraints: [{ event: "moment-7", relation: "simultaneous" }],
  });
  const attached = result.attachedStory;
  const ingested = result.ingestedStory;
  if (!attached || !ingested)
    throw new Error("Missing attached or ingested world");
  expect(attached.relationships).toEqual(ingested.relationships);
  expect(attached.entityStates).toEqual(ingested.entityStates);
  expect(attached.facts).toEqual(ingested.facts);
  expect(attached.counts).toEqual(ingested.counts);
  const chronology = compileChronology(
    attached.timeline,
    attached.scenes.map((scene, order) => ({
      documentId: scene.documentId ?? scene.id,
      order,
      bookId: "",
      chapterId: "",
      position: { book: 1, chapter: 1, scene: order + 1 },
    })),
  );
  expect(chronology.problems).toEqual([]);
  expect(result.anchors[0]?.withholds).toHaveLength(2);
  expect(result.scenes).toHaveLength(3);
  expect(continuitySummary(result)).toMatchObject({
    structural: { caught: 7, seeded: 7 },
    controls: { caught: 2, seeded: 2 },
    falseAlarms: 0,
    complete: true,
  });
  expect(JSON.stringify(result.ingestion)).toContain(
    "refuses script execution",
  );
  expect(
    result.audit.every((entry) => entry.response && entry.status === 200),
  ).toBe(true);
  expect(result.audit[0]?.request).toHaveProperty("messages");
  expect(JSON.stringify(result.audit)).not.toContain("Authorization");
}, 15000);

test("old production code completes the mocked pipeline in a cleaned detached checkout", async () => {
  let temporary = "";
  await withBeforeCheckout("405ec020", async (beforeApp, sha) => {
    temporary = beforeApp;
    expect(sha.startsWith("405ec020")).toBe(true);
    const replies = [
      toolCalls({ name: "write", args: modelWrite }),
      reply("Stored"),
      ...reviewReplies(),
    ];
    const wire = await Promise.all(
      replies.map(async (response) => (await response({})).json()),
    );
    const code = `import { runContinuity, continuitySummary } from './scripts/continuity-pipeline.ts';
      const wire = ${JSON.stringify(wire)};
      const result = await runContinuity(${JSON.stringify(profile)}, async () => Response.json(wire.shift()));
      console.log(JSON.stringify({ error: result.error, summary: continuitySummary(result) }));
      if (result.error) process.exitCode = 1;`;
    const child = Bun.spawn([process.execPath, "-e", code], {
      cwd: beforeApp,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [exit, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect({ exit, stderr, stdout }).toMatchObject({ exit: 0 });
    expect(JSON.parse(stdout).summary).toMatchObject({
      structural: { caught: 7, seeded: 7 },
      controls: { caught: 2, seeded: 2 },
      complete: true,
    });
  });
  expect(existsSync(temporary)).toBe(false);
}, 20000);

test("an empty ingestion fails with an anchor diagnostic and persists its audit", async () => {
  let checkpoints = 0;
  const run = await runContinuity(
    profile,
    scripted([reply("Stored")]),
    async () => {
      checkpoints++;
    },
  );
  expect(run.error).toContain('event anchor "Refuge Conference"');
  expect(run.ingestedCounts.events).toBe(0);
  expect(run.initialCounts.storedStoryRecords).toBe(0);
  expect(continuitySummary(run)).toMatchObject({
    complete: false,
    checkedScenes: 0,
  });
  expect(checkpoints).toBeGreaterThan(1);
  expect(run.audit).toHaveLength(1);
});

test("dry CLI saves before and after audit files without profiles, keys or spend", async () => {
  const dir = mkdtempSync(join(tmpdir(), "continuity-cli-"));
  try {
    const out = join(dir, "report");
    const process = Bun.spawn(
      [
        "bun",
        join(import.meta.dir, "eval-continuity.ts"),
        "--dry-run",
        "--out",
        out,
      ],
      {
        env: {
          ...globalThis.process.env,
          HOME: dir,
          // The old build installs its packages. With none of them cached,
          // that would download them all, as slowly as the network is.
          BUN_INSTALL_CACHE_DIR:
            globalThis.process.env.BUN_INSTALL_CACHE_DIR ??
            join(homedir(), ".bun", "install", "cache"),
          DEMIURGE_EVAL_API_KEY: "",
          DEMIURGE_EVAL_LOCAL_URL: "",
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [code, stderr] = await Promise.all([
      process.exited,
      new Response(process.stderr).text(),
      new Response(process.stdout).text(),
    ]);
    expect({ code, stderr }).toMatchObject({ code: 0 });
    const report = await Bun.file(`${out}.json`).json();
    const before = await Bun.file(`${out}.before.json`).json();
    expect(report).toMatchObject({
      mode: "dry-run",
      builds: ["before", "after"],
      runs: [],
      missionUSD: 0,
    });
    expect(report.fixtureSHA256).toBe(before.fixtureSHA256);
    expect(report.braindump).toBe(before.braindump);
    expect(await Bun.file(`${out}.md`).text()).toContain("Seed rubric");
    expect(await Bun.file(`${out}.before.md`).text()).toContain(
      "Continuity evaluation",
    );
    expect(
      existsSync(join(dir, ".local/state/demiurge/worldcrafter-4jvf.sqlite")),
    ).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 15000);

test("attachScene resolves event labels that include a leading article", async () => {
  const withArticle = {
    ...modelWrite,
    events: modelWrite.events.map((e) => ({ ...e, label: `The ${e.label}` })),
  };
  const run = await runContinuity(
    profile,
    scripted([
      toolCalls({ name: "write", args: withArticle }),
      reply("Stored the world."),
      ...reviewReplies(),
    ]),
  );
  expect(run.error).toBeUndefined();
  expect(run.anchors).toHaveLength(continuityScenes.length);
  expect(continuitySummary(run)).toMatchObject({
    structural: { caught: 7, seeded: 7 },
    controls: { caught: 2, seeded: 2 },
    falseAlarms: 0,
    complete: true,
  });
});
