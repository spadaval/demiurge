import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { projectPlain } from "~/content/projections";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { failure } from "~/storage/internal";
import { createMemoryStorage } from "~/storage/memory";
import type { StoredDocument, WorldEntry } from "~/storage/types";
import { exportWorld, importWorld } from "~/storage/world-file";
import { SCRATCHPAD_ID } from "~/story/scratchpad-id";
import {
  executeStoryCommand,
  loadStory,
  saveStory,
  storyToRecords,
} from "~/story/store";
import { newStory, type Scene, type Story } from "~/story/story";
import { prepareWiki } from "~/story/wiki";
import { createConnectedStorage } from "~/workspace/connected-storage";
import { createStorageConnection } from "~/workspace/connection";
import {
  legacyClaimsDocuments,
  legacyClaimsEntries,
  legacyClaimsStory,
} from "./fixtures/legacy-claims";
import { projectManuscript } from "./projection";
import {
  readSavedWriting,
  type SavedBody,
  type SavedWriting,
} from "./saved-view";

const value = async <T, E>(result: ResultAsync<T, E>): Promise<T> =>
  (await result)._unsafeUnwrap();
const required = <T>(item: T | undefined): T => {
  if (item === undefined) throw new Error("Missing fixture item");
  return item;
};
const scene = (id: string, documentId?: string): Scene => ({
  id,
  title: "Same scene",
  summary: `Plan for ${id}`,
  actors: [],
  depicts: [],
  pressures: [],
  reveals: [],
  implies: [],
  withholds: [],
  plants: [],
  paysOff: [],
  ...(documentId === undefined ? {} : { documentId }),
});
const document = (id: string, text = `Writing in ${id}`): StoredDocument => ({
  id,
  title: `Document ${id}`,
  content: [{ type: "p", id: "body", children: [{ text }] }],
  updatedAt: 1,
});
const entry = (
  documentId: string,
  kind: string,
  aliases: string[] = [],
): WorldEntry => ({
  documentId,
  updatedAt: 1,
  facts: {
    version: 1,
    kind,
    canonicalName: "a-name",
    template: null,
    formerNames: [],
    aliases,
    tags: [],
    fields: {},
    relations: [],
  },
});
const bodyText = (body: SavedBody) =>
  body.kind === "ready"
    ? projectPlain(body.content)._unsafeUnwrap().text
    : body.kind;
const identities = (view: SavedWriting) =>
  view.scenes.map((s) => [
    s.id,
    s.body.kind === "ready" ? s.body.documentId : s.body.kind,
    s.bookId,
    s.chapterId,
  ]);

for (const adapter of ["memory", "IndexedDB"] as const) {
  describe(`${adapter} saved writing`, () => {
    const open = () =>
      adapter === "memory"
        ? Promise.resolve(createMemoryStorage())
        : value(
            openIndexedDbStorage({
              name: "saved-writing",
              factory: new IDBFactory(),
            }),
          );

    test("scene, article and loose draft Find bodies share note cuts without changing saved writing or backup", async () => {
      const storage = await open();
      try {
        await value(
          saveStory(storage, {
            ...newStory(""),
            scenes: [scene("s", "scene-body")],
            actors: [
              {
                id: "a",
                name: "Article",
                kind: "person",
                notes: "",
                documentId: "article-body",
              },
            ],
          }),
        );
        for (const id of ["scene-body", "article-body", "draft-body"]) {
          await value(
            storage.documents.save({
              ...document(id),
              content: [
                {
                  type: "p",
                  id: "body",
                  children: [
                    { text: "He stopped. [[check " },
                    { text: "the", bold: true },
                    { text: " " },
                    {
                      type: "a",
                      url: "private-destination",
                      children: [{ text: "date]]" }],
                    },
                    { text: " Rain fell." },
                  ],
                },
              ],
            }),
          );
        }
        const backup = await value(exportWorld(storage));
        const view = await value(readSavedWriting(storage));
        const bodies = view.pages.flatMap((page) =>
          "body" in page && page.body.kind === "ready"
            ? [{ kind: page.kind, content: page.body.content }]
            : [],
        );
        expect(bodies.map((body) => body.kind)).toEqual([
          "scene",
          "article",
          "draft",
        ]);
        for (const body of bodies) {
          const result = projectManuscript(body.content)._unsafeUnwrap();
          expect(result.plain.text).toBe("He stopped. Rain fell.");
          expect(result.markdown).toBe("He stopped. Rain fell.\n");
          expect(result.count.words).toBe(4);
          expect(projectPlain(body.content)._unsafeUnwrap().text).toContain(
            "[[check the date]]",
          );
        }
        expect(await value(exportWorld(storage))).toBe(backup);
      } finally {
        storage.close();
      }
    });

    test("keeps exact identities in telling order through moves, Trash and restore", async () => {
      const storage = await open();
      const story: Story = {
        ...newStory(""),
        books: ["b2", "b1"].map((id) => ({
          id,
          title: "Same book",
          synopsis: `Synopsis ${id}`,
          notes: "PRIVATE container notes",
          order: 99,
        })),
        chapters: ["c2", "c1"].map((id, i) => ({
          id,
          bookId: i === 0 ? "b2" : "b1",
          title: "Same chapter",
          synopsis: `Synopsis ${id}`,
          notes: "PRIVATE chapter notes",
          order: 99,
        })),
        scenes: [
          { ...scene("z", "dz"), bookId: "b1", chapterId: "c1", updatedAt: 99 },
          { ...scene("planned"), bookId: "b1", chapterId: "c1" },
          { ...scene("a", "da"), bookId: "b2", chapterId: "c2", updatedAt: 1 },
          { ...scene("direct", "dd"), bookId: "b2" },
          scene("unassigned", "du"),
        ],
      };
      await value(saveStory(storage, story));
      for (const id of ["dz", "da", "dd", "du"])
        await value(storage.documents.save(document(id)));
      const first = await value(readSavedWriting(storage));
      expect(identities(first)).toEqual([
        ["z", "dz", "b1", "c1"],
        ["planned", "unlinked", "b1", "c1"],
        ["a", "da", "b2", "c2"],
        ["direct", "dd", "b2", undefined],
        ["unassigned", "du", undefined, undefined],
      ]);
      expect(first.manuscriptComplete).toBe(true);
      expect(first.scenes.map((s) => s.index)).toEqual([0, 1, 2, 3, 4]);
      expect(JSON.stringify(first)).not.toContain("PRIVATE");
      await value(
        executeStoryCommand(storage, {
          type: "moveScene",
          id: "unassigned",
          index: 0,
          bookId: "b1",
          chapterId: "c1",
        }),
      );
      expect(identities(await value(readSavedWriting(storage)))).toEqual([
        ["unassigned", "du", "b1", "c1"],
        ...identities(first).slice(0, 4),
      ]);
      await value(
        executeStoryCommand(storage, { type: "removeScene", id: "z" }),
      );
      const removed = await value(readSavedWriting(storage));
      expect(removed.scenes.map((s) => s.id)).toEqual([
        "unassigned",
        "planned",
        "a",
        "direct",
      ]);
      expect(
        removed.pages.some((p) => p.kind === "draft" && p.id === "dz"),
      ).toBe(false);
      expect(JSON.stringify(removed)).not.toContain("Writing in dz");
      await value(
        executeStoryCommand(storage, { type: "restoreScene", id: "z" }),
      );
      expect(identities(await value(readSavedWriting(storage)))).toEqual([
        ["unassigned", "du", "b1", "c1"],
        ...identities(first).slice(0, 4),
      ]);
      // Imported/partially synced runs may disagree with container grouping.
      await value(
        saveStory(storage, {
          ...story,
          scenes: ["z", "a", "planned", "direct", "unassigned"].map((id) =>
            required(story.scenes.find((s) => s.id === id)),
          ),
        }),
      );
      expect(
        (await value(readSavedWriting(storage))).scenes.map((s) => s.id),
      ).toEqual(["z", "a", "planned", "direct", "unassigned"]);
      storage.close();
    });

    test("distinguishes plans, empty bodies and failures, withholding every unsafe body", async () => {
      const storage = await open();
      const story: Story = {
        ...newStory(""),
        scenes: [
          scene("plan"),
          scene("empty", "empty"),
          scene("missing", "absent"),
          scene("invalid", "bad"),
          scene("s1", "shared"),
          scene("s2", "shared"),
          scene("scene-article", "article"),
          scene("reserved", SCRATCHPAD_ID),
          scene("purpose", "purpose"),
          scene("suppressed", "hidden"),
          scene("removed-owner", "hidden"),
        ],
        actors: [
          {
            id: "writer",
            name: "Active article",
            kind: "person",
            notes: "PRIVATE notes",
            documentId: "article",
          },
        ],
        trash: [{ kind: "scene", id: "removed-owner", documentId: "hidden" }],
      };
      await value(saveStory(storage, story));
      for (const id of [
        "shared",
        "article",
        SCRATCHPAD_ID,
        "hidden",
        "bad",
        "purpose",
      ])
        await value(
          storage.documents.save({
            ...document(id, `PRIVATE ${id}`),
            ...(id === "purpose"
              ? { purpose: "world-scratchpad" as const }
              : {}),
            ...(id === "bad"
              ? { content: { invalid: "PRIVATE invalid body" } }
              : {}),
          }),
        );
      await value(
        storage.documents.save({ ...document("empty"), content: [] }),
      );
      const view = await value(readSavedWriting(storage));
      expect(
        view.scenes.map((s) => [
          s.id,
          s.body.kind === "problem" ? s.body.problem.reason : s.body.kind,
        ]),
      ).toEqual([
        ["plan", "unlinked"],
        ["empty", "ready"],
        ["missing", "missing"],
        ["invalid", "invalid_content"],
        ["s1", "disputed"],
        ["s2", "disputed"],
        ["scene-article", "disputed"],
        ["reserved", "reserved"],
        ["purpose", "reserved"],
        ["suppressed", "removed"],
      ]);
      expect(view.manuscriptComplete).toBe(false);
      expect(view.searchComplete).toBe(false);
      expect(view.problems.map((p) => p.page?.id)).toEqual([
        "missing",
        "invalid",
        "s1",
        "s2",
        "scene-article",
        "reserved",
        "purpose",
        "suppressed",
        "writer",
      ]);
      expect(JSON.stringify(view)).not.toContain("PRIVATE");
      expect(JSON.stringify(view)).not.toContain("removed-owner");
      expect(view.pages.filter((p) => p.kind === "draft")).toEqual([]);
      storage.close();
    });

    test("classifies Find metadata, validated aliases and genuine drafts without spoiling manuscript on article failure", async () => {
      const storage = await open();
      await value(
        saveStory(storage, {
          ...newStory(""),
          scenes: [scene("s", "scene")],
          books: [
            {
              id: "b",
              title: "Book",
              synopsis: "Book synopsis",
              notes: "PRIVATE",
              summary: "PRIVATE craft",
              genre: "PRIVATE",
              order: 0,
            },
          ],
          chapters: [
            {
              id: "c",
              title: "Chapter",
              synopsis: "Chapter synopsis",
              notes: "PRIVATE",
              bookId: "b",
              order: 0,
            },
          ],
          folders: [
            {
              id: "f",
              name: "Places",
              parentId: null,
              order: 0,
              description: "Folder description",
            },
          ],
          actors: [
            {
              id: "person",
              name: "Person",
              kind: "person",
              notes: "PRIVATE",
              summary: "Article summary",
              aliases: ["Authored", "Legacy"],
              folderId: "f",
              documentId: "person",
            },
            {
              id: "bad-aliases",
              name: "Malformed legacy metadata",
              kind: "person",
              notes: "",
              documentId: "bad-aliases",
            },
            {
              id: "missing-article",
              name: "Missing article",
              kind: "person",
              notes: "",
              documentId: "missing",
            },
            {
              id: "planned-article",
              name: "Article plan",
              kind: "person",
              notes: "",
            },
          ],
          aliases: [{ kind: "actor", from: "PRIVATE redirect", to: "person" }],
        }),
      );
      for (const id of [
        "scene",
        "person",
        "bad-aliases",
        "loose",
        SCRATCHPAD_ID,
        "purpose",
      ])
        await value(
          storage.documents.save({
            ...document(id),
            ...(id === "purpose"
              ? { purpose: "world-scratchpad" as const }
              : {}),
          }),
        );
      await value(
        storage.worldEntries.save(
          entry("person", "person", ["Legacy", "Other legacy"]),
        ),
      );
      await value(
        storage.worldEntries.save(
          entry("missing", "person", ["Missing body's name"]),
        ),
      );
      await value(
        storage.worldEntries.save({
          ...entry("bad-aliases", "person", ["PRIVATE alias"]),
          facts: { kind: "person", aliases: ["PRIVATE alias"] },
        }),
      );
      const view = await value(readSavedWriting(storage));
      expect(view.manuscriptComplete).toBe(true);
      expect(view.searchComplete).toBe(false);
      expect(view.problems).toEqual([
        {
          page: {
            kind: "actor",
            id: "missing-article",
            title: "Missing article",
          },
          documentId: "missing",
          reason: "missing",
        },
      ]);
      expect(
        view.pages.filter(
          (p) =>
            p.kind === "book" || p.kind === "chapter" || p.kind === "folder",
        ),
      ).toEqual([
        { kind: "book", id: "b", title: "Book", synopsis: "Book synopsis" },
        {
          kind: "chapter",
          id: "c",
          title: "Chapter",
          synopsis: "Chapter synopsis",
          bookId: "b",
        },
        {
          kind: "folder",
          id: "f",
          title: "Places",
          description: "Folder description",
          parentId: null,
        },
      ]);
      expect(
        view.pages.filter((p) => p.kind === "draft").map((p) => p.id),
      ).toEqual(["loose"]);
      expect(
        view.pages.find((p) => p.kind === "article" && p.ref.id === "person"),
      ).toMatchObject({
        summary: "Article summary",
        aliases: ["Authored", "Legacy", "Other legacy"],
        folderId: "f",
        body: { kind: "ready", documentId: "person" },
      });
      expect(
        view.pages.find(
          (p) => p.kind === "article" && p.ref.id === "missing-article",
        ),
      ).toMatchObject({
        aliases: ["Missing body's name"],
        body: { kind: "problem" },
      });
      expect(JSON.stringify(view)).not.toContain("PRIVATE");
      storage.close();
    });

    test("reads populated entries before and after prepareWiki and exact JSON restore", async () => {
      const storage = await open();
      await value(saveStory(storage, legacyClaimsStory));
      for (const d of legacyClaimsDocuments)
        await value(storage.documents.save(d));
      for (const e of legacyClaimsEntries)
        await value(storage.worldEntries.save(e));
      const before = await value(readSavedWriting(storage));
      expect(before.scenes.map((s) => [s.id, bodyText(s.body)])).toEqual([
        ["legacy-scene", "Scene with a compatible entry."],
        ["place-collision", "problem"],
      ]);
      expect(before.pages.filter((p) => p.kind === "draft")).toEqual([]);
      expect(before.problems.map((p) => [p.documentId, p.reason])).toEqual([
        ["place-collision", "disputed"],
        ["orphan-scene", "legacy_claim"],
        ["person", "legacy_claim"],
      ]);
      for (const migrate of [false, true]) {
        if (migrate) await value(prepareWiki(storage));
        const view = await value(readSavedWriting(storage));
        const json = await value(exportWorld(storage));
        const restored = await open();
        await value(importWorld(restored, json));
        expect(await value(exportWorld(restored))).toBe(json);
        expect(await value(readSavedWriting(restored))).toEqual(view);
        expect(await value(restored.worldEntries.list())).toEqual(
          await value(storage.worldEntries.list()),
        );
        if (migrate) {
          expect(
            view.scenes.filter((s) => s.body.kind === "ready"),
          ).toHaveLength(1);
          expect(
            view.pages.filter(
              (p) => p.kind === "article" && p.body.kind === "ready",
            ),
          ).toHaveLength(1);
          expect(
            view.pages.find(
              (p) => p.kind === "article" && p.ref.id === "entry-person",
            ),
          ).toMatchObject({
            aliases: ["Keeper"],
            body: { kind: "ready", documentId: "person" },
          });
          expect(
            view.pages.find(
              (p) =>
                p.kind === "article" && p.ref.id === "entry-place-collision",
            ),
          ).toMatchObject({ aliases: [], body: { kind: "problem" } });
          expect(JSON.stringify(view)).not.toContain(
            "Disputed scene and place body",
          );
          expect(
            (await value(loadStory(restored))).entities.some(
              (e) => e.documentId === "place-collision",
            ),
          ).toBe(true);
        }
        restored.close();
      }
      storage.close();
    });

    test("legacy claims reserve bodies and conflict in both directions across every owner kind", async () => {
      const storage = await open();
      await value(
        saveStory(storage, {
          ...newStory(""),
          migratedEntries: ["marker-only"],
          scenes: [
            scene("non-scene-entry", "non-scene-entry"),
            scene("unknown", "unknown"),
            scene("hidden-collision", "collision"),
          ],
          actors: [
            {
              id: "scene-entry",
              name: "Scene entry on article",
              kind: "person",
              notes: "",
              documentId: "scene-entry",
            },
            {
              id: "cross",
              name: "Cross-kind",
              kind: "person",
              notes: "",
              documentId: "cross",
            },
            {
              id: "hidden",
              name: "PRIVATE hidden article",
              kind: "person",
              notes: "",
              documentId: "collision",
            },
          ],
          objects: [
            { id: "cross", name: "Object", notes: "", documentId: "cross" },
          ],
          entities: [
            {
              id: "cross",
              name: "Place",
              kind: "place",
              notes: "",
              documentId: "cross",
            },
          ],
          trash: [
            { kind: "actor", id: "hidden", documentId: "collision" },
            { kind: "entity", id: "late-hidden", documentId: "late" },
          ],
        }),
      );
      for (const id of [
        "non-scene-entry",
        "unknown",
        "collision",
        "scene-entry",
        "cross",
        "unmigrated",
        "orphan",
        SCRATCHPAD_ID,
        "marker-only",
        "late",
      ])
        await value(
          storage.documents.save(
            document(
              id,
              id === "marker-only" ? "Genuine loose draft" : "PRIVATE body",
            ),
          ),
        );
      for (const [id, kind] of [
        ["non-scene-entry", "place"],
        ["unknown", "future-kind"],
        ["scene-entry", "scene"],
        ["unmigrated", "person"],
        ["orphan", "scene"],
        [SCRATCHPAD_ID, "person"],
        ["no-document", "person"],
      ] as const)
        await value(
          storage.worldEntries.save(entry(id, kind, ["PRIVATE alias"])),
        );
      const view = await value(readSavedWriting(storage));
      expect(
        view.pages.filter((p) => p.kind === "draft").map((p) => p.id),
      ).toEqual(["marker-only"]);
      expect(
        view.problems
          .filter((p) => p.reason === "disputed")
          .map((p) => p.page?.id),
      ).toEqual([
        "non-scene-entry",
        "unknown",
        "cross",
        "scene-entry",
        "cross",
        "cross",
      ]);
      expect(
        view.problems.find((p) => p.page?.id === "hidden-collision")?.reason,
      ).toBe("removed");
      expect(JSON.stringify(view)).not.toContain("PRIVATE");
      expect(
        view.problems.some(
          (p) => p.documentId === SCRATCHPAD_ID || p.documentId === "late",
        ),
      ).toBe(false);
      expect(
        view.problems
          .filter((p) => p.reason === "legacy_claim")
          .map((p) => p.documentId),
      ).toEqual(["orphan", "unmigrated", "no-document"]);
      storage.close();
    });

    test("whole-read and invalid-story failures return no usable current selection; reread recovers", async () => {
      const storage = await open();
      await value(
        saveStory(storage, { ...newStory(""), scenes: [scene("s", "d")] }),
      );
      await value(storage.documents.save(document("d")));
      expect((await value(readSavedWriting(storage))).manuscriptComplete).toBe(
        true,
      );
      const failed = {
        ...storage,
        readWriting: () =>
          errAsync(failure({ operation: "list" }, new Error("read failed"))),
      };
      expect((await readSavedWriting(failed))._unsafeUnwrapErr()).toMatchObject(
        { kind: "failure" },
      );
      await value(
        storage.storyRecords.save({
          id: "future",
          kind: "future",
          data: "PRIVATE",
          updatedAt: 1,
        }),
      );
      const invalid = (await readSavedWriting(storage))._unsafeUnwrapErr();
      expect(invalid.kind).toBe("invalid_story");
      expect(JSON.stringify(invalid)).not.toContain("PRIVATE");
      await value(storage.storyRecords.delete("future"));
      expect(
        (await value(readSavedWriting(storage))).scenes.map((s) =>
          bodyText(s.body),
        ),
      ).toEqual(["Writing in d"]);
      storage.close();
    });

    test("a delayed delivery remains a detached coherent saved read while later reads see the new version", async () => {
      const storage = await open();
      const original = { ...newStory(""), scenes: [scene("s", "d")] };
      await value(saveStory(storage, original));
      await value(storage.documents.save(document("d", "Original saved body")));
      const captured = await value(storage.readWriting());
      const gate = Promise.withResolvers<void>();
      const delayed = readSavedWriting({
        ...storage,
        readWriting: () =>
          ResultAsync.fromSafePromise(gate.promise).map(() => captured),
      });
      const changed = {
        ...original,
        scenes: [{ ...scene("s", "d"), title: "New title" }],
      };
      await value(
        storage.batch([
          ...storyToRecords(changed)
            ._unsafeUnwrap()
            .map((record) => ({
              kind: "saveStoryRecord" as const,
              record: { ...record, updatedAt: 2 },
            })),
          { kind: "saveDocument", record: document("d", "New saved body") },
        ]),
      );
      const current = await value(readSavedWriting(storage));
      gate.resolve();
      const old = await value(delayed);
      expect([
        old.scenes[0]?.title,
        bodyText(required(old.scenes[0]).body),
      ]).toEqual(["Same scene", "Original saved body"]);
      expect([
        current.scenes[0]?.title,
        bodyText(required(current.scenes[0]).body),
      ]).toEqual(["New title", "New saved body"]);
      if (old.scenes[0]?.body.kind === "ready")
        old.scenes[0].body.content.pop();
      expect(await value(readSavedWriting(storage))).toEqual(current);
      storage.close();
    });

    test("reads each pinned legacy world without changing exact JSON or model-facing queries", async () => {
      for (const version of [1, 2, 3]) {
        const storage = await open();
        const input = await Bun.file(
          new URL(
            `../storage/fixtures/lighthouse-v${version}.json`,
            import.meta.url,
          ),
        ).text();
        await value(importWorld(storage, input));
        const before = await value(exportWorld(storage));
        const view = await value(readSavedWriting(storage));
        expect(
          identities(view).map(([id, documentId]) => [id, documentId]),
        ).toEqual([
          ["arrival", "doc-arrival"],
          ["quiet", "unlinked"],
          ["storm-night", "doc-storm-night"],
          ["confession", "doc-confession"],
        ]);
        expect(view.manuscriptComplete).toBe(true);
        expect(view.searchComplete).toBe(false);
        expect(view.problems).toEqual([
          {
            page: { kind: "object", id: "lamp", title: "The lamp" },
            documentId: "doc-lamp",
            reason: "missing",
          },
        ]);
        const raw = await value(storage.readWriting());
        expect(raw.worldEntries).toEqual([]);
        for (const s of view.scenes)
          if (s.body.kind === "ready") {
            expect<unknown>(s.body.content).toEqual(
              raw.documents.find(
                (d) =>
                  d.id === (s.body.kind === "ready" ? s.body.documentId : ""),
              )?.content,
            );
          }
        expect(await value(exportWorld(storage))).toBe(before);
        storage.close();
      }
    });

    for (const readOnly of [false, true]) {
      test(`reconnects the entire read for ${readOnly ? "readers" : "writers"} and keeps two worlds with reused IDs separate`, async () => {
        const one = await open(),
          two = await open();
        await value(
          saveStory(one, {
            ...newStory(""),
            scenes: [{ ...scene("s", "d"), title: "World one" }],
          }),
        );
        await value(
          saveStory(two, {
            ...newStory(""),
            scenes: [{ ...scene("s", "d"), title: "World two" }],
          }),
        );
        await value(one.documents.save(document("d", "First world's writing")));
        await value(
          two.documents.save(document("d", "Second world's writing")),
        );
        let failedReads = 0,
          reopened = 0,
          recoveredReads = 0;
        const readFailure = failure(
          { operation: "list" },
          new Error("connection lost"),
        );
        const connection = createStorageConnection(
          {
            ...one,
            close() {},
            readWriting: () => {
              failedReads++;
              return errAsync(readFailure);
            },
          },
          () => {
            reopened++;
            return okAsync({
              ...one,
              readWriting: () => {
                recoveredReads++;
                return one.readWriting();
              },
            });
          },
        );
        const connected = createConnectedStorage(connection, readOnly);
        const before = await value(exportWorld(one));
        const first = await value(readSavedWriting(connected));
        expect([
          first.scenes[0]?.title,
          bodyText(required(first.scenes[0]).body),
        ]).toEqual(["World one", "First world's writing"]);
        const second = await value(
          readSavedWriting(
            createConnectedStorage(
              createStorageConnection(two, () => okAsync(two)),
              readOnly,
            ),
          ),
        );
        expect([
          second.scenes[0]?.title,
          bodyText(required(second.scenes[0]).body),
        ]).toEqual(["World two", "Second world's writing"]);
        expect([failedReads, reopened, recoveredReads]).toEqual([1, 1, 1]);
        expect(await value(exportWorld(one))).toBe(before);
        connection.close();
        two.close();
      });
    }

    test("a failed reconnect returns failure until a successful explicit reread", async () => {
      const storage = await open();
      await value(
        saveStory(storage, { ...newStory(""), scenes: [scene("s", "d")] }),
      );
      await value(storage.documents.save(document("d")));
      const readFailure = failure(
        { operation: "list" },
        new Error("unavailable"),
      );
      let canReopen = false;
      const connection = createStorageConnection(
        { ...storage, close() {}, readWriting: () => errAsync(readFailure) },
        () => (canReopen ? okAsync(storage) : errAsync(readFailure)),
      );
      const connected = createConnectedStorage(connection, true);
      expect((await readSavedWriting(connected)).isErr()).toBe(true);
      expect(connection.status.get().kind).toBe("lost");
      canReopen = true;
      expect(
        (await value(readSavedWriting(connected))).manuscriptComplete,
      ).toBe(true);
      expect(connection.status.get().kind).toBe("open");
      connection.close();
    });

    test("an invalid loose draft makes Find incomplete while manuscript work remains usable", async () => {
      const storage = await open();
      await value(
        saveStory(storage, { ...newStory(""), scenes: [scene("s", "d")] }),
      );
      await value(storage.documents.save(document("d", "Usable manuscript")));
      await value(
        storage.documents.save({
          ...document("loose"),
          content: { private: "PRIVATE malformed draft" },
        }),
      );
      const view = await value(readSavedWriting(storage));
      expect(view.manuscriptComplete).toBe(true);
      expect(view.searchComplete).toBe(false);
      expect(view.scenes.map((s) => bodyText(s.body))).toEqual([
        "Usable manuscript",
      ]);
      expect(view.problems).toEqual([
        {
          page: { kind: "draft", id: "loose", title: "Document loose" },
          documentId: "loose",
          reason: "invalid_content",
        },
      ]);
      expect(JSON.stringify(view)).not.toContain("PRIVATE");
      storage.close();
    });
  });
}
