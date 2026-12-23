import { describe, expect, test } from "bun:test";
import { errAsync } from "neverthrow";
import { canonicalize } from "~/content/canonicalize";
import { parseGeneratedText } from "~/content/generated-text";
import { exportReadableMarkdown } from "~/content/markdown";
import {
  projectAddressable,
  projectPlain,
  projectProse,
} from "~/content/projections";
import { type TopBlock, validateDocument } from "~/content/schema";
import { startGeneration, unwrapSegment } from "~/editor/ai-segment";
import { projectManuscript } from "~/manuscript/projection";
import { createMemoryStorage } from "~/storage/memory";
import type {
  JsonValue,
  StorageAdapter,
  StoredDocument,
} from "~/storage/types";
import { exportWorld, importWorld } from "~/storage/world-file";
import { namesOf } from "~/test/change-log";
import { createStorageConnection } from "~/workspace/connection";
import {
  type DocumentSession,
  openDocumentSession,
} from "~/workspace/document-session";
import {
  getPassagesController,
  offerRewriteAlternative,
} from "./passages-controller";
import {
  beatsAnnotationId,
  branchesAnnotationId,
  inlinesText,
  PASSAGE_BEATS_KIND,
  PASSAGE_BRANCHES_KIND,
  sliceInlines,
  spliceInlines,
} from "./passages-model";

const RICH_CONTENT: TopBlock[] = [
  {
    type: "h2",
    id: "h1",
    children: [{ text: "Harbor Watch" }],
  },
  {
    type: "p",
    id: "p1",
    children: [
      { text: "Mara watched the " },
      { text: "amber lantern", italic: true },
      { text: " flicker near " },
      {
        type: "a",
        url: "old-mill",
        children: [{ text: "the mill", bold: true }],
      },
      { text: "." },
    ],
  },
  {
    type: "blockquote",
    id: "q1",
    children: [
      { text: "Do not trust " },
      { text: "a quiet tide", bold: true, italic: true },
      { text: "." },
    ],
  },
  {
    type: "p",
    id: "p2",
    children: [{ text: "The bell struck twice across the water." }],
  },
];

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function createSession(
  storage: StorageAdapter,
  documentId = "doc-1",
  options: { readonly readOnly?: boolean; readonly now?: () => number } = {},
): Promise<DocumentSession> {
  const connection = createStorageConnection(storage, () =>
    errAsync({
      kind: "failure",
      operation: "open",
      message: "no reopen",
      cause: null,
    }),
  );
  return (
    await openDocumentSession(documentId, {
      connection,
      readOnly: options.readOnly ?? false,
      now: options.now ?? (() => 1000),
      saveDelayMs: 60_000,
      retryDelayMs: 60_000,
    })
  )._unsafeUnwrap();
}

async function seedDocument(
  storage: StorageAdapter,
  id = "doc-1",
  content: TopBlock[] = RICH_CONTENT,
): Promise<void> {
  const doc: StoredDocument = {
    id,
    title: "Chapter One",
    content: structuredClone(content) as unknown as JsonValue,
    updatedAt: 100,
  };
  (await storage.documents.save(doc))._unsafeUnwrap();
}

function liveBlocks(session: DocumentSession): TopBlock[] {
  return validateDocument(
    canonicalize(session.editor.children),
  )._unsafeUnwrap();
}

function liveIds(session: DocumentSession): string[] {
  return session.editor.children.map((n) => String((n as { id?: unknown }).id));
}

function liveProse(session: DocumentSession): string {
  return projectProse(canonicalize(session.editor.children))._unsafeUnwrap()
    .text;
}

describe("passages model inline helpers", () => {
  test("sliceInlines and spliceInlines preserve bold, italic, strikethrough, code and links", () => {
    const original = (RICH_CONTENT[1] as Extract<TopBlock, { type: "p" }>)
      .children;
    const text = inlinesText(original);
    expect(text).toBe("Mara watched the amber lantern flicker near the mill.");

    // Slice covering italic + plain + bold link
    const start = text.indexOf("amber lantern");
    const end = text.indexOf(".");
    const sliced = sliceInlines(original, start, end);
    expect(inlinesText(sliced)).toBe("amber lantern flicker near the mill");
    expect(sliced).toEqual([
      { text: "amber lantern", italic: true },
      { text: " flicker near " },
      {
        type: "a",
        url: "old-mill",
        children: [{ text: "the mill", bold: true }],
      },
      { text: "" },
    ]);

    // Splice a replacement with code + strike marks and validate against schema
    const spliced = spliceInlines(original, start, end, [
      { text: "signal lamp", code: true },
      { text: " go dark", strikethrough: true },
    ]);
    const valid = validateDocument([
      { type: "p", id: "p1", children: spliced },
    ]);
    expect(valid.isOk()).toBe(true);
    expect(inlinesText(spliced)).toBe("Mara watched the signal lamp go dark.");
  });
});

describe("beat outline, anchors, reorder and undo", () => {
  test("optional per-document beats write nothing until used", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);
    await ctrl.ready();

    expect(ctrl.state.get().beats).toEqual([]);
    expect(ctrl.state.get().branches).toEqual([]);
    const annotations = (
      await storage.annotations.listForDocument("doc-1")
    )._unsafeUnwrap();
    expect(annotations).toEqual([]);
  });

  test("creates, edits, anchors and removes named beats with full narrative metadata", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    const b1 = (
      await ctrl.createBeat(
        {
          name: "Lantern signal",
          summary: "Mara spots the harbor warning.",
          purpose: "Establish tension before the crossing.",
          learns: "The mill watch is still active.",
          holdsBack: "Who lit the lantern.",
        },
        ["p1", "q1"],
      )
    )._unsafeUnwrap();

    expect(b1.name).toBe("Lantern signal");
    expect(b1.summary).toBe("Mara spots the harbor warning.");
    expect(b1.purpose).toBe("Establish tension before the crossing.");
    expect(b1.learns).toBe("The mill watch is still active.");
    expect(b1.holdsBack).toBe("Who lit the lantern.");
    expect(ctrl.state.get().anchors.p1).toBe(b1.id);
    expect(ctrl.state.get().anchors.q1).toBe(b1.id);
    expect(ctrl.state.get().anchors.h1).toBeNull();

    const updated = (
      await ctrl.updateBeat(b1.id, {
        name: "Harbor signal",
        holdsBack: "Why the bell rang twice.",
      })
    )._unsafeUnwrap();
    expect(updated.name).toBe("Harbor signal");
    expect(updated.holdsBack).toBe("Why the bell rang twice.");

    // Delete beat leaves prose intact and unanchors blocks.
    (await ctrl.deleteBeat(b1.id))._unsafeUnwrap();
    expect(ctrl.state.get().beats).toEqual([]);
    expect(ctrl.state.get().anchors.p1).toBeNull();
    expect(liveIds(session)).toEqual(["h1", "p1", "q1", "p2"]);
  });

  test("putting back a deleted beat or alternative is recorded as the writer's", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const ctrl = getPassagesController(await createSession(storage));
    const beat = (
      await ctrl.createBeat({ name: "Watch" }, ["p1"])
    )._unsafeUnwrap();
    (await ctrl.deleteBeat(beat.id))._unsafeUnwrap();
    (await ctrl.restoreBeat(beat, 0, ["p1"]))._unsafeUnwrap();
    expect((await namesOf(storage)).slice(-2)).toEqual([
      "writer deleteBeat",
      "writer restoreBeat",
    ]);
    expect(ctrl.state.get().anchors.p1).toBe(beat.id);

    const made = (
      await ctrl.branchBlocks(["p1"], { text: "Gale winds.", label: "Storm" })
    )._unsafeUnwrap();
    const branch = () =>
      ctrl.state.get().branches.find(({ id }) => id === made.branchId);
    const index =
      branch()?.versions.findIndex(({ id }) => id === made.versionId) ?? -1;
    const version = branch()?.versions[index];
    if (!version) throw new Error("no alternative");
    (await ctrl.restoreOriginal(made.branchId))._unsafeUnwrap();
    (
      await ctrl.deleteAlternative(made.branchId, made.versionId)
    )._unsafeUnwrap();
    (
      await ctrl.restoreAlternative(made.branchId, version, index)
    )._unsafeUnwrap();
    expect((await namesOf(storage)).at(-1)).toBe("writer restoreAlternative");
    expect(branch()?.versions[index]).toEqual(version);
  });

  test("splitting anchored prose inherits the beat anchor and survives undo/reload", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    const beat = (
      await ctrl.createBeat({ name: "Watch" }, ["p1"])
    )._unsafeUnwrap();

    // Split p1 in the middle
    session.editor.tf.select({ path: [1, 0], offset: 5 });
    session.editor.tf.insertBreak();
    await tick();
    await ctrl.flush();

    const idsAfterSplit = liveIds(session);
    expect(idsAfterSplit.length).toBe(5);
    const newId = idsAfterSplit[2] as string;
    expect(ctrl.state.get().anchors.p1).toBe(beat.id);
    expect(ctrl.state.get().anchors[newId]).toBe(beat.id);

    // Split at the very start of p1 (BlockIdPlugin gives new ID to empty upper block)
    session.editor.tf.select({ path: [1, 0], offset: 0 });
    session.editor.tf.insertBreak();
    await tick();
    await ctrl.flush();

    const idsAfterStartSplit = liveIds(session);
    expect(idsAfterStartSplit.length).toBe(6);
    expect(ctrl.state.get().anchors[idsAfterStartSplit[1] as string]).toBe(
      beat.id,
    );
    expect(ctrl.state.get().anchors[idsAfterStartSplit[2] as string]).toBe(
      beat.id,
    );

    // Reload preserves inherited anchors and prunes nothing live
    session.dispose();
    const reloaded = await createSession(storage);
    const reloadedCtrl = getPassagesController(reloaded);
    await reloadedCtrl.ready();
    expect(reloadedCtrl.state.get().anchors[newId]).toBe(beat.id);
  });

  test("reordering beats moves anchored prose together with full formatting, and undo/redo restores both orders", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    // h1 stays unanchored leading heading; p1+q1 -> beat1; p2 -> beat2
    const beat1 = (
      await ctrl.createBeat({ name: "First beat" }, ["p1", "q1"])
    )._unsafeUnwrap();
    const beat2 = (
      await ctrl.createBeat({ name: "Second beat" }, ["p2"])
    )._unsafeUnwrap();

    expect(liveIds(session)).toEqual(["h1", "p1", "q1", "p2"]);

    // Move beat2 above beat1
    (await ctrl.moveBeat(beat2.id, "up"))._unsafeUnwrap();
    expect(ctrl.state.get().beats.map((b) => b.id)).toEqual([
      beat2.id,
      beat1.id,
    ]);
    // Leading unanchored heading stays on top; beat2 moves before beat1
    expect(liveIds(session)).toEqual(["h1", "p2", "p1", "q1"]);

    // Formatting on moved p1 and q1 is completely intact
    const movedP1 = liveBlocks(session)[2] as Extract<TopBlock, { type: "p" }>;
    expect(movedP1.children).toEqual(
      (RICH_CONTENT[1] as Extract<TopBlock, { type: "p" }>).children,
    );

    // Undo restores both prose order AND beat order
    session.editor.tf.undo();
    await tick();
    await ctrl.flush();
    expect(liveIds(session)).toEqual(["h1", "p1", "q1", "p2"]);
    expect(ctrl.state.get().beats.map((b) => b.id)).toEqual([
      beat1.id,
      beat2.id,
    ]);

    // Redo re-applies both prose order AND beat order
    session.editor.tf.redo();
    await tick();
    await ctrl.flush();
    expect(liveIds(session)).toEqual(["h1", "p2", "p1", "q1"]);
    expect(ctrl.state.get().beats.map((b) => b.id)).toEqual([
      beat2.id,
      beat1.id,
    ]);

    // Reload keeps the redone order
    session.dispose();
    const reloaded = await createSession(storage);
    const reloadedCtrl = getPassagesController(reloaded);
    await reloadedCtrl.ready();
    expect(liveIds(reloaded)).toEqual(["h1", "p2", "p1", "q1"]);
    expect(reloadedCtrl.state.get().beats.map((b) => b.id)).toEqual([
      beat2.id,
      beat1.id,
    ]);
  });

  test("detects out-of-order anchored blocks and repairs them", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    const beat1 = (await ctrl.createBeat({ name: "Early" }))._unsafeUnwrap();
    const beat2 = (await ctrl.createBeat({ name: "Late" }))._unsafeUnwrap();

    // Anchor p1 to Late and p2 to Early -> out of beat order
    (await ctrl.anchorBlocks(["p1"], beat2.id))._unsafeUnwrap();
    (await ctrl.anchorBlocks(["p2"], beat1.id))._unsafeUnwrap();
    expect(ctrl.state.get().problems.outOfOrder).toBe(true);

    (await ctrl.repairOrder())._unsafeUnwrap();
    expect(ctrl.state.get().problems.outOfOrder).toBe(false);
    expect(liveIds(session)).toEqual(["h1", "p2", "p1", "q1"]);
  });

  test("AI segment generation, regeneration, and acceptance preserve the surrounding beat anchor", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    const beat1 = (
      await ctrl.createBeat({ name: "Watch" }, ["p1"])
    )._unsafeUnwrap();
    const beat2 = (
      await ctrl.createBeat({ name: "Bell" }, ["q1", "p2"])
    )._unsafeUnwrap();

    // Generate a segment after p1 (index 2, right before beat2's q1) -> inherits beat1
    const started = startGeneration(session.editor, "seg_1", {
      kind: "insert",
      index: 2,
    });
    expect(started).toBeDefined();
    started?.generation.render(parseGeneratedText("Fog rolled inland."), 0);
    started?.generation.finish();
    expect(ctrl.state.get().anchors.seg_1).toBe(beat1.id);

    // Anchor seg_1 to beat2, then regenerate it (remove + insert at same index in same tick) -> stays beat2!
    (await ctrl.anchorBlocks(["seg_1"], beat2.id))._unsafeUnwrap();
    const replaced = startGeneration(session.editor, "seg_2", {
      kind: "replace",
      segmentId: "seg_1",
    });
    expect(replaced).toBeDefined();
    replaced?.generation.render(
      parseGeneratedText("Sea spray hit the quay."),
      0,
    );
    replaced?.generation.finish();
    expect(ctrl.state.get().anchors.seg_2).toBe(beat2.id);

    // Accept (unwrap) seg_2 -> lifted child blocks inherit beat2!
    unwrapSegment(session.editor, "seg_2");
    await tick();
    const acceptedId = liveIds(session)[2] as string;
    expect(ctrl.state.get().anchors[acceptedId]).toBe(beat2.id);
  });
});

describe("passage branching: block and inline alternatives", () => {
  test("manuscript counts and Markdown follow only the active alternative", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage, "doc-1", [
      {
        type: "p",
        id: "original",
        children: [{ text: "Original ending stays." }],
      },
    ]);
    const session = await createSession(storage);
    try {
      const ctrl = getPassagesController(session);
      const alternative = (
        await ctrl.branchBlocks(["original"], {
          label: "HIDDEN SIDE RECORD LABEL",
          text: "New [[private reminder]] ending.",
          activate: false,
        })
      )._unsafeUnwrap();
      const current = () =>
        projectManuscript(
          canonicalize(session.editor.children),
        )._unsafeUnwrap();
      expect(current().plain.text).toBe("Original ending stays.");
      expect(current().markdown).toBe("Original ending stays.\n");
      expect(current().count.words).toBe(3);
      (
        await ctrl.switchAlternative(
          alternative.branchId,
          alternative.versionId,
        )
      )._unsafeUnwrap();
      expect(current().plain.text).toBe("New ending.");
      expect(current().markdown).toBe("New ending.\n");
      expect(current().count.words).toBe(2);
      (await ctrl.restoreOriginal(alternative.branchId))._unsafeUnwrap();
      expect(current().plain.text).toBe("Original ending stays.");
      expect(current().count.words).toBe(3);
    } finally {
      session.dispose();
    }
  });

  test("manuscript omits live partials and includes text once a writer stops generation", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage, "doc-1", [
      { type: "p", id: "before", children: [{ text: "Before." }] },
    ]);
    const session = await createSession(storage);
    try {
      const started = startGeneration(session.editor, "stream", {
        kind: "insert",
        index: 1,
      });
      expect(started).toBeDefined();
      if (!started) throw new Error("Generation was not inserted");
      started.generation.render(parseGeneratedText("Words arriving"), 0);
      const current = () =>
        projectManuscript(
          canonicalize(session.editor.children),
        )._unsafeUnwrap();
      expect(current().plain.text).toBe("Before.");
      expect(current().count.words).toBe(1);
      expect(current().incompleteSegmentIds).toEqual(["stream"]);
      session.editor.tf.select({ path: [1, 0, 0], offset: 14 });
      session.editor.tf.insertText("!");
      expect(started.generation.state).toBe("stopped");
      expect(current().plain.text).toBe("Before.\nWords arriving!");
      expect(current().markdown).toBe("Before.\n\nWords arriving!\n");
      expect(current().count.words).toBe(3);
      expect(current().complete).toBe(true);
    } finally {
      session.dispose();
    }
  });

  test("block branch preserves original formatting, edits independently, switches/restores, and keeps active prose only", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    const created = (
      await ctrl.branchBlocks(["p1", "q1"], {
        label: "Stormier draft",
        text: "Stormwater hammered **the pier**.\n\n*Stay away from the shoals.*",
        activate: true,
      })
    )._unsafeUnwrap();

    expect(created.createdBranch).toBe(true);
    expect(created.activeVersionId).toBe(created.versionId);

    // Active prose only: projections and readable markdown see ONLY the active alternative
    const activeProse = liveProse(session);
    expect(activeProse).toContain("Stormwater hammered the pier.");
    expect(activeProse).toContain("Stay away from the shoals.");
    expect(activeProse).not.toContain("amber lantern");
    expect(activeProse).not.toContain("a quiet tide");

    const addressable = projectAddressable(
      canonicalize(session.editor.children),
    )._unsafeUnwrap().text;
    expect(addressable).not.toContain("amber lantern");

    const plain = projectPlain(
      canonicalize(session.editor.children),
    )._unsafeUnwrap().text;
    expect(plain).not.toContain("amber lantern");

    const markdown = exportReadableMarkdown(
      canonicalize(session.editor.children),
    )._unsafeUnwrap();
    expect(markdown).toContain("**the pier**");
    expect(markdown).toContain("*Stay away from the shoals.*");
    expect(markdown).not.toContain("amber lantern");

    // Original cannot be deleted or overwritten
    const delOrig = await ctrl.deleteAlternative(
      created.branchId,
      created.originalVersionId,
    );
    expect(delOrig.isErr()).toBe(true);
    expect(delOrig._unsafeUnwrapErr().kind).toBe("original_protected");

    const editOrig = await ctrl.updateAlternative(
      created.branchId,
      created.originalVersionId,
      { text: "Hacked" },
    );
    expect(editOrig.isErr()).toBe(true);
    expect(editOrig._unsafeUnwrapErr().kind).toBe("original_protected");

    // Edit the alternative independently while active (or inactive)
    (
      await ctrl.updateAlternative(created.branchId, created.versionId, {
        label: "Stormier rev 2",
        text: "Gale winds battered **the old stone pier**.",
      })
    )._unsafeUnwrap();
    expect(liveProse(session)).toContain(
      "Gale winds battered the old stone pier.",
    );

    // Restore original -> exact original formatting (italic, bold link, blockquote) comes back
    (await ctrl.restoreOriginal(created.branchId))._unsafeUnwrap();
    const restoredBlocks = liveBlocks(session);
    const restoredP1 = restoredBlocks[1] as Extract<TopBlock, { type: "p" }>;
    const restoredQ1 = restoredBlocks[2] as Extract<
      TopBlock,
      { type: "blockquote" }
    >;
    expect(restoredP1.children).toEqual(
      (RICH_CONTENT[1] as Extract<TopBlock, { type: "p" }>).children,
    );
    expect(restoredQ1.children).toEqual(
      (RICH_CONTENT[2] as Extract<TopBlock, { type: "blockquote" }>).children,
    );
    expect(liveProse(session)).not.toContain("Gale winds");

    // Undo of restoreOriginal brings back the alternative AND updates activeVersionId
    session.editor.tf.undo();
    await tick();
    await ctrl.flush();
    expect(liveProse(session)).toContain(
      "Gale winds battered the old stone pier.",
    );
    expect(ctrl.state.get().branches[0]?.activeVersionId).toBe(
      created.versionId,
    );

    // Redo restores Original AND updates activeVersionId
    session.editor.tf.redo();
    await tick();
    await ctrl.flush();
    expect(liveProse(session)).toContain("amber lantern");
    expect(ctrl.state.get().branches[0]?.activeVersionId).toBe(
      created.originalVersionId,
    );
  });

  test("inline selection branch preserves surrounding marks/links, survives edits earlier in the paragraph, and supports undo/redo", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    // Select "amber lantern" (italic) inside p1
    const full = inlinesText(
      (RICH_CONTENT[1] as Extract<TopBlock, { type: "p" }>).children,
    );
    const start = full.indexOf("amber lantern");
    const end = start + "amber lantern".length;

    const created = (
      await ctrl.branchInline("p1", start, end, {
        label: "Red beacon",
        text: "**crimson beacon**",
        activate: true,
      })
    )._unsafeUnwrap();

    // Verify surrounding link & text stay untouched and block ID stays "p1"
    const p1AfterSwitch = liveBlocks(session)[1] as Extract<
      TopBlock,
      { type: "p" }
    >;
    expect(p1AfterSwitch.id).toBe("p1");
    expect(inlinesText(p1AfterSwitch.children)).toBe(
      "Mara watched the crimson beacon flicker near the mill.",
    );
    expect(p1AfterSwitch.children).toContainEqual({
      text: "crimson beacon",
      bold: true,
    });
    expect(p1AfterSwitch.children).toContainEqual({
      type: "a",
      url: "old-mill",
      children: [{ text: "the mill", bold: true }],
    });

    // Edit earlier in the same paragraph so offsets shift!
    session.editor.tf.select({ path: [1, 0], offset: 0 });
    session.editor.tf.insertText("Quietly, ");
    await tick();

    // Restore original even after offset shift -> italic "amber lantern" returns cleanly!
    (await ctrl.restoreOriginal(created.branchId))._unsafeUnwrap();
    const p1Restored = liveBlocks(session)[1] as Extract<
      TopBlock,
      { type: "p" }
    >;
    expect(inlinesText(p1Restored.children)).toBe(
      "Quietly, Mara watched the amber lantern flicker near the mill.",
    );
    expect(p1Restored.children).toContainEqual({
      text: "amber lantern",
      italic: true,
    });

    // Undo restores crimson beacon + activeVersionId
    session.editor.tf.undo();
    await tick();
    await ctrl.flush();
    expect(liveProse(session)).toContain(
      "Quietly, Mara watched the crimson beacon",
    );
    expect(ctrl.state.get().branches[0]?.activeVersionId).toBe(
      created.versionId,
    );
  });

  test("switching block alternatives inside a beat keeps the beat anchor on the swapped blocks", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    const beat = (
      await ctrl.createBeat({ name: "Signal" }, ["p1"])
    )._unsafeUnwrap();
    const branched = (
      await ctrl.branchBeat(beat.id, {
        text: "A foghorn echoed from the breakwater.",
        activate: true,
      })
    )._unsafeUnwrap();

    const newBlockId = liveIds(session)[1] as string;
    expect(ctrl.state.get().anchors[newBlockId]).toBe(beat.id);

    (await ctrl.restoreOriginal(branched.branchId))._unsafeUnwrap();
    const restoredBlockId = liveIds(session)[1] as string;
    expect(ctrl.state.get().anchors[restoredBlockId]).toBe(beat.id);
  });

  test("live manuscript edits to an active alternative persist across switching back to original and returning", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    const created = (
      await ctrl.branchBlocks(["p2"], {
        label: "Draft B",
        text: "The bell rang once.",
        activate: true,
      })
    )._unsafeUnwrap();

    // Edit the active alternative directly in the main editor
    session.editor.tf.select(session.editor.api.end([3]) ?? []);
    session.editor.tf.insertText(" Then silence.");
    await tick();

    // Switch back to Original -> Original is completely preserved
    (await ctrl.restoreOriginal(created.branchId))._unsafeUnwrap();
    expect(liveProse(session)).toContain(
      "The bell struck twice across the water.",
    );

    // Switch back to Draft B -> live manuscript edit was saved into Draft B!
    (
      await ctrl.switchAlternative(created.branchId, created.versionId)
    )._unsafeUnwrap();
    expect(liveProse(session)).toContain("The bell rang once. Then silence.");
  });
});

describe("reload, world-file export/import, malformed records and read-only", () => {
  test("full round-trip through StorageAdapter reload and world-file export/import", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    const beat = (
      await ctrl.createBeat(
        {
          name: "Harbor watch",
          summary: "Watching the lantern.",
          purpose: "Build dread.",
          learns: "The mill is lit.",
          holdsBack: "Who sent the signal.",
        },
        ["p1"],
      )
    )._unsafeUnwrap();

    const branch = (
      await ctrl.branchBlocks(["p2"], {
        label: "Quiet ending",
        text: "Only the *bell* answered.",
        activate: true,
      })
    )._unsafeUnwrap();

    await ctrl.flush();
    session.dispose();

    // Verify exact annotations exist with unique document-scoped IDs
    const records = (
      await storage.annotations.listForDocument("doc-1")
    )._unsafeUnwrap();
    expect(records.map((r) => r.id).sort()).toEqual(
      [beatsAnnotationId("doc-1"), branchesAnnotationId("doc-1")].sort(),
    );

    // Export entire world to JSON and import into a brand-new empty storage
    const exported = (await exportWorld(storage))._unsafeUnwrap();
    const freshStorage = createMemoryStorage();
    (await importWorld(freshStorage, exported))._unsafeUnwrap();

    // Open session on imported storage and verify everything survived intact
    const importedSession = await createSession(freshStorage);
    const importedCtrl = getPassagesController(importedSession);
    await importedCtrl.ready();

    expect(importedCtrl.state.get().beats).toHaveLength(1);
    expect(importedCtrl.state.get().beats[0]?.id).toBe(beat.id);
    expect(importedCtrl.state.get().beats[0]?.holdsBack).toBe(
      "Who sent the signal.",
    );
    expect(importedCtrl.state.get().anchors.p1).toBe(beat.id);
    expect(importedCtrl.state.get().branches).toHaveLength(1);
    expect(importedCtrl.state.get().branches[0]?.activeVersionId).toBe(
      branch.versionId,
    );
    expect(liveProse(importedSession)).toContain("Only the bell answered.");
    expect(liveProse(importedSession)).not.toContain("struck twice");

    // Restoring original after import brings back the exact original block!
    (await importedCtrl.restoreOriginal(branch.branchId))._unsafeUnwrap();
    expect(liveProse(importedSession)).toContain(
      "The bell struck twice across the water.",
    );
  });

  test("malformed passage annotations do not block prose editing and can be discarded", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    (
      await storage.annotations.save({
        id: beatsAnnotationId("doc-1"),
        documentId: "doc-1",
        kind: PASSAGE_BEATS_KIND,
        data: { version: 99, broken: true },
        updatedAt: 50,
      })
    )._unsafeUnwrap();
    (
      await storage.annotations.save({
        id: branchesAnnotationId("doc-1"),
        documentId: "doc-1",
        kind: PASSAGE_BRANCHES_KIND,
        data: { version: 1, branches: "not-an-array" },
        updatedAt: 50,
      })
    )._unsafeUnwrap();

    const session = await createSession(storage);
    const ctrl = getPassagesController(session);
    await ctrl.ready();

    expect(ctrl.state.get().unreadable?.beats).toBeDefined();
    expect(ctrl.state.get().unreadable?.branches).toBeDefined();

    // Prose remains editable and saveable!
    session.editor.tf.select({ path: [3, 0], offset: 0 });
    session.editor.tf.insertText("Then ");
    expect(await session.flush()).toEqual({ kind: "saved" });

    // Passage writes refuse until discarded
    const blocked = await ctrl.createBeat({ name: "Test" });
    expect(blocked.isErr()).toBe(true);
    expect(blocked._unsafeUnwrapErr().kind).toBe("unreadable_data");

    // Discarding recovers cleanly
    (await ctrl.discardUnreadable())._unsafeUnwrap();
    expect(ctrl.state.get().unreadable).toBeNull();
    const beat = (
      await ctrl.createBeat({ name: "Fresh beat" })
    )._unsafeUnwrap();
    expect(beat.name).toBe("Fresh beat");
  });

  test("read-only session refuses beat and branch mutations", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage, "doc-1", { readOnly: true });
    const ctrl = getPassagesController(session);
    await ctrl.ready();

    expect(
      (await ctrl.createBeat({ name: "Blocked" }))._unsafeUnwrapErr().kind,
    ).toBe("read_only");
    expect((await ctrl.branchBlocks(["p1"]))._unsafeUnwrapErr().kind).toBe(
      "read_only",
    );
    expect(
      (
        await offerRewriteAlternative(session, { text: "Blocked" })
      )._unsafeUnwrapErr().kind,
    ).toBe("read_only");
  });
});

describe("offerRewriteAlternative helper", () => {
  test("offers generated rewrites preserving active prose by default, appends to same branch, and supports switching/undo", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);

    // Offer first rewrite on p2 with activate: false (default)
    const first = (
      await offerRewriteAlternative(session, {
        target: { kind: "blocks", blockIds: ["p2"] },
        text: "Two iron strokes carried across the *black* water.",
        model: "claude-sonnet",
        prompt: "More ominous",
      })
    )._unsafeUnwrap();

    expect(first.createdBranch).toBe(true);
    // Active prose stays Original!
    expect(first.activeVersionId).toBe(first.originalVersionId);
    expect(liveProse(session)).toContain(
      "The bell struck twice across the water.",
    );
    expect(liveProse(session)).not.toContain("Two iron strokes");

    // Offer a second rewrite for the same block -> appends to the same branch!
    const second = (
      await offerRewriteAlternative(session, {
        target: { kind: "blocks", blockIds: ["p2"] },
        text: "A bronze bell tolled **twice** from the pier.",
        label: "Crisp rewrite",
        model: "gpt-5",
        activate: true,
      })
    )._unsafeUnwrap();

    expect(second.createdBranch).toBe(false);
    expect(second.branchId).toBe(first.branchId);
    expect(second.activeVersionId).toBe(second.versionId);
    expect(liveProse(session)).toContain(
      "A bronze bell tolled twice from the pier.",
    );

    const ctrl = getPassagesController(session);
    const branch = ctrl.state.get().branches[0];
    expect(branch?.versions).toHaveLength(3);
    expect(branch?.versions[1]?.source).toEqual({
      kind: "rewrite",
      model: "claude-sonnet",
      prompt: "More ominous",
    });

    // Undo reverts immediate activation back to Original
    session.editor.tf.undo();
    await tick();
    expect(liveProse(session)).toContain(
      "The bell struck twice across the water.",
    );
    expect(ctrl.state.get().branches[0]?.activeVersionId).toBe(
      first.originalVersionId,
    );
  });

  test("works against current selection and beat targets", async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);

    // Select "flicker" inside p1
    session.editor.tf.select({
      anchor: { path: [1, 2], offset: 1 },
      focus: { path: [1, 2], offset: 8 },
    });

    const inlineOffer = (
      await offerRewriteAlternative(session, {
        text: "shudder",
        model: "gemini-pro",
      })
    )._unsafeUnwrap();

    const inlineBranch = ctrl.state
      .get()
      .branches.find((b) => b.id === inlineOffer.branchId);
    expect(inlineBranch?.kind).toBe("inline");
    expect(liveProse(session)).toContain("flicker");

    (
      await ctrl.switchAlternative(inlineOffer.branchId, inlineOffer.versionId)
    )._unsafeUnwrap();
    expect(liveProse(session)).toContain("shudder");
  });
});

describe("the live reading and its saved variants", () => {
  async function setup(...paragraphs: string[]) {
    const storage = createMemoryStorage();
    await seedDocument(
      storage,
      "doc-1",
      paragraphs.map((text, i) => ({
        type: "p",
        id: String(i),
        children: [{ text }],
      })),
    );
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);
    await ctrl.ready();
    return { session, ctrl, storage, editor: session.editor };
  }
  const point = (offset: number) => ({ path: [0, 0], offset });
  test("a discontinuous beat and a later gap in a branch never consume the intervening paragraph", async () => {
    const { session, ctrl, editor } = await setup("First", "Untouched", "Last");
    const beat = (
      await ctrl.createBeat({ name: "Split" }, ["0", "2"])
    )._unsafeUnwrap();
    expect((await ctrl.branchBeat(beat.id)).isErr()).toBe(true);
    expect(ctrl.state.get().branches).toHaveLength(0);
    expect(liveIds(session)).toEqual(["0", "1", "2"]);
    const branch = (await ctrl.branchBlocks(["0", "1"]))._unsafeUnwrap();
    editor.tf.moveNodes({ at: [2], to: [1] });
    const before = liveBlocks(session);
    expect((await ctrl.restoreOriginal(branch.branchId)).isErr()).toBe(true);
    expect(
      (
        await ctrl.updateAlternative(branch.branchId, branch.versionId, {
          text: "Changed",
        })
      ).isErr(),
    ).toBe(true);
    expect(liveBlocks(session)).toEqual(before);
  });
  for (const kind of ["blocks", "inline"] as const) {
    test(`${kind} edits to Original survive switching as a new revision`, async () => {
      const { session, ctrl, editor, storage } = await setup("First");
      const opt = { text: "Other", activate: false };
      const b = (
        await (kind === "blocks"
          ? ctrl.branchBlocks(["0"], opt)
          : ctrl.branchInline("0", 0, 5, opt))
      )._unsafeUnwrap();
      editor.tf.insertText(" revision", { at: point(5) });
      (await ctrl.switchAlternative(b.branchId, b.versionId))._unsafeUnwrap();
      expect(liveProse(session)).toBe("Other");
      (await ctrl.restoreOriginal(b.branchId))._unsafeUnwrap();
      expect(liveProse(session)).toBe("First");
      const reopened = await createSession(storage);
      const saved = getPassagesController(reopened);
      await saved.ready();
      const revision = saved.state
        .get()
        .branches[0]?.versions.find(
          (v) => v.id !== b.versionId && !v.isOriginal,
        );
      if (!revision) throw new Error("lost the revision");
      (await saved.switchAlternative(b.branchId, revision.id))._unsafeUnwrap();
      expect(liveProse(reopened)).toBe("First revision");
    });
    test(`${kind} copies and version previews include live typing`, async () => {
      const { session, ctrl, editor } = await setup("First");
      const opt = { text: "Other" };
      const b = (
        await (kind === "blocks"
          ? ctrl.branchBlocks(["0"], opt)
          : ctrl.branchInline("0", 0, 5, opt))
      )._unsafeUnwrap();
      editor.tf.insertText(" draft", { at: point(5) });
      await tick();
      const active = ctrl.state
        .get()
        .branches[0]?.versions.find((v) => v.id === b.versionId);
      expect(JSON.stringify(active)).toContain("Other draft");
      (
        await ctrl.addAlternative(b.branchId, { activate: true })
      )._unsafeUnwrap();
      expect(liveProse(session)).toBe("Other draft");
    });
    for (const redo of [false, true]) {
      test(`${kind} active edits keep their scope and reading after undo${redo ? " and redo" : ""}`, async () => {
        const { session, ctrl, editor } = await setup("First");
        const opt = { text: "Other", label: "Second" };
        const b = (
          await (kind === "blocks"
            ? ctrl.branchBlocks(["0"], opt)
            : ctrl.branchInline("0", 0, 5, opt))
        )._unsafeUnwrap();
        (
          await ctrl.updateAlternative(b.branchId, b.versionId, {
            text: "Edited reading",
            label: "Third",
          })
        )._unsafeUnwrap();
        editor.tf.undo();
        if (redo) editor.tf.redo();
        await ctrl.flush();
        const expected = redo ? "Edited reading" : "Other";
        const active = ctrl.state
          .get()
          .branches[0]?.versions.find((v) => v.id === b.versionId);
        expect(active?.label).toBe(redo ? "Third" : "Second");
        expect(JSON.stringify(active)).toContain(expected);
        expect(liveProse(session)).toBe(expected);
        (await ctrl.restoreOriginal(b.branchId))._unsafeUnwrap();
        expect(liveProse(session)).toBe("First");
        (await ctrl.switchAlternative(b.branchId, b.versionId))._unsafeUnwrap();
        expect(liveProse(session)).toBe(expected);
      });
    }
  }
  for (const original of [
    "First beat New.",
    "First beat today.",
    "New beat First",
    "One beat First",
  ]) {
    test(`edit of inline selection in "${original}" stays attached across immediate save and reopen`, async () => {
      const { session, ctrl, editor, storage } = await setup(original);
      const start = original.indexOf("First");
      const b = (
        await ctrl.branchInline("0", start, start + 5, { text: "New" })
      )._unsafeUnwrap();
      editor.tf.select({ anchor: point(start), focus: point(start + 3) });
      editor.tf.insertText("Changed");
      await session.flush();
      session.dispose();
      const reopened = await createSession(storage);
      const saved = getPassagesController(reopened);
      (await saved.restoreOriginal(b.branchId))._unsafeUnwrap();
      expect(liveProse(reopened)).toBe(original);
      (await saved.switchAlternative(b.branchId, b.versionId))._unsafeUnwrap();
      expect(liveProse(reopened)).toBe(original.replace("First", "Changed"));
    });
  }
});

test("adjacent inline versions stay independent through a switch and undo", async () => {
  const storage = createMemoryStorage();
  await seedDocument(storage, "doc-1", [
    { type: "p", id: "p", children: [{ text: "redblue" }] },
  ]);
  const session = await createSession(storage);
  const ctrl = getPassagesController(session);
  const red = (
    await ctrl.branchInline("p", 0, 3, { text: "yellow", activate: false })
  )._unsafeUnwrap();
  const blue = (
    await ctrl.branchInline("p", 3, 7, { text: "green", activate: false })
  )._unsafeUnwrap();
  (await ctrl.switchAlternative(red.branchId, red.versionId))._unsafeUnwrap();
  (await ctrl.switchAlternative(blue.branchId, blue.versionId))._unsafeUnwrap();
  expect(liveProse(session)).toBe("yellowgreen");
  session.editor.tf.undo();
  await ctrl.flush();
  expect(liveProse(session)).toBe("yellowblue");
  (await ctrl.restoreOriginal(red.branchId))._unsafeUnwrap();
  expect(liveProse(session)).toBe("redblue");
});

test("restoring immediately after editing the frozen reading does not fork unchanged text or renumber it", async () => {
  const storage = createMemoryStorage();
  await seedDocument(storage, "doc-1", [
    { type: "p", id: "p", children: [{ text: "First" }] },
  ]);
  const session = await createSession(storage);
  const ctrl = getPassagesController(session);
  const b = (
    await ctrl.branchBlocks(["p"], { text: "Other", activate: false })
  )._unsafeUnwrap();
  session.editor.tf.insertText("!", { at: { path: [0, 0], offset: 5 } });
  (await ctrl.restoreOriginal(b.branchId))._unsafeUnwrap();
  expect(liveProse(session)).toBe("First");
  expect(liveIds(session)).toEqual(["p"]);
  expect(ctrl.state.get().branches[0]?.activeVersionId).toBe(
    b.originalVersionId,
  );
  expect(ctrl.state.get().branches[0]?.versions).toHaveLength(3);
});

describe("paragraph boundaries belong to the live reading", () => {
  async function pair() {
    const storage = createMemoryStorage();
    await seedDocument(storage, "doc-1", [
      { type: "p", id: "a", children: [{ text: "First beat today." }] },
      { type: "p", id: "b", children: [{ text: "Second." }] },
    ]);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);
    await ctrl.ready();
    return { session, storage, ctrl, editor: session.editor };
  }

  for (const offset of [0, 5, 17])
    for (const undo of [true, false]) {
      test(`Enter at ${offset}, undo${undo ? "" : " and redo"}, reload, restore and return`, async () => {
        const { session, storage, ctrl, editor } = await pair();
        const b = (
          await ctrl.branchBlocks(["a"], { text: "Other beat today." })
        )._unsafeUnwrap();
        editor.tf.select({ path: [0, 0], offset });
        editor.tf.insertBreak();
        await ctrl.flush();
        editor.tf.undo();
        if (!undo) editor.tf.redo();
        await session.flush();
        const before = liveBlocks(session);
        const reopened = await createSession(storage);
        const saved = getPassagesController(reopened);
        (await saved.restoreOriginal(b.branchId))._unsafeUnwrap();
        expect(liveIds(reopened)).toEqual(["a", "b"]);
        (
          await saved.switchAlternative(b.branchId, b.versionId)
        )._unsafeUnwrap();
        expect(liveBlocks(reopened)).toEqual(before);
      });
    }
  test("Backspace between two paragraphs of a reading saves their joined text through undo, redo and reload", async () => {
    const { session, storage, ctrl, editor } = await pair();
    const b = (
      await ctrl.branchBlocks(["a"], { text: "Other\n\nreading" })
    )._unsafeUnwrap();
    editor.tf.select({ path: [1, 0], offset: 0 });
    editor.tf.deleteBackward("character");
    await ctrl.flush();
    expect(liveProse(session)).toContain("Otherreading");
    editor.tf.undo();
    await ctrl.flush();
    expect(liveIds(session)).toHaveLength(3);
    editor.tf.redo();
    await session.flush();
    const reopened = await createSession(storage);
    const saved = getPassagesController(reopened);
    (await saved.restoreOriginal(b.branchId))._unsafeUnwrap();
    expect(liveIds(reopened)).toEqual(["a", "b"]);
    (await saved.switchAlternative(b.branchId, b.versionId))._unsafeUnwrap();
    expect(liveProse(reopened)).toContain("Otherreading");
    expect(liveProse(reopened)).toContain("Second.");
  });
  test("merging prose from outside a branch cannot erase the neighbour, and undo releases it", async () => {
    const { ctrl, editor, session } = await pair();
    const b = (
      await ctrl.branchBlocks(["a"], { text: "Other" })
    )._unsafeUnwrap();
    editor.tf.select({ path: [1, 0], offset: 0 });
    editor.tf.deleteBackward("character");
    expect((await ctrl.restoreOriginal(b.branchId)).isErr()).toBe(true);
    expect(liveProse(session)).toBe("OtherSecond.");
    editor.tf.undo();
    (await ctrl.restoreOriginal(b.branchId))._unsafeUnwrap();
    expect(liveIds(session)).toEqual(["a", "b"]);
  });
  for (const offset of [0, 3, 6, 11, 13]) {
    test(`an intact inline branch follows Enter at ${offset}, Backspace, undo and reopening`, async () => {
      const { session, storage, ctrl, editor } = await pair();
      const b = (
        await ctrl.branchInline("a", 6, 10, { text: "scene" })
      )._unsafeUnwrap();
      editor.tf.select({ path: [0, 0], offset });
      editor.tf.insertBreak();
      await ctrl.flush();
      const split = liveBlocks(session);
      editor.tf.select({ path: [1, 0], offset: 0 });
      editor.tf.deleteBackward("character");
      await ctrl.flush();
      editor.tf.undo();
      await session.flush();
      const reopened = await createSession(storage);
      const saved = getPassagesController(reopened);
      (await saved.restoreOriginal(b.branchId))._unsafeUnwrap();
      expect(liveProse(reopened)).toContain("beat");
      (await saved.switchAlternative(b.branchId, b.versionId))._unsafeUnwrap();
      expect(liveBlocks(reopened)).toEqual(split);
    });
  }
  for (const anchored of [true, false]) {
    test(`copies preserve a beat next to ${anchored ? "another beat" : "unanchored prose"} through restore, undo, redo and reopen`, async () => {
      const { session, storage, ctrl, editor } = await pair();
      const one = (
        await ctrl.createBeat({ name: "One" }, ["a"])
      )._unsafeUnwrap();
      const two = anchored
        ? (await ctrl.createBeat({ name: "Two" }, ["b"]))._unsafeUnwrap()
        : null;
      const assignments = () =>
        liveIds(session).map((id) => ctrl.state.get().anchors[id]);
      const expected = [one.id, two?.id ?? null];
      expect(assignments()).toEqual(expected);
      const first = liveBlocks(session);
      expect(
        (
          await ctrl.branchBlocks(["a", "b"], { text: "A single paragraph." })
        ).isErr(),
      ).toBe(true);
      expect(ctrl.state.get().branches).toHaveLength(0);
      expect(liveBlocks(session)).toEqual(first);
      const b = (await ctrl.branchBlocks(["a", "b"]))._unsafeUnwrap();
      expect(assignments()).toEqual(expected);
      expect(
        (
          await ctrl.updateAlternative(b.branchId, b.versionId, {
            text: "Collapsed.",
          })
        ).isErr(),
      ).toBe(true);
      (await ctrl.restoreOriginal(b.branchId))._unsafeUnwrap();
      expect(assignments()).toEqual(expected);
      editor.tf.undo();
      await ctrl.flush();
      expect(assignments()).toEqual(expected);
      editor.tf.redo();
      await ctrl.flush();
      expect(assignments()).toEqual(expected);
      const reopened = await createSession(storage);
      const saved = getPassagesController(reopened);
      await saved.ready();
      expect(
        liveIds(reopened).map((id) => saved.state.get().anchors[id]),
      ).toEqual(expected);
      (await saved.switchAlternative(b.branchId, b.versionId))._unsafeUnwrap();
      expect(
        liveIds(reopened).map((id) => saved.state.get().anchors[id]),
      ).toEqual(expected);
    });
  }
});

for (const edit of ["split", "join"] as const) {
  test(`restoring a two-beat reading after a paragraph ${edit} retains the inactive assignments on disk`, async () => {
    const storage = createMemoryStorage();
    await seedDocument(storage, "doc-1", [
      { type: "p", id: "first", children: [{ text: "The first." }] },
      { type: "p", id: "second", children: [{ text: "The second." }] },
    ]);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);
    const one = (
      await ctrl.createBeat({ name: "First" }, ["first"])
    )._unsafeUnwrap();
    const two = (
      await ctrl.createBeat({ name: "Second" }, ["second"])
    )._unsafeUnwrap();
    const b = (await ctrl.branchBlocks(["first", "second"]))._unsafeUnwrap();
    const { editor } = session;
    if (edit === "split") {
      editor.tf.select({ path: [0, 0], offset: 4 });
      editor.tf.insertBreak();
    } else {
      editor.tf.select({ path: [1, 0], offset: 0 });
      editor.tf.deleteBackward("character");
    }
    await ctrl.flush();
    const original = await createSession(storage);
    const next = getPassagesController(original);
    (await next.restoreOriginal(b.branchId))._unsafeUnwrap();
    expect(liveIds(original).map((id) => next.state.get().anchors[id])).toEqual(
      [one.id, two.id],
    );
    const reopened = await createSession(storage);
    const saved = getPassagesController(reopened);
    (await saved.switchAlternative(b.branchId, b.versionId))._unsafeUnwrap();
    expect(
      liveIds(reopened).map((id) => saved.state.get().anchors[id]),
    ).toEqual(edit === "split" ? [one.id, one.id, two.id] : [one.id]);
  });
}

describe("saved readings retain paragraph assignments and inline formatting", () => {
  async function start() {
    const storage = createMemoryStorage();
    await seedDocument(storage, "doc-1", [
      { type: "p", id: "a", children: [{ text: "First paragraph." }] },
      { type: "p", id: "b", children: [{ text: "Second paragraph." }] },
    ]);
    const session = await createSession(storage);
    const ctrl = getPassagesController(session);
    await ctrl.ready();
    const reopen = async () => {
      await ctrl.flush();
      await session.flush();
      session.dispose();
      const reopened = await createSession(storage);
      const saved = getPassagesController(reopened);
      await saved.ready();
      return { reopened, saved };
    };
    return { session, ctrl, editor: session.editor, reopen };
  }
  const point = (offset: number, i = 0) => ({ path: [i, 0], offset });

  for (const activate of [true, false]) {
    test(
      activate
        ? "restore a reading after splitting and rejoining at a different beat boundary"
        : "a never-activated copy remembers both beats across a split in Original",
      async () => {
        const { ctrl, editor, session, reopen } = await start();
        const one = (
          await ctrl.createBeat({ name: "One" }, ["a"])
        )._unsafeUnwrap();
        const two = (
          await ctrl.createBeat({ name: "Two" }, ["b"])
        )._unsafeUnwrap();
        const b = (
          await ctrl.branchBlocks(["a", "b"], { activate })
        )._unsafeUnwrap();
        editor.tf.select(point(5));
        editor.tf.insertBreak();
        await ctrl.flush();
        if (activate) {
          editor.tf.select(point(0, 2));
          editor.tf.deleteBackward("character");
        }
        await ctrl.flush();
        const edited = liveBlocks(session);
        const { reopened, saved } = await reopen();
        const assignments = () =>
          liveIds(reopened).map((id) => saved.state.get().anchors[id]);
        const before = activate ? [one.id, one.id] : [one.id, one.id, two.id];
        expect(assignments()).toEqual(before);
        const editedId = saved.state.get().branches[0]?.activeVersionId;
        if (!editedId) throw Error("Missing edited reading");
        if (activate) (await saved.restoreOriginal(b.branchId))._unsafeUnwrap();
        else
          (
            await saved.switchAlternative(b.branchId, b.versionId)
          )._unsafeUnwrap();
        expect(assignments()).toEqual([one.id, two.id]);
        expect(liveProse(reopened)).toContain("Second paragraph.");
        reopened.editor.tf.undo();
        await saved.flush();
        expect(liveBlocks(reopened)).toEqual(edited);
        expect(assignments()).toEqual(before);
        reopened.editor.tf.redo();
        await saved.flush();
        expect(assignments()).toEqual([one.id, two.id]);
        (await saved.switchAlternative(b.branchId, editedId))._unsafeUnwrap();
        expect(assignments()).toEqual(before);
        expect(liveBlocks(reopened)).toEqual(edited);
        reopened.dispose();
      },
    );
  }

  for (const replace of [true, false])
    for (const replay of [false, true]) {
      test(`bold HTML paste ${replace ? "over" : "before"} a selection${replay ? " with undo/redo" : ""} preserves both readings on reopen`, async () => {
        const { session, ctrl, editor, reopen } = await start();
        const b = (
          await ctrl.branchInline("a", 6, 15, { text: "reading" })
        )._unsafeUnwrap();
        const before = liveBlocks(session);
        const data = new DataTransfer();
        data.setData("text/html", "<strong>pasted</strong>");
        data.setData("text/plain", "pasted");
        editor.tf.select(
          replace ? { anchor: point(6), focus: point(13) } : point(0),
        );
        editor.tf.insertData(data);
        await ctrl.flush();
        const pasted = liveBlocks(session);
        expect(liveProse(session)).toContain(
          replace ? "First pasted." : "pastedFirst reading.",
        );
        expect(pasted[0]?.children).toContainEqual({
          text: "pasted",
          bold: true,
        });
        if (replay) {
          editor.tf.undo();
          await ctrl.flush();
          expect(liveBlocks(session)).toEqual(before);
          editor.tf.redo();
          await ctrl.flush();
          expect(liveBlocks(session)).toEqual(pasted);
        }
        const { reopened, saved } = await reopen();
        expect(liveBlocks(reopened)).toEqual(pasted);
        (await saved.restoreOriginal(b.branchId))._unsafeUnwrap();
        expect(liveProse(reopened)).toContain(
          replace ? "First paragraph." : "pastedFirst paragraph.",
        );
        reopened.editor.tf.undo();
        await saved.flush();
        expect(liveBlocks(reopened)).toEqual(pasted);
        reopened.editor.tf.redo();
        await saved.flush();
        (
          await saved.switchAlternative(b.branchId, b.versionId)
        )._unsafeUnwrap();
        expect(liveBlocks(reopened)).toEqual(pasted);
        reopened.dispose();
      });
    }
  test("an edited Original sharing its paragraph ID keeps its own beat through undo and redo", async () => {
    const { ctrl, editor, reopen } = await start();
    const one = (await ctrl.createBeat({ name: "One" }, ["a"]))._unsafeUnwrap();
    const two = (await ctrl.createBeat({ name: "Two" }, ["b"]))._unsafeUnwrap();
    const b = (
      await ctrl.branchBlocks(["a"], { activate: false })
    )._unsafeUnwrap();
    editor.tf.select(point(5));
    editor.tf.insertText(" edited");
    await ctrl.flush();
    (await ctrl.anchorBlocks(["a"], two.id))._unsafeUnwrap();
    const { reopened, saved } = await reopen();
    expect(saved.state.get().anchors.a).toBe(two.id);
    (await saved.restoreOriginal(b.branchId))._unsafeUnwrap();
    expect(saved.state.get().anchors.a).toBe(one.id);
    reopened.editor.tf.undo();
    await saved.flush();
    expect(liveProse(reopened)).toContain("First edited");
    expect(saved.state.get().anchors.a).toBe(two.id);
    reopened.editor.tf.redo();
    await saved.flush();
    expect(saved.state.get().anchors.a).toBe(one.id);
    reopened.dispose();
  });
  test("a kept reading cannot resurrect a deleted beat", async () => {
    const { ctrl, reopen } = await start();
    const one = (await ctrl.createBeat({ name: "One" }, ["a"]))._unsafeUnwrap();
    const b = (
      await ctrl.branchBlocks(["a"], { activate: false })
    )._unsafeUnwrap();
    const other = (
      await ctrl.addAlternative(b.branchId, { activate: false })
    )._unsafeUnwrap();
    (await ctrl.deleteBeat(one.id))._unsafeUnwrap();
    const { reopened, saved } = await reopen();
    for (const id of [other.versionId, b.versionId, b.originalVersionId]) {
      (await saved.switchAlternative(b.branchId, id))._unsafeUnwrap();
      expect(saved.state.get().anchors[liveIds(reopened)[0] ?? ""]).toBeNull();
    }
    reopened.dispose();
  });
});
