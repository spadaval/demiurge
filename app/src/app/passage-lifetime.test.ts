import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { canonicalize } from "~/content/canonicalize";
import { validateDocument } from "~/content/schema";
import { createDocumentEditor } from "~/editor/document-editor";
import { PassagePlugin } from "~/editor/passage-plugin";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { createStorageConnection } from "~/workspace/connection";
import { openDocumentSession } from "~/workspace/document-session";
import { createWorkspace } from "~/workspace/workspace";
import { getPassagesController } from "./passages-controller";

const content = [
  { type: "p", id: "storm", children: [{ text: "Storm front." }] },
];

async function open(
  storage: StorageAdapter,
  editor?: ReturnType<typeof createDocumentEditor>,
  readOnly = false,
) {
  return (
    await openDocumentSession("weather", {
      connection: createStorageConnection(storage, () => okAsync(storage)),
      readOnly,
      now: () => 1000,
      saveDelayMs: 60_000,
      retryDelayMs: 60_000,
      ...(editor ? { editor } : {}),
    })
  )._unsafeUnwrap();
}

async function seed(storage: StorageAdapter, branch?: "blocks" | "inline") {
  (
    await storage.documents.save({
      id: "weather",
      title: "Weather",
      content,
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const session = await open(storage);
  const controller = getPassagesController(session);
  const beat = (
    await controller.createBeat({ name: "The storm arrives" }, ["storm"])
  )._unsafeUnwrap();
  const alternative = branch
    ? (
        await (branch === "blocks"
          ? controller.branchBlocks(["storm"], {
              text: "Clear skies.",
              activate: false,
            })
          : controller.branchInline("storm", 6, 11, {
              text: "cloud",
              activate: false,
            }))
      )._unsafeUnwrap()
    : undefined;
  session.dispose();
  return { beat, alternative };
}

/** A read that has started but cannot finish. The open session stays editable. */
function holdAnnotations(storage: StorageAdapter) {
  let release = () => {};
  let reads = 0;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    release: () => release(),
    reads: () => reads,
    storage: {
      ...storage,
      annotations: {
        ...storage.annotations,
        listForDocument: (id: string) => {
          reads++;
          const result = storage.annotations.listForDocument(id);
          return ResultAsync.fromSafePromise(gate).andThen(() => result);
        },
      },
    },
  };
}

const factories = {
  memory: async () => createMemoryStorage(),
  indexeddb: async () =>
    (
      await openIndexedDbStorage({
        name: "passage-lifetime",
        factory: new IDBFactory(),
      })
    )._unsafeUnwrap(),
};

for (const [name, factory] of Object.entries(factories)) {
  describe(`${name}: passages follow the writable session without tools`, () => {
    for (const delayed of [false, true])
      for (const offset of [0, 5, 12])
        for (const history of [
          "split",
          "undo",
          "redo",
          "join",
          "join undo",
          "join redo",
        ]) {
          test(`${delayed ? "held" : "ordinary"} annotation read, Enter at ${offset}, ${history}, save and reopen`, async () => {
            const storage = await factory();
            const { beat } = await seed(storage);
            const held = holdAnnotations(storage);
            // No getPassagesController call on this writing session.
            const session = await open(delayed ? held.storage : storage);
            const editor = session.editor;
            editor.tf.select({ path: [0, 0], offset });
            editor.tf.insertBreak();
            if (history === "undo" || history === "redo") {
              editor.tf.undo();
              if (history === "redo") editor.tf.redo();
            }
            if (history.startsWith("join")) {
              editor.tf.withNewBatch(() => {
                editor.tf.select({ path: [1, 0], offset: 0 });
                editor.tf.deleteBackward("character");
              });
              if (history !== "join") editor.tf.undo();
              if (history === "join redo") editor.tf.redo();
            }
            const expected = canonicalize(editor.children);
            const saving = session.flush();
            if (delayed) {
              expect(
                (await storage.documents.load("weather"))._unsafeUnwrap()
                  .content,
              ).toEqual(content);
              held.release();
            }
            expect((await saving).kind).toBe("saved");
            session.dispose();
            const reopened = await open(storage);
            const saved = getPassagesController(reopened);
            await saved.ready();
            expect(canonicalize(reopened.editor.children)).toEqual(expected);
            for (const block of saved.state.get().liveBlocks)
              expect(saved.state.get().anchors[block.id]).toBe(beat.id);
            reopened.dispose();
            storage.close();
          });
        }

    for (const kind of ["blocks", "inline"] as const) {
      test(`a delayed ${kind} reading follows text, split, join and history before save and reopen`, async () => {
        const storage = await factory();
        const { beat, alternative } = await seed(storage, kind);
        if (!alternative) throw new Error("missing seeded alternative");
        const held = holdAnnotations(storage);
        const session = await open(held.storage);
        const editor = session.editor;
        editor.tf.insertText("Strong ", { at: { path: [0, 0], offset: 0 } });
        editor.tf.insertText("squall", {
          at: {
            anchor: { path: [0, 0], offset: 13 },
            focus: { path: [0, 0], offset: 18 },
          },
        });
        editor.tf.select({ path: [0, 0], offset: 0 });
        editor.tf.insertBreak();
        editor.tf.withNewBatch(() => {
          editor.tf.select({ path: [1, 0], offset: 0 });
          editor.tf.deleteBackward("character");
        });
        editor.tf.undo();
        editor.tf.redo();
        const expected = canonicalize(editor.children);
        held.release();
        await session.flush();
        session.dispose();
        const reopened = await open(storage);
        const saved = getPassagesController(reopened);
        await saved.ready();
        for (const block of saved.state.get().liveBlocks)
          expect(saved.state.get().anchors[block.id]).toBe(beat.id);
        (
          await saved.switchAlternative(
            alternative.branchId,
            alternative.versionId,
          )
        )._unsafeUnwrap();
        expect(reopened.editor.api.string([])).toBe(
          kind === "blocks" ? "Clear skies." : "Strong Storm cloud.",
        );
        const revision = saved.state
          .get()
          .branches[0]?.versions.find(
            (v) => !v.isOriginal && v.id !== alternative.versionId,
          );
        if (!revision) throw new Error("lost the edited reading");
        (
          await saved.switchAlternative(alternative.branchId, revision.id)
        )._unsafeUnwrap();
        expect(canonicalize(reopened.editor.children)).toEqual(expected);
        reopened.dispose();
        storage.close();
      });
    }

    test("a failed annotation read refuses saving, preserves sidecars and replays edits after recovery", async () => {
      const storage = await factory();
      const { beat } = await seed(storage);
      const before = (
        await storage.annotations.listForDocument("weather")
      )._unsafeUnwrap();
      let failing = true;
      const broken: StorageAdapter = {
        ...storage,
        close: () => {},
        annotations: {
          ...storage.annotations,
          listForDocument: (id) =>
            failing
              ? errAsync({
                  kind: "failure",
                  operation: "list",
                  message: "Annotation read failed",
                  cause: null,
                })
              : storage.annotations.listForDocument(id),
        },
      };
      const session = await open(broken);
      session.editor.tf.select({ path: [0, 0], offset: 5 });
      session.editor.tf.insertBreak();
      expect((await session.flush()).kind).toBe("failed");
      expect(session.hasUnsavedChanges()).toBe(true);
      expect(
        (await storage.documents.load("weather"))._unsafeUnwrap().content,
      ).toEqual(content);
      expect(
        (await storage.annotations.listForDocument("weather"))._unsafeUnwrap(),
      ).toEqual(before);
      expect(
        (
          await getPassagesController(session).createBeat({
            name: "Must not replace beats",
          })
        ).isErr(),
      ).toBe(true);
      failing = false;
      expect((await session.flush()).kind).toBe("saved");
      session.dispose();
      const reopened = await open(storage);
      const saved = getPassagesController(reopened);
      await saved.ready();
      expect(saved.state.get().liveBlocks).toHaveLength(2);
      for (const block of saved.state.get().liveBlocks)
        expect(saved.state.get().anchors[block.id]).toBe(beat.id);
      reopened.dispose();
      storage.close();
    });

    test("the offered first-article editor keeps selection and tracks while its annotation read is held", async () => {
      const storage = await factory();
      const { beat } = await seed(storage);
      const held = holdAnnotations(storage);
      const editor = createDocumentEditor(structuredClone(content));
      editor.tf.select({ path: [0, 0], offset: 5 });
      const selection = editor.selection;
      const session = await open(held.storage, editor);
      expect(session.editor).toBe(editor);
      expect(editor.selection).toEqual(selection);
      editor.tf.insertBreak();
      held.release();
      await session.flush();
      session.dispose();
      const reopened = await open(storage);
      const saved = getPassagesController(reopened);
      await saved.ready();
      expect(saved.state.get().liveBlocks).toHaveLength(2);
      for (const block of saved.state.get().liveBlocks)
        expect(saved.state.get().anchors[block.id]).toBe(beat.id);
      reopened.dispose();
      storage.close();
    });

    test("two holds share one observer, release cleans it up, and no annotations stay optional", async () => {
      const storage = await factory();
      (
        await storage.documents.save({
          id: "weather",
          title: "Weather",
          content,
          updatedAt: 1,
        })
      )._unsafeUnwrap();
      const held = holdAnnotations(storage);
      const workspace = createWorkspace({
        worldId: "weather-world",
        connection: createStorageConnection(held.storage, () =>
          okAsync(held.storage),
        ),
        tabStore: { getItem: () => null, setItem: () => {} },
        readOnly: false,
        saveDelayMs: 60_000,
      });
      const first = workspace.hold("weather");
      const second = workspace.hold("weather");
      const session = (await first.session)._unsafeUnwrap();
      expect((await second.session)._unsafeUnwrap()).toBe(session);
      const hooks = session.editor.getOptions(PassagePlugin).hooks;
      expect(hooks).not.toBeNull();
      expect(getPassagesController(session)).toBe(
        getPassagesController(session),
      );
      expect(session.editor.getOptions(PassagePlugin).hooks).toBe(hooks);
      expect(held.reads()).toBe(1);
      session.editor.tf.select({ path: [0, 0], offset: 5 });
      session.editor.tf.insertBreak();
      held.release();
      await first.release();
      expect(session.editor.getOptions(PassagePlugin).hooks).toBe(hooks);
      await second.release();
      expect(session.editor.getOptions(PassagePlugin).hooks).toBeNull();
      expect(workspace.session("weather")).toBeUndefined();
      expect(
        (await storage.annotations.listForDocument("weather"))._unsafeUnwrap(),
      ).toEqual([]);
      expect(
        validateDocument(
          (await storage.documents.load("weather"))._unsafeUnwrap().content,
        )._unsafeUnwrap(),
      ).toHaveLength(2);
      storage.close();
    });

    test("release during annotation loading detaches hooks and ignores the late read", async () => {
      const storage = await factory();
      await seed(storage);
      const before = (
        await storage.annotations.listForDocument("weather")
      )._unsafeUnwrap();
      const held = holdAnnotations(storage);
      const session = await open(held.storage);
      const controller = getPassagesController(session);
      session.dispose();
      held.release();
      await controller.ready();
      expect(session.editor.getOptions(PassagePlugin).hooks).toBeNull();
      expect(
        (await storage.annotations.listForDocument("weather"))._unsafeUnwrap(),
      ).toEqual(before);
      const reader = await open(storage, undefined, true);
      expect(reader.editor.getOptions(PassagePlugin).hooks).toBeNull();
      reader.dispose();
      storage.close();
    });
  });
}
