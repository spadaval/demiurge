/**
 * Plays a moment of the story forward. Each chosen character is played by a
 * call of their own that is given only what they have to go on
 * (`../story/actor-sim.ts`). Then one call, the Narrative Director, is given
 * their moves and the author's whole board (`../story/director-board.ts`), and
 * proposes beats for the scene, or changes upstream that would make another
 * turn believable.
 *
 * A Player's request is put together here from the character's context and
 * nothing else: no tools, no earlier conversation, no session prompt and no
 * guidance of the profile's, whatever role the model is set up for.
 *
 * Nothing is written to the story. Each request is stored before it is sent,
 * as generation stores its own (`../context/requests.ts`), and one that can't
 * be stored isn't sent. The answers are in what this returns.
 *
 * One Player failing leaves the others' moves, and the Director is told whose
 * is missing. With none at all, the Director isn't asked. Aborting `signal`
 * drops the calls in flight and keeps what had ended.
 */

import { err, errAsync, ok, type Result, ResultAsync } from "neverthrow";
import type { AssembledRequest } from "../context/builder";
import { createRequestStore } from "../context/requests";
import { buildRequest, inputTokens, send, targetOf } from "../llm/client";
import type {
  BackendProfile,
  Completion,
  Fetch,
  JsonObject,
  JsonValue,
  LlmError,
  LlmRequest,
  Sampler,
  TextMessage,
} from "../llm/types";
import type { StorageAdapter } from "../storage/types";
import {
  type ActorContext,
  type ActorSimError,
  actorContextAt,
  actorContextLines,
  type Moment,
  momentOf,
} from "../story/actor-sim";
import {
  counterfactualLines,
  evaluateCounterfactual,
  supposedEdit,
} from "../story/counterfactual";
import {
  type DirectorBoard,
  directorBoard,
  directorBoardLines,
} from "../story/director-board";
import { describe, formatRef } from "../story/refs";
import type { RuleSandbox } from "../story/rules";
import {
  type PlayerMove,
  type ProposedBeat,
  type ReplyProblem,
  type RetconCheck,
  type RetconSuggestion,
  readDirection,
  readMove,
  type SimulationProposal,
} from "../story/simulation";
import { BEAT_LINK_KINDS, resolveRef, type Story } from "../story/story";
import { activeStory } from "../story/trash";
import { compactWriteSchema } from "../story/write-schema";
import { compileChronology } from "../time/chronology";
import { SUPPOSE } from "./edit-args";
import type { Complete } from "./runner";

/** The model that plays the characters and directs, and how it is called. */
export type SimulationModel = {
  readonly profile: BackendProfile;
  /** Laid over the profile's own. */
  readonly sampler?: Sampler | undefined;
  readonly stream?: boolean | undefined;
  readonly fetch?: Fetch | undefined;
  /** `send` by default. */
  readonly complete?: Complete | undefined;
};

export type SimulationInput = {
  /** What is about to happen. Without it, `sceneId` has to be placed. */
  readonly atEventId?: string | undefined;
  readonly sceneId?: string | undefined;
  readonly actorIds: readonly string[];
  /** What the characters can see of the moment. All of them are given it. */
  readonly situation?: string | undefined;
  /** For the Director alone. */
  readonly directorNotes?: string | undefined;
};

export type SimulationOptions = {
  readonly model: SimulationModel;
  /** Holds the stored requests. No story record is written to it. */
  readonly storage: StorageAdapter;
  /** Runs the world's rules on what the Director suggests. */
  readonly sandbox?: RuleSandbox | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly now?: (() => number) | undefined;
  readonly newId?: (() => string) | undefined;
};

export type SimulationError =
  | ActorSimError
  /** Nobody to play, or more than one run may cost. */
  | {
      readonly kind: "actor_count";
      readonly path: "actors";
      readonly message: string;
    };

/** Why a call gave nothing. */
export type CallProblem =
  | ReplyProblem
  /** Its request couldn't be stored, so it wasn't sent. */
  | { readonly kind: "not_stored"; readonly message: string }
  | { readonly kind: "model"; readonly message: string }
  | { readonly kind: "cancelled"; readonly message: string };

/** A call as it went, for whoever looks into it. */
export type SimulationCall = {
  /** The stored request (`requests`); null when it couldn't be stored. */
  readonly requestId: string | null;
  /** What the model said, word for word; null when nothing came. */
  readonly reply: string | null;
};

export type PlayerResult = SimulationCall & {
  readonly actorId: string;
  /** All that the model was given of the story. */
  readonly context: ActorContext;
  readonly outcome:
    | { readonly ok: true; readonly move: PlayerMove }
    | { readonly ok: false; readonly problem: CallProblem };
};

export type DirectorResult = SimulationCall & {
  readonly board: DirectorBoard;
  /** Null when it answered. */
  readonly problem: CallProblem | null;
};

export type SimulationRun = {
  /**
   * `done`: there is a proposal. `failed`: no character answered, or the
   * Director didn't. `cancelled`: the signal ended it, and the rest is what
   * had come by then.
   */
  readonly status: "done" | "failed" | "cancelled";
  /** In the order they were asked for. */
  readonly players: readonly PlayerResult[];
  /** Null when it was never asked. */
  readonly director: DirectorResult | null;
  readonly proposal: SimulationProposal | null;
};

/** Each is a call that has to be paid for. */
export const MOST_ACTORS = 8;

export const PLAYER_PROMPT = `You play one character in a story, at one moment of it. You are told who they are and everything they have to go on.

Decide what they would honestly do next. Go by what they want and what they know, and by nothing else. Don't work toward a good story, and don't guess at what an author might be planning. If something isn't in what you are given, the character doesn't know it. They can suspect, misjudge and be wrong.

Answer with one JSON object and nothing around it, each value a string:
{"intent": what they are after right now, "action": what they do, "spokenOrInternal": what they say aloud, or think if they say nothing, "reasoning": why, from what they want and know, "wouldChangeMindIf": what they would have to learn or feel to act otherwise}`;

/** Made once: the schema is long and never changes. */
let directorPrompt: string | undefined;
export const directorSystemPrompt = (): string => {
  directorPrompt ??= `You are the narrative director of a story its author is still working out. Each character in this moment was played by someone who knew only what that character knows, so their moves are honest. You see those moves and the author's whole board, secrets included.

Propose what happens in the scene. Keep to each move: a character does what their player chose, for the reasons they gave. Where moves collide, decide how it comes out from how things stand. If the board needs a turn that no move gives, such as a fixed event nobody is heading for, don't make a character do it. Suggest a change upstream that would make them choose it: something they want, know or believe, or that happened to them. If a character has no move, don't decide for them.

Use what is on the board where it fits: what the reader is waiting for, what was set up, counts near a value that matters, arcs under way. None of it has to be used. The author's notes come first. Don't have a character know what they don't.

Answer with one JSON object and nothing around it:
{"summary": what happens and why it follows, in a few sentences,
"beats": [{"name": a few words, "summary": what happens, "purpose": what it does for the story, "learns": what the reader learns, "holdsBack": what is kept from the reader, "flashback": true only if it is told out of its time, "depicts": [event refs], "pressures": [drive refs], "reveals": [refs], "implies": [refs], "withholds": [refs], "plants": [refs], "paysOff": [refs], "reliesOn": [refs]}],
"retconSuggestions": [{"change": what to change upstream, "why": which turn it would make believable, "edit": the change itself}]}

Beats are in order, new ones only. Leave out fields that have nothing in them. A ref is a record's, exactly as the board gives it, such as "event:the-storm". Never make one up in a beat.
Suggest changes only where they earn their place, or none. An edit is an object with a list for each kind of record, each record under its "ref" with the fields to change. A ref that exists is changed and a new one is created. Lists replace, so give a list whole. "remove" takes a list of refs to take away. The lists and their fields, where ! marks one that is required:
${JSON.stringify(compactWriteSchema().properties)}`;
  return directorPrompt;
};

const isNumber = (value: JsonValue) => typeof value === "number";
const isTexts = (value: JsonValue) =>
  Array.isArray(value) && value.every((each) => typeof each === "string");
const isSettings = (value: JsonValue) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * All of a sampler that goes with these calls, and what each value may be. A
 * sampler is whatever the writer typed, and could give a call tools or other
 * text than it is meant to have, so what isn't here is left out: a new key has
 * to be added on purpose. How a reply is shaped isn't the sampler's to say
 * either, and the calls ask for their JSON in words, so `grammar` and
 * `response_format` stay out.
 */
export const SENT: Readonly<Record<string, (value: JsonValue) => boolean>> = {
  temperature: isNumber,
  top_p: isNumber,
  top_k: isNumber,
  top_a: isNumber,
  min_p: isNumber,
  typical_p: isNumber,
  seed: isNumber,
  stop: isTexts,
  presence_penalty: isNumber,
  frequency_penalty: isNumber,
  repeat_penalty: isNumber,
  repetition_penalty: isNumber,
  repeat_last_n: isNumber,
  mirostat: isNumber,
  mirostat_tau: isNumber,
  mirostat_eta: isNumber,
  dynatemp_range: isNumber,
  dynatemp_exponent: isNumber,
  dry_multiplier: isNumber,
  dry_base: isNumber,
  dry_allowed_length: isNumber,
  dry_penalty_last_n: isNumber,
  dry_sequence_breakers: isTexts,
  xtc_probability: isNumber,
  xtc_threshold: isNumber,
  samplers: isTexts,
  // OpenRouter's, read by the router and never by the model. Without the
  // first, a writer who allows only servers that keep nothing would have
  // their story sent to any. Without the second, one who turned thinking
  // down would pay for it.
  provider: isSettings,
  reasoning: isSettings,
};

const sent = (sampler: Sampler | undefined): Sampler =>
  Object.fromEntries(
    Object.entries(sampler ?? {}).filter(
      ([key, value]) =>
        value !== undefined && Object.hasOwn(SENT, key) && SENT[key]?.(value),
    ),
  );

/** The whole request: two messages, the sampler, and no way to anything else. */
function requestFor(
  model: SimulationModel,
  system: string,
  user: string,
): LlmRequest {
  const messages: TextMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  return buildRequest(
    { ...model.profile, sampler: sent(model.profile.sampler) },
    { kind: "chat", messages, tools: [] },
    { stream: model.stream ?? false, sampler: sent(model.sampler) },
  );
}

/** A Player's whole request. Of the story it holds `context` and no more. */
export const playerRequest = (
  model: SimulationModel,
  context: ActorContext,
): LlmRequest =>
  requestFor(model, PLAYER_PROMPT, actorContextLines(context).join("\n"));

export function directorRequest(
  model: SimulationModel,
  story: Story,
  board: DirectorBoard,
  players: readonly PlayerResult[],
): LlmRequest {
  const moves = players.flatMap(({ actorId, outcome }) => [
    "",
    `### ${describe(activeStory(story), { kind: "actor", id: actorId })}`,
    ...(outcome.ok
      ? moveLines(outcome.move)
      : ["No move came back. Leave what they would do open."]),
  ]);
  return requestFor(
    model,
    directorSystemPrompt(),
    ["# The board", "", ...directorBoardLines(board), "", "# The moves"]
      .concat(moves)
      .join("\n"),
  );
}

const moveLines = (move: PlayerMove): string[] =>
  (
    [
      ["Intent", move.intent],
      ["Action", move.action],
      ["Says or thinks", move.spokenOrInternal],
      ["Why", move.reasoning],
      ["Would act otherwise if", move.wouldChangeMindIf],
    ] as const
  ).flatMap(([head, text]) => (text === "" ? [] : [`${head}: ${text}`]));

const CANCELLED = {
  kind: "cancelled",
  message: "It was stopped before it answered.",
} as const satisfies CallProblem;

/**
 * Runs it on `story` as given. An error means that nothing was sent. `story`
 * should have its scenes' beats in it (`loadBeats`).
 */
export function simulate(
  story: Story,
  input: SimulationInput,
  options: SimulationOptions,
): ResultAsync<SimulationRun, SimulationError> {
  const live = activeStory(story);
  const actorIds = [
    ...new Set(
      input.actorIds.map((id) => resolveRef(live, { kind: "actor", id }).id),
    ),
  ];
  if (actorIds.length === 0 || actorIds.length > MOST_ACTORS)
    return errAsync({
      kind: "actor_count",
      path: "actors",
      message: `Name one to ${MOST_ACTORS} characters to play.`,
    });
  const chronology = compileChronology(live.timeline, []);
  const ready = momentOf(live, chronology, input).andThen((moment) =>
    ok(actorIds)
      .andThen((ids) => {
        const contexts: { actorId: string; context: ActorContext }[] = [];
        for (const actorId of ids) {
          const made = actorContextAt(live, moment, actorId, input.situation);
          if (made.isErr()) return err<never, ActorSimError>(made.error);
          contexts.push({ actorId, context: made.value });
        }
        return ok(contexts);
      })
      .map((contexts) => ({ moment, contexts })),
  );
  return ready.asyncAndThen(({ moment, contexts }) =>
    ResultAsync.fromSafePromise(
      play(story, { ...input, actorIds }, moment, contexts, options),
    ),
  );
}

async function play(
  story: Story,
  input: SimulationInput,
  moment: Moment,
  contexts: readonly { actorId: string; context: ActorContext }[],
  options: SimulationOptions,
): Promise<SimulationRun> {
  const { model, signal } = options;
  const stopped = () => signal?.aborted === true;
  const call = caller(story, input, options);

  const players = await Promise.all(
    contexts.map(async ({ actorId, context }): Promise<PlayerResult> => {
      const { answer, ...kept } = await call(playerRequest(model, context));
      const move = answer.andThen(readMove);
      return {
        actorId,
        context,
        ...kept,
        outcome: move.isOk()
          ? { ok: true, move: move.value }
          : { ok: false, problem: move.error },
      };
    }),
  );
  const none = { players, director: null, proposal: null };
  if (stopped()) return { status: "cancelled", ...none };
  if (!players.some(({ outcome }) => outcome.ok))
    return { status: "failed", ...none };
  return direct(story, input, moment, players, options);
}

/**
 * Asks the Director again over the moves there are, and no character. An
 * error means that nothing was sent.
 */
export function directAgain(
  story: Story,
  input: Omit<SimulationInput, "actorIds">,
  players: readonly PlayerResult[],
  options: SimulationOptions,
): ResultAsync<SimulationRun, SimulationError> {
  const live = activeStory(story);
  const asked = { ...input, actorIds: players.map(({ actorId }) => actorId) };
  if (!players.some(({ outcome }) => outcome.ok))
    return errAsync({
      kind: "actor_count",
      path: "actors",
      message: "No character has a move to direct.",
    });
  return momentOf(
    live,
    compileChronology(live.timeline, []),
    input,
  ).asyncAndThen((moment) =>
    ResultAsync.fromSafePromise(direct(story, asked, moment, players, options)),
  );
}

/** The Director's call over the moves, and the checks of what it suggests. */
async function direct(
  story: Story,
  input: SimulationInput,
  moment: Moment,
  players: readonly PlayerResult[],
  options: SimulationOptions,
): Promise<SimulationRun> {
  const { model, signal } = options;
  const stopped = () => signal?.aborted === true;
  const call = caller(story, input, options);
  const board = directorBoard(story, moment, input);
  const { answer, ...kept } = await call(
    directorRequest(model, story, board, players),
  );
  const draft = answer.andThen((reply) =>
    readDirection(reply, story, input.sceneId ?? null),
  );
  const director: DirectorResult = {
    ...kept,
    board,
    problem: draft.isErr() ? draft.error : null,
  };
  if (draft.isErr())
    return {
      status: stopped() ? "cancelled" : "failed",
      players,
      director,
      proposal: null,
    };
  const { retcons, ...proposed } = draft.value;
  const retconSuggestions: RetconSuggestion[] = [];
  // One after another, so that they don't take each other's time for rules.
  for (const retcon of retcons)
    retconSuggestions.push({
      ...retcon,
      check: stopped()
        ? { kind: "not_checked", reason: "The run was stopped." }
        : await checkEdit(story, retcon.edit, options),
    });
  return {
    status: stopped() ? "cancelled" : "done",
    players,
    director,
    proposal: { ...proposed, retconSuggestions },
  };
}

type Called = SimulationCall & {
  readonly answer: Result<Completion, CallProblem>;
};

/** Stores a request and sends it, and gives up on both once it is stopped. */
function caller(
  story: Story,
  { sceneId, atEventId = "" }: SimulationInput,
  { model, storage, signal, now, newId }: SimulationOptions,
): (request: LlmRequest) => Promise<Called> {
  const requests = createRequestStore(storage, {
    ...(now ? { now } : {}),
    ...(newId ? { newId } : {}),
  });
  const scene = story.scenes.find(({ id }) => id === sceneId);
  // A scene without a text goes by its own ID, as it does in the timeline.
  const documentId = scene?.documentId ?? scene?.id ?? atEventId;
  const nothing = (problem: CallProblem, requestId: string | null = null) => ({
    requestId,
    reply: null,
    answer: err(problem),
  });
  return async (request) => {
    if (signal?.aborted) return nothing(CANCELLED);
    const saved = await requests.save(
      assembled(request, documentId, scene !== undefined, model.profile),
      null,
      targetOf(model.profile),
    );
    if (saved.isErr())
      return nothing({
        kind: "not_stored",
        message:
          "Nothing was sent, because the request couldn't be saved on this device.",
      });
    const { id } = saved.value;
    const reply = await untilStopped(
      signal,
      (model.complete ?? send)(model.profile, request, {
        ...(signal ? { signal } : {}),
        ...(model.fetch ? { fetch: model.fetch } : {}),
      }),
    );
    if (reply === null || signal?.aborted) return nothing(CANCELLED, id);
    if (reply.isErr())
      return nothing({ kind: "model", message: reply.error.message }, id);
    return {
      requestId: id,
      reply: reply.value.text,
      answer: ok(reply.value),
    };
  };
}

/** The answer, or null once the signal aborts, however the call takes it. */
async function untilStopped(
  signal: AbortSignal | undefined,
  answer: PromiseLike<Result<Completion, LlmError>>,
): Promise<Result<Completion, LlmError> | null> {
  if (signal === undefined) return answer;
  const cut = Promise.withResolvers<null>();
  const stop = () => cut.resolve(null);
  signal.addEventListener("abort", stop, { once: true });
  if (signal.aborted) stop();
  try {
    return await Promise.race([answer, cut.promise]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/** The request in the shape every build reads back, with no text around it. */
function assembled(
  request: LlmRequest,
  documentId: string,
  inScene: boolean,
  { contextTokens }: BackendProfile,
): AssembledRequest {
  const messages = request.body.messages as TextMessage[];
  const used = inputTokens(request.body);
  return {
    documentId,
    request,
    breakdown: {
      layout: "chat",
      position: inScene
        ? { kind: "scene", scene: documentId }
        : { kind: "none" },
      window: {
        text: "",
        truncated: false,
        excludedSegments: [],
        minimum: 0,
        preferred: 0,
        available: 0,
        limitedBy: "document",
      },
      instruction: { text: messages.at(-1)?.content ?? "", writer: null },
      cards: [],
      budget: { limit: contextTokens ?? used, used, unit: "tokens" },
    },
  };
}

/** What a suggested edit would do, or why nothing can be said of it. */
async function checkEdit(
  story: Story,
  edit: JsonObject | null,
  { sandbox, signal }: SimulationOptions,
): Promise<RetconCheck> {
  const not = (reason: string): RetconCheck => ({
    kind: "not_checked",
    reason,
  });
  if (edit === null) return not("No edit was given with it.");
  const commands = SUPPOSE.parse(edit, "").andThen(({ write, remove }) =>
    supposedEdit(story, write, remove),
  );
  if (commands.isErr())
    return not(
      `The edit can't be made: ${commands.error
        .slice(0, 5)
        .map(({ path, message }) =>
          path === "" ? message : `${path}: ${message}`,
        )
        .join(" ")}`,
    );
  if (commands.value.length === 0)
    return not("The story already says what the edit says.");
  return evaluateCounterfactual(story, commands.value, {
    ...(sandbox ? { sandbox } : {}),
    ...(signal ? { signal } : {}),
  }).match(
    (diff): RetconCheck => ({ kind: "checked", diff }),
    ({ issues }) =>
      not(
        `The edit can't be made: ${issues.map(({ message }) => message).join(" ")}`,
      ),
  );
}

// ----------------------------------------------------------------- As lines

/** A proposed beat as `write` takes it. */
const beatAsWritten = (beat: ProposedBeat, sceneId: string | null) => ({
  ...(sceneId === null
    ? {}
    : { ref: formatRef({ kind: "beat", sceneId, id: beat.id }) }),
  ...Object.fromEntries(
    Object.entries({
      name: beat.name,
      summary: beat.summary,
      purpose: beat.purpose,
      learns: beat.learns,
      holdsBack: beat.holdsBack,
      flashback: beat.flashback,
      depicts: beat.depicts.map((id) => `event:${id}`),
      pressures: beat.pressures.map((id) => `drive:${id}`),
      ...Object.fromEntries(
        BEAT_LINK_KINDS.map((how) => [how, beat[how].map(formatRef)]),
      ),
    }).filter(([, value]) =>
      Array.isArray(value) ? value.length > 0 : Boolean(value),
    ),
  ),
});

/** The run for the co-author, with beats and edits as `write` takes them. */
export function simulationLines(story: Story, run: SimulationRun): string[] {
  const name = (id: string) =>
    describe(activeStory(story), { kind: "actor", id });
  const { proposal, director } = run;
  return [
    "Played out only: nothing was added to the story. If the writer wants any of it, save it with write.",
    ...(run.status === "cancelled"
      ? ["It was stopped before its end. This is what had come."]
      : []),
    ...run.players.flatMap(({ actorId, outcome }) => [
      "",
      `${name(actorId)}, knowing only what they know:`,
      ...(outcome.ok
        ? moveLines(outcome.move)
        : [`No move: ${outcome.problem.message}`]),
    ]),
    ...(proposal === null
      ? [
          "",
          director?.problem
            ? `The director gave no proposal: ${director.problem.message}`
            : "The director wasn't asked, so there is no proposal.",
        ]
      : [
          "",
          `The director's proposal: ${proposal.summary}`,
          ...(proposal.beats.length === 0
            ? []
            : [
                "",
                `Beats${proposal.sceneId === null ? ". They are for no scene yet, so each needs a ref in one" : ""}:`,
                ...proposal.beats.map((beat) =>
                  JSON.stringify(beatAsWritten(beat, proposal.sceneId)),
                ),
              ]),
          ...proposal.retconSuggestions.flatMap(
            ({ change, why, edit, check }, i) => [
              "",
              `Change upstream ${i + 1}: ${change}${why === "" ? "" : ` Why: ${why}`}`,
              ...(edit === null ? [] : [`Edit: ${JSON.stringify(edit)}`]),
              ...(check.kind === "checked"
                ? counterfactualLines(story, check.diff)
                : [`Not checked. ${check.reason}`]),
            ],
          ),
          ...(proposal.dropped.length === 0
            ? []
            : [
                "",
                "Left out of the director's answer:",
                ...proposal.dropped.map(
                  ({ path, said, reason }) => `- ${path} (${said}): ${reason}`,
                ),
              ]),
        ]),
  ];
}
