/** The agent's marks across versions, a restore and a world file. */
import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import type { StorageAdapter } from "~/storage/types";
import { exportWorld, importWorld } from "~/storage/world-file";
import {
  agentWrites,
  dismissedMarks,
  dismissMarks,
  marksOn,
} from "./agent-marks";
import { makeMain, restoreWorld } from "./world";

const RUN = "agent-run:s/1";
const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});
const opened = async () =>
  (
    await openIndexedDbStorage({ name: "w", factory: new IDBFactory() })
  )._unsafeUnwrap();

const save = async (
  storage: StorageAdapter,
  content: ReturnType<typeof p>[],
  who: "writer" | "agent" = "writer",
) =>
  (
    await storage.documents.save(
      { id: "d", title: "d", content, updatedAt: 1 },
      who === "agent" ? { who, change: RUN } : { who },
    )
  )._unsafeUnwrap();

async function marked(storage: StorageAdapter) {
  const { content } = (await storage.documents.load("d"))._unsafeUnwrap();
  const writes = await agentWrites(storage, "d");
  if ("kind" in writes) throw new Error("unread");
  const dismissed = (await dismissedMarks(storage, "d"))._unsafeUnwrap();
  if (!Array.isArray(content)) throw new Error("unread");
  return marksOn(content, writes, dismissed).map(({ block }) => block);
}
const placeOf = async (storage: StorageAdapter) =>
  (await storage.sync.place())._unsafeUnwrap();
async function open(storage: StorageAdapter, id: string) {
  const { device, last, version } = await placeOf(storage);
  (
    await storage.versions.open(id, { device, seq: last, version })
  )._unsafeUnwrap();
}

test("marks and dismissals hold in every version, after a restore and in a new browser", async () => {
  const storage = await opened();
  await save(storage, [p("a", "Mine")]);
  await save(
    storage,
    [p("a", "Mine"), p("b", "Its"), p("c", "Its too")],
    "agent",
  );
  const { last: moment } = await placeOf(storage);
  await dismissMarks(storage, "d", [{ block: "b", change: RUN }], 2);
  expect(await marked(storage)).toEqual(["c"]);

  // Begun before the dismissal, but what the writer has read, they have read.
  (
    await storage.versions.create({
      id: "v",
      name: "v",
      from: { version: "main", seq: moment },
    })
  )._unsafeUnwrap();
  await save(storage, [p("a", "Mine"), p("b", "Its"), p("c", "Edited")]);
  expect(await marked(storage)).toEqual([]);
  await open(storage, "v");
  expect(await marked(storage)).toEqual(["c"]);
  await open(storage, "main");
  expect(await marked(storage)).toEqual([]);

  // The agent's words are back, so its mark is. The dismissed one stays so.
  (
    await restoreWorld(storage, { version: "main", seq: moment })
  )._unsafeUnwrap();
  expect(await marked(storage)).toEqual(["c"]);

  const text = (await exportWorld(storage, { history: true }))._unsafeUnwrap();
  const copy = await opened();
  (await importWorld(copy, text))._unsafeUnwrap();
  expect(await marked(copy)).toEqual(["c"]);
  await open(copy, "v");
  expect(await marked(copy)).toEqual(["c"]);
  copy.close();
  storage.close();
});

test("an agent's text is still marked once its version is used as Main", async () => {
  const storage = await opened();
  await save(storage, [p("a", "Mine")]);
  (
    await storage.versions.create({
      id: "v",
      name: "v",
      from: { version: "main" },
    })
  )._unsafeUnwrap();
  await open(storage, "v");
  await save(storage, [p("a", "Mine"), p("b", "Its")], "agent");
  expect(await marked(storage)).toEqual(["b"]);
  await open(storage, "main");
  (await makeMain(storage, "v"))._unsafeUnwrap();
  expect(await marked(storage)).toEqual(["b"]);
  storage.close();
});
