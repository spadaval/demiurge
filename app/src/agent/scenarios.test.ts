/**
 * End-to-end sessions of the story agent runner against a stub
 * OpenAI-compatible server and the memory adapter: a multi-turn outline and
 * rework session with the story tools, its replay, and a prose turn on one
 * scene with its context packet.
 */

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { ResultAsync } from "neverthrow";
import { gatherWorldContext } from "../context/gather";
import type {
  BackendProfile,
  ChatMessage,
  JsonObject,
  ToolCallMessage,
} from "../llm/types";
import { createMemoryStorage } from "../storage/memory";
import type {
  StorageAdapter,
  StoredDocument,
  WorldRecords,
} from "../storage/types";
import documentsFile from "../story/fixtures/lighthouse.documents.json";
import { readerOrderQuery } from "../story/queries";
import { formatRef } from "../story/refs";
import { loadStory, saveStory } from "../story/store";
import { parseStory, type Story } from "../story/story";
import { createTimelineStore } from "../time/store";
import { emptyTimeline } from "../time/timeline";
import { createWorldStore, directRenameDocument } from "../world/store";
import { buildContextPacket, packetText } from "./context";
import type { ProfileBindings } from "./profiles";
import { defaultSystemPrompt } from "./prompt";
import { loadSessionLog } from "./records";
import { replayModel, sameRequest } from "./replay";
import { type AgentEvent, createAgentRunner } from "./runner";
import { reply, startStubLlm, streamed, toolCalls } from "./stub-llm";

const fixture: Story = parseStory(
  await Bun.file(
    new URL("../story/fixtures/lighthouse.story.json", import.meta.url),
  ).text(),
)._unsafeUnwrap();
const documents: StoredDocument[] = documentsFile;

async function value<T, E>(result: ResultAsync<T, E>): Promise<T> {
  return (await result)._unsafeUnwrap();
}

const stub = startStubLlm();
afterAll(() => stub.stop());

const planner: BackendProfile = {
  name: "planner",
  kind: "openrouter",
  baseUrl: stub.url,
  apiKey: "sk-secret-planner",
  model: "reasoner",
  sampler: { temperature: 0.3 },
};
const drafter: BackendProfile = {
  name: "drafter",
  kind: "llamacpp",
  baseUrl: stub.url,
  model: "prose-finetune",
  sampler: { temperature: 0.9 },
};
const bindings: ProfileBindings = {
  plan: { profile: planner },
  prose: { profile: drafter, sampler: { min_p: 0.05 }, stream: true },
};

let storage: StorageAdapter;
let initial: WorldRecords;
let clock: number;
const now = () => {
  clock += 1;
  return clock;
};

beforeEach(async () => {
  stub.reset();
  clock = 1000;
  storage = createMemoryStorage();
  await value(saveStory(storage, fixture, 1000));
  await value(
    storage.batch(
      documents.map((record) => ({ kind: "saveDocument" as const, record })),
    ),
  );
  initial = await value(storage.dump());
});

const messages = (body: JsonObject) => body.messages as ChatMessage[];
const lastOf = (body: JsonObject, role: ChatMessage["role"]) =>
  [...messages(body)].reverse().find((m) => m.role === role);
const userText = (body: JsonObject) => lastOf(body, "user")?.content ?? "";

describe("a multi-turn outline and rework session", () => {
  const OUTLINE =
    "Outline a scene after the confession where Mara relights the lamp.";
  const REWORK = "Make the storm a single night, and follow it through.";

  /** Scripts the model's side of both runs. */
  function scriptModel() {
    stub.script(
      // Run 1, step 1: a connected set, a query, and a call with a mistake.
      toolCalls(
        {
          name: "write",
          args: {
            scenes: [
              {
                ref: "scene:relight",
                title: "Relit",
                summary: "Mara climbs to the lamp.",
                depicts: ["event:relight"],
              },
            ],
            events: [
              {
                ref: "event:relight",
                label: "The relighting",
                summary: "Mara relights the lamp with the last barrel.",
              },
            ],
          },
        },
        { name: "read", args: { at: "scene:confession" } },
        {
          name: "write",
          args: { scenes: [{ ref: "scene:relight", viewpoint: "actor:mora" }] },
        },
      ),
      // Run 1, step 2: fixes the mistake.
      toolCalls({
        name: "write",
        args: { scenes: [{ ref: "scene:relight", viewpoint: "actor:mara" }] },
      }),
      // Run 1, step 3: done.
      reply("Added the relighting and its scene, after the confession."),
      // Run 2, step 4: the rework.
      toolCalls({
        name: "write",
        args: {
          events: [{ ref: "event:storm", summary: "One night of gale." }],
        },
      }),
      // Run 2, step 5: done.
      reply("The storm is one night now."),
    );
  }

  async function runSession(runner: ReturnType<typeof createAgentRunner>) {
    await value(
      runner.start({ id: "s1", role: "plan", scope: { kind: "world" } }),
    );
    const first = await value(runner.send("s1", OUTLINE));
    const second = await value(runner.send("s1", REWORK));
    return { first, second };
  }

  test("runs both runs, editing the bible through the tools", async () => {
    scriptModel();
    const runner = createAgentRunner({ storage, bindings, now });
    const { first, second } = await runSession(runner);
    expect(stub.pending()).toBe(0);
    expect(first.status).toBe("done");
    expect(first.steps.map((s) => s.index)).toEqual([1, 2, 3]);
    expect(second.status).toBe("done");
    expect(second.steps.map((s) => s.index)).toEqual([4, 5]);

    // The bible has the outline and the rework.
    const story = await value(loadStory(storage));
    expect(story.scenes.map((s) => s.id)).toEqual([
      "arrival",
      "storm-night",
      "confession",
      "relight",
    ]);
    expect(story.scenes.at(-1)).toMatchObject({
      depicts: ["relight"],
      viewpoint: "mara",
    });
    expect(story.timeline.events.find((e) => e.id === "storm")?.summary).toBe(
      "One night of gale.",
    );

    // The first request: the plan profile, the six tools, the default prompt,
    // and the writer's message under the world's context.
    const [request1, request2, request3, request4, request5] = stub.received;
    if (request1 === undefined || request5 === undefined) {
      throw new Error("expected five requests");
    }
    expect(request1).toMatchObject({
      model: "reasoner",
      temperature: 0.3,
      stream: false,
    });
    expect(
      (request1.tools as { function: { name: string } }[]).map(
        (t) => t.function.name,
      ),
    ).toEqual([
      "search",
      "read",
      "write",
      "editProse",
      "remove",
      "check",
      "simulate",
    ]);
    expect(messages(request1)[0]).toEqual({
      role: "system",
      content: defaultSystemPrompt("plan"),
    });
    const before = createMemoryStorage();
    await value(before.restore(initial));
    const context1 = packetText(
      await value(buildContextPacket(before, { kind: "world" })),
    );
    expect(first.session.runs[0]?.context).toEqual(
      await value(buildContextPacket(before, { kind: "world" })),
    );
    expect(userText(request1)).toBe(
      `${context1}\n\n# The writer says\n\n${OUTLINE}`,
    );
    expect(context1).toContain("## Scenes in telling order");
    expect(context1).not.toContain("relight");

    // Each later request carries the calls and their results.
    const calls = messages(request2 ?? {}).find(
      (m): m is ToolCallMessage => m.role === "assistant" && "tool_calls" in m,
    );
    expect(calls?.tool_calls.map((c) => c.function.name)).toEqual([
      "write",
      "read",
      "write",
    ]);
    const results = messages(request2 ?? {}).filter((m) => m.role === "tool");
    expect(results.map((m) => m.content)).toEqual([
      expect.stringMatching(/^Created event:relight, scene:relight\./),
      expect.stringContaining("Held back and not told yet:"),
      expect.stringMatching(/^Nothing was saved.*\n- scenes\[0\]\.viewpoint: /),
    ]);
    expect(messages(request3 ?? {})).toHaveLength(
      messages(request2 ?? {}).length + 2,
    );

    // The second run's context is assembled afresh and sees the outline.
    const run2 = userText(request4 ?? {});
    expect(run2).toContain('4. scene:relight ("Relit")');
    expect(run2.endsWith(`# The writer says\n\n${REWORK}`)).toBe(true);
    // The whole conversation so far goes with it.
    expect(
      messages(request4 ?? {}).slice(0, messages(request3 ?? {}).length + 1),
    ).toEqual([
      ...messages(request3 ?? {}),
      {
        role: "assistant",
        content: "Added the relighting and its scene, after the confession.",
      },
    ]);
    // The rework's result is the edit's whole report.
    expect(lastOf(request5 ?? {}, "tool")?.content).toStartWith(
      "Changed event:storm (summary).",
    );

    // No API key reaches a request body or the log.
    const log = await value(loadSessionLog(storage, "s1"));
    expect(JSON.stringify(log)).not.toContain("sk-secret");
    expect(JSON.stringify(stub.received)).not.toContain("sk-secret");
  });

  test("records every step: request, output, calls, results and edits", async () => {
    scriptModel();
    const runner = createAgentRunner({ storage, bindings, now });
    await runSession(runner);
    const { session, steps } = await value(loadSessionLog(storage, "s1"));

    expect(session).toMatchObject({
      role: "plan",
      scope: { kind: "world" },
      next: "user",
      stopped: null,
      steps: 5,
    });
    expect(session.runs.map((r) => [r.index, r.message])).toEqual([
      [1, OUTLINE],
      [2, REWORK],
    ]);
    expect(steps.map((s) => [s.index, s.run, s.calls.length])).toEqual([
      [1, 1, 3],
      [2, 1, 1],
      [3, 1, 0],
      [4, 2, 1],
      [5, 2, 0],
    ]);
    // Each step's request is the one the server got.
    for (const [i, step] of steps.entries()) {
      expect(step.request.body).toEqual(stub.received[i] ?? {});
      expect(step.request.profile).toBe("planner");
    }
    const [step1, , step3, step4] = steps;
    if (!step1?.response.ok || !step3?.response.ok) {
      throw new Error("expected the steps to have answers");
    }
    expect(step1.response.completion.toolCalls).toHaveLength(3);
    expect(step3.response.completion.text).toBe(
      "Added the relighting and its scene, after the confession.",
    );

    // The edits each call made, record by record.
    const [write, read, refused] = step1.calls;
    expect(write?.changes.map((c) => c.id).sort()).toEqual([
      "event/relight",
      "scene/relight",
      "sceneOrder",
    ]);
    expect(write?.changes.find(({ id }) => id === "event/relight")).toEqual({
      id: "event/relight",
      kind: "event",
      before: null,
      after: {
        id: "relight",
        label: "The relighting",
        summary: "Mara relights the lamp with the last barrel.",
      },
    });
    expect(read?.result).toMatchObject({ ok: true, kind: "query" });
    expect(read?.changes).toEqual([]);
    expect(refused?.result).toMatchObject({ ok: false });
    expect(refused?.changes).toEqual([]);
    expect(step4?.calls[0]?.changes).toEqual([
      expect.objectContaining({
        id: "event/storm",
        before: expect.objectContaining({ summary: "Three days of gale." }),
        after: expect.objectContaining({ summary: "One night of gale." }),
      }),
    ]);
  });

  test("replays from the log against a copy of the world as it started", async () => {
    scriptModel();
    const runner = createAgentRunner({ storage, bindings, now });
    await runSession(runner);
    const recorded = await value(loadSessionLog(storage, "s1"));
    const after = await value(loadStory(storage));

    const copy = createMemoryStorage();
    await value(copy.restore(initial));
    clock = 1000;
    const replayed = createAgentRunner({
      storage: copy,
      bindings,
      now,
      complete: replayModel(recorded.steps),
    });
    const sent = stub.received.length;
    await value(
      replayed.start({ id: "s1", role: "plan", scope: { kind: "world" } }),
    );
    for (const run of recorded.session.runs) {
      expect((await value(replayed.send("s1", run.message))).status).toBe(
        "done",
      );
    }
    // Nothing went to the server, and the replay made the same requests,
    // the same edits, and the same bible.
    expect(stub.received.length).toBe(sent);
    const again = await value(loadSessionLog(copy, "s1"));
    expect(again.steps.length).toBe(recorded.steps.length);
    for (const [i, step] of again.steps.entries()) {
      const original = recorded.steps[i];
      if (original === undefined) throw new Error("expected the step");
      expect(sameRequest(step.request, original.request)).toBe(true);
      expect(step.calls).toEqual(original.calls);
    }
    expect(await value(loadStory(copy))).toEqual(after);
  });

  test("a replay stops where the world it runs on differs", async () => {
    scriptModel();
    const runner = createAgentRunner({ storage, bindings, now });
    await runSession(runner);
    const recorded = await value(loadSessionLog(storage, "s1"));

    // The same session against the world after it ran: the first context
    // packet already differs.
    const replayed = createAgentRunner({
      storage,
      bindings,
      now,
      complete: replayModel(recorded.steps),
    });
    await value(
      replayed.start({ id: "s2", role: "plan", scope: { kind: "world" } }),
    );
    const outcome = await value(replayed.send("s2", OUTLINE));
    expect(outcome.status).toBe("stopped");
    expect(outcome.session.stopped).toBe("model_error");
    expect(outcome.steps[0]?.response).toEqual({
      ok: false,
      error: {
        kind: "malformed",
        message:
          "The replay's request for step 1 differs from the one recorded",
      },
    });
  });
});

describe("a prose turn on one scene", () => {
  test("sends the scene's context to the prose profile and streams the draft", async () => {
    const pieces = ["Ivo rowed ", "in at dusk", ", and the lamp was lit."];
    stub.script(streamed(pieces));
    const runner = createAgentRunner({ storage, bindings, now });
    await value(
      runner.start({
        id: "draft",
        role: "prose",
        scope: { kind: "scene", scene: "arrival" },
      }),
    );
    const events: AgentEvent[] = [];
    const outcome = await value(
      runner.send("draft", "Draft the scene.", {
        onEvent: (event) => events.push(event),
      }),
    );

    expect(outcome.status).toBe("done");
    const [request] = stub.received;
    if (request === undefined) throw new Error("expected a request");
    // The prose profile and its sampler, streamed, with no tools.
    expect(request).toMatchObject({
      model: "prose-finetune",
      temperature: 0.9,
      min_p: 0.05,
      stream: true,
    });
    expect(request.tools).toBeUndefined();
    expect(messages(request)[0]).toEqual({
      role: "system",
      content: defaultSystemPrompt("prose"),
    });

    // The prose profile sees the opening, without planning backlinks or
    // the count that will change during the storm.
    const text = userText(request);
    expect(text).toContain("## What the reader has been told before it");
    const [opening] = readerOrderQuery(fixture, "arrival")._unsafeUnwrap()
      .lines;
    expect(text).toContain(
      `## What the reader has been told before it\n\n${opening}`,
    );
    expect(text).toContain("through the eyes of Mara");
    expect(text).toContain('Viewpoint: actor:mara ("Mara")');
    expect(text).not.toContain("9 of 12");
    expect(text).not.toContain("He owes the guild a ship.");
    expect(text).toContain("## Events it depicts\n\nevent:storm\n");
    expect(text).toContain('## People in it\n\nactor:ivo ("Ivo")');
    expect(text).toContain(
      "## Its prose so far\n\n## Arrival\n\nIvo rowed in at dusk",
    );
    expect(text.endsWith("# The writer says\n\nDraft the scene.")).toBe(true);
    const packet = await value(
      buildContextPacket(
        storage,
        { kind: "scene", scene: "arrival" },
        { forProse: true },
      ),
    );
    expect(text.startsWith(packetText(packet))).toBe(true);

    // The deltas came through as the model wrote them, and the step keeps
    // the whole draft.
    expect(
      events.flatMap((e) => (e.kind === "delta" ? [e.delta.text] : [])),
    ).toEqual(pieces);
    const { session, steps } = await value(loadSessionLog(storage, "draft"));
    expect(steps).toHaveLength(1);
    expect(steps[0]?.response).toMatchObject({
      ok: true,
      completion: { text: pieces.join("") },
    });
    expect(session.messages.at(-1)).toEqual({
      role: "assistant",
      content: pieces.join(""),
    });
    expect(session.next).toBe("user");
  });
});

/** Exercise the actual message sent to the prose model, not just the snapshot. */
async function slip(story: Story, scene: string) {
  await value(saveStory(storage, story, now()));
  stub.script(streamed(["Draft."]));
  const runner = createAgentRunner({ storage, bindings, now });
  const id = `draft-${scene}`;
  await value(
    runner.start({ id, role: "prose", scope: { kind: "scene", scene } }),
  );
  const outcome = await value(runner.send(id, "Draft this scene."));
  expect(outcome.status).toBe("done");
  const request = stub.received.at(-1);
  if (!request) throw Error("No prose request");
  return userText(request);
}

/** Inspect the World card for the same saved scene the prose agent just saw. */
async function worldCards(scene: string) {
  const world = createWorldStore(storage, {
    now,
    renameDocument: directRenameDocument(storage, now),
  });
  const timeline = createTimelineStore(storage, world, { now });
  const { entries } = await value(
    gatherWorldContext(world, timeline, `doc-${scene}`, storage),
  );
  return entries;
}

async function actorCard(actor: string, scene = "arrival") {
  const entries = await worldCards(scene);
  const card = entries.find((e) => e.wiki?.ref === `actor:${actor}`);
  if (!card) throw Error(`No World card for ${actor}`);
  return JSON.stringify(card);
}

const oilFact = { kind: "fact", id: "oil-runs-out" } as const;
const lamp = { kind: "object", id: "lamp" } as const;
const reef = { kind: "entity", id: "skerry-point" } as const;

for (const [how, ref, later, label, telling] of [
  [
    "reveals",
    { kind: "version", id: "guild-account" },
    { kind: "event", id: "wreck" },
    "The guild says the keeper let the lamp go dark.",
    "revealed",
  ],
  ["reveals", oilFact, reef, "The lamp burns a barrel a week.", "revealed"],
  [
    "plants",
    { kind: "openQuestion", id: "why-leave" },
    { kind: "candidate", questionId: "why-leave", id: "debt" },
    "Why did Ivo leave the guild?",
    "planted",
  ],
  ["plants", lamp, lamp, "The lamp", "planted"],
  ["implies", oilFact, oilFact, "The lamp burns a barrel a week.", "implied"],
  ["paysOff", reef, reef, "Skerry Point", "paid off"],
] as const) {
  test(`a scene that ${how} ${formatRef(ref)} keeps its text before revealing ${formatRef(later)}`, async () => {
    const story = structuredClone(fixture);
    const [first, second, third] = story.scenes;
    if (!first || !second || !third) throw Error("Missing scenes");
    first.withholds = [];
    first.plants = [];
    first[how] = [ref];
    second.depicts = [];
    second.reveals = [];
    second.implies = [];
    third.reveals = [later];
    third.paysOff = [];
    // Versions and questions appear on a World card through knowledge.
    story.knowledge = [
      { id: "clue", actor: "ivo", how: "knows", what: ref },
      { id: "secret", actor: "mara", how: "knows", what: later },
    ];
    const description = `${formatRef(ref)} ("${label}")`;
    for (const scene of [first, second]) {
      const request = await slip(story, scene.id);
      expect(request).toContain(
        scene === first
          ? `${how}: ${description}`
          : `- ${description}: ${telling} in 1`,
      );
      const cards = await worldCards(scene.id);
      const wiki = (key: string) =>
        cards.find((card) => card.wiki?.ref === key);
      if (ref.kind === "fact") {
        const card = wiki("object:lamp")?.wiki;
        expect(scene === first ? card?.facts : card?.revealedFacts).toContain(
          label,
        );
      } else if (ref.kind === "object" || ref.kind === "entity") {
        expect(wiki(formatRef(ref))?.title).toBe(label);
      } else {
        expect(wiki("actor:ivo")?.wiki?.facts).toContain(
          `knows ${description}`,
        );
      }
      if (formatRef(later) !== formatRef(ref)) {
        const secret =
          later.kind === "candidate"
            ? "He owes the guild a ship."
            : later.kind === "event"
              ? "The wreck"
              : "Skerry Point";
        for (const sent of [request, JSON.stringify(cards)]) {
          expect(sent).not.toContain(formatRef(later));
          expect(sent).not.toContain(secret);
        }
      }
    }
  });
}

test("withholding a subject cannot truncate a disclosed fact in reader history or World cards", async () => {
  const story = structuredClone(fixture);
  const [first, second, third] = story.scenes;
  const [fact] = story.facts;
  if (!first || !second || !third || !fact) throw Error("Missing fixture");
  first.withholds = [reef];
  second.reveals = [oilFact];
  second.implies = [];
  fact.text =
    "The lamp burns a barrel a week, including the oil the keeper uses to polish the lens.";
  for (const scene of [second, third]) {
    const request = await slip(story, scene.id);
    expect(request).toContain(
      scene === second
        ? `reveals: fact:oil-runs-out ("${fact.text}")`
        : `- fact:oil-runs-out ("${fact.text}"): revealed in 2`,
    );
    const cards = await worldCards(scene.id);
    expect(JSON.stringify(cards)).toContain(fact.text);
    expect(cards.some((card) => card.wiki?.ref === "entity:skerry-point")).toBe(
      false,
    );
  }
});

for (const [what, secret] of [
  [
    { kind: "candidate", questionId: "why-leave", id: "debt" },
    "He owes the guild a ship.",
  ],
  [{ kind: "version", id: "guild-account" }, "The guild says"],
  [{ kind: "event", id: "wreck" }, "The wreck"],
] as const) {
  test(`revealing Mara's knowledge hides the same ${what.kind} on Ivo's card and in prose`, async () => {
    const story = structuredClone(fixture);
    const [arrival, night, confession] = story.scenes;
    if (!arrival || !night || !confession) throw Error("Missing scenes");
    arrival.withholds = [];
    night.reveals = [];
    confession.reveals = [{ kind: "knowledge", id: "mara-knows" }];
    story.knowledge = ["mara", "ivo"].map((actor) => ({
      id: `${actor}-knows`,
      actor,
      how: "knows",
      what,
    }));
    expect(await slip(story, "arrival")).not.toContain(secret);
    expect(await actorCard("ivo")).not.toContain(secret);
    expect(await slip(story, "confession")).toContain(secret);
    expect(await actorCard("ivo", "confession")).toContain(secret);
  });
}

test("withholding nested knowledge hides the event's versions and their dependents", async () => {
  const story = structuredClone(fixture);
  const [arrival, night] = story.scenes;
  if (!arrival || !night) throw Error("Missing scenes");
  night.reveals = [];
  arrival.withholds = [{ kind: "knowledge", id: "heard" }];
  story.knowledge = [
    {
      id: "heard",
      actor: "mara",
      how: "knows",
      what: { kind: "knowledge", id: "report" },
    },
    {
      id: "report",
      actor: "ivo",
      how: "knows",
      what: { kind: "event", id: "wreck" },
    },
    {
      id: "account",
      actor: "ivo",
      how: "believes",
      what: { kind: "version", id: "guild-account" },
    },
  ];
  for (const text of [await slip(story, "arrival"), await actorCard("ivo")])
    expect(text).not.toMatch(/The guild says|The wreck|guild-account/);
});

test("a fact about Ann and a hidden cellar stays out of Ann's card and the slip", async () => {
  const story = structuredClone(fixture);
  const [arrival, night] = story.scenes;
  if (!arrival || !night) throw Error("Missing scenes");
  const cellar = { kind: "entity", id: "cellar" } as const;
  story.entities.push({
    id: cellar.id,
    kind: "place",
    name: "Cellar",
    notes: "",
  });
  story.actors.push({ id: "ann", kind: "person", name: "Ann", notes: "" });
  arrival.actors.push("ann");
  night.reveals = [cellar];
  const text = "Ann keeps a body in the cellar";
  story.facts.push({
    id: "body",
    text,
    about: [{ kind: "actor", id: "ann" }, cellar],
  });
  story.knowledge.push({
    id: "witness",
    actor: "ivo",
    how: "knows",
    what: { kind: "fact", id: "body" },
  });
  expect(await slip(story, "arrival")).not.toContain(text);
  expect(await actorCard("ann")).not.toContain(text);
  expect(await actorCard("ann", night.id)).toContain(text);
});

test("arrival puts keep-light under pressure before it is a live want", async () => {
  const text = await slip(fixture, "arrival");
  expect(text).toContain('drive:keep-light ("Keep the lamp lit")');
  expect(text.split("## People in it")[1]).not.toContain("Keep the lamp lit");
  expect(await actorCard("mara")).not.toContain("Keep the lamp lit");
});

for (const depicts of [["wreck"], []]) {
  test(`a pressure survives ${depicts.length ? "unordered events" : "an unanchored scene"}`, async () => {
    const story = structuredClone(fixture);
    const [arrival] = story.scenes;
    const [drive] = story.drives;
    if (!arrival || !drive) throw Error("Missing scene or drive");
    drive.turns = [];
    arrival.depicts = depicts;
    story.timeline = { ...emptyTimeline, events: story.timeline.events };
    const text = await slip(story, arrival.id);
    expect(text).toContain('drive:keep-light ("Keep the lamp lit")');
    expect(await actorCard("mara")).not.toContain("Keep the lamp lit");
  });
}

test("a reveal names knowledge and a count gained here without asserting either at the opening", async () => {
  const story = structuredClone(fixture);
  const [arrival] = story.scenes;
  if (!arrival) throw Error("Missing arrival");
  arrival.reveals = [
    { kind: "knowledge", id: "k" },
    { kind: "count", id: "coins" },
  ];
  story.knowledge = [
    {
      id: "k",
      actor: "ivo",
      how: "knows",
      what: { kind: "fact", id: "oil-runs-out" },
      since: "storm",
    },
    {
      id: "overheard",
      actor: "mara",
      how: "believes",
      what: { kind: "knowledge", id: "k" },
    },
  ];
  story.counts.push({
    id: "coins",
    label: "Coins",
    notes: "",
    values: [{ at: "storm", value: 9876, note: "" }],
  });
  const text = await slip(story, arrival.id);
  expect(text).toContain("reveals: knowledge:k");
  expect(text).toContain("reveals: count:coins");
  expect(text).not.toContain("9876");
  expect(text.split("## People in it")[1]).not.toContain("burns a barrel");
  expect(await actorCard("mara")).not.toContain("burns a barrel");
  expect(await actorCard("ivo")).not.toContain("burns a barrel");
});

test("an implied knowledge link survives without its hidden label, even in reader history", async () => {
  const story = structuredClone(fixture);
  const [arrival, night, confession] = story.scenes;
  if (!arrival || !night || !confession) throw Error("Missing scenes");
  const what = { kind: "fact", id: "oil-runs-out" } as const;
  story.knowledge = [{ id: "k", actor: "ivo", how: "knows", what }];
  arrival.implies = [{ kind: "knowledge", id: "k" }];
  night.implies = [];
  confession.reveals.push(what);
  const early = await slip(story, arrival.id);
  const middle = await slip(story, night.id);
  expect(early).toContain("implies: knowledge:k");
  expect(middle).toContain("knowledge:k: implied in 1");
  for (const text of [
    early,
    middle,
    JSON.stringify(await worldCards(arrival.id)),
    JSON.stringify(await worldCards(night.id)),
  ])
    expect(text).not.toMatch(/burns a barrel|oil-runs-out/);
});

test("planting a count before revealing it names the link without its label or value", async () => {
  const story = structuredClone(fixture);
  const [arrival, night] = story.scenes;
  if (!arrival || !night) throw Error("Missing scenes");
  const count = { kind: "count", id: "cache" } as const;
  story.counts.push({
    id: count.id,
    label: "Stolen jewels",
    notes: "",
    about: [{ kind: "actor", id: "ivo" }],
    values: [{ at: "wreck", value: 8123, note: "" }],
  });
  arrival.depicts = ["tide"];
  arrival.plants.push(count);
  night.reveals.push(count);
  const text = await slip(story, arrival.id);
  expect(text).toContain("plants: count:cache");
  for (const sent of [text, await actorCard("ivo")])
    expect(sent).not.toMatch(/Stolen jewels|8123/);
});

test("the reader remembers a belief after the character stops believing it", async () => {
  const story = structuredClone(fixture);
  const [arrival, night, confession] = story.scenes;
  if (!arrival || !night || !confession) throw Error("Missing scenes");
  arrival.reveals = [{ kind: "knowledge", id: "k" }];
  story.knowledge = [
    {
      id: "k",
      actor: "ivo",
      how: "believes",
      what: { kind: "fact", id: "oil-runs-out" },
      until: "wreck",
    },
  ];
  story.timeline = {
    ...emptyTimeline,
    events: story.timeline.events,
    constraints: [
      {
        id: "before",
        a: "wreck",
        relation: "before",
        b: "tide",
        duration: null,
        authority: { level: "asserted" },
      },
    ],
  };
  confession.depicts = ["tide"];
  const text = await slip(story, confession.id);
  expect(text).toMatch(/knowledge:k .*revealed in 1/);
  expect(await actorCard("ivo", confession.id)).not.toContain("burns a barrel");
});

test("an unrevealed question hides the chosen answer even through Mara's knowledge", async () => {
  const story = structuredClone(fixture);
  const confession = story.scenes.find((s) => s.id === "confession");
  if (!confession) throw Error("Missing confession");
  confession.reveals = [{ kind: "openQuestion", id: "why-leave" }];
  const early = await slip(story, "arrival");
  expect(early).not.toMatch(/why-leave|He owes the guild a ship/);
  expect(await slip(story, "confession")).toContain("open-question:why-leave");
});

test("a later event hides its versions, including knowledge of knowledge", async () => {
  const story = structuredClone(fixture);
  const night = story.scenes.find((s) => s.id === "storm-night");
  if (!night) throw Error("Missing storm-night");
  night.reveals = [{ kind: "event", id: "wreck" }];
  story.knowledge = [
    {
      id: "account",
      actor: "ivo",
      how: "believes",
      what: { kind: "version", id: "guild-account" },
    },
    {
      id: "overheard",
      actor: "mara",
      how: "knows",
      what: { kind: "knowledge", id: "account" },
    },
  ];
  expect(await slip(story, "arrival")).not.toMatch(
    /guild-account|guild says|knowledge:account/,
  );
  expect(await slip(story, "confession")).toContain("The guild says");
});

test("a count about even one hidden subject stays out of the slip", async () => {
  const story = structuredClone(fixture);
  const confession = story.scenes.find((s) => s.id === "confession");
  if (!confession) throw Error("Missing confession");
  confession.reveals.push({ kind: "entity", id: "skerry-point" });
  story.counts.push({
    id: "bodies",
    label: "Bodies on the reef",
    notes: "",
    about: [
      { kind: "actor", id: "mara" },
      { kind: "entity", id: "skerry-point" },
    ],
    values: [{ at: "wreck", value: 397, note: "" }],
  });
  story.scenes = story.scenes.map((s) =>
    s.id === "storm-night" || s.id === "confession"
      ? { ...s, depicts: ["tide"] }
      : s,
  );
  expect(await slip(story, "storm-night")).not.toMatch(
    /Bodies on the reef|397/,
  );
  expect(await slip(story, "confession")).toContain("Bodies on the reef: 397");
});

test("later revelations keep the earlier cast, event, clues and payoff in their own telling", async () => {
  const story = structuredClone(fixture);
  const [first, second, third] = story.scenes;
  if (!first || !second || !third) throw Error("Missing scenes");
  first.implies = [{ kind: "fact", id: "oil-runs-out" }];
  first.paysOff = [{ kind: "entity", id: "skerry-point" }];
  second.actors = ["ivo"];
  second.implies = [];
  third.reveals.push(
    { kind: "event", id: "storm" },
    { kind: "actor", id: "ivo" },
    ...first.implies,
    ...first.plants,
    ...first.paysOff,
  );
  const early = await slip(story, first.id);
  for (const marker of [
    "label: The storm",
    'actor:ivo ("Ivo")',
    "implies: fact:oil-runs-out",
    "plants: object:lamp",
    "paysOff: entity:skerry-point",
  ])
    expect(early).toContain(marker);
  const middle = await slip(story, second.id);
  expect(middle).toContain('## People in it\n\nactor:ivo ("Ivo")');
  for (const marker of [
    "shown in 1",
    "implied in 1",
    "planted in 1",
    "paid off in 1",
  ])
    expect(middle).toContain(marker);
  for (const sent of [early, middle])
    expect(sent).not.toMatch(
      /revealed in 3|reveals: event:storm|He owes the guild a ship|Ivo tells her about the debt/,
    );
});

test("a want resolved in the scene is both a pressure and a live want at the opening", async () => {
  const story = structuredClone(fixture);
  story.timeline = {
    ...emptyTimeline,
    events: story.timeline.events,
    constraints: [
      {
        id: "order",
        a: "storm",
        relation: "before",
        b: "wreck",
        duration: null,
        authority: { level: "asserted" },
      },
    ],
  };
  const text = await slip(story, "storm-night");
  expect(text).toContain('drive:keep-light ("Keep the lamp lit")');
  expect(text.split("## People in it")[1]).toContain("Keep the lamp lit");
  expect(text).not.toContain("The wreck breaks her faith");
});

test("prose gets Ivo's viewpoint gap but no withheld text, count history or future belief", async () => {
  const story = structuredClone(fixture);
  story.knowledge.push({
    id: "secret-account",
    actor: "ivo",
    how: "believes",
    what: { kind: "version", id: "secret" },
  });
  story.versions.push({
    id: "secret",
    event: "wreck",
    text: "Secret account",
    by: [],
  });
  const last = story.scenes.at(-1);
  if (!last) throw Error("Missing confession");
  last.withholds.push({ kind: "version", id: "secret" });
  const text = await slip(story, "confession");
  expect(text).toContain("through the eyes of Ivo");
  expect(text).toContain("Ivo doesn't know, believes version:guild-account");
  expect(text).not.toMatch(
    /Held back and not told yet|Counts as the scene opens|Secret account|version:secret/,
  );
});

test("changing the confession to Mara's viewpoint changes whose ignorance the slip marks", async () => {
  const story = structuredClone(fixture);
  const confession = story.scenes.find((s) => s.id === "confession");
  if (!confession) throw Error("Missing confession");
  confession.viewpoint = "mara";
  story.knowledge.push({
    id: "ivo-knows",
    actor: "ivo",
    how: "knows",
    what: { kind: "fact", id: "oil-runs-out" },
  });
  const text = await slip(story, "confession");
  expect(text).toContain("through the eyes of Mara");
  expect(text).toContain("implied in 2; Mara doesn't know");
  expect(text).not.toContain("Ivo doesn't know");
});
