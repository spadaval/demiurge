/**
 * The simulation against stub models. What a Player may know is tested on the
 * request that leaves, over a world whose words say who may have them
 * (`../story/fixtures/blindfold.ts`).
 */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { err, errAsync, ok, type Result, ResultAsync } from "neverthrow";
import { createRequestStore } from "../context/requests";
import type {
  BackendProfile,
  ChatMessage,
  Completion,
  JsonObject,
  JsonValue,
  LlmError,
  LlmRequest,
} from "../llm/types";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import { evaluateCounterfactual } from "../story/counterfactual";
import type { DirectorBoard } from "../story/director-board";
import { blindfold } from "../story/fixtures/blindfold";
import { lighthouse } from "../story/fixtures/lighthouse";
import {
  type PlayerMove,
  proposalCommands,
  type SimulationProposal,
} from "../story/simulation";
import { executeStoryCommands, loadStory, saveStory } from "../story/store";
import { beatsOfScene, type Story } from "../story/story";
import { brokenLinks, changesOf } from "../test/change-log";
import { undoChange } from "../undo/undo";
import { runCoAuthorTool, toolTurnContent } from "./co-author-tools";
import { type LiveCall, STORED_PROSE } from "./prose-tools";
import { rulesInPlace } from "./rules-in-place";
import { createAgentRunner } from "./runner";
import {
  directAgain,
  SENT,
  type SimulationInput,
  type SimulationModel,
  type SimulationOptions,
  simulate,
  simulationLines,
} from "./simulate";
import { failure, reply, startStubLlm, toolCalls } from "./stub-llm";

const profile: BackendProfile = {
  name: "stub",
  kind: "generic",
  baseUrl: "http://stub.test/v1",
  model: "m",
  sampler: {},
};

const move = (more: Partial<PlayerMove> = {}): PlayerMove => ({
  intent: "to be heard",
  action: "stands up",
  spokenOrInternal: "Listen to me.",
  reasoning: "nobody has yet",
  wouldChangeMindIf: "somebody answered",
  ...more,
});
const DIRECTION = {
  summary: "They quarrel.",
  beats: [],
  retconSuggestions: [],
};

type Answer = Result<Partial<Completion>, LlmError>;
const says = (value: unknown): Answer =>
  ok({ text: typeof value === "string" ? value : JSON.stringify(value) });

/** All of a request that leaves, as text. */
const wire = (request: LlmRequest) => JSON.stringify(request);
const contents = (request: LlmRequest) =>
  (request.body.messages as ChatMessage[]).map(({ content }) => content ?? "");
const isPlayer = (request: LlmRequest) =>
  contents(request)[0]?.startsWith("You play one character") === true;

let storage: StorageAdapter;
let sent: LlmRequest[];
beforeEach(async () => {
  storage = createMemoryStorage();
  sent = [];
  (await saveStory(storage, blindfold, 1))._unsafeUnwrap();
});

/** A model that answers by who is asked, as calls to it run side by side. */
const model = (
  answers: {
    mara?: () => Answer | Promise<Answer>;
    tam?: () => Answer | Promise<Answer>;
    director?: () => Answer | Promise<Answer>;
  } = {},
  more: Partial<SimulationModel> = {},
): SimulationModel => ({
  profile,
  complete: (_, request) => {
    sent.push(request);
    const who = !isPlayer(request)
      ? "director"
      : contents(request)[1]?.startsWith("You are BOTH_Mara")
        ? "mara"
        : "tam";
    const given =
      answers[who] ?? (() => says(who === "director" ? DIRECTION : move()));
    return new ResultAsync(
      Promise.resolve(given()).then((answer) =>
        answer.map((completion) => ({
          text: "",
          toolCalls: [],
          finishReason: "stop",
          logprobs: null,
          model: null,
          ...completion,
        })),
      ),
    );
  },
  ...more,
});

const FEAST: SimulationInput = {
  sceneId: "idx-feast",
  actorIds: ["idx-mara", "idx-tam"],
  situation: "BOTH_situation",
  directorNotes: "HIDE_director_notes",
};
const play = async (
  using: SimulationModel = model(),
  input: Partial<SimulationInput> = {},
  options: Partial<SimulationOptions> = {},
  story: Story = blindfold,
) =>
  simulate(
    story,
    { ...FEAST, ...input },
    { model: using, storage, ...options },
  );
const played = async (...args: Parameters<typeof play>) =>
  (await play(...args))._unsafeUnwrap();
const directing = (direction: unknown) =>
  model({ director: () => says(direction) });

const words = (text: string) =>
  new Set(text.match(/(?:HIDE|MARA|TAM|BOTH)_\w+/g) ?? []);
const every = [...words(JSON.stringify(blindfold))];
const of = (...sides: string[]) =>
  every.filter((word) => sides.some((side) => word.startsWith(side)));

describe("what leaves for a Player", () => {
  test("holds none of what the character can't know, in any part of the request", async () => {
    await played();
    const [mara, tam] = sent.filter(isPlayer) as [LlmRequest, LlmRequest];
    expect(sent).toHaveLength(3);
    // The fixture has a word for everything there is to hide.
    expect(of("HIDE_").length).toBeGreaterThan(70);
    for (const request of [mara, tam]) {
      expect(wire(request)).not.toContain("HIDE_");
      // An ID can give away as much as a name.
      expect(wire(request)).not.toContain("idx-");
      expect(wire(request)).not.toContain("hide_secret_father_of");
    }
    expect(wire(mara)).not.toContain("TAM_");
    expect(wire(tam)).not.toContain("MARA_");
    // And each is given all that is theirs, and nothing the fixture lacks.
    expect([...words(wire(mara))].sort()).toEqual(
      [...of("MARA_", "BOTH_"), "BOTH_situation"].sort(),
    );
    expect([...words(wire(tam))].sort()).toEqual(
      [
        ...of("TAM_"),
        "BOTH_Tam",
        "BOTH_guild",
        "BOTH_vow",
        "BOTH_vow_summary",
        "BOTH_situation",
      ].sort(),
    );
  });

  test("is two messages with no tools and no history, whatever the profile says", async () => {
    const lookup: JsonValue = [
      {
        type: "function",
        function: { name: "read", description: "HIDE_tool", parameters: {} },
      },
    ];
    const sampler: JsonObject = {
      temperature: 0.7,
      tools: lookup,
      tool_choice: "auto",
      functions: [{ name: "HIDE_function" }],
      plugins: [{ id: "web" }],
      web_search_options: {},
      messages: [{ role: "user", content: "HIDE_history" }],
      prompt: "HIDE_prompt",
    };
    await played(
      model(
        {},
        {
          profile: { ...profile, guidance: "HIDE_guidance", sampler },
          sampler,
        },
      ),
    );
    expect(sent).toHaveLength(3);
    for (const request of sent) {
      expect(Object.keys(request.body).sort()).toEqual([
        "messages",
        "model",
        "stream",
        "temperature",
      ]);
      expect(request.body.tools ?? []).toEqual([]);
      expect(
        (request.body.messages as ChatMessage[]).map((m) => Object.keys(m)),
      ).toEqual([
        ["role", "content"],
        ["role", "content"],
      ]);
      expect(
        (request.body.messages as ChatMessage[]).map(({ role }) => role),
      ).toEqual(["system", "user"]);
    }
    for (const request of sent.filter(isPlayer))
      expect(wire(request)).not.toMatch(/HIDE_|"web"/);
  });
});

test("only the sampler's settings that are known go along, for Players and the Director", async () => {
  const known: JsonObject = {
    temperature: 0.7,
    top_p: 0.9,
    min_p: 0.05,
    seed: 4,
    stop: ["###"],
    dry_multiplier: 0.5,
    samplers: ["min_p"],
    // A writer who lets no server keep their story must have that kept to.
    provider: { data_collection: "deny" },
    reasoning: { effort: "low" },
  };
  const refused: JsonObject = {
    response_format: { type: "json_schema", json_schema: { name: "HIDE" } },
    grammar: "HIDE",
    json_schema: { description: "HIDE" },
    chat_template_kwargs: { documents: ["HIDE"] },
    transforms: ["HIDE"],
    invented_next_year: "HIDE",
    // Of a type that the setting doesn't have.
    top_k: "HIDE",
    typical_p: { note: "HIDE" },
    dry_sequence_breakers: [{ note: "HIDE" }],
    toString: "HIDE",
  };
  // Both places that a sampler can come from.
  for (const where of ["profile", "session"]) {
    sent = [];
    const sampler = { ...known, ...refused };
    await played(
      model(
        {},
        where === "profile"
          ? { profile: { ...profile, sampler } }
          : { sampler },
      ),
    );
    expect(sent).toHaveLength(3);
    for (const { body } of sent) {
      const { messages: _, model: __, stream: ___, ...settings } = body;
      expect(settings).toEqual(known);
    }
  }
  // So that a key is added on purpose.
  expect(Object.keys(SENT).sort()).toMatchInlineSnapshot(`
    [
      "dry_allowed_length",
      "dry_base",
      "dry_multiplier",
      "dry_penalty_last_n",
      "dry_sequence_breakers",
      "dynatemp_exponent",
      "dynatemp_range",
      "frequency_penalty",
      "min_p",
      "mirostat",
      "mirostat_eta",
      "mirostat_tau",
      "presence_penalty",
      "provider",
      "reasoning",
      "repeat_last_n",
      "repeat_penalty",
      "repetition_penalty",
      "samplers",
      "seed",
      "stop",
      "temperature",
      "top_a",
      "top_k",
      "top_p",
      "typical_p",
      "xtc_probability",
      "xtc_threshold",
    ]
  `);
});

/**
 * Every part of the Director's board, and what of it is hidden from Players.
 * A part that isn't here fails the test: say why before adding it.
 */
const BOARD: Record<keyof DirectorBoard, string> = {
  premise: "HIDE_premise",
  moment: "HIDE_outcome_summary",
  situation: "BOTH_situation",
  directorNotes: "HIDE_director_notes",
  scene: "HIDE_scene_title_feast",
  beats: "HIDE_later_beat_name",
  told: "scene",
  cast: "HIDE_mara_notes",
  beliefs: "TAM_secret_fact",
  state: "HIDE_uncertain_state",
  ties: "HIDE_tie_note",
  questions: "HIDE_reader_question",
  setUps: "HIDE_pacing_plant",
  clocks: "MARA_guards",
  fronts: "HIDE_front_trajectory",
  canon: "HIDE_trial_summary",
  pacing: "scene",
  rules: "HIDE_rule_description",
  events: "tags: HIDE_event_tag): HIDE_true_summary",
  accounts: "HIDE_version_unheard",
  facts: "HIDE_unrecorded_fact",
  drives: "HIDE_future_want",
  undecided: "HIDE_candidate",
  things: "HIDE_uncertain_item",
};

describe("what leaves for the Director", () => {
  test("holds the whole board and the moves", async () => {
    const run = await played(
      model({ mara: () => says(move({ action: "throws the cup" })) }),
    );
    const board = run.director?.board as DirectorBoard;
    expect(Object.keys(board).sort()).toEqual(Object.keys(BOARD).sort());
    const text = contents(sent[2] as LlmRequest)[1] ?? "";
    for (const [part, word] of Object.entries(BOARD)) {
      const lines = board[part as keyof DirectorBoard];
      expect([part, lines.join("\n")]).toEqual([
        part,
        expect.stringContaining(word),
      ]);
      for (const line of lines) expect(text).toContain(line);
    }
    expect(text).toContain("Action: throws the cup");
    expect(text).toContain("actor:idx-tam");
    // What was paid off isn't hanging, and a rule's code is no prose to read.
    expect(board.setUps.join()).not.toContain("HIDE_paid_plant");
    expect(text).not.toContain("HIDE_rule_code");
  });
});

describe("what a run keeps", () => {
  test("is its requests: no story record, document or story change is written", async () => {
    const before = {
      story: await loadStory(storage),
      records: await storage.storyRecords.list(),
      documents: await storage.documents.list(),
      log: (await storage.history.log({ limit: 1000 }))._unsafeUnwrap(),
    };
    const run = await played(
      directing({
        ...DIRECTION,
        beats: [{ name: "A quarrel" }],
        retconSuggestions: [
          {
            change: "He told her.",
            edit: { facts: [{ ref: "fact:new", text: "New." }] },
          },
        ],
      }),
      {},
      { sandbox: rulesInPlace },
    );
    expect(await loadStory(storage)).toEqual(before.story);
    expect(await storage.storyRecords.list()).toEqual(before.records);
    expect(await storage.documents.list()).toEqual(before.documents);
    const log = (await storage.history.log({ limit: 1000 }))._unsafeUnwrap();
    const added = log.filter(
      ({ change }) => !before.log.some((e) => e.change === change),
    );
    expect(added.map(({ records }) => records)).toEqual([[], [], []]);
    expect(await brokenLinks(storage)).toEqual([]);

    const ids = [...run.players, run.director].map((c) => c?.requestId ?? "");
    expect(new Set(ids).size).toBe(3);
    const requests = createRequestStore(storage);
    for (const [i, id] of ids.entries()) {
      const stored = (await requests.load(id))._unsafeUnwrap();
      expect(stored.documentId).toBe("idx-feast");
      expect(stored.request).toEqual(sent[i] as LlmRequest);
    }
    expect(run.players[0]?.reply).toBe(JSON.stringify(move()));
  });

  test("a request that can't be saved is not sent", async () => {
    const full: StorageAdapter = {
      ...storage,
      requests: {
        ...storage.requests,
        save: () => errAsync({ kind: "io", cause: "full" } as never),
      },
    };
    const run = await played(model(), {}, { storage: full });
    expect(sent).toEqual([]);
    expect(run.status).toBe("failed");
    expect(run.players[0]).toMatchObject({
      requestId: null,
      outcome: { ok: false, problem: { kind: "not_stored" } },
    });
  });
});

describe("refusals", () => {
  test.each([
    [{ sceneId: "idx-unplaced" }, "unplaced", "Add the event it shows"],
    [{ sceneId: "nowhere" }, "unknown_scene", "nowhere"],
    [{ atEventId: "nothing" }, "unknown_event", "nothing"],
    [{ actorIds: ["idx-mara", "nobody"] }, "no_actor", "nobody"],
    [{ actorIds: [] }, "actor_count", "one to 8"],
    [{ actorIds: [..."abcdefghi"] }, "actor_count", "one to 8"],
  ] as const)("%j is refused before anything is sent", async (input, kind, message) => {
    const refused = (await play(model(), input))._unsafeUnwrapErr();
    expect(refused).toMatchObject({
      kind,
      message: expect.stringContaining(message),
    });
    expect(sent).toEqual([]);
  });

  test("a character named twice is played once", async () => {
    await played(model(), { actorIds: ["idx-mara", "idx-mara"] });
    expect(sent).toHaveLength(2);
  });
});

describe("answers that can't be used", () => {
  test.each([
    ["nothing", ok({ text: " " }), "empty"],
    ["prose", says("She stands up."), "malformed"],
    ["a list", says([move(), move()]), "malformed"],
    ["a field short", says({ intent: "x", action: "y" }), "malformed"],
    ["a field of another type", says({ ...move(), action: 3 }), "malformed"],
    ["blank fields", says(move({ intent: "", action: " " })), "empty"],
    [
      "one cut off",
      ok({ text: JSON.stringify(move()), finishReason: "length" }),
      "cut_off",
    ],
    [
      "a refusal by the server",
      err({ kind: "http", message: "No." } as unknown as LlmError),
      "model",
    ],
  ] as [
    string,
    Answer,
    string,
  ][])("%s from one Player is that Player's problem alone", async (_, answer, kind) => {
    const run = await played(model({ mara: () => answer }));
    expect(run.status).toBe("done");
    expect(run.players.map(({ outcome }) => outcome)).toMatchObject([
      { ok: false, problem: { kind } },
      { ok: true, move: move() },
    ]);
    // The Director is told, and not left to make her move up.
    expect(contents(sent[2] as LlmRequest)[1]).toMatch(
      /actor:idx-mara.*\nNo move came back\. Leave what they would do open\./,
    );
    expect(simulationLines(blindfold, run).join("\n")).toContain("No move: ");
  });

  test("a move in a fence, or after thinking, is read", async () => {
    const run = await played(
      model({
        mara: () =>
          says(
            `<think>{"a"</think>\nHere:\n\`\`\`json\n${JSON.stringify(move())}\n\`\`\``,
          ),
      }),
    );
    expect(run.players[0]?.outcome).toEqual({ ok: true, move: move() });
  });

  test("with no move at all the Director isn't asked", async () => {
    const none = () => says("no");
    const run = await played(model({ mara: none, tam: none }));
    expect(run).toMatchObject({
      status: "failed",
      director: null,
      proposal: null,
    });
    expect(sent).toHaveLength(2);
  });

  test.each([
    ["prose", says("They fight."), "malformed"],
    ["an empty object", says({}), "malformed"],
    ["one cut off", ok({ text: "{", finishReason: "length" }), "cut_off"],
  ] as [
    string,
    Answer,
    string,
  ][])("%s from the Director leaves the moves", async (_, answer, kind) => {
    const run = await played(model({ director: () => answer }));
    expect(run).toMatchObject({
      status: "failed",
      proposal: null,
      director: { problem: { kind } },
    });
    expect(run.players.every(({ outcome }) => outcome.ok)).toBe(true);
  });

  test("parts of a proposal that make no sense, and refs to nothing, are dropped by name", async () => {
    const { proposal } = await played(
      directing({
        summary: "S",
        beats: [
          "not a beat",
          { summary: "no name" },
          {
            name: "Toast",
            depicts: ["event:idx-feast", "event:invented", "fact:idx-will"],
            pressures: ["drive:idx-revenge", 7],
            reveals: ["fact:idx-will", "fact:idx-will", "fact:made-up", "who"],
            plants: "object:idx-ring",
            reliesOn: ["rule:idx-rule"],
          },
          { name: "Toast" },
        ],
        retconSuggestions: [{ why: "no change" }],
      }),
    );
    expect(proposal?.beats).toMatchObject([
      {
        id: "toast",
        depicts: ["idx-feast"],
        pressures: ["idx-revenge"],
        reveals: [{ kind: "fact", id: "idx-will" }],
        plants: [],
        reliesOn: [],
      },
      { id: "toast-2" },
    ]);
    expect(proposal?.dropped.map(({ path }) => path)).toEqual([
      "beats[0]",
      "beats[1]",
      "beats[2].depicts[1]",
      "beats[2].depicts[2]",
      "beats[2].pressures[1]",
      "beats[2].reveals[2]",
      "beats[2].reveals[3]",
      "beats[2].plants",
      "beats[2].reliesOn[0]",
      "retconSuggestions[0]",
    ]);
  });
});

describe("stopping", () => {
  const never = () => new Promise<Answer>(() => {});

  test("while Players answer keeps the move that came, and asks nobody else", async () => {
    const stop = new AbortController();
    const run = await played(
      model({
        mara: () => says(move()),
        tam: () => {
          setTimeout(() => stop.abort(), 20);
          return never();
        },
      }),
      {},
      { signal: stop.signal },
    );
    expect(run.status).toBe("cancelled");
    expect(run.players).toMatchObject([
      { outcome: { ok: true, move: move() } },
      { outcome: { ok: false, problem: { kind: "cancelled" } } },
    ]);
    expect(run.director).toBeNull();
    expect(sent).toHaveLength(2);
  });

  test("while the Director answers keeps every move", async () => {
    const stop = new AbortController();
    const run = await played(
      model({
        director: () => {
          stop.abort();
          return never();
        },
      }),
      {},
      { signal: stop.signal },
    );
    expect(run).toMatchObject({
      status: "cancelled",
      director: { problem: { kind: "cancelled" } },
      proposal: null,
    });
    expect(run.players.every(({ outcome }) => outcome.ok)).toBe(true);
    expect(simulationLines(blindfold, run).join("\n")).toContain(
      "It was stopped before its end.",
    );
  });

  test("before it starts sends nothing", async () => {
    const run = await played(model(), {}, { signal: AbortSignal.abort() });
    expect([run.status, sent.length]).toEqual(["cancelled", 0]);
  });

  test("closes the connection to the server", async () => {
    const stop = new AbortController();
    let closed = 0;
    const { complete: _, ...real } = model();
    const run = await played(
      {
        ...real,
        fetch: (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              closed++;
              reject(new DOMException("Aborted", "AbortError"));
            });
            setTimeout(() => stop.abort(), 10);
          }),
      },
      {},
      { signal: stop.signal },
    );
    expect([run.status, closed]).toEqual(["cancelled", 2]);
  });
});

describe("changes upstream", () => {
  const suggesting = async (edit: unknown, story: Story = blindfold) => {
    const { proposal } = await played(
      directing({
        ...DIRECTION,
        retconSuggestions: [{ change: "Change it.", why: "It helps.", edit }],
      }),
      {},
      { sandbox: rulesInPlace },
      story,
    );
    const [suggestion] = (proposal as SimulationProposal).retconSuggestions;
    return suggestion;
  };

  test("carry the edit, and what the diff says it would do", async () => {
    // The rule complains of NEVER, so the edit adds a finding of its own.
    const suggestion = await suggesting({
      facts: [{ ref: "fact:oath", text: "NEVER break bread with a guest." }],
    });
    if (suggestion?.check.kind !== "checked") throw new Error("not checked");
    const { diff } = suggestion.check;
    expect(diff.commands).toEqual([
      expect.objectContaining({ type: "addFact", id: "oath" }),
    ]);
    expect(JSON.stringify(diff.addedRuleFindings)).toContain(
      "HIDE_rule_message",
    );
    // The same as the one engine for supposed edits says of it.
    expect(diff).toEqual(
      (
        await evaluateCounterfactual(blindfold, diff.commands, {
          sandbox: rulesInPlace,
        })
      )._unsafeUnwrap(),
    );
  });

  test.each([
    ["none", undefined, "No edit was given"],
    ["text", "make him tell her", "No edit was given"],
    [
      "a field there isn't",
      { facts: [{ ref: "fact:a", words: "x" }] },
      "can't be made",
    ],
    [
      "a record there isn't",
      {
        knowledge: [
          {
            ref: "knowledge:k",
            actor: "actor:nobody",
            how: "knows",
            what: "fact:idx-will",
          },
        ],
      },
      "nobody",
    ],
    [
      "what is so already",
      { actors: [{ ref: "actor:idx-tam", name: "BOTH_Tam" }] },
      "already says",
    ],
  ])("with %s as the edit are kept as text and marked", async (_, edit, reason) => {
    expect(await suggesting(edit)).toMatchObject({
      change: "Change it.",
      why: "It helps.",
      check: { kind: "not_checked", reason: expect.stringContaining(reason) },
    });
  });
});

describe("adding a proposal's beats", () => {
  const proposed = async () =>
    (
      await played(
        directing({
          ...DIRECTION,
          beats: [
            {
              name: "The cup falls",
              summary: "It breaks.",
              flashback: true,
              depicts: ["event:idx-feast"],
              pressures: ["drive:idx-revenge"],
              reveals: ["fact:idx-will"],
            },
            { name: "Silence", reliesOn: ["event:idx-vow"] },
          ],
        }),
      )
    ).proposal as SimulationProposal;
  const now = async () => (await loadStory(storage))._unsafeUnwrap();

  test("is one batch and one change, the same as the co-author's write", async () => {
    const proposal = await proposed();
    const commands = proposalCommands(
      await now(),
      proposal,
      "idx-feast",
    )._unsafeUnwrap();
    expect([...new Set(commands.map(({ type }) => type))].sort()).toEqual([
      "addBeat",
      "setBeat",
      "setBeatEvents",
      "setBeatLinks",
      "setBeatPressures",
    ]);
    const before = (await changesOf(storage)).length;
    (await executeStoryCommands(storage, commands, 5))._unsafeUnwrap();
    expect((await changesOf(storage)).length).toBe(before + 1);
    const byScreen = beatsOfScene(await now(), "idx-feast");
    expect(byScreen.map(({ id }) => id)).toEqual([
      "idx-toast",
      "idx-unmask",
      "the-cup-falls",
      "silence",
    ]);

    // One Undo takes all of it back.
    const { id } = (await changesOf(storage)).at(-1) ?? { id: "" };
    expect((await undoChange(storage, id))._unsafeUnwrap()).toMatchObject({
      outcome: "undone",
    });
    expect(
      beatsOfScene(await now(), "idx-feast").map((beat) => beat.id),
    ).toEqual(["idx-toast", "idx-unmask"]);

    // The co-author writes the lines that the tool gave it.
    const other = createMemoryStorage();
    (await saveStory(other, blindfold, 1))._unsafeUnwrap();
    const beats = simulationLines(blindfold, {
      status: "done",
      players: [],
      director: null,
      proposal,
    })
      .filter((line) => line.startsWith('{"ref":"beat:'))
      .map((line) => JSON.parse(line) as unknown);
    const { result } = await callTool("write", { beats }, { storage: other });
    expect(result.ok).toBe(true);
    expect(
      beatsOfScene((await loadStory(other))._unsafeUnwrap(), "idx-feast"),
    ).toEqual(byScreen);
  });

  test("takes another ID when its own has gone, and refuses a link that has", async () => {
    const proposal = await proposed();
    const twice = { beats: [...proposal.beats, ...proposal.beats] };
    expect(
      proposalCommands(blindfold, twice, "idx-feast")
        ._unsafeUnwrap()
        .flatMap((c) => (c.type === "addBeat" ? [c.id] : [])),
    ).toEqual(["the-cup-falls", "silence", "the-cup-falls-2", "silence-2"]);
    const without: Story = {
      ...blindfold,
      facts: blindfold.facts.filter(({ id }) => id !== "idx-will"),
      knowledge: [],
    };
    expect(
      proposalCommands(without, proposal, "idx-feast")
        ._unsafeUnwrapErr()
        .map(({ message }) => message)
        .join(),
    ).toContain("fact:idx-will");
  });
});

const callTool = async (
  name: string,
  args: unknown,
  more: Partial<LiveCall> = {},
) => {
  const { result } = (
    await runCoAuthorTool({
      storage,
      host: STORED_PROSE,
      session: { runs: [] } as unknown as LiveCall["session"],
      call: {
        id: "call",
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      },
      now: () => 5,
      log: () => [],
      ...more,
    })
  )._unsafeUnwrap();
  return { result, said: toolTurnContent(result) };
};

describe("the co-author's simulate", () => {
  const stub = startStubLlm();
  afterAll(() => stub.stop());

  test("is called, read and written up through the runner", async () => {
    stub.reset();
    storage = createMemoryStorage();
    (await saveStory(storage, lighthouse, 1))._unsafeUnwrap();
    const bodies: JsonObject[] = [];
    // Players are asked side by side, so each reply goes by the request.
    const steps = [
      toolCalls({
        name: "simulate",
        args: {
          actors: ["actor:mara", "actor:ivo"],
          atEvent: "event:wreck",
          scene: "scene:arrival",
          situation: "The lamp goes out.",
          directorNotes: "HIDE_from_players",
        },
      }),
      toolCalls({
        name: "write",
        args: { beats: [{ ref: "beat:arrival/the-lamp", name: "The lamp" }] },
      }),
      reply("Mara climbs."),
    ];
    stub.script(
      ...Array.from({ length: 6 }, () => (body: JsonObject) => {
        bodies.push(body);
        const system = (body.messages as ChatMessage[])[0]?.content ?? "";
        const next = system.startsWith("You play one character")
          ? reply(JSON.stringify(move({ action: "climbs the stair" })))
          : system.startsWith("You are the narrative director")
            ? reply(
                JSON.stringify({
                  summary: "She climbs.",
                  beats: [{ name: "The lamp" }],
                }),
              )
            : steps.shift();
        return (next ?? failure(500, "nothing left"))(body);
      }),
    );
    const served = { ...profile, baseUrl: stub.url };
    const runner = createAgentRunner({
      storage,
      bindings: { plan: { profile: served }, prose: { profile: served } },
    });
    (
      await runner.start({ id: "s", role: "plan", scope: { kind: "world" } })
    )._unsafeUnwrap();
    (
      await runner.send("s", "HIDE_message: what would they do?")
    )._unsafeUnwrap();

    expect(bodies).toHaveLength(6);
    const players = bodies.filter((body) =>
      JSON.stringify(body).includes("You play one character"),
    );
    expect(players).toHaveLength(2);
    for (const body of players) {
      expect(body.tools ?? []).toEqual([]);
      expect(body.messages).toHaveLength(2);
      expect(JSON.stringify(body)).toContain("The lamp goes out.");
      expect(JSON.stringify(body)).not.toMatch(/HIDE_|actor:|event:/);
    }
    // What the co-author read before it wrote.
    const read = (bodies[4]?.messages as ChatMessage[]).find(
      (m) => m.role === "tool",
    )?.content;
    expect(read).toContain("nothing was added to the story");
    expect(read).toContain("Action: climbs the stair");
    expect(read).toContain('{"ref":"beat:arrival/the-lamp","name":"The lamp"}');
    const after = (await loadStory(storage))._unsafeUnwrap();
    expect(beatsOfScene(after, "arrival").map(({ id }) => id)).toContain(
      "the-lamp",
    );
    expect(await brokenLinks(storage)).toEqual([]);
  });

  test("says what to place, and that there is no model", async () => {
    const args = { actors: ["actor:idx-mara"], scene: "scene:idx-unplaced" };
    const unplaced = await callTool("simulate", args, { model: model() });
    expect(unplaced.result.ok).toBe(false);
    expect(unplaced.said).toContain("Add the event it shows to its depicts");
    const without = await callTool("simulate", args);
    expect(without.said).toContain("There is no model to play it.");
    expect(sent).toEqual([]);
  });
});

describe("asking the Director again", () => {
  test("sends its request alone, over the moves there are", async () => {
    const first = await played();
    sent = [];
    const again = (
      await directAgain(
        blindfold,
        { sceneId: "idx-feast", situation: "BOTH_situation" },
        first.players,
        {
          model: directing({ ...DIRECTION, summary: "They make up." }),
          storage,
        },
      )
    )._unsafeUnwrap();
    expect(sent).toHaveLength(1);
    expect(sent.some(isPlayer)).toBe(false);
    expect(wire(sent[0] as LlmRequest)).toContain("stands up");
    expect(again.players).toBe(first.players);
    expect(again.proposal?.summary).toBe("They make up.");
  });

  test("sends nothing without a move, or for a scene with no place", async () => {
    const { players } = await played();
    sent = [];
    const options = { model: model(), storage };
    const none = await directAgain(
      blindfold,
      { sceneId: "idx-feast" },
      [],
      options,
    );
    expect(none._unsafeUnwrapErr().kind).toBe("actor_count");
    const unplaced = await directAgain(
      {
        ...blindfold,
        scenes: blindfold.scenes.map((scene) => ({ ...scene, depicts: [] })),
        beats: [],
      },
      { sceneId: "idx-feast" },
      players,
      options,
    );
    expect(unplaced._unsafeUnwrapErr().kind).toBe("unplaced");
    expect(sent).toEqual([]);
  });
});
