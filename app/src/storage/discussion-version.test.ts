import { expect, test } from "bun:test";
import { fromBackup, versionsOf } from "../test/versions";
import { freshWorld } from "./fresh-world";
import { createMemoryStorage } from "./memory";
import type { JsonValue, WorldRecords } from "./types";
import {
  checkStoredRecord,
  parseWorldFile,
  serializeWorldFile,
} from "./world-file";

/** What a file of version 3 to 6 holds: every collection but story trees. */
function inOlderFile(records: WorldRecords) {
  const { treeRecords: _, ...older } = records;
  return { ...older, snapshots: [] };
}

async function emptyRecords() {
  const records = (await createMemoryStorage().dump())._unsafeUnwrap();
  return {
    ...records,
    documents: [...records.documents],
    storyRecords: [...records.storyRecords],
    agentRecords: [...records.agentRecords],
    talkRecords: [...records.talkRecords],
  };
}

const chapterScope = { kind: "chapter", chapter: "duplicate:/α %#?+" };
const excerptScope = {
  kind: "scratchpad",
  choice: "selection",
  excerpt: "Explicit chosen excerpt",
};
const topic = {
  id: "t/topic",
  topicId: "t",
  kind: "topic",
  updatedAt: 1,
  data: {
    version: 2,
    scope: chapterScope,
  },
};
const session = {
  id: "s/session",
  sessionId: "s",
  kind: "session",
  updatedAt: 1,
  data: {
    version: 2,
    scope: chapterScope,
  },
};

for (const scope of [chapterScope, excerptScope])
  for (const [collection, base] of [
    ["talkRecords", topic],
    ["agentRecords", session],
  ] as const) {
    const record = { ...base, data: { ...base.data, scope } };
    test(`${scope.kind} ${collection} validates supplied scopes in older records and retains opaque rows`, async () => {
      const records = await emptyRecords();
      const check = (data: JsonValue, valid: boolean) => {
        const row = { ...record, data };
        expect(checkStoredRecord(collection, row).isOk()).toBe(valid);
        const file = {
          format: "demiurge-world",
          version: 3,
          records: { ...inOlderFile(records), [collection]: [row] },
        };
        expect(parseWorldFile(JSON.stringify(file)).isOk()).toBe(valid);
      };
      check({ title: "Legacy" }, true);
      for (const fields of [{}, { version: 1 }] as const) {
        check({ ...fields, scope: { kind: "world" } }, true);
        for (const scope of [
          { kind: "scratchpad", quote: "private" },
          { kind: "future" },
          { kind: "scene" },
          { kind: "record", ref: 42 },
          { kind: "chapter", chapter: "too new" },
        ] as const)
          check({ ...fields, scope }, false);
      }
    });

    test(`${scope.kind} ${collection} refuses v2 chapter records hidden inside v3–5 files and accepts v6`, async () => {
      const records = await emptyRecords();
      if (collection === "talkRecords")
        records.talkRecords.push({ ...topic, data: record.data });
      else records.agentRecords.push({ ...session, data: record.data });
      expect(JSON.parse(serializeWorldFile(records)).version).toBe(6);
      for (const version of [3, 4, 5]) {
        const result = parseWorldFile(
          JSON.stringify({
            format: "demiurge-world",
            version,
            records: inOlderFile(records),
          }),
        );
        expect(result.isErr()).toBe(true);
        expect(result._unsafeUnwrapErr()).toMatchObject({
          kind: "invalid_world_file",
          path: "version",
        });
      }
      expect(parseWorldFile(serializeWorldFile(records)).isOk()).toBe(true);
      expect(checkStoredRecord(collection, record).isOk()).toBe(true);
      for (const data of [
        { ...record.data, version: 1 },
        { ...record.data, version: 3 },
        { ...record.data, scope: { kind: "chapter" } },
        { ...record.data, scope: { kind: "scratchpad", quote: "private" } },
      ]) {
        const malformed = { ...record, data };
        expect(checkStoredRecord(collection, malformed).isErr()).toBe(true);
      }
    });
  }

test("a backup with history keeps every discussion version, now and as it was", async () => {
  const storage = await freshWorld();
  const versions = versionsOf(storage);
  const talk = {
    ...topic,
    id: "excerpt/topic",
    topicId: "excerpt",
    data: { ...topic.data, scope: excerptScope },
  };
  const spoken = { ...session, data: { ...session.data, scope: excerptScope } };
  const before = await versions.now();
  for (const record of [talk, topic])
    (await storage.talkRecords.save(record))._unsafeUnwrap();
  (await storage.agentRecords.save(spoken))._unsafeUnwrap();
  const id = await versions.start("Before talking", before);
  const copy = await fromBackup(storage);
  for (const world of [storage, copy]) {
    const talks = async () => (await world.talkRecords.list())._unsafeUnwrap();
    expect(await talks()).toEqual([talk, topic]);
    expect(
      (await world.agentRecords.load("s/session"))._unsafeUnwrap(),
    ).toEqual(spoken);
    await versionsOf(world).open(id);
    expect(await talks()).toEqual([]);
    await versionsOf(world).open("main");
    expect(await talks()).toEqual([talk, topic]);
  }
});

for (const kind of ["topic", "session"] as const) {
  test(`${kind} rejects absent, empty, implicit and mismatched excerpts at JSON and sync boundaries`, () => {
    const base = kind === "topic" ? topic : session;
    for (const scope of [
      { kind: "scratchpad" },
      { kind: "scratchpad", documentId: "demiurge:world-scratchpad" },
      { kind: "scratchpad", choice: "selection", excerpt: " " },
      { kind: "scratchpad", choice: "guess", excerpt: "private" },
    ]) {
      const row = { ...base, data: { version: 2, scope } };
      const collection = kind === "topic" ? "talkRecords" : "agentRecords";
      expect(checkStoredRecord(collection, row).isErr()).toBe(true);
    }
    for (const wrong of [
      chapterScope,
      { ...excerptScope, excerpt: "Earlier whole page" },
    ]) {
      const data = {
        version: 2,
        scope: excerptScope,
        ...(kind === "topic"
          ? { pending: { context: { packet: { scope: wrong } } } }
          : { runs: [{ context: { scope: wrong } }] }),
      };
      const collection = kind === "topic" ? "talkRecords" : "agentRecords";
      const row = { ...base, data };
      expect(checkStoredRecord(collection, row).isErr()).toBe(true);
    }
  });
}
