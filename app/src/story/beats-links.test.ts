/**
 * Whose beats a document's are once its scene is linked to another: they stay
 * the scene's, however late an older change to them comes (`beats-migration.ts`,
 * `movedTo`).
 */
import { describe, expect, test } from "bun:test";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import { recordedAs } from "../storage/origin";
import {
  beat,
  began,
  change,
  link,
  now,
  type Outline,
  old,
  opened,
  read,
  remove,
  states,
  sync,
  xyz,
} from "../sync/combine/beats-trial";
import { ModelDevice, ModelServer } from "../sync/combine/model";
import { stateOfWorld } from "../sync/combine/world";
import { undoChange } from "../undo/undo";
import {
  beatsAnnotationId,
  loadDocumentBeats,
  PASSAGE_BEATS_KIND,
} from "./beats-migration";
import type { StoryCommand } from "./commands";
import { executeStoryCommand, saveActiveDocumentWrites } from "./store";

const names = async (storage: StorageAdapter, documentId: string) =>
  (await loadDocumentBeats(storage, documentId))
    ._unsafeUnwrap()
    .map(({ name }) => name);

describe("in one world", () => {
  const start = async () => {
    const storage = await opened(await began(xyz));
    const run = async (name: string, command: StoryCommand) =>
      (
        await executeStoryCommand(
          recordedAs(storage, { who: "writer", change: name }),
          command,
        )
      )._unsafeUnwrap();
    return {
      storage,
      run,
      rename: (id: string) =>
        run(`rename ${id}`, {
          type: "setBeat",
          sceneId: "s",
          id,
          name: id.toUpperCase(),
        }),
      linkTo: (documentId: string) =>
        run(`link ${documentId}`, {
          type: "setSceneDocument",
          id: "s",
          documentId,
        }),
      /** Beats a build from before they were records saved for a document. */
      old: async (name: string, documentId: string, outline: Outline) =>
        (
          await recordedAs(storage, {
            who: "writer",
            change: name,
          }).annotations.save({
            id: beatsAnnotationId(documentId),
            kind: PASSAGE_BEATS_KIND,
            documentId,
            updatedAt: 4,
            data: { version: 1, ...outline } as unknown as JsonValue,
          })
        )._unsafeUnwrap(),
      undo: async (name: string) =>
        (await undoChange(storage, name))._unsafeUnwrap(),
    };
  };

  test("Undo of the change that moved them brings no deleted beat back", async () => {
    const w = await start();
    await w.rename("x");
    await w.run("delete", { type: "removeBeat", sceneId: "s", id: "y" });
    await w.linkTo("t");
    await w.undo("rename x");
    expect(await names(w.storage, "t")).toEqual(["x", "z"]);
    expect(await names(w.storage, "s")).toEqual([]);
  });

  test("Undo of a change from before the move is made to the scene's", async () => {
    const w = await start();
    await w.old("older", "s", change("y", { name: "Y" })(xyz));
    await w.rename("x");
    await w.linkTo("t");
    await w.undo("older");
    expect(await names(w.storage, "t")).toEqual(["X", "y", "z"]);
    expect(await names(w.storage, "s")).toEqual([]);
  });

  test("a document keeps its own while a scene that has some is linked to it", async () => {
    const w = await start();
    // One has the ID of a beat of the scene's, and one doesn't.
    const other = [beat("x", { name: "Other" }), beat("k", { name: "Own" })];
    await w.old("other", "t", { beats: other, anchors: { k: "x" } });
    await w.rename("x");
    await w.linkTo("t");
    expect(await names(w.storage, "t")).toEqual(["X", "y", "z"]);
    await w.rename("z");
    // An open editor's save, too.
    const shown = (await loadDocumentBeats(w.storage, "t"))._unsafeUnwrap();
    (
      await saveActiveDocumentWrites(w.storage, "t", [], {
        base: shown,
        outline: shown.filter(({ id }) => id !== "x"),
      })
    )._unsafeUnwrap();
    // Undo of what was done to them reaches them, and not the scene's.
    await w.undo("rename x");
    await w.linkTo("s");
    expect(await names(w.storage, "s")).toEqual(["y", "Z"]);
    expect(await names(w.storage, "t")).toEqual(["Other", "Own"]);
    const kept = await w.storage.annotations.load(beatsAnnotationId("t"));
    expect(kept._unsafeUnwrap().data).toMatchObject({ anchors: { k: "x" } });
  });
});

describe("on two devices", () => {
  const apart = async () => {
    const world = await began(xyz);
    const server = new ModelServer(world);
    const [a, b] = [new ModelDevice("a", world), new ModelDevice("b", world)];
    /** Both sync until neither has anything left, in this order. */
    const meet = async (first: ModelDevice, second: ModelDevice) => {
      for (const device of [first, second, first, second]) sync(server, device);
      expect(stateOfWorld(a.world)).toEqual(stateOfWorld(b.world));
      return opened(a.world);
    };
    return { a, b, meet };
  };

  for (const [what, edit, left] of [
    ["deletion", remove("y"), ["X", "z"]],
    ["rename", change("y", { name: "Y" }), ["X", "Y", "z"]],
  ] as const)
    for (const oldFirst of [true, false])
      test(`an older build's ${what} counts where the scene was linked anew, ${oldFirst ? "before" : "after"} it synced`, async () => {
        const { a, b, meet } = await apart();
        await now(change("x", { name: "X" }))(a);
        await link("t")(a);
        await old(edit)(b);
        const storage = await meet(
          ...(oldFirst ? ([b, a] as const) : ([a, b] as const)),
        );
        expect(await names(storage, "t")).toEqual([...left]);
        expect(await names(storage, "s")).toEqual([]);
      });

  test("a world taken back to before the move keeps what the other changed", async () => {
    for (const oldFirst of [true, false]) {
      const { a, b, meet } = await apart();
      const before = await opened(a.world);
      await now(change("x", { name: "X" }))(a);
      await meet(a, b);
      a.save(await states(before), 900);
      await now(change("z", { name: "Z" }))(b);
      const after = await meet(
        ...(oldFirst ? ([b, a] as const) : ([a, b] as const)),
      );
      expect(await names(after, "s")).toEqual(["x", "y", "Z"]);
    }
  });

  /** Adds beat `n` in an editor of `s`, a loose draft by then. */
  const addLoose = async (device: ModelDevice) => {
    const storage = await opened(device.world);
    (
      await saveActiveDocumentWrites(
        storage,
        "s",
        [
          {
            kind: "saveAnnotation",
            record: {
              id: beatsAnnotationId("s"),
              kind: PASSAGE_BEATS_KIND,
              documentId: "s",
              updatedAt: 900,
              data: { version: 1, beats: [], anchors: { a: "n" } },
            },
          },
        ],
        { base: [], outline: [beat("n")] },
      )
    )._unsafeUnwrap();
    device.save(await states(storage), 900);
  };

  test("a beat added to the document the scene left stays there", async () => {
    const { a, b, meet } = await apart();
    await now(change("x", { name: "X" }))(a);
    await link("t")(a);
    await meet(a, b);
    await addLoose(a);
    await now(change("z", { name: "Z" }))(b);
    const after = await meet(a, b);
    expect(await names(after, "s")).toEqual(["n"]);
    expect(await names(after, "t")).toEqual(["X", "y", "Z"]);
    expect((await read(after, "s")).beats.map(({ id }) => id)).toEqual([
      "x",
      "y",
      "z",
    ]);
  });

  test("and also when the scene has no beats left", async () => {
    for (const otherFirst of [true, false]) {
      const { a, b, meet } = await apart();
      for (const id of ["x", "y", "z"]) await now(remove(id))(a);
      await link("t")(a);
      await meet(a, b);
      await addLoose(a);
      const other = await opened(b.world);
      (
        await executeStoryCommand(other, {
          type: "addFact",
          id: "lamp",
          text: "It was out.",
          about: [],
        })
      )._unsafeUnwrap();
      b.save(await states(other), 901);
      const after = await meet(
        ...(otherFirst ? ([b, a] as const) : ([a, b] as const)),
      );
      expect(await names(after, "s")).toEqual(["n"]);
      expect(await names(after, "t")).toEqual([]);
    }
  });
});
