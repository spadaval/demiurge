/**
 * Reading and editing prose from a session (docs/rebuild/story-agent.md,
 * "Editing prose"), with a scripted model, over stored and open documents.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync } from "neverthrow";
import {
  beatsAnnotationId,
  branchesAnnotationId,
  parseBeatsRecord,
  parseBranchesRecord,
} from "~/app/passages-model";
import { CITATION_KIND } from "~/app/sources-model";
import { parseGeneratedText } from "~/content/generated-text";
import { startGeneration } from "~/editor/ai-segment";
import type { Completion, LlmRequest } from "~/llm/types";
import { openIndexedDbStorage } from "~/storage/indexeddb";
import { createMemoryStorage } from "~/storage/memory";
import { recordedAs } from "~/storage/origin";
import type { JsonValue, StorageAdapter } from "~/storage/types";
import {
  addArticleDocument,
  addSceneWithDocument,
  executeStoryCommand,
} from "~/story/store";
import type { StoryToolResult } from "~/story/tools";
import { contentBlocks, passageSpans } from "~/talk/passage";
import {
  agentWrites,
  dismissedMarks,
  dismissMarks,
  marksOn,
} from "~/undo/agent-marks";
import { undoChange } from "~/undo/undo";
import { undoInWorkspace } from "~/undo/workspace";
import { createConnectedStorage } from "~/workspace/connected-storage";
import { createStorageConnection } from "~/workspace/connection";
import type { DocumentSession } from "~/workspace/document-session";
import { createWorkspace } from "~/workspace/workspace";
import type { ProfileBindings } from "./profiles";
import type { ProseHost } from "./prose-tools";
import { loadSessionLog } from "./records";
import { replayModel } from "./replay";
import { type Complete, createAgentRunner } from "./runner";

const profile = {
  name: "stub",
  kind: "generic" as const,
  baseUrl: "http://stub/v1",
  model: "stub",
  sampler: {},
};
const bindings: ProfileBindings = { plan: { profile }, prose: { profile } };

const p = (id: string, text: string) => ({
  type: "p",
  id,
  children: [{ text }],
});
const textOf = (node: unknown): string => {
  const { text, children } = node as { text?: string; children?: unknown[] };
  return text ?? (children ?? []).map(textOf).join("");
};
const texts = (content: unknown) => (content as unknown[]).map(textOf);

type Call = { name: string; args: unknown };
type Turn = string | Call | ((last: StoryToolResult | null) => string | Call);

const read = (of: string): Call => ({ name: "readProse", args: { of } });
const edit = (
  of: string,
  request: string,
  edits: Partial<{
    replace: { block: string; text: string }[];
    insert: { after: string | null; text: string }[];
    delete: string[];
  }>,
): Call => ({
  name: "editProse",
  args: { of, request, replace: [], insert: [], delete: [], ...edits },
});

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0)) close();
});

async function open(kind: "memory" | "indexeddb"): Promise<StorageAdapter> {
  const storage =
    kind === "memory"
      ? createMemoryStorage()
      : (
          await openIndexedDbStorage({
            name: "prose",
            factory: new IDBFactory(),
          })
        )._unsafeUnwrap();
  closing.push(() => storage.close());
  return storage;
}

async function world(storage: StorageAdapter, prose?: ProseHost) {
  let clock = 1000;
  const now = () => ++clock;
  const results: StoryToolResult[] = [];
  const requests: LlmRequest[] = [];
  let script: Turn[] = [];
  const complete: Complete = (_, request) => {
    requests.push(request);
    const next = script.shift();
    if (next === undefined) throw new Error("the model has no turn scripted");
    const turn =
      typeof next === "function" ? next(results.at(-1) ?? null) : next;
    return okAsync<Completion, never>({
      text: typeof turn === "string" ? turn : "",
      logprobs: null,
      finishReason: "stop",
      model: "stub",
      toolCalls:
        typeof turn === "string"
          ? []
          : [
              {
                id: "call",
                type: "function",
                function: {
                  name: turn.name,
                  arguments: JSON.stringify(turn.args),
                },
              },
            ],
    });
  };
  const runner = createAgentRunner({
    storage,
    bindings,
    complete,
    now,
    ...(prose ? { prose } : {}),
  });
  (
    await runner.start({ id: "s", role: "plan", scope: { kind: "world" } })
  )._unsafeUnwrap();
  let runs = 0;
  return {
    storage,
    results,
    requests,
    now,
    async scene(id: string, content: JsonValue) {
      (
        await addSceneWithDocument(storage, {
          id,
          title: id,
          content,
          updatedAt: now(),
        })
      )._unsafeUnwrap();
      return id;
    },
    /** One message of the writer's; the change it made, and each answer. */
    async say(message: string, ...turns: Turn[]) {
      script = turns;
      const from = results.length;
      const outcome = (
        await runner.send("s", message, {
          onEvent: (event) => {
            if (event.kind === "call") results.push(event.call.result);
          },
        })
      )._unsafeUnwrap();
      expect(script).toEqual([]);
      expect(outcome.status).toBe("done");
      runs += 1;
      return { change: `agent-run:s/${runs}`, results: results.slice(from) };
    },
    async content(id: string) {
      return (await storage.documents.load(id))._unsafeUnwrap().content;
    },
    async save(id: string, content: JsonValue) {
      const document = (await storage.documents.load(id))._unsafeUnwrap();
      (
        await recordedAs(storage, { who: "writer" }).documents.save({
          ...document,
          content,
          updatedAt: now(),
        })
      )._unsafeUnwrap();
    },
  };
}

const code = (result: StoryToolResult | undefined) =>
  result && !result.ok && "code" in result.error ? result.error.code : null;

describe.each(["memory", "indexeddb"] as const)("over %s", (kind) => {
  test("one request changes three scenes, and one undo takes back all but the writer's edit", async () => {
    const w = await world(await open(kind));
    for (const id of ["one", "two", "three"])
      await w.scene(id, [
        p(`${id}-a`, "It rained."),
        p(`${id}-b`, "They waited."),
      ]);
    const ask = "Make the rain snow in all three scenes.";
    const { change, results } = await w.say(
      ask,
      ...["one", "two", "three"].flatMap((id): Turn[] => [
        read(`scene:${id}`),
        edit(`scene:${id}`, ask, {
          replace: [{ block: `${id}-a`, text: "It snowed." }],
          insert: [{ after: `${id}-b`, text: "The drifts grew." }],
        }),
      ]),
      "Done.",
    );
    expect(results.every(({ ok }) => ok)).toBe(true);
    const after = ["It snowed.", "They waited.", "The drifts grew."];
    for (const id of ["one", "two", "three"])
      expect(texts(await w.content(id))).toEqual(after);
    const changes = (
      await w.storage.history.changes({ document: "two" })
    )._unsafeUnwrap().changes;
    expect(changes[0]).toMatchObject({ id: change, who: "agent" });

    const two = (await w.content("two")) as JsonValue[];
    await w.save("two", [p("two-a", "It snowed all night."), ...two.slice(1)]);
    const undone = (await undoChange(w.storage, change))._unsafeUnwrap();
    expect(undone.outcome).toBe("undone");
    expect(texts(await w.content("one"))).toEqual([
      "It rained.",
      "They waited.",
    ]);
    expect(texts(await w.content("three"))).toEqual([
      "It rained.",
      "They waited.",
    ]);
    expect(texts(await w.content("two"))).toEqual([
      "It snowed all night.",
      "They waited.",
    ]);
    expect(undone.stayed.map(({ key, part }) => [key, part])).toEqual([
      ["two", "block:two-a"],
    ]);
  });

  test("a mark is on what an agent last wrote, until it is edited or dismissed", async () => {
    const w = await world(await open(kind));
    await w.scene("one", [p("a", "Old."), p("b", "Same."), p("c", "Old too.")]);
    const { change } = await w.say(
      "Freshen it",
      read("scene:one"),
      edit("scene:one", "Freshen it", {
        replace: [
          { block: "a", text: "New." },
          { block: "c", text: "New too." },
        ],
      }),
      "Done.",
    );
    const marks = async () => {
      const writes = await agentWrites(w.storage.history, "one");
      if ("kind" in writes) throw new Error(writes.kind);
      return marksOn(
        (await w.content("one")) as unknown[],
        writes,
        (await dismissedMarks(w.storage, "one"))._unsafeUnwrap(),
      ).map(({ block }) => block);
    };
    expect(await marks()).toEqual(["a", "c"]);
    const edited = (await w.content("one")) as JsonValue[];
    await w.save("one", [p("a", "Newer."), ...edited.slice(1)]);
    expect(await marks()).toEqual(["c"]);
    await w.save("one", edited);
    expect(await marks()).toEqual(["a", "c"]);
    (
      await dismissMarks(w.storage, "one", [{ block: "a", change }], 5000)
    )._unsafeUnwrap();
    expect(await marks()).toEqual(["c"]);
    (await undoChange(w.storage, change))._unsafeUnwrap();
    expect(await marks()).toEqual([]);

    // A dismissal is of that change. A later one marks the paragraph again.
    await w.say(
      "Again",
      read("scene:one"),
      edit("scene:one", "again", {
        replace: [{ block: "a", text: "Newest." }],
      }),
      "Done.",
    );
    expect(await marks()).toEqual(["a"]);
  });

  test("an edit that can't be saved leaves nothing of itself", async () => {
    const storage = await open(kind);
    let full = false;
    const w = await world({
      ...storage,
      batch: (writes, origin) =>
        full && writes.some((write) => write.kind === "saveDocument")
          ? errAsync({
              kind: "failure",
              operation: "save",
              message: "disk full",
              cause: null,
            })
          : storage.batch(writes, origin),
    });
    await w.scene("one", [p("a", "Old.")]);
    full = true;
    const failing = w.say(
      "Freshen it",
      read("scene:one"),
      edit("scene:one", "Freshen it", {
        replace: [{ block: "a", text: "New." }],
      }),
    );
    expect(await failing.catch(() => "failed")).toBe("failed");
    expect(texts(await w.content("one"))).toEqual(["Old."]);
    const log = (await loadSessionLog(storage, "s"))._unsafeUnwrap();
    expect(log.steps.at(-1)?.calls).toEqual([]);
  });
});

describe("what may be read and edited", () => {
  test("an article that has prose, by its record", async () => {
    const w = await world(await open("memory"));
    for (const [id, name] of [
      ["mara", "Mara"],
      ["ivo", "Ivo"],
    ] as const)
      (
        await executeStoryCommand(w.storage, {
          type: "addActor",
          id,
          name,
          kind: "person",
          notes: "",
        })
      )._unsafeUnwrap();
    (
      await addArticleDocument(
        w.storage,
        { kind: "actor", id: "mara" },
        {
          id: "m",
          title: "Mara",
          content: [
            p("m-a", "She keeps the light. [[ask Jo]]"),
            p("m-n", "[[only a note]]"),
          ],
          updatedAt: 1,
        },
      )
    )._unsafeUnwrap();
    const { results } = await w.say(
      "Say she kept it",
      read("actor:mara"),
      edit("actor:mara", "say she kept it", {
        replace: [{ block: "m-a", text: "She kept the light." }],
      }),
      read("actor:ivo"),
      read("fact:none"),
      "Done.",
    );
    expect(results[0]).toMatchObject({
      ok: true,
      lines: ["[m-a] She keeps the light."],
    });
    expect(texts(await w.content("m"))).toEqual([
      "She kept the light. [[ask Jo]]",
      "[[only a note]]",
    ]);
    expect(code(results[2])).toBe("no_prose");
    expect(code(results[3])).toBe("no_prose");
    // No request carried a note of the writer's.
    expect(JSON.stringify(w.requests)).not.toContain("ask Jo");
    expect(JSON.stringify(w.requests)).not.toContain("only a note");
  });

  test("not what is in Trash, nor the Scratchpad", async () => {
    const w = await world(await open("memory"));
    await w.scene("gone", [p("a", "Secret words.")]);
    (
      await executeStoryCommand(w.storage, { type: "removeScene", id: "gone" })
    )._unsafeUnwrap();
    await w.scene("pad", [p("b", "Hidden words.")]);
    const document = (await w.storage.documents.load("pad"))._unsafeUnwrap();
    (
      await w.storage.documents.save({
        ...document,
        purpose: "world-scratchpad",
      } as typeof document)
    )._unsafeUnwrap();
    const { results } = await w.say(
      "Change it",
      read("scene:gone"),
      edit("scene:gone", "Change it", { delete: ["a"] }),
      read("scene:pad"),
      edit("scene:pad", "Change it", { delete: ["b"] }),
      "I can't.",
    );
    expect(results.map(code)).toEqual(Array(4).fill("no_prose"));
    expect(JSON.stringify(results)).not.toContain("words.");
    expect(texts(await w.content("gone"))).toEqual(["Secret words."]);
    expect(texts(await w.content("pad"))).toEqual(["Hidden words."]);
  });

  test("only at the writer's asking: questions and plans leave prose alone", async () => {
    const w = await world(await open("memory"));
    await w.scene("one", [p("a", "It rained.")]);
    await w.say("Make it snow", "It could.");
    const question = await w.say(
      "Is the rain too much in the first scene?",
      read("scene:one"),
      "It carries the mood. I'd keep it.",
    );
    expect(question.results.every(({ ok }) => ok)).toBe(true);
    const plan = await w.say(
      "Plan a second storm for later.",
      read("scene:one"),
      // An overeager model, on words the writer didn't write now.
      edit("scene:one", "Make it snow", {
        replace: [{ block: "a", text: "It snowed." }],
      }),
      edit("scene:one", "", { delete: ["a"] }),
      "Here is a plan.",
    );
    expect(plan.results.slice(1).map(code)).toEqual(["not_asked", "not_asked"]);
    expect(texts(await w.content("one"))).toEqual(["It rained."]);
    // The rule the model is given says so as well.
    const sent = JSON.stringify(w.requests.at(-1));
    expect(sent).toContain("Leave it alone unless their latest message asks");
    expect(sent).toContain("never for a question");
  });

  test("a session with queries only reads and can't edit", async () => {
    const storage = await open("memory");
    const w = await world(storage);
    await w.scene("one", [p("a", "It rained.")]);
    const names: string[][] = [];
    const runner = createAgentRunner({
      storage,
      bindings: { ...bindings, plan: { profile, tools: "queries" } },
      complete: (_, request) => {
        names.push(
          (request.body.tools as { function: { name: string } }[]).map(
            (tool) => tool.function.name,
          ),
        );
        return okAsync({
          text: "Hello",
          logprobs: null,
          finishReason: "stop",
          model: null,
          toolCalls: [],
        });
      },
    });
    (
      await runner.start({ id: "q", role: "plan", scope: { kind: "world" } })
    )._unsafeUnwrap();
    (await runner.send("q", "Hi"))._unsafeUnwrap();
    expect(names[0]).toContain("readProse");
    expect(names[0]).not.toContain("editProse");
  });
});

describe("text that changed since it was read", () => {
  const start = async () => {
    const w = await world(await open("memory"));
    await w.scene("one", [p("a", "A."), p("b", "B."), p("c", "C.")]);
    return w;
  };

  test("isn't edited until it is read again", async () => {
    const w = await start();
    const { results } = await w.say(
      "Rewrite B",
      edit("scene:one", "Rewrite B", { delete: ["b"] }),
      read("scene:one"),
      "Shall I?",
    );
    expect(code(results[0])).toBe("not_read");
    await w.save("one", [
      p("a", "A."),
      p("b", "The writer's B."),
      p("c", "C."),
    ]);
    const again = await w.say(
      "Rewrite B",
      edit("scene:one", "Rewrite B", {
        replace: [
          { block: "a", text: "New A." },
          { block: "b", text: "New B." },
        ],
      }),
      read("scene:one"),
      edit("scene:one", "Rewrite B", {
        replace: [{ block: "b", text: "New B." }],
      }),
      "Done.",
    );
    expect(again.results.map(code)).toEqual(["changed", null, null]);
    // All or nothing: A was as read, and still wasn't touched.
    expect(texts(await w.content("one"))).toEqual(["A.", "New B.", "C."]);
  });

  test("its own edits count as read, the writer's meanwhile don't", async () => {
    const w = await start();
    await w.say("Look", read("scene:one"), "Read.");
    await w.save("one", [
      p("a", "A."),
      p("x", "Mine."),
      p("b", "B."),
      p("c", "Changed."),
    ]);
    const { results } = await w.say(
      "Rewrite it all",
      edit("scene:one", "Rewrite it all", {
        replace: [{ block: "b", text: "B2." }],
      }),
      edit("scene:one", "Rewrite it all", {
        replace: [{ block: "b", text: "B3." }],
      }),
      edit("scene:one", "Rewrite it all", {
        replace: [{ block: "c", text: "C2." }],
      }),
      edit("scene:one", "Rewrite it all", { delete: ["x"] }),
      // Something new stands where this would go.
      edit("scene:one", "Rewrite it all", {
        insert: [{ after: "a", text: "In." }],
      }),
      "Some changed.",
    );
    expect(results.map(code)).toEqual([
      null,
      null,
      "changed",
      "changed",
      "changed",
    ]);
    expect(texts(await w.content("one"))).toEqual([
      "A.",
      "Mine.",
      "B3.",
      "Changed.",
    ]);
  });
});

test("a run replays on a copy of the world, new block IDs and all", async () => {
  const storage = await open("memory");
  const w = await world(storage);
  await w.scene("one", [p("a", "A.")]);
  const before = (await storage.dump())._unsafeUnwrap();
  const ask = "Add a line";
  await w.say(
    ask,
    read("scene:one"),
    edit("scene:one", ask, { insert: [{ after: "a", text: "B.\nC." }] }),
    "Done.",
  );
  const { steps } = (await loadSessionLog(storage, "s"))._unsafeUnwrap();
  const copy = await open("memory");
  (await copy.restore(before))._unsafeUnwrap();
  let clock = 5000;
  const replayed = createAgentRunner({
    storage: copy,
    bindings,
    now: () => ++clock,
    complete: replayModel(steps),
  });
  const outcome = (await replayed.send("s", ask))._unsafeUnwrap();
  expect(outcome.status).toBe("done");
  expect((await copy.documents.load("one"))._unsafeUnwrap().content).toEqual(
    await w.content("one"),
  );
});

test("a commit whose answer was lost is not made, or refused, twice", async () => {
  const storage = await open("memory");
  let lose = false;
  const flaky: StorageAdapter = {
    ...storage,
    guardedWrite: (attempt) =>
      attempt(flaky).andThen((first) => {
        if (!lose) return okAsync(first);
        lose = false;
        return attempt(flaky);
      }),
  };
  const w = await world(flaky);
  await w.scene("one", [p("a", "A.")]);
  await w.say("Look", read("scene:one"), "Read.");
  lose = true;
  const { results } = await w.say(
    "Add a line",
    edit("scene:one", "Add a line", { insert: [{ after: "a", text: "B." }] }),
    "Done.",
  );
  expect(results.map(code)).toEqual([null]);
  expect(lose).toBe(false);
  expect(texts(await w.content("one"))).toEqual(["A.", "B."]);
});

test("beats, alternatives, citations and passages stay on the text that stays", async () => {
  const w = await world(await open("memory"));
  await w.scene("one", [
    p("a", "Alpha."),
    p("b", "Beta one two."),
    p("c", "Gamma."),
    p("d", "Delta."),
  ]);
  const version = (id: string, isOriginal: boolean, body: object) => ({
    id,
    label: id,
    isOriginal,
    source: { kind: "writer" },
    createdAt: 1,
    updatedAt: 1,
    ...body,
  });
  const beat = (id: string) => ({
    id,
    name: id,
    summary: "",
    purpose: "",
    learns: "",
    holdsBack: "",
    createdAt: 1,
    updatedAt: 1,
  });
  const annotations = [
    {
      id: beatsAnnotationId("one"),
      kind: "passage_beats",
      data: {
        version: 1,
        beats: [beat("x"), beat("y")],
        anchors: { a: "x", b: "x", c: "y", d: "y" },
      },
    },
    {
      id: branchesAnnotationId("one"),
      kind: "passage_branches",
      data: {
        version: 1,
        branches: [
          {
            id: "cd",
            kind: "blocks",
            scope: { kind: "blocks", blockIds: ["c", "d"] },
            originalVersionId: "o",
            activeVersionId: "o",
            createdAt: 1,
            updatedAt: 1,
            versions: [
              version("o", true, {
                blocks: [p("c", "Gamma."), p("d", "Delta.")],
              }),
              version("other", false, { blocks: [p("z", "An unseen draft.")] }),
            ],
          },
          {
            id: "in",
            kind: "inline",
            scope: {
              kind: "inline",
              blockId: "b",
              prefix: "Beta one ",
              suffix: ".",
              startOffset: 9,
              endOffset: 12,
            },
            originalVersionId: "i",
            activeVersionId: "j",
            createdAt: 1,
            updatedAt: 1,
            versions: [
              version("i", true, { inlines: [{ text: "too" }] }),
              version("j", false, { inlines: [{ text: "two" }] }),
            ],
          },
        ],
      },
    },
    {
      id: "cite",
      kind: CITATION_KIND,
      data: { passage: { blockId: "a", quote: "Alpha" } },
    },
  ];
  for (const record of annotations)
    (
      await w.storage.annotations.save({
        ...record,
        documentId: "one",
        updatedAt: 1,
      } as never)
    )._unsafeUnwrap();
  const { change, results } = await w.say(
    "Rework it",
    read("scene:one"),
    edit("scene:one", "Rework it", {
      replace: [{ block: "b", text: "Beta, one two." }],
      insert: [{ after: "c", text: "New." }],
      delete: ["d"],
    }),
    "Done.",
  );
  expect(results.map(code)).toEqual([null, null]);
  expect(JSON.stringify(w.requests)).not.toContain("unseen draft");
  const content = await w.content("one");
  expect(texts(content)).toEqual([
    "Alpha.",
    "Beta, one two.",
    "Gamma.",
    "New.",
  ]);
  const added = (content as { id: string }[])[3]?.id as string;

  const beats = async () =>
    parseBeatsRecord(
      (
        await w.storage.annotations.load(beatsAnnotationId("one"))
      )._unsafeUnwrap(),
    )._unsafeUnwrap();
  const branches = async () =>
    parseBranchesRecord(
      (
        await w.storage.annotations.load(branchesAnnotationId("one"))
      )._unsafeUnwrap(),
    )._unsafeUnwrap().branches;
  expect((await beats()).anchors[added]).toBe("y");
  const [blocks, inline] = await branches();
  expect(blocks?.scope).toMatchObject({ blockIds: ["c", added] });
  // The Original is kept as it was; the edit is a reading of its own.
  expect(blocks?.versions.map(({ isOriginal }) => isOriginal)).toEqual([
    true,
    false,
    false,
  ]);
  const active = blocks?.versions.find(
    ({ id }) => id === blocks.activeVersionId,
  );
  expect(active && "blocks" in active ? texts(active.blocks) : null).toEqual([
    "Gamma.",
    "New.",
  ]);
  expect(inline?.scope).toMatchObject({ startOffset: 10, endOffset: 13 });
  expect(inline?.activeVersionId).toBe("j");
  expect(
    passageSpans(contentBlocks(content), { blockId: "a", quote: "Alpha" }),
  ).toEqual([{ blockId: "a", start: 0, end: 5 }]);

  (await undoChange(w.storage, change))._unsafeUnwrap();
  expect(texts(await w.content("one"))).toEqual([
    "Alpha.",
    "Beta one two.",
    "Gamma.",
    "Delta.",
  ]);
  const [back, words] = await branches();
  expect(back?.scope).toMatchObject({ blockIds: ["c", "d"] });
  expect(back?.activeVersionId).toBe("o");
  expect(words?.scope).toMatchObject({ startOffset: 9, endOffset: 12 });
  expect((await beats()).anchors).toMatchObject({
    a: "x",
    b: "x",
    c: "y",
    d: "y",
  });
});

describe("under an open editor", () => {
  async function opened(...content: ReturnType<typeof p>[]) {
    const memory = await open("memory");
    const connection = createStorageConnection(memory, () => okAsync(memory));
    const storage = createConnectedStorage(connection, false);
    const data = new Map<string, string>();
    const workspace = createWorkspace({
      worldId: "w",
      connection,
      tabStore: {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => void data.set(key, value),
      },
      readOnly: false,
      saveDelayMs: 60_000,
    });
    const w = await world(storage, {
      live: (id) => workspace.session(id)?.editor.children,
      write: (request) => workspace.writeOutside(request),
    });
    await w.scene("one", content);
    const session = (
      await workspace.commands.openDocument("one")
    )._unsafeUnwrap();
    return { ...w, workspace, session };
  }
  const type = (session: DocumentSession, block: number, text: string) => {
    const at = session.editor.api.end([block]);
    if (!at) throw new Error("no such block");
    session.editor.tf.select(at);
    session.editor.tf.insertText(text);
  };
  const shown = (session: DocumentSession) => texts(session.editor.children);

  test("reads typing that isn't saved, and edits around it in place", async () => {
    const w = await opened(p("a", "Rain."), p("b", "Mine"));
    type(w.session, 1, " so far");
    const { editor } = w.session;
    const { change, results } = await w.say(
      "Make it snow",
      read("scene:one"),
      () => {
        // Typed between the read and the edit, in another paragraph.
        editor.tf.insertText(", and on");
        return edit("scene:one", "make it snow", {
          replace: [{ block: "a", text: "Snow." }],
        });
      },
      "Done.",
    );
    expect(results[0]).toMatchObject({
      lines: ["[a] Rain.", "[b] Mine so far"],
    });
    expect(w.session.editor).toBe(editor);
    expect(shown(w.session)).toEqual(["Snow.", "Mine so far, and on"]);
    expect(editor.selection?.focus).toEqual({ path: [1, 0], offset: 19 });
    editor.tf.insertText("!");
    await w.session.flush();
    expect(texts(await w.content("one"))).toEqual([
      "Snow.",
      "Mine so far, and on!",
    ]);
    (await undoInWorkspace(w.workspace, w.storage, change))._unsafeUnwrap();
    expect(shown(w.session)).toEqual(["Rain.", "Mine so far, and on!"]);
  });

  test("refuses a paragraph with unsaved typing it hasn't read", async () => {
    const w = await opened(p("a", "Rain."), p("b", "B."));
    const { results } = await w.say(
      "Make it snow",
      read("scene:one"),
      () => {
        type(w.session, 0, " Hard.");
        return edit("scene:one", "Make it snow", {
          replace: [{ block: "a", text: "Snow." }],
        });
      },
      read("scene:one"),
      edit("scene:one", "Make it snow", {
        replace: [{ block: "a", text: "Snow. Hard." }],
      }),
      "Done.",
    );
    expect(results.map(code)).toEqual([null, "changed", null, null]);
    expect(shown(w.session)).toEqual(["Snow. Hard.", "B."]);
  });

  test("refuses while text is being generated there, and leaves it running", async () => {
    const w = await opened(p("a", "Rain."), p("b", "B."));
    const { editor } = w.session;
    const ended = w.session.generating({
      segmentId: "s",
      replaces: null,
      origin: { who: "generation" },
    });
    const started = startGeneration(editor, "s", { kind: "insert", index: 2 });
    started?.generation.render(parseGeneratedText("It was"), 0);
    const { results } = await w.say(
      "Make it snow",
      read("scene:one"),
      edit("scene:one", "Make it snow", {
        replace: [{ block: "a", text: "Snow." }],
      }),
      "Later.",
    );
    expect(code(results[1])).toBe("busy");
    started?.generation.render(parseGeneratedText("It was cold."), 0);
    started?.generation.finish();
    ended();
    expect(shown(w.session)).toEqual(["Rain.", "B.", "It was cold."]);
  });
});
