/**
 * What two devices wrote apart, combined on real storage through `syncWorld`
 * and the real Worker (`worker/testing.ts`). The random runs of
 * `stored-trial.ts` have what follows after these.
 */
import { describe, expect, test } from "bun:test";
import { okAsync, type ResultAsync } from "neverthrow";
import { clearOldHistory } from "../../app/old-history";
import { PROVENANCE } from "../../generate/provenance";
import { stateOf } from "../../storage/change-log";
import { recordedAs } from "../../storage/origin";
import { TRIAL_STORAGES } from "../../storage/trial-storage";
import type {
  JsonValue,
  StorageAdapter,
  StoredTalkRecord,
} from "../../storage/types";
import { articleNotes, notesDocument } from "../../story/article-text";
import type { StoryCommand } from "../../story/commands";
import {
  addArticleDocument,
  executeStoryCommand,
  freeArticleDocumentId,
  loadStory,
} from "../../story/store";
import { readTopic } from "../../talk/records";
import { resolveEventHierarchy } from "../../time/hierarchy";
import { undoChange } from "../../undo/undo";
import { restoreWorld } from "../../undo/world";
import { inProcessWorker, sqliteD1 } from "../../worker/testing";
import { createStorageConnection } from "../../workspace/connection";
import { openDocumentSession } from "../../workspace/document-session";
import { fetchLog, listWorlds, openWorld, syncWorld, turnOn } from "../client";
import { listConflicts, settleConflict } from "../conflicts";
import { createFetchTransport } from "../transport";
import { readConflict } from "./conflicts";
import { combinedProblem } from "./loads";
import { writesBetween } from "./stored-trial";
import {
  baseWorld,
  branch,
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
  /** Syncs, but its push never arrives, or the answer to it doesn't. */
  async loses(when: "before" | "after") {
    this.fault = (operation) => (operation === "push" ? when : null);
    expect((await syncWorld(this)).isErr()).toBe(true);
    this.fault = () => null;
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
  return { a, b, db, join, agree };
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
const withoutPassages = passages("passage-branches:d1", (data) => {
  data.branches = [];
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
    test("of a deletion already synced leaves what another device made of the record", async () => {
      const { a, b, agree } = await setUp(open);
      const deletion = await a.save(withoutDocument);
      await a.sync();
      await b.save(both(block("b1", "B"), title("title")));
      await b.sync();
      await a.undo(deletion);
      await a.sync();
      // The undo says that the document is there, and nothing of its text.
      has(await a.says(), "B", "title", "b2");
      expect(await a.listed()).toEqual([]);
      await agree(a, b);
    });
  });

  describe("a deletion takes the record, and no text another device keeps it with", () => {
    const D1 = "documents/d1";
    const B1 = "documents/d1 block:b1";
    const dismiss = async (device: Device, unit: string) => {
      const found = (await device.conflicts()).find((one) => one.unit === unit);
      if (!found) throw new Error(`no conflict about ${unit}`);
      const settled = await value(settleConflict(device.storage, found, null));
      expect(settled.outcome).toBe("undone");
    };

    test("typed and deleted here, edited there: the typed text is listed, whoever combines", async () => {
      for (const deleterFirst of [true, false]) {
        const { a, b, agree } = await setUp(open);
        await a.save(both(block("b1", "typed"), block("b2", "alone")));
        const deletion = await a.save(withoutDocument);
        await b.save(block("b1", "B"));
        for (const device of deleterFirst ? [a, b] : [b, a])
          await device.sync();
        await agree(a, b);
        has(await a.says(), "B", "alone");
        expect(await a.listed()).toEqual([
          [D1, "gone"],
          [B1, "typed"],
        ]);
        await a.undo(deletion);
        await agree(a, b);
        // The document is there already, and "B" wasn't the deletion's to undo.
        has(await a.says(), "B", "alone");
        expect(await a.listed()).toContainEqual([B1, "typed"]);
      }
    });
    test("typed, deleted, and the deletion undone while another wrote there", async () => {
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
      expect(await a.listed()).toEqual([[B1, "typed"]]);
    });
    test("undone after the other device had only listed the text", async () => {
      const { a, b, agree } = await setUp(open);
      await a.save(block("b1", "A"));
      await a.sync();
      await b.save(block("b1", "B"));
      await b.loses("before");
      expect(await b.listed()).toEqual([[B1, "A"]]);
      const deletion = await a.save(withoutDocument);
      await a.sync();
      await b.sync();
      expect(await b.listed()).toEqual([
        [D1, "gone"],
        [B1, "A"],
      ]);
      await a.undo(deletion);
      await agree(a, b);
      has(await a.says(), "B");
      expect(await a.listed()).toEqual([[B1, "A"]]);
    });
    test("a text dismissed before the push lands stays dismissed", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await b.save(block("b1", "B"));
      await b.save(withoutDocument);
      await b.sync();
      await c.save(block("b1", "C"));
      await c.loses("before");
      expect(await c.listed()).toEqual([
        [D1, "gone"],
        [B1, "B"],
      ]);
      await dismiss(c, "block:b1");
      await a.save(title("title"));
      await a.sync();
      await c.sync();
      await agree(a, b, c);
      has(await a.says(), "C", "title");
      expect(await a.listed()).toEqual([[D1, "gone"]]);
    });
    test.each([
      "undone",
      "typed over with the old text",
    ])("a text %s before the deletion was heard of leaves the old one in place", async (how) => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await c.save(withoutDocument);
      await c.sync();
      const typed = await a.save(block("b1", "X"));
      if (how === "undone") await a.undo(typed);
      else await a.save(block("b1", "b1"));
      await a.sync();
      await b.save(title("title"));
      await b.sync();
      await agree(a, b, c);
      has(await a.says(), "b1", "title");
      hasNot(await a.says(), "X");
      expect(await a.listed()).toEqual([[D1, "gone"]]);
    });
    test("two devices typed and deleted, and a third keeps the document", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      for (const [device, text] of [
        [a, "A"],
        [b, "B"],
      ] as const) {
        await device.save(block("b1", text));
        await device.save(withoutDocument);
        await device.sync();
      }
      await c.save(title("title"));
      await c.sync();
      await agree(a, b, c);
      const everything = (await a.says()) + JSON.stringify(await a.listed());
      for (const text of ["A", "B"])
        expect(everything).toMatch(new RegExp(`‹${text}›|"${text}"`));
    });
    test("two devices made a document and deleted it again, and a third keeps it", async () => {
      const { a, b, join, agree } = await setUp(open, new Map());
      const c = await join();
      const made =
        (text: string): Edit =>
        (world, at) =>
          edited(world, "documents", "d1", at, () => ({
            ...recordOf(baseWorld().get("documents/d1") as Held),
            content: [paragraph("b1", t(text))],
            updatedAt: at,
          }));
      await b.save(made("B"));
      await b.sync();
      await c.sync();
      await b.save(without("documents", "d1"));
      await b.sync();
      await a.save(made("A"));
      await a.save(without("documents", "d1"));
      await a.sync();
      await c.save(title("title"));
      await agree(a, b, c);
      const everything = (await a.says()) + JSON.stringify(await a.listed());
      for (const text of ["A", "B"])
        expect(everything).toMatch(new RegExp(`‹${text}›|"${text}"`));
    });
    test("deleted where the text stood, and listed by another device", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await c.save(block("b1", "C"));
      for (const device of [c, a]) await device.sync();
      await b.save(block("b1", "B"));
      await a.save(withoutDocument);
      await b.sync();
      const deletion = await b.save(withoutDocument);
      await b.sync();
      await a.sync();
      await b.undo(deletion);
      await agree(a, b, c);
      has(await a.says(), "B");
      expect(await a.listed()).toEqual([[B1, "C"]]);
    });
    test("deleted because the text is listed, and dismissed because it stands there", async () => {
      const { a, b, agree } = await setUp(open);
      await a.save(block("b1", "A"));
      await a.sync();
      const edit = await b.save(block("b1", "B"));
      await b.sync();
      await b.undo(edit);
      await agree(a, b);
      has(await a.says(), "A");
      expect(await a.listed()).toEqual([[B1, "A"]]);
      await a.save(withoutDocument);
      await a.sync();
      await dismiss(b, "block:b1");
      await agree(a, b);
      // Nobody wrote over it: it is what the document said when it went.
      expect(await a.listed()).toEqual([]);
    });
    test("deleted by both, and brought back: what each had typed is there", async () => {
      const { a, b, agree } = await setUp(open);
      await b.save(block("b1", "B"));
      await b.sync();
      const edit = await a.save(block("b1", "A"));
      await a.sync();
      await a.undo(edit);
      await a.save(withoutDocument);
      await b.sync();
      await b.save(block("b1", "B2"));
      const deletion = await b.save(withoutDocument);
      await b.sync();
      await agree(a, b);
      expect(await a.listed()).toEqual([[B1, "B"]]);
      // "B2" is what the deleted document last said.
      await b.undo(deletion);
      await agree(a, b);
      has(await a.says(), "B2");
      expect(await a.listed()).toEqual([[B1, "B"]]);
    });
    test("a text dismissed after both deleted it doesn't come back", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await b.save(block("b1", "B"));
      await b.save(withoutDocument);
      await b.sync();
      // A keeps the document as B left it, and deletes it after all.
      await a.save(block("b2", "A"));
      await a.loses("before");
      await a.save(withoutDocument);
      const edit = await c.save(block("b1", "C"));
      await c.sync();
      // The edit was all that kept the document, so it goes with it.
      await c.undo(edit);
      expect((await c.world()).has("documents/d1")).toBe(false);
      await c.sync();
      await b.sync();
      expect(await b.listed()).toContainEqual([B1, "B"]);
      await dismiss(b, "block:b1");
      await a.sync();
      await agree(b, a, c);
      expect((await a.listed()).map(([at]) => at)).not.toContain(B1);
    });
    test("a text dismissed once its document was gone doesn't come back", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await b.save(block("b1", "B"));
      await b.sync();
      const edit = await c.save(block("b1", "C"));
      await c.sync();
      await c.undo(edit);
      await c.save(withoutDocument);
      await c.sync();
      expect(await c.listed()).toEqual([[B1, "B"]]);
      // A keeps the document, and "B" in it, until it deletes that too.
      await a.save(title("title"));
      await a.loses("before");
      has(await a.says(), "B", "title");
      await a.save(withoutDocument);
      await dismiss(c, "block:b1");
      await c.sync();
      await a.sync();
      await agree(a, b, c);
      expect((await a.listed()).map(([at]) => at)).not.toContain(B1);
    });
    test("a text dismissed once its document was gone is listed again when a third keeps it", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await b.save(block("b1", "B"));
      await b.save(withoutDocument);
      await b.sync();
      const edit = await c.save(block("b1", "C"));
      await c.sync();
      await c.undo(edit);
      expect(await c.listed()).toContainEqual([B1, "B"]);
      await dismiss(c, "block:b1");
      await c.sync();
      await a.save(block("b1", "A"));
      await a.sync();
      await agree(a, b, c);
      // C dismissed it because the document was gone, and now it isn't.
      has(await a.says(), "A");
      expect(await a.listed()).toContainEqual([B1, "B", "C"]);
    });
    test.each([
      "taken",
      "standing again",
    ])("a listed text that is %s before its document goes isn't dismissed", async (how) => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await a.save(block("b1", "A"));
      await a.sync();
      const edit = await b.save(block("b1", "B"));
      await b.loses("before");
      expect(await b.listed()).toEqual([[B1, "A"]]);
      if (how === "taken") {
        await a.save(withoutDocument);
        await a.sync();
        const [found] = await b.conflicts();
        if (!found?.texts[0]) throw new Error("nothing is listed");
        await value(settleConflict(b.storage, found, found.texts[0]));
      } else {
        await b.undo(edit);
        const deletion = await b.save(withoutDocument);
        await dismiss(b, "block:b1");
        await b.undo(deletion);
        await b.save(withoutDocument);
      }
      await b.sync();
      await c.save(block("b1", "C"));
      const gone = await c.save(withoutDocument);
      await agree(c, a, b);
      expect(await a.listed()).toContainEqual([B1, "A", "C"]);
      // Where it stood, it is what the deleted document last said.
      await c.undo(gone);
      await agree(c, a, b);
      has(await a.says(), "A");
    });
    test("a passage typed in and deleted here, edited there: undoing it leaves the edit", async () => {
      const { a, b, agree } = await setUp(open);
      await a.save(alternative("v2", "typed"));
      const deletion = await a.save(
        passages("passage-branches:d1", (data) => {
          data.branches = [];
        }),
      );
      await b.save(alternative("v2", "B"));
      await b.sync();
      await agree(a, b);
      await a.undo(deletion);
      await agree(a, b);
      has(await a.says(), "B");
      expect(await a.listed()).toContainEqual([
        "annotations/passage-branches:d1 version:r1/v2",
        "typed",
      ]);
    });
    test("an edit undone before a lost push says nothing after it", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await b.save(block("b1", "B"));
      await b.save(withoutDocument);
      await b.sync();
      const typed = await a.save(block("b2", "X"));
      await a.undo(typed);
      await a.loses("before");
      await c.save(block("b1", "C"));
      await c.sync();
      expect(await c.listed()).toContainEqual([B1, "B"]);
      await dismiss(c, "block:b1");
      await c.sync();
      await a.sync();
      await agree(a, b, c);
      has(await a.says(), "C", "b2");
      expect(await a.listed()).toEqual([[D1, "gone"]]);
    });
    test.each([
      ["b1", true],
      ["b1", false],
      ["b2", true],
      ["b2", false],
    ])("a text dismissed once its document was gone is listed when another keeps it for %s, before it hears of that or not (%p)", async (edited, keeperFirst) => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await a.save(block("b1", "A"));
      await a.sync();
      await c.save(block("b1", "C"));
      await c.loses("before");
      await c.save(withoutDocument);
      await dismiss(c, "block:b1");
      await b.save(block(edited, "B"));
      for (const device of keeperFirst ? [b, c] : [c, b]) await device.sync();
      await agree(a, b, c);
      has(await a.says(), "B");
      const at = (await a.listed()).find(([unit]) => unit === B1) ?? [];
      expect([...at]).toContain("A");
    });
    test("an edit undone and done again while its document went isn't new", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      const typed = await a.save(block("b2", "X"));
      await agree(a, b, c);
      await a.undo((await a.undo(typed)).change ?? "");
      await b.save(block("b1", "B"));
      await b.save(withoutDocument);
      await b.sync();
      await a.loses("before");
      await c.save(block("b1", "C"));
      await c.sync();
      await dismiss(c, "block:b1");
      await c.sync();
      await a.sync();
      await agree(a, b, c);
      expect(await a.listed()).toEqual([[D1, "gone"]]);
    });
    test("a text taken back into its old place is kept, dismissed elsewhere or not", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await b.save(block("b1", "B"));
      await b.sync();
      await a.save(block("b1", "A"));
      await a.loses("before");
      await c.save(block("b1", "C"));
      await c.sync();
      await b.sync();
      const [found] = await b.conflicts();
      if (!found?.texts[0]) throw new Error("nothing is listed");
      await value(settleConflict(b.storage, found, found.texts[0]));
      await b.sync();
      has(await b.says(), "B");
      await dismiss(a, "block:b1");
      await a.sync();
      await agree(a, b, c);
      has(await a.says(), "A");
      expect(await a.listed()).toContainEqual([B1, "B"]);
    });
    // C takes "A" and D deletes the document, apart, and the deletion lands
    // first. The one that dismisses "A" can only see that "A" is there in a
    // document made anew.
    for (const knows of ["nothing of it", "it is gone", "it deleted it"])
      test(`a text taken in a document deleted meanwhile is kept, where the one that dismissed it knew: ${knows}`, async () => {
        const { a, b, join, agree } = await setUp(open);
        const c = await join();
        const d = await join();
        await b.save(block("b1", "A"));
        await b.sync();
        await d.save(block("b1", "D"));
        await d.sync();
        for (const device of [a, b, c]) await device.sync();
        expect(await a.listed()).toEqual([[B1, "A"]]);

        const [found] = await c.conflicts();
        if (!found?.texts[0]) throw new Error("nothing is listed");
        await value(settleConflict(c.storage, found, found.texts[0]));
        if (knows === "it deleted it") {
          const deletion = await a.save(withoutDocument);
          await a.sync();
          await a.undo(deletion);
        } else {
          await d.save(withoutDocument);
          await d.sync();
          if (knows === "it is gone") {
            await a.save(title("title"));
            await a.loses("before");
          }
        }
        await dismiss(a, "block:b1");
        await b.save(block("b1", "B"));
        await c.sync();
        has(await c.says(), "A");
        await b.sync();
        await a.sync();
        await agree(a, b, c, d);
        const listed = (await a.listed()).filter(([at]) => at === B1).flat();
        expect(listed).toContain("A");
      });
    test("a text taken where it stood before is kept, dismissed elsewhere", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await a.save(block("b1", "A"));
      await a.sync();
      await b.save(block("b1", "B"));
      await b.loses("before");
      await c.save(block("b1", "C"));
      await c.loses("before");
      // On the server "A" gives way to "C" and stands there again after it, as
      // if C had only put it back.
      const [found] = await c.conflicts();
      if (!found?.texts[0]) throw new Error("nothing is listed");
      await value(settleConflict(c.storage, found, found.texts[0]));
      await c.sync();
      has(await c.says(), "A");
      await dismiss(b, "block:b1");
      await b.sync();
      await agree(a, b, c);
      has(await a.says(), "B");
      expect((await a.listed()).flat()).toContain("A");
    });
    test("a text undone with its document and done again is kept", async () => {
      const { a, b, agree } = await setUp(open);
      const typed = await b.save(block("b1", "B"));
      const deletion = await a.save(withoutDocument);
      await a.sync();
      await b.sync();
      await a.undo(deletion);
      const undone = await b.undo(typed);
      await b.sync();
      expect((await b.world()).has("documents/d1")).toBe(false);
      await a.loses("before");
      await b.undo(undone.change ?? "");
      await b.sync();
      await a.sync();
      await agree(a, b);
      const offered = (await a.conflicts()).map(({ texts }) => texts);
      expect((await a.says()) + JSON.stringify(offered)).toContain(t("B"));
    });
    test("a passage kept for an edit has the other's last texts in common", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      const V2 = "annotations/passage-branches:d1 version:r1/v2";
      await a.save(alternative("v1", "Y"));
      await b.save(alternative("v2", "X"));
      await b.save(withoutPassages);
      await b.sync();
      await a.loses("before");
      has(await a.says(), "Y", "X");
      await c.save(alternative("v2", "Z"));
      await c.sync();
      expect(await c.listed()).toContainEqual([V2, "X"]);
      await dismiss(c, "version:r1/v2");
      await c.sync();
      await a.sync();
      await agree(a, b, c);
      has(await a.says(), "Y", "Z");
      expect((await a.listed()).map(([unit]) => unit)).not.toContain(V2);
    });
    test("an alternative in use gives way to an edit though another passage went", async () => {
      const start = baseWorld();
      const two = passages("passage-branches:d1", (data) => {
        (data.branches as Json[]).push(
          branch(
            "r2",
            [reading("w1", "‹w1›", true), reading("w2", "‹w2›")],
            "w1",
          ),
        );
      })(start, 1);
      const { a, b, join, agree } = await setUp(open, two);
      const c = await join();
      const W2 = "version:r2/w2";
      const second = (change: (passage: Json) => void) =>
        passages("passage-branches:d1", (data) => {
          for (const one of data.branches as Json[])
            if (one.id === "r2") change(one);
        });
      await a.save(alternative("v1", "Y"));
      await a.save(
        second((passage) => {
          passage.activeVersionId = "w2";
        }),
      );
      await b.save(
        both(
          passages("passage-branches:d1", (data) => {
            data.branches = (data.branches as Json[]).slice(1);
          }),
          second((passage) => {
            passage.versions = (passage.versions as Json[]).slice(0, 1);
          }),
        ),
      );
      await b.sync();
      await a.loses("before");
      await c.save(
        second((passage) => {
          (passage.versions as Json[])[1] = reading("w2", t("Z"));
        }),
      );
      await c.sync();
      await a.sync();
      await agree(a, b, c);
      // A chose the alternative and never wrote in it.
      has(await a.says(), "Y", "Z");
      const listed = (await a.conflicts()).filter(({ unit }) => unit === W2);
      expect(listed.map(({ texts }) => texts.length)).toEqual([1]);
      expect(listed[0]?.texts[0]).toHaveProperty("gone");
    });
    test("an edit and a deletion both undone leave what another device said last", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await b.save(block("b1", "B"));
      await b.save(withoutDocument);
      await b.sync();
      const typed = await a.save(block("b1", "A"));
      const deletion = await a.save(withoutDocument);
      await a.undo(deletion);
      await a.undo(typed);
      await a.sync();
      await c.save(block("b1", "C"));
      await c.sync();
      await agree(a, b, c);
      has(await a.says(), "C");
      expect(await a.listed()).toContainEqual([B1, "B"]);
    });
    test("a deletion undone and then done again takes what was typed before it", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await b.save(block("b1", "B"));
      await b.save(withoutDocument);
      await b.sync();
      await a.save(block("b1", "A"));
      const deletion = await a.save(withoutDocument);
      expect((await a.undo(deletion)).outcome).toBe("undone");
      expect((await a.undo(`undo/1/${deletion}`)).outcome).toBe("undone");
      await a.sync();
      await c.save(block("b1", "C"));
      await c.sync();
      await agree(a, b, c);
      expect(await a.listed()).toContainEqual([B1, "A", "B"]);
    });
    test("an alternative deleted and put back: a text this device never saw is listed", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await c.save(alternative("v2", "C"));
      await c.sync();
      await b.sync();
      await b.save(versions((all) => all.filter(({ id }) => id !== "v2")));
      await b.sync();
      await a.save(alternative("v2", "A"));
      await a.loses("before");
      await c.sync();
      await c.save(versions((all) => [...all, reading("v2", t("C"))]));
      await c.sync();
      await a.sync();
      await agree(a, b, c);
      has(await a.says(), "A");
      // The deletion isn't listed any more: C has taken it back.
      expect(await a.listed()).toEqual([
        ["annotations/passage-branches:d1 version:r1/v2", "C"],
      ]);
    });
    test.each([
      ["where this device typed too: that text is listed", "v2"],
      ["where this device didn't: that text is in place", "v1"],
    ])("a passage put back, typed in and deleted again, %s", async (_, typed) => {
      const { a, b, agree } = await setUp(open);
      const remove = passages("passage-branches:d1", (data) => {
        data.branches = [];
      });
      const deletion = await b.save(remove);
      await b.sync();
      await a.save(alternative("v2", "A"));
      await a.loses("before");
      await b.undo(deletion);
      await b.save(alternative(typed, "B"));
      await b.save(remove);
      await b.sync();
      await a.sync();
      await agree(a, b);
      has(await a.says(), "A", ...(typed === "v1" ? ["B"] : []));
      expect(await a.listed()).toEqual([
        ["annotations/passage-branches:d1 branch:r1", "gone"],
        ...(typed === "v2"
          ? ([["annotations/passage-branches:d1 version:r1/v2", "B"]] as const)
          : []),
      ] as [string, ...string[]][]);
    });
    test("a passage deleted with what was typed in one of its alternatives", async () => {
      const { a, b, agree } = await setUp(open);
      await a.save(alternative("v2", "typed"));
      await a.save(
        passages("passage-branches:d1", (data) => {
          data.branches = [];
        }),
      );
      await a.sync();
      await b.save(alternative("v2", "B"));
      await b.sync();
      await agree(a, b);
      has(await a.says(), "B");
      expect(await a.listed()).toEqual([
        ["annotations/passage-branches:d1 branch:r1", "gone"],
        ["annotations/passage-branches:d1 version:r1/v2", "typed"],
      ]);
    });
    test("deleted by both, and then dismissed by one: dismissed", async () => {
      const { a, b, agree } = await setUp(open);
      await a.save(block("b1", "A"));
      await a.sync();
      const edit = await b.save(block("b1", "B"));
      await b.sync();
      await b.undo(edit);
      await agree(a, b);
      has(await a.says(), "A");
      expect(await a.listed()).toEqual([[B1, "A"]]);
      await a.save(withoutDocument);
      await dismiss(a, "block:b1");
      await a.sync();
      await b.save(withoutDocument);
      await agree(b, a);
      expect(await a.listed()).toEqual([]);
    });
    test("typed and deleted by both, where one dismissed another text", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      await b.save(block("b1", "B"));
      await b.sync();
      await a.save(block("b1", "A"));
      await a.sync();
      await a.save(withoutDocument);
      await dismiss(a, "block:b1");
      await a.sync();
      await c.save(block("b1", "C"));
      const deletion = await c.save(withoutDocument);
      await agree(c, a, b);
      expect(await a.listed()).toEqual([[B1, "C"]]);
      // "A" went with the document, and only "B" was dismissed.
      await c.undo(deletion);
      await agree(c, a, b);
      has(await a.says(), "A");
    });
    test("put back by both, typed in and deleted again by one", async () => {
      const { a, b, agree } = await setUp(open);
      const deletion = await a.save(withoutDocument);
      await agree(a, b);
      await a.undo(deletion);
      await a.save(block("b1", "A"));
      await a.save(withoutDocument);
      await a.sync();
      // B has only heard of the deletion, and brings the document back whole.
      await b.save((world, at) =>
        edited(world, "documents", "d1", at, () => ({
          ...recordOf(baseWorld().get("documents/d1") as Held),
          updatedAt: at,
        })),
      );
      await b.sync();
      await agree(a, b);
      // B wrote nothing in it, so what A typed there stands.
      has(await a.says(), "A");
    });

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

  test("paragraphs one device gave IDs, while the other wrote elsewhere", async () => {
    const bare = inContent((all) =>
      all
        .filter(({ type }) => type !== "ai_segment")
        .map(({ id: _, ...one }) => one),
    );
    const { a, b, agree } = await setUp(open, bare(baseWorld(), 1));
    const inOrder = (texts: readonly string[]): Edit =>
      inContent((all) =>
        all.map((_, i) => paragraph(`n${i}`, t(texts[i] ?? `b${i}`))),
      );
    await a.save(inOrder([]));
    await a.sync();
    await b.save(title("title"));
    await b.loses("before");
    await a.save(block("n0", "A"));
    await a.sync();
    await b.save(block("n1", "B"));
    await b.sync();
    await agree(a, b);
    has(await a.says(), "title", "A", "B");
    expect(await a.listed()).toEqual([]);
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
    test("a text taken here and dismissed there is kept when a third writes over it", async () => {
      for (const order of ["dismissed first", "written over first"]) {
        const { a, b, join, agree } = await setUp(open);
        const c = await join();
        await a.save(block("b1", "A"));
        await a.sync();
        await c.save(block("b1", "C"));
        await c.sync();
        await a.sync();
        const settle = async (device: Device, taken: boolean) => {
          const [conflict] = await device.conflicts();
          if (!conflict) throw new Error("no conflict");
          const text = (taken && conflict.texts[0]) || null;
          await value(settleConflict(device.storage, conflict, text));
        };
        await settle(a, true);
        await settle(c, false);
        await a.sync();
        await b.save(block("b1", "B"));
        for (const device of order === "dismissed first" ? [c, b] : [b, c])
          await device.sync();
        await agree(a, b, c);
        has(await a.says(), "B");
        expect(await a.listed()).toEqual([["documents/d1 block:b1", "A"]]);
      }
    });
    test("still says what was left in place once another device settled part of it", async () => {
      const { a, b, join, agree } = await setUp(open);
      const c = await join();
      for (const [device, text] of [
        [a, "A"],
        [c, "C"],
      ] as const) {
        await device.save(block("b1", text));
        if (device === a) {
          await a.sync();
          await b.save(block("b1", "B"));
          await b.loses("before");
        } else await c.sync();
      }
      await b.loses("before");
      expect(await b.listed()).toEqual([["documents/d1 block:b1", "A", "C"]]);
      await a.sync();
      const [conflict] = await a.conflicts();
      if (!conflict) throw new Error("no conflict");
      await value(settleConflict(a.storage, conflict, null));
      await a.sync();
      await b.sync();
      expect(await b.conflicts()).toMatchObject([
        {
          texts: [{ value: paragraph("b1", t("C")) }],
          kept: { value: paragraph("b1", t("B")) },
        },
      ]);
      await agree(a, b, c);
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

/** Decision 16 of mission worldcrafter-ezlm, and what it had to put right. */
describe.each([
  ["memory", TRIAL_STORAGES.memory.open],
  ["IndexedDB", TRIAL_STORAGES.IndexedDB.open],
] as const)("what was deleted keeps what it said, on %s", (_, open) => {
  const B1 = "documents/d1 block:b1";
  const WITHOUT_RECORD = without("annotations", "passage-branches:d1");
  const withoutB1 = inContent((all) => all.filter(({ id }) => id !== "b1"));
  /** Whether `text` is in place, or listed for `unit`. */
  const findable = async (device: Device, unit: string, text: string) =>
    (await device.says()).includes(t(text)) ||
    (await device.listed()).some(([at, ...texts]) =>
      at === unit ? texts.includes(text) : false,
    );

  test("nothing but sync ever sees a deleted record", async () => {
    const { a, b, db, agree } = await setUp(open);
    await a.save(both(block("b1", "typed"), alternative("v2", "chosen")));
    await a.save(withoutPassages);
    await a.save(withoutDocument);
    await a.sync();
    const fresh = await agree(a, b);
    for (const { storage } of [a, b, fresh]) {
      const seen = JSON.stringify([
        await value(storage.dump()),
        await value(storage.versions.state("main")),
        await value(storage.documents.list()),
        await value(storage.annotations.list()),
      ]);
      for (const text of ["typed", "chosen", "b2"])
        expect(seen.includes(t(text))).toBe(false);
      const kept = (await value(storage.sync.agreed())).find(
        ({ collection, record }) =>
          collection === "documents" && (record as { id?: string }).id === "d1",
      );
      expect(kept?.deleted).toBe(true);
      has(JSON.stringify(kept), "typed", "b2");
    }
    const rows = db.sqlite
      .query("SELECT body FROM records WHERE key = 'd1' AND deleted = 1")
      .all();
    has(JSON.stringify(rows), "typed", "b2");
  });

  // Finding 3-0mi6.5 of worldcrafter-tpzx.
  test.each([
    ["a paragraph", withoutB1],
    ["its document", withoutDocument],
  ])("typed in a paragraph and then deleted %s, which another edited and synced first: undoing the deletion keeps the edit", async (_, remove) => {
    const { a, b, agree } = await setUp(open);
    await a.save(block("b1", "A"));
    const deletion = await a.save(remove);
    await b.save(block("b1", "B"));
    await b.sync();
    await a.sync();
    await a.undo(deletion);
    await agree(a, b);
    for (const device of [a, b])
      for (const text of ["A", "B"])
        expect(await findable(device, B1, text)).toBe(true);
  });

  // Finding 3-0mi6.4 of worldcrafter-tpzx.
  test.each([
    "the one that redoes",
    "the other",
  ])("an edit undone before syncing and then done again leaves another's edit in place or listed, where %s syncs first", async (first) => {
    const { a, b, agree } = await setUp(open);
    const undone = await a.undo(await a.save(block("b1", "A")));
    await b.save(block("b1", "B"));
    for (const device of first === "the other" ? [b, a] : [a, b, a])
      await device.sync();
    has(await a.says(), "B");
    await a.undo(undone.change ?? "");
    await agree(a, b);
    for (const device of [a, b])
      expect(await findable(device, B1, "B")).toBe(true);
  });
  test("an edit undone, typed over and done again doesn't take out a text taken since", async () => {
    const { a, b, agree } = await setUp(open);
    const undone = await a.undo(await a.save(block("b1", "A")));
    await a.save(block("b1", "A2"));
    await b.save(block("b1", "B"));
    await b.sync();
    await a.sync();
    const [found] = await a.conflicts();
    if (!found?.texts[0]) throw new Error("nothing is listed");
    await value(settleConflict(a.storage, found, found.texts[0]));
    has(await a.says(), "B");
    await a.undo(undone.change ?? "");
    await agree(a, b);
    expect(await findable(a, B1, "B")).toBe(true);
  });

  // Finding 1-ihoq.3 of worldcrafter-zgie.
  test.each([
    ["taken", true],
    ["dismissed", false],
  ] as const)("a text %s is listed again once that is undone, and settled once it is redone", async (_, take) => {
    const { a, b, agree } = await setUp(open);
    await a.save(block("b1", "A"));
    await a.sync();
    await b.save(block("b1", "B"));
    await b.sync();
    const [found] = await b.conflicts();
    if (!found?.texts[0]) throw new Error("nothing is listed");
    const settled = await value(
      settleConflict(b.storage, found, take ? found.texts[0] : null),
    );
    // The other device hears of it first, so undoing it has to reach there.
    await agree(a, b);
    expect(await a.listed()).toEqual([]);
    const undone = await b.undo(settled.change ?? "");
    expect(await b.listed()).toEqual([[B1, "A"]]);
    await agree(a, b);
    expect(await a.listed()).toEqual([[B1, "A"]]);
    has(await a.says(), "B");
    await b.undo(undone.change ?? "");
    await agree(a, b);
    expect(await a.listed()).toEqual([]);
    has(await a.says(), take ? "A" : "B");
  });

  test("taking a text and typing on, then undoing the taking, lists it again and keeps the typing", async () => {
    const { a, b, agree } = await setUp(open);
    await a.save(block("b1", "A"));
    await a.sync();
    await b.save(block("b1", "B"));
    await b.sync();
    const [found] = await b.conflicts();
    if (!found?.texts[0]) throw new Error("nothing is listed");
    const { change } = await value(
      settleConflict(b.storage, found, found.texts[0]),
    );
    await b.save(block("b1", "A, and more"));
    await b.undo(change ?? "");
    has(await b.says(), "A, and more");
    expect(await b.listed()).toEqual([[B1, "A"]]);
    await agree(a, b);
  });

  // Finding 1-ihoq.1 of worldcrafter-zgie.
  const withoutX2 = beats((all) => all.filter(({ id }) => id !== "x2"));
  const withoutV2 = versions((all) => all.filter(({ id }) => id !== "v2"));
  const typeV2 = (text: string) => alternative("v2", text);
  const V2 = "annotations/passage-branches:d1 version:r1/v2";
  const X2 = "annotations/passage-beats:d1 beat:x2";
  const BOTH_DELETED: [string, (text: string) => Edit, Edit, string, Edit][] = [
    [
      "a paragraph",
      (text) => block("b1", text),
      withoutB1,
      B1,
      block("b1", "C"),
    ],
    ["a beat", (text) => beat("x2", text), withoutX2, X2, beat("x2", "C")],
    ["an alternative", typeV2, withoutV2, V2, typeV2("C")],
    ["a passage", typeV2, withoutPassages, V2, typeV2("C")],
  ];
  describe.each(
    BOTH_DELETED,
  )("%s that two devices typed in and deleted", (_, type, remove, unit, keep) => {
    const typedAndDeleted = async () => {
      const all = await setUp(open);
      const c = await all.join();
      const deletions: string[] = [];
      for (const [device, text] of [
        [all.a, "A"],
        [all.b, "B"],
      ] as const) {
        await device.save(type(text));
        deletions.push(await device.save(remove));
        await device.sync();
      }
      return { ...all, c, ofB: deletions[1] as string };
    };
    test("has both texts when one undoes its deletion", async () => {
      const { a, b, ofB, agree } = await typedAndDeleted();
      await b.undo(ofB);
      await agree(b, a);
      for (const device of [a, b])
        for (const text of ["A", "B"])
          expect(await findable(device, unit, text)).toBe(true);
    });
    test("has both texts when a third device keeps it", async () => {
      const { a, b, c, agree } = await typedAndDeleted();
      await c.save(keep);
      await agree(c, a, b);
      has(await a.says(), "C");
      for (const text of ["A", "B"])
        expect(await findable(a, unit, text)).toBe(true);
    });
  });
  test("an AI segment both changed and then accepted lists nothing: its frame holds no writing", async () => {
    const status = (to: string) =>
      inContent((all) =>
        all.map((one) => (one.id === "g1" ? { ...one, status: to } : one)),
      );
    const accept = inContent((all) =>
      all.flatMap((one) =>
        one.id === "g1" ? (one.children as Json[]) : [one],
      ),
    );
    const { a, b, agree } = await setUp(open);
    for (const [device, to] of [
      [a, "failed"],
      [b, "stopped"],
    ] as const) {
      await device.save(status(to));
      await device.save(accept);
      await device.sync();
    }
    await agree(a, b);
    has(await a.says(), "c1", "c2");
    expect(await a.listed()).toEqual([]);
  });
  test("a document both deleted, after one had typed in it and undone that, keeps the other's text for a third", async () => {
    const { a, b, join, agree } = await setUp(open);
    const c = await join();
    const typed = await a.save(block("b1", "A"));
    await b.save(block("b1", "B"));
    await b.sync();
    await a.loses("before");
    await a.undo(typed);
    has(await a.says(), "B");
    const [found] = await a.conflicts();
    if (!found) throw new Error("nothing is listed");
    await value(settleConflict(a.storage, found, null));
    await b.save(withoutDocument);
    await b.sync();
    await a.save(withoutDocument);
    await a.sync();
    await c.save(title("C"));
    await agree(c, a, b);
    has(await a.says(), "B", "C");
    hasNot(await a.says(), "A");
  });

  test.each([
    ["", false],
    [", also if its document was deleted after that", true],
  ])("a listed text dismissed because it stands there is listed again when another, relying on the list, writes over it%s", async (_, deleted) => {
    const { a, b, agree } = await setUp(open);
    await a.save(block("b1", "A"));
    await a.sync();
    const edit = await b.save(block("b1", "B"));
    await b.sync();
    // "A" stands again and is listed, and both devices see that.
    await b.undo(edit);
    await agree(a, b);
    has(await a.says(), "A");
    const [found] = await a.conflicts();
    if (!found) throw new Error("nothing is listed");
    await value(settleConflict(a.storage, found, null));
    if (deleted) await a.save(withoutDocument);
    await b.save(block("b1", "over it"));
    await b.sync();
    await agree(a, b);
    has(await a.says(), "over it");
    expect(await a.listed()).toContainEqual([B1, "A"]);
    expect(await a.listed()).toHaveLength(deleted ? 2 : 1);
  });

  // Finding 3-0mi6.6 of worldcrafter-tpzx.
  test.each([
    ["the passage", "its record", withoutPassages, WITHOUT_RECORD],
    ["its record", "the passage", WITHOUT_RECORD, withoutPassages],
    ["the passage", "the passage", withoutPassages, withoutPassages],
  ] as const)("a passage both deleted after typing in it, one %s and then the other %s, doesn't come back without what either typed", async (_, __, first, second) => {
    const { a, b, join, agree } = await setUp(open);
    const c = await join();
    await a.save(alternative("v2", "A"));
    await a.save(first);
    await a.sync();
    await b.save(alternative("v1", "B"));
    await b.save(second);
    await b.sync();
    await agree(a, b);
    if ((await a.says()).includes('"r1"')) has(await a.says(), "A", "B");
    // A third device that hadn't heard keeps the passage.
    await c.save(alternative("v1", "C"));
    await agree(c, a, b);
    has(await a.says(), "C", "A");
    expect(
      await findable(a, "annotations/passage-branches:d1 version:r1/v1", "B"),
    ).toBe(true);
  });

  test("a dismissed text stays in the record, marked, with the change it came from", async () => {
    const { a, b, agree } = await setUp(open);
    const written = await a.save(block("b1", "A"));
    await a.sync();
    await b.save(block("b1", "B"));
    await b.sync();
    const [found] = await b.conflicts();
    if (!found) throw new Error("nothing is listed");
    await value(settleConflict(b.storage, found, null));
    await agree(a, b);
    expect(await a.listed()).toEqual([]);
    const texts = [...(await a.world()).values()].flatMap(
      (held) => readConflict(held)?.texts ?? [],
    );
    expect(texts).toMatchObject([
      { ended: "dismissed", from: { change: written } },
    ]);
    // The same words from another change are another text.
    await a.save(block("b1", "A"));
    await a.sync();
    await b.save(block("b1", "B2"));
    await b.sync();
    await agree(a, b);
    expect(await a.listed()).toEqual([[B1, "A"]]);
  });
});

describe.each([
  ["memory", TRIAL_STORAGES.memory.open],
  ["IndexedDB", TRIAL_STORAGES.IndexedDB.open],
] as const)("events, eras and world state on %s", (_, open) => {
  const nest = (event: string, parentEventId: string | null) =>
    ({ type: "setEventParent", event, parentEventId }) as const;
  const add = (id: string) =>
    ({ type: "addEvent", id, label: id, summary: t(id) }) as const;
  /** Runs a command as the app does, and gives the change's ID. */
  const command = async (device: Device, one: StoryCommand) => {
    const id = `change-${++clock}`;
    await value(
      executeStoryCommand(
        recordedAs(device.storage, {
          who: "writer",
          label: "test",
          change: id,
        }),
        one,
      ),
    );
    return id;
  };
  const read = async (device: Device) => {
    const story = await value(loadStory(device.storage));
    const { parents, problems } = resolveEventHierarchy(story.timeline.events);
    return {
      story,
      parents: Object.fromEntries(parents),
      problems: problems.map((p) => p.kind === "event_cycle" && p.severed),
    };
  };
  /** Both have events a, b, c and p. */
  const begin = async () => {
    const all = await setUp(open);
    for (const id of ["a", "b", "c", "p"]) await command(all.a, add(id));
    await all.a.sync();
    await all.b.sync();
    return all;
  };

  test.each([
    ["a into b, then b into a", ["a", "b"], ["b", "a"]],
    ["b into a, then a into b", ["b", "a"], ["a", "b"]],
  ] as const)("a loop reads the same on both: %s", async (_, one, other) => {
    const { a, b, agree } = await begin();
    await command(a, nest(one[0], one[1]));
    await command(b, nest(other[0], other[1]));
    await a.sync();
    await b.sync();
    const fresh = await agree(a, b);
    for (const device of [a, b, fresh]) {
      expect(await read(device)).toMatchObject({
        parents: { a: "b" },
        problems: ["b"],
      });
      // Nobody's words are at stake, so nobody is asked about them.
      expect(await device.listed()).toEqual([]);
    }
    // The world still takes edits, and either device can settle it.
    await command(a, { type: "describeEvent", id: "a", summary: t("later") });
    await command(b, nest("b", null));
    await agree(a, b);
    expect(await read(a)).toMatchObject({ parents: { a: "b" }, problems: [] });
    has(await b.says(), "later");
  });

  test.each([
    ["the one cut", "b", { a: "b" }],
    ["the one that stood", "a", { b: "a" }],
  ] as const)("Undo of %s ends a loop on both", async (_, undone, left) => {
    const { a, b, agree } = await begin();
    const ofA = await command(a, nest("a", "b"));
    const ofB = await command(b, nest("b", "a"));
    await a.sync();
    await b.sync();
    await agree(a, b);
    const [device, change] = undone === "a" ? [a, ofA] : [b, ofB];
    expect(await device.undo(change)).toMatchObject({
      outcome: "undone",
      stayed: [],
    });
    await agree(a, b);
    for (const each of [a, b])
      expect(await read(each)).toMatchObject({ parents: left, problems: [] });
  });

  /** Both have event a, a scene, an Etude and two facts besides. */
  const spec = async () => {
    const all = await begin();
    for (const one of [
      { type: "addFact", id: "f1", text: t("one"), about: [] },
      { type: "addFact", id: "f2", text: t("two"), about: [] },
      { type: "addScene", id: "sc", title: t("scene"), summary: "" },
      ETUDE,
    ] satisfies StoryCommand[])
      await command(all.a, one);
    await all.a.sync();
    await all.b.sync();
    return all;
  };
  const ETUDE = {
    type: "setEtude",
    id: "rot",
    title: "Rot",
    summary: "",
    scope: "world",
  } as const;
  const fact = (id: string) => ({ kind: "fact", id }) as const;
  const held = async (device: Device) => {
    const { timeline, scenes, etudes } = (await read(device)).story;
    return {
      event: timeline.events.find(({ id }) => id === "a"),
      scene: scenes.find(({ id }) => id === "sc"),
      etude: etudes.find(({ id }) => id === "rot"),
    };
  };

  test("an event's tags, location and canon, a scene's reliesOn and a trajectory join what changed beside them", async () => {
    const { a, b, agree } = await spec();
    await command(a, { type: "setEventDetails", id: "a", tags: ["sea"] });
    await command(a, {
      type: "setSceneReliesOn",
      id: "sc",
      refs: [fact("f1")],
    });
    await command(a, { ...ETUDE, trajectory: t("falls") });
    await command(b, {
      type: "setEventDetails",
      id: "a",
      location: fact("f2"),
      canon: true,
    });
    await command(b, { type: "describeEvent", id: "a", summary: t("later") });
    await command(b, { type: "updateScene", id: "sc", summary: t("lands") });
    await command(b, { ...ETUDE, summary: t("slow") });
    const fresh = await agree(a, b);
    for (const device of [a, b, fresh]) {
      expect(await held(device)).toMatchObject({
        event: {
          tags: ["sea"],
          location: fact("f2"),
          canon: true,
          summary: t("later"),
        },
        scene: { reliesOn: [fact("f1")], summary: t("lands") },
        etude: { trajectory: t("falls"), summary: t("slow") },
      });
      expect(await device.listed()).toEqual([]);
    }
  });

  test("the same one of them changed on both keeps one and lists the other", async () => {
    const { a, b, agree } = await spec();
    for (const [device, tag, ref] of [
      [a, "sea", "f1"],
      [b, "land", "f2"],
    ] as const) {
      await command(device, { type: "setEventDetails", id: "a", tags: [tag] });
      await command(device, {
        type: "setEventDetails",
        id: "a",
        location: fact(ref),
      });
      await command(device, {
        type: "setSceneReliesOn",
        id: "sc",
        refs: [fact(ref)],
      });
      await command(device, { ...ETUDE, trajectory: t(tag) });
    }
    const fresh = await agree(a, b);
    const shown = await held(a);
    for (const device of [b, fresh]) expect(await held(device)).toEqual(shown);
    const listed = (await a.listed()).map(([unit]) => unit).sort();
    expect(listed).toEqual([
      "storyRecords/etude/rot data:trajectory",
      "storyRecords/event/a data:location",
      "storyRecords/event/a data:tags",
      "storyRecords/scene/sc data:reliesOn",
    ]);
  });

  test.each([
    ["removed first", true],
    ["filled first", false],
  ] as const)("an event removed while another goes in it, %s", async (_, first) => {
    const { a, b, agree } = await begin();
    const removed = await command(a, { type: "removeEvent", id: "p" });
    await command(b, nest("c", "p"));
    for (const device of first ? [a, b] : [b, a]) await device.sync();
    await agree(a, b);
    // Both read c as part of nothing, with no problem to settle.
    for (const device of [a, b])
      expect(await read(device)).toMatchObject({ parents: {}, problems: [] });
    // Undo brings the event back, and c is part of it again.
    await a.undo(removed);
    await agree(a, b);
    for (const device of [a, b]) {
      const { story, parents } = await read(device);
      expect(story.timeline.events.map(({ id }) => id)).toContain("p");
      expect(parents).toEqual({ c: "p" });
    }
  });

  test("a new name and a new parent of one event are both kept", async () => {
    const { a, b, agree } = await begin();
    await command(a, nest("a", "p"));
    await command(b, { type: "describeEvent", id: "a", label: "Renamed" });
    await a.sync();
    await b.sync();
    await agree(a, b);
    const { story } = await read(a);
    expect(story.timeline.events.find(({ id }) => id === "a")).toEqual({
      id: "a",
      label: "Renamed",
      summary: t("a"),
      parentEventId: "p",
    });
  });

  describe("notes both devices made a text of while apart", () => {
    const REF = { kind: "actor", id: "mara" } as const;
    const ID = "doc:article:actor:mara";
    const NOTES = "Mara keeps the light.\nShe counts the boats.";
    /** What the first edit of the notes does, as the page stores it. */
    const convert = async (
      { storage }: Device,
      edit: (paragraph: string, index: number) => string,
    ) => {
      const id = await value(freeArticleDocumentId(storage, REF));
      const notes = articleNotes(await value(loadStory(storage)), REF);
      const content = notesDocument(id, notes).map((block, index) => ({
        ...paragraph(block.id, edit(NOTES.split("\n")[index] ?? "", index)),
      })) as JsonValue;
      const at = ++clock;
      const change = `change-${at}`;
      await value(
        addArticleDocument(
          recordedAs(storage, { who: "writer", label: "addArticle", change }),
          REF,
          { id, title: "Mara", content, updatedAt: at },
          at,
          notes,
        ),
      );
      return change;
    };
    const beginNotes = async () => {
      const all = await setUp(open);
      await command(all.a, {
        type: "addActor",
        id: "mara",
        name: "Mara",
        kind: "person",
        notes: NOTES,
      });
      await all.a.sync();
      await all.b.sync();
      return all;
    };
    const textOf = async ({ storage }: Device) => {
      const story = await value(loadStory(storage));
      const documents = (await value(storage.documents.list())).filter(
        ({ id }) => id.startsWith("doc:article:"),
      );
      return {
        actor: story.actors.map(({ documentId, notes }) => ({
          documentId,
          notes,
        })),
        documents: documents.map(({ id, content }) => ({
          id,
          text: (content as Json[]).map((block) =>
            (block.children as { text: string }[])
              .map(({ text }) => text)
              .join(""),
          ),
        })),
      };
    };

    // Neither device's document was agreed on, so what a paragraph said before
    // isn't known: one text of it stands, and the other is listed.
    test.each([
      ["the same paragraph", 0, true],
      ["the same paragraph", 0, false],
      ["different paragraphs", 1, true],
      ["different paragraphs", 1, false],
    ])("one document, and no text lost, after edits of %s (%i), first device A: %s", async (_, at, firstA) => {
      const { a, b, agree } = await beginNotes();
      await convert(a, (text, i) => (i === 0 ? "‹A›" : text));
      await convert(b, (text, i) => (i === at ? "‹B›" : text));
      const [first, second] = firstA ? [a, b] : [b, a];
      await first.sync();
      await second.sync();
      const fresh = await agree(a, b);
      for (const device of [a, b, fresh]) {
        const { actor, documents } = await textOf(device);
        expect(actor).toEqual([{ documentId: ID, notes: "" }]);
        expect(documents.map(({ id }) => id)).toEqual([ID]);
        expect(documents[0]?.text).toHaveLength(2);
        const all = JSON.stringify([documents, await device.listed()]);
        for (const text of ["A", "B"]) expect(all).toContain(text);
      }
    });

    /** Types at the end of a paragraph in the article's own editor. */
    const type = async ({ storage }: Device, index: number, text: string) => {
      const session = await value(
        openDocumentSession(ID, {
          connection: createStorageConnection(storage, () => okAsync(storage)),
          readOnly: false,
          saveDelayMs: 60_000,
          retryDelayMs: 60_000,
          now: () => ++clock,
        }),
      );
      expect(session.status.get()).toEqual({ kind: "saved" });
      session.editor.tf.insertText(text, {
        at: session.editor.api.end([index]) as never,
      });
      expect(await session.flush()).toEqual({ kind: "saved" });
      expect(session.hasUnsavedChanges()).toBe(false);
      session.dispose();
    };

    test.each([
      [0, true],
      [0, false],
      [1, true],
      [1, false],
    ])("undoing a conversion others have written in since keeps their text on the article (paragraph %i, first device A: %s)", async (at, firstA) => {
      const { a, b, agree } = await beginNotes();
      const ofA = await convert(a, (text, i) => (i === 0 ? "‹A›" : text));
      await convert(b, (text, i) => (i === at ? "‹B›" : text));
      const [first, second] = firstA ? [a, b] : [b, a];
      await first.sync();
      await second.sync();
      await agree(a, b);
      await type(b, 1, " ‹later›");
      await agree(a, b);

      await a.undo(ofA);
      const fresh = await agree(a, b);
      for (const device of [a, b, fresh]) {
        const { actor, documents } = await textOf(device);
        expect(actor).toEqual([{ documentId: ID, notes: "" }]);
        expect(documents.map(({ id }) => id)).toEqual([ID]);
        expect(documents[0]?.text).toHaveLength(2);
        expect(documents[0]?.text[1]).toContain("‹later›");
        expect(JSON.stringify([documents, await device.listed()])).toContain(
          "B",
        );
      }

      // The next edit goes on in the same text.
      await type(a, 0, " ‹next›");
      const all = [a, b, await agree(a, b)];
      for (const device of all) {
        const { actor, documents } = await textOf(device);
        expect(actor).toEqual([{ documentId: ID, notes: "" }]);
        expect(documents.map(({ id }) => id)).toEqual([ID]);
        expect(documents[0]?.text[0]).toContain("‹next›");
        expect(documents[0]?.text[1]).toContain("‹later›");
      }
    });

    test("undoing right after both converted keeps what the other wrote", async () => {
      const { a, b, agree } = await beginNotes();
      const ofA = await convert(a, (text, i) => (i === 0 ? "‹A›" : text));
      await convert(b, (text, i) => (i === 1 ? "‹B›" : text));
      await a.sync();
      await b.sync();
      await agree(a, b);
      await a.undo(ofA);
      for (const device of [a, b, await agree(a, b)]) {
        const { actor, documents } = await textOf(device);
        expect(actor).toEqual([{ documentId: ID, notes: "" }]);
        expect(documents.map(({ id }) => id)).toEqual([ID]);
        expect(documents[0]?.text[1]).toBe("‹B›");
      }
    });

    test("undoing one nobody wrote in since gives every device its notes back", async () => {
      const { a, b, agree } = await beginNotes();
      const change = await convert(a, (text, i) => (i === 0 ? "‹A›" : text));
      await agree(a, b);
      await a.undo(change);
      for (const device of [a, b, await agree(a, b)])
        expect(await textOf(device)).toEqual({
          actor: [{ documentId: undefined, notes: NOTES }],
          documents: [],
        });
    });

    test("a converted text opens on the other device, takes typing and saves", async () => {
      const { a, b, agree } = await beginNotes();
      await convert(a, (text) => text);
      await agree(a, b);
      await type(b, 0, " Always.");
      for (const device of [a, b, await agree(a, b)])
        expect((await textOf(device)).documents).toEqual([
          {
            id: ID,
            text: ["Mara keeps the light. Always.", "She counts the boats."],
          },
        ]);
    });

    test("notes one device changed stay beside the text the other made", async () => {
      const { a, b, agree } = await beginNotes();
      await convert(a, (text) => `${text} Alone.`);
      await command(b, {
        type: "updateActor",
        id: "mara",
        notes: `${NOTES}\nShe limps.`,
      });
      await a.sync();
      await b.sync();
      const fresh = await agree(a, b);
      for (const device of [a, b, fresh]) {
        const { actor, documents } = await textOf(device);
        expect(actor[0]?.documentId).toBe(ID);
        expect(documents.map(({ id }) => id)).toEqual([ID]);
        expect(JSON.stringify([actor, await device.conflicts()])).toContain(
          "She limps.",
        );
      }
    });

    test("a second biography for one actor never collides with another actor whose ID ends in :2", async () => {
      const { a, b, agree } = await beginNotes();
      await convert(a, (text) => text);
      await command(a, {
        type: "setArticleDocument",
        ref: REF,
        documentId: null,
      });
      await command(a, {
        type: "updateActor",
        id: "mara",
        notes: "Mara's second biography.",
      });
      await command(a, {
        type: "addActor",
        id: "mara:2",
        name: "Mara Two",
        kind: "person",
        notes: "Other actor's biography.",
      });
      await agree(a, b);

      const convertRef = async (
        { storage }: Device,
        ref: { kind: "actor"; id: string },
        title: string,
      ) => {
        const id = await value(freeArticleDocumentId(storage, ref));
        const notes = articleNotes(await value(loadStory(storage)), ref);
        const content = notesDocument(id, notes) as unknown as JsonValue;
        const at = ++clock;
        await value(
          addArticleDocument(
            recordedAs(storage, {
              who: "writer",
              label: "addArticle",
              change: `change-${at}`,
            }),
            ref,
            { id, title, content, updatedAt: at },
            at,
            notes,
          ),
        );
      };

      await convertRef(a, REF, "Mara");
      await convertRef(b, { kind: "actor", id: "mara:2" }, "Mara Two");
      await a.sync();
      await b.sync();
      const fresh = await agree(a, b);

      for (const device of [a, b, fresh]) {
        const story = await value(loadStory(device.storage));
        const mara = story.actors.find(({ id }) => id === "mara");
        const maraTwo = story.actors.find(({ id }) => id === "mara:2");
        expect(mara?.documentId).toBe("doc:article:2:actor:mara");
        expect(mara?.notes).toBe("");
        expect(maraTwo?.documentId).toBe("doc:article:actor:mara:2");
        expect(maraTwo?.notes).toBe("");
        const { documents } = await textOf(device);
        const byId = new Map(documents.map(({ id, text }) => [id, text]));
        expect(byId.get(ID)).toEqual([
          "Mara keeps the light.",
          "She counts the boats.",
        ]);
        expect(byId.get("doc:article:2:actor:mara")).toEqual([
          "Mara's second biography.",
        ]);
        expect(byId.get("doc:article:actor:mara:2")).toEqual([
          "Other actor's biography.",
        ]);
        expect(await device.listed()).toEqual([]);
      }
    });
  });

  test.each([
    true,
    false,
  ])("world state pairs survive independent offline edits, first device A: %s", async (firstA) => {
    const { a, b, agree } = await begin();
    const from = { kind: "event", id: "a" } as const,
      to = { kind: "event", id: "b" } as const;
    const etude = {
      type: "setEtude",
      id: "t",
      scope: "world",
      title: "Rise",
      summary: "",
      until: "c",
      outcome: "resolved",
    } as const;
    const state = {
      type: "setEntityState",
      id: "s",
      subject: from,
      attribute: "status",
      value: "ready",
      note: "plan",
    } as const;
    const tie = {
      type: "setRelationship",
      id: "r",
      from,
      to,
      kind: "echoes",
      inverseKind: "echoed by",
      note: "",
    } as const;
    await command(a, etude);
    await command(a, state);
    await command(a, tie);
    await command(a, { type: "addCount", id: "n", label: "N", notes: "" });
    await a.sync();
    await b.sync();
    await command(a, { ...state, value: "over" });
    await command(b, { ...state, note: "tomorrow" });
    await command(a, { ...state, id: "second", event: "p" });
    await command(a, { ...etude, until: "p" });
    await command(b, { ...etude, outcome: "abandoned" });
    await command(a, { ...tie, kind: "precedes" });
    await command(b, { ...tie, inverseKind: "came before" });
    await command(a, { type: "setEtudeLink", etudeId: "t", target: from });
    await command(b, { type: "setEtudeLink", etudeId: "t", target: to });
    await command(a, { type: "updateCount", id: "n", about: [from] });
    await command(b, { type: "updateCount", id: "n", about: [to] });
    await agree(...(firstA ? [a, b] : [b, a]));
    const { story } = await read(a);
    expect(story.entityStates).toHaveLength(2);
    const kept = story.entityStates.find((s) => s.event === undefined);
    expect(kept).toMatchObject(
      kept?.value === "over"
        ? { value: "over", note: "plan" }
        : { value: "ready", note: "tomorrow" },
    );
    const end = story.etudes[0];
    expect(end).toMatchObject(
      end?.until === "p"
        ? { until: "p", outcome: "resolved" }
        : { until: "c", outcome: "abandoned" },
    );
    const pair = story.relationships[0];
    expect(pair).toMatchObject(
      pair?.kind === "precedes"
        ? { kind: "precedes", inverseKind: "echoed by" }
        : { kind: "echoes", inverseKind: "came before" },
    );
    expect(story.etudeLinks).toHaveLength(2);
    const about = story.counts.find((c) => c.id === "n")?.about;
    expect(about).toEqual(about?.[0]?.id === "a" ? [from] : [to]);
    await command(a, { type: "removeEtude", id: "t" });
    await command(b, {
      type: "setEtudeLink",
      etudeId: "t",
      target: { kind: "event", id: "p" },
    });
    await agree(...(firstA ? [a, b] : [b, a]));
    const orphan = (await read(b)).story;
    expect(orphan.etudes).toEqual([]);
    expect(orphan.etudeLinks).toEqual([
      { etudeId: "t", target: { kind: "event", id: "p" } },
    ]);
  });

  test("eras set on both are one device's, whole", async () => {
    const { a, b, agree } = await begin();
    const eras = (id: string, epoch: number): StoryCommand => ({
      type: "setEraConfig",
      eras: (["backward", "forward"] as const).map((direction) => ({
        id: `${id}-${direction}`,
        label: `${id}${direction}`,
        name: `${id} ${direction}`,
        direction,
        epoch,
      })),
    });
    await command(a, eras("x", 0));
    await command(b, eras("y", 100));
    await a.sync();
    await b.sync();
    await agree(a, b);
    const [ofA, ofB] = [await read(a), await read(b)];
    expect(ofA.story.eraConfig).toEqual(ofB.story.eraConfig);
    const kept = ofA.story.eraConfig?.eras ?? [];
    expect(kept).toHaveLength(2);
    expect(new Set(kept.map(({ epoch }) => epoch)).size).toBe(1);
    // The other list is there to choose instead.
    expect((await a.listed()).map(([at]) => at)).toEqual([
      "storyRecords/eraConfig data:eras",
    ]);
  });
});

describe("a write of sync's own that is cut off", () => {
  const { open, tear } = TRIAL_STORAGES.IndexedDB;
  const everything = async ({ storage }: Device) =>
    JSON.stringify([
      await value(storage.dump()),
      await value(storage.sync.state()),
      await value(storage.sync.agreed()),
      await value(storage.sync.revisions()),
      await value(storage.history.log()),
    ]);
  /** Syncs, and ends the first write after `operation` at its `nth` change. */
  const syncTorn = async (device: Device, operation: string, nth: number) => {
    let mend: (() => void) | undefined;
    device.fault = (asked) => {
      mend?.();
      mend = asked === operation ? tear?.(device.storage, nth) : undefined;
      return null;
    };
    const result = await syncWorld(device);
    mend?.();
    device.fault = () => null;
    return result.isErr();
  };

  test("while combining leaves everything as it was, wherever it stops", async () => {
    const { a, b, agree } = await setUp(open);
    await a.save(block("b2", "A"));
    await a.save(without("documents", "d1"));
    await a.save(field("summary", "A2"));
    await a.sync();
    await b.save(block("b1", "B"));
    await b.save(both(block("b2", "B2"), field("summary", "B3")));
    const before = await everything(b);
    let stopped = 0;
    while (await syncTorn(b, "pull", stopped + 1)) {
      stopped += 1;
      expect(await everything(b)).toBe(before);
    }
    // Records, the agreed state, and entries written anew.
    expect(stopped).toBeGreaterThan(20);
    await agree(a, b);
    has(await a.says(), "B", "B2", "B3");
    expect(await a.listed()).toEqual([
      ["documents/d1", "gone"],
      ["documents/d1 block:b2", "A"],
      ["storyRecords/scene/s1 data:summary", "A2"],
    ]);
  }, 60_000);
  test("after a push is made up for by the next sync, wherever it stops", async () => {
    const { a, b, agree } = await setUp(open);
    let stopped = 0;
    for (;;) {
      await b.save(block("b1", `B${stopped}`));
      if (!(await syncTorn(b, "push", stopped + 1))) break;
      stopped += 1;
      await b.sync();
    }
    expect(stopped).toBeGreaterThan(2);
    await agree(a, b);
    has(await a.says(), `B${stopped}`);
    expect(await a.listed()).toEqual([]);
  }, 60_000);
});
