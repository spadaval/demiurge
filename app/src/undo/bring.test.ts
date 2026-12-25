/**
 * Bringing one change of a version into another (docs/rebuild/history.md,
 * "Bringing one change across"). `merge-trial.ts` has the random runs.
 */
import { describe, expect, test } from "bun:test";
import {
  type ChangeOrigin,
  type HistoryEntry,
  MODEL_SETTINGS_KEY,
} from "../storage/change-log";
import { recordedAs } from "../storage/origin";
import { TRIAL_STORAGES } from "../storage/trial-storage";
import { broughtId, goesBack, MAIN } from "../storage/versions";
import { exportWorld, importWorld } from "../storage/world-file";
import { writesBetween } from "../sync/combine/stored-trial";
import {
  baseWorld,
  documentRecord,
  edited,
  type Json,
  messageAt,
  paragraph,
  sceneRecord,
  topicRecord,
} from "../sync/combine/trial-world";
import {
  changesBetween,
  nameOf,
  replay,
  type World,
  worldOf,
} from "../sync/combine/world";
import {
  agentWrites,
  dismissedMarks,
  dismissMarks,
  marksOn,
} from "./agent-marks";
import { aroundChange, bringChange, isOffered } from "./bring";
import {
  add,
  addScene,
  content,
  cut,
  cutDocument,
  type Edit,
  say,
  tick,
  Versions,
  value,
} from "./test-versions";
import { loadStayed } from "./undo";
import { makeMain, restoreWorld } from "./world";

const RUN = "agent-run:s/1";
const turn = (run = 1): ChangeOrigin => ({
  who: "agent",
  change: `agent-run:s/${run}`,
  why: { session: "s" },
});

/** Writes in version `id` as `origin`, in one entry. */
async function write(
  it: Versions,
  id: string,
  origin: ChangeOrigin,
  ...edits: Edit[]
) {
  await it.open(id);
  const before = worldOf(await it.state(id));
  const next = edits.reduce((world, edit) => edit(world, tick()), before);
  await value(
    recordedAs(it.storage, origin).batch(writesBetween(before, next)),
  );
}
async function bring(it: Versions, from: string, into: string, change = RUN) {
  await it.open(into);
  return value(bringChange(it.storage, { version: from, change }));
}
async function refusal(
  it: Versions,
  from: string,
  into: string,
  change: string,
) {
  await it.open(into);
  const before = [await it.state(into), await value(it.storage.sync.place())];
  const refused = await bringChange(it.storage, { version: from, change });
  expect([await it.state(into), await value(it.storage.sync.place())]).toEqual(
    before,
  );
  return refused._unsafeUnwrapErr();
}
async function latest(it: Versions, id: string) {
  const { changes } = await value(it.storage.history.changes({ version: id }));
  const [change] = changes;
  if (!change) throw new Error("no change");
  return change;
}

const ALL = ["b1: ‹b1›", "b2: ‹b2›", "c1: ‹c1›", "c2: ‹c2›", "b3: ‹b3›"];
const but = (...changed: string[]) =>
  ALL.map(
    (line) => changed.find((c) => c.slice(0, 3) === line.slice(0, 3)) ?? line,
  );
const order = async (it: Versions, id: string) =>
  (await it.state(id)).storyRecords.find(({ id }) => id === "sceneOrder")
    ?.data as string[];

describe.each([
  ["a version into Main", MAIN, "v"],
  ["Main into a version", "v", MAIN],
])("one change of %s", (_, into, from) => {
  test("of several turns, one comes with its author, its request and an Undo of its own", async () => {
    const it = await Versions.start();
    await write(it, from, turn(1), say("b1", "one"));
    await write(it, from, turn(2), say("b2", "two"), add("n", "two"));
    await write(it, from, turn(3), say("b3", "three"));
    const before = await it.state(from);
    const done = await bring(it, from, into, "agent-run:s/2");
    expect(done).toMatchObject({ outcome: "undone", listed: 0, stayed: [] });
    expect(await it.says(into)).toEqual([...but("b2: ‹two›"), "n: ‹two›"]);
    expect(await it.state(from)).toEqual(before);
    const made = await latest(it, into);
    expect(made).toMatchObject({
      id: done.change as string,
      who: "agent",
      why: { session: "s", fromVersion: from, fromChange: "agent-run:s/2" },
      entries: 1,
    });
    expect(made.id).not.toBe("agent-run:s/2");
    await it.write(into, say("b3", "since"));
    expect((await it.undo(into, done.change)).stayed).toEqual([]);
    expect(await it.says(into)).toEqual(but("b3: ‹since›"));
    expect(await it.state(from)).toEqual(before);
  });

  test("what it wrote over is listed, and twice is as once", async () => {
    const it = await Versions.start();
    await write(it, from, turn(), say("b1", "turn"));
    await it.write(into, say("b1", "mine"));
    expect((await bring(it, from, into)).listed).toBe(1);
    const listed = [["d1 block:b1", "‹turn›", "‹mine›"]];
    expect(await it.says(into)).toEqual(but("b1: ‹turn›"));
    expect(await it.listed(into)).toEqual(listed);
    expect(await bring(it, from, into)).toMatchObject({
      outcome: "already",
      change: null,
    });
    // Edited since, it is written over again, and still nothing is lost.
    await it.write(into, say("b1", "later"));
    await bring(it, from, into);
    expect(await it.listed(into)).toEqual([[...(listed[0] ?? []), "‹later›"]]);
  });

  test("a part the open version deleted is there again, and the deletion is listed once", async () => {
    const it = await Versions.start();
    await write(it, from, turn(), say("b1", "turn"), cut("b2"));
    await it.write(into, cut("b1"), say("b2", "mine"));
    await bring(it, from, into);
    expect((await it.says(into)).sort()).toEqual(
      but("b1: ‹turn›", "b2: ‹mine›").sort(),
    );
    const listed = [
      ["d1 block:b1", "‹turn›", "deleted"],
      ["d1 block:b2", "‹mine›", "deleted"],
    ];
    expect((await it.listed(into)).sort()).toEqual(listed);
    expect((await bring(it, from, into)).outcome).toBe("already");
  });

  test("paragraphs and scenes go in beside those added since", async () => {
    const it = await Versions.start();
    await write(it, from, turn(), add("n1", "turn"), addScene("t1"));
    await it.write(into, add("n2", "mine"), addScene("t2"));
    await bring(it, from, into);
    expect((await it.says(into)).slice(5).sort()).toEqual([
      "n1: ‹turn›",
      "n2: ‹mine›",
    ]);
    expect([...(await order(it, into))].sort()).toEqual(
      ["s1", "s2", "s3", "s4", "t1", "t2"].sort(),
    );
    expect(await it.listed(into)).toEqual([]);
  });

  test("a turn of several entries comes whole, without what was written in between", async () => {
    const it = await Versions.start();
    await write(it, from, turn(), say("b1", "draft"), add("n1", "kept"));
    await write(it, from, turn(), say("b2", "turn"));
    await it.write(from, say("b3", "between"), add("w", "between"));
    await it.write(from, say("b1", "over it"));
    await write(it, from, turn(), say("b1", "last"), add("n2", "last"));
    await it.write(into, add("m", "mine"));
    await bring(it, from, into);
    const says = await it.says(into);
    expect(says.slice(0, 5)).toEqual(but("b1: ‹last›", "b2: ‹turn›"));
    expect(says.slice(5).sort()).toEqual([
      "m: ‹mine›",
      "n1: ‹kept›",
      "n2: ‹last›",
    ]);
    expect(await it.listed(into)).toEqual([]);
    expect((await bring(it, from, into)).outcome).toBe("already");
  });

  test("merging the two afterwards lists none of it again and loses none", async () => {
    for (const [first, second] of [
      [from, into],
      [into, from],
    ] as const) {
      const it = await Versions.start();
      await write(
        it,
        from,
        turn(),
        say("b1", "turn"),
        add("n", "turn"),
        cut("b2"),
        addScene("t1"),
      );
      await it.write(from, say("b3", "theirs"));
      await it.write(into, add("m", "mine"));
      await bring(it, from, into);
      const all = ["b1: ‹turn›", "c1: ‹c1›", "c2: ‹c2›", "b3: ‹theirs›"];
      for (const [a, b] of [
        [first, second],
        [second, first],
      ] as const) {
        await it.merge(a, b);
        const says = await it.says(b);
        expect(says.slice(0, 4)).toEqual(all);
        const added = b === into || a === into ? ["m: ‹mine›"] : [];
        expect(says.slice(4).sort()).toEqual([...added, "n: ‹turn›"]);
        expect(await order(it, b)).toEqual(["s1", "s2", "s3", "s4", "t1"]);
        expect(await it.listed(b)).toEqual([]);
      }
    }
  });

  test("undoing it after a merge doesn't take the text from the version that wrote it", async () => {
    for (const [a, b] of [
      [from, into],
      [into, from],
    ] as const) {
      const it = await Versions.start();
      await write(it, from, turn(), say("b1", "turn"), add("n", "added"));
      const { change } = await bring(it, from, into);
      await it.merge(a, b);
      await it.undo(into, change);
      expect(await it.has(into, "turn")).toBe(false);
      await it.merge(into, from);
      expect(await it.has(from, "turn")).toBe(true);
      expect(await it.has(from, "added")).toBe(true);
    }
  });

  test("done again after its listing was dismissed, it lists what it writes over", async () => {
    const it = await Versions.start();
    await write(it, from, turn(), say("b1", "turn"));
    await it.write(into, say("b1", "mine"));
    const { change } = await bring(it, from, into);
    const undone = await it.undo(into, change);
    await it.settle(into, false);
    expect(await it.listed(into)).toEqual([]);
    await it.undo(into, undone.change);
    expect(await it.listed(into)).toEqual([
      ["d1 block:b1", "‹turn›", "‹mine›"],
    ]);
  });

  test("the lists of the two versions stay their own", async () => {
    const it = await Versions.start();
    await it.write(into, say("b1", "mine"));
    await it.write(from, say("b1", "theirs"));
    await it.merge(into, from);
    await write(it, from, turn(), say("b2", "turn"));
    await bring(it, from, into);
    expect(await it.listed(into)).toEqual([]);
    expect(await it.says(into)).toEqual(but("b1: ‹mine›", "b2: ‹turn›"));
    expect(await it.listed(from)).toHaveLength(1);
  });
});

// Seeds 210063 and 300163 of the trial's rule, with deletions and 900 steps.
test.each([
  ["dismissed", false],
  ["taken and written over", true],
])("a text it wrote over and that was %s stays off the list when its document is then deleted", async (_, take) => {
  const it = await Versions.start();
  // So that what is brought clashes with what the version began with.
  await it.write(MAIN, say("b1", "older"));
  await write(it, MAIN, turn(), say("b1", "turn"));
  await bring(it, MAIN, "v");
  expect(await it.listed("v")).toEqual([["d1 block:b1", "‹turn›", "‹b1›"]]);
  await it.settle("v", take);
  if (take) await it.write("v", say("b1", "other"));
  await it.write("v", cutDocument("d1"));
  await it.write(MAIN, say("b1", "since"));
  await it.merge("v", MAIN);
  expect(await it.says(MAIN)).toEqual(but("b1: ‹since›"));
  expect(await it.listed(MAIN)).toEqual([["d1", "there", "deleted"]]);
});

test("the agent's prose is marked in both, and each version's mark is its own", async () => {
  const it = await Versions.start();
  await write(it, "v", turn(), say("b1", "turn"));
  const marks = async (id: string) => {
    await it.open(id);
    const writes = await agentWrites(it.storage, "d1");
    if ("kind" in writes) throw new Error("unread");
    const document = (await it.state(id)).documents.find((d) => d.id === "d1");
    return marksOn(
      document?.content as Json[],
      writes,
      await value(dismissedMarks(it.storage, "d1")),
    );
  };
  await it.open("v");
  await dismissMarks(it.storage, "d1", [{ block: "b1", change: RUN }], 1);
  const { change } = await bring(it, "v", MAIN);
  const mine = [{ block: "b1", change: change as string }];
  expect(await marks(MAIN)).toEqual(mine);
  expect(await marks("v")).toEqual([]);
  await it.undo(MAIN, change);
  expect(await marks(MAIN)).toEqual([]);
  // The other way round.
  const next = await bring(it, "v", MAIN);
  await it.open("v");
  await write(it, "v", turn(2), say("b2", "turn"));
  const last = await bring(it, "v", MAIN, "agent-run:s/2");
  await dismissMarks(
    it.storage,
    "d1",
    [{ block: "b2", change: last.change as string }],
    2,
  );
  expect(await marks(MAIN)).toEqual([
    { block: "b1", change: next.change as string },
  ]);
  expect(await marks("v")).toEqual([{ block: "b2", change: "agent-run:s/2" }]);
});

test("undoing the change and what was brought don't touch each other", async () => {
  const it = await Versions.start();
  await write(it, "v", turn(), say("b1", "turn"), say("b2", "turn"));
  await it.write("v", say("b2", "since"));
  const { change } = await bring(it, "v", MAIN);
  await it.write(MAIN, say("b1", "since"));
  const there = await it.undo("v", RUN);
  const here = await it.undo(MAIN, change);
  expect((await it.says("v")).slice(0, 2)).toEqual(["b1: ‹b1›", "b2: ‹since›"]);
  expect((await it.says(MAIN)).slice(0, 2)).toEqual([
    "b1: ‹since›",
    "b2: ‹b2›",
  ]);
  const stayed = async (id: string, undo: string | null) => {
    await it.open(id);
    return (await value(loadStayed(it.storage, undo as string))).map(
      ({ part }) => part,
    );
  };
  expect(await stayed("v", there.change)).toEqual(["block:b2"]);
  expect(await stayed(MAIN, here.change)).toEqual(["block:b1"]);
});

describe("is refused, and nothing changes:", () => {
  test("a start, a merge, a restore, Use as Main and undoing one of those", async () => {
    const it = await Versions.start();
    const { last: seq } = await value(it.storage.sync.place());
    const start = (await value(it.storage.history.starts())).find(
      ({ version }) => version === "v",
    );
    expect(await refusal(it, "v", MAIN, start?.change as string)).toMatchObject(
      { kind: "blocked" },
    );
    await it.write("v", say("b1", "v"));
    const merged = await it.merge("v", MAIN);
    const undone = await it.undo(MAIN, merged.change);
    const restored = await value(
      restoreWorld(it.storage, { version: "v", seq: seq + 1 }),
    );
    const used = await value(makeMain(it.storage, "v"));
    for (const { change } of [merged, undone, restored, used])
      if (change)
        expect(await refusal(it, MAIN, "v", change)).toMatchObject({
          kind: "blocked",
        });
    // Undoing an edit is an edit.
    await write(it, "v", turn(), say("b2", "turn"));
    const back = await it.undo("v", RUN);
    expect((await bring(it, "v", MAIN, back.change as string)).outcome).toBe(
      "already",
    );
  });

  test("a switch of version, one of the open version and one that isn't there", async () => {
    const it = await Versions.start();
    await write(it, "v", turn(), say("b1", "turn"));
    const log = await value(it.storage.history.log());
    const checkout = log.find(({ kind }) => kind === "checkout");
    if (checkout)
      expect(
        (await refusal(it, checkout.version, MAIN, checkout.change)).kind,
      ).toMatch(/no_change|blocked/);
    expect(await refusal(it, "v", "v", RUN)).toMatchObject({ kind: "blocked" });
    expect(await refusal(it, "v", MAIN, "none")).toMatchObject({
      kind: "no_change",
    });
    expect(await refusal(it, "gone", MAIN, RUN)).toMatchObject({
      kind: "blocked",
    });
  });

  const scene =
    (id: string, document: string): Edit =>
    (world, at) =>
      edited(
        edited(addScene(id)(world, at), "documents", document, at, () =>
          documentRecord(document, "", [paragraph("p", "‹first›")]),
        ),
        "storyRecords",
        `scene/${id}`,
        at,
        () => ({ ...sceneRecord(id, { documentId: document }) }),
      );
  const rewrite = content(
    (blocks) => blocks.map(() => paragraph("p", "‹second›")),
    "d9",
  );

  test("one that writes in a scene another change made", async () => {
    const it = await Versions.start();
    await write(it, "v", turn(1), scene("t", "d9"));
    await write(it, "v", turn(2), rewrite);
    expect(await refusal(it, "v", MAIN, "agent-run:s/2")).toMatchObject({
      message: expect.stringContaining("Bring in the change that made it"),
    });
    await bring(it, "v", MAIN, "agent-run:s/1");
    await bring(it, "v", MAIN, "agent-run:s/2");
    expect(await it.says(MAIN, "d9")).toEqual(["p: ‹second›"]);
    expect(await it.listed(MAIN)).toEqual([]);
  });

  test("one that takes out what the open version still uses", async () => {
    const it = await Versions.start();
    const own =
      (documentId?: string): Edit =>
      (world, at) =>
        edited(world, "storyRecords", "scene/s1", at, () => ({
          ...sceneRecord("s1", documentId ? { documentId } : {}),
          updatedAt: at,
        }));
    await write(it, "v", turn(), (world, at) =>
      edited(world, "documents", "d1", at, () => undefined),
    );
    await it.write(MAIN, own("d1"));
    expect(await refusal(it, "v", MAIN, RUN)).toMatchObject({
      message: expect.stringContaining("still uses"),
    });
  });

  test("one written over what this device's log doesn't have", async () => {
    const it = await Versions.start();
    await write(it, "v", turn(), say("b1", "turn"));
    const { storage } = it;
    const { worldAt } = storage.history;
    const history = {
      ...storage.history,
      worldAt: (options: Parameters<typeof worldAt>[0]) =>
        storage.history.worldAt(options).map(
          (state) =>
            state && {
              ...state,
              documents: state.documents.map((d) => ({ ...d, updatedAt: 7 })),
            },
        ),
    };
    await it.open(MAIN);
    const before = await it.state(MAIN);
    const lacking = Object.assign(Object.create(storage), { history });
    const refused = await bringChange(lacking, { version: "v", change: RUN });
    expect(refused._unsafeUnwrapErr()).toMatchObject({
      message: expect.stringContaining("can't tell"),
    });
    expect(await it.state(MAIN)).toEqual(before);
  });
});

test("nor one written over a paragraph that arrived without the log saying so", () => {
  const start = baseWorld();
  const made = (change: string, from: World, ...edits: Edit[]) => {
    const to = edits.reduce((world, edit) => edit(world, tick()), from);
    const records = changesBetween(from, to);
    const entry: HistoryEntry = {
      kind: "edit",
      device: "d",
      seq: 1,
      change,
      version: "v",
      at: 0,
      records,
      links: [],
    };
    return { to, entry };
  };
  // Another device's b1 is there, and this log has only what came after it.
  const pulled = say("b1", "elsewhere")(start, tick());
  const first = made("c1", pulled, say("b2", "one"));
  const second = made("c2", first.to, say("b1", "two"));
  const third = made("c3", first.to, say("b2", "two"));
  const known = replay(start, [first.entry]);
  const around = ({ entry }: typeof first, from: World) =>
    aroundChange(from, [entry], () => true);
  expect(around(first, start)).toBeNull();
  expect(around(second, known)).toBeNull();
  expect(around(third, known)).not.toBeNull();

  // Nor one that deletes a record another device had taken something from.
  const drop = made("c4", known, cutDocument("d1"));
  expect(around(drop, known)).not.toBeNull();
  const untitled = edited(known, "documents", "d1", tick(), (record) => {
    const { title: _, ...rest } = record;
    return rest;
  });
  const partial = made("c5", untitled, cutDocument("d1"));
  const at = known.get(nameOf("documents", "d1"))?.at ?? null;
  const records = partial.entry.records.map((r) => ({ ...r, before: at }));
  expect(
    around({ ...partial, entry: { ...partial.entry, records } }, known),
  ).toBeNull();
});

test("the turn's conversation comes along, and what the app keeps for itself doesn't", async () => {
  const it = await Versions.start();
  const { storage } = it;
  await it.open("v");
  await value(
    storage.agentRecords.save({
      id: MODEL_SETTINGS_KEY,
      sessionId: "story-identities/settings",
      kind: "model-settings",
      data: { text: "there" },
      updatedAt: 1,
    }),
  );
  await value(
    recordedAs(storage, turn()).batch([
      { kind: "saveTalkRecord", record: messageAt(3, "‹m3›") },
      { kind: "saveTalkRecord", record: topicRecord(3) },
    ] as never),
  );
  await write(it, "v", turn(), say("b1", "turn"));
  const before = await it.state(MAIN);
  await bring(it, "v", MAIN);
  const after = await it.state(MAIN);
  expect(after.agentRecords).toEqual(before.agentRecords);
  expect(after.talkRecords.map(({ id }) => id)).toContain(messageAt(3, "").id);
  expect((await bring(it, "v", MAIN)).outcome).toBe("already");
});

test("a brought change goes on to a third version, and through a backup", async () => {
  const it = await Versions.start();
  await it.fork("w");
  await write(it, "v", turn(), say("b1", "turn"));
  const { change } = await bring(it, "v", MAIN);
  const next = await bring(it, MAIN, "w", change as string);
  expect(await it.says("w")).toEqual(but("b1: ‹turn›"));
  expect((await latest(it, "w")).why).toEqual({
    session: "s",
    fromVersion: "v",
    fromChange: RUN,
  });
  const copy = new Versions(await TRIAL_STORAGES.IndexedDB.open());
  const text = await value(exportWorld(it.storage, { history: true }));
  await value(importWorld(copy.storage, text));
  expect(await latest(copy, "w")).toMatchObject({ id: next.change as string });
  await copy.undo("w", next.change);
  expect(await copy.says("w")).toEqual(ALL);
});

test("one that fails halfway leaves nothing", async () => {
  const it = await Versions.start();
  const { tear } = TRIAL_STORAGES.IndexedDB;
  await write(it, "v", turn(), say("b1", "turn"), add("n", "turn"));
  await it.open(MAIN);
  const before = await it.state(MAIN);
  for (const nth of [1, 3]) {
    tear?.(it.storage, nth);
    const done = await bringChange(it.storage, { version: "v", change: RUN });
    expect(done.isErr()).toBe(true);
    expect(await it.state(MAIN)).toEqual(before);
  }
});

test("a turn that ended by saving something as it was is found, and one that did only that brings nothing", async () => {
  const it = await Versions.start();
  const again: Edit = (world, at) =>
    new Map(
      [...world].map(([name, held]) => [
        name,
        held.collection === "documents" ? { ...held, at } : held,
      ]),
    );
  await write(it, "v", turn(), say("b1", "turn"));
  await write(it, "v", { who: "writer" }, say("b2", "writer"));
  await write(it, "v", turn(), again);
  await write(it, "v", turn(2), again);
  await bring(it, "v", MAIN);
  expect(await it.says(MAIN)).toEqual(but("b1: ‹turn›"));
  const from = { version: "v", change: "agent-run:s/2" };
  expect(await value(bringChange(it.storage, from))).toMatchObject({
    outcome: "already",
    change: null,
  });
});

test("received from another device, only undoing one goes back", () => {
  const id = broughtId("1", RUN);
  const label = () => null;
  expect(goesBack([{ id, label: null }], label)).toBe(false);
  expect(goesBack([{ id: `undo/1/${id}`, label: null }], label)).toBe(true);
  expect(goesBack([{ id: `undo/1/${RUN}`, label: null }], label)).toBe(false);
});

describe("a brought change, brought onward, is the change that was first made", () => {
  test("to where the version it is brought from had its text from", async () => {
    const it = await Versions.start();
    await it.fork("w");
    await write(it, "v", turn(), say("b1", "turn"));
    await it.write(MAIN, say("b1", "newer"));
    await it.merge(MAIN, "w");
    const { change } = await bring(it, "v", "w");
    const listed = [["d1 block:b1", "‹turn›", "‹newer›"]];
    expect(await it.listed("w")).toEqual(listed);
    const on = await bring(it, "w", MAIN, change as string);
    expect(on).toMatchObject({ outcome: "undone", listed: 1 });
    expect(await it.says(MAIN)).toEqual(but("b1: ‹turn›"));
    expect(await it.listed(MAIN)).toEqual(listed);
    // It says where it was made, and coming from there it is the same change.
    expect((await latest(it, MAIN)).why).toEqual({
      session: "s",
      fromVersion: "v",
      fromChange: RUN,
    });
    expect((await bring(it, "v", MAIN)).outcome).toBe("already");
  });

  test("between two versions that began with the same text, with no merge", async () => {
    const it = await Versions.start();
    await write(it, "v", turn(), say("b1", "turn"));
    await it.write(MAIN, say("b1", "newer"));
    await it.fork("w");
    await it.fork("x");
    const { change } = await bring(it, "v", "w");
    await bring(it, "w", "x", change as string);
    expect(await it.says("x")).toEqual(but("b1: ‹turn›"));
    expect(await it.listed("x")).toEqual([
      ["d1 block:b1", "‹turn›", "‹newer›"],
    ]);
  });

  test("not back into the version it was made in", async () => {
    const it = await Versions.start();
    await write(it, MAIN, turn(), say("b1", "old"));
    await it.write(MAIN, say("b1", "newer"));
    await it.write("v", say("b1", "newer"));
    const { change } = await bring(it, MAIN, "v");
    expect(await it.says("v")).toEqual(but("b1: ‹old›"));
    expect(await refusal(it, "v", MAIN, change as string)).toEqual({
      kind: "blocked",
      message: "That change was made in this version, so it is already here.",
    });
    const other = await Versions.start();
    await write(other, MAIN, turn(), say("b1", "old"));
    const copy = await bring(other, MAIN, "v");
    await other.undo(MAIN, RUN);
    expect(await refusal(other, "v", MAIN, copy.change as string)).toEqual({
      kind: "blocked",
      message:
        "That change was made in this version and undone here. Use Redo beside it instead.",
    });
  });
});

test("what is sure to be refused isn't offered", () => {
  const offered = (id: string, label: string | null = null) =>
    isOffered({ id, who: "writer", label });
  const copy = broughtId("1", RUN);
  expect([RUN, `undo/1/${RUN}`, copy].map((id) => offered(id))).toEqual([
    true,
    true,
    true,
  ]);
  expect(offered("world/1", "mergeVersion")).toBe(false);
  expect(offered("undo/1/world/1")).toBe(false);
  expect(offered(`undo/1/${copy}`)).toBe(false);
});

test("a change from before the version began writes nothing, or lists what it writes over", async () => {
  const it = await Versions.start();
  await write(it, MAIN, turn(), say("b1", "turn"));
  await it.fork("w");
  expect((await bring(it, MAIN, "w")).outcome).toBe("already");
  await it.write("w", say("b1", "mine"));
  expect((await bring(it, MAIN, "w")).listed).toBe(1);
  expect(await it.listed("w")).toEqual([["d1 block:b1", "‹turn›", "‹mine›"]]);
});
