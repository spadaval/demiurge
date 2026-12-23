/**
 * Regenerating in a document keeps every earlier result one step away
 * (worldcrafter-2zwj): as alternatives in the same place, through stopping,
 * failing, deleting, accepting, and every kind of undo.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync } from "neverthrow";
import {
  loadBehind,
  loadMoment,
  loadParagraph,
  loadRows,
} from "~/app/document-history";
import { getPassagesController } from "~/app/passages-controller";
import {
  beatsAnnotationId,
  branchesAnnotationId,
  type PassageBranch,
  parseBranchesRecord,
  versionPlainText,
} from "~/app/passages-model";
import { canonicalize } from "~/content/canonicalize";
import { type ContentDocument, validateDocument } from "~/content/schema";
import { createRequestStore } from "~/context/requests";
import type { BackendProfile } from "~/llm/types";
import { canonicalJson } from "~/storage/canonical";
import type { EntryRef, HistoryChange } from "~/storage/change-log";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { StorageAdapter } from "~/storage/types";
import { brokenLinks, changesOf } from "~/test/change-log";
import { restoreMoment, undoChange } from "~/undo/undo";
import { createStorageConnection } from "~/workspace/connection";
import {
  type DocumentSession,
  openDocumentSession,
} from "~/workspace/document-session";
import { createGenerator, type Generator } from "./generator";

const DOC = "doc1";
const profile: BackendProfile = {
  name: "local",
  kind: "generic",
  baseUrl: "http://model.test/v1",
  model: "stub",
  sampler: {},
};
const ORIGINAL: ContentDocument = [
  { type: "p", id: "p1", children: [{ text: "Mara crossed the flats." }] },
  { type: "p", id: "p2", children: [{ text: "Night fell." }] },
];

/** A reply the test sends piece by piece, and ends as it likes. */
function reply() {
  const encoder = new TextEncoder();
  let stream: ReadableStreamDefaultController<Uint8Array>;
  let aborted = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      stream = controller;
    },
  });
  const send = (data: object | "[DONE]") =>
    stream.enqueue(
      encoder.encode(
        `data: ${data === "[DONE]" ? data : JSON.stringify(data)}\n\n`,
      ),
    );
  return {
    body,
    say: (content: string) =>
      send({ model: "stub", choices: [{ index: 0, delta: { content } }] }),
    end() {
      send({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
      send("[DONE]");
      stream.close();
    },
    /** What `fetch` does to a body it is told to stop. */
    abort(reason: unknown) {
      aborted = true;
      stream.error(reason);
    },
    aborted: () => aborted,
    fail: () => send({ error: { message: "overloaded" } }),
  };
}
type Reply = ReturnType<typeof reply>;

describe.each([
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({ name: "w", factory: new IDBFactory() })
      )._unsafeUnwrap(),
  ],
] as const)("regenerating in a document (%s)", (_, open) => {
  let storage: StorageAdapter;
  let session: DocumentSession;
  let generator: Generator;
  let replies: Reply[] = [];
  const opened: DocumentSession[] = [];
  let clock = 1000;

  const openIt = async () => {
    const connection = createStorageConnection(storage, () =>
      errAsync({
        kind: "failure",
        operation: "open",
        message: "no reopen here",
        cause: null,
      }),
    );
    session = (
      await openDocumentSession(DOC, {
        connection,
        readOnly: false,
        now: () => clock++,
        saveDelayMs: 60_000,
        retryDelayMs: 60_000,
      })
    )._unsafeUnwrap();
    opened.push(session);
    generator = createGenerator({
      session,
      storage,
      requests: createRequestStore(storage, { now: () => clock++ }),
      gather: () => okAsync({ entries: [], position: { kind: "none" } }),
      profile: () => profile,
      now: () => clock++,
      fetch: (async (_url: string, init: RequestInit) => {
        const next = replies.shift();
        init.signal?.addEventListener("abort", () =>
          next?.abort(init.signal?.reason),
        );
        return next
          ? new Response(next.body, {
              headers: { "Content-Type": "text/event-stream" },
            })
          : new Response("down", { status: 500 });
      }) as never,
      scheduleRender: (render) => {
        const timer = setTimeout(render);
        return () => clearTimeout(timer);
      },
    });
    await getPassagesController(session).ready();
  };

  beforeEach(async () => {
    replies = [];
    storage = await open();
    (
      await storage.documents.save({
        id: DOC,
        title: "One",
        content: ORIGINAL,
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    await openIt();
  });
  afterEach(async () => {
    expect(await brokenLinks(storage)).toEqual([]);
    // Whatever happened, nothing went into the old archive.
    const kinds = (await records()).map(({ kind }) => kind);
    expect(kinds).not.toContain("ai_provenance_archived");
    for (const { data } of await records())
      expect(data).not.toHaveProperty("replaces");
    for (const one of opened.splice(0)) one.dispose();
    storage.close();
  });

  const records = async () =>
    (await storage.annotations.listForDocument(DOC))._unsafeUnwrap();
  const live = (): ContentDocument =>
    validateDocument(canonicalize(session.editor.children))._unsafeUnwrap();
  /** The editor tells the page about a change a moment after it. */
  const undo = async () => {
    session.editor.undo();
    await Bun.sleep(0);
  };
  const redo = async () => {
    session.editor.redo();
    await Bun.sleep(0);
  };
  /** `Mara…|Night fell.|[AI text]`, each segment in brackets. */
  const page = () =>
    session.editor.children
      .map((node, i) =>
        node.type === "ai_segment"
          ? `[${session.editor.api.string([i])}]`
          : session.editor.api.string([i]),
      )
      .join("|");
  const BEFORE = "Mara crossed the flats.|Night fell.";
  const segment = () => {
    const found = live().find(({ type }) => type === "ai_segment");
    if (!found) throw new Error("no AI text");
    return found.id;
  };
  const branches = () =>
    getPassagesController(session).state.get().branches as PassageBranch[];
  /** `One, *Two*`: every version, the one on the page starred. */
  const versions = () =>
    branches()
      .map((branch) =>
        branch.versions
          .map((v) =>
            v.id === branch.activeVersionId
              ? `*${versionPlainText(v)}*`
              : versionPlainText(v),
          )
          .join(", "),
      )
      .join(" / ");
  const storedVersions = async () => {
    const record = await storage.annotations.load(branchesAnnotationId(DOC));
    return record.isOk()
      ? parseBranchesRecord(record.value)._unsafeUnwrap().branches
      : [];
  };
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 1000 && !done(); i++) await Bun.sleep(1);
    if (!done()) throw new Error("timed out");
  };
  const request = async (instruction = "Go on.") =>
    (
      await generator.prepare({
        after: "p2",
        profile: "local",
        instruction,
        pins: [],
        layout: "chat",
        budget: { limit: 100_000 },
      })
    )._unsafeUnwrap().id;
  const says = (text: string) => {
    const next = reply();
    replies.push(next);
    next.say(text);
    next.end();
  };
  const write = async (text: string, instruction?: string) => {
    says(text);
    return (await generator.send(await request(instruction)))._unsafeUnwrap();
  };
  const again = async (text: string, requestId?: string) => {
    says(text);
    return (await generator.regenerate(segment(), requestId))._unsafeUnwrap();
  };
  /** Starts regenerating and waits for some of the text. */
  const begin = async (text: string) => {
    const next = reply();
    replies.push(next);
    const ended = generator.regenerate(segment());
    await until(() => (generator.active.get()?.segmentId ?? null) !== null);
    if (text !== "") {
      next.say(text);
      await until(() => page().includes(`[${text}]`));
    }
    return { reply: next, ended };
  };
  const show = async (index: number) => {
    const [branch] = branches();
    (
      await getPassagesController(session).switchAlternative(
        branch?.id as string,
        branch?.versions[index]?.id as string,
      )
    )._unsafeUnwrap();
  };
  const type = (text: string) =>
    session.editor.tf.insertText(text, {
      at: session.editor.api.end([2]) ?? [2],
    });
  const requestOf = async (id = segment()) =>
    (await generator.segmentRequest(id))._unsafeUnwrap().record.id;

  test("keeps each result with the writer's edits, to go between and regenerate from", async () => {
    const first = await write("One.");
    type(" Mine.");
    const other = await request("Colder.");
    await again("Two.", other);
    expect(page()).toBe(`${BEFORE}|[Two.]`);
    expect(versions()).toBe("One. Mine., *Two.*");
    type(" Edited.");
    await show(0);
    expect(page()).toBe(`${BEFORE}|[One. Mine.]`);
    expect(versions()).toBe("*One. Mine.*, Two. Edited.");
    // From the first again: its own request, as a third beside the others.
    expect(await requestOf()).toBe(first.requestId);
    await again("Three.");
    expect(await requestOf()).toBe(first.requestId);
    expect(versions()).toBe("One. Mine., Two. Edited., *Three.*");
    await show(1);
    expect(await requestOf()).toBe(other);

    // And all of it after closing and opening the document.
    await session.flush();
    session.dispose();
    await openIt();
    expect(page()).toBe(`${BEFORE}|[Two. Edited.]`);
    expect(versions()).toBe("One. Mine., *Two. Edited.*, Three.");
    expect(
      branches().flatMap((b) =>
        b.versions.map((v) => v.source.kind === "rewrite" && v.source.request),
      ),
    ).toEqual([first.requestId, other, first.requestId]);
    await show(0);
    expect(await requestOf()).toBe(first.requestId);
  });

  test("the earlier text is stored as an alternative in the write that takes it away", async () => {
    await write("One.");
    const { reply: next, ended } = await begin("");
    await until(() => session.status.get().kind === "saved");
    // As a closed tab would leave it, before any text came.
    const stored = (await storage.documents.load(DOC))._unsafeUnwrap();
    expect(JSON.stringify(stored.content)).not.toContain("One.");
    const [branch] = await storedVersions();
    expect(branch?.versions.map(versionPlainText)).toEqual(["One.", ""]);
    const log = (await storage.history.log({ limit: 1000 }))._unsafeUnwrap();
    const took = log.find((entry) =>
      JSON.stringify(entry.records).includes('"generating"'),
    );
    expect(took?.records.map(({ collection }) => collection).sort()).toEqual([
      "annotations",
      "annotations",
      "documents",
    ]);
    const cut = session;
    await openIt();
    expect(page()).toBe(`${BEFORE}|[]`);
    expect(versions()).toBe("One., **");
    // What was cut off can be regenerated, and has its request.
    expect(await requestOf()).toBe(await requestOf(segment()));
    await show(0);
    expect(page()).toBe(`${BEFORE}|[One.]`);
    session.dispose();
    cut.dispose();
    next.end();
    await ended;
  });

  test.each([
    ["stopped", (_: Reply) => generator.cancel(), "cancelled"],
    ["failed", (next: Reply) => next.fail(), "failed"],
  ])("a regeneration %s part-way leaves the earlier text an unchanged alternative", async (_, stop, outcome) => {
    await write("One.");
    type(" Mine.");
    const earlier = live()[2];
    const { reply: next, ended } = await begin("Half");
    stop(next);
    expect((await ended)._unsafeUnwrap().outcome).toBe(outcome as never);
    expect(page()).toBe(`${BEFORE}|[Half]`);
    expect(versions()).toBe("One. Mine., *Half*");
    await show(0);
    expect(live()[2]).toEqual(earlier as never);
  });

  test.each([
    ["stopped", (_: Reply) => generator.cancel()],
    ["failed", (next: Reply) => next.fail()],
    ["ended empty", (next: Reply) => next.end()],
  ])("a regeneration %s before any text leaves everything as it was", async (_, stop) => {
    await write("One.");
    type(" Mine.");
    const before = live();
    const { reply: next, ended } = await begin("");
    // Typing elsewhere meanwhile is kept, and is one undo step as before.
    session.editor.tf.insertText("!", { at: { path: [0, 0], offset: 23 } });
    stop(next);
    expect((await ended)._unsafeUnwrap()).toMatchObject({
      segmentId: null,
      restored: true,
    });
    expect(versions()).toBe("");
    expect(await storedVersions()).toEqual([]);
    expect(live().slice(1)).toEqual(before.slice(1));
    await undo();
    expect(live()).toEqual(before);
    await undo();
    expect(page()).toBe(`${BEFORE}|[One.]`);
  });

  test.each([
    ["taken out", () => session.editor.tf.removeNodes({ at: [2] })],
    [
      "emptied by the writer",
      () => {
        session.editor.tf.select([2]);
        session.editor.tf.deleteFragment();
      },
    ],
    [
      "deleted with the end of the paragraph before",
      () => {
        session.editor.tf.select({
          anchor: { path: [1, 0], offset: 5 },
          focus: session.editor.api.end([2]) as never,
        });
        session.editor.tf.deleteFragment();
      },
    ],
  ])("a result %s midway puts the earlier text back", async (_, remove) => {
    await write("One.");
    type(" Mine.");
    const earlier = live()[2];
    const { reply: next, ended } = await begin("Half");
    remove();
    // One that wasn't deleted by typing is noticed as more text comes.
    if (!next.aborted()) next.say(" more");
    const result = (await ended)._unsafeUnwrap();
    expect(result.restored).toBe(true);
    expect(live().at(-1)).toEqual(earlier as never);
    expect(live().filter(({ type }) => type === "ai_segment")).toHaveLength(1);
    expect(versions()).toBe("");
    expect(await storedVersions()).toEqual([]);
    expect((await storage.documents.load(DOC))._unsafeUnwrap().content).toEqual(
      live(),
    );
    // Each step back is what the writer saw, and nothing on the way is lost.
    const after = live();
    let steps = 0;
    while (!page().includes("[Half]")) {
      await undo();
      if (++steps > 4) throw new Error("the result never came back");
    }
    expect(versions()).toBe("One. Mine., *Half*");
    expect(await requestOf()).toBeString();
    await undo();
    expect(live()[2]).toEqual(earlier as never);
    expect(versions()).toBe("");
    for (let i = 0; i <= steps; i++) await redo();
    expect(live()).toEqual(after);
    expect(versions()).toBe("");
  });

  test("Ctrl+Z takes a regeneration back exactly, and redo brings it again", async () => {
    await write("One.");
    type(" Mine.");
    await session.flush();
    const before = { page: live(), versions: versions() };
    const done = await again("Two.");
    const after = live();
    await undo();
    expect(live()).toEqual(before.page);
    expect(versions()).toBe(before.versions);
    await session.flush();
    expect(await storedVersions()).toEqual([]);
    await redo();
    expect(live()).toEqual(after);
    expect(versions()).toBe("One. Mine., *Two.*");
    expect(await requestOf()).toBe(done.requestId);
    // With others there already, only this one goes.
    await again("Three.");
    await undo();
    expect(versions()).toBe("One. Mine., *Two.*");
    expect(live()).toEqual(after);
  });

  test("undone midway and redone, the text comes back with its request", async () => {
    const first = await write("One.");
    const { ended } = await begin("Half");
    await undo();
    expect(page()).toBe(`${BEFORE}|[One.]`);
    await redo();
    expect((await ended).isOk()).toBe(true);
    expect(page()).toBe(`${BEFORE}|[Half]`);
    expect(versions()).toBe("One., *Half*");
    expect(await requestOf()).toBe(first.requestId);
    await again("Two.");
    expect(versions()).toBe("One., Half, *Two.*");
  });

  test("undone midway and redone after it ended, too", async () => {
    const first = await write("One.");
    const { ended } = await begin("Half");
    await undo();
    expect((await ended)._unsafeUnwrap().segmentId).toBeNull();
    expect(versions()).toBe("");
    await redo();
    expect(versions()).toBe("One., *Half*");
    expect(await requestOf()).toBe(first.requestId);
  });

  test("undoing an accept brings the AI text back with its request", async () => {
    const first = await write("One.");
    (await generator.accept(segment()))._unsafeUnwrap();
    await undo();
    expect(await requestOf()).toBe(first.requestId);
    await again("Two.");
    expect(versions()).toBe("One., *Two.*");
  });

  test("accepting one makes it ordinary text and leaves the others to choose", async () => {
    await write("One.\nMore.");
    await again("Two.\nLast.");
    const { blocks } = (await generator.accept(segment()))._unsafeUnwrap();
    expect(blocks).toHaveLength(2);
    expect(page()).toBe(`${BEFORE}|Two.|Last.`);
    expect(versions()).toBe("One.\nMore., *Two.\n\nLast.*");
    expect(await storedVersions()).toEqual(branches());
    await undo();
    expect(versions()).toBe("One.\nMore., *Two.\nLast.*");
    await redo();
    expect(versions()).toBe("One.\nMore., *Two.\n\nLast.*");

    // Accepted text is still one of them after more writing in it.
    type(" Mine.");
    await show(0);
    expect(page()).toBe(`${BEFORE}|[One.More.]`);
    await show(1);
    expect(page()).toBe(`${BEFORE}|Two. Mine.|Last.`);

    // Discarded, it is gone from the choices and history still has it.
    const [branch] = branches();
    (
      await getPassagesController(session).deleteAlternative(
        branch?.id as string,
        branch?.versions[0]?.id as string,
      )
    )._unsafeUnwrap();
    expect(versions()).toBe("");
    expect(page()).toBe(`${BEFORE}|Two. Mine.|Last.`);
    const discard = (await changesOf(storage)).at(-1) as HistoryChange;
    expect(discard.label).toBe("deleteAlternative");
    (await undoChange(storage, discard.id))._unsafeUnwrap();
    expect((await storedVersions())[0]?.versions.map(versionPlainText)).toEqual(
      ["One.\nMore.", "Two. Mine.\n\nLast."],
    );
  });

  test("discarding the version on the page shows the one before, and Ctrl+Z brings it back", async () => {
    await write("One.");
    await again("Two.");
    await again("Three.");
    const discard = async (index: number) => {
      const [branch] = branches();
      (
        await getPassagesController(session).deleteAlternative(
          branch?.id as string,
          branch?.versions[index]?.id as string,
        )
      )._unsafeUnwrap();
    };
    await discard(2);
    expect(versions()).toBe("One., *Two.*");
    await discard(1);
    expect(page()).toBe(`${BEFORE}|[One.]`);
    expect(versions()).toBe("");
    await undo();
    expect(page()).toBe(`${BEFORE}|[Two.]`);
    expect(versions()).toBe("One., *Two.*");
    await undo();
    expect(page()).toBe(`${BEFORE}|[Three.]`);
    expect(versions()).toBe("One., Two., *Three.*");
  });

  test.each([
    ["the first regeneration", 1],
    ["a later one", 2],
  ])("undoing %s from history restores exactly what was there", async (_, count) => {
    const controller = getPassagesController(session);
    (
      await controller.createBeat({ name: "Night" }, ["p1", "p2"])
    )._unsafeUnwrap();
    await write("One.");
    type(" Mine.");
    if (count === 2) await again("Two.");
    await session.flush();
    const state = async () => ({
      content: (await storage.documents.load(DOC))._unsafeUnwrap().content,
      records: JSON.parse(
        JSON.stringify(await records(), (key, value) =>
          key === "updatedAt" ? undefined : value,
        ),
      ),
    });
    const before = await state();
    await again("Last.");
    const after = await state();
    session.dispose();
    const change = (await changesOf(storage)).at(-1) as HistoryChange;
    expect(change).toMatchObject({ who: "generation" });
    const undone = (await undoChange(storage, change.id))._unsafeUnwrap();
    expect(undone).toMatchObject({ outcome: "undone", stayed: [] });
    expect(await state()).toEqual(before);
    (await undoChange(storage, undone.change as string))._unsafeUnwrap();
    expect(await state()).toEqual(after);
    expect(
      (await storage.annotations.load(beatsAnnotationId(DOC))).isOk(),
    ).toBe(true);
  });

  /** Every branch's scope is on the page, as a switch needs it to be. */
  const anchored = () => {
    const ids = live().map(({ id }) => id);
    for (const branch of branches())
      if (branch.kind === "blocks")
        for (const id of branch.scope.blockIds) expect(ids).toContain(id);
  };
  const outerBranch = async () => {
    const outer = (
      await getPassagesController(session).branchBlocks(["p2", segment()], {
        activate: false,
      })
    )._unsafeUnwrap();
    return outer.branchId;
  };

  test.each([
    ["stopped", (_: Reply) => generator.cancel()],
    ["failed", (next: Reply) => next.fail()],
    ["ended empty", (next: Reply) => next.end()],
  ])("undoing what was typed during a regeneration that %s without text keeps the versions", async (_, stop) => {
    await write("One.");
    await again("Two.");
    const outer = await outerBranch();
    const { reply: next, ended } = await begin("");
    const typed = (text: string) =>
      session.editor.tf.insertText(text, { at: { path: [0, 0], offset: 0 } });
    typed("A");
    session.editor.tf.setSplittingOnce(true);
    typed("B");
    // One step is on each side of the history when it ends.
    await undo();
    stop(next);
    (await ended)._unsafeUnwrap();
    anchored();
    await redo();
    expect(page()).toStartWith("BAMara");
    anchored();
    await undo();
    await undo();
    expect(page()).toBe(`${BEFORE}|[Two.]`);
    anchored();
    await session.flush();
    session.dispose();
    await openIt();
    anchored();
    const inner = branches().find(({ id }) => id !== outer);
    (
      await getPassagesController(session).switchAlternative(
        inner?.id as string,
        inner?.versions[0]?.id as string,
      )
    )._unsafeUnwrap();
    expect(page()).toBe(`${BEFORE}|[One.]`);
  });

  test("undoing a switch made during a regeneration that came to nothing keeps the versions", async () => {
    await write("One.");
    await again("Two.");
    const outer = await outerBranch();
    const { ended } = await begin("");
    // Another passage inside the outer one.
    (
      await getPassagesController(session).branchBlocks(["p2"], {
        text: "Day broke.",
        activate: true,
      })
    )._unsafeUnwrap();
    generator.cancel();
    (await ended)._unsafeUnwrap();
    anchored();
    await undo();
    expect(page()).toBe(`${BEFORE}|[Two.]`);
    anchored();
    await redo();
    expect(page()).toBe("Mara crossed the flats.|Day broke.|[Two.]");
    anchored();
    (
      await getPassagesController(session).restoreOriginal(outer)
    )._unsafeUnwrap();
    expect(page()).toBe(`${BEFORE}|[Two.]`);
  });

  test("taking back a regeneration closes the choice when only one version is left", async () => {
    await write("One.");
    await again("Two.");
    await again("Three.");
    const [branch] = branches();
    (
      await getPassagesController(session).deleteAlternative(
        branch?.id as string,
        branch?.versions[0]?.id as string,
      )
    )._unsafeUnwrap();
    await undo();
    expect(page()).toBe(`${BEFORE}|[Two.]`);
    expect(versions()).toBe("");
    await redo();
    expect(versions()).toBe("Two., *Three.*");
    await undo();
    // The one discarded doesn't come back by undoing and redoing around it.
    await undo();
    expect(page()).toBe(`${BEFORE}|[One.]`);
    await redo();
    expect(page()).toBe(`${BEFORE}|[Two.]`);
    expect(versions()).toBe("");
    anchored();
  });

  test("a passage around AI text follows its versions, through undo and closing them", async () => {
    await write("One.");
    const outer = await outerBranch();
    await again("Two.");
    const inner = branches().find(({ id }) => id !== outer);
    const controller = getPassagesController(session);
    const show = async (index: number) =>
      (
        await controller.switchAlternative(
          inner?.id as string,
          inner?.versions[index]?.id as string,
        )
      )._unsafeUnwrap();
    await show(0);
    expect(page()).toBe(`${BEFORE}|[One.]`);
    anchored();
    await undo();
    expect(page()).toBe(`${BEFORE}|[Two.]`);
    anchored();
    await redo();
    anchored();
    await show(1);
    // The versions closed, undoing the switch still takes the passage along.
    (await controller.removeBranch(inner?.id as string))._unsafeUnwrap();
    await undo();
    expect(page()).toBe(`${BEFORE}|[One.]`);
    anchored();
    await redo();
    anchored();
    await session.flush();
    session.dispose();
    await openIt();
    anchored();
    (
      await getPassagesController(session).restoreOriginal(outer)
    )._unsafeUnwrap();
    expect(page()).toBe(`${BEFORE}|[One.]`);
  });

  test("nothing can swap or close the versions while one is being written", async () => {
    await write("One.");
    const { reply: next, ended } = await begin("Half");
    const controller = getPassagesController(session);
    const [branch] = branches();
    const [first, second] = branch?.versions ?? [];
    const id = branch?.id as string;
    for (const refused of [
      controller.switchAlternative(id, first?.id as string),
      controller.deleteAlternative(id, first?.id as string),
      controller.deleteAlternative(id, second?.id as string),
      controller.addAlternative(id, {}),
      controller.removeBranch(id),
    ])
      expect((await refused)._unsafeUnwrapErr().kind).toBe("generating");
    next.end();
    await ended;
    expect(versions()).toBe("One., *Half*");
  });

  test("a passage that holds AI text goes on holding it, and its copy keeps the request", async () => {
    const first = await write("One.");
    const controller = getPassagesController(session);
    (
      await controller.branchBlocks(["p2", segment()], { activate: true })
    )._unsafeUnwrap();
    // The copy is a segment of its own, by the same request.
    expect(segment()).not.toBe(first.segmentId as string);
    expect(await requestOf()).toBe(first.requestId);
    await again("Two.");
    const [outer] = branches();
    expect(outer?.kind === "blocks" && outer.scope.blockIds).toEqual(
      live()
        .slice(1)
        .map(({ id }) => id),
    );
    expect(versions()).toBe(
      "Night fell.\n\nOne., *Night fell.\n\nTwo.* / One., *Two.*",
    );
    (await controller.restoreOriginal(outer?.id as string))._unsafeUnwrap();
    expect(page()).toBe(`${BEFORE}|[One.]`);
    expect(await requestOf()).toBe(first.requestId);
  });

  test("editing AI text in Outline & versions keeps its request", async () => {
    const first = await write("One.");
    await again("Two.");
    const [branch] = branches();
    const second = branch?.versions[1];
    (
      await getPassagesController(session).updateAlternative(
        branch?.id as string,
        second?.id as string,
        {
          blocks: [
            {
              type: "ai_segment",
              id: segment(),
              status: "ready",
              children: [
                { type: "p", id: "x", children: [{ text: "Better." }] },
              ],
            },
          ],
        },
      )
    )._unsafeUnwrap();
    expect(page()).toBe(`${BEFORE}|[Better.]`);
    expect(await requestOf()).toBe(first.requestId);
  });

  test("other versions are in no request", async () => {
    await write("Unwanted.");
    await again("Kept.");
    const sent = (
      await generator.prepare({
        after: segment(),
        profile: "local",
        instruction: null,
        pins: [],
        layout: "chat",
        budget: { limit: 100_000 },
      })
    )._unsafeUnwrap();
    expect(JSON.stringify(sent.request)).toContain("Kept.");
    expect(JSON.stringify(sent.request)).not.toContain("Unwanted.");
  });

  test("alternatives that can't be read stop it before anything is sent", async () => {
    await write("One.");
    await session.flush();
    session.dispose();
    (
      await storage.annotations.save({
        id: branchesAnnotationId(DOC),
        documentId: DOC,
        kind: "passage_branches",
        data: { version: 1, branches: "?" },
        updatedAt: 1,
      })
    )._unsafeUnwrap();
    await openIt();
    says("Two.");
    expect(
      (await generator.regenerate(segment()))._unsafeUnwrapErr(),
    ).toMatchObject({ kind: "alternatives_unavailable" });
    expect(replies).toHaveLength(1);
    expect(page()).toBe(`${BEFORE}|[One.]`);
    expect(generator.active.get()).toBeNull();
  });
  /** `AI text: Regenerated AI text`, newest first, as History lists them. */
  const listed = async () => {
    await session.flush();
    return (await loadRows(storage, DOC, true))._unsafeUnwrap().rows;
  };
  const inSegment = () => {
    const [found] = live().flatMap((node) =>
      node.type === "ai_segment" ? node.children : [],
    );
    if (!found) throw new Error("no AI text");
    return found.id;
  };
  /** A paragraph's wordings, each with the request History opens for it. */
  const wordings = async (block: string) => {
    await session.flush();
    const read = (await loadParagraph(storage, DOC, block))._unsafeUnwrap();
    return Promise.all(
      read.wordings.map(async ({ title, text, behind }) => {
        const found = behind && (await loadBehind(storage, behind));
        return [
          title,
          text,
          found
            ? found.match(
                (r) => (r.kind === "request" ? r.record.id : r.kind),
                (problem) => problem,
              )
            : null,
        ];
      }),
    );
  };

  test("History tells a regeneration and a switch apart from other writing", async () => {
    const first = await write("One.");
    const one = inSegment();
    // Not saved yet when the next is asked for.
    type(" Mine.");
    const other = await request("Colder.");
    await again("Two.", other);
    await show(0);
    const rows = await listed();
    expect(rows.map(({ who, title }) => `${who}: ${title}`)).toEqual([
      "writer: Switched to another version of a passage",
      "generation: Regenerated AI text",
      "writer: Typing",
      "generation: Wrote text",
      "app: Updated",
    ]);
    expect(rows[1]).toMatchObject({
      why: { request: other },
      detail: "1 paragraph added, 1 removed, 1 word fewer",
    });
    const view = (
      await loadMoment(storage, DOC, rows[1] as (typeof rows)[0], true)
    )._unsafeUnwrap();
    expect(view.blocks.map(({ text, mark }) => `${mark} ${text}`)).toEqual([
      "same Mara crossed the flats.",
      "same Night fell.",
      "removed One. Mine.",
      "added Two.",
    ]);
    expect(await wordings(one)).toEqual([
      ["Switched to another version of a passage", "One. Mine.", null],
      ["Regenerated AI text: taken out", null, null],
      ["Typing", "One. Mine.", null],
      ["Wrote text", "One.", first.requestId],
    ]);
  });

  test("a version switched to after it was accepted leads to its own request", async () => {
    const first = await write("One.");
    const one = inSegment();
    await again("Two.", await request("Colder."));
    await show(0);
    (await generator.accept(segment()))._unsafeUnwrap();
    await show(1);
    await show(0);
    expect((await wordings(one))[0]).toEqual([
      "Switched to another version of a passage",
      "One.",
      first.requestId,
    ]);
  });

  test("an older text restored across a regeneration keeps its versions and request", async () => {
    const first = await write("One.");
    const other = await request("Colder.");
    await again("Two.", other);
    const restore = async (title: string) => {
      const row = (await listed()).find((each) => each.title === title);
      if (!row) throw new Error(`no ${title}`);
      session.dispose();
      (
        await restoreMoment(storage, { document: DOC, entry: row.entry })
      )._unsafeUnwrap();
      await openIt();
    };
    await restore("Wrote text");
    expect(page()).toBe(`${BEFORE}|[One.]`);
    expect(versions()).toBe("*One.*, Two.");
    expect(await requestOf()).toBe(first.requestId);
    await restore("Regenerated AI text");
    expect(page()).toBe(`${BEFORE}|[Two.]`);
    expect(versions()).toBe("One., *Two.*");
    expect(await requestOf()).toBe(other);
  });

  /** The document's text and records, whenever each was saved. */
  const everything = async () =>
    canonicalJson(
      JSON.parse(
        JSON.stringify(
          {
            content: (await storage.documents.load(DOC))._unsafeUnwrap()
              .content,
            records: await records(),
          },
          (key, value) => (key === "updatedAt" ? undefined : value),
        ),
      ),
    );
  /** `passage: block` for what a scope names that the text doesn't have. */
  const missing = (
    content: unknown,
    passages: readonly PassageBranch[],
  ): string[] => {
    const there = new Set((content as { id: string }[]).map(({ id }) => id));
    return passages.flatMap(({ id, scope }) =>
      (scope.kind === "blocks" ? scope.blockIds : [scope.blockId])
        .filter((block) => !there.has(block))
        .map((block) => `${id}: ${block}`),
    );
  };
  const dangling = async () =>
    missing(
      (await storage.documents.load(DOC))._unsafeUnwrap().content,
      await storedVersions(),
    );
  /** The same, right after an entry of the log. */
  const danglingAt = async (entry: EntryRef) => {
    const { history } = storage;
    const [text, passages] = [
      (await history.recordAt(entry, "documents", DOC))._unsafeUnwrap(),
      (
        await history.recordAt(entry, "annotations", branchesAnnotationId(DOC))
      )._unsafeUnwrap(),
    ];
    return missing(
      text?.content ?? [],
      passages ? parseBranchesRecord(passages)._unsafeUnwrap().branches : [],
    );
  };

  /** Things a writer does around regenerated text, in an order `seed` picks. */
  const play = async (seed: number, steps: number) => {
    let state = seed;
    const pick = (n: number) => {
      state = (state * 48_271) % 2_147_483_647;
      return state % n;
    };
    const controller = () => getPassagesController(session);
    const some = <T>(items: readonly T[]) => items[pick(items.length)];
    const top = () => some(live())?.id ?? "p1";
    const did: string[] = [];
    let texts = 0;
    const deeds: Record<string, () => unknown> = {
      write: async () => {
        says(`Text ${++texts}.`);
        const made = await generator.prepare({
          after: top(),
          profile: "local",
          instruction: "Go on.",
          pins: [],
          layout: "chat",
          budget: { limit: 100_000 },
        });
        if (made.isOk()) await generator.send(made.value.id);
      },
      regenerate: async () => {
        const found = some(live().filter(({ type }) => type === "ai_segment"));
        if (!found) return;
        says(`Text ${++texts}.`);
        await generator.regenerate(found.id);
      },
      type: () => {
        const at = pick(session.editor.children.length);
        const end = session.editor.api.end([at]);
        if (end) session.editor.tf.insertText(` ${++texts}`, { at: end });
      },
      switch: async () => {
        const branch = some(branches());
        const version =
          branch && some<{ readonly id: string }>(branch.versions);
        if (version)
          await controller().switchAlternative(branch.id, version.id);
      },
      discard: async () => {
        const branch = some(branches());
        const version =
          branch && some<{ readonly id: string }>(branch.versions);
        if (version)
          await controller().deleteAlternative(branch.id, version.id);
      },
      branch: () =>
        controller().branchBlocks([top()], {
          text: `Text ${++texts}.`,
          activate: pick(2) === 0,
        }),
      around: () => {
        const ids = live().map(({ id }) => id);
        const at = pick(ids.length);
        return controller().branchBlocks(ids.slice(at, at + 2), {
          activate: pick(2) === 0,
        });
      },
      close: async () => {
        const branch = some(branches());
        if (branch) await controller().removeBranch(branch.id);
      },
      accept: async () => {
        const found = some(live().filter(({ type }) => type === "ai_segment"));
        if (found) await generator.accept(found.id);
      },
      remove: () => {
        const at = pick(session.editor.children.length);
        if (session.editor.children.length > 1)
          session.editor.tf.removeNodes({ at: [at] });
      },
      undo,
      redo,
      save: () => session.flush(),
    };
    const names = Object.keys(deeds);
    await write("One.");
    for (let i = 0; i < steps; i++) {
      const name = some(names) as string;
      did.push(name);
      replies = [];
      await deeds[name]?.();
      // The editor tells the page a moment after a change.
      await Bun.sleep(0);
    }
    await session.flush();
    session.dispose();
    return did.join(" ");
  };

  const SEEDS = Array.from({ length: 25 }, (_, i) => i * 7919 + 11);

  test.each(
    SEEDS,
  )("restoring any moment names only text that is there, and undoes exactly (%i)", async (seed) => {
    const did = await play(seed, 14);
    const before = await everything();
    const log = (await storage.history.log({ limit: 10_000 }))._unsafeUnwrap();
    const moments = log.filter(({ records }) =>
      records.some(({ collection }) => collection === "documents"),
    );
    for (const entry of moments) {
      const { change } = (
        await restoreMoment(storage, { document: DOC, entry })
      )._unsafeUnwrap();
      if (change === null) continue;
      expect([did, await dangling()]).toEqual([did, []]);
      // Opened, each passage shows a version made of blocks on the page.
      await openIt();
      const ids = live().map(({ id }) => id);
      for (const branch of branches()) {
        const shown = branch.versions.find(
          ({ id }) => id === branch.activeVersionId,
        );
        if (branch.kind !== "blocks" || !shown || !("blocks" in shown))
          continue;
        // A passage the writer took apart isn't read again.
        const at = ids.indexOf(branch.scope.blockIds[0] ?? "");
        if (branch.scope.blockIds.some((id, i) => ids[at + i] !== id)) continue;
        expect([did, shown.blocks.map(({ id }) => id)]).toEqual([
          did,
          [...branch.scope.blockIds],
        ]);
      }
      session.dispose();
      const undone = (await undoChange(storage, change))._unsafeUnwrap();
      expect(undone.stayed).toEqual([]);
      expect([did, await everything()]).toEqual([did, before]);
    }
  });

  test.each(
    SEEDS,
  )("undoing any change leaves no passage without its text, and redoes exactly (%i)", async (seed) => {
    const did = await play(seed, 14);
    const before = await everything();
    const already = await dangling();
    const log = (await storage.history.log({ limit: 10_000 }))._unsafeUnwrap();
    for (const { id, who } of await changesOf(storage)) {
      // The document's own making is the app's here.
      if (who === "app") continue;
      const { outcome, change } = (
        await undoChange(storage, id)
      )._unsafeUnwrap();
      if (outcome !== "undone") continue;
      const first = log.findIndex((entry) => entry.change === id);
      const was = await danglingAt(log[first - 1] as EntryRef);
      expect([
        did,
        (await dangling()).filter(
          (each) => !already.includes(each) && !was.includes(each),
        ),
      ]).toEqual([did, []]);
      (await undoChange(storage, change as string))._unsafeUnwrap();
      expect([did, await everything()]).toEqual([did, before]);
    }
  });
});

test("what the old archive holds is left as it is, and still says which request", async () => {
  const storage = createMemoryStorage();
  const old = {
    id: "old",
    documentId: DOC,
    kind: "ai_provenance_archived",
    data: {
      version: 1,
      requestId: "r1",
      archived: { reason: "replaced", at: 1, by: null, content: [] },
    },
    updatedAt: 1,
  };
  (await storage.annotations.save(old))._unsafeUnwrap();
  const { copiedProvenance, readProvenance } = await import("./provenance");
  expect(readProvenance(old)._unsafeUnwrap().requestId).toBe("r1");
  expect(copiedProvenance(old, "new", 2)).toEqual({
    id: "new",
    documentId: DOC,
    kind: "ai_provenance",
    data: { version: 1, requestId: "r1" },
    updatedAt: 2,
  });
  expect((await storage.annotations.load("old"))._unsafeUnwrap()).toEqual(old);
});
