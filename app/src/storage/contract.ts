/**
 * The behaviour every StorageAdapter must have. Each implementation's test
 * file calls `describeStorageContract` with a factory for a fresh, empty store.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  setSystemTime,
  test,
} from "bun:test";
import type { ResultAsync } from "neverthrow";
import { type ChangeOrigin, stateOf } from "./change-log";
import { recordedAs } from "./origin";
import type {
  BatchWrite,
  Collection,
  JsonValue,
  RestoreError,
  Snapshot,
  StorageAdapter,
  StorageError,
  WorldRecords,
} from "./types";

/** A content tree with nested blocks, marks, links, an AI segment and block IDs. */
export const contentFixture: JsonValue = [
  {
    type: "h1",
    id: "b_title",
    children: [{ text: "The Salt Road" }],
  },
  {
    type: "p",
    id: "b_7f3a",
    children: [
      { text: "Mara crossed the " },
      { text: "Ashen Flats", bold: true },
      { text: " at dusk, " },
      { text: "half", italic: true, bold: true },
      { text: " expecting the " },
      {
        type: "a",
        id: "b_link1",
        url: "wc://entry/kestrel-guild",
        children: [{ text: "Kestrel Guild" }],
      },
      { text: " to be waiting." },
    ],
  },
  {
    type: "blockquote",
    id: "b_q1",
    children: [
      {
        type: "p",
        id: "b_q1p",
        children: [{ text: "No one trades salt for water.", code: true }],
      },
    ],
  },
  {
    type: "ul",
    id: "b_list",
    children: [
      {
        type: "li",
        id: "b_li1",
        children: [
          { type: "lic", id: "b_li1c", children: [{ text: "First rule" }] },
          {
            type: "ul",
            id: "b_list_nested",
            children: [
              {
                type: "li",
                id: "b_li2",
                children: [
                  {
                    type: "lic",
                    id: "b_li2c",
                    children: [{ text: "Nested, struck", strikethrough: true }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    type: "ai_segment",
    id: "seg_01",
    status: "pending",
    children: [
      {
        type: "p",
        id: "b_gen1",
        children: [{ text: "The wind carried voices — “unicode” too. ✦" }],
      },
    ],
  },
  { type: "hr", id: "b_hr", children: [{ text: "" }] },
  {
    type: "p",
    id: "b_numbers",
    meta: { depth: 0, weight: -1.5, flags: [true, false, null] },
    children: [{ text: "" }],
  },
];

/** A world with no records. */
export const emptyWorld: WorldRecords = {
  documents: [],
  worldEntries: [],
  annotations: [],
  requests: [],
  snapshots: [],
  outlines: [],
  timelines: [],
  storyRecords: [],
  agentRecords: [],
  talkRecords: [],
  treeRecords: [],
};

async function value<T>(
  result: ResultAsync<T, StorageError | RestoreError>,
): Promise<T> {
  return (await result)._unsafeUnwrap();
}

async function error<T, E extends StorageError | RestoreError>(
  result: ResultAsync<T, E>,
): Promise<E> {
  return (await result)._unsafeUnwrapErr();
}

const canonicalData = (record: { data: JsonValue }) =>
  JSON.stringify(record.data);

export function describeStorageContract(
  implementation: string,
  open: () => Promise<StorageAdapter>,
): void {
  describe(`${implementation} storage contract`, () => {
    let storage: StorageAdapter;
    beforeEach(async () => {
      storage = await open();
    });
    afterEach(() => {
      storage.close();
    });

    function describeCollection<T>(
      name: string,
      collection: () => Collection<T>,
      make: (key: string, version: number) => T,
    ): void {
      describe(name, () => {
        test("saves and loads a record", async () => {
          await value(collection().save(make("k1", 1)));
          expect<unknown>(await value(collection().load("k1"))).toEqual(
            make("k1", 1),
          );
        });

        test("save replaces the record with the same key", async () => {
          await value(collection().save(make("k1", 1)));
          await value(collection().save(make("k1", 2)));
          expect<unknown>(await value(collection().load("k1"))).toEqual(
            make("k1", 2),
          );
          expect(await value(collection().list())).toHaveLength(1);
        });

        test("lists every record in ascending key order", async () => {
          for (const key of ["k2", "k3", "k1"]) {
            await value(collection().save(make(key, 1)));
          }
          expect(await value(collection().list())).toEqual([
            make("k1", 1),
            make("k2", 1),
            make("k3", 1),
          ]);
        });

        test("deletes a record", async () => {
          await value(collection().save(make("k1", 1)));
          await value(collection().save(make("k2", 1)));
          await value(collection().delete("k1"));
          expect(await value(collection().list())).toEqual([make("k2", 1)]);
          expect(await error(collection().load("k1"))).toEqual({
            kind: "not_found",
            collection: expect.any(String),
            id: "k1",
          });
        });

        test("deleting a missing record succeeds", async () => {
          await value(collection().delete("missing"));
        });

        test("delete leaves a tombstone with when it ran", async () => {
          await value(collection().save(make("k1", 1)));
          const before = Date.now();
          await value(collection().delete("k1"));
          const after = Date.now();
          const [tombstone, ...rest] = await value(
            collection().listTombstones(),
          );
          expect(rest).toEqual([]);
          expect(tombstone?.key).toBe("k1");
          expect(tombstone?.deletedAt).toBeGreaterThanOrEqual(before);
          expect(tombstone?.deletedAt).toBeLessThanOrEqual(after);
          expect(await value(collection().list())).toEqual([]);
          expect(await error(collection().load("k1"))).toMatchObject({
            kind: "not_found",
            id: "k1",
          });
        });

        test("deleting a missing record leaves a tombstone too", async () => {
          await value(collection().delete("missing"));
          expect(
            (await value(collection().listTombstones())).map((t) => t.key),
          ).toEqual(["missing"]);
        });

        test("lists tombstones in ascending key order, live keys left out", async () => {
          for (const key of ["k1", "k2", "k3", "k4"]) {
            await value(collection().save(make(key, 1)));
          }
          for (const key of ["k3", "k1", "k4"]) {
            await value(collection().delete(key));
          }
          expect(
            (await value(collection().listTombstones())).map((t) => t.key),
          ).toEqual(["k1", "k3", "k4"]);
          expect(await value(collection().list())).toEqual([make("k2", 1)]);
        });

        test("save after a delete brings the record back", async () => {
          await value(collection().save(make("k1", 1)));
          await value(collection().delete("k1"));
          await value(collection().save(make("k1", 2)));
          expect<unknown>(await value(collection().load("k1"))).toEqual(
            make("k1", 2),
          );
          expect(await value(collection().list())).toEqual([make("k1", 2)]);
          expect(await value(collection().listTombstones())).toEqual([]);
        });

        test("loading a missing record is a not_found error", async () => {
          expect(await error(collection().load("missing"))).toMatchObject({
            kind: "not_found",
            id: "missing",
          });
        });
      });
    }

    describeCollection(
      "documents",
      () => storage.documents,
      (id, version) => ({
        id,
        title: `Chapter ${version}`,
        content: contentFixture,
        updatedAt: version,
      }),
    );
    describeCollection(
      "worldEntries",
      () => storage.worldEntries,
      (documentId, version) => ({
        documentId,
        facts: { kind: "character", aliases: ["Mara", "the Salter"], version },
        updatedAt: version,
      }),
    );
    describeCollection(
      "annotations",
      () => storage.annotations,
      (id, version) => ({
        id,
        documentId: "doc1",
        kind: "ai_provenance",
        data: { model: "local", messages: [{ role: "user", text: "go" }] },
        updatedAt: version,
      }),
    );
    describeCollection(
      "requests",
      () => storage.requests,
      (id, version) => ({
        id,
        documentId: version % 2 === 0 ? null : "doc1",
        request: { prompt: "Continue the scene.", temperature: 0.7 },
        createdAt: version,
      }),
    );

    describeCollection(
      "outlines",
      () => storage.outlines,
      (id, version) => ({
        id,
        books: [
          {
            id: "book1",
            title: `Book ${version}`,
            chapters: [
              { id: "ch1", title: "Arrival", scenes: ["doc1", "doc2"] },
              { id: "ch2", title: "Empty", scenes: [] },
            ],
          },
        ],
        updatedAt: version,
      }),
    );

    describeCollection(
      "timelines",
      () => storage.timelines,
      (id, version) => ({
        id,
        timeline: {
          version,
          events: [{ id: "e1", label: "The coronation" }],
          positions: [],
        },
        updatedAt: version,
      }),
    );

    describeCollection(
      "storyRecords",
      () => storage.storyRecords,
      (id, version) => ({
        id,
        kind: "drive",
        data: {
          id,
          actorId: null,
          want: `Version ${version}`,
          origins: ["e1"],
          turns: [{ how: "flipped", into: "d2", note: "" }],
        },
        updatedAt: version,
      }),
    );

    test("a document's content tree round-trips losslessly", async () => {
      const document = {
        id: "doc1",
        title: "The Salt Road",
        content: structuredClone(contentFixture),
        updatedAt: 1_760_000_000_000,
      };
      await value(storage.documents.save(document));
      const loaded = await value(storage.documents.load("doc1"));
      expect(loaded).toEqual(document);
      expect(loaded.content).toStrictEqual(contentFixture);
    });

    describeCollection(
      "agentRecords",
      () => storage.agentRecords,
      (id, version) => ({
        id,
        sessionId: "s1",
        kind: "step",
        data: { request: { messages: [] }, version },
        updatedAt: version,
      }),
    );

    test("agent records can be listed for one session", async () => {
      const record = (id: string, sessionId: string) => ({
        id: `${sessionId}/${id}`,
        sessionId,
        kind: "step",
        data: { id },
        updatedAt: 1,
      });
      await value(storage.agentRecords.save(record("step/2", "s1")));
      await value(storage.agentRecords.save(record("session", "s2")));
      await value(storage.agentRecords.save(record("session", "s1")));
      await value(storage.agentRecords.save(record("step/1", "s1")));
      expect(await value(storage.agentRecords.listForSession("s1"))).toEqual([
        record("session", "s1"),
        record("step/1", "s1"),
        record("step/2", "s1"),
      ]);
      expect(await value(storage.agentRecords.listForSession("none"))).toEqual(
        [],
      );
      await value(storage.agentRecords.delete("s1/step/1"));
      expect(await value(storage.agentRecords.listForSession("s1"))).toEqual([
        record("session", "s1"),
        record("step/2", "s1"),
      ]);
    });

    describeCollection(
      "talkRecords",
      () => storage.talkRecords,
      (id, version) => ({
        id,
        topicId: "t1",
        kind: "message",
        data: { body: "Is the ferry late?", version },
        updatedAt: version,
      }),
    );

    describeCollection(
      "treeRecords",
      () => storage.treeRecords,
      (id, version) => ({
        id,
        treeId: "tree1",
        kind: "node",
        data: { direction: "A city under the sea", version },
        updatedAt: version,
      }),
    );

    test("tree records can be listed for one tree", async () => {
      const record = (id: string, treeId: string) => ({
        id: `${treeId}/${id}`,
        treeId,
        kind: "node",
        data: { id },
        updatedAt: 1,
      });
      await value(storage.treeRecords.save(record("tree", "a")));
      await value(storage.treeRecords.save(record("node/1", "b")));
      await value(storage.treeRecords.save(record("node/1", "a")));
      expect(await value(storage.treeRecords.listForTree("a"))).toEqual([
        record("node/1", "a"),
        record("tree", "a"),
      ]);
      expect(await value(storage.treeRecords.listForTree("none"))).toEqual([]);
    });

    test("talk records can be listed for one topic and by kind", async () => {
      const record = (id: string, topicId: string, kind: string) => ({
        id: `${topicId}/${id}`,
        topicId,
        kind,
        data: { id },
        updatedAt: 1,
      });
      const t1 = record("topic", "t1", "topic");
      const t2 = record("topic", "t2", "topic");
      const m1 = record("message/000001", "t1", "message");
      const m2 = record("message/000002", "t1", "message");
      for (const r of [m2, t2, t1, m1]) {
        await value(storage.talkRecords.save(r));
      }
      expect(await value(storage.talkRecords.listForTopic("t1"))).toEqual([
        m1,
        m2,
        t1,
      ]);
      expect(await value(storage.talkRecords.listOfKind("topic"))).toEqual([
        t1,
        t2,
      ]);
      expect(await value(storage.talkRecords.listForTopic("none"))).toEqual([]);
      await value(storage.talkRecords.delete("t1/message/000001"));
      expect(await value(storage.talkRecords.listOfKind("message"))).toEqual([
        m2,
      ]);
    });

    test("stored records are not shared with the caller", async () => {
      const content = structuredClone(contentFixture);
      await value(
        storage.documents.save({
          id: "doc1",
          title: "t",
          content,
          updatedAt: 1,
        }),
      );
      if (Array.isArray(content)) content.pop();
      const loaded = await value(storage.documents.load("doc1"));
      expect(loaded.content).toEqual(contentFixture);
      if (Array.isArray(loaded.content)) loaded.content.pop();
      expect((await value(storage.documents.load("doc1"))).content).toEqual(
        contentFixture,
      );
    });

    test("annotations can be listed for one document", async () => {
      const annotation = (id: string, documentId: string) => ({
        id,
        documentId,
        kind: "entity_candidate",
        data: { name: id },
        updatedAt: 1,
      });
      await value(storage.annotations.save(annotation("seg_b", "doc1")));
      await value(storage.annotations.save(annotation("b_other", "doc2")));
      await value(storage.annotations.save(annotation("b_a", "doc1")));
      expect(await value(storage.annotations.listForDocument("doc1"))).toEqual([
        annotation("b_a", "doc1"),
        annotation("seg_b", "doc1"),
      ]);
      expect(await value(storage.annotations.listForDocument("none"))).toEqual(
        [],
      );
      await value(storage.annotations.delete("seg_b"));
      expect(await value(storage.annotations.listForDocument("doc1"))).toEqual([
        annotation("b_a", "doc1"),
      ]);
    });

    test("a collection's tombstones are its own", async () => {
      await value(storage.documents.delete("shared-key"));
      expect(await value(storage.annotations.listTombstones())).toEqual([]);
      expect(await value(storage.storyRecords.listTombstones())).toEqual([]);
      expect(
        (await value(storage.documents.listTombstones())).map((t) => t.key),
      ).toEqual(["shared-key"]);
    });

    describe("snapshots", () => {
      test("are listed per document, oldest first", async () => {
        const saved = [];
        for (const [documentId, reason] of [
          ["doc1", "periodic"],
          ["doc2", "periodic"],
          ["doc1", "accepted_ai_change"],
          ["doc1", "periodic"],
        ] as const) {
          saved.push(
            await value(
              storage.snapshots.save({ documentId, reason, content: [] }),
            ),
          );
        }
        const listed = await value(storage.snapshots.list("doc1"));
        expect(listed.map((info) => info.reason)).toEqual([
          "periodic",
          "accepted_ai_change",
          "periodic",
        ]);
        expect(listed).toEqual(
          saved.filter((info) => info.documentId === "doc1"),
        );
        const ids = listed.map((info) => info.id);
        expect(ids).toEqual([...ids].sort((a, b) => a - b));
        expect(new Set(ids).size).toBe(3);
        expect(listed.every((info) => !("content" in info))).toBe(true);
        expect(await value(storage.snapshots.list("none"))).toEqual([]);
      });

      test("load returns the saved content losslessly", async () => {
        const info = await value(
          storage.snapshots.save({
            documentId: "doc1",
            reason: "accepted_ai_change",
            content: contentFixture,
          }),
        );
        expect(await value(storage.snapshots.load(info.id))).toEqual({
          ...info,
          content: contentFixture,
        });
      });

      test("loading a missing snapshot is a not_found error", async () => {
        expect(await error(storage.snapshots.load(999))).toEqual({
          kind: "not_found",
          collection: "snapshots",
          id: "999",
        });
      });
    });

    describe("batch", () => {
      const document = (title: string) => ({
        id: "doc1",
        title,
        content: contentFixture,
        updatedAt: 2,
      });
      const annotation = {
        id: "seg_01",
        documentId: "doc1",
        kind: "ai_provenance",
        data: { model: "local" },
        updatedAt: 2,
      };

      test("writes a document, an annotation and a snapshot together", async () => {
        const infos = await value(
          storage.batch([
            { kind: "saveDocument", record: document("After") },
            { kind: "saveAnnotation", record: annotation },
            {
              kind: "saveSnapshot",
              snapshot: {
                documentId: "doc1",
                reason: "accepted_ai_change",
                content: contentFixture,
              },
            },
          ]),
        );
        expect(await value(storage.documents.load("doc1"))).toEqual(
          document("After"),
        );
        expect(await value(storage.annotations.load("seg_01"))).toEqual(
          annotation,
        );
        expect(infos).toHaveLength(1);
        expect(await value(storage.snapshots.list("doc1"))).toEqual(infos);
        const [info] = infos;
        if (info === undefined) throw new Error("expected a snapshot");
        expect(info.reason).toBe("accepted_ai_change");
        expect(await value(storage.snapshots.load(info.id))).toEqual({
          ...info,
          content: contentFixture,
        });
      });

      // A function can't be stored, so each of these fails part-way: after
      // the document is written, at the annotation or at the snapshot.
      const unstorable = [() => undefined] as unknown as JsonValue;
      test.each([
        ["an annotation", { ...annotation, data: unstorable }, contentFixture],
        ["a snapshot", annotation, unstorable],
      ])("writes nothing when %s fails", async (_, record, content) => {
        await value(storage.documents.save(document("Before")));
        const failure = await error(
          storage.batch([
            { kind: "saveDocument", record: document("After") },
            { kind: "saveAnnotation", record },
            {
              kind: "saveSnapshot",
              snapshot: {
                documentId: "doc1",
                reason: "accepted_ai_change",
                content,
              },
            },
          ]),
        );
        expect(failure).toMatchObject({
          kind: "failure",
          operation: "save",
          collection: "documents",
          id: "doc1",
        });
        expect(await value(storage.documents.load("doc1"))).toEqual(
          document("Before"),
        );
        expect(await error(storage.annotations.load("seg_01"))).toMatchObject({
          kind: "not_found",
        });
        expect(await value(storage.snapshots.list("doc1"))).toEqual([]);
      });

      const storyRecord = (id: string, want: JsonValue) => ({
        id,
        kind: "drive",
        data: { id, want },
        updatedAt: 3,
      });

      test("saves and deletes story records together", async () => {
        await value(storage.storyRecords.save(storyRecord("drive/a", "old")));
        await value(storage.storyRecords.save(storyRecord("drive/b", "gone")));
        expect(
          await value(
            storage.batch([
              {
                kind: "saveStoryRecord",
                record: storyRecord("drive/a", "new"),
              },
              { kind: "deleteStoryRecord", id: "drive/b" },
              { kind: "saveStoryRecord", record: storyRecord("drive/c", "c") },
              { kind: "deleteStoryRecord", id: "drive/missing" },
            ]),
          ),
        ).toEqual([]);
        expect(await value(storage.storyRecords.list())).toEqual([
          storyRecord("drive/a", "new"),
          storyRecord("drive/c", "c"),
        ]);
      });

      test("deletes no story record when a later write fails", async () => {
        await value(storage.storyRecords.save(storyRecord("drive/a", "kept")));
        const failure = await error(
          storage.batch([
            { kind: "deleteStoryRecord", id: "drive/a" },
            {
              kind: "saveStoryRecord",
              record: storyRecord("drive/b", unstorable),
            },
          ]),
        );
        expect(failure).toMatchObject({
          kind: "failure",
          operation: "delete",
          collection: "storyRecords",
          id: "drive/a",
        });
        expect(await value(storage.storyRecords.list())).toEqual([
          storyRecord("drive/a", "kept"),
        ]);
        expect(await value(storage.storyRecords.listTombstones())).toEqual([]);
      });

      test("saves agent records together, or none of them", async () => {
        const agentRecord = (id: string, data: JsonValue) => ({
          id: `s1/${id}`,
          sessionId: "s1",
          kind: id,
          data,
          updatedAt: 4,
        });
        await value(
          storage.batch([
            {
              kind: "saveAgentRecord",
              record: agentRecord("session", { steps: 1 }),
            },
            { kind: "saveAgentRecord", record: agentRecord("step", { n: 1 }) },
          ]),
        );
        const failure = await error(
          storage.batch([
            {
              kind: "saveAgentRecord",
              record: agentRecord("session", { steps: 2 }),
            },
            {
              kind: "saveAgentRecord",
              record: agentRecord("step", unstorable),
            },
          ]),
        );
        expect(failure).toMatchObject({
          kind: "failure",
          operation: "save",
          collection: "agentRecords",
          id: "s1/session",
        });
        expect(await value(storage.agentRecords.listForSession("s1"))).toEqual([
          agentRecord("session", { steps: 1 }),
          agentRecord("step", { n: 1 }),
        ]);
      });

      test("saves talk records together, or none of them", async () => {
        const talkRecord = (id: string, kind: string, data: JsonValue) => ({
          id: `t1/${id}`,
          topicId: "t1",
          kind,
          data,
          updatedAt: 4,
        });
        const topic = talkRecord("topic", "topic", { title: "Ferry" });
        const first = talkRecord("message/000001", "message", { body: "a" });
        await value(
          storage.batch([
            { kind: "saveTalkRecord", record: topic },
            { kind: "saveTalkRecord", record: first },
          ]),
        );
        const failure = await error(
          storage.batch([
            {
              kind: "saveTalkRecord",
              record: talkRecord("topic", "topic", { title: "Changed" }),
            },
            {
              kind: "saveTalkRecord",
              record: talkRecord("message/000002", "message", unstorable),
            },
          ]),
        );
        expect(failure).toMatchObject({
          kind: "failure",
          operation: "save",
          collection: "talkRecords",
          id: "t1/topic",
        });
        expect(await value(storage.talkRecords.listForTopic("t1"))).toEqual([
          first,
          topic,
        ]);
      });

      test("saves and deletes tree records together, or none of them", async () => {
        const record = (id: string, data: JsonValue = { id }) => ({
          id,
          treeId: "a",
          kind: "node",
          data,
          updatedAt: 1,
        });
        await value(storage.treeRecords.save(record("a/node/1")));
        const unstorable = (() => undefined) as unknown as JsonValue;
        expect(
          await error(
            storage.batch([
              { kind: "deleteTreeRecord", id: "a/node/1" },
              {
                kind: "saveTreeRecord",
                record: record("a/node/2", unstorable),
              },
            ]),
          ),
        ).toMatchObject({ kind: "failure", collection: "treeRecords" });
        expect(await value(storage.treeRecords.list())).toEqual([
          record("a/node/1"),
        ]);
        await value(
          storage.batch([
            { kind: "deleteTreeRecord", id: "a/node/1" },
            { kind: "saveTreeRecord", record: record("a/node/2") },
          ]),
        );
        expect(await value(storage.treeRecords.list())).toEqual([
          record("a/node/2"),
        ]);
        expect(
          (await value(storage.treeRecords.listTombstones())).map((t) => t.key),
        ).toEqual(["a/node/1"]);
      });

      test("saving a document and annotation after their delete brings them back", async () => {
        await value(storage.documents.save(document("Before")));
        await value(storage.annotations.save(annotation));
        await value(storage.documents.delete("doc1"));
        await value(storage.annotations.delete("seg_01"));
        expect(
          await value(storage.annotations.listForDocument("doc1")),
        ).toEqual([]);
        await value(
          storage.batch([
            { kind: "saveDocument", record: document("After") },
            { kind: "saveAnnotation", record: annotation },
          ]),
        );
        expect(await value(storage.documents.load("doc1"))).toEqual(
          document("After"),
        );
        expect(
          await value(storage.annotations.listForDocument("doc1")),
        ).toEqual([annotation]);
        expect(await value(storage.documents.listTombstones())).toEqual([]);
        expect(await value(storage.annotations.listTombstones())).toEqual([]);
      });

      test("deleting a story record leaves a tombstone; saving it again removes it", async () => {
        await value(storage.storyRecords.save(storyRecord("drive/a", "a")));
        const before = Date.now();
        await value(
          storage.batch([{ kind: "deleteStoryRecord", id: "drive/a" }]),
        );
        const [tombstone] = await value(storage.storyRecords.listTombstones());
        expect(tombstone?.key).toBe("drive/a");
        expect(tombstone?.deletedAt).toBeGreaterThanOrEqual(before);
        await value(
          storage.batch([
            { kind: "saveStoryRecord", record: storyRecord("drive/a", "back") },
          ]),
        );
        expect(await value(storage.storyRecords.list())).toEqual([
          storyRecord("drive/a", "back"),
        ]);
        expect(await value(storage.storyRecords.listTombstones())).toEqual([]);
      });

      test("an empty batch succeeds", async () => {
        expect(await value(storage.batch([]))).toEqual([]);
      });
    });

    describe("dump and restore", () => {
      const documentB = { id: "doc-b", title: "B", content: [], updatedAt: 2 };
      const world: WorldRecords = {
        documents: [
          { id: "doc-a", title: "A", content: contentFixture, updatedAt: 1 },
          documentB,
        ],
        worldEntries: [
          { documentId: "doc-a", facts: { aliases: ["Mara"] }, updatedAt: 3 },
        ],
        annotations: [
          {
            id: "seg_01",
            documentId: "doc-a",
            kind: "ai_provenance",
            data: { model: "local" },
            updatedAt: 4,
          },
        ],
        requests: [
          {
            id: "req-1",
            documentId: null,
            request: { messages: [] },
            createdAt: 5,
          },
        ],
        // IDs with a gap, and one for a document that no longer exists.
        snapshots: [
          {
            id: 3,
            documentId: "doc-a",
            reason: "periodic",
            createdAt: 6,
            content: contentFixture,
          },
          {
            id: 7,
            documentId: "doc-gone",
            reason: "repaired_on_load",
            createdAt: 7,
            content: { not: "a content tree" },
          },
        ],
        outlines: [
          {
            id: "outline",
            books: [
              {
                id: "book-1",
                title: "One",
                chapters: [{ id: "ch-1", title: "I", scenes: ["doc-a"] }],
              },
            ],
            updatedAt: 8,
          },
        ],
        timelines: [{ id: "timeline", timeline: { events: [] }, updatedAt: 9 }],
        storyRecords: [
          {
            id: "actor/mara",
            kind: "actor",
            data: { id: "mara" },
            updatedAt: 1,
          },
          { id: "story", kind: "story", data: { premise: "p" }, updatedAt: 1 },
        ],
        agentRecords: [
          {
            id: "s1/session",
            sessionId: "s1",
            kind: "session",
            data: { role: "plan" },
            updatedAt: 10,
          },
        ],
        talkRecords: [
          {
            id: "t1/topic",
            topicId: "t1",
            kind: "topic",
            data: { title: "Ferry" },
            updatedAt: 11,
          },
        ],
        treeRecords: [
          {
            id: "tree1/node/n1",
            treeId: "tree1",
            kind: "node",
            data: { text: "A drowned city." },
            updatedAt: 12,
          },
        ],
      };

      test("an empty store dumps empty collections", async () => {
        expect(await value(storage.dump())).toEqual(emptyWorld);
      });

      test("dump returns every record a restore wrote, unchanged", async () => {
        await value(storage.restore(world));
        expect(await value(storage.dump())).toEqual(world);
        expect(await value(storage.snapshots.load(7))).toEqual(
          world.snapshots[1] as Snapshot,
        );
        expect(await value(storage.snapshots.list("doc-a"))).toEqual([
          { id: 3, documentId: "doc-a", reason: "periodic", createdAt: 6 },
        ]);
      });

      test("dump lists what the collections saved", async () => {
        await value(storage.documents.save(documentB));
        const info = await value(
          storage.snapshots.save({
            documentId: "doc-b",
            reason: "periodic",
            content: [],
          }),
        );
        expect(await value(storage.dump())).toMatchObject({
          documents: [documentB],
          snapshots: [{ ...info, content: [] }],
        });
      });

      test("snapshots saved after a restore get higher IDs", async () => {
        await value(storage.restore(world));
        const info = await value(
          storage.snapshots.save({
            documentId: "doc-a",
            reason: "periodic",
            content: [],
          }),
        );
        expect(info.id).toBeGreaterThan(7);
      });

      test("a restore that fails part-way writes nothing", async () => {
        const unstorable = [() => undefined] as unknown as JsonValue;
        const failure = await error(
          storage.restore({
            ...world,
            storyRecords: [
              { id: "story", kind: "story", data: unstorable, updatedAt: 1 },
            ],
          }),
        );
        expect(failure).toMatchObject({
          kind: "failure",
          operation: "save",
          collection: "documents",
        });
        expect(await value(storage.documents.list())).toEqual([]);
        expect(await value(storage.snapshots.list("doc-a"))).toEqual([]);
      });

      const starter = {
        id: "folder/starter",
        kind: "folder",
        data: { id: "starter" },
        updatedAt: 1,
      };
      const onlyStarter = (records: readonly { id: string }[]) =>
        records.every((record) => record.id === starter.id);

      test("a restore refuses a store that holds a record, and writes nothing", async () => {
        await value(storage.storyRecords.save(starter));
        const before = await value(storage.dump());
        expect(await error(storage.restore(world))).toEqual({
          kind: "store_not_empty",
          collection: "storyRecords",
        });
        expect(await value(storage.dump())).toEqual(before);

        const other = await open();
        await value(
          other.talkRecords.save({
            id: "t9/topic",
            topicId: "t9",
            kind: "topic",
            data: {},
            updatedAt: 1,
          }),
        );
        expect(
          await error(other.restore(world, { replaceableStory: onlyStarter })),
        ).toEqual({ kind: "store_not_empty", collection: "talkRecords" });
        other.close();
      });

      test("a restore replaces the story records it is told it may, leaving tombstones", async () => {
        await value(storage.storyRecords.save(starter));
        await value(storage.restore(world, { replaceableStory: onlyStarter }));
        // The world is exactly what was restored.
        expect(await value(storage.dump())).toEqual(world);
        expect(
          (await value(storage.storyRecords.listTombstones())).map(
            (t) => t.key,
          ),
        ).toEqual([starter.id]);
      });

      test("of two restores at once, the second sees the first's records and refuses", async () => {
        await value(storage.storyRecords.save(starter));
        const other: WorldRecords = {
          ...emptyWorld,
          documents: [{ id: "doc-z", title: "Z", content: [], updatedAt: 1 }],
        };
        const [first, second] = await Promise.all([
          storage.restore(world, { replaceableStory: onlyStarter }),
          storage.restore(other, { replaceableStory: onlyStarter }),
        ]);
        expect(first.isOk()).toBe(true);
        expect(second._unsafeUnwrapErr()).toMatchObject({
          kind: "store_not_empty",
        });
        expect(await value(storage.dump())).toEqual(world);
      });

      test("a write that lands before a restore makes it refuse", async () => {
        await value(storage.storyRecords.save(starter));
        const [, restored] = await Promise.all([
          storage.storyRecords.save({ ...starter, data: { id: "renamed" } }),
          storage.restore(world, {
            replaceableStory: (records) =>
              records.every(
                (r) =>
                  r.id === starter.id &&
                  canonicalData(r) === '{"id":"starter"}',
              ),
          }),
        ]);
        expect(restored._unsafeUnwrapErr()).toEqual({
          kind: "store_not_empty",
          collection: "storyRecords",
        });
        expect(await value(storage.storyRecords.list())).toEqual([
          { ...starter, data: { id: "renamed" } },
        ]);
      });

      test("a restore that fails removes nothing", async () => {
        await value(storage.storyRecords.save(starter));
        const unstorable = [() => undefined] as unknown as JsonValue;
        await error(
          storage.restore(
            {
              ...emptyWorld,
              storyRecords: [
                { id: "story", kind: "story", data: unstorable, updatedAt: 1 },
              ],
            },
            { replaceableStory: onlyStarter },
          ),
        );
        expect(await value(storage.storyRecords.list())).toEqual([starter]);
      });

      test("a restore removes the tombstones of the keys it writes", async () => {
        await value(storage.documents.delete("doc-a"));
        await value(storage.documents.delete("doc-other"));
        await value(storage.storyRecords.delete("story"));
        await value(storage.restore(world));
        expect(await value(storage.dump())).toEqual(world);
        expect(
          (await value(storage.documents.listTombstones())).map((t) => t.key),
        ).toEqual(["doc-other"]);
        expect(await value(storage.storyRecords.listTombstones())).toEqual([]);
      });
    });

    test("operations on a closed store fail as Results, not throws", async () => {
      storage.close();
      const document = { id: "d", title: "t", content: [], updatedAt: 1 };
      const failures = [
        await error(storage.documents.save(document)),
        await error(storage.documents.load("d")),
        await error(storage.worldEntries.list()),
        await error(storage.annotations.listForDocument("d")),
        await error(storage.agentRecords.listForSession("s")),
        await error(storage.talkRecords.listForTopic("t")),
        await error(storage.talkRecords.listOfKind("topic")),
        await error(storage.requests.delete("d")),
        await error(storage.timelines.listTombstones()),
        await error(storage.dump()),
        await error(storage.restore({ ...emptyWorld, documents: [document] })),
        await error(
          storage.batch([{ kind: "saveDocument", record: document }]),
        ),
        await error(
          storage.snapshots.save({
            documentId: "d",
            reason: "periodic",
            content: [],
          }),
        ),
      ];
      for (const failure of failures) {
        expect(failure).toMatchObject({ kind: "failure" });
        expect(failure.kind === "failure" && failure.message).toContain(
          "failed",
        );
      }
      expect(failures[0]).toMatchObject({
        operation: "save",
        collection: "documents",
        id: "d",
      });
    });

    describe("change log", () => {
      const origin: ChangeOrigin = { who: "writer", label: "test" };
      const text = (id: string, words: string): JsonValue => ({
        type: "p",
        id,
        children: [{ text: words }],
      });
      const doc = (content: JsonValue, updatedAt = 1, title = "One") => ({
        id: "d1",
        title,
        content,
        updatedAt,
      });
      const last = async () => {
        const entries = await value(storage.history.log());
        return entries.at(-1);
      };
      /** The log and the records must always tell the same story. */
      const expectReplayed = async () =>
        expect(await value(storage.history.worldAt())).toEqual(
          stateOf(await value(storage.dump())),
        );

      const row = (id: string, more: Record<string, JsonValue> = {}) => ({
        id,
        kind: "k",
        data: { id },
        updatedAt: 1,
        ...more,
      });
      /** Every way to write one record, with the collection it writes. */
      const paths: [
        string,
        (as?: ChangeOrigin) => ResultAsync<unknown, StorageError>,
        (as?: ChangeOrigin) => ResultAsync<unknown, StorageError>,
      ][] = [
        [
          "documents",
          (as) => storage.documents.save(doc([text("a", "x")]), as),
          (as) => storage.documents.delete("d1", as),
        ],
        [
          "worldEntries",
          (as) =>
            storage.worldEntries.save(
              { documentId: "d1", facts: { a: 1 }, updatedAt: 1 },
              as,
            ),
          (as) => storage.worldEntries.delete("d1", as),
        ],
        [
          "annotations",
          (as) =>
            storage.annotations.save({ ...row("n1"), documentId: "d1" }, as),
          (as) => storage.annotations.delete("n1", as),
        ],
        [
          "outlines",
          (as) =>
            storage.outlines.save({ id: "o", books: [], updatedAt: 1 }, as),
          (as) => storage.outlines.delete("o", as),
        ],
        [
          "timelines",
          (as) =>
            storage.timelines.save(
              { id: "t", timeline: { events: [] }, updatedAt: 1 },
              as,
            ),
          (as) => storage.timelines.delete("t", as),
        ],
        [
          "storyRecords",
          (as) => storage.storyRecords.save(row("k/1"), as),
          (as) => storage.storyRecords.delete("k/1", as),
        ],
        [
          "talkRecords",
          (as) => storage.talkRecords.save({ ...row("t/1"), topicId: "t" }, as),
          (as) => storage.talkRecords.delete("t/1", as),
        ],
        [
          "treeRecords",
          (as) => storage.treeRecords.save({ ...row("r/1"), treeId: "r" }, as),
          (as) => storage.treeRecords.delete("r/1", as),
        ],
        [
          "agentRecords",
          (as) =>
            storage.agentRecords.save(
              { ...row("story-identities/x"), sessionId: "story-identities" },
              as,
            ),
          (as) => storage.agentRecords.delete("story-identities/x", as),
        ],
      ];

      test.each(
        paths,
      )("records a save and a delete in %s", async (name, save, remove) => {
        await value(save(origin));
        const saved = await last();
        expect(saved?.records).toHaveLength(1);
        expect(saved?.records[0]).toMatchObject({
          collection: name,
          before: null,
          after: 1,
        });
        expect(saved?.records[0]?.parts.length).toBeGreaterThan(0);
        await expectReplayed();
        await value(remove());
        const deleted = await last();
        expect(deleted?.seq).toBe((saved?.seq ?? 0) + 1);
        expect(deleted?.records[0]).toMatchObject({
          collection: name,
          before: 1,
          after: null,
        });
        await expectReplayed();
        const page = await value(storage.history.changes());
        // A write that names nobody is the app's.
        expect(page.changes.map(({ who, label }) => [who, label])).toEqual([
          ["app", null],
          ["writer", "test"],
        ]);
      });

      test("links requests and agent sessions, and never copies them", async () => {
        await value(
          storage.requests.save({
            id: "q1",
            documentId: null,
            request: { prompt: "SECRET PROMPT" },
            createdAt: 1,
          }),
        );
        expect(await last()).toMatchObject({
          records: [],
          links: [{ collection: "requests", key: "q1" }],
        });
        await value(
          storage.agentRecords.save({
            ...row("s1/step", { data: "SECRET STEP" }),
            sessionId: "s1",
          }),
        );
        expect(await last()).toMatchObject({
          records: [],
          links: [{ collection: "agentRecords", key: "s1/step" }],
        });
        await value(storage.agentRecords.delete("s1/step"));
        expect((await last())?.links).toEqual([
          { collection: "agentRecords", key: "s1/step", deleted: true },
        ]);
        const log = await value(storage.history.log());
        expect(log).toHaveLength(4);
        expect(JSON.stringify(log)).not.toContain("SECRET");
        // They changed nothing in the world, so nothing is listed.
        expect((await value(storage.history.changes())).changes).toEqual([]);
      });

      const everyBatchWrite: BatchWrite[] = [
        { kind: "saveDocument", record: doc([text("a", "x")]) },
        {
          kind: "saveAnnotation",
          record: { ...row("n1"), documentId: "d1" },
        },
        {
          kind: "saveSnapshot",
          snapshot: { documentId: "d1", reason: "periodic", content: [] },
        },
        { kind: "saveStoryRecord", record: row("k/new") },
        { kind: "deleteStoryRecord", id: "k/old" },
        {
          kind: "saveAgentRecord",
          record: { ...row("s1/step"), sessionId: "s1" },
        },
        {
          kind: "saveTalkRecord",
          record: { ...row("t/1"), topicId: "t" },
        },
        {
          kind: "saveTreeRecord",
          record: { ...row("r/1"), treeId: "r" },
        },
        { kind: "deleteTreeRecord", id: "r/old" },
        { kind: "deleteDocument", id: "d-old" },
        { kind: "deleteAnnotation", id: "n-old" },
        {
          kind: "saveWorldEntry",
          record: { documentId: "d1", facts: {}, updatedAt: 1 },
        },
        { kind: "deleteWorldEntry", id: "d-old" },
        {
          kind: "saveOutline",
          record: { id: "o1", books: [], updatedAt: 1 },
        },
        { kind: "deleteOutline", id: "o-old" },
        {
          kind: "saveTimeline",
          record: { id: "l1", timeline: {}, updatedAt: 1 },
        },
        { kind: "deleteTimeline", id: "l-old" },
      ];
      /** What the deletes above delete. */
      const saveOld = async () => {
        await value(storage.storyRecords.save(row("k/old")));
        await value(storage.treeRecords.save({ ...row("r/old"), treeId: "r" }));
        await value(storage.documents.save({ ...doc([]), id: "d-old" }));
        await value(
          storage.annotations.save({ ...row("n-old"), documentId: "d-old" }),
        );
        await value(
          storage.worldEntries.save({
            documentId: "d-old",
            facts: {},
            updatedAt: 1,
          }),
        );
        await value(
          storage.outlines.save({ id: "o-old", books: [], updatedAt: 1 }),
        );
        await value(
          storage.timelines.save({ id: "l-old", timeline: {}, updatedAt: 1 }),
        );
      };

      test("records a batch of every kind of write as one entry", async () => {
        await saveOld();
        const before = await last();
        await value(storage.batch(everyBatchWrite, origin));
        const entry = await last();
        expect(entry?.seq).toBe((before?.seq ?? 0) + 1);
        expect(
          entry?.records.map(({ collection, key }) => `${collection}:${key}`),
        ).toEqual([
          "documents:d1",
          "documents:d-old",
          "annotations:n1",
          "annotations:n-old",
          "storyRecords:k/new",
          "storyRecords:k/old",
          "talkRecords:t/1",
          "treeRecords:r/1",
          "treeRecords:r/old",
          "worldEntries:d1",
          "worldEntries:d-old",
          "outlines:o1",
          "outlines:o-old",
          "timelines:l1",
          "timelines:l-old",
        ]);
        for (const [collection, live] of [
          [storage.documents, ["d1"]],
          [storage.worldEntries, ["d1"]],
          [storage.outlines, ["o1"]],
          [storage.timelines, ["l1"]],
        ] as const) {
          const records: readonly object[] = await value(
            collection.list() as ResultAsync<object[], StorageError>,
          );
          expect(
            records.map(
              (record) =>
                Reflect.get(record, "id") ?? Reflect.get(record, "documentId"),
            ),
          ).toEqual([...live]);
          expect(await value(collection.listTombstones())).toHaveLength(1);
        }
        expect(entry?.links).toEqual([
          { collection: "agentRecords", key: "s1/step" },
        ]);
        await expectReplayed();
      });

      test("records nothing when a write fails", async () => {
        await value(storage.documents.save(doc([text("a", "x")])));
        const log = await value(storage.history.log());
        const unstorable = (() => undefined) as unknown as JsonValue;
        await error(storage.documents.save(doc(unstorable)));
        for (let at = 1; at <= everyBatchWrite.length; at++)
          await error(
            storage.batch([
              ...everyBatchWrite.slice(0, at),
              {
                kind: "saveStoryRecord",
                record: row("bad", { data: unstorable }),
              },
            ]),
          );
        await error(
          storage.restore({
            ...emptyWorld,
            documents: [doc(unstorable)],
          }),
        );
        expect(await value(storage.history.log())).toEqual(log);
        await expectReplayed();
      });

      test("records a restored file as a new start", async () => {
        await value(
          storage.restore(
            {
              ...emptyWorld,
              documents: [doc([text("a", "x")])],
              storyRecords: [row("k/1")],
              snapshots: [
                {
                  id: 7,
                  documentId: "d1",
                  reason: "periodic",
                  createdAt: 1,
                  content: [],
                },
              ],
            },
            undefined,
            { who: "writer", label: "importWorld" },
          ),
        );
        expect(await last()).toMatchObject({
          kind: "start",
          reason: "file",
          records: [],
          mark: { head: null, exact: false, snapshot: 7 },
        });
        expect(await value(storage.history.starts())).toHaveLength(2);
        await expectReplayed();
        await value(storage.documents.save(doc([text("a", "y")], 2)));
        await expectReplayed();
      });

      test("a write that changes nothing adds no entry", async () => {
        await value(storage.documents.save(doc([text("a", "x")])));
        const log = await value(storage.history.log());
        await value(storage.documents.save(doc([text("a", "x")])));
        await value(storage.storyRecords.delete("k/none"));
        await value(storage.batch([]));
        expect(await value(storage.history.log())).toEqual(log);
        // Saved again later with the same words: kept, but not listed.
        const listed = await value(storage.history.changes());
        await value(storage.documents.save(doc([text("a", "x")], 5)));
        await expectReplayed();
        expect(await value(storage.history.changes())).toEqual(listed);
      });

      test("stores the edited paragraph of a long scene, not the scene", async () => {
        const blocks = Array.from({ length: 200 }, (_, i) =>
          i === 90
            ? text("b90", "Old.")
            : text(`b${i}`, `Paragraph ${i}. ${"word ".repeat(80)}`),
        );
        await value(storage.documents.save(doc(blocks)));
        const before = text("b90", "Old.");
        const after = text("b90", "Rewritten.");
        const edited = blocks.map((block, i) => (i === 90 ? after : block));
        await value(storage.documents.save(doc(edited, 2)));
        const entry = await last();
        expect(entry?.records[0]?.parts).toEqual([
          { part: "block:b90", before, after },
        ]);
        expect(JSON.stringify(entry).length).toBeLessThan(1_500);
      });

      test("a paragraph keeps its history through an accepted AI segment", async () => {
        const segment = (words: string, updatedAt: number) =>
          doc(
            [
              text("a", "Before."),
              {
                type: "ai_segment",
                id: "seg",
                status: "pending",
                children: [text("p1", words), text("p2", "Two.")],
              },
            ],
            updatedAt,
          );
        await value(storage.documents.save(doc([text("a", "Before.")])));
        await value(storage.documents.save(segment("One.", 2)));
        await value(storage.documents.save(segment("One and more.", 3)));
        expect(
          (await last())?.records[0]?.parts.map(({ part }) => part),
        ).toEqual(["block:p1"]);
        // Accepting takes the paragraphs out of the segment, unchanged.
        await value(
          storage.documents.save(
            doc(
              [
                text("a", "Before."),
                text("p1", "One and more."),
                text("p2", "Two."),
              ],
              4,
            ),
          ),
        );
        const parts = (await last())?.records[0]?.parts.map(({ part }) => part);
        expect(parts?.sort()).toEqual(["block:seg", "children:seg", "order"]);
        await value(
          storage.documents.save(
            doc(
              [text("a", "Before."), text("p1", "Edited."), text("p2", "Two.")],
              5,
            ),
          ),
        );
        const { changes } = await value(
          storage.history.changes({ document: "d1", block: "p1" }),
        );
        const said = [];
        for (const { id } of changes)
          for (const { records } of await value(storage.history.entries(id)))
            for (const { part, before } of records.flatMap((r) => r.parts))
              if (part === "block:p1") said.push(before ?? null);
        expect(said).toEqual([
          text("p1", "One and more."),
          text("p1", "One."),
          null,
        ]);
        await expectReplayed();
      });

      test("groups writes that name one change, in their true order", async () => {
        const run: ChangeOrigin = {
          who: "agent",
          change: "agent-run:s1/0",
          why: { session: "s1" },
        };
        const agent = recordedAs(storage, run);
        await value(agent.storyRecords.save(row("k/1")));
        await value(storage.documents.save(doc([text("a", "x")]), origin));
        await value(agent.batch([{ kind: "deleteStoryRecord", id: "k/1" }]));
        const { changes } = await value(storage.history.changes());
        expect(changes).toHaveLength(2);
        expect(changes[0]).toMatchObject({
          id: "agent-run:s1/0",
          who: "agent",
          why: { session: "s1" },
          entries: 2,
          firstSeq: 2,
          lastSeq: 4,
        });
        expect(changes[1]).toMatchObject({ who: "writer", firstSeq: 3 });
        expect(
          (await value(storage.history.entries("agent-run:s1/0"))).map(
            ({ seq }) => seq,
          ),
        ).toEqual([2, 4]);
      });

      test("the origin nearest the write wins, in guarded writes too", async () => {
        const outer = recordedAs(storage, { who: "agent" });
        const inner = recordedAs(outer, { who: "generation" });
        await value(inner.storyRecords.save(row("k/1")));
        await value(inner.storyRecords.delete("k/1", { who: "device" }));
        await value(outer.storyRecords.save(row("k/1")));
        const { changes } = await value(storage.history.changes());
        expect(changes.map(({ who }) => who)).toEqual([
          "agent",
          "device",
          "generation",
        ]);
      });

      describe("typing", () => {
        const start = new Date("2026-01-01T00:00:00Z").getTime();
        beforeEach(() => {
          setSystemTime(start);
        });
        afterEach(() => {
          setSystemTime();
        });
        let words = 0;
        const type = (burst: string, as = storage) => {
          words += 1;
          return value(
            as.documents.save(doc([text("a", `${words}`)], words), {
              who: "writer",
              burst: { id: burst, document: "d1" },
            }),
          );
        };
        const at = (ms: number) => setSystemTime(start + ms);
        const sizes = async () =>
          (await value(storage.history.changes())).changes
            .map(({ who, entries }) => [who, entries])
            .reverse();

        test("is one change until a minute passes without a save", async () => {
          for (const ms of [0, 40_000, 99_999, 159_999]) {
            at(ms);
            await type("s1");
          }
          expect(await sizes()).toEqual([
            ["writer", 3],
            ["writer", 1],
          ]);
        });

        test("is one change for at most five minutes", async () => {
          for (let ms = 0; ms <= 330_000; ms += 30_000) {
            at(ms);
            await type("s1");
          }
          expect(await sizes()).toEqual([
            ["writer", 10],
            ["writer", 2],
          ]);
        });

        test("ends when the document closes", async () => {
          await type("s1");
          await type("s2");
          expect(await sizes()).toEqual([
            ["writer", 1],
            ["writer", 1],
          ]);
        });

        test("ends when anyone else changes the document, and only then", async () => {
          await type("s1");
          await value(storage.storyRecords.save(row("k/1"), { who: "agent" }));
          await type("s1");
          await value(
            storage.documents.save(doc([text("a", "theirs")], 90), {
              who: "device",
            }),
          );
          await type("s1");
          expect(await sizes()).toEqual([
            ["agent", 1],
            ["writer", 2],
            ["device", 1],
            ["writer", 1],
          ]);
        });

        test("ends when the clock is set back", async () => {
          at(600_000);
          await type("s1");
          at(0);
          await type("s1");
          expect(await sizes()).toHaveLength(2);
        });
      });

      test("lists changes by document and paragraph, newest first, in pages", async () => {
        const save = (id: string, blocks: JsonValue[], updatedAt: number) =>
          value(
            storage.documents.save(
              { id, title: id, content: blocks, updatedAt },
              { who: "writer", change: `c${updatedAt}` },
            ),
          );
        await save("d1", [text("a", "1"), text("b", "1")], 1);
        await save("d2", [text("a", "2")], 2);
        await save("d1", [text("a", "3"), text("b", "1")], 3);
        await save("d1", [text("a", "3"), text("b", "4")], 4);
        // An older change goes on: it is the newest again.
        await save("d1", [text("a", "5"), text("b", "4")], 1);
        const ids = async (
          query: Parameters<typeof storage.history.changes>[0],
        ) =>
          (await value(storage.history.changes(query))).changes.map(
            ({ id }) => id,
          );
        expect(await ids({})).toEqual(["c1", "c4", "c3", "c2"]);
        expect(await ids({ document: "d1" })).toEqual(["c1", "c4", "c3"]);
        expect(await ids({ document: "d1", block: "a" })).toEqual(["c1", "c3"]);
        expect(await ids({ document: "d1", block: "b" })).toEqual(["c4", "c1"]);
        expect(await ids({ document: "d2", block: "a" })).toEqual(["c2"]);
        expect(await ids({ version: "unknown" })).toEqual([]);

        const seen = [];
        let before: number | null | undefined;
        do {
          const page = await value(
            storage.history.changes({
              limit: 1,
              ...(before ? { before } : {}),
            }),
          );
          seen.push(...page.changes.map(({ id }) => id));
          before = page.next;
        } while (before !== null);
        expect(seen).toEqual(["c1", "c4", "c3", "c2"]);
      });

      test("rebuilds one record as of any entry", async () => {
        const at = [];
        for (const words of ["1", "2", "3"]) {
          await value(
            storage.documents.save(doc([text("a", words)], Number(words))),
          );
          await value(storage.storyRecords.save(row("k/1", { data: words })));
          at.push(await last());
        }
        await value(storage.documents.delete("d1"));
        const gone = await last();
        for (const [index, entry] of at.entries()) {
          if (!entry) throw new Error("expected an entry");
          const words = String(index + 1);
          expect(
            await value(storage.history.recordAt(entry, "documents", "d1")),
          ).toEqual(doc([text("a", words)], Number(words)));
          expect(
            await value(storage.history.recordAt(entry, "documents", "none")),
          ).toBeNull();
        }
        if (!gone) throw new Error("expected an entry");
        expect(
          await value(storage.history.recordAt(gone, "documents", "d1")),
        ).toBeNull();
        expect(
          await value(
            storage.history.recordAt(
              { device: "another", seq: 1 },
              "documents",
              "d1",
            ),
          ),
        ).toBeNull();
        // Nor does an entry the log doesn't have.
        await value(storage.documents.save(doc([text("a", "4")], 4)));
        for (const seq of [0, gone.seq + 2])
          expect(
            await value(
              storage.history.recordAt(
                { device: gone.device, seq },
                "documents",
                "d1",
              ),
            ),
          ).toBeNull();
      });
    });
  });
}
