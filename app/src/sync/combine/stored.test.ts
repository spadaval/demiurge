/**
 * What two devices wrote apart, combined on real storage through `syncWorld`
 * and the real Worker (`worker/testing.ts`). The random runs of
 * `stored-trial.ts` have what follows after these.
 */
import { describe, expect, test } from "bun:test";
import type { ResultAsync } from "neverthrow";
import { clearOldHistory } from "../../app/old-history";
import { PROVENANCE } from "../../generate/provenance";
import { stateOf } from "../../storage/change-log";
import { recordedAs } from "../../storage/origin";
import { TRIAL_STORAGES } from "../../storage/trial-storage";
import type { StorageAdapter, StoredTalkRecord } from "../../storage/types";
import { readTopic } from "../../talk/records";
import { undoChange } from "../../undo/undo";
import { restoreWorld } from "../../undo/world";
import { inProcessWorker, sqliteD1 } from "../../worker/testing";
import { fetchLog, listWorlds, openWorld, syncWorld, turnOn } from "../client";
import { listConflicts, settleConflict } from "../conflicts";
import { createFetchTransport } from "../transport";
import { readConflict } from "./conflicts";
import { combinedProblem } from "./loads";
import { writesBetween } from "./stored-trial";
import {
  baseWorld,
  edited,
  type Json,
  messageAt,
  nodeRecord,
  paragraph,
  pendingAt,
  reading,
} from "./trial-world";
import {
  changesBetween,
  type Held,
  nameOf,
  type RecordName,
  recordOf,
  replay,
  type World,
  worldOf,
} from "./world";

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}

type Fault = "before" | "after" | null;
let clock = 100;

class Device {
  /** Spoils a request, or does something first. */
  fault: (operation: string) => Fault | Promise<Fault> = () => null;
  readonly transport;

  constructor(
    readonly storage: StorageAdapter,
    worker: ReturnType<typeof inProcessWorker>,
  ) {
    this.transport = createFetchTransport({
      fetch: async (url, init) => {
        const spoiled = await this.fault(url.split("/").at(-1) ?? "");
        if (spoiled === "before") throw new TypeError("offline");
        const response = await worker.fetch(url, init);
        if (spoiled === "after") throw new TypeError("the answer was lost");
        return response;
      },
    });
  }

  sync() {
    return value(syncWorld(this));
  }
  async world(): Promise<World> {
    return worldOf(stateOf(await value(this.storage.dump())));
  }
  /** Writes what `change` makes of the world, and gives the change's ID. */
  async save(change: (world: World, at: number) => World): Promise<string> {
    const at = ++clock;
    const before = await this.world();
    const id = `change-${at}`;
    await value(
      recordedAs(this.storage, {
        who: "writer",
        label: "test",
        change: id,
      }).batch(writesBetween(before, change(before, at))),
    );
    return id;
  }
  undo(change: string) {
    return value(undoChange(this.storage, change));
  }
  /** Everything the records say, without the conflicts. */
  async says(): Promise<string> {
    return JSON.stringify(
      [...(await this.world()).values()]
        .filter((held) => readConflict(held) === null)
        .map(recordOf),
    );
  }
  async conflicts() {
    return (await value(listConflicts(this.storage))).map(
      ({ conflict }) => conflict,
    );
  }
  /** Each open conflict: where, and the texts it lists. */
  async listed(): Promise<[string, ...string[]][]> {
    return (await this.conflicts()).map(({ collection, key, unit, texts }) => [
      `${collection}/${key}${unit === null ? "" : ` ${unit}`}`,
      ...texts.map((text) =>
        "gone" in text
          ? "gone"
          : (/‹(\w+)›/.exec(JSON.stringify(text.value))?.[1] ??
            JSON.stringify(text.value)),
      ),
    ]);
  }
}

async function setUp(open: () => Promise<StorageAdapter>, start = baseWorld()) {
  const db = sqliteD1();
  const worker = inProcessWorker(undefined, { db });
  let world = "";
  const join = async () => {
    const device = new Device(await open(), worker);
    await value(openWorld({ ...device, world }));
    await value(fetchLog(device));
    return device;
  };
  const a = new Device(await open(), worker);
  await value(a.storage.batch(writesBetween(new Map(), start)));
  await value(turnOn({ ...a, name: "World" }));
  world = (await value(listWorlds(a.transport)))[0]?.world ?? "";
  const b = await join();
  /** Syncs until all agree, and checks the log against the records. */
  const agree = async (...devices: Device[]) => {
    for (let round = 0; round < 2; round++)
      for (const device of devices) await device.sync();
    const fresh = await join();
    const final = await fresh.world();
    expect(combinedProblem(final, new Map(), new Map())).toBeNull();
    for (const device of [...devices, fresh]) {
      expect(changesBetween(final, await device.world())).toEqual([]);
      const history = device.storage.sync;
      let made: World = new Map();
      for (const revision of await value(history.revisions())) {
        const entries = await value(history.entries(revision));
        const { starts } = await value(history.details(entries));
        for (const entry of entries) {
          const begun = starts.find(({ seq }) => seq === entry.seq);
          made = begun ? worldOf(begun.state) : replay(made, [entry]);
        }
      }
      expect(changesBetween(final, made)).toEqual([]);
    }
    return fresh;
  };
  return { a, b, join, agree };
}

// ------------------------------------------------------------------ Edits

type Edit = (world: World, at: number) => World;
const t = (text: string) => `‹${text}›`;

const inContent =
  (change: (content: Json[]) => Json[]): Edit =>
  (world, at) =>
    edited(world, "documents", "d1", at, (record) => ({
      ...record,
      content: change(record.content as Json[]),
      updatedAt: at,
    }));
const block = (id: string, text: string): Edit =>
  inContent((content) => {
    const say = (one: Json): Json =>
      one.id === id
        ? paragraph(id, t(text))
        : one.type === "ai_segment"
          ? { ...one, children: (one.children as Json[]).map(say) }
          : one;
    return content.map(say);
  });
const title =
  (text: string): Edit =>
  (world, at) =>
    edited(world, "documents", "d1", at, (record) => ({
      ...record,
      title: t(text),
    }));
const story =
  (key: string, change: (data: Json) => void): Edit =>
  (world, at) =>
    edited(world, "storyRecords", key, at, (record) => {
      change(record.data as Json);
      return { ...record, updatedAt: at };
    });
const field = (name: string, text: string): Edit =>
  story("scene/s1", (data) => {
    data[name] = t(text);
  });
const order =
  (change: (ids: string[]) => string[]): Edit =>
  (world, at) =>
    edited(world, "storyRecords", "sceneOrder", at, (record) => ({
      ...record,
      data: change(record.data as string[]),
      updatedAt: at,
    }));
const passages =
  (key: string, change: (data: Json) => void): Edit =>
  (world, at) =>
    edited(world, "annotations", key, at, (record) => {
      change(record.data as Json);
      return { ...record, updatedAt: at };
    });
const beats = (change: (beats: Json[]) => Json[]): Edit =>
  passages("passage-beats:d1", (data) => {
    data.beats = change(data.beats as Json[]);
  });
const beat = (id: string, text: string): Edit =>
  beats((all) =>
    all.map((one) => (one.id === id ? { ...one, summary: t(text) } : one)),
  );
const versions = (change: (versions: Json[]) => Json[]): Edit =>
  passages("passage-branches:d1", (data) => {
    const [first] = data.branches as Json[];
    if (first) first.versions = change(first.versions as Json[]);
  });
const alternative = (id: string, text: string): Edit =>
  versions((all) =>
    all.map((one) =>
      one.id === id
        ? { ...one, blocks: [paragraph(`${id}-text`, t(text))] }
        : one,
    ),
  );
const node =
  (id: string, text: string): Edit =>
  (world, at) =>
    edited(world, "treeRecords", `tree1/node/${id}`, at, (record) => {
      (record.data as Json).text = t(text);
      return { ...record, updatedAt: at };
    });
const without =
  (collection: Held["collection"], key: string): Edit =>
  (world, at) =>
    edited(world, collection, key, at, () => undefined);
/** As the app deletes a document: with what is only about it. */
const withoutDocument: Edit = (world, at) =>
  [
    "documents/d1",
    "annotations/passage-beats:d1",
    "annotations/passage-branches:d1",
  ].reduce((next, name) => {
    const held = next.get(name as RecordName);
    return held ? without(held.collection, held.key)(next, at) : next;
  }, world);
const both =
  (...edits: Edit[]): Edit =>
  (world, at) =>
    edits.reduce((next, edit) => edit(next, at), world);

const has = (says: string, ...texts: string[]) => {
  for (const text of texts) expect(says.split(t(text))).toHaveLength(2);
};
const hasNot = (says: string, ...texts: string[]) => {
  for (const text of texts) expect(says).not.toContain(t(text));
};

// ------------------------------------------------------------------ Tests

describe.each([
  ["memory", TRIAL_STORAGES.memory.open],
  ["IndexedDB", TRIAL_STORAGES.IndexedDB.open],
] as const)("two devices that wrote apart, on %s", (_, open) => {
  /** A writes `first` and syncs; B, apart, writes `second` and then syncs. */
  async function apart(first: Edit, second: Edit) {
    const all = await setUp(open);
    const [ofA, ofB] = [await all.a.save(first), await all.b.save(second)];
    await all.a.sync();
    await all.b.sync();
    return { ...all, ofA, ofB };
  }

  /** What each kind of part is called, an edit of one, and of another. */
  const PARTS: [
    string,
    (text: string) => Edit,
    (text: string) => Edit,
    string,
  ][] = [
    [
      "a paragraph",
      (text) => block("b1", text),
      (text) => block("b2", text),
      "documents/d1 block:b1",
    ],
    [
      "a title",
      (text) => title(text),
      (text) => block("b1", text),
      "documents/d1 title",
    ],
    [
      "a story field",
      (text) => field("summary", text),
      (text) => field("title", text),
      "storyRecords/scene/s1 data:summary",
    ],
    [
      "a beat",
      (text) => beat("x1", text),
      (text) => beat("x2", text),
      "annotations/passage-beats:d1 beat:x1",
    ],
    [
      "an alternative",
      (text) => alternative("v1", text),
      (text) => alternative("v2", text),
      "annotations/passage-branches:d1 version:r1/v1",
    ],
    [
      "a tree node",
      (text) => node("n1", text),
      (text) => node("n2", text),
      "treeRecords/tree1/node/n1 data:text",
    ],
  ];
  describe.each(PARTS)("%s", (_, one, other, unit) => {
    test("changed in different parts: both stay", async () => {
      const { a, b, agree } = await apart(one("A"), other("B"));
      has(await b.says(), "A", "B");
      expect(await b.listed()).toEqual([]);
      await agree(a, b);
    });
    test("the same change: nothing to say", async () => {
      const { a, b, agree } = await apart(one("same"), one("same"));
      has(await b.says(), "same");
      expect(await b.listed()).toEqual([]);
      await agree(a, b);
    });
    test("the same part: the second device's stays and the other is listed", async () => {
      const { a, b, agree } = await apart(one("A"), one("B"));
      await agree(a, b);
      for (const device of [a, b]) {
        has(await device.says(), "B");
        hasNot(await device.says(), "A");
        expect(await device.listed()).toEqual([[unit, "A"]]);
      }
    });
  });

  const DELETED: [string, Edit, Edit, string][] = [
    [
      "a paragraph",
      inContent((all) => all.filter(({ id }) => id !== "b1")),
      block("b1", "kept"),
      "documents/d1 block:b1",
    ],
    ["a document", without("documents", "d1"), title("kept"), "documents/d1"],
    [
      "a scene",
      both(
        without("storyRecords", "scene/s1"),
        order((ids) => ids.filter((id) => id !== "s1")),
      ),
      field("summary", "kept"),
      "storyRecords/scene/s1",
    ],
    [
      "a beat",
      beats((all) => all.filter(({ id }) => id !== "x2")),
      beat("x2", "kept"),
      "annotations/passage-beats:d1 beat:x2",
    ],
    [
      "an alternative",
      versions((all) => all.filter(({ id }) => id !== "v2")),
      alternative("v2", "kept"),
      "annotations/passage-branches:d1 version:r1/v2",
    ],
    [
      "a tree node",
      without("treeRecords", "tree1/node/n2"),
      node("n2", "kept"),
      "treeRecords/tree1/node/n2",
    ],
  ];
  test.each(
    DELETED,
  )("%s deleted by one and edited by the other stays, and is listed, whoever syncs first", async (_, remove, edit, unit) => {
    for (const [first, second] of [
      [remove, edit],
      [edit, remove],
    ] as const) {
      const { a, b, agree } = await apart(first, second);
      await agree(a, b);
      has(await a.says(), "kept");
      expect(await a.listed()).toEqual([[unit, "gone"]]);
    }
  });

  const move = <T>(items: readonly T[], from: number, to: number) => {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
  };
  test("scene order: additions, removals and moves all apply", async () => {
    const { a, b, agree } = await apart(
      order((ids) => move(ids, 3, 0)),
      both(
        without("storyRecords", "scene/s2"),
        order((ids) => ids.filter((id) => id !== "s2")),
      ),
    );
    await agree(a, b);
    const held = (await a.world()).get("storyRecords/sceneOrder") as Held;
    expect(recordOf(held).data).toEqual(["s4", "s1", "s3"]);
    expect(await a.listed()).toEqual([]);
  });
  test("both moved one scene: the second device's place wins, unlisted", async () => {
    const { a, b, agree } = await apart(
      order((ids) => move(ids, 0, 1)),
      order((ids) => move(ids, 0, 3)),
    );
    await agree(a, b);
    const held = (await a.world()).get("storyRecords/sceneOrder") as Held;
    expect(recordOf(held).data).toEqual(["s2", "s3", "s4", "s1"]);
    expect(await a.listed()).toEqual([]);
  });
  test("paragraphs, beats, alternatives and tree nodes added by both all stay", async () => {
    const add = (who: string): Edit =>
      both(
        inContent((all) => [...all, paragraph(`p${who}`, t(`p${who}`))]),
        beats((all) => [
          ...all,
          { ...(all[0] as Json), id: `x${who}`, summary: t(`x${who}`) },
        ]),
        versions((all) => [...all, reading(`v${who}`, t(`v${who}`))]),
        (world, at) =>
          edited(world, "treeRecords", `tree1/node/t${who}`, at, () =>
            nodeRecord(`t${who}`, "n1", t(`t${who}`)),
          ),
      );
    const { a, b, agree } = await apart(add("A"), add("B"));
    await agree(a, b);
    for (const what of ["p", "x", "v", "t"])
      has(await a.says(), `${what}A`, `${what}B`);
    expect(await a.listed()).toEqual([]);
  });

  test.each([
    ["moved", inContent((all) => move(all, 0, 3)), "b1", []],
    [
      "accepted out of an AI segment",
      inContent((all) =>
        all.flatMap((one) =>
          one.type === "ai_segment" ? (one.children as Json[]) : [one],
        ),
      ),
      "c1",
      [],
    ],
    [
      "deleted",
      inContent((all) => all.filter(({ id }) => id !== "b1")),
      "b1",
      [["documents/d1 block:b1", "gone"]],
    ],
  ] as [
    string,
    Edit,
    string,
    [string, ...string[]][],
  ][])("a block %s by one while the other edited it is there exactly once", async (_, change, id, listed) => {
    for (const [first, second] of [
      [change, block(id, "edited")],
      [block(id, "edited"), change],
    ] as const) {
      const { a, b, agree } = await apart(first, second);
      await agree(a, b);
      const says = await a.says();
      has(says, "edited");
      const held = (await a.world()).get("documents/d1") as Held;
      const ids = JSON.stringify(recordOf(held).content).split(`"id":"${id}"`);
      expect(ids).toHaveLength(2);
      expect(await a.listed()).toEqual(listed);
    }
  });

  describe("undo after combining", () => {
    test("of the later of two clashing edits brings back the other's text", async () => {
      const { a, b, ofB, agree } = await apart(
        block("b1", "A"),
        block("b1", "B"),
      );
      expect((await b.undo(ofB)).outcome).toBe("undone");
      await agree(a, b);
      has(await a.says(), "A");
      hasNot(await a.says(), "B");
    });
    test("of an edit to a document deleted elsewhere removes it again", async () => {
      const { a, b, ofB, agree } = await apart(
        withoutDocument,
        block("b1", "B"),
      );
      has(await b.says(), "B");
      expect((await b.undo(ofB)).outcome).toBe("undone");
      expect((await b.world()).has("documents/d1")).toBe(false);
      expect(await b.listed()).toEqual([]);
      await agree(a, b);
    });
    test("made while still apart leaves the other's change alone", async () => {
      const { a, b, agree } = await setUp(open);
      await a.save(block("b1", "A"));
      await b.undo(await b.save(block("b1", "B")));
      await a.sync();
      await b.sync();
      await agree(a, b);
      has(await b.says(), "A");
      expect(await b.listed()).toEqual([]);
    });
    test("of a deletion already synced keeps the other device's edits in place", async () => {
      const { a, b, agree } = await setUp(open);
      const deletion = await a.save(withoutDocument);
      await a.sync();
      await b.save(both(block("b1", "B"), title("title")));
      await b.sync();
      await a.undo(deletion);
      await a.sync();
      has(await a.says(), "B", "title", "b2");
      // Whoever deleted it took that back, so there is nothing to settle.
      expect(await a.listed()).toEqual([]);
      await agree(a, b);
    });
    test("of a deletion lists a text the other device had never seen", async () => {
      const { a, b, agree } = await setUp(open);
      await a.save(both(block("b1", "typed"), block("b2", "alone")));
      const deletion = await a.save(withoutDocument);
      await a.sync();
      await b.save(block("b1", "B"));
      await a.undo(deletion);
      await b.sync();
      await a.sync();
      await agree(a, b);
      has(await a.says(), "B", "alone");
      expect(await a.listed()).toContainEqual([
        "documents/d1 block:b1",
        "typed",
      ]);
    });
  });

  describe("a sync another device gets ahead of", () => {
    test("the same paragraph edited before each try: only the newest is offered", async () => {
      const { a, b, agree } = await setUp(open);
      await b.save(block("b1", "B1"));
      let tries = 0;
      b.fault = async (operation) => {
        if (operation !== "push" || tries === 2) return null;
        // B has combined, and A gets there first; B is typing on.
        tries += 1;
        await a.save(block("b1", `A${tries}`));
        await a.sync();
        await b.save(block("b1", `B${tries + 1}`));
        return null;
      };
      await a.save(block("b1", "A0"));
      await a.sync();
      await b.sync();
      expect(tries).toBe(2);
      await agree(a, b);
      has(await a.says(), "B3");
      expect(await a.listed()).toEqual([["documents/d1 block:b1", "A2"]]);
    });
    test("what arrives next is about something else: the first conflict stays", async () => {
      const { a, b, agree } = await setUp(open);
      await a.save(block("b1", "A"));
      await a.sync();
      await b.save(block("b1", "B"));
      let tried = false;
      b.fault = async (operation) => {
        if (operation !== "push" || tried) return null;
        tried = true;
        await a.save(block("b3", "else"));
        await a.sync();
        return null;
      };
      await b.sync();
      await agree(a, b);
      has(await a.says(), "B", "else");
      expect(await a.listed()).toEqual([["documents/d1 block:b1", "A"]]);
    });
    test("an answer lost before another device pushes: nothing is applied twice", async () => {
      const { a, b, agree } = await setUp(open);
      await b.save(inContent((all) => [...all, paragraph("new", t("new"))]));
      b.fault = (operation) => (operation === "push" ? "after" : null);
      expect((await syncWorld(b)).isErr()).toBe(true);
      b.fault = () => null;
      await a.save(block("b1", "A"));
      await a.sync();
      await b.save(block("b2", "B"));
      await b.sync();
      await agree(a, b);
      has(await a.says(), "new", "A", "B");
      expect(await a.listed()).toEqual([]);
    });
  });

  describe("a conflict", () => {
    const clash = () => apart(block("b1", "A"), block("b1", "B"));

    test("says which device and change each text came from, on a new device too", async () => {
      const { a, b, ofA, ofB, agree } = await clash();
      const [first, second] = await Promise.all(
        [a, b].map(async ({ storage }) => value(storage.sync.place())),
      );
      const fresh = await agree(a, b);
      for (const device of [a, b, fresh])
        expect(await device.conflicts()).toMatchObject([
          {
            collection: "documents",
            key: "d1",
            unit: "block:b1",
            texts: [
              {
                value: paragraph("b1", t("A")),
                from: { device: first?.device, change: ofA },
              },
            ],
            kept: {
              value: paragraph("b1", t("B")),
              from: { device: second?.device, change: ofB },
            },
          },
        ]);
    });
    test("stays while the paragraph is edited, and ends everywhere once dismissed", async () => {
      const { a, b, agree } = await clash();
      await b.save(block("b1", "more"));
      await agree(a, b);
      expect(await a.listed()).toEqual([["documents/d1 block:b1", "A"]]);
      const [conflict] = await a.conflicts();
      if (!conflict) throw new Error("no conflict");
      expect(
        await value(settleConflict(a.storage, conflict, null)),
      ).toMatchObject({ outcome: "undone" });
      const fresh = await agree(a, b);
      for (const device of [a, b, fresh]) {
        expect(await device.listed()).toEqual([]);
        has(await device.says(), "more");
      }
    });
    test("taken on one device and dismissed on the other: taking wins, whoever syncs first", async () => {
      for (const taker of [0, 1]) {
        const { a, b, agree } = await clash();
        await agree(a, b);
        for (const [index, device] of [a, b].entries()) {
          const [conflict] = await device.conflicts();
          if (!conflict) throw new Error("no conflict");
          const text = index === taker ? (conflict.texts[0] ?? null) : null;
          await value(settleConflict(device.storage, conflict, text));
        }
        await agree(a, b);
        has(await a.says(), "A");
        expect(await a.listed()).toEqual([]);
      }
    });
    test("is left alone when the world goes back to an earlier moment", async () => {
      const { a, b, agree } = await clash();
      const { last } = await value(b.storage.sync.place());
      await b.save(title("later"));
      await value(restoreWorld(b.storage, { version: "main", seq: last }));
      hasNot(await b.says(), "later");
      expect(await b.listed()).toEqual([["documents/d1 block:b1", "A"]]);
      // Nor does going back to before it clashed take it away.
      await value(restoreWorld(b.storage, { version: "main", seq: 0 }));
      expect((await b.conflicts()).map(({ unit }) => unit)).toContain(
        "block:b1",
      );
      await agree(a, b);
    });
  });

  const reply =
    (text: string, waits: boolean): Edit =>
    (world, at) => {
      const message = messageAt(3, t(text));
      return edited(
        edited(world, "talkRecords", message.id, at, () => message),
        "talkRecords",
        "talk1/topic",
        at,
        (record) => ({
          ...record,
          data: {
            ...(record.data as Json),
            messages: 3,
            ...(waits ? { pending: pendingAt(3, 2) } : {}),
          },
          updatedAt: at,
        }),
      );
    };
  test.each([
    ["neither waits for an answer", false, false],
    ["the first still waits for one", true, false],
    ["the second still waits for one", false, true],
    ["both still wait for one", true, true],
  ])("both replied, and %s: every message once, in one order", async (_, first, second) => {
    const { a, b, agree } = await apart(reply("A", first), reply("B", second));
    await agree(a, b);
    const world = await a.world();
    const topic = readTopic(
      recordOf(
        world.get("talkRecords/talk1/topic") as Held,
      ) as unknown as StoredTalkRecord,
    )._unsafeUnwrap();
    expect(topic).toMatchObject({ messages: 4, session: null, answered: 0 });
    const said = [1, 2, 3, 4].map((index) => {
      const held = world.get(nameOf("talkRecords", messageAt(index, "").id));
      return (recordOf(held as Held).data as Json).body;
    });
    expect(said).toEqual(["‹m1›", "‹m2›", "‹A›", "‹B›"]);
    // Only the last message can wait for its answer, asked anew.
    expect(topic.pending?.run ?? null).toBe(second ? 1 : null);
    expect(topic.pending?.messageId ?? messageAt(4, "").id).toBe(
      messageAt(4, "").id,
    );
  });

  test("an earlier state restored here loses nothing another device writes", async () => {
    const { a, b, agree } = await setUp(open);
    const { last } = await value(a.storage.sync.place());
    await a.save(block("b1", "gone"));
    await a.save(block("b2", "too"));
    await a.sync();
    await b.sync();
    await value(restoreWorld(a.storage, { version: "main", seq: last }));
    await b.save(block("b3", "B"));
    await b.sync();
    await a.sync();
    await agree(a, b);
    has(await a.says(), "b1", "b2", "B");
    expect(await a.listed()).toEqual([]);
  });
  test("a world file put in place here loses nothing another device writes", async () => {
    // Only a world with no records takes a file.
    const { a, b, agree } = await setUp(open, new Map());
    const file = await setUp(open);
    await value(a.storage.restore(await value(file.a.storage.dump())));
    await b.save((world, at) =>
      edited(world, "documents", "mine", at, () => ({
        id: "mine",
        title: t("mine"),
        content: [paragraph("m", t("B"))],
        updatedAt: at,
      })),
    );
    await b.sync();
    await a.sync();
    await agree(a, b);
    has(await b.says(), "mine", "B", "b1", "e1");
    expect(await b.listed()).toEqual([]);
  });

  test("worlds that can't be read together stop the sync, and both stay as they were", async () => {
    const { a, b } = await setUp(open, new Map());
    // A world has one timeline. Each device made its own, under its own ID.
    const timeline =
      (id: string): Edit =>
      (world, at) =>
        edited(world, "storyRecords", id, at, () => ({
          ...recordOf(baseWorld().get("storyRecords/timeline") as Held),
          id,
          updatedAt: at,
        }));
    await a.save(timeline("timeline"));
    await b.save(timeline("timeline-b"));
    await a.sync();
    const keeps = async () =>
      JSON.stringify([
        await value(b.storage.dump()),
        await value(b.storage.sync.state()),
        await value(b.storage.sync.agreed()),
        await value(b.storage.history.log()),
      ]);
    const [before, there] = [await keeps(), await a.says()];
    const stopped = await syncWorld(b);
    expect(stopped._unsafeUnwrapErr()).toMatchObject({
      kind: "cannot_combine",
      clashed: [{ collection: "storyRecords", key: "timeline-b" }],
    });
    expect(await keeps()).toBe(before);
    await a.sync();
    expect(await a.says()).toBe(there);
  });

  test("a kind of record this build doesn't know is kept as it came", async () => {
    const { a, b, agree } = await setUp(open);
    const strange =
      (id: string, text: string): Edit =>
      (world, at) =>
        edited(world, "annotations", id, at, () => ({
          id,
          documentId: "d1",
          kind: "from_the_future",
          data: { deep: [{ text: t(text) }], version: 9 },
          updatedAt: at,
        }));
    await a.save(strange("f1", "future"));
    await b.save(block("b1", "B"));
    await a.sync();
    await b.sync();
    const [sent, kept] = await Promise.all(
      [a, b].map(async (device) =>
        (await device.world()).get("annotations/f1"),
      ),
    );
    expect(kept).toEqual(sent);
    await agree(a, b);
  });
  test("a story only a newer build can read stops the sync, and nothing is pushed", async () => {
    const { a, b } = await setUp(open);
    await a.save((world, at) =>
      edited(world, "storyRecords", "hologram/1", at, () => ({
        id: "hologram/1",
        kind: "hologram",
        data: {},
        updatedAt: at,
      })),
    );
    // What a newer build would have sent: this one sends no such story.
    expect((await syncWorld(a))._unsafeUnwrapErr()).toEqual({
      kind: "newer_app",
    });
    expect(await b.sync()).toEqual({ received: 0, sent: 0 });
  });

  test("the clean-up of replaced text made on both devices is held once", async () => {
    const old = {
      id: "w1",
      documentId: "d1",
      kind: PROVENANCE,
      data: {
        requestId: "r",
        replaces: { requestId: "q", content: [paragraph("p", t("replaced"))] },
      },
      updatedAt: 1,
    };
    const { a, b, agree } = await setUp(
      open,
      edited(baseWorld(), "annotations", "w1", 1, () => old),
    );
    for (const { storage } of [a, b]) await clearOldHistory(storage, "writer");
    for (const device of [a, b]) hasNot(await device.says(), "replaced");
    await a.sync();
    await b.sync();
    await agree(a, b);
    hasNot(await a.says(), "replaced");
    expect(await a.listed()).toEqual([]);
  });
});
