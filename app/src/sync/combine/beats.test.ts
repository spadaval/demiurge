/**
 * Devices that change a scene's beats apart, before, while and after they
 * become records (`./beats.ts`), through the store's own writes.
 */
import { describe, expect, test } from "bun:test";
import { emptyWorld } from "~/storage/contract";
import { createMemoryStorage } from "~/storage/memory";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import {
  beatsAnnotationId,
  loadBeats,
  type OutlineBeat,
  PASSAGE_BEATS_KIND,
} from "~/story/beats-migration";
import {
  addSceneWithDocument,
  loadStory,
  saveActiveDocumentWrites,
} from "~/story/store";
import { beatsOfScene } from "~/story/story";
import { openConflict } from "./merge";
import { ModelDevice, ModelServer } from "./model";
import { stateOfWorld, type World, worldOf } from "./world";

type Anchors = Record<string, string | null>;
interface Outline {
  readonly beats: readonly OutlineBeat[];
  readonly anchors: Anchors;
}
type Edit = (outline: Outline) => Outline;

const beat = (id: string, more: Partial<OutlineBeat> = {}): OutlineBeat => ({
  id,
  name: id,
  summary: "",
  purpose: "",
  learns: "",
  holdsBack: "",
  createdAt: 1,
  updatedAt: 1,
  ...more,
});
const p = (id: string) => ({ type: "p", id, children: [{ text: id }] });
const annotation = ({ beats, anchors }: Outline, at: number) => ({
  id: beatsAnnotationId("s"),
  documentId: "s",
  kind: PASSAGE_BEATS_KIND,
  data: { version: 1, beats, anchors } as unknown as JsonValue,
  updatedAt: at,
});

const opened = async (world: World): Promise<StorageAdapter> => {
  const storage = createMemoryStorage();
  (
    await storage.restore({ ...emptyWorld, ...stateOfWorld(world) })
  )._unsafeUnwrap();
  return storage;
};
const read = async (storage: StorageAdapter): Promise<Outline> => {
  const story = (await loadBeats(storage, loadStory))._unsafeUnwrap();
  const kept = await storage.annotations.load(beatsAnnotationId("s"));
  const data = kept.map(({ data }) => data as unknown as Outline);
  return {
    beats: beatsOfScene(story, "s").map(({ sceneId: _, ...own }) => own),
    anchors: data.map(({ anchors }) => anchors).unwrapOr({}),
  };
};
const states = async (storage: StorageAdapter) => {
  const { active } = (await storage.versions.list())._unsafeUnwrap();
  const state = (await storage.versions.state(active))._unsafeUnwrap();
  if (!state) throw new Error("no state");
  return worldOf(state);
};

let clock = 100;
/** As a build saved it from before beats were records. */
const old = (edit: Edit) => async (device: ModelDevice) => {
  const storage = await opened(device.world);
  const made = edit(await read(storage));
  // That build wrote every field, empty or not.
  const next = {
    ...made,
    beats: made.beats.map((one) => ({ ...beat(""), ...one })),
  };
  clock += 1;
  (await storage.annotations.save(annotation(next, clock)))._unsafeUnwrap();
  device.save(await states(storage), clock);
};
/** As an open editor of this build saves it. */
const now = (edit: Edit) => async (device: ModelDevice) => {
  const storage = await opened(device.world);
  const was = await read(storage);
  const next = edit(was);
  clock += 1;
  (
    await saveActiveDocumentWrites(
      storage,
      "s",
      [{ kind: "saveAnnotation", record: annotation(next, clock) }],
      { base: was.beats, outline: next.beats },
    )
  )._unsafeUnwrap();
  device.save(await states(storage), clock);
};
type Step = (device: ModelDevice) => Promise<void>;

const add =
  (id: string, at?: number): Edit =>
  ({ beats, anchors }) => {
    const next = [...beats];
    next.splice(at ?? next.length, 0, beat(id));
    return { beats: next, anchors };
  };
const remove =
  (id: string): Edit =>
  ({ beats, anchors }) => ({
    beats: beats.filter((one) => one.id !== id),
    anchors: Object.fromEntries(
      Object.entries(anchors).map(([p, on]) => [p, on === id ? null : on]),
    ),
  });
const change =
  (id: string, more: Partial<OutlineBeat>): Edit =>
  ({ beats, anchors }) => ({
    beats: beats.map((one) =>
      one.id === id ? { ...one, ...more, updatedAt: clock } : one,
    ),
    anchors,
  });
const order =
  (...ids: string[]): Edit =>
  ({ beats, anchors }) => ({
    beats: ids.flatMap((id) => beats.find((one) => one.id === id) ?? []),
    anchors,
  });

const began = async (outline: Outline) => {
  const storage = createMemoryStorage();
  (
    await addSceneWithDocument(storage, {
      id: "s",
      title: "s",
      content: [p("a"), p("b"), p("c")],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  (await storage.annotations.save(annotation(outline, 1)))._unsafeUnwrap();
  return states(storage);
};
const xyz: Outline = {
  beats: [beat("x"), beat("y"), beat("z")],
  anchors: { a: "x", b: "y", c: "z" },
};

const sync = (server: ModelServer, device: ModelDevice) => {
  for (let tries = 0; tries < 9; tries++) {
    device.take(server.pull(device.agreed.rev), ++clock);
    const push = device.build();
    if (!push) return;
    const answer = server.push(push);
    device.hear(push, answer);
    if (answer.kind === "taken") return;
  }
};

/** Two devices each do their steps apart, and then sync in this order. */
async function apart(
  start: Outline,
  one: readonly Step[],
  other: readonly Step[],
  otherFirst: boolean,
) {
  const world = await began(start);
  const server = new ModelServer(world);
  const [a, b] = [new ModelDevice("a", world), new ModelDevice("b", world)];
  for (const step of one) await step(a);
  for (const step of other) await step(b);
  const turns = otherFirst ? [b, a, b, a] : [a, b, a, b];
  for (const device of turns) sync(server, device);
  const [left, right] = [stateOfWorld(a.world), stateOfWorld(b.world)];
  expect(left).toEqual(right);
  const outline = await read(await opened(a.world));
  const open = [...a.world.values()].filter(
    (held) => (openConflict(held, a.world)?.texts.length ?? 0) > 0,
  );
  const [held] = left.annotations.filter(
    ({ kind }) => kind === PASSAGE_BEATS_KIND,
  );
  return {
    ...outline,
    ids: outline.beats.map(({ id }) => id),
    /** The beats that are still in the annotation. */
    legacy: (held?.data as unknown as Outline | undefined)?.beats ?? [],
    conflicts: open.map(({ key }) => decodeURIComponent(key)),
  };
}

describe.each([
  ["the one that moved them syncs first", false],
  ["the other syncs first", true],
])("a scene's beats changed apart, when %s", (_, otherFirst) => {
  const run = (one: Step[], other: Step[], start = xyz) =>
    apart(start, one, other, otherFirst);

  test("a beat deleted after the move stays deleted beside older changes", async () => {
    const made = await run(
      [now(remove("y"))],
      [old(change("x", { summary: "Older build" }))],
    );
    expect(made.ids).toEqual(["x", "z"]);
    expect(made.beats[0]).toMatchObject({ summary: "Older build" });
    expect(made.anchors).toEqual({ a: "x", b: null, c: "z" });
    expect(made).toMatchObject({ legacy: [], conflicts: [] });
  });

  test("a beat deleted where they weren't moved stays deleted", async () => {
    const made = await run(
      [now(change("x", { purpose: "Moved here" }))],
      [old(remove("y"))],
    );
    expect(made.ids).toEqual(["x", "z"]);
    expect(made.beats[0]).toMatchObject({ purpose: "Moved here" });
    expect(made).toMatchObject({ legacy: [], conflicts: [] });
  });

  test("two devices that each move them don't bring back what one deleted", async () => {
    const made = await run(
      [now(remove("y"))],
      [now(change("x", { summary: "Mine" })), now(add("n", 1))],
    );
    expect(made.ids).toEqual(["x", "n", "z"]);
    expect(made.beats[0]).toMatchObject({ summary: "Mine" });
    expect(made).toMatchObject({ legacy: [], conflicts: [] });
  });

  test("beats added on both and moved on one are all there, in one order", async () => {
    const made = await run(
      [now(add("m", 0)), now(order("m", "z", "x", "y"))],
      [now(add("n"))],
    );
    expect([...made.ids].sort()).toEqual(["m", "n", "x", "y", "z"]);
    expect(made.ids.filter((id) => id !== "n")).toEqual(["m", "z", "x", "y"]);
    expect(made.conflicts).toEqual([]);
  });

  test("different orders on both end as one, with no conflict", async () => {
    const made = await run(
      [now(order("z", "x", "y"))],
      [now(order("y", "x", "z"))],
    );
    expect([...made.ids].sort()).toEqual(["x", "y", "z"]);
    expect(made.conflicts).toEqual([]);
  });

  test("an edit keeps a beat the other device deleted, with its paragraphs' beats listed", async () => {
    const made = await run(
      [now(remove("y"))],
      [old(change("y", { summary: "Kept for this" }))],
    );
    expect(made.ids).toEqual(["x", "y", "z"]);
    expect(made.beats[1]).toMatchObject({ summary: "Kept for this" });
    expect(made.legacy).toEqual([]);
  });

  test("the only beat, deleted as it was moved, stays deleted", async () => {
    const made = await run([now(remove("x"))], [now(add("n"))], {
      beats: [beat("x")],
      anchors: { a: "x", b: null, c: null },
    });
    expect(made.ids).toEqual(["n"]);
    expect(made.anchors).toMatchObject({ a: null });
  });

  test("clashing texts of one field list the other, as for any record", async () => {
    const made = await run(
      [now(change("x", { summary: "One" }))],
      [old(change("x", { summary: "Two" }))],
    );
    expect(["One", "Two"]).toContain(made.beats[0]?.summary as string);
    expect(made.conflicts).toHaveLength(1);
    expect(made.conflicts[0]).toContain("beat");
  });

  test("changes from before and after the update are one row of changes", async () => {
    const made = await run(
      [old(add("w")), old(remove("z")), now(change("w", { name: "W" }))],
      [old(change("y", { name: "Y" })), now(remove("x"))],
    );
    expect(made.beats.map(({ name }) => name)).toEqual(["Y", "W"]);
    expect(made).toMatchObject({ legacy: [], conflicts: [] });
  });

  test("changes on older builds alone leave the beats where they are", async () => {
    const made = await run([old(remove("y"))], [old(add("n"))]);
    expect(made.ids).toEqual(["x", "z", "n"]);
    expect(made.legacy).toHaveLength(3);
  });
});

test("three devices that go on from any mix of both forms end alike", async () => {
  for (let seed = 1; seed <= 60; seed++) {
    let state = seed * 7919;
    const pick = (n: number) => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 1;
      return (state >>> 8) % n;
    };
    const world = await began(xyz);
    const server = new ModelServer(world);
    const devices = ["a", "b", "c"].map((id) => new ModelDevice(id, world));
    const updated = new Set<ModelDevice>();
    const gone = new Map<string, number>();
    const touched = new Map<string, number>();
    let made = 0;
    for (let step = 0; step < 14; step++) {
      const device = devices[pick(3)] as ModelDevice;
      if (pick(4) === 0) {
        sync(server, device);
        // An older build stops at a world with the records, and is updated.
        if ([...device.world.keys()].some((n) => /\/beat\//.test(n)))
          updated.add(device);
        continue;
      }
      if (pick(3) === 0) updated.add(device);
      const { beats } = await read(await opened(device.world));
      const ids = beats.map(({ id }) => id);
      const id = ids[pick(Math.max(ids.length, 1))];
      const what = pick(4);
      let edit: Edit;
      if (what === 0 || id === undefined) {
        const name = `n${++made}`;
        touched.set(name, step);
        edit = add(name, pick(ids.length + 1));
      } else if (what === 1) {
        gone.set(id, step);
        edit = remove(id);
      } else if (what === 2) {
        touched.set(id, step);
        edit = change(id, { summary: `${device.id} ${step}` });
      } else edit = order(...ids.sort(() => pick(3) - 1));
      await (updated.has(device) ? now : old)(edit)(device);
    }
    for (let round = 0; round < 3; round++)
      for (const device of devices) sync(server, device);
    const [first, ...rest] = devices.map(({ world }) => stateOfWorld(world));
    for (const other of rest)
      expect(other, `seed ${seed}`).toEqual(first as typeof other);
    const { beats } = await read(
      await opened((devices[0] as ModelDevice).world),
    );
    const ids = beats.map(({ id }) => id);
    expect(new Set(ids).size, `seed ${seed}`).toBe(ids.length);
    for (const id of ["x", "y", "z", ...touched.keys()]) {
      // Nobody deleted it, so it is there. Only an edit can bring one back.
      if (!gone.has(id)) expect(ids, `seed ${seed}`).toContain(id);
      else if (!touched.has(id)) expect(ids, `seed ${seed}`).not.toContain(id);
    }
  }
}, 30_000);
