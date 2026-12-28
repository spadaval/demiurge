/**
 * The story agent runner: a conversation in which a model reads and changes
 * the story with tools. It decides everything the model sees: the system
 * prompt (`./prompt.ts`, editable per session with `configure`), the context
 * packet assembled from the store at each writer message (`./context.ts`),
 * which the writer may edit before it is sent, the tools offered
 * (`./profiles.ts`), and which backend and sampler each role uses. Every step
 * is kept as it happens (`./conversation.ts`).
 *
 * `./durable.ts` does the going round: it calls the model, runs the tools it
 * asks for, and calls it again until it answers without calling one. It
 * gives a message sent meanwhile with the next results, sums up what no
 * longer fits the model's window, and takes up what a closed page cut off.
 * It holds the conversation as the model is sent it. This module is asked
 * for each model call and each tool call, and keeps what came of it.
 *
 * What was asked for once and kept is never done twice. A step is saved with
 * the answer, and an edit with the answer to its call, so when the library
 * asks again after a closed page, it is given what was kept.
 *
 * A run is one message of the writer's and all that came of it. It stops
 * early, resumably, when it has made `maxSteps` model calls or when one
 * fails. Aborting `signal` cancels it: the model call in flight is dropped,
 * calls not yet run are answered as cancelled, and the session waits for the
 * writer's next message.
 *
 * Nothing here touches the DOM; tests run it against a stub server and the
 * memory adapter.
 */

import { err, ok, type Result, ResultAsync } from "neverthrow";
import {
  buildRequest,
  estimateTokens,
  framingReserve,
  inputTokens,
  replyRoom,
  type SendOptions,
  send,
} from "../llm/client";
import type {
  BackendProfile,
  ChatMessage,
  Completion,
  Fetch,
  LlmError,
  LlmRequest,
  Sampler,
  StreamDelta,
  ToolCall,
  ToolDefinition,
} from "../llm/types";
import type { ChangeOrigin } from "../storage/change-log";
import { recordedAs, rootStorage } from "../storage/origin";
import type {
  StorageAdapter,
  StorageError,
  StoredAgentRecord,
} from "../storage/types";
import { madeAs } from "../storage/versions";
import type { WorldRulesService } from "../story/rules";
import type { StoryToolResult, StoryToolRun } from "../story/tools";
import {
  CO_AUTHOR_TOOLS,
  coAuthorToolDefinition,
  runCoAuthorTool,
  SCRIPT_TOOL,
  toolTurnContent,
} from "./co-author-tools";
import {
  type AgentScope,
  buildContextPacket,
  type ContextError,
  type ContextPacket,
  packetText,
} from "./context";
import {
  answerId,
  givenAfter,
  headRecord,
  headRecordId,
  joinedCount,
  joinedMessage,
  joinedMessageId,
  joinedRecord,
  lastRequest,
  messagesAfter,
  runRecord,
  type SummaryRequest,
  saidIn,
  sentMessages,
  settingsRecord,
  startRecords,
  stepCalls,
  stepMessages,
  stepRecord,
  summaryMessage,
  transcript,
} from "./conversation";
import type {
  DurableConversation,
  DurableEnd,
  DurableReply,
  Said,
} from "./durable";
import {
  type AgentRole,
  type ProfileBindings,
  type ToolAccess,
  toolAccess,
} from "./profiles";
import { defaultSystemPrompt, promptForTools } from "./prompt";
import { type ProseHost, STORED_PROSE } from "./prose-tools";
import {
  type AgentRecordError,
  type AgentRun,
  type AgentSession,
  type AgentStep,
  type JoinedMessage,
  type LoadSessionError,
  loadSessionLog,
  type SessionLog,
  type StepCall,
  type StepError,
  sessionRecordId,
} from "./records";
import { scopeVersion } from "./scope";
import type { ScriptHost } from "./script-host";

/** How the runner calls a model; `send` unless a test or replay says. */
export type Complete = (
  profile: BackendProfile,
  request: LlmRequest,
  options: SendOptions,
) => ResultAsync<Completion, LlmError>;

export const DEFAULT_MAX_STEPS = 12;

export type AgentRunnerOptions = {
  storage: StorageAdapter;
  bindings: ProfileBindings;
  /** For `send`; the global `fetch` by default. */
  fetch?: Fetch;
  /** Calls the model; `send` by default. Replay passes `replayModel`. */
  complete?: Complete;
  /** Epoch milliseconds; stamps records and story edits. */
  now?: () => number;
  /** A new session's ID. */
  newId?: () => string;
  /** The open editors prose is read from and written under, if there are any. */
  prose?: ProseHost;
  /** Runs the scripts the model writes. Without it `run` isn't offered. */
  scripts?: ScriptHost;
  /** Runs the world's rules for `check`. */
  rules?: WorldRulesService;
};

export type SessionSpec = {
  role: AgentRole;
  scope: AgentScope;
  /** Defaults to `defaultSystemPrompt(role)`. */
  systemPrompt?: string;
  /** In place of the role binding's profile's model; its model by default. */
  model?: string;
  /** Laid over the role binding's sampler; none by default. */
  sampler?: Sampler;
  /** Defaults to `DEFAULT_MAX_STEPS`. */
  maxSteps?: number;
  /** Defaults to one from `newId`. */
  id?: string;
  /**
   * A conversation the session takes up, after the system prompt: what was
   * said before it started (a talk page's earlier turns, say). Writer
   * messages are `user` turns and the model's are `assistant` turns; they
   * carry no context packet.
   */
  history?: readonly ChatMessage[];
};

/** What a run reports as it goes. `onEvent` must not throw. */
export type AgentEvent =
  /** A streamed piece of the model's answer, when the binding streams. */
  | { kind: "delta"; step: number; delta: StreamDelta }
  /** A model call finished (or failed) and its step was saved. */
  | { kind: "step"; step: AgentStep }
  /** A tool call begins, or a script makes one of its own, `<its ID>/<n>`. */
  | { kind: "doing"; call: ToolCall }
  /** A tool call was answered and saved. */
  | { kind: "call"; step: number; call: StepCall }
  /** What no longer fits the model's window is being summed up. */
  | { kind: "summary" };

export type RunOptions = {
  /** Aborting cancels the run. */
  signal?: AbortSignal;
  onEvent?: (event: AgentEvent) => void;
};

export type MessageOptions = RunOptions & {
  messageId?: string;
  /**
   * The context to send instead of a fresh packet of the session's scope:
   * `packet`, assembled for what the message is about and shown to the writer,
   * and `text`, the packet as the writer left it. When `text` differs from
   * `packetText(packet)` it is sent in the packet's place and kept on the run
   * as `editedContext`.
   */
  context?: { packet: ContextPacket; text: string };
  /** What the writer has added to the message since. */
  joined?: readonly JoinedMessage[];
};

/**
 * Changes to a session, kept on its record. `model: null` and
 * `sampler: null` drop the session's own, so the binding's are used as
 * they are.
 */
export type SessionChanges = {
  systemPrompt?: string;
  model?: string | null;
  sampler?: Sampler | null;
};

export type ResumeOptions = RunOptions & {
  /** Explicit recovery of a cancelled discussion run, without another user message. */
  retryCancelled?: boolean;
  /** Messages of the writer's that the run was never given. */
  joined?: readonly JoinedMessage[];
};

export type RunOutcome = {
  session: AgentSession;
  /**
   * `done`: the model answered without calling a tool. `stopped`: see
   * `session.stopped`; `resume` goes on. `cancelled`: the signal aborted it.
   */
  status: "done" | "stopped" | "cancelled";
  /** The steps this run made or added calls to, as saved. */
  steps: AgentStep[];
};

export type AgentError =
  | ContextError
  | LoadSessionError
  | AgentRecordError
  /** Another run of this session is going on this storage adapter. */
  | { kind: "busy"; id: string }
  /** The session can't take this now; `message` says what it can take. */
  | { kind: "not_ready"; id: string; message: string };

export interface AgentRunner {
  /** Creates and saves a session. Makes no model call. */
  start(spec: SessionSpec): ResultAsync<AgentSession, AgentError>;
  /**
   * Sends the writer's message, with a fresh context packet or the one
   * `options.context` gives, and runs.
   */
  send(
    id: string,
    message: string,
    options?: MessageOptions,
  ): ResultAsync<RunOutcome, AgentError>;
  /**
   * Changes the session's system prompt or sampler for its next model
   * calls. The conversation's system message is the prompt, so a new prompt
   * replaces it; earlier steps keep the requests they sent. Refused while a
   * run of the session is going.
   */
  configure(
    id: string,
    changes: SessionChanges,
  ): ResultAsync<AgentSession, AgentError>;
  /** Goes on with a run that stopped. */
  resume(
    id: string,
    options?: ResumeOptions,
  ): ResultAsync<RunOutcome, AgentError>;
  /**
   * Gives the run going on in the session a message of the writer's, which
   * the model sees with the results of the calls it is making. False when
   * none is going on, and then nothing is kept.
   */
  join(id: string, message: JoinedMessage): ResultAsync<boolean, AgentError>;
  /**
   * Starts session `as` with everything session `id` holds: its prompt,
   * model and sampler, and the whole conversation with its tool calls.
   * `unfinished` takes its last run up too, to go on with `resume`.
   */
  takeUp(
    id: string,
    as: string,
    options: { unfinished: boolean },
  ): ResultAsync<AgentSession, AgentError>;
}

/** The tools a session with `access` offers, by name. */
export function offeredTools(
  access: ToolAccess,
  scripts: boolean,
): {
  definitions: ToolDefinition[];
  names: ReadonlySet<string>;
} {
  const offered = CO_AUTHOR_TOOLS.filter(
    ({ name, kind }) =>
      (access === "all" || (access === "queries" && kind === "query")) &&
      (scripts || name !== SCRIPT_TOOL),
  );
  return {
    definitions: offered.map(coAuthorToolDefinition),
    names: new Set(offered.map(({ name }) => name)),
  };
}

const refusedCall = (
  call: ToolCall,
  code: string,
  message: string,
): StoryToolResult => ({
  ok: false,
  tool: call.function.name,
  error: { kind: "refused", code, message },
});

function notOffered(call: ToolCall, names: ReadonlySet<string>) {
  const offered =
    names.size === 0
      ? "This session offers no tools."
      : `The tools are ${[...names].join(", ")}.`;
  return {
    result: {
      ok: false,
      tool: call.function.name,
      error: {
        kind: "unknown_tool",
        message: `${call.function.name} is not a tool of this session. ${offered}`,
      },
    } satisfies StoryToolResult,
    changes: [],
  };
}

function stepError(error: LlmError): StepError {
  return {
    kind: error.kind,
    message: error.message,
    ...(error.kind === "http" ? { status: error.status } : {}),
    ...(error.kind === "invalid_request" && error.tooLong
      ? { tooLong: true }
      : {}),
  };
}

/** What the change log records run `run` (counted from 1) of a session as. */
export const runOrigin = (session: string, run: number): ChangeOrigin => ({
  who: "agent",
  change: `${RUN}${session}/${run}`,
  why: { session },
});
const RUN = "agent-run:";

/**
 * The session and run a change ID of `runOrigin`'s names, if it is one, also
 * of a change that was brought from another version.
 */
export function runOfChange(
  id: string,
): { session: string; run: number } | null {
  const change = madeAs(id);
  const at = change.lastIndexOf("/");
  const run = Number(change.slice(at + 1));
  return change.startsWith(RUN) && at > RUN.length && Number.isInteger(run)
    ? { session: change.slice(RUN.length, at), run }
    : null;
}

/**
 * The model's calls under the IDs the conversation will have for them. One
 * already used in this session is renamed, since some providers omit IDs and
 * the made-up ones (`call_0`) restart on every response.
 */
export function conversationIds(
  used: Iterable<string>,
  calls: readonly ToolCall[],
  step: number,
): string[] {
  const taken = new Set(used);
  return calls.map((call) => {
    let id = call.id;
    for (let n = 1; taken.has(id); n++) {
      id = `${call.id}~${step}${n === 1 ? "" : `.${n}`}`;
    }
    taken.add(id);
    return id;
  });
}

/** What the sessions of a storage adapter are doing, by session ID. */
interface Busy {
  /** Set while a run can be given another message. */
  join?: (message: JoinedMessage) => Promise<Result<boolean, AgentError>>;
}
// A topic creates a new runner on each turn. Only the session is busy,
// never the whole writer queue while waiting for the model.
const activeSessions = new WeakMap<StorageAdapter, Map<string, Busy>>();

/** What was kept went wrong: the run stops where it is, and can go on. */
class Halted extends Error {
  constructor(readonly error: AgentError) {
    super(error.kind);
  }
}

const CANCELLED = "The writer cancelled the run before this call ran";

/** The window of a model whose profile doesn't say. */
const USUAL_WINDOW = 128_000;

const SUMMARY_PROMPT = `You sum up a conversation between a writer and their co-author, who works on the writer's story with tools. The co-author goes on from your summary and can't see what it replaces.

Write down, in this order, whatever there is of it:
- What the writer asked for and decided, and what they like and don't. Keep their own words where the wording matters.
- What the co-author did, naming each record by its ref, such as actor:mara or scene:the-tide.
- What is still open: questions not answered, work promised and not done.

The story itself is kept and can be read again, so don't copy records or prose. An earlier summary may come first: carry over what still holds. Answer with the summary alone.`;

export function createAgentRunner(options: AgentRunnerOptions): AgentRunner {
  const { storage, bindings } = options;
  const now = options.now ?? Date.now;
  const newId = options.newId ?? (() => crypto.randomUUID());
  const complete = options.complete ?? send;
  const running =
    activeSessions.get(rootStorage(storage)) ?? new Map<string, Busy>();
  activeSessions.set(rootStorage(storage), running);

  /** Runs `work` unless a run of `id` is going. */
  function exclusive<T>(
    id: string,
    work: (busy: Busy) => Promise<Result<T, AgentError>>,
  ): ResultAsync<T, AgentError> {
    if (running.has(id)) {
      return new ResultAsync(Promise.resolve(err({ kind: "busy", id })));
    }
    const busy: Busy = {};
    running.set(id, busy);
    return new ResultAsync(
      work(busy).finally(() => {
        running.delete(id);
      }),
    );
  }

  /**
   * Storage as the session's run writes to it. A run is one message of the
   * writer's and all that came of it, resumed or not.
   */
  const recorded = (session: AgentSession) =>
    recordedAs(storage, runOrigin(session.id, session.runs.length));

  const save = (
    session: AgentSession,
    records: readonly StoredAgentRecord[],
  ): ResultAsync<void, StorageError> =>
    recorded(session)
      .batch(records.map((record) => ({ kind: "saveAgentRecord", record })))
      .map(() => undefined);

  /** A session that can be gone on with, and what that takes. */
  const loadOwn = (id: string): ResultAsync<OwnLog, AgentError> =>
    loadSessionLog(storage, id).andThen((log) =>
      log.pieces === undefined
        ? err<OwnLog, AgentError>({
            kind: "not_ready",
            id,
            message:
              "An earlier version of the app kept this conversation. Take it up in a new session to go on with it.",
          })
        : ok({ ...log, pieces: log.pieces }),
    );

  function begin(
    session: AgentSession,
    history: readonly ChatMessage[],
  ): ResultAsync<AgentSession, AgentError> {
    return exclusive(
      session.id,
      async (): Promise<Result<AgentSession, AgentError>> => {
        for (const key of [
          headRecordId(session.id),
          sessionRecordId(session.id),
        ]) {
          const existing = await storage.agentRecords.load(key);
          if (existing.isOk())
            return err({
              kind: "not_ready",
              id: session.id,
              message: `A session ${session.id} already exists`,
            });
          if (existing.error.kind !== "not_found") return err(existing.error);
        }
        const saved = await save(session, startRecords(session, history));
        return saved.isErr() ? err(saved.error) : ok(session);
      },
    );
  }

  function start(spec: SessionSpec): ResultAsync<AgentSession, AgentError> {
    const at = now();
    const systemPrompt = spec.systemPrompt ?? defaultSystemPrompt(spec.role);
    const history = (spec.history ?? []).filter(
      ({ role }) => role !== "system",
    );
    const session: AgentSession = {
      version: scopeVersion(spec.scope),
      mode: "execute",
      id: spec.id ?? newId(),
      role: spec.role,
      scope: spec.scope,
      systemPrompt,
      ...(spec.model === undefined ? {} : { model: spec.model }),
      ...(spec.sampler === undefined ? {} : { sampler: spec.sampler }),
      maxSteps: spec.maxSteps ?? DEFAULT_MAX_STEPS,
      messages: [{ role: "system", content: systemPrompt }, ...history],
      runs: [],
      next: "user",
      stopped: null,
      steps: 0,
      shownProse: {},
      createdAt: at,
      updatedAt: at,
    };
    return begin(session, history);
  }

  function takeUp(
    id: string,
    as: string,
    { unfinished }: { unfinished: boolean },
  ): ResultAsync<AgentSession, AgentError> {
    return loadSessionLog(storage, id)
      .mapErr((error): AgentError => error)
      .andThen(({ session: old }) => {
        const at = now();
        const last = old.runs.at(-1);
        const { whole: _, executionId: __, ...kept } = old;
        const history = answeredAll(old);
        const session: AgentSession = {
          ...kept,
          mode: "execute",
          id: as,
          messages: [{ role: "system", content: old.systemPrompt }, ...history],
          runs:
            unfinished && last ? [{ ...last, index: 1, takenUp: true }] : [],
          next: unfinished && last ? "model" : "user",
          stopped: null,
          steps: 0,
          createdAt: at,
          updatedAt: at,
        };
        return begin(session, history);
      });
  }

  function sendMessage(
    id: string,
    message: string,
    run: MessageOptions = {},
  ): ResultAsync<RunOutcome, AgentError> {
    return exclusive(id, async (busy) => {
      const loaded = await loadOwn(id);
      if (loaded.isErr()) return err(loaded.error);
      const { session } = loaded.value;
      if (session.next === "tools") {
        return err({
          kind: "not_ready",
          id,
          message:
            "The model's last tool calls are not all answered: resume to run them",
        });
      }
      const given = run.context;
      let packet: ContextPacket;
      if (given === undefined) {
        const built = await buildContextPacket(storage, session.scope, {
          forProse: session.role === "prose",
        });
        if (built.isErr()) return err(built.error);
        packet = built.value;
      } else {
        packet = given.packet;
      }
      const edited =
        given !== undefined && given.text !== packetText(packet)
          ? given.text
          : undefined;
      const at = now();
      const next: AgentRun = {
        ...(run.messageId === undefined ? {} : { messageId: run.messageId }),
        index: session.runs.length + 1,
        message,
        context: packet,
        ...(edited === undefined ? {} : { editedContext: edited }),
        at,
        ...(run.joined?.length ? { joined: [...run.joined] } : {}),
      };
      const before = joinedCount(session.runs);
      session.runs.push(next);
      session.next = "model";
      session.stopped = null;
      session.updatedAt = at;
      const saved = await save(session, [
        runRecord(id, next),
        ...(run.joined ?? []).map((added, index) =>
          joinedRecord(id, before + index + 1, next.index, added),
        ),
        headRecord(session, loaded.value.pieces.settings),
      ]);
      if (saved.isErr()) return err(saved.error);
      return go(loaded.value, run, busy);
    });
  }

  function configure(
    id: string,
    changes: SessionChanges,
  ): ResultAsync<AgentSession, AgentError> {
    return exclusive(id, async () => {
      const loaded = await loadOwn(id);
      if (loaded.isErr()) return err(loaded.error);
      const { session, pieces } = loaded.value;
      if (changes.systemPrompt !== undefined) {
        session.systemPrompt = changes.systemPrompt;
        session.messages[0] = { role: "system", content: changes.systemPrompt };
      }
      if (changes.model === null) delete session.model;
      else if (changes.model !== undefined) session.model = changes.model;
      if (changes.sampler === null) delete session.sampler;
      else if (changes.sampler !== undefined) session.sampler = changes.sampler;
      session.updatedAt = now();
      const saved = await save(session, [
        settingsRecord(session, pieces.settings + 1),
        headRecord(session, pieces.settings + 1),
      ]);
      return saved.isErr() ? err(saved.error) : ok(session);
    });
  }

  function resume(
    id: string,
    run: ResumeOptions = {},
  ): ResultAsync<RunOutcome, AgentError> {
    return exclusive(id, async (busy) => {
      const loaded = await loadOwn(id);
      if (loaded.isErr()) return err(loaded.error);
      const { session, pieces } = loaded.value;
      const added = run.joined ?? [];
      const last = session.runs.at(-1);
      if (
        session.next === "user" &&
        last &&
        (run.retryCancelled || added.length > 0)
      )
        session.next = "model";
      if (session.next === "user" || !last) {
        return err({
          kind: "not_ready",
          id,
          message: "The session is waiting for the writer: send a message",
        });
      }
      session.stopped = null;
      session.updatedAt = now();
      if (added.length > 0) {
        const before = joinedCount(session.runs);
        last.joined = [...(last.joined ?? []), ...added];
        const saved = await save(session, [
          ...added.map((message, index) =>
            joinedRecord(id, before + index + 1, last.index, message),
          ),
          headRecord(session, pieces.settings),
        ]);
        if (saved.isErr()) return err(saved.error);
      }
      return go(loaded.value, run, busy);
    });
  }

  function join(
    id: string,
    message: JoinedMessage,
  ): ResultAsync<boolean, AgentError> {
    const give = running.get(id)?.join;
    return new ResultAsync(give ? give(message) : Promise.resolve(ok(false)));
  }

  /** Works on the session's last run until it ends, one way or another. */
  async function go(
    log: OwnLog,
    run: RunOptions,
    busy: Busy,
  ): Promise<Result<RunOutcome, AgentError>> {
    const { session, steps, pieces } = log;
    const { signal, onEvent } = run;
    const runIndex = session.runs.length;
    const binding = bindings[session.role];
    // The session's model, if it has one, goes to the binding's server.
    const profile =
      session.model === undefined
        ? binding.profile
        : { ...binding.profile, model: session.model };
    const offered = offeredTools(
      toolAccess(session.role, binding),
      options.scripts !== undefined,
    );
    const system: ChatMessage = {
      role: "system",
      content:
        offered.names.size > 0
          ? promptForTools(session.systemPrompt)
          : session.systemPrompt,
    };
    const window = profile.contextTokens ?? USUAL_WINDOW;
    const room = Math.max(
      1000,
      window -
        replyRoom(window) -
        framingReserve -
        inputTokens({ messages: [system], tools: offered.definitions }),
    );
    const touched: AgentStep[] = [];
    let conversation: DurableConversation | undefined;

    // ------------------------------------------------------- What was kept

    /** The turns and results of the conversation, as they were kept. */
    const known = new Map<string, ChatMessage>();
    const know = (messages: readonly ChatMessage[]) => {
      for (const message of messages) {
        if (message.role === "tool")
          known.set(`tool ${message.tool_call_id}`, message);
        else if ("tool_calls" in message)
          for (const { id } of message.tool_calls)
            known.set(`call ${id}`, message);
      }
    };
    know(pieces.history);
    for (const step of steps) know(stepMessages(step));
    /** The library's messages, with the calls and answers as we have them. */
    const asKept = (messages: readonly ChatMessage[]): ChatMessage[] =>
      messages.map((message) => {
        const key =
          message.role === "tool"
            ? `tool ${message.tool_call_id}`
            : "tool_calls" in message
              ? `call ${message.tool_calls[0]?.id}`
              : "";
        return known.get(key) ?? message;
      });

    const head = (of: AgentSession = session) =>
      headRecord(of, pieces.settings);
    const keep = async (records: readonly StoredAgentRecord[]) => {
      const saved = await save(session, records);
      if (saved.isErr()) throw new Halted(saved.error);
    };
    /** A step's record, counted from the steps before it. */
    const recordOf = (step: AgentStep, asked?: SummaryRequest) => {
      const before = steps.filter(({ index }) => index < step.index);
      return stepRecord(
        step,
        lastRequest(before),
        messagesAfter(pieces.history, session.runs, before, step.run),
        asked,
      );
    };
    const touch = (step: AgentStep) => {
      if (!touched.includes(step)) touched.push(step);
    };
    const add = async (step: AgentStep, asked?: SummaryRequest) => {
      const record = recordOf(step, asked);
      steps.push(step);
      touch(step);
      session.steps = step.index;
      session.updatedAt = step.finishedAt;
      await keep([record, head()]);
    };

    // -------------------------------------------------------- The model call

    /** Asks the model, and drops what it still says after a stop. */
    async function call(
      request: LlmRequest,
      stopped: AbortSignal,
      onDelta?: (delta: StreamDelta) => void,
    ): Promise<Pick<AgentStep, "response" | "startedAt" | "finishedAt">> {
      const startedAt = now();
      const cut = Promise.withResolvers<Result<Completion, LlmError>>();
      const dropped = err<Completion, LlmError>({
        kind: "aborted",
        url: request.url,
        message: "The writer stopped this request",
      });
      const stop = () => cut.resolve(dropped);
      if (stopped.aborted) stop();
      stopped.addEventListener("abort", stop, { once: true });
      const first = await Promise.race([
        complete(profile, request, {
          signal: stopped,
          ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
          ...(onDelta === undefined
            ? {}
            : {
                onDelta: (delta) => {
                  if (!stopped.aborted) onDelta(delta);
                },
              }),
        }),
        cut.promise,
      ]);
      stopped.removeEventListener("abort", stop);
      // The library hears of a stop a little after the writer asks for it.
      const answer = signal?.aborted ? dropped : first;
      return {
        response: answer.isOk()
          ? { ok: true, completion: answer.value }
          : { ok: false, error: stepError(answer.error) },
        startedAt,
        finishedAt: now(),
      };
    }

    const newStep = (
      request: LlmRequest,
      came: Pick<AgentStep, "response" | "startedAt" | "finishedAt">,
    ): AgentStep => ({
      version: 2,
      session: session.id,
      index: session.steps + 1,
      run: runIndex,
      request,
      calls: [],
      ...came,
    });

    const sampler =
      binding.sampler === undefined && session.sampler === undefined
        ? {}
        : { sampler: { ...binding.sampler, ...session.sampler } };

    /** A request that was too long to send, unless a shorter one is sent. */
    let unsent: AgentStep | undefined;

    /** How many messages sent meanwhile a request with these has or had. */
    const joinedIn = (ids: ReadonlySet<string>): number => {
      let count = Math.max(0, ...steps.map(({ joined }) => joined ?? 0));
      while (ids.has(joinedMessageId(count + 1))) count++;
      return count;
    };

    async function ask(
      given: readonly ChatMessage[],
      ids: ReadonlySet<string>,
      stopped: AbortSignal,
    ): Promise<DurableReply> {
      const messages = asKept(given);
      const joined = joinedIn(ids);
      const last = lastRequest(steps);
      // The page closed after calls were asked for and before the library
      // heard of it. What the writer has added since goes with the results.
      if (last?.response.ok && stepCalls(last).length > 0) {
        const sent = sentMessages(last).slice(1);
        const since = messages.slice(sent.length);
        if (
          sameMessages(sent, messages.slice(0, sent.length)) &&
          since.every(({ role }) => role === "user")
        )
          return replyOf(last, messages);
      }
      if (signal?.aborted) {
        void conversation?.stop();
        await untilAborted(stopped);
        return STOPPED;
      }
      const request = buildRequest(
        profile,
        {
          kind: "chat",
          messages: [system, ...messages],
          tools: offered.definitions,
        },
        { stream: binding.stream ?? false, ...sampler },
      );
      const index = session.steps + 1;
      const step = newStep(
        request,
        await call(
          request,
          stopped,
          onEvent &&
            ((delta) => onEvent({ kind: "delta", step: index, delta })),
        ),
      );
      const { response } = step;
      if (joined > 0) step.joined = joined;
      unsent = undefined;
      if (!response.ok) {
        if (response.error.tooLong) {
          unsent = step;
          return {
            ok: false,
            reason: "too_long",
            message: response.error.message,
          };
        }
        await add(step);
        if (response.error.kind !== "aborted")
          onEvent?.({ kind: "step", step });
        return { ok: false, reason: "failed", message: response.error.message };
      }
      const { toolCalls } = response.completion;
      const callIds = conversationIds(usedIds(log), toolCalls, index);
      if (callIds.some((id, at) => id !== toolCalls[at]?.id))
        step.callIds = callIds;
      session.next =
        toolCalls.length > 0
          ? "tools"
          : joinedCount(session.runs) > joined
            ? "model"
            : "user";
      know(stepMessages(step));
      await add(step);
      onEvent?.({ kind: "step", step });
      return replyOf(step, messages);
    }

    /** Sums up `messages`, in as many goes as they need to fit the window. */
    async function summarize(
      messages: readonly ChatMessage[],
      ids: ReadonlySet<string>,
      stopped: AbortSignal,
    ): Promise<{ ok: true; text: string } | { ok: false; message: string }> {
      onEvent?.({ kind: "summary" });
      let text = "";
      let rest = [...asKept(messages)];
      while (rest.length > 0) {
        const before = `${text === "" ? "" : `[Summary of what came before]\n${text}\n\n`}`;
        const after = "\n\n[End of the conversation. Sum it up.]";
        const taken = fitting(rest, before, after, room);
        rest = rest.slice(taken.count);
        const asked = { before, messages: taken.messages, after };
        const request = buildRequest(
          profile,
          {
            kind: "chat",
            messages: [
              { role: "system", content: SUMMARY_PROMPT },
              summaryMessage(asked),
            ],
          },
          { stream: false, ...sampler },
        );
        // One the page closed on after it was kept.
        const kept = steps
          .slice(steps.lastIndexOf(lastRequest(steps) as AgentStep) + 1)
          .find(
            (step) =>
              step.response.ok &&
              sameMessages(
                sentMessages(step),
                request.body.messages as ChatMessage[],
              ),
          );
        const joined = rest.length === 0 ? joinedIn(ids) : 0;
        const step = kept ?? {
          ...newStep(request, await call(request, stopped)),
          summary: true as const,
          ...(joined > 0 ? { joined } : {}),
        };
        if (!kept) await add(step, asked);
        if (!step.response.ok)
          return {
            ok: false,
            message: `The conversation is too long for the model, and summing it up failed: ${step.response.error.message}`,
          };
        text = step.response.completion.text.trim();
        if (text === "")
          return {
            ok: false,
            message:
              "The conversation is too long for the model, and it gave no summary of it.",
          };
      }
      return { ok: true, text };
    }

    // --------------------------------------------------------- The tool call

    const stepOf = (callId: string) =>
      steps.find((step) => stepCalls(step).some(({ id }) => id === callId));
    const answeredCall = (step: AgentStep | undefined, callId: string) =>
      step?.calls.find(({ call }) => call.id === callId);

    /** The session and step with the call answered, for one batch. */
    function withAnswer(step: AgentStep, answered: StepCall) {
      const next: AgentStep = {
        ...step,
        calls: [...step.calls, answered],
        finishedAt: answered.finishedAt ?? step.finishedAt,
      };
      const state = {
        next:
          next.calls.length < stepCalls(step).length
            ? ("tools" as const)
            : ("model" as const),
        updatedAt: next.finishedAt,
        shownProse: { ...session.shownProse, ...answered.shown },
      };
      return { next, state };
    }

    async function answer(
      callId: string,
      work: (
        call: ToolCall,
        log: (run: StoryToolRun) => readonly StoredAgentRecord[],
      ) => Promise<StoryToolRun>,
    ): Promise<string> {
      const step = stepOf(callId);
      const known = answeredCall(step, callId);
      if (known) return toolTurnContent(known.result);
      const position =
        step === undefined
          ? -1
          : stepCalls(step).findIndex(({ id }) => id === callId);
      const call = step === undefined ? undefined : stepCalls(step)[position];
      const written = step?.response.ok
        ? step.response.completion.toolCalls[position]
        : undefined;
      if (step === undefined || call === undefined || written === undefined)
        throw new Error(`No step of ${session.id} made the call ${callId}`);
      const at = now();
      let made: ReturnType<typeof withAnswer> | undefined;
      const answeredBy = (ran: StoryToolRun): StepCall => ({
        call,
        result: ran.result,
        changes: ran.changes,
        ...(ran.prose
          ? {
              shown: Object.fromEntries(
                ran.prose.map(({ documentId, shown }) => [documentId, shown]),
              ),
            }
          : {}),
        at,
        finishedAt: now(),
      });
      const records = (ran: StoryToolRun) => {
        // Prepared apart. Neither events nor the running log should show an
        // answer if the story's transaction aborts.
        made = withAnswer(step, answeredBy(ran));
        return [recordOf(made.next), head({ ...session, ...made.state })];
      };
      // The tool is given the arguments the model wrote, so a broken text is
      // refused with what was wrong with it.
      const ran = await work(
        {
          ...call,
          function: { ...call.function, arguments: written.function.arguments },
        },
        records,
      );
      if (made === undefined) await keep(records(ran));
      const { next, state } = made as unknown as ReturnType<typeof withAnswer>;
      Object.assign(session, state);
      Object.assign(step, next);
      touch(step);
      know(stepMessages(step));
      const answered = step.calls.at(-1);
      if (answered)
        onEvent?.({ kind: "call", step: step.index, call: answered });
      return toolTurnContent(ran.result);
    }

    const cancelled = (call: ToolCall): StoryToolRun => ({
      result: refusedCall(call, "cancelled", CANCELLED),
      changes: [],
    });

    // ----------------------------------------------------------- Going round

    const said = (): Said[] =>
      saidIn(session.runs).map(({ id, message }) => ({
        id,
        text: textIn(message),
      }));

    const seed = () => {
      // Its own message is given as a message, unless work on it has begun.
      const last = session.runs.at(-1);
      const begun = last?.takenUp || steps.some(({ run }) => run === runIndex);
      const upTo = begun ? runIndex : runIndex - 1;
      return {
        messages: givenAfter(pieces.history, session.runs, steps, upTo),
        said: saidIn(session.runs, upTo).map(({ id }) => id),
      };
    };

    const cancelRest = async () => {
      const step = lastRequest(steps);
      for (const { id } of step ? stepCalls(step) : [])
        await answer(id, async (call) => cancelled(call));
    };

    const outcome = async (
      status: RunOutcome["status"],
      state: Pick<AgentSession, "next" | "stopped">,
    ): Promise<Result<RunOutcome, AgentError>> => {
      Object.assign(session, state, { updatedAt: now() });
      await keep([head()]);
      session.messages = [
        { role: "system", content: session.systemPrompt },
        ...messagesAfter(pieces.history, session.runs, steps, runIndex),
      ];
      return ok({ session, status, steps: touched });
    };

    /** What is asked of us and not finished, which a stop doesn't wait for. */
    const asked = new Set<Promise<unknown>>();
    const tracked = <T>(work: Promise<T>): Promise<T> => {
      asked.add(work);
      work.then(
        () => asked.delete(work),
        () => asked.delete(work),
      );
      return work;
    };

    /** The messages sent meanwhile are kept and given one after another. */
    let joining: Promise<unknown> = Promise.resolve();

    const stop = () => void conversation?.stop().catch(() => undefined);
    try {
      const { openConversation } = await import("./durable");
      const kept = lastRequest(steps);
      const talk = await openConversation(storage, session.id, {
        ...(kept?.response.ok && kept.calls.length === stepCalls(kept).length
          ? { newest: answerId(kept.index) }
          : {}),
        tools: [...offered.names],
        room,
        maxSteps: session.maxSteps,
        seed,
        ask: (messages, ids, stopped) => tracked(ask(messages, ids, stopped)),
        summarize: (messages, ids, stopped) =>
          tracked(summarize(messages, ids, stopped)),
        run: (callId, stopped) =>
          tracked(
            answer(callId, async (call, log) => {
              if (stopped.aborted || signal?.aborted) return cancelled(call);
              const doing = (began: ToolCall) =>
                onEvent?.({ kind: "doing", call: began });
              doing(call);
              const ran = await runCoAuthorTool({
                storage: recorded(session),
                host: options.prose ?? STORED_PROSE,
                session,
                call,
                now,
                log,
                ...(options.scripts ? { scripts: options.scripts } : {}),
                ...(options.rules ? { rules: options.rules } : {}),
                model: {
                  profile,
                  ...sampler,
                  stream: binding.stream,
                  complete,
                  fetch: options.fetch,
                },
                signal: stopped,
                doing,
              });
              if (ran.isErr()) throw new Halted(ran.error);
              return ran.value;
            }),
          ),
        answered: (callId, told) =>
          tracked(
            answer(callId, async (call) =>
              !offered.names.has(call.function.name)
                ? notOffered(call, offered.names)
                : signal?.aborted
                  ? cancelled(call)
                  : // It closed the page time after time.
                    {
                      result: refusedCall(call, "interrupted", told),
                      changes: [],
                    },
            ),
          ),
      });
      conversation = talk;
      signal?.addEventListener("abort", stop, { once: true });

      busy.join = async (message) => {
        const last = session.runs[runIndex - 1];
        if (last === undefined) return ok(false);
        // The run began, or went on, with it already.
        if (
          last.joined?.some(
            ({ messageId }) =>
              messageId === message.messageId && messageId !== undefined,
          )
        )
          return ok(true);
        last.joined = [...(last.joined ?? []), message];
        const give = async (): Promise<Result<boolean, AgentError>> => {
          // Counted once those before it are kept or have failed.
          const index =
            joinedCount(session.runs.slice(0, runIndex - 1)) +
            (last.joined ?? []).indexOf(message) +
            1;
          const saved = await save(session, [
            joinedRecord(session.id, index, runIndex, message),
          ]);
          if (saved.isErr()) {
            last.joined = (last.joined ?? []).filter(
              (each) => each !== message,
            );
            return err(saved.error);
          }
          // When the library has just ended, the loop below gives it.
          await talk.join({
            id: joinedMessageId(index),
            text: textIn(joinedMessage(message)),
          });
          return ok(true);
        };
        const given = joining.then(give);
        joining = given.catch(() => undefined);
        return given;
      };

      for (;;) {
        await joining;
        const all = said();
        const waiting: Said[] = [];
        for (const message of all)
          if (!(await talk.has(message.id))) waiting.push(message);
        let end: DurableEnd;
        if (signal?.aborted) end = { kind: "stopped" };
        else if (await talk.busy()) {
          for (const message of waiting) await talk.join(message);
          end = await talk.goOn();
        } else
          end = await (waiting.length > 0 ? talk.say(waiting) : talk.goOn());
        await Promise.allSettled([...asked, joining]);
        if (
          end.kind === "answered" &&
          (lastRequest(steps)?.joined ?? 0) < joinedCount(session.runs)
        ) {
          if (!signal?.aborted && said().length > all.length) continue;
          // An answer the writer stopped at isn't one to what they added.
          end = { kind: "stopped" };
        }
        // From here on a message starts a run of its own.
        delete busy.join;
        switch (end.kind) {
          case "answered":
            return await outcome("done", { next: "user", stopped: null });
          case "stopped":
            await cancelRest();
            return await outcome("cancelled", { next: "user", stopped: null });
          case "limit":
            return await outcome("stopped", {
              next: "model",
              stopped: "step_limit",
            });
          case "failed":
            if (unsent) {
              await add(unsent);
              onEvent?.({ kind: "step", step: unsent });
            }
            return await outcome("stopped", {
              next: "model",
              stopped: "model_error",
            });
        }
      }
    } catch (cause) {
      if (cause instanceof Halted) return err(cause.error);
      const stored = storageErrorOf(cause);
      if (stored) return err(stored);
      throw cause;
    } finally {
      delete busy.join;
      signal?.removeEventListener("abort", stop);
      await conversation?.close();
    }
  }

  return { start, send: sendMessage, configure, resume, join, takeUp };
}

// ------------------------------------------------------------------ Helpers

type OwnLog = SessionLog & { pieces: NonNullable<SessionLog["pieces"]> };

const STOPPED: DurableReply = {
  ok: false,
  reason: "failed",
  message: CANCELLED,
};

const untilAborted = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
  });

const textIn = (message: ChatMessage): string => message.content ?? "";

const sameMessages = (
  a: readonly ChatMessage[],
  b: readonly ChatMessage[],
): boolean =>
  a.length === b.length &&
  a.every((message, index) => {
    const other = b[index];
    return (
      message === other || JSON.stringify(message) === JSON.stringify(other)
    );
  });

/** Every ID a call of the conversation has. */
const usedIds = ({ steps, pieces }: OwnLog): string[] => [
  ...pieces.history.flatMap((message) =>
    "tool_calls" in message ? message.tool_calls.map(({ id }) => id) : [],
  ),
  ...steps.flatMap((step) => stepCalls(step).map(({ id }) => id)),
];

/** A kept answer as the library is given it, with the size of it all. */
const replyOf = (
  step: AgentStep,
  messages: readonly ChatMessage[],
): DurableReply => {
  if (!step.response.ok) return STOPPED;
  const { text } = step.response.completion;
  const calls = stepCalls(step);
  return {
    ok: true,
    id: answerId(step.index),
    text,
    calls,
    tokens:
      inputTokens({ messages: [...messages] }) +
      estimateTokens(text + (calls.length > 0 ? JSON.stringify(calls) : "")),
  };
};

/**
 * As many of `messages` as fit `room` written out between two texts. One
 * that doesn't fit alone is cut in its middle.
 */
export function fitting(
  messages: readonly ChatMessage[],
  before: string,
  after: string,
  room: number,
): { messages: ChatMessage[]; count: number } {
  const size = (some: readonly ChatMessage[]) =>
    estimateTokens(textIn(summaryMessage({ before, messages: some, after })));
  let count = 1;
  while (count < messages.length && size(messages.slice(0, count + 1)) <= room)
    count++;
  const taken = messages.slice(0, count);
  const only = taken[0];
  if (count > 1 || only === undefined || size(taken) <= room)
    return { messages: taken, count };
  const content = "tool_calls" in only ? transcript([only]) : textIn(only);
  // Two bytes are taken for a token, and a character is up to three.
  const half = Math.floor(Math.max(0, room - size([])) / 4);
  const cut = `${content.slice(0, half)}\n[…]\n${content.slice(-half)}`;
  return {
    count,
    messages: [
      only.role === "tool"
        ? { ...only, content: cut }
        : { role: only.role, content: cut },
    ],
  };
}

/** A whole session's conversation with an answer to each of its calls. */
function answeredAll(session: AgentSession): ChatMessage[] {
  const messages = session.messages.filter(({ role }) => role !== "system");
  const answered = new Set(
    messages.flatMap((each) =>
      each.role === "tool" ? [each.tool_call_id] : [],
    ),
  );
  return messages.flatMap((message): ChatMessage[] => [
    message,
    ...("tool_calls" in message
      ? message.tool_calls
          .filter(({ id }) => !answered.has(id))
          .map(
            ({ id }): ChatMessage => ({
              role: "tool",
              tool_call_id: id,
              // Before `mode` an edit was saved before its answer was.
              content:
                session.mode === "execute"
                  ? "This call did not run."
                  : "This call was cut off. It may have been saved: read what it was about before you make it again.",
            }),
          )
      : []),
  ]);
}

/** The world's own error behind one the library ended with. */
function storageErrorOf(cause: unknown): StorageError | undefined {
  for (let each = cause; each instanceof Error; each = each.cause)
    if (each.name === "DurableStorageError")
      return each.cause as StorageError | undefined;
  return undefined;
}
