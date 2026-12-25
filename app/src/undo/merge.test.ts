/**
 * Bringing one version's changes into another (docs/rebuild/history.md,
 * "Versions"). `merge-trial.ts` has the random runs.
 */
import { describe, expect, test } from "bun:test";
import type { ResultAsync } from "neverthrow";
import { MODEL_SETTINGS_KEY, type WorldState } from "../storage/change-log";
import { recordedAs } from "../storage/origin";
import { TRIAL_STORAGES } from "../storage/trial-storage";
import type { StorageAdapter } from "../storage/types";
import { basesOf, MAIN } from "../storage/versions";
import { exportWorld, importWorld, readWorldFile } from "../storage/world-file";
import {
  fetchLog,
  listWorlds,
  openWorld,
  syncWorld,
  turnOn,
} from "../sync/client";
import {
  conflictName,
  conflictRecord,
  type Ended,
  joinTexts,
  type ListedText,
  readConflict,
} from "../sync/combine/conflicts";
import { writesBetween } from "../sync/combine/stored-trial";
import { DELETIONS } from "../sync/combine/trial-steps";
import {
  baseWorld,
  branch,
  branchesRecord,
  documentRecord,
  edited,
  type Json,
  messageAt,
  paragraph,
  reading,
  sceneRecord,
  topicRecord,
} from "../sync/combine/trial-world";
import {
  type Held,
  nameOf,
  recordOf,
  type World,
  worldOf,
} from "../sync/combine/world";
import { listConflicts, settleConflict } from "../sync/conflicts";
import { createFetchTransport } from "../sync/transport";
import { inProcessWorker, sqliteD1 } from "../worker/testing";
import { agreedBase } from "./agreed";
import { mergeVersion } from "./merge";
import { mergeTrial } from "./merge-trial";
import { restoreMoment, undoChange } from "./undo";
import { makeMain, restoreWorld } from "./world";

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}

let clock = 100;
type Edit = (world: World, at: number) => World;

class Versions {
  constructor(readonly storage: StorageAdapter) {}

  static async start(storage?: StorageAdapter, from = baseWorld()) {
    const it = new Versions(storage ?? (await TRIAL_STORAGES.IndexedDB.open()));
    if (!storage) await value(it.storage.batch(writesBetween(new Map(), from)));
    await it.fork("v");
    return it;
  }

  /** Starts a version from the open one. */
  async fork(id: string) {
    const { version } = await value(this.storage.sync.place());
    await value(
      this.storage.versions.create({ id, name: id, from: { version } }),
    );
  }

  async open(id: string) {
    const { device, last, version } = await value(this.storage.sync.place());
    if (version !== id)
      await value(
        this.storage.versions.open(id, { device, seq: last, version }),
      );
  }

  async state(id: string): Promise<WorldState> {
    const state = await value(this.storage.versions.state(id));
    if (!state) throw new Error("no such version");
    return state;
  }

  /** Writes in version `id`, as one change. Gives its place in the log. */
  async write(id: string, ...edits: Edit[]): Promise<number> {
    await this.open(id);
    const before = worldOf(await this.state(id));
    const next = edits.reduce((world, edit) => edit(world, clock++), before);
    await value(
      recordedAs(this.storage, { who: "writer" }).batch(
        writesBetween(before, next),
      ),
    );
    return (await value(this.storage.sync.place())).last;
  }

  /** Brings `from`'s changes into `into`. */
  async merge(from: string, into: string) {
    await this.open(into);
    return value(mergeVersion(this.storage, from));
  }

  async undo(id: string, change: string | null) {
    await this.open(id);
    return value(undoChange(this.storage, change as string));
  }

  /** The paragraphs of a document, as "b1: words". */
  async says(id: string, document = "d1"): Promise<string[]> {
    const { documents } = await this.state(id);
    const content = documents.find((d) => d.id === document)?.content;
    return ((content ?? []) as Json[]).flatMap((block) =>
      block.type === "ai_segment"
        ? (block.children as Json[]).map(wordsOf)
        : [wordsOf(block)],
    );
  }

  /** The open conflicts of `id`: where, what is there, and the other texts. */
  async listed(id: string) {
    await this.open(id);
    return (await value(listConflicts(this.storage))).map(
      ({ conflict, now }) => [
        [conflict.key, conflict.unit].filter(Boolean).join(" "),
        wordsIn(now),
        ...conflict.texts.map(wordsIn),
      ],
    );
  }

  /** Whether `id` has a text, in place or listed in an open conflict. */
  async has(id: string, text: string): Promise<boolean> {
    const found = [await this.says(id), await this.says(id, "d2")];
    return JSON.stringify([found, await this.listed(id)]).includes(`‹${text}›`);
  }

  /** Takes the first listed text of the one conflict, or keeps what is there. */
  async settle(id: string, take: boolean) {
    await this.open(id);
    const [open] = await value(listConflicts(this.storage));
    if (!open) throw new Error("no conflict");
    const text = take ? (open.conflict.texts[0] ?? null) : null;
    return value(settleConflict(this.storage, open.conflict, text));
  }

  async bases() {
    const { versions } = await value(this.storage.versions.list());
    return versions.find(({ id }) => id === "v")?.bases ?? [];
  }
}

const wordsIn = (said: unknown) =>
  JSON.stringify(said)
    .match(/‹[^›]+›/g)
    ?.join("") ?? ("gone" in (said as object) ? "deleted" : "there");
const wordsOf = (block: Json) => `${block.id}: ${wordsIn(block)}`;

const content =
  (change: (blocks: Json[]) => Json[], id = "d1"): Edit =>
  (world, at) =>
    edited(world, "documents", id, at, (record) => ({
      ...record,
      content: change(record.content as Json[]),
      updatedAt: at,
    }));
const say = (id: string, text: string) =>
  content((blocks) =>
    blocks.map((b) => (b.id === id ? paragraph(id, `‹${text}›`) : b)),
  );
const cut = (id: string) =>
  content((blocks) => blocks.filter((block) => block.id !== id));
const add = (id: string, text: string) =>
  content((blocks) => [...blocks, paragraph(id, `‹${text}›`)]);
const cutDocument =
  (id: string): Edit =>
  (world, at) =>
    edited(world, "documents", id, at, () => undefined);
const addScene =
  (id: string): Edit =>
  (world, at) =>
    edited(
      edited(world, "storyRecords", `scene/${id}`, at, () => ({
        ...sceneRecord(id),
      })),
      "storyRecords",
      "sceneOrder",
      at,
      (record) => ({ ...record, data: [...(record.data as string[]), id] }),
    );

describe.each([
  ["a version into Main", MAIN, "v"],
  ["Main into a version", "v", MAIN],
])("%s", (_, into, from) => {
  const other = ["b1: ‹b1›", "b2: ‹b2›", "c1: ‹c1›", "c2: ‹c2›", "b3: ‹b3›"];
  const but = (...changed: string[]) =>
    other.map(
      (line) => changed.find((c) => c.slice(0, 3) === line.slice(0, 3)) ?? line,
    );

  test("changes to different parts are all there, and nothing is listed", async () => {
    const it = await Versions.start();
    await it.write(into, say("b1", "into"));
    await it.write(from, say("b2", "from"));
    const before = await it.state(from);
    const done = await it.merge(from, into);
    expect(done).toMatchObject({ outcome: "undone", listed: 0, stayed: [] });
    expect(await it.says(into)).toEqual(but("b1: ‹into›", "b2: ‹from›"));
    expect(await it.listed(into)).toEqual([]);
    // The one brought in isn't touched, and it is one change.
    expect(await it.state(from)).toEqual(before);
    const { storage } = it;
    const [latest] = (await value(storage.history.changes())).changes;
    expect(latest).toMatchObject({
      id: done.change as string,
      who: "writer",
      label: "mergeVersion",
    });
    const entries = await value(storage.history.entries(done.change as string));
    expect(entries.map(({ kind }) => kind)).toEqual(["edit"]);
    // Asked again, there is nothing to bring.
    expect(await it.merge(from, into)).toMatchObject({
      outcome: "already",
      change: null,
    });
    expect(await it.bases()).toHaveLength(1);
  });

  test("of one part both changed, the text brought in stays and the other is listed", async () => {
    const it = await Versions.start();
    await it.write(into, say("b1", "into"));
    await it.write(from, say("b1", "from"));
    expect((await it.merge(from, into)).listed).toBe(1);
    expect(await it.says(into)).toEqual(but("b1: ‹from›"));
    expect(await it.listed(into)).toEqual([
      ["d1 block:b1", "‹from›", "‹into›"],
    ]);
    // It is the record sync writes, and is settled as one.
    expect((await it.settle(into, true)).outcome).toBe("undone");
    expect(await it.says(into)).toEqual(but("b1: ‹into›"));
    expect(await it.listed(into)).toEqual([]);
  });

  test("a part that one deleted and the other left is gone", async () => {
    const it = await Versions.start();
    await it.write(into, cut("b1"), cutDocument("d2"));
    await it.write(from, cut("b2"));
    await it.merge(from, into);
    expect(await it.says(into)).toEqual(other.slice(2));
    expect((await it.state(into)).documents.map(({ id }) => id)).toEqual([
      "d1",
    ]);
    expect(await it.listed(into)).toEqual([]);
  });

  test("a part that one deleted and the other edited stays, and the deletion is listed", async () => {
    const it = await Versions.start();
    await it.write(into, cut("b1"), say("b2", "into"));
    await it.write(from, say("b1", "from"), cut("b2"));
    await it.merge(from, into);
    expect((await it.says(into)).sort()).toEqual(
      but("b1: ‹from›", "b2: ‹into›").sort(),
    );
    expect((await it.listed(into)).sort()).toEqual([
      ["d1 block:b1", "‹from›", "deleted"],
      ["d1 block:b2", "‹into›", "deleted"],
    ]);
  });

  test("paragraphs and scenes that both added are all there", async () => {
    const it = await Versions.start();
    await it.write(into, add("n1", "into"), addScene("t1"));
    await it.write(from, add("n2", "from"), addScene("t2"));
    await it.merge(from, into);
    const says = await it.says(into);
    expect(says.slice(0, 5)).toEqual(other);
    expect(says.slice(5).sort()).toEqual(["n1: ‹into›", "n2: ‹from›"]);
    const { storyRecords } = await it.state(into);
    const order = storyRecords.find(({ id }) => id === "sceneOrder")
      ?.data as string[];
    expect(order.slice(0, 4)).toEqual(["s1", "s2", "s3", "s4"]);
    expect(order.slice(4).sort()).toEqual(["t1", "t2"]);
    expect(await it.listed(into)).toEqual([]);
  });

  test("a second merge starts from the first: nothing settled is listed again, and no older text comes back", async () => {
    const it = await Versions.start();
    await it.write(into, say("b1", "into"), say("b3", "older"));
    await it.write(from, say("b1", "from"), say("b2", "older"));
    await it.merge(from, into);
    await it.settle(into, false);
    await it.write(into, say("b2", "newer"), cut("b3"));
    await it.write(from, add("n", "added"));
    await it.merge(from, into);
    const now = ["b1: ‹from›", "b2: ‹newer›", "c1: ‹c1›", "c2: ‹c2›"];
    expect(await it.says(into)).toEqual([...now, "n: ‹added›"]);
    expect(await it.listed(into)).toEqual([]);
    // And back: the other gains what it lacks, and what was settled stays so.
    await it.merge(into, from);
    expect(await it.says(from)).toEqual([...now, "n: ‹added›"]);
    expect(await it.listed(from)).toEqual([]);
    await it.write(from, say("b1", "last"));
    await it.write(into, say("b2", "last"));
    await it.merge(from, into);
    expect((await it.says(into)).slice(0, 2)).toEqual([
      "b1: ‹last›",
      "b2: ‹last›",
    ]);
    expect(await it.listed(into)).toEqual([]);
  });

  test("undoing it keeps what was written since, and merging again gives the first text in place", async () => {
    const it = await Versions.start();
    await it.write(into, say("b1", "into"));
    await it.write(from, say("b1", "from"), say("b2", "from"));
    const first = await it.merge(from, into);
    const [says, listed] = [await it.says(into), await it.listed(into)];
    await it.write(into, say("b3", "since"));
    expect((await it.undo(into, first.change)).stayed).toEqual([]);
    expect(await it.says(into)).toEqual(but("b1: ‹into›", "b3: ‹since›"));
    expect(await it.bases()).toMatchObject([{ inDoubt: true }]);
    await it.merge(from, into);
    expect(await it.says(into)).toEqual(
      says.map((line) => (line.startsWith("b3") ? "b3: ‹since›" : line)),
    );
    // The base is in doubt, so what the merge writes over is listed too.
    expect(await it.listed(into)).toEqual([
      ...listed,
      ["d1 block:b2", "‹from›", "‹b2›"],
    ]);
  });

  test("an older merge undone while a newer one stands takes both bases", async () => {
    const it = await Versions.start();
    await it.write(from, say("b1", "first"));
    const older = await it.merge(from, into);
    await it.write(from, say("b2", "second"));
    await it.merge(from, into);
    await it.undo(into, older.change);
    expect(await it.says(into)).toEqual(but("b2: ‹second›"));
    expect(await it.bases()).toMatchObject([
      { inDoubt: true },
      { inDoubt: true },
    ]);
    await it.merge(from, into);
    expect(await it.says(into)).toEqual(but("b1: ‹first›", "b2: ‹second›"));
  });

  test("a merge undone after one the other way had dropped its base takes the later ones", async () => {
    const it = await Versions.start();
    await it.write(into, say("b1", "kept"));
    const there = await it.merge(into, from);
    await it.write(from, say("b2", "brought"));
    const here = await it.merge(from, into);
    // This drops both bases, and the merge after it sets a new one.
    await it.undo(from, there.change);
    await it.merge(into, from);
    await it.undo(into, here.change);
    await it.merge(from, into);
    expect(await it.says(into)).toEqual(but("b1: ‹kept›", "b2: ‹brought›"));
    expect(await it.says(from)).toEqual(but("b1: ‹kept›", "b2: ‹brought›"));
  });

  test("going back to before a merge drops its base", async () => {
    const it = await Versions.start();
    const seq = await it.write(into, say("b3", "into"));
    await it.write(from, say("b1", "from"));
    await it.merge(from, into);
    await it.write(into, say("b2", "since"));
    await value(restoreWorld(it.storage, { version: into, seq }));
    expect(await it.says(into)).toEqual(but("b3: ‹into›"));
    await it.merge(from, into);
    expect(await it.says(into)).toEqual(but("b1: ‹from›", "b3: ‹into›"));
    // A moment after it leaves it.
    const { last } = await value(it.storage.sync.place());
    await it.write(into, say("b1", "later"));
    await value(restoreWorld(it.storage, { version: into, seq: last }));
    expect((await it.bases()).map(({ inDoubt }) => inDoubt)).toEqual([
      true,
      undefined,
    ]);
  });

  test("conversations are added to, and what the app keeps for itself is left alone", async () => {
    const it = await Versions.start();
    const { storage } = it;
    const settings = (text: string) =>
      storage.agentRecords.save({
        id: MODEL_SETTINGS_KEY,
        sessionId: "story-identities/settings",
        kind: "model-settings",
        data: { text },
        updatedAt: 1,
      });
    await it.open(from);
    await value(storage.talkRecords.save(messageAt(3, "‹m3›")));
    await value(storage.talkRecords.save(topicRecord(3)));
    await it.write(from, say("b1", "from"));
    await it.open(into);
    await value(settings("here"));
    const before = await it.state(into);
    await it.merge(from, into);
    const after = await it.state(into);
    expect(after.agentRecords).toEqual(before.agentRecords);
    expect(after.talkRecords.map(({ id }) => id)).toEqual([
      ...before.talkRecords.map(({ id }) => id).slice(0, -1),
      messageAt(3, "").id,
      "talk1/topic",
    ]);
    const base = await value(storage.versions.bases("v"));
    expect(base).toMatchObject([{ talkRecords: [], agentRecords: [] }]);
  });

  test("one the app couldn't load is refused, and nothing changes", async () => {
    const it = await Versions.start(undefined, new Map());
    // A world has one timeline. Each version made its own, under its own ID.
    const timeline =
      (id: string): Edit =>
      (world, at) =>
        edited(world, "storyRecords", id, at, () => ({
          ...recordOf(
            baseWorld().get(nameOf("storyRecords", "timeline")) as Held,
          ),
          id,
          updatedAt: at,
        }));
    await it.write(into, timeline("timeline"));
    await it.write(from, timeline("timeline-b"));
    await it.open(into);
    const [before, place] = [
      await it.state(into),
      await value(it.storage.sync.place()),
    ];
    const refused = await mergeVersion(it.storage, from);
    expect(refused._unsafeUnwrapErr()).toMatchObject({
      kind: "blocked",
      message: expect.stringContaining("nothing was changed"),
    });
    expect(await it.state(into)).toEqual(before);
    expect(await value(it.storage.sync.place())).toEqual(place);
    expect(await it.bases()).toEqual([]);
  });

  test("a merge outlives a new device ID, a backup and a sync of Main", async () => {
    const it = await Versions.start();
    const { storage } = it;
    await it.write(into, say("b1", "into"));
    await it.write(from, say("b1", "from"));
    // From the start the version began with, under an ID given up since.
    const rename = async (device: string) => {
      const { device: was, last } = await value(storage.sync.place());
      await value(storage.sync.rename({ was, device, after: last }));
    };
    await rename("second");
    await it.merge(from, into);
    await rename("third");
    expect(await value(storage.versions.bases("v"))).not.toBeNull();
    const text = await value(exportWorld(storage, { history: true }));
    const copy = new Versions(await TRIAL_STORAGES.IndexedDB.open());
    await value(importWorld(copy.storage, text));
    expect(await copy.bases()).toEqual(await it.bases());
    expect(await value(copy.storage.versions.bases("v"))).toEqual(
      await value(storage.versions.bases("v")),
    );
    for (const each of [it, copy]) {
      await each.write(into, say("b1", "newer"));
      await each.write(from, say("b2", "newer"));
      await each.merge(from, into);
      expect(await each.says(into)).toEqual(but("b1: ‹newer›", "b2: ‹newer›"));
      // The base isn't something the version ever said.
      for (const id of [into, from])
        expect(
          await value(each.storage.history.worldAt({ version: id })),
        ).toEqual(await each.state(id));
    }
  });
});

test("using a version as Main sets the base as a merge does", async () => {
  const it = await Versions.start();
  await it.write(MAIN, say("b1", "main"));
  await it.write("v", say("b2", "version"));
  await it.open(MAIN);
  const used = await value(makeMain(it.storage, "v"));
  await it.write(MAIN, say("b3", "after"));
  await it.write("v", add("n", "after"));
  await it.merge("v", MAIN);
  const now = ["b1: ‹b1›", "b2: ‹version›", "c1: ‹c1›", "c2: ‹c2›"];
  expect(await it.says(MAIN)).toEqual([...now, "b3: ‹after›", "n: ‹after›"]);
  expect(await it.listed(MAIN)).toEqual([]);
  // Undone, what each wrote before it counts again.
  await it.undo(MAIN, used.change);
  await it.merge("v", MAIN);
  expect(await it.says(MAIN)).toEqual([
    "b1: ‹main›",
    ...now.slice(1),
    "b3: ‹after›",
    "n: ‹after›",
  ]);
});

test("a conflict that only the version has outlasts using it as Main", async () => {
  const it = await Versions.start();
  await it.write("v", say("b1", "version"));
  await it.write(MAIN, say("b1", "main"));
  await it.merge(MAIN, "v");
  await it.open(MAIN);
  await value(makeMain(it.storage, "v"));
  await it.merge(MAIN, "v");
  expect(await it.listed("v")).toEqual([
    ["d1 block:b1", "‹main›", "‹version›"],
  ]);
  await it.merge("v", MAIN);
  expect(await it.listed(MAIN)).toEqual([
    ["d1 block:b1", "‹main›", "‹version›"],
  ]);
});

test("using a version as Main keeps a conflict that was opened again there", async () => {
  const it = await Versions.start();
  await it.write("v", say("b1", "version"));
  await it.write(MAIN, say("b1", "main"));
  await it.merge(MAIN, "v");
  const { change } = await it.settle("v", false);
  await it.merge("v", MAIN);
  await it.undo("v", change);
  const listed = await it.listed("v");
  expect(listed).toEqual([["d1 block:b1", "‹main›", "‹version›"]]);
  await it.open(MAIN);
  await value(makeMain(it.storage, "v"));
  await it.merge("v", MAIN);
  expect(await it.listed(MAIN)).toEqual(listed);
});

test("a dismissal undone after using a version as Main stays undone", async () => {
  const it = await Versions.start();
  await it.write(MAIN, say("b1", "mine"));
  await it.write("v", say("b1", "other"));
  await it.merge("v", MAIN);
  const { last: seq } = await value(it.storage.sync.place());
  await it.settle(MAIN, false);
  const [settling] = (await value(it.storage.history.changes())).changes;
  await it.merge(MAIN, "v");
  await it.write(MAIN, say("b2", "since"));
  await value(restoreWorld(it.storage, { version: MAIN, seq }));
  await value(makeMain(it.storage, "v"));
  await it.undo(MAIN, settling?.id ?? null);
  expect(await it.has(MAIN, "mine")).toBe(true);
  await it.merge("v", MAIN);
  expect(await it.has(MAIN, "mine")).toBe(true);
});

test("using one version as Main takes back what another had brought there", async () => {
  const it = await Versions.start();
  await it.fork("w");
  await it.write("v", say("b1", "version"));
  await it.merge("v", MAIN);
  await value(makeMain(it.storage, "w"));
  expect((await it.says(MAIN))[0]).toBe("b1: ‹b1›");
  await it.merge("v", MAIN);
  expect((await it.says(MAIN))[0]).toBe("b1: ‹version›");
});

describe("a text the version brought, taken from Main by", () => {
  /** Main has b3 from its own writer, and then b1 from the version. */
  async function merged() {
    const it = await Versions.start();
    const seq = await it.write(MAIN, say("b3", "main"));
    await it.write("v", say("b1", "version"));
    const { change } = await it.merge("v", MAIN);
    const { last } = await value(it.storage.sync.place());
    const back = async (to: number) => {
      await it.open(MAIN);
      return value(restoreWorld(it.storage, { version: MAIN, seq: to }));
    };
    return { it, change, before: () => back(seq), after: () => back(last) };
  }
  /** It is gone from Main, but nobody cut it: the version keeps it. */
  async function isKept(it: Versions) {
    expect((await it.says(MAIN))[0]).toBe("b1: ‹b1›");
    await it.merge(MAIN, "v");
    expect(await it.has("v", "version")).toBe(true);
    await it.merge("v", MAIN);
    expect(await it.has(MAIN, "version")).toBe(true);
  }

  // The merge while Main has it again, in each direction.
  for (const [from, into] of [
    ["v", MAIN],
    [MAIN, "v"],
  ] as const) {
    test(`a restore done again, after merging ${from} into ${into}`, async () => {
      const { it, before } = await merged();
      const undone = await it.undo(MAIN, (await before()).change);
      expect((await it.says(MAIN))[0]).toBe("b1: ‹version›");
      await it.merge(from, into);
      await it.undo(MAIN, undone.change);
      await isKept(it);
    });

    test(`undoing a restore forward, after merging ${from} into ${into}`, async () => {
      const { it, before, after } = await merged();
      await before();
      const { change } = await after();
      await it.merge(from, into);
      await it.undo(MAIN, change);
      await isKept(it);
    });

    test(`a restore, after doing the merge again and merging ${from} into ${into}`, async () => {
      const { it, change } = await merged();
      const undone = await it.undo(MAIN, change);
      const { last } = await value(it.storage.sync.place());
      await it.undo(MAIN, undone.change);
      await it.merge(from, into);
      await it.open(MAIN);
      await value(restoreWorld(it.storage, { version: MAIN, seq: last }));
      await isKept(it);
    });

    test(`Use as Main done again, after merging ${from} into ${into}`, async () => {
      const it = await Versions.start();
      await it.fork("w");
      await it.write("v", say("b1", "version"));
      await it.merge("v", MAIN);
      const { change } = await value(makeMain(it.storage, "w"));
      const undone = await it.undo(MAIN, change);
      await it.merge(from, into);
      await it.undo(MAIN, undone.change);
      await isKept(it);
    });
  }
});

describe("a text Main has from a version without a merge between them", () => {
  // `v` is started from Main, and `x` from `v`.
  async function overwritten() {
    const it = await Versions.start();
    const { last } = await value(it.storage.sync.place());
    await it.open("v");
    await it.fork("x");
    await it.write("v", say("b1", "from v"));
    await it.merge("v", "x");
    await it.open(MAIN);
    const { change } = await value(makeMain(it.storage, "x"));
    expect((await it.says(MAIN))[0]).toBe("b1: ‹from v›");
    await it.write("x", say("b1", "from x"));
    await it.merge(MAIN, "v");
    await it.open(MAIN);
    return { it, change, before: { version: MAIN, seq: last } };
  }
  async function restored() {
    const it = await Versions.start();
    const { last } = await value(it.storage.sync.place());
    const seq = await it.write("v", say("b1", "from v"));
    await it.open(MAIN);
    const moment = { version: "v", seq };
    const { change } = await value(restoreWorld(it.storage, moment));
    expect((await it.says(MAIN))[0]).toBe("b1: ‹from v›");
    await it.merge(MAIN, "v");
    await it.open(MAIN);
    return { it, change, before: { version: MAIN, seq: last } };
  }

  for (const [name, start] of [
    ["using another version as Main", overwritten],
    ["restoring that version there", restored],
  ] as const) {
    test(`stays in the version when ${name} is undone`, async () => {
      const { it, change } = await start();
      await it.undo(MAIN, change);
      await it.merge(MAIN, "v");
      expect(await it.has("v", "from v")).toBe(true);
    });

    test(`stays in the version when Main goes back to before ${name}`, async () => {
      const { it, before } = await start();
      await value(restoreWorld(it.storage, before));
      expect((await it.says(MAIN))[0]).toBe("b1: ‹b1›");
      await it.merge(MAIN, "v");
      expect(await it.has("v", "from v")).toBe(true);
    });
  }
});

test("a document's restore puts the bases since its moment in doubt, and so does its undo", async () => {
  const it = await Versions.start();
  const { device, last: seq } = await value(it.storage.sync.place());
  const moment = { document: "d1", entry: { device, seq } };
  const at = await it.write(MAIN, say("b2", "main"));
  await it.write("v", say("b1", "version"));
  await it.merge("v", MAIN);
  // One paragraph's restore is a restore too.
  await value(
    restoreMoment(it.storage, {
      document: "d1",
      block: "b1",
      entry: { device, seq: at },
    }),
  );
  expect((await it.says(MAIN))[0]).toBe("b1: ‹b1›");
  await it.merge(MAIN, "v");
  expect(await it.has("v", "version")).toBe(true);
  await it.merge("v", MAIN);
  if ((await it.listed(MAIN)).length > 0) await it.settle(MAIN, true);
  const { change } = await value(restoreMoment(it.storage, moment));
  const undone = await it.undo(MAIN, change);
  expect((await it.says(MAIN))[0]).toBe("b1: ‹version›");
  await it.merge(MAIN, "v");
  await it.undo(MAIN, undone.change);
  expect((await it.says(MAIN))[0]).toBe("b1: ‹b1›");
  await it.merge(MAIN, "v");
  expect(await it.has("v", "version")).toBe(true);
});

describe("a text a merge wrote over, whose listing ended while the merge was undone", () => {
  const ended = {
    "by dismissing it": (it: Versions) => it.settle("v", false),
    "by a merge from Main, which wrote over it and undid that": async (
      it: Versions,
    ) => {
      await it.write(MAIN, say("b1", "newer"));
      const [latest] = (await value(it.storage.history.changes())).changes;
      await it.merge("v", MAIN);
      await it.undo(MAIN, latest?.id ?? null);
      await it.merge(MAIN, "v");
    },
  };
  for (const [name, end] of Object.entries(ended))
    test(`${name}, is listed when the merge is done again`, async () => {
      const it = await Versions.start();
      await it.open("v");
      await it.fork("w");
      await it.write("v", say("b1", "mine"));
      await it.merge("v", MAIN);
      await it.write("w", say("b1", "other"));
      const { change } = await it.merge("w", "v");
      const undone = await it.undo("v", change);
      await end(it);
      expect((await it.says("v"))[0]).toBe("b1: ‹mine›");
      expect(await it.listed("v")).toEqual([]);
      const again = await it.undo("v", undone.change);
      const listed = [["d1 block:b1", "‹other›", "‹mine›"]];
      expect(await it.listed("v")).toEqual(listed);
      await it.merge("v", MAIN);
      expect(await it.has(MAIN, "mine")).toBe(true);
      // Undone and done once more, it says the same.
      const back = await it.undo("v", again.change);
      expect((await it.says("v"))[0]).toBe("b1: ‹mine›");
      await it.undo("v", back.change);
      expect(await it.listed("v")).toEqual(listed);
    });
});

describe("a text in place whose listing was dismissed there is listed when it goes, by", () => {
  /** Main wrote a text, and a merge of `v` wrote over it and listed it. */
  async function merged() {
    const it = await Versions.start();
    const before = await it.write(MAIN, say("b1", "mine"));
    await it.write("v", say("b1", "other"));
    const { change } = await it.merge("v", MAIN);
    const { device, last } = await value(it.storage.sync.place());
    const back = (what: string, seq: number) =>
      value(
        what === "the world"
          ? restoreWorld(it.storage, { version: MAIN, seq })
          : restoreMoment(it.storage, {
              document: "d1",
              ...(what === "a paragraph" ? { block: "b1" } : {}),
              entry: { device, seq },
            }),
      );
    return { it, before, after: last, change, back };
  }
  /** The text stands, and its listing goes. */
  async function dismissed(it: Versions) {
    expect((await it.says(MAIN))[0]).toBe("b1: ‹mine›");
    await it.settle(MAIN, false);
    expect(await it.listed(MAIN)).toEqual([]);
  }
  async function isListed(it: Versions) {
    const listed = [["d1 block:b1", "‹other›", "‹mine›"]];
    expect(await it.listed(MAIN)).toEqual(listed);
    await it.merge(MAIN, "v");
    expect(await it.has("v", "mine")).toBe(true);
  }

  for (const what of ["the world", "a document", "a paragraph"]) {
    test(`undoing a restore of ${what}`, async () => {
      const { it, before, back } = await merged();
      const { change } = await back(what, before);
      await dismissed(it);
      await it.undo(MAIN, change);
      await isListed(it);
    });

    test(`restoring ${what} to after the merge`, async () => {
      const { it, after, change, back } = await merged();
      await it.undo(MAIN, change);
      await dismissed(it);
      await back(what, after);
      await isListed(it);
    });
  }

  test("Use as Main", async () => {
    const { it, change } = await merged();
    await it.undo(MAIN, change);
    await dismissed(it);
    await value(makeMain(it.storage, "v"));
    await isListed(it);
  });

  test("a restore to before the text was taken from the list", async () => {
    const { it, after, back } = await merged();
    await it.settle(MAIN, true);
    expect((await it.says(MAIN))[0]).toBe("b1: ‹mine›");
    await back("the world", after);
    await isListed(it);
  });

  test("undoing a restore, where a third version had brought the text", async () => {
    const it = await Versions.start();
    await it.open("v");
    await it.fork("w");
    await it.write("v", say("b1", "mine"));
    await it.merge("v", MAIN);
    await it.write("w", say("b1", "other"));
    const seq = await it.write("v", say("b2", "since"));
    await it.merge("w", "v");
    const { change } = await value(
      restoreWorld(it.storage, { version: "v", seq }),
    );
    await it.settle("v", false);
    await it.undo("v", change);
    await it.merge("v", MAIN);
    expect(await it.has(MAIN, "mine")).toBe(true);
  });
});

test("a passage keeps its alternatives when only the bases in doubt differ on it", async () => {
  const passage =
    (active: string, ...ids: string[]): Edit =>
    (world, at) =>
      edited(world, "annotations", "passage-branches:d1", at, () =>
        branchesRecord(
          ids.length === 0
            ? []
            : [
                branch(
                  "r1",
                  ids.map((id, n) => reading(id, `‹${id}›`, n === 0)),
                  active,
                ),
              ],
        ),
      );
  const alternatives = ["v0", "v1", "v2"];
  const storage = await TRIAL_STORAGES.IndexedDB.open();
  await value(
    storage.batch(
      writesBetween(new Map(), passage("v1", ...alternatives)(baseWorld(), 1)),
    ),
  );
  const it = await Versions.start(storage);
  const seq = await it.write("v", say("b2", "since"));
  await it.write("v", passage("v0", ...alternatives));
  await it.merge("v", MAIN);
  await it.write(MAIN, passage("v0", ...alternatives, "v3"));
  await it.open("v");
  await value(restoreWorld(storage, { version: "v", seq }));
  await it.write("v", passage("v0"));
  await it.merge("v", MAIN);
  const { annotations } = await it.state(MAIN);
  const kept = JSON.stringify(
    annotations.find(({ id }) => id === "passage-branches:d1"),
  );
  for (const id of [...alternatives, "v3"]) expect(kept).toContain(`‹${id}›`);
});

test("a scene's book and chapter count as one where the bases in doubt differ", async () => {
  const place =
    (chapterId?: string): Edit =>
    (world, at) =>
      edited(world, "storyRecords", "scene/s1", at, (record) => {
        const { chapterId: _, ...data } = record.data as Json;
        const placed = { ...data, bookId: "k" };
        return {
          ...record,
          data: chapterId ? { ...placed, chapterId } : placed,
        };
      });
  const it = await Versions.start(undefined, place("ch1")(baseWorld(), 1));
  const seq = (await value(it.storage.sync.place())).last;
  await it.write("v", place("ch2"));
  await it.merge("v", MAIN);
  await value(restoreWorld(it.storage, { version: MAIN, seq }));
  await it.write(MAIN, place());
  await it.merge("v", MAIN);
  // The one brought in goes in place, and Main's is listed.
  expect((await it.listed(MAIN)).map(([where]) => where)).toEqual([
    "scene/s1 data:bookId+data:chapterId",
  ]);
});

test("an ordinary edit and its undo keep the base", async () => {
  const it = await Versions.start();
  await it.write("v", say("b1", "version"));
  await it.merge("v", MAIN);
  await it.write(MAIN, say("b1", "main"));
  const [edit] = (await value(it.storage.history.changes())).changes;
  const undone = await it.undo(MAIN, edit?.id ?? null);
  await it.undo(MAIN, undone.change);
  expect((await it.bases()).map(({ inDoubt }) => inDoubt)).toEqual([undefined]);
  // So the newer text goes in place, and the older one isn't listed.
  await it.merge(MAIN, "v");
  expect((await it.says("v"))[0]).toBe("b1: ‹main›");
  expect(await it.listed("v")).toEqual([]);
});

// By the base before that merge, the change would look like the version's.
describe("what Main got back by a restore, after the version took the change", () => {
  for (const [name, edit] of [
    ["deleted", cut("b2")],
    ["replaced", say("b2", "newer")],
  ] as const)
    test(`a paragraph Main had ${name} isn't lost`, async () => {
      const it = await Versions.start();
      const seq = await it.write(MAIN, say("b1", "early"));
      await it.write(MAIN, edit);
      await it.merge(MAIN, "v");
      await it.open(MAIN);
      await value(restoreWorld(it.storage, { version: MAIN, seq }));
      expect(await it.says(MAIN)).toContain("b2: ‹b2›");

      await it.merge("v", MAIN);
      expect(await it.has(MAIN, "b2")).toBe(true);
    });
});

test("a conflict settled in one and opened again in the other stays, once the base is in doubt", async () => {
  const it = await Versions.start();
  const { last: seq } = await value(it.storage.sync.place());
  await it.write("v", say("b1", "version"));
  await it.write(MAIN, say("b1", "main"));
  await it.merge("v", MAIN);
  const { change } = await it.settle(MAIN, true);
  await it.merge(MAIN, "v");
  await it.undo(MAIN, change);
  const listed = await it.listed(MAIN);
  expect(listed).toEqual([["d1 block:b1", "‹version›", "‹main›"]]);
  await it.open("v");
  await value(restoreWorld(it.storage, { version: "v", seq: seq + 1 }));
  await it.merge("v", MAIN);
  expect(await it.has(MAIN, "main")).toBe(true);
});

// Seed 1210046 of the trial, with deletions and 900 steps.
test("a text dismissed while its paragraph was gone counts as listed where that stands, once the base is in doubt", () => {
  const unit = {
    collection: "documents",
    key: "d1",
    unit: "block:b1",
  } as const;
  const name = conflictName(unit);
  const world = (ended?: Ended): World => {
    const text: ListedText = { value: "theirs", ...(ended ? { ended } : {}) };
    const texts = [text];
    return new Map(baseWorld()).set(
      name,
      conflictRecord({ ...unit, texts }, 1),
    );
  };
  const textsIn = (from: World) => readConflict(from.get(name))?.texts ?? [];
  const [taken, dismissed] = [world("taken"), world("gone")];
  for (const sides of [
    [taken, dismissed],
    [dismissed, taken],
  ] as const) {
    const base = agreedBase([baseWorld(), world()], sides);
    const [one, other] = sides.map(textsIn);
    const [text] = joinTexts(textsIn(base), one ?? [], other ?? []);
    // Which lists it, as the paragraph is there.
    expect(text?.ended).toBe("gone");
  }
});

test("a listed text stays listed when taking it is done again, but its paragraph was written over", async () => {
  const it = await Versions.start();
  await it.write("v", say("b1", "version"));
  await it.write(MAIN, say("b1", "main"));
  await it.merge("v", MAIN);
  const { change } = await it.settle(MAIN, true);
  const { change: undone } = await it.undo(MAIN, change);
  await it.write(MAIN, say("b1", "since"));
  await it.undo(MAIN, undone);
  expect(await it.listed(MAIN)).toEqual([["d1 block:b1", "‹since›", "‹main›"]]);
});

test("and when the merge that listed it again is undone", async () => {
  await mergeTrial(1310618, 900, { only: DELETIONS });
});

test("and when undoing a restore can't bring back the page that the text was taken into", async () => {
  const it = await Versions.start();
  const { last: seq } = await value(it.storage.sync.place());
  await it.write(MAIN, (world, at) =>
    edited(world, "documents", "d9", at, () =>
      documentRecord("d9", "The cove", [paragraph("p1", "‹first›")]),
    ),
  );
  await it.fork("w");
  const type = (text: string) =>
    content((blocks) => blocks.map((b) => paragraph(String(b.id), text)), "d9");
  await it.write("w", type("‹other›"));
  await it.write(MAIN, type("‹mine›"));
  await it.merge("w", MAIN);
  await it.settle(MAIN, true);
  expect(await it.says(MAIN, "d9")).toEqual(["p1: ‹mine›"]);
  await it.open(MAIN);
  const back = await value(restoreWorld(it.storage, { version: MAIN, seq }));
  expect(await it.says(MAIN, "d9")).toEqual([]);
  // This brings the page back, as the other version has it.
  await it.merge("w", MAIN);
  const listed = [["d9 block:p1", "‹other›", "‹mine›"]];
  expect(await it.listed(MAIN)).toEqual(listed);

  await it.undo(MAIN, back.change);
  expect(await it.says(MAIN, "d9")).toEqual(["p1: ‹other›"]);
  expect(await it.listed(MAIN)).toEqual(listed);
});

describe("Main goes back to before a version was started", () => {
  /** Main wrote "newer" and a paragraph, and `w` was started after that. */
  async function started() {
    const it = await Versions.start();
    const { device, last: seq } = await value(it.storage.sync.place());
    await it.write(MAIN, say("b2", "newer"), add("n", "added"));
    await it.fork("w");
    return { it, moment: { device, seq } };
  }
  for (const [what, back] of [
    [
      "the world",
      (it: Versions, { seq }: { seq: number }) =>
        restoreWorld(it.storage, { version: MAIN, seq }),
    ],
    [
      "a document",
      (it: Versions, entry: { device: string; seq: number }) =>
        restoreMoment(it.storage, { document: "d1", entry }),
    ],
  ] as const)
    for (const [from, into] of [
      ["w", MAIN],
      [MAIN, "w"],
    ] as const)
      test(`by a restore of ${what}, and merging ${from} into ${into} loses nothing`, async () => {
        const { it, moment } = await started();
        await it.open(MAIN);
        await value(back(it, moment));
        expect(await it.has(MAIN, "newer")).toBe(false);
        expect(await value(it.storage.versions.bases("w"))).toEqual([]);

        await it.merge(from, into);
        for (const text of ["newer", "added", "b2"])
          expect(await it.has(into, text)).toBe(true);
        // They agree again, so the next merge goes by that one alone.
        expect(await value(it.storage.versions.bases("w"))).toHaveLength(1);
        await it.merge(into, from);
        for (const text of ["newer", "added", "b2"])
          expect(await it.has(from, text)).toBe(true);
        expect(await it.has(into, "added")).toBe(true);
      });

  test("a backup keeps that its start is in doubt", async () => {
    const { it, moment } = await started();
    await it.open(MAIN);
    await value(restoreWorld(it.storage, { version: MAIN, seq: moment.seq }));
    const text = await value(exportWorld(it.storage, { history: true }));
    const copy = await TRIAL_STORAGES.IndexedDB.open();
    await value(importWorld(copy, text));
    expect(await value(copy.versions.bases("w"))).toEqual([]);
  });
});

test.each([
  "the world",
  "a document",
])("a restore of %s that closes a passage leaves the other version its texts", async (what) => {
  const it = await Versions.start();
  // Main offers another text for a paragraph that the version deletes.
  await it.write(MAIN, (world, at) =>
    edited(world, "annotations", "passage-branches:d1", at, () => ({
      ...branchesRecord([branch("r1", [reading("v1", "‹other›", true)], "v1")]),
      updatedAt: at,
    })),
  );
  await it.write("v", cut("b1"));
  const other = async (id: string) =>
    JSON.stringify((await it.state(id)).annotations).includes("‹other›");
  await it.merge(MAIN, "v");
  expect(await other("v")).toBe(true);
  const { device, last: seq } = await value(it.storage.sync.place());
  await it.write("v", say("b2", "later"));
  await value(
    what === "the world"
      ? restoreWorld(it.storage, { version: "v", seq })
      : restoreMoment(it.storage, { document: "d1", entry: { device, seq } }),
  );
  expect(await other("v")).toBe(false);
  await it.merge("v", MAIN);
  expect(await other(MAIN)).toBe(true);
});

test("only a version and the one it was started from can be merged", async () => {
  const it = await Versions.start();
  await it.fork("w");
  await it.open("w");
  const refused = await mergeVersion(it.storage, "v");
  expect(refused._unsafeUnwrapErr()).toMatchObject({
    kind: "blocked",
    message: expect.stringContaining("Only a version and the one"),
  });
});

/** Two devices that sync Main, and version `v` on the first alone. */
async function devices() {
  const worker = inProcessWorker(undefined, { db: sqliteD1() });
  const device = async () => ({
    storage: await TRIAL_STORAGES.IndexedDB.open(),
    transport: createFetchTransport({ fetch: worker.fetch }),
  });
  const [a, b] = [await device(), await device()];
  await value(a.storage.batch(writesBetween(new Map(), baseWorld())));
  await value(turnOn({ ...a, name: "World" }));
  const world = (await value(listWorlds(a.transport)))[0]?.world ?? "";
  await value(openWorld({ ...b, world }));
  await value(fetchLog(b));
  const write = async (storage: StorageAdapter, edit: Edit) => {
    const { version } = await value(storage.sync.place());
    const now = worldOf(
      (await value(storage.versions.state(version))) as WorldState,
    );
    await value(storage.batch(writesBetween(now, edit(now, clock++))));
  };
  const it = new Versions(a.storage);
  await it.fork("v");
  return { it, a, b, write };
}

test("a rebase of the merge leaves its base as it was", async () => {
  const { it, a, b, write } = await devices();
  await it.write("v", say("b1", "version"));
  const merged = await it.merge("v", MAIN);
  const base = await value(a.storage.versions.bases("v"));
  await write(b.storage, say("b2", "elsewhere"));
  await value(syncWorld(b));
  await value(syncWorld(a));
  expect(await value(a.storage.versions.bases("v"))).toEqual(base);
  expect((await it.says(MAIN)).slice(0, 2)).toEqual([
    "b1: ‹version›",
    "b2: ‹elsewhere›",
  ]);
  // What the other device wrote is a change of Main's since.
  await it.write("v", say("b3", "again"));
  await it.merge("v", MAIN);
  expect(await it.says(MAIN)).toEqual([
    "b1: ‹version›",
    "b2: ‹elsewhere›",
    "c1: ‹c1›",
    "c2: ‹c2›",
    "b3: ‹again›",
  ]);
  await it.undo(MAIN, merged.change);
  await it.merge("v", MAIN);
  expect((await it.says(MAIN))[0]).toBe("b1: ‹version›");
});

describe("what a version brought Main isn't lost from it when another device", () => {
  /** Both devices have what `v` brought Main, and `was` is from before. */
  async function brought() {
    const all = await devices();
    const { it, a, b } = all;
    const was = (await value(b.storage.sync.place())).last;
    await it.write("v", say("b1", "version"), add("n", "added"));
    await it.merge("v", MAIN);
    await value(syncWorld(a));
    await value(syncWorld(b));
    return { ...all, was };
  }
  const arrive = async ({ it, a, b }: Awaited<ReturnType<typeof devices>>) => {
    await value(syncWorld(b));
    await it.open(MAIN);
    await value(syncWorld(a));
  };
  const isKept = async (it: Versions) => {
    expect(await it.has(MAIN, "version")).toBe(false);
    await it.merge(MAIN, "v");
    expect(await it.has("v", "version")).toBe(true);
    expect(await it.has("v", "added")).toBe(true);
  };

  test("goes back to before it", async () => {
    const all = await brought();
    const { storage } = all.b;
    await value(restoreWorld(storage, { version: MAIN, seq: all.was }));
    await arrive(all);
    expect((await all.it.bases()).map(({ inDoubt }) => inDoubt)).toEqual([
      true,
    ]);
    await isKept(all.it);
  });

  test("undoes going forward to it", async () => {
    const all = await brought();
    const { storage } = all.b;
    const { change } = await value(
      restoreWorld(storage, { version: MAIN, seq: all.was }),
    );
    const back = await value(undoChange(storage, change as string));
    await arrive(all);
    // Only the undo that takes it back again comes after a merge here.
    await all.it.merge("v", MAIN);
    await value(syncWorld(all.a));
    await value(syncWorld(all.b));
    await value(undoChange(storage, back.change as string));
    await arrive(all);
    await isKept(all.it);
  });

  test("writes and undoes an edit, which leaves the base sure", async () => {
    const all = await brought();
    await all.write(all.b.storage, say("b2", "elsewhere"));
    const [edit] = (await value(all.b.storage.history.changes())).changes;
    await value(undoChange(all.b.storage, edit?.id as string));
    await arrive(all);
    expect((await all.it.bases()).map(({ inDoubt }) => inDoubt)).toEqual([
      undefined,
    ]);
  });
});

describe("a version started from a moment that its source has gone back past", () => {
  for (const [name, back] of [
    [
      "by a restore",
      async (it: Versions, seq: number) => {
        await value(restoreWorld(it.storage, { version: MAIN, seq }));
      },
    ],
    [
      "by undoing a merge",
      async (it: Versions) => {
        const [merge] = (await value(it.storage.history.changes())).changes;
        await it.undo(MAIN, merge?.id ?? null);
      },
    ],
  ] as const)
    test(`${name}, keeps what the moment had`, async () => {
      const it = await Versions.start();
      const { last: before } = await value(it.storage.sync.place());
      await it.write("v", say("b1", "newer"), add("n", "added"));
      await it.merge("v", MAIN);
      const { last: seq } = await value(it.storage.sync.place());
      await back(it, before);
      expect(await it.has(MAIN, "newer")).toBe(false);
      await value(
        it.storage.versions.create({
          id: "w",
          name: "w",
          from: { version: MAIN, seq },
        }),
      );
      await it.merge(MAIN, "w");
      expect(await it.has("w", "newer")).toBe(true);
      expect(await it.has("w", "added")).toBe(true);
    });

  test("only by edits, takes those in", async () => {
    const it = await Versions.start();
    const seq = await it.write(MAIN, say("b1", "older"));
    await it.write(MAIN, say("b1", "newer"));
    await value(
      it.storage.versions.create({
        id: "w",
        name: "w",
        from: { version: MAIN, seq },
      }),
    );
    await it.merge(MAIN, "w");
    expect((await it.says("w"))[0]).toBe("b1: ‹newer›");
    expect(await it.listed("w")).toEqual([]);
  });
});

test("a backup without a merge is read by the build before this one", async () => {
  const it = await Versions.start();
  const versionOf = async () =>
    JSON.parse(await value(exportWorld(it.storage, { history: true })));
  expect((await versionOf()).version).toBe(8);
  await it.write("v", say("b1", "version"));
  const { change } = await it.merge("v", MAIN);
  const file = await versionOf();
  expect(file.version).toBe(9);
  // A base whose state is missing would merge from the wrong place.
  file.history.bases = [];
  expect(readWorldFile(JSON.stringify(file)).isErr()).toBe(true);
  const { versions } = await value(it.storage.versions.list());
  expect(versions.map((each) => basesOf(each))).toMatchObject([
    ["start"],
    [{ into: MAIN }],
  ]);
  // Undone, its base is in doubt and still kept.
  await it.undo(MAIN, change);
  const later = await versionOf();
  expect(later.history.bases).toHaveLength(1);
  expect(later.version).toBe(9);
});

test("a merge that fails halfway leaves neither its changes nor its base", async () => {
  const { open, tear } = TRIAL_STORAGES.IndexedDB;
  const storage = await open();
  await value(storage.batch(writesBetween(new Map(), baseWorld())));
  const it = await Versions.start(storage);
  await it.write("v", say("b1", "version"));
  await it.open(MAIN);
  const before = await it.state(MAIN);
  for (const nth of [1, 3, 8]) {
    tear?.(storage, nth);
    expect((await mergeVersion(storage, "v")).isErr()).toBe(true);
    expect(await it.state(MAIN)).toEqual(before);
    expect(await it.bases()).toEqual([]);
  }
  await it.merge("v", MAIN);
  expect(await it.bases()).toHaveLength(1);
});

// `bun scripts/merge-trial.ts` makes longer runs.
test("versions lose nothing in any run of edits and merges", async () => {
  let listing = 0;
  for (let seed = 1; seed <= 60; seed++)
    listing += (await mergeTrial(seed, 900)).listing;
  // A change to the steps could leave the hard cases out unnoticed. Half of
  // the runs start the versions late, with little to clash by then.
  expect(listing).toBeGreaterThan(25);
  for (let seed = 1; seed <= 60; seed++)
    await mergeTrial(seed, 900, { only: DELETIONS });
}, 60_000);

test("nor on real storage, with undo, restore and new device IDs", async () => {
  const { open } = TRIAL_STORAGES.IndexedDB;
  for (let seed = 1; seed <= 3; seed++) await mergeTrial(seed, 240, { open });
}, 60_000);
