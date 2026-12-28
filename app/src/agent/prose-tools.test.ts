/**
 * Reading and editing prose from a session (docs/rebuild/story-agent.md,
 * "Editing prose"), with a scripted model, over stored and open documents.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { errAsync, okAsync, ResultAsync } from "neverthrow";
import { getPassagesController } from "~/app/passages-controller";
import {
  beatsAnnotationId,
  branchesAnnotationId,
  editBeats,
  parseBeatsRecord,
  parseBranchesRecord,
} from "~/app/passages-model";
import { CITATION_KIND } from "~/app/sources-model";
import { editBlocks } from "~/content/block-edits";
import { parseGeneratedText } from "~/content/generated-text";
import type { ContentDocument } from "~/content/schema";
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
  loadStory,
  registerTrashGuard,
} from "~/story/store";
import type { StoryToolResult } from "~/story/tools";
import { contentBlocks, passageSpans } from "~/talk/passage";
import {
  agentWrites,
  dismissedMarks,
  dismissMarks,
  marksOn,
} from "~/undo/agent-marks";
import { missingIn } from "~/undo/passages";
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
import { scriptInPlace } from "./script-in-place";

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

const read = (of: string): Call => ({ name: "read", args: { refs: [of] } });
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
  args: { ref: of, request, ...edits },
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
    scripts: scriptInPlace,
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

/** The paragraphs a `read` gave, without the record they are under. */
const proseLines = (result: StoryToolResult | undefined) => {
  if (!result?.ok) throw new Error("the read was refused");
  const from = result.lines.indexOf("prose, each paragraph after its ID:");
  return from === -1 ? [] : result.lines.slice(from + 1);
};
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
      const writes = await agentWrites(w.storage, "one");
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
    expect(proseLines(results[0])).toEqual(["[m-a] She keeps the light."]);
    expect(texts(await w.content("m"))).toEqual([
      "She kept the light. [[ask Jo]]",
      "[[only a note]]",
    ]);
    // A record with no text is still read, and says so. One that isn't there
    // is refused.
    expect(results[2]).toMatchObject({ ok: true });
    expect(JSON.stringify(results[2])).toContain(
      "prose: actor:ivo has none yet.",
    );
    expect(results[3]).toMatchObject({
      ok: false,
      error: { issues: [{ path: "refs[0]" }] },
    });
    // No request carried a note of the writer's.
    expect(JSON.stringify(w.requests)).not.toContain("ask Jo");
    expect(JSON.stringify(w.requests)).not.toContain("only a note");
  });

  test("a new scene and its text in one turn, and one undo takes back both", async () => {
    const w = await world(await open("indexeddb"));
    await w.scene("one", [p("a", "Before.")]);
    const ask = "Write the scene where they meet";
    const scene = { ref: "scene:meet", title: "They meet", after: "scene:one" };
    const { change, results } = await w.say(
      `${ask}, on the pier.`,
      { name: "write", args: { scenes: [scene] } },
      edit("scene:meet", ask, { insert: [{ after: "a", text: "No." }] }),
      edit("scene:meet", "a question", {
        insert: [{ after: null, text: "No." }],
      }),
      edit("scene:meet", ask, {
        insert: [{ after: null, text: "The pier was *wet*.\n\nShe waited." }],
      }),
      read("scene:meet"),
      (last) =>
        edit("scene:meet", ask, {
          replace: [
            {
              block: /\[(\w+)\] She/.exec(JSON.stringify(last))?.[1] ?? "",
              text: "He waited.",
            },
          ],
        }),
      "Done.",
    );
    expect(results.map(code)).toEqual([
      null,
      "no_prose",
      "not_asked",
      null,
      null,
      null,
    ]);
    const made = (await loadStory(w.storage))
      ._unsafeUnwrap()
      .scenes.find(({ id }) => id === "meet");
    const id = made?.documentId ?? "";
    expect(texts(await w.content(id))).toEqual([
      "The pier was wet.",
      "He waited.",
    ]);
    expect((await w.storage.documents.load(id))._unsafeUnwrap().title).toBe(
      "They meet",
    );

    (await undoChange(w.storage, change))._unsafeUnwrap();
    const after = (await loadStory(w.storage))._unsafeUnwrap();
    expect(after.scenes.map((s) => s.id)).toEqual(["one"]);
    expect((await w.storage.documents.load(id)).isErr()).toBe(true);
    expect(texts(await w.content("one"))).toEqual(["Before."]);
  });

  test("the text of a scene opened but never written, in place of its empty line", async () => {
    const w = await world(await open("indexeddb"));
    await w.scene("one", [p("blank", "")]);
    await w.say(
      "Write it",
      read("scene:one"),
      edit("scene:one", "Write it", {
        insert: [{ after: null, text: "First.\nSecond." }],
      }),
      "Done.",
    );
    expect(texts(await w.content("one"))).toEqual(["First.", "Second."]);
  });

  test("an article that has none, started", async () => {
    const w = await world(await open("indexeddb"));
    (
      await executeStoryCommand(w.storage, {
        type: "addActor",
        id: "ivo",
        name: "Ivo",
        kind: "person",
        notes: "",
      })
    )._unsafeUnwrap();
    await w.say(
      "Write Ivo's article",
      edit("actor:ivo", "Write Ivo's article", {
        insert: [{ after: null, text: "Ivo rows." }],
      }),
      "Done.",
    );
    const { actors } = (await loadStory(w.storage))._unsafeUnwrap();
    expect(texts(await w.content(actors[0]?.documentId ?? ""))).toEqual([
      "Ivo rows.",
    ]);
  });

  test("an article whose text is its notes: they stay in it, and one undo brings them back", async () => {
    const w = await world(await open("indexeddb"));
    (
      await executeStoryCommand(w.storage, {
        type: "addActor",
        id: "ivo",
        name: "Ivo",
        kind: "person",
        notes: "Ivo rows.\nHe is tired.",
      })
    )._unsafeUnwrap();
    const ask = "Write how he came here";
    const { change, results } = await w.say(
      ask,
      read("actor:ivo"),
      edit("actor:ivo", ask, {
        insert: [{ after: null, text: "He came in spring." }],
      }),
      "Done.",
    );
    expect(JSON.stringify(results[0])).toContain("Its notes stand in for it.");
    expect(JSON.stringify(results[1])).toContain(
      "Its notes are the paragraphs",
    );
    const ivo = async () =>
      (await loadStory(w.storage))._unsafeUnwrap().actors[0];
    const id = "doc:article:actor:ivo";
    expect(await ivo()).toMatchObject({ documentId: id, notes: "" });
    expect(texts(await w.content(id))).toEqual([
      "He came in spring.",
      "Ivo rows.",
      "He is tired.",
    ]);
    (await undoChange(w.storage, change))._unsafeUnwrap();
    expect((await ivo())?.notes).toBe("Ivo rows.\nHe is tired.");
    expect((await ivo())?.documentId).toBeUndefined();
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
    expect([results[1], results[3]].map(code)).toEqual([
      "no_prose",
      "no_prose",
    ]);
    expect(results[0]).toMatchObject({ ok: false });
    expect(proseLines(results[2])).toEqual([]);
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
    expect(sent).toContain(
      "Only change prose when the latest writer message asks for text itself.",
    );
    expect(sent).toContain(
      "Questions, planning and bible edits leave prose alone.",
    );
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
    expect(names[0]).toEqual(["search", "read", "check", "simulate"]);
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
    scripts: scriptInPlace,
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

test("editing the text of a scene whose beats are records keeps both", async () => {
  const w = await world(await open("memory"));
  await w.scene("one", [p("a", "Alpha."), p("b", "Beta."), p("c", "Gamma.")]);
  for (const id of ["x", "y"])
    (
      await executeStoryCommand(w.storage, {
        type: "addBeat",
        sceneId: "one",
        id,
        name: id,
        summary: "",
        purpose: "",
      })
    )._unsafeUnwrap();
  const anchors = { a: "x", b: "y", c: "y" };
  (
    await w.storage.annotations.save({
      id: beatsAnnotationId("one"),
      documentId: "one",
      kind: "passage_beats",
      data: { version: 1, beats: [], anchors },
      updatedAt: 1,
    })
  )._unsafeUnwrap();
  const story = async () => {
    const { beats, scenes } = (await loadStory(w.storage))._unsafeUnwrap();
    return { beats, order: scenes.map((scene) => scene.beats) };
  };
  const kept = async () =>
    parseBeatsRecord(
      (
        await w.storage.annotations.load(beatsAnnotationId("one"))
      )._unsafeUnwrap(),
    )._unsafeUnwrap();
  const before = await story();
  expect(before.order).toEqual([["x", "y"]]);
  const { change, results } = await w.say(
    "Rework it",
    read("scene:one"),
    edit("scene:one", "Rework it", {
      replace: [{ block: "a", text: "Alpha, again." }],
      insert: [{ after: "b", text: "New." }],
      delete: ["c"],
    }),
    "Done.",
  );
  expect(results.map(code)).toEqual([null, null]);
  const added = ((await w.content("one")) as { id: string }[])[2]?.id as string;
  expect(await kept()).toMatchObject({
    beats: [],
    anchors: { a: "x", b: "y", [added]: "y" },
  });
  expect(await story()).toEqual(before);
  (await undoChange(w.storage, change))._unsafeUnwrap();
  expect((await kept()).anchors).toMatchObject(anchors);
  expect(await story()).toEqual(before);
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

/** A document whose paragraphs c and d have two versions, all on beats. */
async function withPassage() {
  const w = await world(await open("memory"));
  await w.scene("one", [
    p("a", "Alpha."),
    p("b", "Beta."),
    p("c", "Gamma."),
    p("d", "Delta."),
    p("e", "Epsilon."),
  ]);
  const at = { createdAt: 1, updatedAt: 1 };
  const versions = (key: "blocks" | "inlines", mine: unknown, other: unknown) =>
    [mine, other].map((body, i) => ({
      id: `v${i}`,
      label: `v${i}`,
      isOriginal: i === 0,
      source: { kind: "writer" },
      ...at,
      [key]: body,
    }));
  const branch = {
    originalVersionId: "v0",
    activeVersionId: "v0",
    ...at,
  };
  const blocks = (id: string, blockIds: string[]) => ({
    ...branch,
    id,
    kind: "blocks",
    scope: { kind: "blocks", blockIds },
    versions: versions(
      "blocks",
      blockIds.map((block) => p(block, block === "c" ? "Gamma." : "Delta.")),
      [p("z", "Unseen.")],
    ),
  });
  const save = async (id: string, kind: string, data: unknown) =>
    (
      await w.storage.annotations.save({
        id,
        documentId: "one",
        kind,
        data,
        updatedAt: 1,
      } as never)
    )._unsafeUnwrap();
  const beat = (id: string) => ({
    ...at,
    id,
    name: id,
    summary: "",
    purpose: "",
    learns: "",
    holdsBack: "",
  });
  await save(beatsAnnotationId("one"), "passage_beats", {
    version: 1,
    beats: [beat("x"), beat("y")],
    anchors: { a: "x", b: "x", c: "y", d: "y", e: "x" },
  });
  await save(branchesAnnotationId("one"), "passage_branches", {
    version: 1,
    branches: [
      blocks("cd", ["c", "d"]),
      // Its text went before the agent came.
      blocks("old", ["gone"]),
      {
        ...branch,
        id: "word",
        kind: "inline",
        scope: {
          kind: "inline",
          blockId: "b",
          prefix: "",
          suffix: ".",
          startOffset: 0,
          endOffset: 4,
        },
        versions: versions("inlines", [{ text: "Beta" }], [{ text: "Bee" }]),
      },
    ],
  });
  const parts = async () => {
    const load = async (id: string) =>
      (await w.storage.annotations.load(id))._unsafeUnwrap();
    return {
      content: await w.content("one"),
      beats: (await load(beatsAnnotationId("one"))).data,
      branches: (await load(branchesAnnotationId("one"))).data as unknown as {
        branches: { id: string; scope: { blockIds?: string[] } }[];
      },
    };
  };
  const change = (edits: Parameters<typeof edit>[2]) =>
    w.say(
      "Rework it",
      read("scene:one"),
      edit("scene:one", "Rework it", edits),
      "Done.",
    );
  return { ...w, parts, edit: change };
}

describe("a passage with versions", () => {
  test("closes when its text is deleted, and undo and redo carry it whole", async () => {
    const w = await withPassage();
    const before = await w.parts();
    const { change, results } = await w.edit({ delete: ["b", "c", "d"] });
    expect(results.map(code)).toEqual([null, null]);
    expect(JSON.stringify(results[1])).toContain(
      "other versions of 2 passages you deleted",
    );
    const after = await w.parts();
    expect(texts(after.content)).toEqual(["Alpha.", "Epsilon."]);
    // The one that had lost its text already isn't this edit's to close.
    expect(after.branches.branches.map(({ id }) => id)).toEqual(["old"]);

    (await undoChange(w.storage, change))._unsafeUnwrap();
    expect(await w.parts()).toEqual(before);
    (await undoChange(w.storage, `undo/1/${change}`))._unsafeUnwrap();
    expect(await w.parts()).toEqual(after);
  });

  test("closes when the whole document goes", async () => {
    const w = await withPassage();
    const before = await w.parts();
    const { change } = await w.edit({ delete: ["a", "b", "c", "d", "e"] });
    expect((await w.parts()).branches.branches.map(({ id }) => id)).toEqual([
      "old",
    ]);
    (await undoChange(w.storage, change))._unsafeUnwrap();
    expect(await w.parts()).toEqual(before);
  });

  test("goes on when paragraphs are put in its text's place, on its beat", async () => {
    const w = await withPassage();
    const before = await w.parts();
    const { change, results } = await w.edit({
      insert: [{ after: "d", text: "New." }],
      delete: ["c", "d"],
    });
    expect(JSON.stringify(results[1])).not.toContain("other versions");
    const { content, branches, beats } = await w.parts();
    const id = (content as { id: string }[])[2]?.id as string;
    expect(texts(content)[2]).toBe("New.");
    expect(branches.branches[0]?.scope.blockIds).toEqual([id]);
    expect(beats).toMatchObject({ anchors: { [id]: "y" } });
    (await undoChange(w.storage, change))._unsafeUnwrap();
    expect(await w.parts()).toEqual(before);
  });

  test("names only text that is there after a replace or a part deleted", async () => {
    const w = await withPassage();
    const before = await w.parts();
    const { change } = await w.edit({
      replace: [{ block: "c", text: "Wholly other words." }],
      delete: ["d"],
    });
    const { branches } = await w.parts();
    expect(branches.branches.map(({ id }) => id)).toEqual([
      "cd",
      "old",
      "word",
    ]);
    expect(branches.branches[0]?.scope.blockIds).toEqual(["c"]);
    (await undoChange(w.storage, change))._unsafeUnwrap();
    expect(await w.parts()).toEqual(before);
  });
});

test("a new paragraph takes the beat of the text it is put after", async () => {
  const beats = {
    version: 1 as const,
    beats: [],
    anchors: { a: "x", seg: "y", c: "z" },
  };
  const text = (id: string) => ({
    type: "p" as const,
    id,
    children: [{ text: id }],
  });
  const before: ContentDocument = [
    text("a"),
    {
      type: "ai_segment",
      id: "seg",
      status: "ready",
      children: [text("s1"), text("s2")],
    },
    text("c"),
  ];
  let n = 0;
  const made = editBlocks(
    before,
    {
      replace: [],
      delete: [],
      insert: [null, "s1", "s2", "c"].map((after) => ({ after, text: "New." })),
    },
    () => `n${n++}`,
  )._unsafeUnwrap();
  const next = editBeats(beats, { ...made, before, after: made.document });
  // The one inside the segment is on the segment's beat, and needs none.
  expect(next?.anchors).toEqual({
    ...beats.anchors,
    ...Object.fromEntries(
      made.inserted.flatMap(({ id, after }) =>
        after === "s1"
          ? []
          : [[id, after === null ? "x" : after === "s2" ? "y" : "z"]],
      ),
    ),
  });
});

test("a script makes a scene and starts its text, and one Undo takes back both", async () => {
  const w = await world(await open("memory"));
  await w.scene("one", [p("a", "Rain.")]);
  const { change } = await w.say(
    "Write the scene after it",
    {
      name: "run",
      args: {
        code: `
          await write({ scenes: [{ ref: "scene:two", title: "Two", after: "scene:one" }] });
          await editProse({ ref: "scene:two", request: "Write the scene", insert: [{ after: null, text: "Snow." }] });`,
      },
    },
    "Done.",
  );
  const story = async () => (await loadStory(w.storage))._unsafeUnwrap();
  const id = (await story()).scenes.find((s) => s.id === "two")?.documentId;
  expect(texts(await w.content(id ?? ""))).toEqual(["Snow."]);
  (await undoChange(w.storage, change))._unsafeUnwrap();
  expect((await story()).scenes.map((scene) => scene.id)).toEqual(["one"]);
  expect((await w.storage.documents.load(id ?? "")).isErr()).toBe(true);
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
    expect(proseLines(results[0])).toEqual(["[a] Rain.", "[b] Mine so far"]);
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

  test.each([
    ["shown", true],
    ["kept aside", false],
  ])("a version the writer makes of its text, %s, holds after an undo", async (_, activate) => {
    const w = await opened(p("a", "Rain."), p("b", "Mine."));
    for (const id of ["two", "three"])
      await w.scene(id, [p(`${id}-a`, "Rain.")]);
    const ask = "Make it snow";
    const { change } = await w.say(
      ask,
      read("scene:one"),
      edit("scene:one", ask, {
        replace: [{ block: "a", text: "Snow." }],
        insert: [{ after: "a", text: "Drifts." }],
      }),
      ...["two", "three"].flatMap((id): Turn[] => [
        read(`scene:${id}`),
        edit(`scene:${id}`, ask, {
          replace: [{ block: `${id}-a`, text: "Snow." }],
        }),
      ]),
      "Done.",
    );
    const passages = getPassagesController(w.session);
    await passages.ready();
    const drifts = w.session.editor.children[1]?.id as string;
    for (const id of ["a", drifts])
      (
        await passages.branchBlocks([id], { text: "My own words.", activate })
      )._unsafeUnwrap();
    await w.session.flush();
    const undone = (
      await undoInWorkspace(w.workspace, w.storage, change)
    )._unsafeUnwrap();
    expect(undone.outcome).toBe("undone");
    for (const id of ["two", "three"])
      expect(texts(await w.content(id))).toEqual(["Rain."]);
    // The writer's words, and the text a version was made of, are still here.
    expect(shown(w.session)).toEqual(
      activate
        ? ["My own words.", "My own words.", "Mine."]
        : ["Rain.", "Drifts.", "Mine."],
    );
    expect(passages.state.get().branches).toHaveLength(2);
    const stored = (
      await w.storage.annotations.load(branchesAnnotationId("one"))
    )._unsafeUnwrap();
    const document = (await w.storage.documents.load("one"))._unsafeUnwrap();
    expect([...missingIn(stored, document)]).toEqual([]);
    // Each version can still be chosen.
    for (const branch of passages.state.get().branches)
      for (const version of [...branch.versions].reverse())
        if (version.id !== branch.activeVersionId)
          (
            await passages.switchAlternative(branch.id, version.id)
          )._unsafeUnwrap();
  });

  test("a script edits an open scene and removes another, as one change", async () => {
    const w = await opened(p("a", "Rain."), p("b", "Mine"));
    await w.scene("two", [p("two-a", "Gone.")]);
    // As the app's guard does (`app/trash.ts`): it waits for every editor to
    // save, so it must not be asked while the script's save holds them.
    registerTrashGuard(w.storage, () =>
      ResultAsync.fromSafePromise(
        w.workspace.flushAll().then(() => ({
          async afterCommit() {},
          async rollback() {},
        })),
      ),
    );
    type(w.session, 1, " so far");
    const { change, results } = await w.say(
      "Make it snow",
      {
        name: "run",
        args: {
          code: `
            const [{ prose }] = await read({ refs: ["scene:one"] });
            await editProse({ ref: "scene:one", request: "make it snow", replace: [{ block: prose[0].id, text: "Snow." }] });
            await write({ scenes: [{ ref: "scene:one", tags: ["snow"] }] });
            await remove({ refs: ["scene:two"] });
            return prose.map(({ text }) => text);`,
        },
      },
      "Done.",
    );
    expect(results[0]).toMatchObject({
      ok: true,
      write: { changed: ["scene:one"], removed: ["scene:two"] },
      prose: [{ of: "scene:one" }],
    });
    const story = async () => {
      const { scenes, trash } = (await loadStory(w.storage))._unsafeUnwrap();
      return [scenes[0]?.tags ?? [], (trash ?? []).map(({ id }) => id)];
    };
    expect(await story()).toEqual([["snow"], ["two"]]);
    expect(shown(w.session)).toEqual(["Snow.", "Mine so far"]);
    (await undoInWorkspace(w.workspace, w.storage, change))._unsafeUnwrap();
    expect(await story()).toEqual([[], []]);
    expect(shown(w.session)).toEqual(["Rain.", "Mine so far"]);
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
