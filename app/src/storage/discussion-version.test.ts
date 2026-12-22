import { expect, test } from "bun:test";
import { readTree, writeBlob, writeTree } from "isomorphic-git";
import {
  commitTree,
  documentTree,
  gitFiles,
  json,
  readWorld,
} from "../history/git";
import { checkRecordKey } from "../sync/protocol";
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
  return older;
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
        expect(checkRecordKey(collection, row.id, row, "record").isOk()).toBe(
          valid,
        );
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

    test(`${scope.kind} ${collection} refuses v2 chapter records hidden inside v3–5 files and accepts v6 on device and Worker`, async () => {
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
      expect(
        checkRecordKey(collection, record.id, record, "record").isOk(),
      ).toBe(true);
      for (const data of [
        { ...record.data, version: 1 },
        { ...record.data, version: 3 },
        { ...record.data, scope: { kind: "chapter" } },
        { ...record.data, scope: { kind: "scratchpad", quote: "private" } },
      ]) {
        const malformed = { ...record, data };
        expect(checkStoredRecord(collection, malformed).isErr()).toBe(true);
        expect(
          checkRecordKey(collection, record.id, malformed, "record").isErr(),
        ).toBe(true);
      }
    });
  }

test("Git reads mixed v3–v6 trees, retains v5 Trash and refuses downgraded manifests", async () => {
  const git = gitFiles();
  const records = await emptyRecords();
  const roots: { root: string; commit: string; version: number }[] = [];
  const save = async (version: number) => {
    const root = await documentTree(git, records, roots.at(-1)?.root);
    const previous = roots.at(-1);
    const commit = await commitTree(
      git,
      root,
      previous ? [previous.commit] : [],
      `World v${version}`,
      version,
    );
    roots.push({ root, commit, version });
    expect(await readWorld(git, commit)).toEqual(records);
    const manifest = (await readTree({ ...git, oid: root })).tree.find(
      (e) => e.path === "world.json",
    );
    const expected = await writeBlob({
      ...git,
      blob: json({ format: "demiurge-world", version }),
    });
    expect(manifest?.oid).toBe(expected);
    return root;
  };
  await save(3);
  records.documents.push({
    id: "demiurge:world-scratchpad",
    title: "Scratchpad",
    purpose: "world-scratchpad",
    content: [],
    updatedAt: 1,
  });
  await save(4);
  records.storyRecords.push({
    id: "trash/document/old",
    kind: "trash",
    data: { kind: "document", id: "old" },
    updatedAt: 1,
  });
  await save(5);
  records.talkRecords.push(topic, {
    ...topic,
    id: "excerpt/topic",
    topicId: "excerpt",
    data: { ...topic.data, scope: excerptScope },
  });
  records.agentRecords.push({
    ...session,
    data: { ...session.data, scope: excerptScope },
  });
  records.talkRecords.sort((a, b) => a.id.localeCompare(b.id));
  const root = await save(6);
  for (const version of [3, 4, 5]) {
    const tree = (await readTree({ ...git, oid: root })).tree;
    const oid = await writeBlob({
      ...git,
      blob: json({ format: "demiurge-world", version }),
    });
    const downgraded = await writeTree({
      ...git,
      tree: tree.map((e) => (e.path === "world.json" ? { ...e, oid } : e)),
    });
    await expect(
      readWorld(git, await commitTree(git, downgraded, [], "Downgraded", 7)),
    ).rejects.toThrow();
  }
  for (const saved of roots)
    expect((await readWorld(git, saved.commit)).talkRecords.length).toBe(
      saved.version === 6 ? 2 : 0,
    );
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
      expect(checkRecordKey(collection, row.id, row, "record").isErr()).toBe(
        true,
      );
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
      expect(checkRecordKey(collection, row.id, row, "record").isErr()).toBe(
        true,
      );
    }
  });
}
