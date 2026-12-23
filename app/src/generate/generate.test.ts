/**
 * The generate command's Done-when scenario (worldcrafter-efkh), against a
 * stub OpenAI-compatible server: the request sent is the edited request
 * shown, the segment holds only the output grammar, accept leaves plain
 * blocks with IDs, regenerate replaces the segment, and nothing outside the
 * segment changes. Plus cancel, failures and refused requests.
 */
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync } from "neverthrow";
import { canonicalize } from "~/content/canonicalize";
import { parseGeneratedText } from "~/content/generated-text";
import {
  type AiSegment,
  type ContentDocument,
  validateDocument,
} from "~/content/schema";
import { gatherWorldContext } from "~/context/gather";
import { createRequestStore } from "~/context/requests";
import { segmentIndex } from "~/editor/ai-segment";
import type { BackendProfile } from "~/llm/types";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import { blockHistory, brokenLinks, changesOf } from "~/test/change-log";
import { createTimelineStore } from "~/time/store";
import { createStorageConnection } from "~/workspace/connection";
import {
  type DocumentSession,
  openDocumentSession,
} from "~/workspace/document-session";
import { createWorldStore, directRenameDocument } from "~/world/store";
import { draftOf, requestFromDraft } from "./draft";
import { createGenerator, type Generator } from "./generator";

// ---------------------------------------------------------------------------
// The stub server. Each request takes the next scripted response.

type Script = (signal: AbortSignal) => Response;
const scripts: Script[] = [];
const received: { path: string; body: unknown }[] = [];

const server = Bun.serve({
  port: 0,
  async fetch(req) {
    received.push({ path: new URL(req.url).pathname, body: await req.json() });
    const script = scripts.shift();
    return script
      ? script(req.signal)
      : new Response("no script", { status: 500 });
  },
});
afterAll(() => server.stop(true));

const encoder = new TextEncoder();

const chunk = (content: string) =>
  `data: ${JSON.stringify({
    model: "stub-model",
    choices: [
      {
        index: 0,
        delta: { content },
        logprobs: {
          content: [{ token: content, logprob: -0.5, top_logprobs: [] }],
        },
      },
    ],
  })}\n\n`;
const finish = `data: ${JSON.stringify({
  model: "stub-model",
  choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
})}\n\ndata: [DONE]\n\n`;

/** Splits `text` into pieces of `size` characters. */
const pieces = (text: string, size = 7) =>
  text.match(new RegExp(`[\\s\\S]{1,${size}}`, "g")) ?? [];

/** Streams `events` with a pause between them, stopping if the client goes. */
function stream(events: string[], pauseMs = 1): Script {
  return (signal) =>
    new Response(
      new ReadableStream<Uint8Array>({
        async start(controller) {
          for (const event of events) {
            if (signal.aborted) break;
            controller.enqueue(encoder.encode(event));
            await Bun.sleep(pauseMs);
          }
          try {
            controller.close();
          } catch {
            // Already cancelled by the client.
          }
        },
      }),
      { headers: { "Content-Type": "text/event-stream" } },
    );
}

const streamText = (text: string) =>
  stream([...pieces(text).map(chunk), finish]);

// ---------------------------------------------------------------------------
// The world and the document.

const profile: BackendProfile = {
  name: "local",
  kind: "llamacpp",
  baseUrl: `http://localhost:${server.port}/v1`,
  model: "stub-model",
  sampler: { temperature: 0.8, n_probs: 1 },
};

/** The profile as the generators see it now (a test may move it). */
let current: BackendProfile = profile;

const ORIGINAL: ContentDocument = [
  { type: "h1", id: "h", children: [{ text: "The Salt Road" }] },
  { type: "p", id: "p1", children: [{ text: "Mara crossed the flats." }] },
  { type: "p", id: "p2", children: [{ text: "Night fell." }] },
];

/** Output with structure the grammar doesn't allow. */
const FIRST_OUTPUT = [
  "The **salt** wind rose.",
  "",
  "<callout>Beware the dark</callout>",
  "# Not a heading",
  ":::ai{#x status=ready}",
  "[The flats](https://example.com/flats) lay _silent_ {#b_1}.",
].join("\n");

const content = (session: DocumentSession): ContentDocument =>
  validateDocument(canonicalize(session.editor.children))._unsafeUnwrap();

const segmentAt = (document: ContentDocument, index: number): AiSegment => {
  const node = document[index];
  if (node?.type !== "ai_segment") throw new Error(`no segment at ${index}`);
  return node;
};

const textOf = (segment: AiSegment) =>
  segment.children.map((block) =>
    block.children
      .map((inline) =>
        "type" in inline
          ? inline.children.map((t) => t.text).join("")
          : inline.text,
      )
      .join(""),
  );

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !condition(); i++) await Bun.sleep(2);
  if (!condition()) throw new Error("timed out waiting");
}

for (const [name, open] of [
  ["memory", async () => createMemoryStorage()],
  [
    "IndexedDB",
    async () =>
      (
        await openIndexedDbStorage({
          name: "worldcrafter",
          factory: new IDBFactory(),
        })
      )._unsafeUnwrap(),
  ],
] as const) {
  describe(`generate (${name} storage)`, () => {
    let storage: StorageAdapter;
    let session: DocumentSession;
    let generator: Generator;
    let clock = 1000;
    /** Opens a document's session and a generator for it. */
    let openDocument: (
      documentId: string,
    ) => Promise<{ session: DocumentSession; generator: Generator }>;

    beforeEach(async () => {
      scripts.length = 0;
      received.length = 0;
      current = profile;
      storage = await open();
      const now = () => clock++;
      const save = async (id: string, title: string, docContent: JsonValue) =>
        (
          await storage.documents.save({
            id,
            title,
            content: docContent,
            updatedAt: 1,
          })
        )._unsafeUnwrap();
      await save("doc1", "Chapter one", ORIGINAL);
      await save("mara", "Mara", []);
      const world = createWorldStore(storage, {
        now,
        renameDocument: directRenameDocument(storage, now),
      });
      const time = createTimelineStore(storage, world, { now });
      (
        await world.execute({
          name: "attachEntry",
          payload: { documentId: "mara", kind: "person", aliases: [] },
        })
      )._unsafeUnwrap();

      const connection = createStorageConnection(storage, () =>
        errAsync({
          kind: "failure",
          operation: "open",
          message: "Storage open failed: no reopen in this test",
          cause: null,
        }),
      );
      openDocument = async (documentId) => {
        const opened = (
          await openDocumentSession(documentId, {
            connection,
            readOnly: false,
            now,
            saveDelayMs: 60_000,
            retryDelayMs: 60_000,
          })
        )._unsafeUnwrap();
        return {
          session: opened,
          generator: createGenerator({
            session: opened,
            storage,
            requests: createRequestStore(storage, { now }),
            gather: () => gatherWorldContext(world, time, documentId),
            profile: (profileName) =>
              profileName === current.name ? current : undefined,
            now,
          }),
        };
      };
      ({ session, generator } = await openDocument("doc1"));
    });
    afterEach(async () => {
      // Every link the log records must lead to something stored.
      expect(await brokenLinks(storage)).toEqual([]);
      session.dispose();
      storage.close();
    });

    const prepare = async () =>
      (
        await generator.prepare({
          after: "p2",
          profile: "local",
          instruction: "Make it windy.",
          pins: [],
          layout: "chat",
          budget: { limit: 100_000 },
        })
      )._unsafeUnwrap();

    const stored = async () =>
      (await storage.documents.load("doc1"))._unsafeUnwrap().content;

    test("edit, send, regenerate and accept, touching only the segment", async () => {
      // Prepare: the window and the card for the entry it mentions.
      const assembled = await prepare();
      expect(assembled.breakdown.window.text).toBe(
        "# The Salt Road\n\nMara crossed the flats.\n\nNight fell.",
      );
      expect(
        assembled.breakdown.cards.map((c) => [c.entry, c.included]),
      ).toEqual([["mara", true]]);

      // The writer edits the request in the viewer: the instruction and a
      // sampler value.
      const draft = draftOf(assembled.request);
      if (draft.input?.kind !== "chat") throw new Error("expected chat");
      const user = draft.input.messages[1];
      if (!user) throw new Error("expected a user message");
      user.content += " Keep it short.";
      draft.parameters = draft.parameters.replace(
        '"temperature": 0.8',
        '"temperature": 0.3',
      );
      const edited = requestFromDraft(assembled.request, draft)._unsafeUnwrap();
      const revision = (
        await generator.revise(assembled.id, edited)
      )._unsafeUnwrap();
      expect(revision.request).toEqual(edited);

      // Send: the stub receives exactly the edited request.
      scripts.push(streamText(FIRST_OUTPUT));
      const first = (
        await generator.send(revision.id, { kind: "after", blockId: "p2" })
      )._unsafeUnwrap();
      expect(received).toHaveLength(1);
      expect(received[0]?.path).toBe("/v1/chat/completions");
      expect(received[0]?.body).toEqual(edited.body);
      expect(received[0]?.body).toMatchObject({
        temperature: 0.3,
        messages: [
          { role: "system" },
          { role: "user", content: expect.stringContaining("Keep it short.") },
        ],
      });
      expect(first).toMatchObject({
        outcome: "complete",
        requestId: revision.id,
        save: { kind: "saved" },
      });
      const firstId = first.segmentId as string;

      // The segment holds only paragraphs, emphasis and allowed links; the
      // rest is flattened to text. Nothing outside it changed.
      let document = content(session);
      expect(document).toHaveLength(4);
      expect(document.slice(0, 3)).toEqual(ORIGINAL);
      const segment = segmentAt(document, 3);
      expect(segment).toMatchObject({ id: firstId, status: "ready" });
      expect(segment.children.every((block) => block.type === "p")).toBe(true);
      expect(textOf(segment)).toEqual([
        "The salt wind rose.",
        "<callout>Beware the dark</callout>",
        "# Not a heading",
        ":::ai{#x status=ready}",
        "The flats lay silent {#b_1}.",
      ]);
      expect(segment.children[0]?.children).toEqual([
        { text: "The " },
        { text: "salt", bold: true },
        { text: " wind rose." },
      ]);
      expect(segment.children[4]?.children).toEqual([
        { text: "" },
        {
          type: "a",
          url: "https://example.com/flats",
          children: [{ text: "The flats" }],
        },
        { text: " lay " },
        { text: "silent", italic: true },
        { text: " {#b_1}." },
      ]);
      expect(await stored()).toEqual(document);

      // Provenance is in the sidecar, keyed by the segment ID.
      const provenance = (
        await storage.annotations.load(firstId)
      )._unsafeUnwrap();
      expect(provenance).toMatchObject({
        documentId: "doc1",
        kind: "ai_provenance",
        data: {
          requestId: revision.id,
          profile: "local",
          model: "stub-model",
          sampler: { temperature: 0.3, n_probs: 1 },
          outcome: "complete",
          finishReason: "stop",
          text: FIRST_OUTPUT,
          replaces: null,
        },
      });
      const logprobs = (provenance.data as { logprobs: unknown[] }).logprobs;
      expect(logprobs).toHaveLength(pieces(FIRST_OUTPUT).length);
      expect(logprobs[0]).toEqual({
        token: pieces(FIRST_OUTPUT)[0],
        logprob: -0.5,
        top: [],
      });

      // Regenerate: the same request again, into a new segment in its place.
      scripts.push(streamText("A second try."));
      const second = (await generator.regenerate(firstId))._unsafeUnwrap();
      expect(received[1]?.body).toEqual(edited.body);
      const secondId = second.segmentId as string;
      expect(secondId).not.toBe(firstId);
      document = content(session);
      expect(document).toHaveLength(4);
      expect(document.slice(0, 3)).toEqual(ORIGINAL);
      expect(segmentAt(document, 3).id).toBe(secondId);
      expect(textOf(segmentAt(document, 3))).toEqual(["A second try."]);
      expect(await stored()).toEqual(document);
      // The replaced output is archived with its blocks, not lost.
      expect(
        (await storage.annotations.load(firstId))._unsafeUnwrap(),
      ).toMatchObject({
        kind: "ai_provenance_archived",
        data: {
          text: FIRST_OUTPUT,
          archived: { reason: "replaced", by: secondId },
        },
      });
      expect(
        (await storage.annotations.load(secondId))._unsafeUnwrap().data,
      ).toMatchObject({
        requestId: revision.id,
        replaces: { segmentId: firstId, content: segment.children },
      });

      // Accept: plain blocks with IDs, provenance archived, a snapshot taken.
      const accepted = (await generator.accept(secondId))._unsafeUnwrap();
      expect(accepted.save).toEqual({ kind: "saved" });
      const [blockId] = accepted.blocks;
      document = content(session);
      expect(document).toEqual([
        ...ORIGINAL,
        {
          type: "p",
          id: blockId as string,
          children: [{ text: "A second try." }],
        },
      ]);
      expect(await stored()).toEqual(document);
      expect(
        (await storage.annotations.load(secondId))._unsafeUnwrap(),
      ).toMatchObject({
        kind: "ai_provenance_archived",
        data: { archived: { reason: "accepted", blocks: accepted.blocks } },
      });
      const snapshots = (await storage.snapshots.list("doc1"))._unsafeUnwrap();
      const last = snapshots.at(-1);
      expect(last?.reason).toBe("accepted_ai_change");
      expect(
        (await storage.snapshots.load(last?.id ?? -1))._unsafeUnwrap().content,
      ).toEqual(document);
    });

    test("cancel keeps the text that arrived, marked cancelled", async () => {
      const assembled = await prepare();
      scripts.push(
        stream(
          [
            ...pieces("Slowly the wind rose over the salt.", 4).map(chunk),
            finish,
          ],
          30,
        ),
      );
      const sending = generator.send(assembled.id, {
        kind: "after",
        blockId: "p1",
      });
      await until(() => (generator.active.get()?.text.length ?? 0) >= 8);
      // A second generation can't start meanwhile.
      expect(
        (
          await generator.send(assembled.id, { kind: "after", blockId: null })
        )._unsafeUnwrapErr(),
      ).toMatchObject({ kind: "busy" });
      generator.cancel();
      const result = (await sending)._unsafeUnwrap();
      expect(result.outcome).toBe("cancelled");
      expect(generator.active.get()).toBeNull();

      const document = content(session);
      expect([document[0], document[1], document[3]]).toEqual(ORIGINAL);
      const segment = segmentAt(document, 2);
      expect(segment.status).toBe("ready");
      const [kept] = textOf(segment);
      expect(kept?.length).toBeGreaterThanOrEqual(8);
      expect(
        "Slowly the wind rose over the salt.".startsWith(kept ?? "x"),
      ).toBe(true);
      const record = (
        await storage.annotations.load(result.segmentId as string)
      )._unsafeUnwrap();
      expect(record.data).toMatchObject({
        outcome: "cancelled",
        text: kept,
        finishReason: null,
      });
      expect(await stored()).toEqual(document);
    });

    test("a failure part-way keeps the partial text with the error", async () => {
      const assembled = await prepare();
      scripts.push(
        stream([
          chunk("Half a "),
          chunk("sentence"),
          `data: ${JSON.stringify({ error: { message: "model overloaded" } })}\n\n`,
        ]),
      );
      const result = (
        await generator.send(assembled.id, { kind: "after", blockId: "p2" })
      )._unsafeUnwrap();
      expect(result).toMatchObject({
        outcome: "failed",
        error: { kind: "server" },
      });
      const document = content(session);
      expect(document.slice(0, 3)).toEqual(ORIGINAL);
      expect(textOf(segmentAt(document, 3))).toEqual(["Half a sentence"]);
      expect(
        (
          await storage.annotations.load(result.segmentId as string)
        )._unsafeUnwrap().data,
      ).toMatchObject({
        outcome: "failed",
        text: "Half a sentence",
        error: expect.stringContaining("model overloaded"),
      });
    });

    test("a failure before any text leaves the document as it was", async () => {
      const assembled = await prepare();
      scripts.push(() =>
        Response.json({ error: { message: "down" } }, { status: 503 }),
      );
      const result = (
        await generator.send(assembled.id, { kind: "after", blockId: "p2" })
      )._unsafeUnwrap();
      expect(result).toMatchObject({
        outcome: "failed",
        segmentId: null,
        error: { kind: "http", status: 503 },
      });
      expect(content(session)).toEqual(ORIGINAL);

      // A failed regeneration puts the replaced segment back as it was.
      scripts.push(streamText("Kept text."));
      const kept = (
        await generator.send(assembled.id, { kind: "after", blockId: "p2" })
      )._unsafeUnwrap();
      const before = content(session);
      scripts.push(() => new Response("boom", { status: 500 }));
      const retry = (
        await generator.regenerate(kept.segmentId as string)
      )._unsafeUnwrap();
      expect(retry).toMatchObject({ outcome: "failed", segmentId: null });
      expect(content(session)).toEqual(before);
      expect(
        (
          await storage.annotations.load(kept.segmentId as string)
        )._unsafeUnwrap().kind,
      ).toBe("ai_provenance");
    });

    test("deleting the segment while it generates stops the generation", async () => {
      const assembled = await prepare();
      scripts.push(
        stream(
          [...pieces("One two three four five six.", 3).map(chunk), finish],
          20,
        ),
      );
      const sending = generator.send(assembled.id, {
        kind: "after",
        blockId: "p2",
      });
      await until(() => (generator.active.get()?.text.length ?? 0) > 0);
      session.editor.tf.removeNodes({ at: [3] });
      const result = (await sending)._unsafeUnwrap();
      expect(result).toMatchObject({ outcome: "cancelled", segmentId: null });
      expect(content(session)).toEqual(ORIGINAL);
      expect((await storage.annotations.list())._unsafeUnwrap()).toEqual([]);
    });

    test("a segment saved mid-stream reopens ready: accept works, regenerate has no request", async () => {
      const interrupted: JsonValue = [
        ...ORIGINAL,
        {
          type: "ai_segment",
          id: "cut",
          status: "generating",
          children: [{ type: "p", id: "c1", children: [{ text: "Cut off" }] }],
        },
      ];
      (
        await storage.documents.save({
          id: "doc2",
          title: "Crashed",
          content: interrupted,
          updatedAt: 1,
        })
      )._unsafeUnwrap();
      const reopened = await openDocument("doc2");
      expect(segmentAt(content(reopened.session), 3).status).toBe("ready");
      // The repair is saved.
      expect(await reopened.session.flush()).toEqual({ kind: "saved" });
      expect(
        JSON.stringify(
          (await storage.documents.load("doc2"))._unsafeUnwrap().content,
        ),
      ).not.toContain("generating");
      expect(
        (await reopened.generator.regenerate("cut"))._unsafeUnwrapErr(),
      ).toMatchObject({ kind: "no_provenance", segmentId: "cut" });
      const accepted = (await reopened.generator.accept("cut"))._unsafeUnwrap();
      expect(accepted).toEqual({ blocks: ["c1"], save: { kind: "saved" } });
      expect(content(reopened.session)).toEqual([
        ...ORIGINAL,
        { type: "p", id: "c1", children: [{ text: "Cut off" }] },
      ]);
      reopened.session.dispose();
    });

    test("the writer's typing during a stream is its own undo step", async () => {
      const assembled = await prepare();
      scripts.push(
        stream(
          [...pieces("The wind rose and rose.", 3).map(chunk), finish],
          15,
        ),
      );
      const sending = generator.send(assembled.id, {
        kind: "after",
        blockId: "p2",
      });
      await until(() => (generator.active.get()?.text.length ?? 0) > 3);
      session.editor.tf.insertText(" typo", {
        at: { path: [1, 0], offset: "Mara crossed the flats.".length },
      });
      const result = (await sending)._unsafeUnwrap();
      expect(result.outcome).toBe("complete");
      const finished = segmentAt(content(session), 3);
      expect(textOf(finished)).toEqual(["The wind rose and rose."]);

      session.editor.undo();
      expect(content(session)).toEqual([...ORIGINAL, finished]);
      session.editor.undo();
      expect(content(session)).toEqual(ORIGINAL);
    });

    test.each([
      [
        "undo and redo",
        (editor: DocumentSession["editor"]) => {
          editor.undo();
          editor.redo();
        },
      ],
      [
        "a delete reaching into the segment",
        (editor: DocumentSession["editor"]) => {
          editor.tf.select({
            anchor: { path: [2, 0], offset: 5 },
            focus: { path: [3, 0, 0], offset: 1 },
          });
          editor.tf.deleteFragment();
        },
      ],
    ])("%s mid-stream ends in a Result, unlocked", async (_, interfere) => {
      const assembled = await prepare();
      scripts.push(
        stream(
          [
            ...pieces("First line.\nSecond line.\nThird line.", 3).map(chunk),
            finish,
          ],
          15,
        ),
      );
      const sending = generator.send(assembled.id, {
        kind: "after",
        blockId: "p2",
      });
      await until(() => (generator.active.get()?.text.length ?? 0) > 14);
      await Bun.sleep(20);
      interfere(session.editor);
      const result = await sending;
      expect(result.isOk()).toBe(true);
      expect(generator.active.get()).toBeNull();
      const document = content(session);
      expect(
        document.some(
          (block) =>
            block.type === "ai_segment" && block.status === "generating",
        ),
      ).toBe(false);
      const { outcome, segmentId: id } = result._unsafeUnwrap();
      if (outcome === "complete") {
        const index = document.findIndex((block) => block.id === id);
        expect(textOf(segmentAt(document, index))).toEqual([
          "First line.",
          "Second line.",
          "Third line.",
        ]);
      } else {
        // The delete reached into the segment: it stopped and kept its text.
        expect(outcome).toBe("stopped");
        expect(
          (await storage.annotations.load(id as string))._unsafeUnwrap().data,
        ).toMatchObject({ outcome: "stopped" });
      }
      // Not left busy: another generation can start.
      scripts.push(streamText("Again."));
      expect(
        (
          await generator.send(assembled.id, { kind: "after", blockId: null })
        )._unsafeUnwrap().outcome,
      ).toBe("complete");
    });

    test("an edit reaching into the segment stops it, keeps the writer's text and records it", async () => {
      const assembled = await prepare();
      scripts.push(
        stream(
          [...pieces("Hello\nworld and the rest of it.", 3).map(chunk), finish],
          15,
        ),
      );
      const sending = generator.send(assembled.id, {
        kind: "after",
        blockId: "p2",
      });
      await until(() =>
        (content(session)[3] as AiSegment | undefined)?.children[1]
          ? textOf(segmentAt(content(session), 3))[1]?.startsWith("wor") ===
            true
          : false,
      );
      // ORIGINAL has no block after the segment: add one to reach into.
      const editor = session.editor;
      editor.tf.insertNodes(
        { type: "p", id: "p3", children: [{ text: "After." }] },
        { at: [4] },
      );
      await Bun.sleep(0);
      editor.tf.select({
        anchor: { path: [3, 1, 0], offset: 2 },
        focus: { path: [4, 0], offset: 3 },
      });
      const shownBeforeEdit = textOf(segmentAt(content(session), 3));
      editor.tf.insertText("MINE");
      const shownWhenStopped = textOf(segmentAt(content(session), 3));
      const result = (await sending)._unsafeUnwrap();
      expect(result.outcome).toBe("stopped");
      expect(generator.active.get()).toBeNull();
      const segment = segmentAt(content(session), 3);
      expect(segment.status).toBe("ready");
      expect(textOf(segment)).toEqual(shownWhenStopped);
      expect(textOf(segment)[1]).toMatch(/^woMINEer\.$/);
      const record = (
        await storage.annotations.load(result.segmentId as string)
      )._unsafeUnwrap();
      expect(record.data).toMatchObject({ outcome: "stopped" });
      // Provenance text is what the segment showed when it stopped.
      const data = record.data as { text: string; received: string };
      expect(
        parseGeneratedText(data.text).map((p) =>
          p.children.map((c) => ("text" in c ? c.text : "")).join(""),
        ),
      ).toEqual(shownBeforeEdit);
      expect(data.received.startsWith(data.text)).toBe(true);
      expect("Hello\nworld and the rest of it.".startsWith(data.received)).toBe(
        true,
      );
      expect(await stored()).toEqual(content(session));
    });

    test("select-all and type mid-stream stops it, and as the segment is gone records nothing", async () => {
      const assembled = await prepare();
      scripts.push(
        stream([...pieces("Some words arriving.", 3).map(chunk), finish], 15),
      );
      const sending = generator.send(assembled.id, {
        kind: "after",
        blockId: "p2",
      });
      await until(() => (generator.active.get()?.text.length ?? 0) > 6);
      await Bun.sleep(20);
      session.editor.tf.select([]);
      session.editor.tf.insertText("MINE");
      const result = (await sending)._unsafeUnwrap();
      expect(result).toMatchObject({ outcome: "cancelled", segmentId: null });
      expect(session.editor.api.string([])).toBe("MINE");
      expect((await storage.annotations.list())._unsafeUnwrap()).toEqual([]);
    });

    test("send puts the output after the block the request continues from", async () => {
      const assembled = (
        await generator.prepare({
          after: "p1",
          profile: "local",
          instruction: null,
          pins: [],
          layout: "chat",
          budget: { limit: 100_000 },
        })
      )._unsafeUnwrap();
      expect(assembled.after).toBe("p1");
      expect(assembled.breakdown.window.text).toBe(
        "# The Salt Road\n\nMara crossed the flats.",
      );
      // An edit keeps where its parent continues from.
      const revision = (
        await generator.revise(assembled.id, assembled.request)
      )._unsafeUnwrap();
      expect(revision.after).toBe("p1");
      scripts.push(streamText("Between."));
      const result = (await generator.send(revision.id))._unsafeUnwrap();
      const document = content(session);
      expect(document.map((block) => block.id)).toEqual([
        "h",
        "p1",
        result.segmentId as string,
        "p2",
      ]);
      expect(textOf(segmentAt(document, 2))).toEqual(["Between."]);
    });

    test("Stop while the request is still loading cancels it unsent", async () => {
      const assembled = await prepare();
      scripts.push(streamText("Never sent."));
      const sending = generator.send(assembled.id);
      expect(generator.active.get()).toMatchObject({
        segmentId: null,
        requestId: assembled.id,
      });
      // Busy while loading: a second send is refused.
      expect(
        (await generator.send(assembled.id))._unsafeUnwrapErr(),
      ).toMatchObject({ kind: "busy", segmentId: null });
      generator.cancel();
      const result = (await sending)._unsafeUnwrap();
      expect(result).toMatchObject({ outcome: "cancelled", segmentId: null });
      expect(received).toHaveLength(0);
      expect(content(session)).toEqual(ORIGINAL);
      expect(generator.active.get()).toBeNull();
      // Not left busy.
      scripts.length = 0;
      scripts.push(streamText("Sent."));
      expect((await generator.send(assembled.id))._unsafeUnwrap().outcome).toBe(
        "complete",
      );
    });

    test("regenerating after the profile moved server sends to where it is now", async () => {
      const assembled = await prepare();
      scripts.push(streamText("First."));
      const first = (await generator.send(assembled.id))._unsafeUnwrap();
      // The same server under another address, and another model.
      current = {
        ...profile,
        baseUrl: `http://127.0.0.1:${server.port}/v1`,
        model: "other-model",
      };
      const storedCount = async () =>
        (await storage.requests.list())._unsafeUnwrap().length;
      const before = await storedCount();
      const shown = (
        await generator.segmentRequest(first.segmentId as string)
      )._unsafeUnwrap();
      expect(shown.retargeted).toBe(true);
      // Shown retargeted, but nothing is stored just for looking.
      expect(shown.record).toMatchObject({
        id: assembled.id,
        origin: "assembled",
        request: {
          url: `${current.baseUrl}/chat/completions`,
          body: { model: "other-model" },
        },
      });
      (
        await generator.segmentRequest(first.segmentId as string)
      )._unsafeUnwrap();
      expect(await storedCount()).toBe(before);
      scripts.push(streamText("Second."));
      const second = (
        await generator.regenerate(first.segmentId as string)
      )._unsafeUnwrap();
      expect(second.outcome).toBe("complete");
      expect(second.retargeted).toBe(true);
      // Sending stores the retargeted revision, once.
      expect(await storedCount()).toBe(before + 1);
      expect(received).toHaveLength(2);
      const { model: _a, ...firstBody } = received[0]?.body as Record<
        string,
        unknown
      >;
      const { model, ...secondBody } = received[1]?.body as Record<
        string,
        unknown
      >;
      expect(model).toBe("other-model");
      expect(secondBody).toEqual(firstBody);
      // What was sent is stored: the retargeted revision.
      const sent = (
        await createRequestStore(storage).load(second.requestId)
      )._unsafeUnwrap();
      expect(sent.request.url).toBe(`${current.baseUrl}/chat/completions`);
      // Unmoved, nothing is retargeted.
      const again = (
        await generator.segmentRequest(second.segmentId as string)
      )._unsafeUnwrap();
      expect(again.retargeted).toBe(false);
    });

    test("a model-only change at the same URL retargets, and a provider switch drops the old server's parameters", async () => {
      const assembled = await prepare();
      scripts.push(streamText("First."));
      const first = (await generator.send(assembled.id))._unsafeUnwrap();
      expect(first.retargeted).toBe(false);
      expect(received[0]?.body).toMatchObject({ n_probs: 1 });

      // Same URL, another model.
      current = { ...profile, model: "other-model" };
      const shown = (
        await generator.segmentRequest(first.segmentId as string)
      )._unsafeUnwrap();
      expect(shown.retargeted).toBe(true);
      expect(shown.record.request.body).toMatchObject({
        model: "other-model",
        n_probs: 1,
      });

      // The same URL now an OpenRouter-style server: llama.cpp's n_probs
      // stays behind; what every server takes is kept.
      current = {
        ...profile,
        kind: "openrouter",
        model: "vendor/model",
        sampler: { temperature: 0.8 },
      };
      scripts.push(streamText("Second."));
      const second = (
        await generator.regenerate(first.segmentId as string)
      )._unsafeUnwrap();
      expect(second.retargeted).toBe(true);
      const body = received[1]?.body as Record<string, unknown>;
      expect(body.n_probs).toBeUndefined();
      expect(body).toMatchObject({ model: "vendor/model", temperature: 0.8 });
    });

    test("the writer's edits to the model and parameters survive Request and Regenerate", async () => {
      const assembled = await prepare();
      const edited = {
        ...assembled.request,
        body: {
          ...assembled.request.body,
          model: "writer-model",
          provider: { sort: "price" },
        },
      };
      scripts.push(streamText("First."));
      const first = (
        await generator.sendEdited(assembled.id, edited)
      )._unsafeUnwrap();
      expect(received[0]?.body).toMatchObject({ model: "writer-model" });

      // The profile hasn't changed: nothing is retargeted.
      const shown = (
        await generator.segmentRequest(first.segmentId as string)
      )._unsafeUnwrap();
      expect(shown.retargeted).toBe(false);
      expect(shown.record.request.body).toMatchObject({
        model: "writer-model",
        provider: { sort: "price" },
      });
      scripts.push(streamText("Second."));
      const second = (
        await generator.regenerate(first.segmentId as string)
      )._unsafeUnwrap();
      expect(second.retargeted).toBe(false);
      expect(received[1]?.body).toMatchObject({
        model: "writer-model",
        provider: { sort: "price" },
      });

      // A new profile model at the same server: the writer's choice stays.
      current = { ...profile, model: "other-model" };
      scripts.push(streamText("Third."));
      const third = (
        await generator.regenerate(second.segmentId as string)
      )._unsafeUnwrap();
      expect(third.retargeted).toBe(true);
      expect(received[2]?.body).toMatchObject({ model: "writer-model" });

      // Another server: its model, since the writer's may not exist there.
      current = {
        ...current,
        baseUrl: `http://127.0.0.1:${server.port}/v1`,
      };
      scripts.push(streamText("Fourth."));
      (await generator.regenerate(third.segmentId as string))._unsafeUnwrap();
      expect(received[3]?.body).toMatchObject({ model: "other-model" });
    });

    test("sending a stored request by ID sends it as stored, even after the profile changed", async () => {
      const assembled = await prepare();
      current = { ...profile, model: "other-model" };
      scripts.push(streamText("Sent."));
      const sent = (
        await generator.send(assembled.id, { kind: "after", blockId: "p2" })
      )._unsafeUnwrap();
      expect(sent).toMatchObject({
        requestId: assembled.id,
        retargeted: false,
      });
      expect(received[0]?.body).toMatchObject({ model: "stub-model" });
    });

    test("Stop while regenerate or an edited send is still finding its request sends nothing", async () => {
      const assembled = await prepare();
      scripts.push(streamText("Kept."));
      const kept = (await generator.send(assembled.id))._unsafeUnwrap();
      const before = content(session);
      received.length = 0;
      scripts.push(streamText("Never."), streamText("Never."));

      const regenerating = generator.regenerate(kept.segmentId as string);
      expect(generator.active.get()).toMatchObject({ segmentId: null });
      generator.cancel();
      expect((await regenerating)._unsafeUnwrap()).toMatchObject({
        outcome: "cancelled",
        segmentId: null,
      });

      const editing = generator.sendEdited(assembled.id, assembled.request);
      generator.cancel();
      const edited = (await editing)._unsafeUnwrap();
      expect(edited).toMatchObject({ outcome: "cancelled", segmentId: null });
      // The edit is still stored, unsent.
      expect(edited.requestId).not.toBe(assembled.id);
      expect(received).toHaveLength(0);
      expect(content(session)).toEqual(before);
      expect(generator.active.get()).toBeNull();
    });

    test("provenance written from outside the editor replaces what it kept", async () => {
      const record = await prepare();
      scripts.push(streamText("The wind rose."));
      const { segmentId } = (await generator.send(record.id))._unsafeUnwrap();
      const id = segmentId as string;
      expect(
        (await generator.segmentRequest(id))._unsafeUnwrap().record.id,
      ).toBe(record.id);
      const other = await prepare();
      const kept = (await storage.annotations.load(id))._unsafeUnwrap();
      const annotation = {
        ...kept,
        data: { ...(kept.data as object), requestId: other.id } as JsonValue,
      };
      const hold = (await session.hold())._unsafeUnwrap();
      (await storage.annotations.save(annotation))._unsafeUnwrap();
      hold.show({ document: null, annotations: [annotation], removed: [] });
      // Accepting waits for the hold, and archives what is there after it.
      const accepting = generator.accept(id);
      await Bun.sleep(5);
      expect(segmentIndex(session.editor, id)).toBeGreaterThan(-1);
      expect(
        (await generator.segmentRequest(id))._unsafeUnwrap().record.id,
      ).toBe(other.id);
      hold.release();
      (await accepting)._unsafeUnwrap();
      expect(segmentIndex(session.editor, id)).toBe(-1);
      expect(
        (await storage.annotations.load(id))._unsafeUnwrap().data,
      ).toMatchObject({ requestId: other.id });
    });

    test("a request that can't be loaded leaves the generator free", async () => {
      expect(
        (await generator.send("missing"))._unsafeUnwrapErr(),
      ).toMatchObject({ kind: "not_found" });
      expect(generator.active.get()).toBeNull();
    });

    test("a render that throws mid-stream ends the generation as failed, with provenance", async () => {
      const assembled = await prepare();
      scripts.push(
        stream(
          [
            ...pieces("Line one.\nLine two.\nLine three.", 3).map(chunk),
            finish,
          ],
          10,
        ),
      );
      const sending = generator.send(assembled.id, {
        kind: "after",
        blockId: "p2",
      });
      await until(() => (generator.active.get()?.text.length ?? 0) > 6);
      const live = generator.active.get()?.segmentId as string;
      const tf = session.editor.tf;
      const { apply } = tf;
      // Edits inside the segment's paragraphs fail from now on.
      tf.apply = (op) => {
        if (
          (op.type === "insert_text" || op.type === "insert_node") &&
          op.path.length >= 2 &&
          op.path[0] === segmentIndex(session.editor, live)
        ) {
          throw new Error("boom");
        }
        apply(op);
      };
      const result = await sending;
      tf.apply = apply;
      expect(result.isOk()).toBe(true);
      const { outcome, segmentId } = result._unsafeUnwrap();
      expect(outcome).toBe("failed");
      expect(generator.active.get()).toBeNull();
      const segment = segmentAt(content(session), 3);
      expect(segment.status).toBe("ready");
      const kept = content(session);
      expect(
        (await storage.annotations.load(segmentId as string))._unsafeUnwrap()
          .data,
      ).toMatchObject({
        outcome: "failed",
        error: expect.stringContaining("boom"),
      });
      // The undo step was finalised: redo brings back what was shown.
      session.editor.undo();
      expect(content(session)).toEqual(ORIGINAL);
      session.editor.redo();
      expect(content(session)).toEqual(kept);
    });

    test("a replacement deleted mid-stream leaves the replaced blocks in the old record", async () => {
      const assembled = await prepare();
      scripts.push(streamText("Keep me."));
      const kept = (
        await generator.send(assembled.id, { kind: "after", blockId: "p2" })
      )._unsafeUnwrap();
      const oldId = kept.segmentId as string;
      const oldBlocks = segmentAt(content(session), 3).children;
      scripts.push(
        stream([...pieces("Replacement text.", 3).map(chunk), finish], 20),
      );
      const sending = generator.regenerate(oldId);
      await until(() => (generator.active.get()?.text.length ?? 0) > 0);
      session.editor.tf.removeNodes({ at: [3] });
      const result = (await sending)._unsafeUnwrap();
      expect(result).toMatchObject({ outcome: "cancelled", segmentId: null });
      expect(content(session)).toEqual(ORIGINAL);
      expect(
        (await storage.annotations.load(oldId))._unsafeUnwrap(),
      ).toMatchObject({
        kind: "ai_provenance_archived",
        data: {
          text: "Keep me.",
          archived: { reason: "replaced", by: null, content: oldBlocks },
        },
      });
    });

    // CPU time, not elapsed time: on a busy host the elapsed time is mostly
    // waiting for a core (8 s of work took 40 s at load 27). CPU time grows
    // under load too, as cores shared between hyperthreads run slower, so
    // each case's limit is at least 2.5 times its CPU time at load 25, and
    // at most about half of what a parser that parses everything again on
    // every delta takes (21 s, 34 s and 54 s here). Quadratic rendering
    // took minutes.
    test.each([
      [
        "prose",
        "The salt wind rose over the flats, and Mara walked on. ".repeat(18) +
          "\n\n",
        // 0.1-0.3 s idle, up to 0.3 s at load 25.
        5_000,
      ],
      // 0.2-0.5 s idle, up to 0.5 s at load 25.
      ["unclosed emphasis on one line", "*a **a x _a [a](b ", 5_000],
      // 1-5 s idle, up to 12 s at load 25.
      ["markup on many lines", "# h\n- *a* **b\n<p>x</p> :::\n", 30_000],
    ])(
      "streaming 50 KB of %s in 4-character deltas stays fast",
      async (_, unit, cpuLimitMs) => {
        const output = unit.repeat(Math.ceil(50_000 / unit.length));
        const events = [...pieces(output, 4).map(chunk), finish];
        // Like a network: many events per read.
        scripts.push(
          () =>
            new Response(
              new ReadableStream<Uint8Array>({
                async start(controller) {
                  for (let i = 0; i < events.length; i += 64) {
                    controller.enqueue(
                      encoder.encode(events.slice(i, i + 64).join("")),
                    );
                    await Bun.sleep(0);
                  }
                  controller.close();
                },
              }),
              { headers: { "Content-Type": "text/event-stream" } },
            ),
        );
        const assembled = await prepare();
        const started = process.cpuUsage();
        const result = (
          await generator.send(assembled.id, { kind: "after", blockId: "p2" })
        )._unsafeUnwrap();
        const { user, system } = process.cpuUsage(started);
        const cpuMs = (user + system) / 1000;
        expect(result.outcome).toBe("complete");
        const segment = segmentAt(content(session), 3);
        expect(textOf(segment).join("\n").length).toBeGreaterThan(40_000);
        expect(content(session).slice(0, 3)).toEqual(ORIGINAL);
        expect(cpuMs).toBeLessThan(cpuLimitMs);
      },
      // Only a guard against a hang: the CPU limit is the test.
      180_000,
    );

    test("a request edited to another host or endpoint shape is refused before sending", async () => {
      const assembled = await prepare();
      for (const request of [
        {
          ...assembled.request,
          url: "https://attacker.example/v1/chat/completions",
        },
        { ...assembled.request, endpoint: "completion" as const },
        {
          ...assembled.request,
          body: { ...assembled.request.body, messages: "hi" },
        },
      ]) {
        const revision = (
          await generator.revise(assembled.id, request)
        )._unsafeUnwrap();
        const error = (
          await generator.send(revision.id, { kind: "after", blockId: "p2" })
        )._unsafeUnwrapErr();
        expect(error).toMatchObject({ kind: "invalid_request" });
      }
      expect(received).toHaveLength(0);
      expect(content(session)).toEqual(ORIGINAL);
    });

    test("accept and regenerate refuse a segment that is missing or still generating", async () => {
      expect((await generator.accept("nope"))._unsafeUnwrapErr()).toMatchObject(
        {
          kind: "segment_not_found",
        },
      );
      const assembled = await prepare();
      scripts.push(stream([chunk("Slow"), chunk(" text"), finish], 40));
      const sending = generator.send(assembled.id, {
        kind: "after",
        blockId: "p2",
      });
      await until(() => (generator.active.get()?.segmentId ?? null) !== null);
      const id = generator.active.get()?.segmentId as string;
      expect((await generator.accept(id))._unsafeUnwrapErr()).toMatchObject({
        kind: "segment_generating",
      });
      expect((await generator.regenerate(id))._unsafeUnwrapErr()).toMatchObject(
        {
          kind: "busy",
        },
      );
      await sending;
    });

    test("the change log follows a paragraph from the model through acceptance to the writer's edits", async () => {
      const assembled = await prepare();
      scripts.push(stream([chunk("Slow"), chunk(" text"), finish], 40));
      const sending = generator.send(assembled.id, {
        kind: "after",
        blockId: "p2",
      });
      await until(() => (generator.active.get()?.segmentId ?? null) !== null);
      // The writer types elsewhere, and saves, while it streams.
      session.editor.tf.insertText(" Alone.", {
        at: session.editor.api.end([1]) ?? [1],
      });
      await session.flush();
      const sent = (await sending)._unsafeUnwrap();
      const segmentId = sent.segmentId as string;
      const accepted = (await generator.accept(segmentId))._unsafeUnwrap();
      const [block] = accepted.blocks as [string];
      session.editor.tf.insertText(" Mine.", {
        at: session.editor.api.end([3]) ?? [3],
      });
      await session.flush();

      const written = await blockHistory(storage, "doc1", block);
      expect(written.at(-1)).toBe("writer: Slow text Mine.");
      expect(written.at(-2)).toBe("generation: Slow text");
      expect(
        written.slice(0, -1).every((line) => line.startsWith("generation: ")),
      ).toBe(true);
      expect(await blockHistory(storage, "doc1", "p1")).toEqual([
        "app: Mara crossed the flats.",
        "writer: Mara crossed the flats. Alone.",
      ]);
      const changes = await changesOf(storage, { document: "doc1" });
      const generated = changes.filter(({ who }) => who === "generation");
      expect(generated).toHaveLength(1);
      const accept = changes.find(({ label }) => label === "acceptGeneration");
      expect(accept?.who).toBe("writer");
      // Both lead to the request that was sent, which is stored once.
      for (const change of [generated[0], accept])
        expect(change?.why.request).toBe(sent.requestId);
      expect(
        (await storage.requests.load(sent.requestId as string)).isOk(),
      ).toBe(true);
      const log = JSON.stringify((await storage.history.log())._unsafeUnwrap());
      expect(log).not.toContain("Make it windy.");
    });

    test("text the writer stops by editing it is the model's up to there", async () => {
      const assembled = await prepare();
      scripts.push(
        stream([chunk("One two three."), chunk(" Four."), finish], 60),
      );
      const sending = generator.send(assembled.id, {
        kind: "after",
        blockId: "p2",
      });
      const { editor } = session;
      const shown = () => (editor.children[3] ? editor.api.string([3]) : "");
      await until(() => shown().startsWith("One two"));
      const before = shown();
      // An edit reaching into the segment from outside stops it.
      editor.tf.insertNodes(
        { type: "p", id: "p3", children: [{ text: "After." }] },
        { at: [4] },
      );
      editor.tf.select({
        anchor: { path: [3, 0, 0], offset: before.length },
        focus: { path: [4, 0], offset: 5 },
      });
      editor.tf.insertText(" Stop");
      const block = segmentAt(content(session), 3).children[0]?.id as string;
      expect((await sending)._unsafeUnwrap().outcome).toBe("stopped");
      await session.flush();
      expect(await blockHistory(storage, "doc1", block)).toEqual([
        `generation: ${before}`,
        `writer: ${before} Stop.`,
      ]);
    });
  });
}
