/** Text a regeneration replaced leaves a world's records, and only that. */
import { expect, spyOn, test } from "bun:test";
import type { IDBFactory } from "fake-indexeddb";
import { errAsync } from "neverthrow";
import { readProvenance } from "~/generate/provenance";
import { stateOf } from "~/storage/change-log";
import {
  databaseOf,
  FIXTURE_NAME,
  loadFixture,
  readStores,
} from "~/storage/fixtures/old-world";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type {
  AnnotationRecord,
  JsonValue,
  StorageAdapter,
} from "~/storage/types";
import { changesOf } from "~/test/change-log";
import { fromBackup, versionsOf } from "~/test/versions";
import { undoChange } from "~/undo/undo";
import { clearOldHistory } from "./old-history";

const open = async (factory: IDBFactory): Promise<StorageAdapter> =>
  (
    await openIndexedDbStorage({
      name: FIXTURE_NAME,
      factory,
      device: () => "laptop",
    })
  )._unsafeUnwrap();
/** What the page does as it opens a world. */
const clear = async (storage: StorageAdapter) =>
  (await (await clearOldHistory(storage, "writer")).rest)._unsafeUnwrap();
const dump = async (storage: StorageAdapter) =>
  (await storage.dump())._unsafeUnwrap();
const log = async (storage: StorageAdapter) =>
  (await storage.history.log())._unsafeUnwrap();
const list = async (storage: StorageAdapter) =>
  (await storage.versions.list())._unsafeUnwrap();
const notes = (records: readonly AnnotationRecord[]) =>
  new Map(records.map((record) => [record.id, record]));

/** What regenerating replaced in the two worlds that have such text. */
const REPLACED = [
  "FIRSTTEXT",
  "SECONDTEXT",
  "THIRDTEXT",
  "Gulls had the galley, by an unknown hand.",
];
const regenerated = ["world-v10-regenerated.json", "world-v13.json"];

for (const file of regenerated)
  test(`${file}: replaced text goes, and every record still says which request wrote it`, async () => {
    const factory = await databaseOf(await loadFixture(file));
    const storage = await open(factory);
    const before = await dump(storage);
    const entries = await log(storage);
    const versions = await list(storage);
    for (const text of REPLACED)
      expect(JSON.stringify(before.annotations)).toContain(text);

    await clear(storage);
    const after = await dump(storage);
    expect({ ...after, annotations: [] }).toEqual({
      ...before,
      annotations: [],
    });
    for (const text of REPLACED)
      expect(JSON.stringify(after.annotations)).not.toContain(text);

    // Only the copy with no request to name is gone as a whole.
    const now = notes(after.annotations);
    expect(
      before.annotations.map(({ id }) => id).filter((id) => !now.has(id)),
    ).toEqual(["seg-unrecorded"]);
    for (const old of before.annotations) {
      const record = now.get(old.id);
      if (!record) continue;
      const was = readProvenance(old);
      const is = readProvenance(record);
      expect(is.isOk()).toBe(was.isOk());
      if (is.isErr() || was.isErr()) {
        // Beats, passages and their versions, notes: not touched at all.
        expect(record).toEqual(old);
        continue;
      }
      expect(is.value.requestId).toBe(was.value.requestId);
      const { data } = was.value;
      if (data.replaces === undefined && !was.value.archived)
        expect(record).toEqual(old);
      if (
        data.archived &&
        (data.archived as { reason: string }).reason === "accepted"
      )
        // Accepted text keeps what the model sent for it.
        expect(is.value.data).toMatchObject({
          text: data.text as JsonValue,
          archived: data.archived,
        });
    }

    // Everything logged is as it was, with one change after it.
    const logged = await log(storage);
    expect(logged.slice(0, -1)).toEqual(entries);
    expect(logged).toHaveLength(entries.length + 1);
    expect((await changesOf(storage)).at(-1)).toMatchObject({
      who: "app",
      label: "clearReplacedText",
    });
    expect(await list(storage)).toEqual(versions);
    expect((await storage.history.worldAt())._unsafeUnwrap()).toEqual(
      stateOf(after),
    );
    storage.close();

    // The next open finds nothing more to do.
    const again = await open(factory);
    await clear(again);
    expect(await log(again)).toHaveLength(entries.length + 1);
    again.close();
  });

test("versions keep what they held, and each loses its replaced text when it is opened", async () => {
  const storage = await open(
    await databaseOf(await loadFixture("world-v13.json")),
  );
  const { active, versions } = await list(storage);
  const others = versions.filter(({ id }) => id !== active);
  expect(others.length).toBeGreaterThan(1);
  const states = async () =>
    Promise.all(
      others.map(async ({ id }) =>
        (await storage.versions.state(id))._unsafeUnwrap(),
      ),
    );
  const parked = await states();
  await clear(storage);
  expect(await states()).toEqual(parked);
  await versionsOf(storage).open("main");
  expect(JSON.stringify((await dump(storage)).annotations)).toContain(
    "FIRSTTEXT",
  );
  await clear(storage);
  expect(JSON.stringify((await dump(storage)).annotations)).not.toContain(
    "FIRSTTEXT",
  );
  storage.close();
});

test("alternatives of a regenerated passage stay, here and in a backup", async () => {
  const storage = await open(
    await databaseOf(await loadFixture("world-v13.json")),
  );
  await versionsOf(storage).open("main");
  await clear(storage);
  for (const world of [storage, await fromBackup(storage)]) {
    const kept = (
      await world.annotations.load("passage-branches:doc-arrival")
    )._unsafeUnwrap();
    expect(JSON.stringify(kept.data)).toContain(
      "KEPTONE The keeper was asleep.",
    );
    world.close();
  }
});

test("a read-only tab removes nothing", async () => {
  const factory = await databaseOf(await loadFixture("world-v13.json"));
  const storage = await open(factory);
  const before = await readStores(factory);
  const { rest } = await clearOldHistory(storage, "reader");
  (await rest)._unsafeUnwrap();
  expect(await readStores(factory)).toEqual(before);
  storage.close();
});

const record = (
  id: string,
  kind: string,
  data: JsonValue,
): AnnotationRecord => ({ id, documentId: "d", kind, data, updatedAt: 1 });
const segment = (id: string, text: string) => ({
  type: "ai_segment",
  id,
  status: "ready",
  children: [{ type: "p", id: `${id}-p`, children: [{ text }] }],
});

/** A world with `records`, and `segments` in its one document. */
async function worldOf(
  records: readonly AnnotationRecord[],
  segments: JsonValue[] = [],
) {
  const storage = createMemoryStorage();
  (
    await storage.documents.save({
      id: "d",
      title: "D",
      content: segments,
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  for (const note of records)
    (await storage.annotations.save(note))._unsafeUnwrap();
  return storage;
}
const replaced = (id: string) =>
  record(id, "ai_provenance_archived", {
    version: 1,
    requestId: "r",
    text: `raw ${id}`,
    received: `raw ${id}`,
    logprobs: null,
    archived: { reason: "replaced", at: 1, by: "next" },
  });

test("an output whose regeneration was undone, or that is a kept version, isn't replaced text", async () => {
  const kept = [
    replaced("on-page"),
    replaced("alternative"),
    record("passage-branches:d", "passage_branches", {
      branches: [{ versions: [{ blocks: [segment("alternative", "Kept")] }] }],
    }),
  ];
  const storage = await worldOf(
    [...kept, replaced("gone")],
    [segment("on-page", "Back again")],
  );
  await clear(storage);
  const now = notes((await dump(storage)).annotations);
  for (const note of kept) expect(now.get(note.id)).toEqual(note);
  expect(now.get("gone")?.data).toEqual({
    version: 1,
    requestId: "r",
    archived: { reason: "replaced", at: 1, by: "next" },
  });
});

test("an output whose document can't be read is left for the next open", async () => {
  const storage = await worldOf([replaced("r1")]);
  const before = await dump(storage);
  const load = spyOn(storage.documents, "load").mockImplementation(() =>
    errAsync({ kind: "failed", message: "busy" } as never),
  );
  await clear(storage);
  load.mockRestore();
  expect(await dump(storage)).toEqual(before);
  await clear(storage);
  expect(await dump(storage)).not.toEqual(before);
});

test("records in a shape no build of ours wrote are left alone", async () => {
  const odd = [
    record("a", "ai_provenance", null),
    record("b", "ai_provenance_archived", ["x"]),
    record("c", "ai_provenance", { requestId: "r", replaces: "text" }),
    record("d", "ai_provenance_archived", { requestId: null }),
    record("e", "note", { replaces: { content: "a note's own" } }),
  ];
  const storage = await worldOf(odd);
  await clear(storage);
  expect((await dump(storage)).annotations).toEqual(odd);
});

test("a clearing that fails writes nothing, lets the world open, and is tried again", async () => {
  const factory = await databaseOf(
    await loadFixture("world-v10-regenerated.json"),
  );
  const storage = await open(factory);
  const before = await dump(storage);
  const entries = await log(storage);
  const full = spyOn(storage, "batch").mockImplementation(
    () => storage.documents.load("missing") as never,
  );
  await clear(storage);
  full.mockRestore();
  expect(await dump(storage)).toEqual(before);
  expect(await log(storage)).toEqual(entries);
  await clear(storage);
  expect(JSON.stringify((await dump(storage)).annotations)).not.toContain(
    "FIRSTTEXT",
  );
  storage.close();
});

test("the log still has what the clearing took, since it records every change", async () => {
  const storage = await worldOf([replaced("gone")]);
  await clear(storage);
  const change = (await changesOf(storage)).at(-1);
  (await undoChange(storage, change?.id ?? ""))._unsafeUnwrap();
  expect((await storage.annotations.load("gone"))._unsafeUnwrap().data).toEqual(
    replaced("gone").data,
  );
});
