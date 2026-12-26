/**
 * Taking the whole world to a moment, and using a version as Main
 * (docs/rebuild/history.md, "Worldlines").
 */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { branchesAnnotationId } from "~/app/passages-model";
import {
  LOGGED_COLLECTIONS,
  splitRecord,
  type WorldState,
} from "~/storage/change-log";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { syncedKey } from "~/storage/internal";
import { createMemoryStorage } from "~/storage/memory";
import { recordedAs } from "~/storage/origin";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import type { StoryCommand } from "~/story/commands";
import { addSceneWithDocument, executeStoryCommand } from "~/story/store";
import {
  messageRecord,
  messageRecordId,
  type Topic,
  topicRecord,
} from "~/talk/records";
import { missingBlocks } from "./passages";
import { undoable } from "./plan";
import { undoChange } from "./undo";
import { gainedTalk, makeMain, restoreWorld } from "./world";

const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});

const indexed = async () =>
  (
    await openIndexedDbStorage({ name: "w", factory: new IDBFactory() })
  )._unsafeUnwrap();

async function world(storage: StorageAdapter) {
  const active = async () =>
    (await storage.versions.list())._unsafeUnwrap().active;
  const state = async (id?: string): Promise<WorldState> => {
    const found = (
      await storage.versions.state(id ?? (await active()))
    )._unsafeUnwrap();
    if (!found) throw new Error("no such version");
    return found;
  };
  const seq = async () => (await storage.sync.place())._unsafeUnwrap().last;
  return {
    storage,
    state,
    seq,
    write: async (id: string, ...content: JsonValue[]) =>
      (
        await storage.documents.save(
          { id, title: id, content, updatedAt: 1 },
          { who: "writer" },
        )
      )._unsafeUnwrap(),
    command: async (command: StoryCommand) =>
      executeStoryCommand(recordedAs(storage, { who: "writer" }), command),
    fork: async (id: string, at?: number) =>
      (
        await storage.versions.create({
          id,
          name: id,
          from: {
            version: await active(),
            ...(at === undefined ? {} : { seq: at }),
          },
        })
      )._unsafeUnwrap(),
    open: async (id: string) => {
      const { device, last, version } = (
        await storage.sync.place()
      )._unsafeUnwrap();
      (
        await storage.versions.open(id, { device, seq: last, version })
      )._unsafeUnwrap();
    },
    undo: async (change: string | null) =>
      (await undoChange(storage, change as string))._unsafeUnwrap(),
  };
}

/** What the writer has, whenever each record was saved. */
function said(state: WorldState) {
  const found: Record<string, unknown> = {};
  for (const collection of LOGGED_COLLECTIONS) {
    for (const record of state[collection]) {
      const key = syncedKey(collection, record);
      if (!undoable(collection, key)) continue;
      found[`${collection}/${key}`] = Object.fromEntries(
        [...splitRecord(collection, record)].filter(
          ([part]) => part !== "data:updatedAt",
        ),
      );
    }
  }
  return found;
}

/** Small and seeded, so that a failure can be run again. */
function random(seed: number) {
  let state = seed;
  return (n: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}

const branches = (
  id: string,
  shown: string,
  versions: Record<string, JsonValue[]>,
) => ({
  id: branchesAnnotationId(id),
  documentId: id,
  kind: "passage_branches",
  data: {
    version: 1,
    branches: [
      {
        id: "x",
        kind: "blocks",
        scope: {
          kind: "blocks",
          blockIds: (versions[shown] ?? []).map(
            (block) => (block as { id: string }).id,
          ),
        },
        originalVersionId: Object.keys(versions)[0] as string,
        activeVersionId: shown,
        versions: Object.entries(versions).map(([version, blocks]) => ({
          id: version,
          label: version,
          isOriginal: false,
          blocks,
          source: { kind: "rewrite" },
          createdAt: 1,
          updatedAt: 1,
        })),
        createdAt: 1,
        updatedAt: 1,
      },
    ],
  } as unknown as JsonValue,
  updatedAt: 1,
});

/** No passage names a block that isn't in its document. */
function expectWhole(state: WorldState) {
  for (const { id, documentId, ...rest } of state.annotations) {
    if (id !== branchesAnnotationId(documentId)) continue;
    const document = state.documents.find((d) => d.id === documentId);
    expect(
      missingBlocks(
        splitRecord("annotations", { id, documentId, ...rest }),
        splitRecord("documents", document),
      ).size,
    ).toBe(0);
  }
}

test("any moment of a long history can be gone back to, and undoing that gives everything back", async () => {
  for (const seed of [1, 2, 3, 4]) {
    const r = random(seed);
    const it = await world(await indexed());
    const { storage } = it;
    const moments: { seq: number; state: WorldState }[] = [];
    // A world's first command also writes the records every story has.
    await it.command({ type: "addFact", id: "f", text: "First", about: [] });
    const ids = [0, 1, 2, 3];
    for (let step = 0; step < 60; step++) {
      const n = r(4);
      const scene = `s${n}`;
      const roll = r(12);
      if (roll < 2)
        await addSceneWithDocument(recordedAs(storage, { who: "writer" }), {
          id: `d${step}`,
          title: `Scene ${step}`,
          content: [p(`b${step}`, "Begins")],
          updatedAt: step,
        });
      else if (roll < 5) {
        const documents = (await it.state()).documents;
        const document = documents[r(Math.max(1, documents.length))];
        if (document)
          await it.write(
            document.id,
            ...(document.content as JsonValue[]).slice(r(2)),
            p(`n${step}`, `Words ${step}`),
          );
      } else if (roll < 6)
        await it.command({
          type: "addActor",
          actor: { id: `a${n}`, name: `Actor ${n}` },
        } as unknown as StoryCommand);
      else if (roll < 7)
        await it.command({
          type: "addFact",
          id: `f${step}`,
          text: `Fact ${step}`,
          about: ids.flatMap((i) =>
            r(2) ? [{ kind: "actor", id: `a${i}` }] : [],
          ),
        } as StoryCommand);
      else if (roll < 8) await it.command({ type: "removeActor", id: `a${n}` });
      else {
        const { storyRecords } = await it.state();
        const scenes = storyRecords.filter(({ kind }) => kind === "scene");
        const { id } = (scenes[r(Math.max(1, scenes.length))]?.data ?? {
          id: scene,
        }) as { id: string };
        await it.command(
          roll < 9
            ? { type: "removeScene", id }
            : roll < 10
              ? { type: "restoreScene", id }
              : { type: "updateScene", id, summary: `Summary ${step}` },
        );
      }
      moments.push({ seq: await it.seq(), state: await it.state() });
    }
    for (let i = 0; i < 12; i++) {
      const { seq, state } = moments[r(moments.length)] as (typeof moments)[0];
      const before = await it.state();
      const done = (
        await restoreWorld(storage, { version: "main", seq })
      )._unsafeUnwrap();
      const restored = await it.state();
      expect(said(restored)).toEqual(said(state));
      if (done.outcome === "already") continue;
      const undone = await it.undo(done.change);
      expect(undone.stayed).toEqual([]);
      expect(said(await it.state())).toEqual(said(before));
      await it.undo(undone.change);
      expect(said(await it.state())).toEqual(said(state));
      expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(
        await it.state(),
      );
    }
  }
});

describe.each([
  ["memory", async () => createMemoryStorage()],
  ["IndexedDB", indexed],
] as const)("going back in %s", (_, open) => {
  test("is one change, keeps later work when undone, and leaves conversations", async () => {
    const it = await world(await open());
    await it.write("d", p("a", "One"), p("b", "Two"));
    const seq = await it.seq();
    await it.write("d", p("a", "Later"), p("b", "Two"));
    await it.write("e", p("c", "New page"));
    const topic = topicRecord(topicOf("t", 1));
    (await it.storage.talkRecords.save(topic))._unsafeUnwrap();
    const from = await it.seq();
    const done = (
      await restoreWorld(it.storage, { version: "main", seq })
    )._unsafeUnwrap();
    expect(done.written.closed).toEqual(["e"]);
    const [entry, ...rest] = (
      await it.storage.history.log({ after: from })
    )._unsafeUnwrap();
    expect(rest).toEqual([]);
    expect(entry?.change).toBe(done.change as string);
    const { documents, talkRecords } = await it.state();
    expect(documents.map(({ content }) => content)).toEqual([
      [p("a", "One"), p("b", "Two")],
    ]);
    expect(talkRecords).toEqual([topic]);
    await it.write("d", p("a", "One"), p("b", "Written since"));
    await it.undo(done.change);
    expect((await it.state()).documents.map(({ content }) => content)).toEqual([
      [p("a", "Later"), p("b", "Written since")],
      [p("c", "New page")],
    ]);
  });

  test("keeps alternatives made since, and none names text that isn't there", async () => {
    const it = await world(await open());
    const [one, two] = [[p("a", "One")], [p("z", "Another")]];
    await it.write("d", ...one);
    const seq = await it.seq();
    await it.write("d", ...two);
    (
      await it.storage.annotations.save(
        branches("d", "v2", { v1: one, v2: two }),
      )
    )._unsafeUnwrap();
    const done = (
      await restoreWorld(it.storage, { version: "main", seq })
    )._unsafeUnwrap();
    const state = await it.state();
    expectWhole(state);
    expect(state.annotations[0]?.data).toMatchObject({
      branches: [
        { activeVersionId: "v1", versions: [{ id: "v1" }, { id: "v2" }] },
      ],
    });
    await it.undo(done.change);
    expectWhole(await it.state());
  });
});

test("a version becomes Main's text as one change, and undoing it keeps later work", async () => {
  const it = await world(await indexed());
  await it.command({ type: "addFact", id: "f", text: "First", about: [] });
  await it.write("d", p("a", "One"), p("b", "Two"));
  await it.fork("v");
  await it.write("d", p("a", "Main went on"), p("b", "Two"));
  await it.write("e", p("m", "Main's page"));
  const ofMain = await it.state();
  await it.open("v");
  await it.write("d", p("a", "One"), p("b", "The version's"));
  const theirs = await it.state();
  expect((await makeMain(it.storage, "v")).isErr()).toBe(true);
  await it.open("main");
  expect(said(await it.state())).toEqual(said(ofMain));
  const done = (await makeMain(it.storage, "v"))._unsafeUnwrap();
  expect(said(await it.state())).toEqual(said(theirs));
  // The version is untouched, and using it again changes nothing.
  expect(said(await it.state("v"))).toEqual(said(theirs));
  expect((await makeMain(it.storage, "v"))._unsafeUnwrap().outcome).toBe(
    "already",
  );
  await it.write("d", p("a", "One"), p("b", "The version's"), p("n", "Later"));
  await it.undo(done.change);
  expect((await it.state()).documents.map(({ content }) => content)).toEqual([
    [p("a", "Main went on"), p("b", "Two"), p("n", "Later")],
    [p("m", "Main's page")],
  ]);
});

const topicOf = (id: string, messages: number, title = id): Topic => ({
  version: 1,
  id,
  title,
  scope: { kind: "world" },
  status: "open",
  startedBy: { kind: "human" },
  session: `session-${id}`,
  messages,
  answered: 0,
  createdAt: 1,
  updatedAt: 1,
  closedAt: null,
});
const talkOf = (id: string, bodies: readonly string[], title = id) => [
  topicRecord(topicOf(id, bodies.length, title)),
  ...bodies.map((body, i) =>
    messageRecord({
      version: 1,
      id: messageRecordId(id, i + 1),
      topic: id,
      index: i + 1,
      author: { kind: "human" },
      body,
      calls: [],
      createdAt: 1,
    }),
  ),
];

test("Main gains a version's conversations and loses none of its own", () => {
  const from = { id: "12345678-9", name: "Darker" };
  const ours = [
    ...talkOf("same", ["a"]),
    ...talkOf("longer", ["a"], "Renamed on Main"),
    ...talkOf("both", ["a", "main"]),
    ...talkOf("ahead", ["a", "b"]),
  ];
  const theirs = [
    ...talkOf("same", ["a"]),
    ...talkOf("longer", ["a", "b"]),
    ...talkOf("both", ["a", "version"]),
    ...talkOf("ahead", ["a"]),
    ...talkOf("new", ["a"]),
  ];
  const added = gainedTalk(ours, theirs, from);
  expect(added.map(({ id }) => id)).toEqual([
    "longer/topic",
    "longer/message/000002",
    "both~12345678/topic",
    "both~12345678/message/000001",
    "both~12345678/message/000002",
    "new/topic",
    "new/message/000001",
  ]);
  expect(added[0]?.data).toMatchObject({
    title: "Renamed on Main",
    messages: 2,
  });
  expect(added[2]?.data).toMatchObject({
    title: "both (from Darker)",
    session: null,
  });
  const after = new Map([...ours, ...added].map((r) => [r.id, r]));
  expect(gainedTalk([...after.values()], theirs, from)).toEqual([]);
  // What Main is stored as isn't what the writer knows it by.
  const main = gainedTalk(ours, theirs, { id: "main", name: "Main" });
  expect(main[2]?.data).toMatchObject({ title: "both (from Prime)" });
});
