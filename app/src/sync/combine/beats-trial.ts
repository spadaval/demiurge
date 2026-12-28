/**
 * Random runs in which three devices change one scene's beats while some are
 * on a build from before beats were records and some are not. The runs of
 * `trial.ts` keep to one form of a scene's beats, because its checks follow a
 * text by the record it is in, and here it moves to another.
 *
 * Every write goes through the store's own, so this tries the move itself
 * (`story/beats-migration.ts`) and how two forms of it combine (`./beats.ts`).
 */
import { canonicalJson } from "../../storage/canonical";
import { emptyWorld } from "../../storage/contract";
import { createMemoryStorage } from "../../storage/memory";
import type { JsonValue, StorageAdapter } from "../../storage/types";
import {
  beatsAnnotationId,
  loadBeats,
  type OutlineBeat,
  PASSAGE_BEATS_KIND,
} from "../../story/beats-migration";
import {
  addSceneWithDocument,
  loadStory,
  saveActiveDocumentWrites,
} from "../../story/store";
import { beatsOfScene } from "../../story/story";
import { openConflict } from "./merge";
import { ModelDevice, ModelServer } from "./model";
import { stateOfWorld, type World, worldOf } from "./world";

type Anchors = Record<string, string | null>;
export interface Outline {
  readonly beats: readonly OutlineBeat[];
  readonly anchors: Anchors;
}
type Edit = (outline: Outline) => Outline;

export const beat = (
  id: string,
  more: Partial<OutlineBeat> = {},
): OutlineBeat => ({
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

export const opened = async (world: World): Promise<StorageAdapter> => {
  const storage = createMemoryStorage();
  (
    await storage.restore({ ...emptyWorld, ...stateOfWorld(world) })
  )._unsafeUnwrap();
  return storage;
};
export const read = async (storage: StorageAdapter): Promise<Outline> => {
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
export const old = (edit: Edit) => async (device: ModelDevice) => {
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
export const now = (edit: Edit) => async (device: ModelDevice) => {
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
export type Step = (device: ModelDevice) => Promise<void>;

export const add =
  (id: string, at?: number): Edit =>
  ({ beats, anchors }) => {
    const next = [...beats];
    next.splice(at ?? next.length, 0, beat(id));
    return { beats: next, anchors };
  };
export const remove =
  (id: string): Edit =>
  ({ beats, anchors }) => ({
    beats: beats.filter((one) => one.id !== id),
    anchors: Object.fromEntries(
      Object.entries(anchors).map(([p, on]) => [p, on === id ? null : on]),
    ),
  });
export const change =
  (id: string, more: Partial<OutlineBeat>): Edit =>
  ({ beats, anchors }) => ({
    beats: beats.map((one) =>
      one.id === id ? { ...one, ...more, updatedAt: clock } : one,
    ),
    anchors,
  });
export const order =
  (...ids: string[]): Edit =>
  ({ beats, anchors }) => ({
    beats: ids.flatMap((id) => beats.find((one) => one.id === id) ?? []),
    anchors,
  });

export const began = async (outline: Outline) => {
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
export const xyz: Outline = {
  beats: [beat("x"), beat("y"), beat("z")],
  anchors: { a: "x", b: "y", c: "z" },
};

export const sync = (server: ModelServer, device: ModelDevice) => {
  for (let tries = 0; tries < 9; tries++) {
    device.take(server.pull(device.agreed.rev), ++clock);
    const push = device.build();
    if (!push) return;
    const answer = server.push(push);
    device.hear(push, answer);
    if (answer.kind === "taken") return;
  }
};

/** One seeded run of `length` steps. Throws what doesn't hold after it. */
export async function beatsTrial(seed: number, length: number): Promise<void> {
  const fail = (why: string): never => {
    throw new Error(`seed ${seed}, ${length} steps: ${why}`);
  };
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
  for (let step = 0; step < length; step++) {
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
  if (rest.some((other) => canonicalJson(other) !== canonicalJson(first)))
    fail("the devices differ");
  const { beats } = await read(await opened((devices[0] as ModelDevice).world));
  const ids = beats.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) fail(`a beat is there twice: ${ids}`);
  for (const id of ["x", "y", "z", ...touched.keys()]) {
    if (!gone.has(id) && !ids.includes(id)) fail(`${id} was lost`);
    // Only an edit can bring back what somebody deleted.
    if (gone.has(id) && !touched.has(id) && ids.includes(id))
      fail(`${id} was deleted and is there`);
  }
  for (const held of (devices[0] as ModelDevice).world.values()) {
    const conflict = openConflict(held, (devices[0] as ModelDevice).world);
    if (conflict?.unit === "data:beats") fail("the order is in conflict");
  }
}
