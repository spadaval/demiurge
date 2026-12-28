/**
 * The six tools on their own, over the fixture world: what each says, and
 * that an edit reports the whole set it saved. `runner.test.ts` has them in a
 * session, and `../story/write.test.ts` what `write` can say.
 */
import { beforeEach, describe, expect, test } from "bun:test";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter, StoredDocument } from "../storage/types";
import { lighthouse as fixture } from "../story/fixtures/lighthouse";
import documentsFile from "../story/fixtures/lighthouse.documents.json";
import { SEARCH_KINDS } from "../story/reading";
import { ruleWorldOf, ruleWorldSnapshot } from "../story/rule-world";
import { createWorldRules } from "../story/rules";
import {
  addArticleDocument,
  executeStoryCommand,
  loadStory,
  saveStory,
} from "../story/store";
import { runCoAuthorTool, toolTurnContent } from "./co-author-tools";
import { type LiveCall, STORED_PROSE } from "./prose-tools";
import { rulesInPlace } from "./rules-in-place";
import { scriptInPlace } from "./script-in-place";

const documents: StoredDocument[] = documentsFile;

let storage: StorageAdapter;
let batches: number;
beforeEach(async () => {
  storage = createMemoryStorage();
  (await saveStory(storage, fixture, 1))._unsafeUnwrap();
  (
    await storage.batch(
      documents.map((record) => ({ kind: "saveDocument" as const, record })),
    )
  )._unsafeUnwrap();
  batches = 0;
  const { batch } = storage;
  storage.batch = (writes, origin) => {
    batches++;
    return batch(writes, origin);
  };
});

async function run(name: string, args: unknown, more: Partial<LiveCall> = {}) {
  const input: LiveCall = {
    storage,
    host: STORED_PROSE,
    // Only `editProse` reads the session, and `prose-tools.test.ts` has that.
    session: { runs: [] } as unknown as LiveCall["session"],
    call: {
      id: "call",
      type: "function",
      function: { name, arguments: JSON.stringify(args) },
    },
    now: () => 5,
    log: () => [],
    ...more,
  };
  const { result, changes } = (await runCoAuthorTool(input))._unsafeUnwrap();
  return { result, changes, said: toolTurnContent(result) };
}
const story = async () => (await loadStory(storage))._unsafeUnwrap();

describe("search", () => {
  test("finds words in names, fields and prose, names first", async () => {
    const { said, result } = await run("search", { text: "LAMP" });
    expect(result).toMatchObject({ ok: true, kind: "query" });
    const lines = said.split("\n");
    expect(lines[0]).toStartWith('object:lamp ("The lamp") name:');
    expect(said).toContain("scene:storm-night");
    expect(said).toContain('prose: "The wind took the shutters first.');
    // Every word has to be there, wherever in the record.
    expect((await run("search", { text: "guild oath" })).said).toStartWith(
      'Nothing has "guild oath"',
    );
  });

  test("lists a kind, or everything, by refs that read takes", async () => {
    // The fixture is older than beats and rules.
    await run("write", {
      beats: [{ ref: "beat:arrival/row", name: "Row" }],
      rules: [{ ref: "rule:tide", name: "Tide", code: "(world) => []" }],
    });
    const all = (await run("search", {})).said;
    for (const kind of SEARCH_KINDS) {
      const { said } = await run("search", { kind });
      if (kind !== "folder") expect(all).toContain(said.split("\n")[0] ?? "");
      const refs = said.match(
        new RegExp(`(?<=^\\W*(?:\\d+\\. )?)${kind}:\\S+`, "gm"),
      );
      expect(refs?.length).toBeGreaterThan(0);
      const read = await run("read", {
        refs: refs?.map((ref) => ref.replace(/[:,]$/, "")),
      });
      expect(read.result.ok).toBe(true);
    }
    expect((await run("search", { limit: 2 })).said.split("\n").at(-1)).toMatch(
      /^…and \d+ more\. /,
    );
  });

  test("doesn't give what is in Trash", async () => {
    (
      await executeStoryCommand(storage, { type: "removeScene", id: "arrival" })
    )._unsafeUnwrap();
    expect((await run("search", { text: "dusk" })).said).toStartWith(
      "Nothing has",
    );
    expect((await run("search", {})).said).not.toContain("scene:arrival");
  });
});

describe("read", () => {
  test("gives a record, what names it and its prose", async () => {
    const { said } = await run("read", {
      refs: ["scene:arrival", "actor:mara"],
    });
    expect(said).toContain('viewpoint: actor:mara ("Mara")');
    expect(said).toContain("[b_arr1] Ivo rowed in at dusk");
    expect(said).toContain('scene:confession ("Confession"): actor');
    expect(said).toContain("prose: actor:mara has none yet.");
  });

  test("names fields as write takes them, so what is read can be sent back", async () => {
    const before = await story();
    const { said } = await run("read", {
      refs: ["event:wreck", "drive:keep-light", "actor:ivo", "actor:mara"],
    });
    for (const line of [
      'who: actor:ivo ("Ivo") (survivor)',
      'causes: event:storm ("The storm")',
      "order: wreck during storm",
      'relations: opposes drive:sell-light ("Sell the light to the crown")',
      "turns, in order:",
      'memberOf: actor:guild ("Kestrel Guild") since event:storm',
      'folder: folder:keepers ("Keepers")',
    ])
      expect(said).toContain(line);
    const { said: wrote } = await run("write", {
      events: [
        {
          ref: "event:wreck",
          who: [{ ref: "actor:ivo", role: "survivor" }],
          causes: ["event:storm"],
          order: [{ relation: "during", event: "event:storm" }],
        },
      ],
      drives: [
        {
          ref: "drive:keep-light",
          relations: [{ drive: "drive:sell-light", type: "opposes" }],
        },
      ],
      actors: [
        {
          ref: "actor:ivo",
          memberOf: [
            {
              group: "actor:guild",
              since: "event:storm",
              until: "event:wreck",
            },
          ],
        },
        { ref: "actor:mara", folder: "folder:keepers" },
      ],
    });
    expect(wrote).toBe("Nothing changed: it already says that.");
    expect(batches).toBe(0);
    expect(await story()).toEqual(before);
  });

  test("says what the reader knows before a scene, and by the end", async () => {
    const before = (await run("read", { at: "scene:confession" })).said;
    expect(before).toContain("the reader has been told:");
    expect(before).toContain("Ivo doesn't know");
    expect((await run("read", { at: "end" })).said).toContain(
      "In telling order, what each scene puts before the reader:",
    );
  });

  test("names each ref that isn't there, and gives nothing else", async () => {
    const { result, said } = await run("read", {
      refs: ["actor:mara", "actor:nobody", "chapter:none"],
    });
    expect(result.ok).toBe(false);
    expect(said).toBe(
      "- refs[1]: actor:nobody does not exist. Find it with search.\n- refs[2]: chapter:none does not exist. Find it with search.",
    );
  });
});

describe("edits", () => {
  test("one report covers the set: lists cut short, contradictions and stale text", async () => {
    const { said, result, changes } = await run("write", {
      actors: [
        { ref: "actor:ivo", name: "Tom" },
        { ref: "actor:mara", notes: "She lies." },
      ],
      scenes: [{ ref: "scene:arrival", actors: ["actor:mara"] }],
      events: [
        {
          ref: "event:tide",
          order: [{ relation: "before", event: "event:storm" }],
        },
      ],
    });
    expect(said).toStartWith(
      "Changed actor:ivo (name), actor:mara (notes), event:tide (order), scene:arrival (actors).\nDropped from scene:arrival actors: actor:ivo.",
    );
    expect(result).toMatchObject({ ok: true, kind: "write" });
    if (!result.ok || result.kind !== "write") throw new Error("not a write");
    expect(result.timelineProblems.length).toBeGreaterThan(0);
    // The prose that still says Ivo is given by paragraph, each place once.
    expect(said).toContain("block b_arr1 (scene:arrival)");
    const targets = result.suspects.map(({ target }) => JSON.stringify(target));
    expect(new Set(targets).size).toBe(targets.length);
    // What the call itself wrote isn't suspected of being out of date.
    expect(targets).not.toContain('{"kind":"record","ref":"scene:arrival"}');
    expect(batches).toBe(1);
    expect(changes.map(({ id }) => id)).toEqual(
      expect.arrayContaining(["actor/ivo", "actor/mara", "scene/arrival"]),
    );
  });

  test("a rewritten summary says who may still say the old one", async () => {
    await run("write", {
      actors: [
        {
          ref: "actor:guild",
          name: "The guild",
          kind: "organization",
          summary:
            "Burned out. Its ledgers, seals and charter survive in a cellar.",
        },
        {
          ref: "actor:wardens",
          name: "The Wardens",
          kind: "organization",
          summary: "They guard the charter, seals and ledgers of the guild.",
        },
      ],
    });
    const { result } = await run("write", {
      actors: [{ ref: "actor:guild", summary: "It thrives again." }],
    });
    expect(result).toMatchObject({
      suspects: [{ target: { ref: "actor:wardens" } }],
    });
    // The same name in other capitals leaves nothing out of date.
    const { result: capitals } = await run("write", {
      actors: [{ ref: "actor:guild", name: "The Guild" }],
    });
    expect(capitals).toMatchObject({ ok: true, suspects: [] });
  });

  test("eras, a date in one and an event's parent go in and read back", async () => {
    // The lighthouse counts days, and eras are counted in years.
    const { timeline: days } = fixture;
    const inYears = { ...fixture, timeline: { ...days, worldUnit: "year" } };
    (await saveStory(storage, inYears, 2))._unsafeUnwrap();
    await run("write", {
      world: {
        eras: [
          {
            label: "BT",
            name: "Before Tide",
            direction: "backward",
            epoch: 0,
          },
        ],
      },
    });
    const { result } = await run("write", {
      events: [
        { ref: "event:war", label: "The war", when: { start: "14 BT" } },
        { ref: "event:siege", label: "The siege", parent: "event:war" },
      ],
    });
    expect(result).toMatchObject({ ok: true, kind: "write" });
    const { timeline, eraConfig } = await story();
    expect(eraConfig?.eras.map(({ label }) => label)).toEqual(["BT"]);
    expect(timeline.events.find(({ id }) => id === "siege")).toMatchObject({
      parentEventId: "war",
    });
    expect(
      timeline.positions.find(({ event }) => event === "war"),
    ).toMatchObject({ start: -14, end: -13 });
    const { said } = await run("read", { refs: ["event:war", "event:siege"] });
    expect(said).toContain("14 BT");
    expect(said).toContain("parent: event:war");
  });

  test("the same mistake over and over is explained once", async () => {
    const { said } = await run("write", {
      events: ["1000 BRC", "5 BRC", "0 ARC"].map((start, i) => ({
        ref: `event:e${i}`,
        label: "It happens",
        when: { start },
      })),
    });
    expect(said.split("\n")).toEqual([
      "Nothing was saved. Put these right and call again:",
      '- events[0].when.start: "1000 BRC" has words in it. Write the year alone, negative if its era counts back from year 0: -1000 for 1000 BC',
      '  The same goes for events[1].when.start ("5 BRC"), events[2].when.start ("0 ARC").',
    ]);
  });

  test("a removal says what named it, and restore brings it back", async () => {
    const { said } = await run("remove", {
      refs: ["actor:ivo", "fact:oil-runs-out"],
    });
    expect(said).toStartWith("Removed actor:ivo, fact:oil-runs-out.");
    expect(said).toContain('scene:confession ("Confession"): actor, viewpoint');
    // The conversation that saw it can be told apart from ones that didn't.
    expect(batches).toBe(1);
    expect((await run("read", { refs: ["actor:ivo"] })).result.ok).toBe(false);
    expect((await run("remove", { restore: ["actor:ivo"] })).said).toBe(
      "Brought back actor:ivo.",
    );
    expect((await story()).trash ?? []).toEqual(fixture.trash ?? []);
  });

  test("a field that isn't there is refused with the ones that are", async () => {
    const { said } = await run("write", {
      scenes: [{ ref: "scene:arrival", pov: "actor:ivo" }],
    });
    expect(said).toStartWith("Nothing was saved.");
    expect(said).toContain("- scenes[0].pov: is not a field here; the fields");
    expect(batches).toBe(0);
  });
});

describe("check", () => {
  test("lists contradictions and gaps, under the names deliberateGaps takes", async () => {
    const { said } = await run("check", {});
    expect(said).toContain("[drive-unopposed drive:leave-island]");
    await run("write", {
      deliberateGaps: [
        {
          gap: "drive-unopposed",
          ref: "drive:leave-island",
          reason: "She is alone in it.",
        },
      ],
    });
    expect((await run("check", {})).said).not.toContain(
      "- Nothing opposes the drive “Leave the island” yet.",
    );
  });

  test("for a record, says what may depend on it", async () => {
    const { said, result } = await run("check", { refs: ["event:storm"] });
    expect(said).toContain('What may depend on event:storm ("The storm")');
    expect(result).toMatchObject({
      data: {
        refs: ["event:storm"],
        suspects: expect.arrayContaining([
          expect.objectContaining({
            target: { kind: "record", ref: "count:oil" },
          }),
        ]),
      },
    });
  });
});

describe("pacing and supposed edits", () => {
  const backwards = {
    events: [{ ref: "event:storm", causes: ["event:tide"] }],
  };

  test("pacing says what turns in each scene, and nothing of gaps", async () => {
    const { said, result } = await run("check", { pacing: true });
    expect(result).toMatchObject({ ok: true, kind: "query" });
    expect(said).toStartWith("Pacing, from what is recorded.");
    expect(said).toContain("- scene:confession (“Confession”): 1 revealed");
    expect(said).not.toContain("[drive-unopposed");
    // Asked of a record as well, both are answered.
    const both = (await run("check", { pacing: true, refs: ["event:storm"] }))
      .said;
    expect(both).toContain("What may depend on event:storm");
    expect(both).toContain("What turns in each scene");
  });

  test("an edit is weighed as write takes it, and saves nothing", async () => {
    const before = await story();
    const { said, result, changes } = await run("check", {
      suppose: {
        ...backwards,
        scenes: [
          { ref: "scene:arrival", plants: [] },
          { ref: "scene:storm-night", plants: ["object:lamp"] },
        ],
      },
    });
    expect(result).toMatchObject({ ok: true, kind: "query" });
    expect(said).toStartWith("Supposed only: nothing was saved.");
    expect(said).toContain(
      'It would break:\n- "The storm" happens before "The spring tide"',
    );
    expect(said).toContain(
      '(plants): from scene:arrival ("Arrival") to scene:',
    );
    expect(changes).toEqual([]);
    expect(batches).toBe(0);
    expect(await story()).toEqual(before);
  });

  test("what would be removed is weighed too", async () => {
    await run("write", { events: [{ ref: "event:wreck", canon: true }] });
    const wrote = batches;
    const before = await story();
    const { said } = await run("check", {
      suppose: { remove: ["event:wreck"] },
    });
    expect(said).toContain("Fixed events (canon) it touches:");
    expect(batches).toBe(wrote);
    expect(await story()).toEqual(before);
  });

  test("a mistake in it is named where it stands", async () => {
    const { said, result } = await run("check", {
      suppose: { actors: [{ ref: "actor:mara", memberOf: 7 }] },
    });
    expect(result.ok).toBe(false);
    expect(said).toContain("suppose.actors[0].memberOf");
    const gone = await run("check", { suppose: { remove: ["actor:marra"] } });
    expect(gone.result.ok).toBe(false);
    expect(gone.said).toContain("suppose.remove[0]");
    expect(gone.said).toContain("actor:marra");
    expect(batches).toBe(0);
  });

  test("the world's rules are weighed where they can run, and named where they can't", async () => {
    await run("write", {
      rules: [
        {
          ref: "rule:tall",
          name: "Nobody is called Bo",
          code: `(world) => world.story.actors.filter((a) => a.name === "Bo").map((a) => ({ message: "Bo again", refs: ["actor:" + a.id] }))`,
        },
      ],
    });
    const suppose = {
      actors: [{ ref: "actor:bo", name: "Bo", kind: "person" }],
    };
    const rules = createWorldRules({ sandbox: rulesInPlace });
    const { said } = await run("check", { suppose }, { rules });
    expect(said).toContain("Bo again");
    // It is no run of the world: what the pages show stays as it was.
    expect(rules.state.get().status).toBe("idle");
    const bare = (await run("check", { suppose })).said;
    expect(bare).toContain("Nothing is known of what these rules would find:");
    expect(bare).toContain("rule:tall");
  });
});

describe("the world's rules", () => {
  /** Rules of this file alone run in this process. */
  const running = () => ({
    rules: createWorldRules({ sandbox: rulesInPlace }),
  });
  const seen = {
    ref: "rule:seen",
    name: "Somebody saw",
    code: `(world: RuleWorld): RuleFinding[] => [
  { message: "Mara is here", refs: ["actor:mara"] },
]`,
  };

  test("read rules says how to write one, with what there is", async () => {
    const empty = await run("read", { refs: ["rules"] });
    // Everything a rule can call, and what it has to give back.
    for (const word of [
      "(world: RuleWorld): RuleFinding[]",
      "{message: string, refs?",
      ...Object.keys(ruleWorldOf(await ruleWorldSnapshot(fixture))),
    ])
      expect(empty.said).toContain(word);
    expect(empty.said).toContain("This world has no rules yet.");
    await run("write", { rules: [seen] });
    expect((await run("read", { refs: ["rules"] })).said).toContain(
      'rule:seen ("Somebody saw")',
    );
    const { said } = await run("read", { refs: ["rule:seen"] });
    expect(said).toContain("Mara is here");
    expect((await run("search", { text: "somebody saw" })).said).toStartWith(
      "rule:seen",
    );
    expect((await run("remove", { refs: ["rules"] })).result.ok).toBe(false);
  });

  test("check runs what is on, and one that is off when it is asked for", async () => {
    const bare = (await run("check", {}, running())).said;
    expect(bare).not.toContain("rules");
    await run("write", {
      rules: [
        seen,
        { ref: "rule:bad", name: "Bad", code: "(world) => world.no()" },
        { ref: "rule:off", name: "Off", enabled: false, code: "() => []" },
      ],
    });
    const all = (await run("check", {}, running())).said;
    expect(all).toContain("- rule:seen: Mara is here [actor:mara]");
    expect(all).toContain('- rule:bad ("Bad") failed, so it checked nothing.');
    expect(all).not.toContain("rule:off");
    expect(
      (await run("check", { refs: ["actor:mara"] }, running())).said,
    ).toContain("- rule:seen: Mara is here");
    expect(
      (await run("check", { refs: ["actor:ivo"] }, running())).said,
    ).not.toContain("rule:seen");
    const off = (await run("check", { refs: ["rule:off"] }, running())).said;
    expect(off).toContain("Nothing breaks what was checked.");
    expect(off).not.toContain("rule:seen");
  });

  test("check in a script runs them on its copy, which is no run of the world", async () => {
    const { rules } = running();
    const { said } = await run(
      "run",
      {
        code: `await write({ rules: [${JSON.stringify(seen)}] });
for (const line of await check()) console.log(line);`,
      },
      { rules, scripts: scriptInPlace },
    );
    expect(said).toContain("- rule:seen: Mara is here [actor:mara]");
    expect(rules.state.get().status).toBe("idle");
    await run("check", {}, { rules });
    expect(rules.state.get()).toMatchObject({
      status: "ready",
      findings: [{ ruleId: "seen" }],
    });
  });

  test("without a sandbox check names them and runs none", async () => {
    await run("write", {
      rules: [{ ...seen, code: "() => { while (true) {} }" }],
    });
    for (const args of [{}, { refs: ["rule:seen"] }]) {
      // Where scripts can run is no place for a stored rule.
      const { said } = await run("check", args, { scripts: scriptInPlace });
      expect(said).toContain(
        '- rule:seen ("Somebody saw"): not executed outside browser sandbox',
      );
    }
  });
});

test("one linked write supports both kinds of ties, state, arcs and count subjects", async () => {
  const args = {
    actors: [
      {
        ref: "actor:ada",
        name: "Ada",
        kind: "person",
        memberOf: [{ group: "actor:guild", since: "event:pass" }],
      },
    ],
    relationships: [
      {
        ref: "relationship:teacher",
        from: "actor:mara",
        to: "actor:ada",
        kind: "Mentors",
        inverseKind: "mentored by",
        since: "event:pass",
      },
    ],
    entityStates: [
      {
        subject: "object:lamp",
        attribute: "held by",
        value: "actor:ada",
        event: "event:pass",
      },
    ],
    etudes: [{ ref: "etude:transfer", scope: "story", title: "Handover" }],
    etudeLinks: [{ etude: "etude:transfer", target: "scene:arrival" }],
    counts: [
      {
        ref: "count:rank",
        label: "Rank",
        about: ["actor:ada"],
        values: [{ at: "event:pass", value: 2 }],
      },
    ],
    events: [{ ref: "event:pass", label: "Pass the torch" }],
  };
  const failed = await run("write", {
    ...args,
    etudeLinks: [{ etude: "etude:transfer", target: "scene:missing" }],
  });
  expect(failed.result.ok).toBe(false);
  expect((await story()).actors.some((a) => a.id === "ada")).toBe(false);
  const saved = await run("write", args);
  expect(saved.result.ok).toBe(true);
  expect((await run("write", args)).changes).toEqual([]);
  const read = await run("read", {
    refs: ["actor:ada", "etude:transfer", "count:rank", "relationship:teacher"],
  });
  for (const text of [
    "memberOf: actor:guild",
    "mentored by",
    "heldBy",
    "scene:arrival",
    "about: actor:ada",
  ])
    expect(read.said).toContain(text);
  for (const [kind, text] of [
    ["relationship", "mentors"],
    ["relationship", "Mara Ada"],
    ["entity-state", "heldBy"],
    ["etude", "handover"],
    ["etude-link", "arrival"],
    ["count", "Ada"],
  ]) {
    const found = await run("search", { kind, text });
    expect(found.said).toContain(`${kind}:`);
  }
});

test("remove accepts world refs from search and moves a state without leaving the old event in effect", async () => {
  const old = "entity-state:actor/mara/status/event/storm";
  const refs = ["relationship:debt", "etude:watch", old];
  const all = (await run("search", {})).said;
  for (const ref of refs) expect(all).toContain(ref);
  const failed = await run("remove", {
    refs: [...refs, "entity-state:missing"],
  });
  expect(failed.result.ok).toBe(false);
  expect((await story()).entityStates).toEqual(fixture.entityStates);
  expect((await run("remove", { refs })).result).toMatchObject({
    ok: true,
    removed: refs,
  });
  expect(
    (
      await run("write", {
        entityStates: [
          {
            subject: "actor:mara",
            attribute: "status",
            value: "on watch",
            event: "event:wreck",
          },
        ],
      })
    ).result.ok,
  ).toBe(true);
  const saved = await story();
  expect(saved.relationships).toEqual([]);
  expect(saved.etudes).toEqual([]);
  expect(saved.etudeLinks).toEqual([]);
  expect(saved.entityStates).toMatchObject([
    {
      subject: { kind: "actor", id: "mara" },
      attribute: "status",
      value: "on watch",
      event: "wreck",
    },
  ]);
  const states = (await run("search", { kind: "entity-state" })).said;
  expect(states).not.toContain(old);
  expect(states).toContain("entity-state:actor/mara/status/event/wreck");
});

test("removing a single Etude link keeps its Etude", async () => {
  const ref = "etude-link:watch/actor/mara";
  expect((await run("remove", { refs: [ref] })).result).toMatchObject({
    ok: true,
    removed: [ref],
  });
  const saved = await story();
  expect(saved.etudeLinks).toEqual([]);
  expect(saved.etudes).toEqual(fixture.etudes);
});

describe("an article's first text, written with its record", () => {
  const blocksOf = async (id: string) =>
    (await storage.documents.load(id))._unsafeUnwrap().content;
  const paragraph = (id: string, text: string) => ({
    type: "p",
    id,
    children: [{ text }],
  });

  test("is saved with a new record, in one write", async () => {
    const { result, said } = await run("write", {
      actors: [
        {
          ref: "actor:nell",
          name: "Nell",
          kind: "person",
          body: "Nell makes barrels.\n\nShe is *never* late.",
        },
      ],
    });
    expect(result).toMatchObject({ ok: true, created: ["actor:nell"] });
    expect(said).not.toContain("notes of");
    expect(batches).toBe(1);
    const nell = (await story()).actors.find(({ id }) => id === "nell");
    expect(nell).toMatchObject({
      documentId: "doc:article:actor:nell",
      notes: "",
    });
    expect(await blocksOf("doc:article:actor:nell")).toEqual([
      paragraph("blk-doc_3a_article_3a_actor_3a_nell-0", "Nell makes barrels."),
      {
        type: "p",
        id: "blk-doc_3a_article_3a_actor_3a_nell-1",
        children: [
          { text: "She is " },
          { text: "never", italic: true },
          { text: " late." },
        ],
      },
    ]);
  });

  test("starts with the notes, which it says are no longer notes", async () => {
    await run("write", {
      objects: [{ ref: "object:bell", name: "Bell", notes: "It cracked." }],
    });
    const { said } = await run("write", {
      objects: [{ ref: "object:bell", body: "It rings flat." }],
    });
    expect(said).toContain("Changed object:bell (body)");
    expect(said).toContain("The notes of object:bell are the first paragraphs");
    const bell = (await story()).objects.find(({ id }) => id === "bell");
    expect(bell?.notes).toBe("");
    expect(await blocksOf(bell?.documentId ?? "")).toEqual([
      paragraph("blk-doc_3a_article_3a_object_3a_bell-0", "It cracked."),
      paragraph("blk-doc_3a_article_3a_object_3a_bell-1", "It rings flat."),
    ]);
  });

  test("is refused where there is prose, and saves nothing", async () => {
    const mara = { kind: "actor", id: "mara" } as const;
    (
      await addArticleDocument(storage, mara, {
        id: "hers",
        title: "Mara",
        content: [paragraph("one", "Hers.")],
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    batches = 0;
    const { said, result } = await run("write", {
      actors: [{ ref: "actor:mara", summary: "New.", body: "Mine." }],
    });
    expect(result.ok).toBe(false);
    expect(said).toContain(
      "actors[0].body: actor:mara already has prose. Read it, and change it with editProse.",
    );
    expect(batches).toBe(0);
    expect(await blocksOf("hers")).toEqual([paragraph("one", "Hers.")]);
  });

  test("never writes over a text the article let go of", async () => {
    const entity = { kind: "entity", id: "quay" } as const;
    const write = (body: string) =>
      run("write", {
        entities: [{ ref: "entity:quay", name: "Quay", kind: "place", body }],
      });
    await write("First.");
    (
      await executeStoryCommand(storage, {
        type: "setArticleDocument",
        ref: entity,
        documentId: null,
      })
    )._unsafeUnwrap();
    await write("Second.");
    const quay = (await story()).entities.find(({ id }) => id === "quay");
    expect(quay?.documentId).toBe("doc:article:2:entity:quay");
    expect(JSON.stringify(await blocksOf("doc:article:entity:quay"))).toContain(
      "First.",
    );
    expect(
      JSON.stringify(await blocksOf("doc:article:2:entity:quay")),
    ).toContain("Second.");
  });
});
