/** Versions of a world, moments with a name, and the log in a backup. */
import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { undoChange } from "~/undo/undo";
import { restoreWorld } from "~/undo/world";
import { type ChangeOrigin, stateOf, type WorldState } from "./change-log";
import { openIndexedDbStorage } from "./indexeddb";
import { createMemoryStorage } from "./memory";
import type { JsonValue, StorageAdapter } from "./types";
import {
  displayWorldlineName,
  openWorldlineName,
  versionProblem,
  worldlineName,
} from "./versions";
import {
  exportWorld,
  importWorld,
  readWorldFile,
  serializeWorldFile,
} from "./world-file";

const open = async (device = "laptop", factory = new IDBFactory()) =>
  (
    await openIndexedDbStorage({ name: "v", factory, device: () => device })
  )._unsafeUnwrap();

const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});
const WRITER: ChangeOrigin = { who: "writer" };

function on(storage: StorageAdapter) {
  const place = async () => {
    const { device, last, version } = (
      await storage.sync.place()
    )._unsafeUnwrap();
    return { device, seq: last, version };
  };
  return {
    storage,
    place,
    live: async (): Promise<WorldState> =>
      stateOf((await storage.dump())._unsafeUnwrap()),
    state: async (id: string) =>
      (await storage.versions.state(id))._unsafeUnwrap() as WorldState,
    list: async () => (await storage.versions.list())._unsafeUnwrap(),
    write: async (id: string, text: string, origin = WRITER) => {
      const content: JsonValue = [p(`${id}-1`, text)];
      (
        await storage.documents.save(
          { id, title: id, content, updatedAt: 1 },
          origin,
        )
      )._unsafeUnwrap();
      return place();
    },
    fork: async (id: string, version = "main", seq?: number) =>
      (
        await storage.versions.create({
          id,
          name: `Version ${id}`,
          from: { version, ...(seq === undefined ? {} : { seq }) },
        })
      )._unsafeUnwrap(),
    open: async (id: string) =>
      (await storage.versions.open(id, await place()))._unsafeUnwrap(),
  };
}

const words = (state: WorldState) =>
  state.documents.map(
    ({ id, content }) =>
      `${id}: ${((content as { children: { text: string }[] }[])[0] as { children: { text: string }[] }).children[0]?.text}`,
  );

test("a version starts from any moment, and the open one stays open", async () => {
  const it = on(await open());
  await it.write("a", "One");
  const { seq } = await it.write("a", "Two");
  await it.write("a", "Three");
  await it.fork("then", "main", seq);
  await it.fork("now");
  await it.fork("of-then", "then");
  expect(words(await it.live())).toEqual(["a: Three"]);
  expect(words(await it.state("then"))).toEqual(["a: Two"]);
  expect(words(await it.state("now"))).toEqual(["a: Three"]);
  expect(words(await it.state("of-then"))).toEqual(["a: Two"]);
  const { active, versions } = await it.list();
  expect(active).toBe("main");
  expect(versions.map(({ id, name, base }) => [id, name, base])).toEqual([
    ["main", "Main", null],
    ["then", "Version then", seq],
    ["now", "Version now", 5],
    // What it has of Main is what the version it came from had.
    ["of-then", "Version of-then", seq],
  ]);
  const start = (await it.storage.history.log())._unsafeUnwrap().at(-1);
  expect(start).toMatchObject({
    kind: "start",
    reason: "version",
    version: "of-then",
    from: "then",
  });
});

test("switching keeps each version's work apart, and requests and agent sessions with the world", async () => {
  const it = on(await open());
  await it.write("a", "Main");
  await it.fork("v");
  await it.open("v");
  await it.write("a", "Version");
  await it.write("b", "Only here");
  (
    await it.storage.requests.save({
      id: "asked",
      documentId: "b",
      request: { prompt: "On." },
      createdAt: 1,
    })
  )._unsafeUnwrap();
  (
    await it.storage.agentRecords.save({
      id: "s/session",
      sessionId: "s",
      kind: "session",
      data: {},
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  await it.open("main");
  expect(words(await it.live())).toEqual(["a: Main"]);
  await it.write("a", "Main again");
  await it.open("v");
  expect(words(await it.live())).toEqual(["a: Version", "b: Only here"]);
  expect((await it.storage.requests.load("asked")).isOk()).toBe(true);
  expect((await it.storage.agentRecords.load("s/session")).isOk()).toBe(true);
  expect(words(await it.state("main"))).toEqual(["a: Main again"]);
  for (const id of ["main", "v"])
    expect(
      (await it.storage.history.worldAt({ version: id }))._unsafeUnwrap(),
    ).toEqual(await it.state(id));
  // A record that only the version left has is gone here, tombstone and all.
  await it.open("main");
  expect((await it.storage.documents.load("b")).isErr()).toBe(true);
});

test("a switch is refused once anything was written since it was asked for", async () => {
  const it = on(await open());
  await it.write("a", "One");
  await it.fork("v");
  const asked = await it.place();
  await it.write("a", "Written since");
  const refused = await it.storage.versions.open("v", asked);
  expect(versionProblem(refused._unsafeUnwrapErr())).toContain("changed since");
  expect((await it.list()).active).toBe("main");
  expect(words(await it.live())).toEqual(["a: Written since"]);
});

test("Main is shown as Prime, and is stored as it was", async () => {
  const { storage, ...it } = on(await open());
  await it.fork("v");
  const { versions, active } = await it.list();
  expect(versions.map(displayWorldlineName)).toEqual(["Prime", "Version v"]);
  expect(versions.map(({ name }) => name)).toEqual(["Main", "Version v"]);
  expect(openWorldlineName({ versions, active })).toBe("Prime");
  expect(openWorldlineName({ versions, active: "v" })).toBe("Version v");
  // Only the default under its default name: another one keeps its own.
  expect(displayWorldlineName({ id: "v", name: "Main" })).toBe("Main");
  expect(displayWorldlineName({ id: "main", name: "Dawn" })).toBe("Dawn");
  storage.close();
});

test("no other worldline is named Prime or Main while the default is", async () => {
  const { storage, ...it } = on(await open());
  await it.fork("v");
  for (const name of ["Prime", "Main", "  prime ", "MAIN"]) {
    const made = await storage.versions.create({
      id: "w",
      name,
      from: { version: "main" },
    });
    const renamed = await storage.versions.edit("v", { name });
    for (const refused of [made, renamed])
      expect(versionProblem(refused._unsafeUnwrapErr())).toContain(
        "Choose another name",
      );
  }
  const { versions } = await it.list();
  expect(versions.map(({ name }) => name)).toEqual(["Main", "Version v"]);
  (await storage.versions.edit("v", { name: "Prime suspect" }))._unsafeUnwrap();
  // Once the default goes by another name, both are free.
  const moved = versions.map((each) => ({ ...each, name: "Dawn" }));
  expect(worldlineName(" Prime ", moved)).toBe("Prime");
  storage.close();
});

test("Main keeps its name, and the open version can't be archived", async () => {
  const { storage, ...it } = on(await open());
  await it.fork("v");
  const problem = async (id: string, change: object) => {
    const edited = await storage.versions.edit(id, change);
    return edited.isErr() ? versionProblem(edited.error) : null;
  };
  expect(await problem("main", { name: "Other" })).toContain("Prime");
  expect(await problem("v", { name: "  " })).toContain("characters");
  expect(await problem("gone", { name: "x" })).toContain("no longer");
  expect(await problem("v", { archived: true })).toBeNull();
  expect(
    versionProblem(
      (await storage.versions.open("v", await it.place()))._unsafeUnwrapErr(),
    ),
  ).toContain("archived");
  expect(await problem("v", { archived: false, name: " A  new\nname " })).toBe(
    null,
  );
  await it.open("v");
  expect(await problem("v", { archived: true })).toContain("Switch");
  expect((await it.list()).versions[1]).toMatchObject({ name: "A new name" });
});

describe.each([
  ["memory", async () => createMemoryStorage()],
  ["IndexedDB", () => open()],
] as const)("in %s", (_, make) => {
  test("a moment keeps its name until it is taken away", async () => {
    const { storage, ...it } = on(await make());
    await it.write("a", "One");
    const entry = (await storage.history.log())._unsafeUnwrap().at(-1);
    if (!entry) throw new Error("nothing recorded");
    const { version, change, seq } = entry;
    const moment = { id: "m", name: "First draft", version, change, seq };
    (await storage.versions.name(moment))._unsafeUnwrap();
    expect((await it.list()).moments).toMatchObject([
      { ...moment, at: entry.at },
    ]);
    const wrong = await storage.versions.name({ ...moment, change: "other" });
    expect(versionProblem(wrong._unsafeUnwrapErr())).toContain("moment");
    (await storage.versions.unname("m"))._unsafeUnwrap();
    expect((await it.list()).moments).toEqual([]);
  });

  test("the history is in the file only when asked for", async () => {
    const { storage, ...it } = on(await make());
    await it.write("a", "Deleted words");
    await it.write("a", "Kept");
    const without = (await exportWorld(storage))._unsafeUnwrap();
    expect(without).not.toContain("Deleted words");
    expect(JSON.parse(without)).toMatchObject({ version: 3 });
    const full = (
      await exportWorld(storage, { history: true })
    )._unsafeUnwrap();
    expect(full).toContain("Deleted words");
    expect(JSON.parse(full)).toMatchObject({ version: 8 });
    // The records are the same ones, read in the same step.
    expect(readWorldFile(full)._unsafeUnwrap().records).toEqual(
      readWorldFile(without)._unsafeUnwrap().records,
    );
  });
});

/** A world with several versions, a named moment and a restore. */
async function lived() {
  const it = on(await open());
  const { storage } = it;
  await it.write("a", "One");
  const { seq } = await it.write("a", "Agent's", {
    who: "agent",
    change: "run",
    why: { session: "s", request: "asked" },
  });
  await it.write("b", "Two");
  await it.fork("then", "main", seq);
  const restored = (
    await restoreWorld(storage, { version: "main", seq })
  )._unsafeUnwrap();
  await it.fork("v");
  await it.open("v");
  await it.write("a", "Version's");
  (
    await storage.annotations.save({
      id: "note",
      documentId: "a",
      kind: "note",
      data: "Aside",
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  (await storage.versions.edit("then", { archived: true }))._unsafeUnwrap();
  const [entry] = (
    await storage.history.entries("run", "main")
  )._unsafeUnwrap();
  (
    await storage.versions.name({
      id: "m",
      name: "After the agent",
      version: "main",
      change: "run",
      seq: entry?.seq as number,
    })
  )._unsafeUnwrap();
  return { ...it, restored };
}

/** Everything a reader of the log can see. */
async function seen(storage: StorageAdapter) {
  const { history, versions } = storage;
  const list = (await versions.list())._unsafeUnwrap();
  const each = [];
  for (const { id } of list.versions) {
    const { changes } = (
      await history.changes({ version: id, limit: 500 })
    )._unsafeUnwrap();
    each.push({
      id,
      state: (await versions.state(id))._unsafeUnwrap(),
      changes: changes.map(({ device: _, ...change }) => change),
      ofA: (await history.changes({ version: id, document: "a" }))
        ._unsafeUnwrap()
        .changes.map((change) => change.id),
      entries: (
        await Promise.all(
          changes.map(async (change) =>
            (await history.entries(change.id, id))._unsafeUnwrap(),
          ),
        )
      ).flat(),
    });
  }
  return { list, each, log: (await history.log())._unsafeUnwrap() };
}

for (const device of ["laptop", "phone"])
  test(`a backup restores into a fresh browser with every version and change (${device})`, async () => {
    const { storage, restored } = await lived();
    const text = (
      await exportWorld(storage, { history: true })
    )._unsafeUnwrap();
    const fresh = on(await open(device));
    (await importWorld(fresh.storage, text))._unsafeUnwrap();
    expect(await seen(fresh.storage)).toEqual(await seen(storage));
    expect((await fresh.storage.dump())._unsafeUnwrap()).toEqual(
      (await storage.dump())._unsafeUnwrap(),
    );
    // Its log goes on under this browser's ID, and old changes still undo.
    await fresh.open("main");
    expect(words(await fresh.live())).toEqual(["a: Agent's"]);
    (
      await undoChange(fresh.storage, restored.change as string)
    )._unsafeUnwrap();
    expect(words(await fresh.live())).toEqual(["a: Agent's", "b: Two"]);
    (await undoChange(fresh.storage, "run"))._unsafeUnwrap();
    expect(words(await fresh.live())).toEqual(["a: One", "b: Two"]);
    const last = (await fresh.storage.history.log())._unsafeUnwrap().at(-1);
    expect(last?.device).toBe(device);
    expect((await fresh.storage.history.worldAt())._unsafeUnwrap()).toEqual(
      await fresh.live(),
    );
    // Sync can still say who made each entry, wherever it was made.
    const log = (await fresh.storage.history.log())._unsafeUnwrap();
    const details = (await fresh.storage.sync.details(log))._unsafeUnwrap();
    expect(details.starts.length).toBe(3);
    // And the copy can be backed up in turn.
    const again = (
      await exportWorld(fresh.storage, { history: true })
    )._unsafeUnwrap();
    const third = await open("tablet");
    (await importWorld(third, again))._unsafeUnwrap();
    expect(await seen(third)).toEqual(await seen(fresh.storage));
  });

test("a file whose history doesn't lead to its records goes on from the records", async () => {
  const { storage } = await lived();
  const { records, history } = (
    await storage.versions.archive()
  )._unsafeUnwrap();
  const [first, ...rest] = records.documents;
  if (!first) throw new Error("expected a document");
  const edited = {
    ...records,
    documents: [{ ...first, title: "Edited in the file" }, ...rest],
  };
  const fresh = on(await open("phone"));
  (
    await importWorld(fresh.storage, serializeWorldFile(edited, history))
  )._unsafeUnwrap();
  expect((await fresh.live()).documents[0]?.title).toBe("Edited in the file");
  expect((await fresh.storage.history.worldAt())._unsafeUnwrap()).toEqual(
    await fresh.live(),
  );
});

test("a history that doesn't fit together is refused, and nothing is written", async () => {
  const { storage } = await lived();
  const text = (await exportWorld(storage, { history: true }))._unsafeUnwrap();
  type Loose = Record<string, unknown> & {
    // biome-ignore lint/suspicious/noExplicitAny: a file with anything in it
    history: any;
  };
  const broken: readonly (readonly [string, (file: Loose) => void])[] = [
    ["history", (file) => Object.assign(file, { history: null })],
    [
      "history.active",
      ({ history }) => Object.assign(history, { active: "gone" }),
    ],
    ["history.versions", ({ history }) => void history.versions.shift()],
    [
      "history.log.entries[1]",
      ({ history }) => Object.assign(history.log, { changes: [] }),
    ],
    ["history.log.entries[2]", ({ history }) => history.log.entries.reverse()],
    [
      "history.log.entries[0].kind",
      ({ history }) => Object.assign(history.log.entries[0], { kind: "other" }),
    ],
    [
      "history.versions",
      ({ history }) => Object.assign(history.log, { starts: [] }),
    ],
    [
      "history.log.starts[0].state.documents",
      ({ history }) =>
        Object.assign(history.log.starts[0].state, { documents: {} }),
    ],
  ];
  for (const [path, change] of broken) {
    const file = JSON.parse(text) as Loose;
    change(file);
    const read = readWorldFile(JSON.stringify(file));
    const error = read._unsafeUnwrapErr();
    if (error.kind !== "invalid_world_file") throw new Error(error.kind);
    expect(error.path.replace(/\[\d+\]$/, "")).toBe(
      path.replace(/\[\d+\]$/, ""),
    );
  }
  expect(
    readWorldFile(JSON.stringify({ ...JSON.parse(text), version: 7 })).isErr(),
  ).toBe(true);
});
