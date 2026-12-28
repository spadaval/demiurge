import { sameAgentScope, scratchpadScopeMismatch } from "../agent/scope";
import type { WorldRulesService } from "../story/rules";
/**
 * Talk pages as typed commands: start a topic, take a turn in it, resolve,
 * archive or reopen it, rename it, and raise one as a model. The model's
 * turns run through the story agent runner (`agent/runner.ts`), one agent
 * session per topic, scoped to the topic's scope. Each model message is
 * signed with the profile and model it ran on, the stored step whose answer
 * it is, and the steps of the run (its tool-call trace).
 *
 * Nothing here touches the DOM; the app's co-author
 * (`app/co-author-view.tsx`) and tests call the same commands.
 */

import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  ResultAsync,
} from "neverthrow";
import {
  type ContextPacket,
  packetText,
  type ScopeError,
  scopeName,
} from "../agent/context";
import { answersAll } from "../agent/conversation";
import {
  type AgentDefaultsStore,
  createAgentDefaultsStore,
  type SessionDefaults,
} from "../agent/defaults";
import {
  type NextTurnEdits,
  type NextTurnError,
  prepareNextTurn,
} from "../agent/next-turn";
import { type ModelBinding, toolAccess } from "../agent/profiles";
import type { ProseHost } from "../agent/prose-tools";
import {
  type AgentRecordError,
  type AgentSession,
  type AgentStep,
  type JoinedMessage,
  loadSessionLog,
  type SessionLog,
  type StepCall,
  type StopReason,
  stepRecordId,
} from "../agent/records";
import {
  type AgentError,
  type AgentEvent,
  type Complete,
  createAgentRunner,
  offeredTools,
  type RunOutcome,
  runOrigin,
} from "../agent/runner";
import type { ScriptHost } from "../agent/script-host";
import { mergeSampler } from "../llm/client";
import type { ChatMessage, Fetch, Sampler, ToolDefinition } from "../llm/types";
import { canonicalJson } from "../storage/canonical";
import type { ChangeOrigin } from "../storage/change-log";
import { describeStorageError } from "../storage/describe";
import { failure } from "../storage/internal";
import { recordedAs, rootStorage } from "../storage/origin";
import type { StorageAdapter, StorageError } from "../storage/types";
import { loadStory, type StoryStoreError } from "../story/store";
import type { Story } from "../story/story";
import {
  type LoadTopicError,
  listTopics,
  loadTopic,
  loadTopicRecord,
  type ModelAuthor,
  messageRecordId,
  type PendingTurn,
  saveTalk,
  subjectOf,
  TALK_RECORD_VERSION,
  type TalkMessage,
  type TalkRecordError,
  type Topic,
  type TopicLog,
  type TopicScope,
  type TopicStatus,
  type TurnCall,
  talkQueue,
  topicScopeShapeProblem,
  topicVersion,
} from "./records";
import {
  agentScope,
  findTopicPrompt,
  sameScope,
  TOPIC_PROMPT_HEADING,
  topicPrompt,
  topicScopeProblem,
} from "./scope";
import { subjectNow, turnContext } from "./turn-context";

/** The model topic turns run on, read at each turn. */
export type TalkModel = {
  binding: ModelBinding;
  /** The profile's label, as a model turn is signed: `Model · <label>`. */
  label: string;
};

export type TalkOptions = {
  storage: StorageAdapter;
  /** Save current writing for live context. Loading history or using a frozen excerpt skips this. */
  beforeContext?: () => Promise<Result<void, ScopeError>>;
  /** The model to use now; null when none is set up. */
  model: () => TalkModel | null;
  /**
   * What a topic's new agent session starts with: the profile defaults the
   * writer saved from the agent slip. Kept in memory when not given.
   */
  defaults?: AgentDefaultsStore;
  /** For the model calls; the global `fetch` by default. */
  fetch?: Fetch;
  /** Calls the model; the runner's default unless a test says. */
  complete?: Complete;
  /** The open editors a turn reads and edits prose under. */
  prose?: ProseHost;
  /** Runs the scripts the model writes. Without it, it can write none. */
  scripts?: ScriptHost;
  /** Runs the world's rules when the model checks the story. */
  rules?: WorldRulesService;
  /** Epoch milliseconds. */
  now?: () => number;
  /** A new topic's ID. */
  newId?: () => string;
};

export type TalkError =
  | LoadTopicError
  | AgentError
  | NextTurnError
  | StoryStoreError
  | ScopeError
  /** No model is set up to take the turn. */
  | { kind: "no_model" }
  /** Only an open topic takes turns. */
  | { kind: "topic_closed"; id: string; status: TopicStatus }
  /** A topic is named before anything is said in it. */
  | { kind: "no_title" }
  | { kind: "empty_message" }
  /** A turn is running in this topic. */
  | { kind: "turn_running"; id: string }
  /** The topic's last turn stopped before the model answered: resume it. */
  | { kind: "turn_stopped"; id: string; reason: TurnStop["reason"] }
  | { kind: "topic_exists"; id: string };

/** Why the model's turn stopped before it answered, when it did. */
export type TurnStop = {
  reason: StopReason | "unanswered";
  /** The failed model call's message, for `model_error`. */
  error: string | null;
};

export type TurnOutcome = SessionState & {
  /** The topic and its messages after the turn, as stored. */
  log: TopicLog;
  /**
   * `done`: the model answered, and its message is the last one. `stopped`:
   * see `stop`; `resume` goes on. `cancelled`: the writer stopped it.
   */
  status: RunOutcome["status"];
};

/** A topic as the sheet shows it: its messages, and a turn left stopped. */
type SessionState = {
  /** An existing session overrides the profile model, or inherits it (null). */
  sessionModel?: string | null;
  stop: TurnStop | null;
  /** Read alongside the topic even on a device without a model profile. */
  scratchpad?: { history: readonly ChatMessage[]; model?: string };
};
export type TopicView = TopicLog & SessionState;

/** Only the topic and messages travel in the stored log. */
function turnOutcome(
  { topic, messages, ...state }: TopicView,
  status: RunOutcome["status"],
): TurnOutcome {
  return { log: { topic, messages }, status, ...state };
}

function wrongConversation(): TalkError {
  return {
    kind: "invalid_scope",
    message:
      "The saved conversation belongs to a different subject or excerpt. Start another one.",
  };
}

/** The newest message of the writer's that the session's last run has. */
function answeredMessage(session: AgentSession): string | undefined {
  const run = session.runs.at(-1);
  return run?.joined?.at(-1)?.messageId ?? run?.messageId;
}

/** Whether the writer said something in the pending turn that it lacks. */
const addedSince = ({ pending }: Topic, session: AgentSession): boolean => {
  const answered = answeredMessage(session);
  return (
    pending !== undefined &&
    answered !== undefined &&
    session.runs.length === pending.run &&
    pending.messageId > answered
  );
};

/** Whether the session's last run is the one the pending question began. */
const isPendingRun = (pending: PendingTurn, session: AgentSession): boolean =>
  session.runs.length === pending.run &&
  session.runs.at(-1)?.messageId === firstPending(pending);

const firstPending = ({ first, messageId }: PendingTurn): string =>
  first ?? messageId;

/** The messages said before the pending turn. */
const saidBefore = (
  messages: readonly TalkMessage[],
  pending: PendingTurn | undefined,
) =>
  pending
    ? messages.filter(({ id }) => id < firstPending(pending))
    : [...messages];

/** What the writer has said in the pending turn, in order. */
const saidInTurn = (
  messages: readonly TalkMessage[],
  pending: PendingTurn | undefined,
) =>
  messages.filter(
    ({ id, author }) =>
      pending && author.kind === "human" && id >= firstPending(pending),
  );

/** Whether the last run ended with an answer to all the writer said in it. */
const hasAnswer = (session: AgentSession, steps: readonly AgentStep[]) =>
  session.runs.at(-1)?.endedByRemoval || answersAll(session.runs, steps);

/**
 * True when `session` went on after the point `topic` is at: Versions brought
 * back an earlier topic, while agent sessions stay as they are
 * (docs/rebuild/history.md). Its later turns are no part of this topic. A
 * turn saves its question with the topic before it runs, so a run whose
 * question the topic lacks can only come from there.
 */
function outgrown(topic: Topic, session: AgentSession): boolean {
  const question = answeredMessage(session);
  return (
    question !== undefined &&
    question > messageRecordId(topic.id, topic.messages)
  );
}

/**
 * True when two devices both replied while apart: combining kept what both
 * said, which no session has seen, and left the topic without one
 * (`sync/combine/talk.ts`). Any other topic without a session has only the
 * message it was raised with. The session it had, if it is here, is left as
 * it is.
 */
const isCombined = ({ session, messages }: Topic) =>
  session === null && messages > 1;

const changedMeanwhile = (): TalkError => ({
  kind: "invalid_scope",
  message: "This conversation changed. Open it again and retry.",
});

function providerHistory(session: AgentSession | null) {
  return session?.messages.filter((m) => m.role !== "system") ?? [];
}

/** What a running turn reports, as the agent runner reports it. */
export type TurnOptions = {
  signal?: AbortSignal;
  onEvent?: (event: AgentEvent) => void;
  /**
   * Called once the question is stored, and never if it wasn't. It can then
   * be shown and renamed before its reply arrives.
   */
  onStored?: (topic: Topic, message: TalkMessage) => void;
  /**
   * What a message sent with `start` or `send` is about, when that isn't the
   * topic's scope. The co-author is given the context of this instead.
   */
  about?: TopicScope;
  /**
   * The writer's edits from the next-turn slip, sent with the message
   * (`agent/next-turn.ts`), applied before the message is stored. A system
   * prompt saved as the profile default is saved without this topic's own
   * part (`profilePrompt`).
   */
  edits?: NextTurnEdits;
};

/**
 * What a topic's next turn would send before the writer's edits, for the
 * next-turn slip: the session's prompt, model and sampler (or what a new
 * session would start with), the profile's, and the context packet.
 */
export type NextTurnRequest = {
  tools: ToolDefinition[];
  systemPrompt: string;
  /** The model the session asks for in place of the profile's, or null. */
  model: string | null;
  /** The profile's own model, or null when it names none. */
  profileModel: string | null;
  /** What the session lays over `profileSampler`. */
  sampler: Sampler;
  /** The profile's sampler with the talk binding's laid over it. */
  profileSampler: Sampler;
  packet: ContextPacket;
  history: readonly ChatMessage[];
};

/** A topic not stored yet: its title and scope, as the writer has them. */
export type UnsentTopic = { title: string; scope: TopicScope };

export type NewTopic = {
  /** Defaults to one from `newId`. */
  id?: string;
  title: string;
  scope: TopicScope;
  /** The writer's first message. */
  message: string;
};

export type RaisedTopic = {
  id?: string;
  title: string;
  scope: TopicScope;
  /** The model's first message, saying why it raised the topic. */
  body: string;
  author: ModelAuthor;
  calls?: TurnCall[];
};

export interface Talk {
  /** Every topic, newest first. */
  list(): ResultAsync<Topic[], TalkError>;
  /** A topic, its messages, and whether its last turn stopped. */
  load(id: string): ResultAsync<TopicView, TalkError>;
  /**
   * Starts a topic with the writer's first message and runs the model's
   * turn. Nothing is stored unless the title, message, scope and model are
   * all there.
   */
  start(
    topic: NewTopic,
    run?: TurnOptions,
  ): ResultAsync<TurnOutcome, TalkError>;
  /** The writer's next message in an open topic, and the model's turn. */
  send(
    id: string,
    message: string,
    run?: TurnOptions,
  ): ResultAsync<TurnOutcome, TalkError>;
  /**
   * Adds a message to the turn running in a topic. The model gets it with the
   * results of the calls it is making, and answers it in the same turn. Null,
   * with nothing stored, when no turn is there to take it: `send` it then.
   * `about` is as in `TurnOptions`.
   */
  add(
    id: string,
    message: string,
    about?: TopicScope,
  ): ResultAsync<TalkMessage | null, TalkError>;
  /** Goes on with a turn that stopped (a failed call, the step limit). */
  resume(id: string, run?: TurnOptions): ResultAsync<TurnOutcome, TalkError>;
  rename(id: string, title: string): ResultAsync<Topic, TalkError>;
  /** Resolves, archives or reopens a topic. */
  setStatus(id: string, status: TopicStatus): ResultAsync<Topic, TalkError>;
  /** A topic the model starts, for the World inbox. Runs no turn. */
  raise(topic: RaisedTopic): ResultAsync<TopicLog, TalkError>;
  /**
   * What topic `id`'s next turn would send. `unsent` describes the topic
   * when it isn't stored yet (a new topic before its first Send). `about` is
   * as in `TurnOptions`.
   */
  nextTurn(
    id: string,
    unsent?: UnsentTopic,
    about?: TopicScope,
  ): ResultAsync<NextTurnRequest, TalkError>;
}

/** The agent session a topic's turns run in. */
export const topicSessionId = (topic: string) => `talk-${topic}`;

/**
 * What a "Profile default" edit of a topic session's prompt saves: the
 * edited prompt without the topic's own part (`topicPrompt`, found in
 * `before`, the session's prompt before the edit, by `findTopicPrompt`), so
 * the next topic gets its own part and not this one's. Everything the
 * writer wrote is kept, before or after the part. Err when the part can't
 * be told from the writer's own text: the writer changed it in this edit,
 * or `before` has its heading and no part of its shape.
 */
export function profilePrompt(
  edited: string,
  before: string,
  scope: TopicScope,
): Result<string, string> {
  const refused = err(
    `The prompt can't be saved as the profile default with this topic's own part (under "${TOPIC_PROMPT_HEADING}") changed. Keep that part as it is, or keep the edit for this session.`,
  );
  const part = findTopicPrompt(before, scope);
  if (part === null) {
    return before.includes(TOPIC_PROMPT_HEADING) ? refused : ok(edited);
  }
  const at = lineIndex(edited, part);
  if (at === -1) return refused;
  // The part goes with the newlines around it. The writer's text on both
  // sides stays, joined as the text after the part was set off from it.
  const left = edited.slice(0, at).replace(/\n+$/, "");
  const after = edited.slice(at + part.length);
  const right = after.replace(/^\n+/, "");
  const between = after.slice(0, after.length - right.length);
  return ok(left === "" ? right : right === "" ? left : left + between + right);
}

/** Where `part` last stands on lines of its own in `text`; -1 if nowhere. */
function lineIndex(text: string, part: string): number {
  for (
    let at = text.lastIndexOf(part);
    at !== -1;
    at = at === 0 ? -1 : text.lastIndexOf(part, at - 1)
  ) {
    const end = at + part.length;
    if (
      (at === 0 || text[at - 1] === "\n") &&
      (end === text.length || text[end] === "\n")
    ) {
      return at;
    }
  }
  return -1;
}

/** Saves a topic session's prompt default as `strip` leaves it. */
const topicDefaults = (
  store: AgentDefaultsStore,
  strip: (prompt: string) => Result<string, string>,
): AgentDefaultsStore => ({
  get: (profile, role) => store.get(profile, role),
  save: (profile, role, changes) => {
    if (changes.systemPrompt === undefined) {
      return store.save(profile, role, changes);
    }
    return strip(changes.systemPrompt).andThen((systemPrompt) =>
      store.save(profile, role, { ...changes, systemPrompt }),
    );
  },
  subscribe: store.subscribe,
});

/** Defaults kept for this talk service only, when the app gives none. */
function memoryDefaults(): AgentDefaultsStore {
  const items = new Map<string, string>();
  return createAgentDefaultsStore(
    {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => void items.set(key, value),
    },
    "talk",
  );
}

/** A call's one-line summary, for the turn's fold line. */
function turnCall({ call, result }: StepCall): TurnCall {
  const summary = result.ok
    ? (result.lines.find((line) => line.trim() !== "") ?? "Done")
    : result.error.message;
  return { name: call.function.name, ok: result.ok, summary: summary.trim() };
}

/** The model's text across a run's steps, in order. */
function runText(steps: readonly AgentStep[]): string {
  return steps
    .flatMap((step) =>
      step.response.ok && !step.summary
        ? [step.response.completion.text.trim()]
        : [],
    )
    .filter((text) => text !== "")
    .join("\n\n");
}

// Shared by every Talk instance on an adapter.
const adapterRuns = new WeakMap<StorageAdapter, Set<string>>();

export function createTalk(options: TalkOptions): Talk {
  const { storage } = options;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const defaults = options.defaults ?? memoryDefaults();
  const running = adapterRuns.get(rootStorage(storage)) ?? new Set<string>();
  adapterRuns.set(rootStorage(storage), running);

  /** Runs `work` unless a turn of `id` is running. */
  function exclusive(
    id: string,
    work: () => Promise<Result<TurnOutcome, TalkError>>,
  ): ResultAsync<TurnOutcome, TalkError> {
    if (running.has(id)) {
      return new ResultAsync(
        Promise.resolve(err({ kind: "turn_running" as const, id })),
      );
    }
    running.add(id);
    return new ResultAsync(
      work().finally(() => {
        running.delete(id);
      }),
    );
  }

  const runner = (model: TalkModel) =>
    createAgentRunner({
      storage,
      // Topics run as `plan` sessions; `prose` is bound to the same model so
      // the bindings are whole, and is never used here.
      bindings: { plan: model.binding, prose: model.binding },
      now,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...(options.complete === undefined ? {} : { complete: options.complete }),
      ...(options.prose === undefined ? {} : { prose: options.prose }),
      ...(options.scripts === undefined ? {} : { scripts: options.scripts }),
      ...(options.rules === undefined ? {} : { rules: options.rules }),
    });

  // Use the same session snapshot for the stop reason and the disclosure.
  // Preparing an editable next request is a separate, optional operation.
  async function sessionState(
    topic: Topic,
  ): Promise<Result<SessionState, TalkError>> {
    if (topic.session === null) return ok({ stop: null });
    const loaded = await loadLog(topic.session);
    if (loaded.isErr()) return err(loaded.error);
    if (!loaded.value) return ok({ stop: null });
    const { session, steps } = loaded.value;
    if (scratchpadScopeMismatch(topic.scope, session.scope))
      return err(wrongConversation());
    const state: SessionState = {
      stop: null,
      sessionModel: session.model ?? null,
    };
    if (outgrown(topic, session)) return ok(state);
    if (topic.scope.kind === "scratchpad")
      state.scratchpad = {
        history: providerHistory(session),
        ...(session.model === undefined ? {} : { model: session.model }),
      };
    const { next, stopped } = session;
    if (next === "user" || stopped === null) return ok(state);
    let error: string | null = null;
    const last = steps.at(-1);
    if (stopped === "model_error" && last && !last.response.ok)
      error = last.response.error.message;
    return ok({ ...state, stop: { reason: stopped, error } });
  }

  /**
   * Reads topic `id` as stored (null when it isn't), applies `change`, and
   * saves the topic with the messages it adds, as one write, with no other
   * write of a discussion in between, nor a sync (`talkQueue`). `change`
   * returning null writes nothing.
   */
  function commit(
    id: string,
    change: (
      stored: Topic | null,
    ) => Result<{ topic: Topic; messages: TalkMessage[] } | null, TalkError>,
    /** Who changes it; the writer unless said. */
    by: ChangeOrigin = { who: "writer" },
    /** Told once the change is stored, even if storage then reports an error. */
    onLanded?: (topic: Topic) => void,
  ): Promise<Result<Topic | null, TalkError>> {
    const work = async (): Promise<Result<Topic | null, TalkError>> => {
      const stored = await loadTopicRecord(storage, id);
      if (stored.isErr()) return err(stored.error);
      const changed = change(stored.value);
      if (changed.isErr()) return err(changed.error);
      if (changed.value === null) return ok(stored.value);
      const { topic, messages } = changed.value;
      const { session } = topic;
      const saved = await saveTalk(
        recordedAs(storage, {
          ...by,
          why: {
            topic: id,
            ...(session === null ? {} : { session }),
            ...by.why,
          },
        }),
        topic,
        messages,
      );
      if (saved.isOk()) {
        onLanded?.(topic);
        return ok(topic);
      }
      // The write may have gone through and only its answer been lost.
      const now = onLanded ? await loadTopicRecord(storage, id) : null;
      if (now?.isOk() && canonicalJson(now.value) === canonicalJson(topic))
        onLanded?.(topic);
      return err(saved.error);
    };
    return Promise.resolve(
      talkQueue(
        storage,
        () => new ResultAsync(work()),
        (cause) => failure({ operation: "save" }, cause),
      ),
    );
  }

  /**
   * Records the model's answer to the session's last writer message as the
   * topic's next message, if that run finished with an answer and the topic
   * hasn't recorded it yet. The answer, its calls and its trace come from
   * the run's stored steps, so this can run again after a failed save, from
   * any later command, and records the answer exactly once.
   */
  async function recordAnswer(
    topicId: string,
    sessionId: string,
    model: TalkModel | null,
  ): Promise<Result<void, TalkError>> {
    const loaded = await loadLog(sessionId);
    if (loaded.isErr()) return err(loaded.error);
    if (loaded.value === null) return ok(undefined);
    const { session } = loaded.value;
    const run = session.runs.length;
    const steps = loaded.value.steps.filter((step) => step.run === run);
    // A run the writer cancelled, or one still going, has no answer.
    if (session.next !== "user" || run === 0 || !hasAnswer(session, steps))
      return ok(undefined);
    const stored = await loadTopicRecord(storage, topicId);
    if (stored.isErr()) return err(stored.error);
    if (
      stored.value === null ||
      // Combined with another device's reply since the question was asked. It
      // is still there, and is asked again with all that was said.
      stored.value.session !== session.id ||
      stored.value.answered >= run ||
      outgrown(stored.value, session) ||
      // The writer has added something that it doesn't answer yet.
      addedSince(stored.value, session)
    ) {
      return ok(undefined);
    }
    // A partially restored topic must not absorb a reply from a different excerpt.
    if (scratchpadScopeMismatch(stored.value.scope, session.scope))
      return err(wrongConversation());
    if (stored.value.pending && !isPendingRun(stored.value.pending, session))
      return err({
        kind: "invalid_scope",
        message:
          "The finished answer does not match this saved question. Restore a consistent backup before retrying.",
      });
    const final = steps.filter((step) => !step.summary).at(-1);
    const request = final?.request;
    const sameProfile =
      model !== null && request?.profile === model.binding.profile.name;
    const sentModel = request?.body.model;
    const author: ModelAuthor = {
      kind: "model",
      profile: sameProfile ? model.label : (request?.profile ?? ""),
      model: typeof sentModel === "string" ? sentModel : "",
      session: session.id,
      requestId:
        final === undefined ? null : stepRecordId(session.id, final.index),
      trace: steps.map((step) => stepRecordId(session.id, step.index)),
    };
    const at = now();
    const done = await commit(
      topicId,
      (topic) => {
        // Recorded meanwhile, by another command.
        if (topic === null || topic.answered >= run) return ok(null);
        // Combined, or taken back, while the steps were read.
        if (topic.session !== session.id || outgrown(topic, session))
          return ok(null);
        if (addedSince(topic, session)) return ok(null);
        if (scratchpadScopeMismatch(topic.scope, session.scope))
          return err(wrongConversation());
        const index = topic.messages + 1;
        const message: TalkMessage = {
          version: TALK_RECORD_VERSION,
          id: messageRecordId(topicId, index),
          topic: topicId,
          index,
          author,
          body: runText(steps),
          ...(session.runs.at(-1)?.endedByRemoval
            ? { endedByRemoval: true }
            : {}),
          calls: steps.flatMap((step) => step.calls.map(turnCall)),
          createdAt: at,
        };
        const { pending: _pending, ...answered } = topic;
        return ok({
          topic: { ...answered, messages: index, answered: run, updatedAt: at },
          messages: [message],
        });
        // The answer is part of the run that gave it.
      },
      runOrigin(sessionId, run),
    );
    return done.map(() => undefined);
  }

  /** Records an answer left unrecorded, if the topic has a session. */
  async function reconcile(
    topic: Topic,
    model: TalkModel | null,
  ): Promise<Result<void, TalkError>> {
    return topic.session === null
      ? ok(undefined)
      : recordAnswer(topic.id, topic.session, model);
  }

  async function view(id: string): Promise<Result<TopicView, TalkError>> {
    const log = await loadTopic(storage, id);
    if (log.isErr()) return err(log.error);
    const state = await sessionState(log.value.topic);
    if (state.isErr()) return err(state.error);
    const { topic, messages } = log.value;
    return ok({
      ...log.value,
      // Without a session here to go on in, the next one takes these up.
      ...(topic.scope.kind === "scratchpad"
        ? {
            scratchpad: {
              history: history(topic, saidBefore(messages, topic.pending)),
            },
          }
        : {}),
      ...state.value,
      stop:
        state.value.stop ??
        (log.value.topic.pending
          ? { reason: "unanswered", error: null }
          : null),
    });
  }

  /** Records the model's answer when the run is done, and reports the turn. */
  async function finish(
    topicId: string,
    model: TalkModel,
    outcome: RunOutcome,
    run: TurnOptions,
  ): Promise<Result<TurnOutcome, TalkError>> {
    if (outcome.status === "done") {
      const recorded = await recordAnswer(topicId, outcome.session.id, model);
      if (recorded.isErr()) return err(recorded.error);
      // The writer added something just as the model finished: it goes on.
      const topic = await loadTopicRecord(storage, topicId);
      if (topic.isErr()) return err(topic.error);
      if (topic.value && addedSince(topic.value, outcome.session))
        return recover(topicId, model, run);
    }
    const shown = await view(topicId);
    if (shown.isErr()) return err(shown.error);
    return ok(turnOutcome(shown.value, outcome.status));
  }

  /**
   * The topic's turns so far, as the conversation a new session takes up.
   * The contexts they were sent with are in the old one, so in a topic whose
   * messages aren't all about one thing, each says what it was about.
   */
  const history = (
    topic: Pick<Topic, "scope">,
    messages: readonly TalkMessage[],
  ): ChatMessage[] => {
    const several = messages.some(({ about }) => about !== undefined);
    return messages.map((message) =>
      message.author.kind === "human"
        ? {
            role: "user",
            content: several
              ? `(About ${scopeName(agentScope(subjectOf(topic, message)))})\n\n${message.body}`
              : message.body,
          }
        : { role: "assistant", content: message.body },
    );
  };

  /**
   * Stores the writer's message (and the topic, with its session) and runs
   * the model's turn. `fresh` is the topic to store when none is stored yet.
   */
  async function take(
    fresh: Topic,
    text: string,
    model: TalkModel,
    run: TurnOptions,
  ): Promise<Result<TurnOutcome, TalkError>> {
    const agent = runner(model);
    const id = fresh.id;
    const { edits, onStored, about: asked, ...options } = run;
    const own = ownSubject(fresh.scope, asked);
    if (own.isErr()) return err(own.error);
    const about = own.value;
    const subject = subjectOf(fresh, { about });
    // Check before creating a session, applying defaults or consuming the draft.
    // A failed first topic write may already have saved its empty session.
    const existing = await loadSession(fresh.session ?? topicSessionId(id));
    if (existing.isErr()) return err(existing.error);
    const before = await saidIn(id);
    if (before.isErr()) return err(before.error);
    const prepared = await optionsForContext(subject);
    if (prepared.isErr()) return err(prepared.error);
    const packet =
      edits?.context === undefined
        ? await turnContext(
            storage,
            fresh.scope,
            subject,
            trashBefore(fresh, existing.value),
          )
        : ok(edits.context.packet);
    if (packet.isErr()) return err(packet.error);
    const context = edits?.context ?? {
      packet: packet.value,
      text: packetText(packet.value),
    };
    const allowed = samePacket(subject, context.packet).andThen(() =>
      sameSubject(fresh, existing.value, before.value),
    );
    if (allowed.isErr()) return err(allowed.error);
    // An unused one that an earlier build kept whole is left as it is.
    const usable = existing.value?.whole ? null : existing.value;
    let session = usable?.id ?? fresh.session;
    if (session === null) {
      const story = await loadStory(storage);
      if (story.isErr()) return err(story.error);
      const sessionId = existing.value
        ? `${topicSessionId(id)}-${newId()}`
        : topicSessionId(id);
      const started = await agent.start({
        id: sessionId,
        role: "plan",
        scope: agentScope(fresh.scope),
        ...newSession(model, story.value, fresh.title, fresh.scope),
        // What was said before the first turn (a raised topic's opening).
        history: history(fresh, before.value),
      });
      if (started.isErr()) return err(started.error);
      session = sessionId;
    }
    const sessionId = session;
    // A failed first save may leave an unused session. Only refresh its
    // generated topic section; authored instructions and overrides stay.
    if (
      usable &&
      fresh.messages === 0 &&
      usable.runs.length === 0 &&
      usable.steps === 0
    ) {
      const story = await loadStory(storage);
      if (story.isErr()) return err(story.error);
      const before = findTopicPrompt(usable.systemPrompt, fresh.scope);
      const after = topicPrompt(story.value, fresh.title, fresh.scope);
      if (before !== null && before !== after) {
        const changed = await agent.configure(sessionId, {
          systemPrompt: usable.systemPrompt.replace(before, () => after),
        });
        if (changed.isErr()) return err(changed.error);
      }
    }
    // The writer's edits are applied before their message is stored, so a
    // refused default or session change stores nothing and can be sent again.
    if (edits !== undefined && Object.keys(edits).length > 0) {
      const prepared = await prepare(sessionId, fresh, model, edits);
      if (prepared.isErr()) return err(prepared.error);
    }
    const preparedSession = await loadSession(sessionId);
    if (preparedSession.isErr()) return err(preparedSession.error);
    if (preparedSession.value === null)
      return err({ kind: "no_session", id: sessionId });
    const nextRun = preparedSession.value.runs.length + 1;
    const request = {
      systemPrompt: preparedSession.value.systemPrompt,
      model: preparedSession.value.model ?? null,
      sampler: preparedSession.value.sampler ?? null,
    };
    const at = now();
    let savedMessage: TalkMessage | undefined;
    const store = (stored: Topic | null) => {
      // The session was chosen for the topic as it was read.
      if (
        stored &&
        (stored.session !== fresh.session || stored.messages !== fresh.messages)
      )
        return err(changedMeanwhile());
      const base = stored ?? fresh;
      const index = base.messages + 1;
      const message: TalkMessage = {
        version: TALK_RECORD_VERSION,
        id: messageRecordId(id, index),
        topic: id,
        index,
        author: { kind: "human" },
        ...(about === undefined ? {} : { about }),
        body: text,
        calls: [],
        createdAt: at,
      };
      savedMessage = message;
      return ok({
        topic: {
          ...base,
          session: sessionId,
          messages: index,
          updatedAt: at,
          pending: {
            messageId: message.id,
            run: nextRun,
            request,
            context: {
              ...context,
              packet: { ...context.packet, scope: agentScope(base.scope) },
            },
          },
        },
        messages: [message],
      });
    };
    const saved = await commit(id, store, undefined, (topic) => {
      if (savedMessage) onStored?.(topic, savedMessage);
    });
    if (saved.isErr()) return err(saved.error);
    return recover(id, model, options);
  }

  async function optionsForContext(scope: TopicScope) {
    // An explicit excerpt is immutable. Preparing it must not touch the
    // current pad or require unrelated editors to save their writing.
    if (scope.kind === "scratchpad") return ok(undefined);
    return options.beforeContext ? options.beforeContext() : ok(undefined);
  }

  /** The messages of topic `id`; none when it isn't stored yet. */
  async function saidIn(id: string): Promise<Result<TalkMessage[], TalkError>> {
    const log = await loadTopic(storage, id);
    if (log.isOk()) return ok(log.value.messages);
    return log.error.kind === "no_topic" ? ok([]) : err(log.error);
  }

  /** What a message says of its subject: nothing, when it is the topic's. */
  function ownSubject(
    scope: TopicScope,
    about: TopicScope | undefined,
  ): Result<TopicScope | undefined, TalkError> {
    if (about === undefined || sameScope(scope, about)) return ok(undefined);
    // A quote with no words would be found nowhere, and the scene called gone.
    const problem =
      topicScopeShapeProblem(about, topicVersion(about)) ??
      (about.kind === "passage" && about.quote.trim() === ""
        ? "The passage has no words."
        : undefined);
    return problem === undefined
      ? ok(structuredClone(about))
      : err({ kind: "invalid_scope", message: problem });
  }

  const samePacket = (
    subject: TopicScope,
    packet: ContextPacket,
  ): Result<void, TalkError> =>
    sameAgentScope(agentScope(subject), packet.scope)
      ? ok(undefined)
      : err({
          kind: "invalid_scope",
          message: "The request context belongs to a different subject.",
        });

  /**
   * Refuses to go on when the topic and its session aren't about the same
   * thing, or a Scratchpad topic's runs aren't about what its messages are, as
   * after a backup restored in part.
   */
  function sameSubject(
    topic: Topic,
    session: AgentSession | null,
    messages: readonly TalkMessage[],
  ): Result<void, TalkError> {
    if (
      session &&
      (!sameAgentScope(agentScope(topic.scope), session.scope) ||
        (topic.scope.kind === "scratchpad" &&
          session.runs.some(
            ({ messageId, context }) =>
              !sameAgentScope(
                agentScope(
                  subjectOf(
                    topic,
                    messages.find(({ id }) => id === messageId),
                  ),
                ),
                context.scope,
              ),
          )))
    )
      return err({
        kind: "invalid_scope",
        message:
          "The saved conversation belongs to a different excerpt or subject. Start another one.",
      });
    return ok(undefined);
  }

  /**
   * The context a message that joins a turn brings: that of its subject, if
   * nothing `said` before it in the turn was about that.
   */
  async function joinedContext(
    topic: Topic,
    said: readonly TalkMessage[],
    message: { about?: TopicScope | undefined },
  ): Promise<Result<Pick<JoinedMessage, "context">, TalkError>> {
    const subject = subjectOf(topic, message);
    if (said.some((each) => sameScope(subjectOf(topic, each), subject)))
      return ok({});
    const prepared = await optionsForContext(subject);
    if (prepared.isErr()) return err(prepared.error);
    // What went to Trash meanwhile is for the next message to say.
    return (await turnContext(storage, topic.scope, subject, undefined)).map(
      (context) => ({ context }),
    );
  }

  /** What was in Trash at the last message, for `turnContext`. */
  const trashBefore = (
    topic: Pick<Topic, "messages"> | null,
    session: AgentSession | null,
  ): readonly string[] | null | undefined =>
    session?.runs.at(-1)?.context.trash ??
    (session?.runs.length || topic?.messages ? null : undefined);

  /**
   * Topic `id`, with a session it can go on in. One whose session went on in
   * another version, that two devices both replied in, or whose session is on
   * the device that started it gets a session of its own, which takes up the
   * topic's messages. The other is left as it is, with that version's or
   * device's turns.
   */
  async function rejoin(id: string): Promise<Result<Topic, TalkError>> {
    const log = await loadTopic(storage, id);
    if (log.isErr()) return err(log.error);
    const { topic, messages } = log.value;
    const combined = isCombined(topic);
    if (topic.session === null && !combined) return ok(topic);
    const loaded = await loadSession(topic.session ?? topicSessionId(id));
    if (loaded.isErr()) return err(loaded.error);
    const old = loaded.value;
    const goesOn = !combined && old !== null && !outgrown(topic, old);
    if (goesOn && !old.whole) return ok(topic);
    const { pending } = topic;
    const nextId = `${topicSessionId(id)}-${newId()}`;
    const model = modelNow();
    if (model.isErr()) return err(model.error);
    if (goesOn) {
      const taken = await runner(model.value).takeUp(old.id, nextId, {
        unfinished: pending ? isPendingRun(pending, old) : old.next !== "user",
      });
      if (taken.isErr()) return err(taken.error);
      return rejoined(topic, nextId);
    }
    let start: SessionDefaults & Pick<AgentSession, "role" | "scope">;
    if (old)
      start = {
        role: old.role,
        scope: old.scope,
        systemPrompt: old.systemPrompt,
        ...(old.model === undefined ? {} : { model: old.model }),
        ...(old.sampler === undefined ? {} : { sampler: old.sampler }),
      };
    else {
      // The session is on another device: a session never leaves its own.
      const story = await loadStory(storage);
      if (story.isErr()) return err(story.error);
      start = {
        role: "plan",
        scope: agentScope(topic.scope),
        ...newSession(model.value, story.value, topic.title, topic.scope),
      };
    }
    const started = await runner(model.value).start({
      ...start,
      id: nextId,
      // A question still waiting for its answer is sent again as a turn.
      history: history(topic, saidBefore(messages, pending)),
    });
    return started.isErr() ? err(started.error) : rejoined(topic, nextId);
  }

  /** Stores that `topic`, as it was read, goes on in session `session`. */
  async function rejoined(
    topic: Topic,
    session: string,
  ): Promise<Result<Topic, TalkError>> {
    const saved = await commit(
      topic.id,
      (stored) => {
        const { pending } = stored ?? {};
        // The writer may have added to the turn meanwhile.
        if (
          stored?.session !== topic.session ||
          (stored.messages !== topic.messages &&
            !(
              pending &&
              topic.pending &&
              firstPending(pending) === firstPending(topic.pending)
            ))
        )
          return err(changedMeanwhile());
        return ok({
          topic: {
            ...stored,
            session,
            answered: 0,
            ...(pending ? { pending: { ...pending, run: 1 } } : {}),
          },
          messages: [],
        });
      },
      { who: "app", label: "rejoinTopic" },
    );
    if (saved.isErr()) return err(saved.error);
    return saved.value ? ok(saved.value) : err(changedMeanwhile());
  }

  /** Identity and run position, rather than text equality, decide what remains to do. */
  async function recover(
    id: string,
    model: TalkModel | null,
    run: TurnOptions,
  ): Promise<Result<TurnOutcome, TalkError>> {
    const stored = await loadTopicRecord(storage, id);
    if (stored.isErr()) return err(stored.error);
    if (!stored.value) return err({ kind: "no_topic", id });
    const topic = stored.value;
    // Attaching a finished answer is entirely local, including when no provider is configured.
    const reconciled = await reconcile(topic, model);
    if (reconciled.isErr()) return err(reconciled.error);
    const current = await rejoin(id);
    if (current.isErr()) return err(current.error);
    const loaded = await loadSession(
      current.value.session ?? topicSessionId(id),
    );
    if (loaded.isErr()) return err(loaded.error);
    if (!loaded.value)
      return err({ kind: "no_session", id: topicSessionId(id) });
    const session = loaded.value;
    // Read after the session: a message sent since joins the run by itself.
    const log = await loadTopic(storage, id);
    if (log.isErr()) return err(log.error);
    const { topic: currentTopic, messages } = log.value;
    if (
      currentTopic.session !== current.value.session ||
      !sameScope(currentTopic.scope, current.value.scope)
    )
      return err(changedMeanwhile());
    const { pending } = currentTopic;
    if (!pending && session.next === "user") {
      const shown = await view(id);
      if (shown.isErr()) return err(shown.error);
      return ok(turnOutcome(shown.value, "done"));
    }
    if (currentTopic.status !== "open")
      return err({ kind: "topic_closed", id, status: currentTopic.status });
    if (!model) return err({ kind: "no_model" });
    const same = (
      pending
        ? samePacket(currentTopic.scope, pending.context.packet)
        : ok<void, TalkError>(undefined)
    ).andThen(() => sameSubject(currentTopic, session, messages));
    if (same.isErr()) return err(same.error);
    /** What the writer said in the pending turn after message `after`. */
    const since = async (
      after: string,
    ): Promise<Result<JoinedMessage[], TalkError>> => {
      const said = saidInTurn(messages, pending);
      const joined: JoinedMessage[] = [];
      for (const [index, message] of said.entries()) {
        if (message.id <= after) continue;
        const brings = await joinedContext(
          currentTopic,
          said.slice(0, index),
          message,
        );
        if (brings.isErr()) return err(brings.error);
        joined.push({
          messageId: message.id,
          message: message.body,
          ...brings.value,
          at: message.createdAt,
        });
      }
      return ok(joined);
    };
    const agent = runner(model);
    if (
      pending &&
      (session.systemPrompt !== pending.request.systemPrompt ||
        (session.model ?? null) !== pending.request.model ||
        JSON.stringify(session.sampler ?? null) !==
          JSON.stringify(pending.request.sampler))
    ) {
      const configured = await agent.configure(session.id, pending.request);
      if (configured.isErr()) return err(configured.error);
    }
    let outcome: Result<RunOutcome, TalkError>;
    if (pending && session.runs.length < pending.run) {
      if (session.runs.length !== pending.run - 1 || session.next !== "user")
        return err({
          kind: "invalid_scope",
          message:
            "This turn no longer matches its saved session. Restore a consistent backup before retrying.",
        });
      const first = firstPending(pending);
      const message = messages.find(
        (m) => m.id === first && m.author.kind === "human",
      );
      if (!message)
        return err({
          kind: "invalid_scope",
          message:
            "The saved question is missing. Restore a consistent backup before retrying.",
        });
      const joined = await since(first);
      if (joined.isErr()) return err(joined.error);
      outcome = await agent.send(session.id, message.body, {
        ...run,
        context: {
          ...pending.context,
          // Its own subject again, which `pending` can't name.
          packet: {
            ...pending.context.packet,
            scope: agentScope(subjectOf(currentTopic, message)),
          },
        },
        messageId: first,
        joined: joined.value,
      });
    } else {
      if (pending && !isPendingRun(pending, session))
        return err({
          kind: "invalid_scope",
          message:
            "This turn no longer matches its saved run. Restore a consistent backup before retrying.",
        });
      const answered = answeredMessage(session);
      const joined = answered === undefined ? ok([]) : await since(answered);
      if (joined.isErr()) return err(joined.error);
      outcome = await agent.resume(session.id, {
        ...run,
        retryCancelled: !!pending,
        joined: joined.value,
      });
    }
    if (outcome.isErr()) return err(outcome.error);
    return finish(id, model, outcome.value, run);
  }

  let adding: Promise<unknown> = Promise.resolve();
  async function add(
    id: string,
    text: string,
    asked?: TopicScope,
  ): Promise<Result<TalkMessage | null, TalkError>> {
    const body = text.trim();
    if (body === "") return err({ kind: "empty_message" });
    // Its context is read first, so that messages reach the run in the order
    // they are stored in.
    const log = await loadTopic(storage, id);
    if (log.isErr())
      return log.error.kind === "no_topic" ? ok(null) : err(log.error);
    const { topic: read, messages } = log.value;
    if (!running.has(id) || !read.pending) return ok(null);
    const turn = firstPending(read.pending);
    const own = ownSubject(read.scope, asked);
    if (own.isErr()) return err(own.error);
    const about = own.value;
    const brings = await joinedContext(
      read,
      saidInTurn(messages, read.pending),
      { about },
    );
    if (brings.isErr()) return err(brings.error);
    let another = false;
    let message: TalkMessage | undefined;
    let given: ReturnType<ReturnType<typeof runner>["join"]> | undefined;
    const landed = await commit(
      id,
      (stored) => {
        // `pending` goes in the write that records the answer, so a message
        // stored while it is there is always seen by the turn (`finish`).
        if (!running.has(id) || !stored?.pending) return ok(null);
        another = firstPending(stored.pending) !== turn;
        if (another) return ok(null);
        if (stored.status !== "open")
          return err({ kind: "topic_closed", id, status: stored.status });
        const at = now();
        const index = stored.messages + 1;
        message = {
          version: TALK_RECORD_VERSION,
          id: messageRecordId(id, index),
          topic: id,
          index,
          author: { kind: "human" },
          ...(about === undefined ? {} : { about }),
          body,
          calls: [],
          createdAt: at,
        };
        return ok({
          topic: {
            ...stored,
            messages: index,
            updatedAt: at,
            pending: {
              ...stored.pending,
              first: firstPending(stored.pending),
              messageId: message.id,
            },
          },
          messages: [message],
        });
      },
      undefined,
      (topic) => {
        const model = options.model();
        if (!message || !model || topic.session === null) return;
        // Given before another message can be stored, so in their order.
        given = runner(model).join(topic.session, {
          messageId: message.id,
          message: body,
          ...brings.value,
          at: message.createdAt,
        });
      },
    );
    if (landed.isErr()) return err(landed.error);
    // The next turn began meanwhile, and may have been about something else.
    if (another) return add(id, text, asked);
    // Whether or not the run could still take it: when it is over, the turn
    // finds what it wasn't given in the topic, and goes on with that.
    await given;
    return ok(message ?? null);
  }

  /**
   * Saves what `edits` make the profile's default and changes session
   * `sessionId` for them (`prepareNextTurn`). A prompt default is saved
   * without topic `topic`'s own part.
   */
  async function prepare(
    sessionId: string,
    topic: Topic,
    model: TalkModel,
    edits: NextTurnEdits,
  ): Promise<Result<unknown, TalkError>> {
    const loaded = await loadSession(sessionId);
    if (loaded.isErr()) return err(loaded.error);
    const session = loaded.value;
    if (session === null) return err({ kind: "no_session", id: sessionId });
    return prepareNextTurn(
      {
        runner: runner(model),
        defaults: topicDefaults(defaults, (prompt) =>
          profilePrompt(prompt, session.systemPrompt, topic.scope),
        ),
        profile: model.binding.profile.name,
      },
      session,
      edits,
    );
  }

  /** What a topic's new session starts with: the profile's defaults. */
  function newSession(
    model: TalkModel,
    story: Story,
    title: string,
    scope: TopicScope,
  ): SessionDefaults {
    const saved = defaults.get(model.binding.profile.name, "plan");
    return {
      ...saved,
      systemPrompt: [saved.systemPrompt, topicPrompt(story, title, scope)].join(
        "\n\n",
      ),
    };
  }

  /** Session `id` and its steps, as stored; null when there is none. */
  async function loadLog(
    id: string,
  ): Promise<Result<SessionLog | null, TalkError>> {
    const log = await loadSessionLog(storage, id);
    if (log.isOk()) return ok(log.value);
    return log.error.kind === "no_session" ? ok(null) : err(log.error);
  }

  const loadSession = async (id: string) =>
    (await loadLog(id)).map((log) => log?.session ?? null);

  const modelNow = (): Result<TalkModel, TalkError> => {
    const model = options.model();
    return model === null ? err({ kind: "no_model" }) : ok(model);
  };

  /** Loads `id`, changes it with `change`, and saves it, in the topic's queue. */
  function update(
    id: string,
    change: (topic: Topic) => Result<Topic, TalkError>,
  ): ResultAsync<Topic, TalkError> {
    return new ResultAsync(
      commit(id, (stored) =>
        stored === null
          ? err({ kind: "no_topic", id })
          : change(stored).map((topic) => ({ topic, messages: [] })),
      ),
    ).andThen((topic) =>
      topic === null
        ? errAsync<Topic, TalkError>({ kind: "no_topic", id })
        : okAsync<Topic, TalkError>(topic),
    );
  }

  return {
    list: () => listTopics(storage).mapErr((e): TalkError => e),

    load: (id) =>
      new ResultAsync(
        (async (): Promise<Result<TopicView, TalkError>> => {
          // Best effort: a read-only tab can't record, and still reads.
          if (!running.has(id)) {
            const topic = await loadTopicRecord(storage, id);
            if (topic.isOk() && topic.value !== null) {
              await reconcile(topic.value, options.model());
            }
          }
          return view(id);
        })(),
      ),

    start(spec, run = {}) {
      const id = spec.id ?? newId();
      return exclusive(id, async () => {
        const title = spec.title.trim();
        const text = spec.message.trim();
        if (title === "") return err({ kind: "no_title" });
        if (text === "") return err({ kind: "empty_message" });
        const model = modelNow();
        if (model.isErr()) return err(model.error);
        const existing = await loadTopicRecord(storage, id);
        if (existing.isErr()) return err(existing.error);
        if (existing.value !== null) return err({ kind: "topic_exists", id });
        const story = await loadStory(storage);
        if (story.isErr()) return err(story.error);
        const problem = topicScopeProblem(story.value, spec.scope);
        if (problem !== undefined) {
          return err({ kind: "invalid_scope", message: problem });
        }
        const subject = await subjectNow(storage, story.value, spec.scope);
        if (subject.isErr()) return err(subject.error);
        if (subject.value !== null)
          return err({
            kind: "invalid_scope",
            message:
              "The passage changed or moved. Select it again to talk about it.",
          });
        const at = now();
        const topic: Topic = {
          version: topicVersion(spec.scope),
          id,
          title,
          scope: spec.scope,
          status: "open",
          startedBy: { kind: "human" },
          session: null,
          messages: 0,
          answered: 0,
          createdAt: at,
          updatedAt: at,
          closedAt: null,
        };
        return take(topic, text, model.value, run);
      });
    },

    send(id, message, run = {}) {
      return exclusive(id, async () => {
        const text = message.trim();
        if (text === "") return err({ kind: "empty_message" });
        const model = modelNow();
        if (model.isErr()) return err(model.error);
        const loaded = await loadTopicRecord(storage, id);
        if (loaded.isErr()) return err(loaded.error);
        if (loaded.value === null) return err({ kind: "no_topic", id });
        // An answer a failed save left out goes in before the next message.
        const reconciled = await reconcile(loaded.value, model.value);
        if (reconciled.isErr()) return err(reconciled.error);
        const stored = await rejoin(id);
        if (stored.isErr()) return err(stored.error);
        const topic = stored.value;
        if (topic.status !== "open") {
          return err({ kind: "topic_closed", id, status: topic.status });
        }
        if (topic.title.trim() === "") return err({ kind: "no_title" });
        const state = await sessionState(topic);
        if (state.isErr()) return err(state.error);
        if (state.value.stop !== null) {
          return err({
            kind: "turn_stopped",
            id,
            reason: state.value.stop.reason,
          });
        }
        if (topic.pending)
          return err({ kind: "turn_stopped", id, reason: "unanswered" });
        return take(topic, text, model.value, run);
      });
    },

    add(id, message, about) {
      // One after another: reading a context mustn't let a later one pass.
      const added = adding.then(() => add(id, message, about));
      adding = added.catch(() => undefined);
      return new ResultAsync(added);
    },

    resume(id, run = {}) {
      return exclusive(id, async () => {
        return recover(id, options.model(), run);
      });
    },

    rename: (id, title) =>
      update(id, (topic) => {
        const trimmed = title.trim();
        if (trimmed === "") return err({ kind: "no_title" });
        if (topic.status !== "open") {
          return err({ kind: "topic_closed", id, status: topic.status });
        }
        return ok({ ...topic, title: trimmed, updatedAt: now() });
      }),

    setStatus: (id, status) =>
      update(id, (topic) => {
        const at = now();
        return ok({
          ...topic,
          status,
          updatedAt: at,
          closedAt: status === "open" ? null : at,
        });
      }),

    nextTurn: (id, unsent, asked) =>
      new ResultAsync(
        (async (): Promise<Result<NextTurnRequest, TalkError>> => {
          const model = modelNow();
          if (model.isErr()) return err(model.error);
          const { profile, sampler: bound } = model.value.binding;
          const stored = await loadTopicRecord(storage, id);
          if (stored.isErr()) return err(stored.error);
          const topic = stored.value ?? unsent;
          if (topic === undefined) return err({ kind: "no_topic", id });
          // The topic's session, or the one a first turn left (see `take`).
          const session = await loadSession(
            stored.value?.session ?? topicSessionId(id),
          );
          if (session.isErr()) return err(session.error);
          if (
            session.value &&
            !sameAgentScope(agentScope(topic.scope), session.value.scope)
          )
            return err(wrongConversation());
          let start: {
            systemPrompt: string;
            model?: string;
            sampler?: Sampler;
          };
          if (session.value === null) {
            const story = await loadStory(storage);
            if (story.isErr()) return err(story.error);
            start = newSession(
              model.value,
              story.value,
              topic.title,
              topic.scope,
            );
          } else {
            start = session.value;
            if (
              !stored.value &&
              session.value.runs.length === 0 &&
              session.value.steps === 0
            ) {
              const story = await loadStory(storage);
              if (story.isErr()) return err(story.error);
              const before = findTopicPrompt(start.systemPrompt, topic.scope);
              if (before !== null)
                start = {
                  ...start,
                  systemPrompt: start.systemPrompt.replace(before, () =>
                    topicPrompt(story.value, topic.title, topic.scope),
                  ),
                };
            }
          }
          // Sending would first give it a session of its own (`rejoin`), or
          // its first one, which takes up what was said too (`take`).
          let past = providerHistory(session.value);
          if (
            stored.value &&
            (session.value === null ||
              isCombined(stored.value) ||
              outgrown(stored.value, session.value))
          ) {
            const log = await loadTopic(storage, id);
            if (log.isErr()) return err(log.error);
            past = history(stored.value, log.value.messages);
          }
          const own = ownSubject(topic.scope, asked);
          if (own.isErr()) return err(own.error);
          const subject = subjectOf(topic, { about: own.value });
          const prepared = await optionsForContext(subject);
          if (prepared.isErr()) return err(prepared.error);
          const packet = await turnContext(
            storage,
            topic.scope,
            subject,
            trashBefore(stored.value, session.value),
          );
          if (packet.isErr()) return err(packet.error);
          return ok({
            tools: offeredTools(
              toolAccess("plan", model.value.binding),
              options.scripts !== undefined,
            ).definitions,
            systemPrompt: start.systemPrompt,
            model: start.model ?? null,
            profileModel: profile.model ?? null,
            sampler: start.sampler ?? {},
            profileSampler: mergeSampler(profile.sampler, bound ?? {}),
            packet: packet.value,
            history: past,
          });
        })(),
      ),

    raise(spec) {
      const id = spec.id ?? newId();
      return new ResultAsync(
        (async (): Promise<Result<TopicLog, TalkError>> => {
          const title = spec.title.trim();
          if (title === "") return err({ kind: "no_title" });
          const story = await loadStory(storage);
          if (story.isErr()) return err(story.error);
          const problem = topicScopeProblem(story.value, spec.scope);
          if (problem !== undefined) {
            return err({ kind: "invalid_scope", message: problem });
          }
          const at = now();
          const { author } = spec;
          const topic: Topic = {
            version: topicVersion(spec.scope),
            id,
            title,
            scope: spec.scope,
            status: "open",
            startedBy: author,
            session: null,
            messages: 1,
            answered: 0,
            createdAt: at,
            updatedAt: at,
            closedAt: null,
          };
          const message: TalkMessage = {
            version: TALK_RECORD_VERSION,
            id: messageRecordId(id, 1),
            topic: id,
            index: 1,
            author,
            body: spec.body,
            calls: spec.calls ?? [],
            createdAt: at,
          };
          const saved = await commit(
            id,
            (stored) =>
              stored === null
                ? ok({ topic, messages: [message] })
                : err({ kind: "topic_exists", id }),
            {
              who: "agent",
              ...(author.session === null
                ? {}
                : { why: { session: author.session } }),
            },
          );
          if (saved.isErr()) return err(saved.error);
          return ok({ topic, messages: [message] });
        })(),
      );
    },
  };
}

/** A talk error as one sentence for the writer. */
export function describeTalkError(error: TalkError): string {
  switch (error.kind) {
    case "no_model":
      return "No model is set up. Set one up to talk with it.";
    case "topic_closed":
      return `This conversation is ${error.status}. Reopen it to go on.`;
    case "no_title":
      return "Name this conversation first.";
    case "empty_message":
      return "Write something to send.";
    case "turn_running":
    case "busy":
      return "The model is still answering here. Stop it or let it finish first.";
    case "turn_stopped":
      return "The model stopped before it answered. Try that again first.";
    case "topic_exists":
      return "This conversation is already saved.";
    case "invalid_scope":
      return error.message;
    case "no_topic":
      return "This conversation is no longer here.";
    case "no_session":
      return "This conversation can’t go on here: what the model was told isn’t on this device. Start a new one.";
    case "not_ready":
      return error.message;
    case "invalid_talk_record":
    case "invalid_agent_record":
      return `Part of this conversation can’t be read. ${error.message}`;
    case "not_found":
    case "read_only":
    case "failure":
      return describeStorageError(error);
    default:
      // Story errors: each says what went wrong.
      return error.message;
  }
}

export type { AgentRecordError, StorageError, TalkRecordError };
