import { describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { okAsync, ResultAsync } from "neverthrow";
import { canonicalize } from "~/content/canonicalize";
import { type TopBlock, validateDocument } from "~/content/schema";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { namesOf } from "~/test/change-log";
import { createStorageConnection } from "~/workspace/connection";
import { openDocumentSession } from "~/workspace/document-session";
import { getPassagesController } from "./passages-controller";

const p = (id: string, text: string): TopBlock => ({
  type: "p",
  id,
  children: [{ text }],
});
const factories = {
  memory: async () => createMemoryStorage(),
  indexeddb: async () =>
    (
      await openIndexedDbStorage({
        name: "passage-boundaries",
        factory: new IDBFactory(),
      })
    )._unsafeUnwrap(),
};
async function open(storage: StorageAdapter) {
  return (
    await openDocumentSession("weather", {
      connection: createStorageConnection(storage, () => okAsync(storage)),
      readOnly: false,
      now: () => 1000,
      saveDelayMs: 60_000,
      retryDelayMs: 60_000,
    })
  )._unsafeUnwrap();
}
async function seed(storage: StorageAdapter, content: readonly TopBlock[]) {
  (
    await storage.documents.save({
      id: "weather",
      title: "Weather",
      content: [...content],
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  return open(storage);
}
function holdAnnotations(storage: StorageAdapter) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    release: () => release(),
    storage: {
      ...storage,
      annotations: {
        ...storage.annotations,
        listForDocument: (id: string) => {
          const result = storage.annotations.listForDocument(id);
          return ResultAsync.fromSafePromise(gate).andThen(() => result);
        },
      },
    },
  };
}
type Session = Awaited<ReturnType<typeof open>>;
function ids(session: Session) {
  return validateDocument(canonicalize(session.editor.children))
    ._unsafeUnwrap()
    .map((b) => b.id);
}
function texts(session: Session) {
  return validateDocument(canonicalize(session.editor.children))
    ._unsafeUnwrap()
    .map((b) =>
      b.type === "p"
        ? b.children.map((n) => ("text" in n ? n.text : "")).join("")
        : b.type,
    );
}
function scope(session: Session, branchId: string) {
  const branch = getPassagesController(session)
    .state.get()
    .branches.find((b) => b.id === branchId);
  if (branch?.kind !== "blocks") throw new Error("missing block branch");
  return branch.scope.blockIds;
}
function backspace(session: Session, index: number) {
  session.editor.tf.withNewBatch(() => {
    session.editor.tf.select({ path: [index, 0], offset: 0 });
    session.editor.tf.deleteBackward("character");
  });
}
for (const [name, factory] of Object.entries(factories)) {
  describe(`${name}: paragraph scope ownership`, () => {
    for (const delayed of [false, true]) {
      test(`review case 1: removing a branch's trailing blank keeps its neighbour outside (held=${delayed})`, async () => {
        const storage = await factory();
        const first = await seed(storage, [p("a", "First"), p("b", "Second")]);
        const b = (
          await getPassagesController(first).branchBlocks(["a"], {
            text: "Alt A",
          })
        )._unsafeUnwrap();
        first.dispose();
        const held = holdAnnotations(storage);
        const session = await open(delayed ? held.storage : storage);
        if (!delayed) await getPassagesController(session).ready();
        const editor = session.editor;
        editor.tf.select({ path: [0, 0], offset: 5 });
        editor.tf.insertBreak();
        const split = ids(session);
        backspace(session, 2);
        held.release();
        await session.flush();
        const ctrl = getPassagesController(session);
        expect(scope(session, b.branchId)).toEqual(split.slice(0, 1));
        editor.tf.undo();
        await session.flush();
        expect(scope(session, b.branchId)).toEqual(split.slice(0, 2));
        editor.tf.redo();
        await session.flush();
        expect(scope(session, b.branchId)).toEqual(split.slice(0, 1));
        (await ctrl.restoreOriginal(b.branchId))._unsafeUnwrap();
        expect(texts(session)).toEqual(["First", "Second"]);
        session.dispose();
        storage.close();
      });
      for (const side of ["before", "after"] as const)
        for (const reload of [false, true])
          for (const redo of [false, true]) {
            test(`review case 2 / independent ${side} blank, held=${delayed}, redo=${redo}, reload=${reload}`, async () => {
              const storage = await factory();
              const content = [p("a", "Storm front."), p("blank", "")];
              if (side === "before") content.reverse();
              const first = await seed(storage, content);
              const initial = getPassagesController(first);
              const beat = (
                await initial.createBeat({ name: "Weather" }, ["a"])
              )._unsafeUnwrap();
              const b = (
                await initial.branchBlocks(["a"], { text: "Windy front." })
              )._unsafeUnwrap();
              first.dispose();
              const held = holdAnnotations(storage);
              let session = await open(delayed ? held.storage : storage);
              if (!delayed) await getPassagesController(session).ready();
              const before = ids(session);
              backspace(session, 1);
              session.editor.tf.undo();
              if (redo) {
                session.editor.tf.redo();
                session.editor.tf.undo();
              }
              session.editor.tf.withNewBatch(() => {
                session.editor.tf.select({
                  path: [side === "before" ? 0 : 1, 0],
                  offset: 0,
                });
                session.editor.tf.insertText("Independent.");
              });
              held.release();
              await session.flush();
              expect(scope(session, b.branchId)).toEqual(
                side === "before" ? before.slice(1) : before.slice(0, 1),
              );
              if (reload) {
                session.dispose();
                session = await open(storage);
              }
              const ctrl = getPassagesController(session);
              (await ctrl.restoreOriginal(b.branchId))._unsafeUnwrap();
              const original =
                side === "before"
                  ? ["Independent.", "Storm front."]
                  : ["Storm front.", "Independent."];
              const alternative =
                side === "before"
                  ? ["Independent.", "Windy front."]
                  : ["Windy front.", "Independent."];
              expect(texts(session)).toEqual(original);
              expect(ctrl.state.get().anchors.a).toBe(beat.id);
              (
                await ctrl.switchAlternative(b.branchId, b.versionId)
              )._unsafeUnwrap();
              expect(texts(session)).toEqual(alternative);
              session.editor.tf.undo();
              await session.flush();
              expect(texts(session)).toEqual(original);
              session.editor.tf.redo();
              await session.flush();
              expect(texts(session)).toEqual(alternative);
              expect(ids(session).filter((id) => id === "blank")).toHaveLength(
                1,
              );
              session.dispose();
              storage.close();
            });
          }
      for (const offset of [0, 12])
        for (const redo of [false, true]) {
          test(`a branch-owned blank remains part of the edited reading, offset=${offset}, held=${delayed}, redo=${redo}`, async () => {
            const storage = await factory();
            const first = await seed(storage, [
              p("a", "Storm front."),
              p("b", "Second"),
            ]);
            const b = (
              await getPassagesController(first).branchBlocks(["a"], {
                text: "Windy front.",
              })
            )._unsafeUnwrap();
            first.dispose();
            const held = holdAnnotations(storage);
            const session = await open(delayed ? held.storage : storage);
            if (!delayed) await getPassagesController(session).ready();
            const editor = session.editor;
            editor.tf.select({ path: [0, 0], offset });
            editor.tf.insertBreak();
            const split = ids(session);
            backspace(session, 1);
            editor.tf.undo();
            if (redo) {
              editor.tf.redo();
              editor.tf.undo();
            }
            editor.tf.withNewBatch(() => {
              editor.tf.select({ path: [offset === 0 ? 0 : 1, 0], offset: 0 });
              editor.tf.insertText("Added.");
            });
            held.release();
            await session.flush();
            expect(scope(session, b.branchId)).toEqual(split.slice(0, 2));
            session.dispose();
            const reopened = await open(storage);
            const ctrl = getPassagesController(reopened);
            (await ctrl.restoreOriginal(b.branchId))._unsafeUnwrap();
            expect(texts(reopened)).toEqual(["Storm front.", "Second"]);
            (
              await ctrl.switchAlternative(b.branchId, b.versionId)
            )._unsafeUnwrap();
            expect(texts(reopened)).toEqual(
              offset === 0
                ? ["Added.", "Windy front.", "Second"]
                : ["Windy front.", "Added.", "Second"],
            );
            reopened.dispose();
            storage.close();
          });
        }
      for (const originalBlank of [false, true])
        test(`review case 3: adjacent readings never share a blank during version switches (held=${delayed}, originalBlank=${originalBlank})`, async () => {
          const storage = await factory();
          const first = await seed(
            storage,
            originalBlank
              ? [p("a", "First"), p("original-empty", ""), p("b", "Second")]
              : [p("a", "First"), p("b", "Second")],
          );
          const initial = getPassagesController(first);
          const a = (
            await initial.branchBlocks(
              originalBlank ? ["a", "original-empty"] : ["a"],
              {
                blocks: originalBlank
                  ? [p("alt-a", "Alt A")]
                  : [p("alt-a", "Alt A"), p("alt-empty", "")],
                activate: false,
              },
            )
          )._unsafeUnwrap();
          const b = (
            await initial.branchBlocks(["b"], {
              text: "Alt B",
              activate: false,
            })
          )._unsafeUnwrap();
          first.dispose();
          const held = holdAnnotations(storage);
          const session = await open(delayed ? held.storage : storage);
          const ctrl = getPassagesController(session);
          const switching = ctrl.switchAlternative(a.branchId, a.versionId);
          held.release();
          (await switching)._unsafeUnwrap();
          expect(scope(session, b.branchId)).toEqual(["b"]);
          expect(scope(session, a.branchId)).toEqual(
            ids(session).slice(0, originalBlank ? 1 : 2),
          );
          (
            await ctrl.switchAlternative(b.branchId, b.versionId)
          )._unsafeUnwrap();
          session.editor.tf.undo();
          await session.flush();
          session.editor.tf.undo();
          await session.flush();
          expect(ids(session)).toEqual(
            originalBlank ? ["a", "original-empty", "b"] : ["a", "b"],
          );
          expect(scope(session, b.branchId)).toEqual(["b"]);
          session.editor.tf.redo();
          await session.flush();
          expect(scope(session, b.branchId)).toEqual(["b"]);
          (await ctrl.restoreOriginal(a.branchId))._unsafeUnwrap();
          expect(texts(session)).toEqual(
            originalBlank ? ["First", "", "Second"] : ["First", "Second"],
          );
          session.dispose();
          storage.close();
        });
    }
  });
}

test("passage commands are changes of the writer's own, apart from typing", async () => {
  const storage = createMemoryStorage();
  const session = await seed(storage, [p("a", "Storm front.")]);
  const passages = getPassagesController(session);
  session.editor.tf.insertText(" Typed.", { at: { path: [0, 0], offset: 12 } });
  (await passages.createBeat({ name: "Weather" }, ["a"]))._unsafeUnwrap();
  (
    await passages.branchBlocks(["a"], { text: "Windy front." })
  )._unsafeUnwrap();
  // A model's rewrite, shown at once, is the model's.
  const origin = {
    who: "generation" as const,
    change: "generation:g1",
    why: { request: "r1" },
  };
  const [branch] = passages.state.get().branches;
  const rewrite = (
    await passages.addAlternative(branch?.id ?? "", {
      text: "Clear front.",
      activate: true,
      origin,
    })
  )._unsafeUnwrap();
  (
    await passages.deleteAlternative(rewrite.branchId, rewrite.versionId)
  )._unsafeUnwrap();
  expect(await namesOf(storage, { document: "weather" })).toEqual([
    "app",
    "writer",
    "writer createBeat",
    "writer branchBlocks",
    "generation",
    "writer deleteAlternative",
  ]);
  session.dispose();
});
