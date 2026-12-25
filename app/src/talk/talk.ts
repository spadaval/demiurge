import { sameAgentScope, scratchpadScopeMismatch } from "../agent/scope";
/**
 * Talk pages as typed commands: start a topic, take a turn in it, resolve,
 * archive or reopen it, rename it, and raise one as a model. The model's
 * turns run through the story agent runner (`agent/runner.ts`), one agent
 * session per topic, scoped to the topic's scope. Each model message is
 * signed with the profile and model it ran on, the stored step whose answer
 * it is, and the steps of the run (its tool-call trace).
 *
 * Nothing here touches the DOM; the app's topic sheet (`app/topics.tsx`)
 * and tests call the same commands.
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
  type AgentScope,
  buildContextPacket,
  type ContextPacket,
  packetText,
  type ScopeError,
} from "../agent/context";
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
import type { ModelBinding } from "../agent/profiles";
import type { ProseHost } from "../agent/prose-tools";
import {
  type AgentRecordError,
  type AgentSession,
  type AgentStep,
  readSession,
  readStep,
  type StepCall,
  type StopReason,
  sessionRecordId,
  stepRecordId,
} from "../agent/records";
import {
  type AgentError,
  type AgentEvent,
  type Complete,
  createAgentRunner,
  type RunOptions,
  type RunOutcome,
  runOrigin,
} from "../agent/runner";
import type { ScriptHost } from "../agent/script-host";
import { mergeSampler } from "../llm/client";
import type { ChatMessage, Fetch, Sampler } from "../llm/types";
import { canonicalJson } from "../storage/canonical";
import type { ChangeOrigin } from "../storage/change-log";
import { describeStorageError } from "../storage/describe";
import { failure } from "../storage/internal";
import { recordedAs, rootStorage } from "../storage/origin";
import type { StorageAdapter, StorageError } from "../storage/types";
import { parseRef } from "../story/refs";
import { loadStory, type StoryStoreError } from "../story/store";
import { refExists, resolveRef, type Story } from "../story/story";
import { activeStory, inTrash, trashedDocuments } from "../story/trash";
import {
  type LoadTopicError,
  listTopics,
  loadTopic,
  loadTopicRecord,
  type ModelAuthor,
  messageRecordId,
  saveTalk,
  TALK_RECORD_VERSION,
  type TalkMessage,
  type TalkRecordError,
  type Topic,
  type TopicLog,
  type TopicScope,
  type TopicStatus,
  type TurnCall,
  talkQueue,
  topicVersion,
} from "./records";
import {
  agentScope,
  findTopicPrompt,
  passageStale,
  sameScope,
  TOPIC_PROMPT_HEADING,
  topicPrompt,
  topicScopeProblem,
} from "./scope";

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

export type TurnOutcome = {
  /** The topic and its messages after the turn, as stored. */
  log: TopicLog;
  /**
   * `done`: the model answered, and its message is the last one. `stopped`:
   * see `stop`; `resume` goes on. `cancelled`: the writer stopped it.
   */
  status: RunOutcome["status"];
  stop: TurnStop | null;
};

/** A topic as the sheet shows it: its messages, and a turn left stopped. */
type SessionState = {
  stop: TurnStop | null;
  /** Read alongside the topic even on a device without a model profile. */
  scratchpad?: { history: readonly ChatMessage[]; model?: string };
};
export type TopicView = TopicLog & SessionState;

function wrongConversation(): TalkError {
  return {
    kind: "invalid_scope",
    message:
      "The saved conversation belongs to a different subject or excerpt. Start a separate discussion.",
  };
}

/**
 * True when `session` went on after the point `topic` is at: Versions brought
 * back an earlier topic, while agent sessions stay as they are
 * (docs/rebuild/history.md). Its later turns are no part of this topic. A
 * turn saves its question with the topic before it runs, so a run whose
 * question the topic lacks can only come from there.
 */
function outgrown(topic: Topic, session: AgentSession): boolean {
  const question = session.runs.at(-1)?.messageId;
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
  message: "This discussion changed. Open it again and retry.",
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
  /** Goes on with a turn that stopped (a failed call, the step limit). */
  resume(id: string, run?: TurnOptions): ResultAsync<TurnOutcome, TalkError>;
  rename(id: string, title: string): ResultAsync<Topic, TalkError>;
  /** Resolves, archives or reopens a topic. */
  setStatus(id: string, status: TopicStatus): ResultAsync<Topic, TalkError>;
  /** A topic the model starts, for the World inbox. Runs no turn. */
  raise(topic: RaisedTopic): ResultAsync<TopicLog, TalkError>;
  /**
   * What topic `id`'s next turn would send. `unsent` describes the topic
   * when it isn't stored yet (a new topic before its first Send).
   */
  nextTurn(
    id: string,
    unsent?: UnsentTopic,
  ): ResultAsync<NextTurnRequest, TalkError>;
}

function detachedPassage(story: Story, scope: TopicScope): boolean {
  return (
    scope.kind === "passage" &&
    story.scenes.find((s) => s.id === scope.scene)?.documentId !==
      scope.documentId
  );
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
      step.response.ok ? [step.response.completion.text.trim()] : [],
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
  function exclusive<T>(
    id: string,
    work: () => Promise<Result<T, TalkError>>,
  ): ResultAsync<T, TalkError> {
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
    });

  // Use the same session snapshot for the stop reason and the disclosure.
  // Preparing an editable next request is a separate, optional operation.
  async function sessionState(
    topic: Topic,
  ): Promise<Result<SessionState, TalkError>> {
    if (topic.session === null) return ok({ stop: null });
    const loaded = await loadSession(topic.session);
    if (loaded.isErr()) return err(loaded.error);
    const session = loaded.value;
    if (!session) return ok({ stop: null });
    if (scratchpadScopeMismatch(topic.scope, session.scope))
      return err(wrongConversation());
    if (outgrown(topic, session)) return ok({ stop: null });
    const state: SessionState = { stop: null };
    if (topic.scope.kind === "scratchpad")
      state.scratchpad = {
        history: providerHistory(session),
        ...(session.model === undefined ? {} : { model: session.model }),
      };
    const { next, stopped, steps } = session;
    if (next === "user" || stopped === null) return ok(state);
    let error: string | null = null;
    if (stopped === "model_error" && steps > 0) {
      const step = await storage.agentRecords
        .load(stepRecordId(session.id, steps))
        .mapErr((e): TalkError => e)
        .andThen((r) => readStep(r).mapErr((e): TalkError => e));
      if (step.isOk() && !step.value.response.ok) {
        error = step.value.response.error.message;
      }
    }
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

  /** Every stored step of the session's writer message `run`, in order. */
  async function runSteps(
    session: AgentSession,
    run: number,
  ): Promise<Result<AgentStep[], TalkError>> {
    const steps: AgentStep[] = [];
    for (let index = session.steps; index > 0; index -= 1) {
      const loaded = await storage.agentRecords.load(
        stepRecordId(session.id, index),
      );
      if (loaded.isErr()) return err(loaded.error);
      const step = readStep(loaded.value);
      if (step.isErr()) return err(step.error);
      if (step.value.run < run) break;
      if (step.value.run === run) steps.unshift(step.value);
    }
    return ok(steps);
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
    const record = await storage.agentRecords.load(sessionRecordId(sessionId));
    if (record.isErr()) {
      return record.error.kind === "not_found"
        ? ok(undefined)
        : err(record.error);
    }
    const read = readSession(record.value);
    if (read.isErr()) return err(read.error);
    const session = read.value;
    const run = session.runs.length;
    const last = session.messages.at(-1);
    // A run the writer cancelled, or one still going, has no answer.
    if (
      session.next !== "user" ||
      run === 0 ||
      !(
        (last?.role === "assistant" && !("tool_calls" in last)) ||
        (last?.role === "tool" && session.runs.at(-1)?.endedByRemoval)
      )
    ) {
      return ok(undefined);
    }
    const stored = await loadTopicRecord(storage, topicId);
    if (stored.isErr()) return err(stored.error);
    if (
      stored.value === null ||
      // Combined with another device's reply since the question was asked. It
      // is still there, and is asked again with all that was said.
      stored.value.session !== session.id ||
      stored.value.answered >= run ||
      outgrown(stored.value, session)
    ) {
      return ok(undefined);
    }
    // A partially restored topic must not absorb a reply from a different excerpt.
    if (scratchpadScopeMismatch(stored.value.scope, session.scope))
      return err(wrongConversation());
    if (
      stored.value.pending &&
      (stored.value.pending.run !== run ||
        stored.value.pending.messageId !== session.runs.at(-1)?.messageId)
    )
      return err({
        kind: "invalid_scope",
        message:
          "The finished answer does not match this saved question. Restore a consistent backup before retrying.",
      });
    const steps = await runSteps(session, run);
    if (steps.isErr()) return err(steps.error);
    const final = steps.value.at(-1);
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
      trace: steps.value.map((step) => stepRecordId(session.id, step.index)),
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
        if (scratchpadScopeMismatch(topic.scope, session.scope))
          return err(wrongConversation());
        const index = topic.messages + 1;
        const message: TalkMessage = {
          version: TALK_RECORD_VERSION,
          id: messageRecordId(topicId, index),
          topic: topicId,
          index,
          author,
          body: runText(steps.value),
          ...(session.runs.at(-1)?.endedByRemoval
            ? { endedByRemoval: true }
            : {}),
          calls: steps.value.flatMap((step) => step.calls.map(turnCall)),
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
              history: history(
                messages.filter(({ id }) => id !== topic.pending?.messageId),
              ),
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
  ): Promise<Result<TurnOutcome, TalkError>> {
    if (outcome.status === "done") {
      const recorded = await recordAnswer(topicId, outcome.session.id, model);
      if (recorded.isErr()) return err(recorded.error);
    }
    const shown = await view(topicId);
    if (shown.isErr()) return err(shown.error);
    const { stop, ...log } = shown.value;
    return ok({ log, status: outcome.status, stop });
  }

  /** The topic's turns so far, as the conversation a new session takes up. */
  const history = (messages: readonly TalkMessage[]): ChatMessage[] =>
    messages.map((message) =>
      message.author.kind === "human"
        ? { role: "user", content: message.body }
        : { role: "assistant", content: message.body },
    );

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
    const { edits, onStored, ...options } = run;
    // Check before creating a session, applying defaults or consuming the draft.
    // A failed first topic write may already have saved its empty session.
    const existing = await loadSession(fresh.session ?? topicSessionId(id));
    if (existing.isErr()) return err(existing.error);
    const prepared = await optionsForContext(fresh.scope);
    if (prepared.isErr()) return err(prepared.error);
    const packet =
      edits?.context === undefined
        ? await buildContextPacket(storage, agentScope(fresh.scope))
        : ok(edits.context.packet);
    if (packet.isErr()) return err(packet.error);
    const context = edits?.context ?? {
      packet: packet.value,
      text: packetText(packet.value),
    };
    const allowed = await safeContext(fresh, existing.value, context.packet);
    if (allowed.isErr()) return err(allowed.error);
    let session = existing.value?.id ?? fresh.session;
    if (session === null) {
      const story = await loadStory(storage);
      if (story.isErr()) return err(story.error);
      // What was said before the first turn (a raised topic's opening).
      const earlier = await loadTopic(storage, id);
      const said = earlier.isOk()
        ? earlier.value.messages
        : earlier.error.kind === "no_topic"
          ? []
          : null;
      if (said === null && earlier.isErr()) return err(earlier.error);
      const sessionId = topicSessionId(id);
      const started = await agent.start({
        id: sessionId,
        role: "plan",
        scope: agentScope(fresh.scope),
        ...newSession(model, story.value, fresh.title, fresh.scope),
        history: history(said ?? []),
      });
      if (started.isErr()) return err(started.error);
      session = sessionId;
    }
    const sessionId = session;
    // A failed first save may leave an unused session. Only refresh its
    // generated topic section; authored instructions and overrides stay.
    if (
      existing.value &&
      fresh.messages === 0 &&
      existing.value.runs.length === 0 &&
      existing.value.steps === 0
    ) {
      const story = await loadStory(storage);
      if (story.isErr()) return err(story.error);
      const before = findTopicPrompt(existing.value.systemPrompt, fresh.scope);
      const after = topicPrompt(story.value, fresh.title, fresh.scope);
      if (before !== null && before !== after) {
        const changed = await agent.configure(sessionId, {
          systemPrompt: existing.value.systemPrompt.replace(
            before,
            () => after,
          ),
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
            context,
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

  /** Recheck current subject and every saved packet before reusing conversation history.
   * Ordinary edits are allowed: only loss of a structured source or passage refuses recovery. */
  async function safe(
    topic: Topic,
    session: AgentSession,
  ): Promise<Result<void, TalkError>> {
    const current = await loadTopicRecord(storage, topic.id);
    if (current.isErr()) return err(current.error);
    if (
      !current.value ||
      current.value.status !== "open" ||
      !sameScope(current.value.scope, topic.scope) ||
      current.value.session !== topic.session ||
      JSON.stringify(current.value.pending) !== JSON.stringify(topic.pending)
    )
      return err({
        kind: "invalid_scope",
        message:
          "This discussion changed or closed. Reopen it from the active world before trying again.",
      });
    return safeContext(topic, session, topic.pending?.context.packet);
  }

  async function optionsForContext(scope: TopicScope) {
    // An explicit excerpt is immutable. Preparing it must not touch the
    // current pad or require unrelated editors to save their writing.
    if (scope.kind === "scratchpad") return ok(undefined);
    return options.beforeContext ? options.beforeContext() : ok(undefined);
  }

  async function safeContext(
    topic: Topic,
    session: AgentSession | null,
    packet?: ContextPacket,
  ): Promise<Result<void, TalkError>> {
    const loaded = await loadStory(storage);
    if (loaded.isErr()) return err(loaded.error);
    const story = activeStory(loaded.value);
    const problem = topicScopeProblem(story, topic.scope);
    if (packet && !sameAgentScope(agentScope(topic.scope), packet.scope))
      return err({
        kind: "invalid_scope",
        message: "The request context belongs to a different subject.",
      });
    if (
      session &&
      (!sameAgentScope(agentScope(topic.scope), session.scope) ||
        (topic.scope.kind === "scratchpad" &&
          session.runs.some(
            (r) => !sameAgentScope(session.scope, r.context.scope),
          )))
    )
      return err({
        kind: "invalid_scope",
        message:
          "The saved conversation belongs to a different excerpt or subject. Start a separate discussion.",
      });
    if (problem)
      return err({
        kind: "invalid_scope",
        message: `${problem}. Restore the subject from Trash before trying again.`,
      });
    if (topic.scope.kind === "passage") {
      const scope = topic.scope;
      const doc = await storage.documents.load(scope.documentId);
      if (doc.isErr() && doc.error.kind !== "not_found") return err(doc.error);
      if (
        detachedPassage(story, scope) ||
        doc.isErr() ||
        passageStale(doc.value.content, scope)
      )
        return err({
          kind: "invalid_scope",
          message:
            "The passage changed or moved. Restore the original passage or start a new discussion from the current scene.",
        });
    }
    // A hard-deleted fact or drive isn't in Trash. Checking every old
    // reference for existence would block the tool that just deleted it.
    if (!loaded.value.trash?.length) return ok(undefined);
    const hiddenDocs = trashedDocuments(loaded.value);
    const hidden = (source: string) => {
      if (source.startsWith("document:"))
        return hiddenDocs.has(source.slice(9));
      const ref = parseRef(source);
      if (ref.isErr()) return true;
      // Resolve against the canonical graph: activeStory omits aliases to Trash.
      const target = resolveRef(loaded.value, ref.value);
      return (
        inTrash(loaded.value, target) ||
        (refExists(loaded.value, target) && !refExists(story, target))
      );
    };
    if (
      session?.messages.some((m) => m.role === "tool") &&
      (!session.toolSources || session.toolSources.some(hidden))
    ) {
      return err({
        kind: "invalid_scope",
        message:
          "This discussion's saved tool results may include writing in Trash. Restore it or start a new discussion before sending.",
      });
    }
    const packets = [
      ...(session?.runs.map((r) => r.context) ?? []),
      ...(packet ? [packet] : []),
    ];
    for (const packet of packets) {
      if (packet.sources) {
        if (packet.sources.some(hidden))
          return err({
            kind: "invalid_scope",
            message:
              "This discussion's saved context includes writing in Trash. Restore it or start a new discussion before sending.",
          });
      } else {
        // Old packets have no identity provenance. Never guess it from labels or prose.
        const fresh = await buildContextPacket(storage, packet.scope);
        if (fresh.isErr()) return err(fresh.error);
        if (packetText(fresh.value) !== packetText(packet))
          return err({
            kind: "invalid_scope",
            message:
              "This older turn's saved context cannot be verified after changes to Trash. Restore the original context or start a new discussion. The saved question is kept.",
          });
      }
    }
    return ok(undefined);
  }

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
    if (!combined && old && !outgrown(topic, old)) return ok(topic);
    const model = modelNow();
    if (model.isErr()) return err(model.error);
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
    const { pending } = topic;
    const started = await runner(model.value).start({
      ...start,
      id: `${topicSessionId(id)}-${newId()}`,
      // A question still waiting for its answer is sent again as a turn.
      history: history(messages.filter(({ id }) => id !== pending?.messageId)),
    });
    if (started.isErr()) return err(started.error);
    const next: Topic = {
      ...topic,
      session: started.value.id,
      answered: 0,
      ...(pending ? { pending: { ...pending, run: 1 } } : {}),
    };
    const saved = await commit(
      id,
      (stored) =>
        stored?.session === topic.session && stored.messages === topic.messages
          ? ok({ topic: next, messages: [] })
          : err(changedMeanwhile()),
      { who: "app", label: "rejoinTopic" },
    );
    return saved.isErr() ? err(saved.error) : ok(next);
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
    const pending = current.value.pending;
    if (!pending && session.next === "user") {
      const shown = await view(id);
      if (shown.isErr()) return err(shown.error);
      const { stop, ...log } = shown.value;
      return ok({ log, stop, status: "done" });
    }
    if (current.value.status !== "open")
      return err({ kind: "topic_closed", id, status: current.value.status });
    if (!model) return err({ kind: "no_model" });
    const valid = await safe(current.value, session);
    if (valid.isErr()) return err(valid.error);
    const currentTopic = current.value;
    const validate = (live: AgentSession) =>
      new ResultAsync(safe(currentTopic, live)).mapErr(
        (error): AgentError => ({
          kind: "not_ready",
          id: session.id,
          message: describeTalkError(error),
        }),
      );
    // A passage maps to a scene for the runner, but losing the document
    // also removes the subject. End before another tool or provider call.
    const endsTurnAfterEdit: RunOptions["endsTurnAfterEdit"] = (
      after,
      result,
    ) =>
      result.changes.some(
        (change) => change.kind === "trash" && change.after !== null,
      ) ||
      topicScopeProblem(after, currentTopic.scope) !== undefined ||
      detachedPassage(after, currentTopic.scope);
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
      const log = await loadTopic(storage, id);
      if (log.isErr()) return err(log.error);
      const message = log.value.messages.find(
        (m) => m.id === pending.messageId && m.author.kind === "human",
      );
      if (!message)
        return err({
          kind: "invalid_scope",
          message:
            "The saved question is missing. Restore a consistent backup before retrying.",
        });
      outcome = await agent.send(session.id, message.body, {
        ...run,
        context: pending.context,
        messageId: pending.messageId,
        validate,
        endsTurnAfterEdit,
      });
    } else {
      if (
        pending &&
        (session.runs.length !== pending.run ||
          session.runs.at(-1)?.messageId !== pending.messageId)
      )
        return err({
          kind: "invalid_scope",
          message:
            "This turn no longer matches its saved run. Restore a consistent backup before retrying.",
        });
      outcome = await agent.resume(session.id, {
        ...run,
        retryCancelled: !!pending,
        validate,
        endsTurnAfterEdit,
      });
    }
    if (outcome.isErr()) return err(outcome.error);
    return finish(id, model, outcome.value);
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

  /** Session `id` as stored; null when there is none. */
  async function loadSession(
    id: string,
  ): Promise<Result<AgentSession | null, TalkError>> {
    const record = await storage.agentRecords.load(sessionRecordId(id));
    if (record.isErr()) {
      return record.error.kind === "not_found" ? ok(null) : err(record.error);
    }
    return readSession(record.value);
  }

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

    nextTurn: (id, unsent) =>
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
          let scope: AgentScope;
          if (session.value === null) {
            const story = await loadStory(storage);
            if (story.isErr()) return err(story.error);
            start = newSession(
              model.value,
              story.value,
              topic.title,
              topic.scope,
            );
            scope = agentScope(topic.scope);
          } else {
            start = session.value;
            scope = session.value.scope;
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
            past = history(log.value.messages);
          }
          const prepared = await optionsForContext(topic.scope);
          if (prepared.isErr()) return err(prepared.error);
          const packet = await buildContextPacket(storage, scope);
          if (packet.isErr()) return err(packet.error);
          return ok({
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
      return `This discussion is ${error.status}. Reopen it to go on.`;
    case "no_title":
      return "Name this discussion first.";
    case "empty_message":
      return "Write something to send.";
    case "turn_running":
    case "busy":
      return "The model is still answering here. Stop it or let it finish first.";
    case "turn_stopped":
      return "The model stopped before it answered. Try that again first.";
    case "topic_exists":
      return "This discussion is already saved.";
    case "invalid_scope":
      return error.message;
    case "no_topic":
      return "This discussion is no longer here.";
    case "no_session":
      return "This discussion can’t go on here: what the model was told isn’t on this device. Start a new one.";
    case "not_ready":
      return error.message;
    case "invalid_talk_record":
    case "invalid_agent_record":
      return `Part of this discussion can’t be read. ${error.message}`;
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
