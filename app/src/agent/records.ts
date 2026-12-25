/**
 * A session of the story agent, read back: each message of the writer's and
 * every model call it led to, with the exact request sent, what the model
 * answered, and each tool call it made with its result and the story records
 * that call changed. That is enough to inspect a session, re-send any
 * request, and replay the session against a fresh copy of the world
 * (`./replay.ts`).
 *
 * `./conversation.ts` says how a session is kept now. Builds before that kept
 * it whole, and sent it whole again with every step:
 *
 *     <session>/session            AgentSession
 *     <session>/step/000001        AgentStep
 *
 * Those are only read here. Going on with one starts a new session that takes
 * it up (`AgentRunner.takeUp`).
 */

import { err, ok, type Result, ResultAsync } from "neverthrow";
import { withoutOutputLimit } from "../llm/client";
import type {
  ChatMessage,
  Completion,
  LlmError,
  LlmRequest,
  Sampler,
  ToolCall,
} from "../llm/types";
import type {
  StorageAdapter,
  StorageError,
  StoredAgentRecord,
} from "../storage/types";
import type { StoryRecordChange } from "../story/store";
import type { ShownProse, StoryToolResult } from "../story/tools";
import type { AgentScope, ContextPacket } from "./context";
import { headRecordId, isInPieces, readPieces } from "./conversation";
import { AGENT_ROLES, type AgentRole } from "./profiles";
import { agentScopeProblem, scratchpadScopeMismatch } from "./scope";

/**
 * Who moves next. `user`: the run is over and the session waits for the
 * writer. `model`: the next step is a model call. `tools`: the model's last
 * turn made tool calls not all answered yet.
 */
export type NextMove = "user" | "model" | "tools";

/**
 * Why a run stopped with the next move not the writer's:
 * - `step_limit`: it made as many model calls as one run may.
 * - `model_error`: the model call failed (the step says how); resuming
 *   tries it again.
 */
export type StopReason = "step_limit" | "model_error";

/** A message the writer sent while the co-author was at work. */
export type JoinedMessage = {
  messageId?: string;
  message: string;
  /**
   * The context of what it is about, when no earlier message of the turn was
   * about that.
   */
  context?: ContextPacket;
  at: number;
};

/** One message from the writer, with the context it was sent with. */
export type AgentRun = {
  /** Durable discussion message identity; absent on earlier logs. */
  messageId?: string;
  /**
   * On sessions of builds before 2tw1, whose turns ended there: the last
   * tool removed the subject or moved writing to Trash.
   */
  endedByRemoval?: true;
  /** From 1. */
  index: number;
  message: string;
  /**
   * The packet assembled for this message: the one the writer was shown and
   * edited, when they edited it. Its scope is what the message is about, which
   * need not be the session's.
   */
  context: ContextPacket;
  /**
   * The packet's text as the writer edited it and as it was sent, when they
   * edited it; absent, `packetText(context)` was sent. Never changed once
   * stored, so the run keeps both what was assembled and what was sent.
   */
  editedContext?: string;
  /** What the writer added while it ran. All of it is one run, and one Undo. */
  joined?: JoinedMessage[];
  /**
   * Set when the message was first sent by a build that kept sessions whole,
   * and is part of what this session took up (`AgentRunner.takeUp`).
   */
  takenUp?: true;
  at: number;
};

export type AgentSession = {
  /** Set when an earlier build kept it whole. It is only read. */
  whole?: true;
  /** What it was last shown of each document it read, by document ID. */
  shownProse?: Record<string, ShownProse>;
  /** Absent on v1 sessions from before atomic tool completion. */
  mode?: "execute";
  /** Matches the current tool step only. Never infer this on legacy resume. */
  executionId?: string;
  version: 1 | 2;
  id: string;
  role: AgentRole;
  scope: AgentScope;
  systemPrompt: string;
  /**
   * The model this session asks for, in place of its profile's; absent, the
   * profile's.
   */
  model?: string;
  /**
   * This session's sampler, laid over its role binding's (later keys win);
   * absent, the binding's is used as it is.
   */
  sampler?: Sampler;
  /** The most model calls one run (a message, or a resume) may make. */
  maxSteps: number;
  /** The conversation as the next request will send it, system prompt first. */
  messages: ChatMessage[];
  runs: AgentRun[];
  next: NextMove;
  /** Why the last run stopped, while `next` isn't `user`. */
  stopped: StopReason | null;
  /** How many steps have been recorded. */
  steps: number;
  createdAt: number;
  updatedAt: number;
};

/** An `LlmError` as stored: its cause, if any, isn't JSON. */
export type StepError = {
  kind: LlmError["kind"];
  message: string;
  status?: number;
  /** It was never sent: it wouldn't have fitted the model's window. */
  tooLong?: true;
};

/** One tool call of a step, as the conversation holds it, and what it did. */
export type StepCall = {
  /**
   * The call as sent back to the model. Its id is the model's unless that id
   * was already used in this session, and arguments that aren't a JSON
   * object read `{}`; the step's completion keeps what the model sent.
   */
  call: ToolCall;
  result: StoryToolResult;
  /** The story records it wrote or deleted; empty for a query or refusal. */
  changes: readonly StoryRecordChange[];
  /** What it showed of each document it read, by document ID. */
  shown?: Record<string, ShownProse>;
  /** When it started running. */
  at: number;
  /**
   * When it was answered. Absent on calls stored before it was recorded,
   * whose duration isn't known.
   */
  finishedAt?: number;
};

export type AgentStep = {
  /** Shared with the session that received this batch of tool calls. */
  executionId?: string;
  /**
   * Set when it only shortened the conversation: the model was asked to sum
   * up what no longer fits, and its answer takes the place of that. Nothing
   * in it was said to the writer.
   */
  summary?: true;
  /**
   * The IDs the conversation has for the calls, when they aren't the model's
   * own: some providers use the same ones in every answer.
   */
  callIds?: string[];
  /**
   * How many of the messages sent meanwhile its request had: the first
   * `joined` of the session. For a summary, how many it sums up or came
   * before.
   */
  joined?: number;
  /** 2 since a session is kept in pieces. */
  version: 1 | 2;
  session: string;
  /** From 1, across the session. */
  index: number;
  /** The run (writer message) it belongs to, from 1. */
  run: number;
  /** Exactly what was sent, without the API key. */
  request: LlmRequest;
  response:
    | { ok: true; completion: Completion }
    | { ok: false; error: StepError };
  /** In the order the model made them, each once it has been answered. */
  calls: StepCall[];
  startedAt: number;
  finishedAt: number;
};

export const sessionRecordId = (session: string) => `${session}/session`;

export const stepRecordId = (session: string, index: number) =>
  `${session}/step/${String(index).padStart(6, "0")}`;

/** A stored agent record that isn't what its kind says. */
export type AgentRecordError = {
  kind: "invalid_agent_record";
  id: string;
  message: string;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const NEXT_MOVES: readonly unknown[] = ["user", "model", "tools"];

/**
 * A session an earlier build stored whole, checked as far as anything relies
 * on it: its version, role, scope, conversation and state.
 */
export function readSession(
  record: StoredAgentRecord,
): Result<AgentSession, AgentRecordError> {
  const invalid = (message: string) =>
    err<AgentSession, AgentRecordError>({
      kind: "invalid_agent_record",
      id: record.id,
      message,
    });
  const data = record.data;
  if (record.kind !== "session" || !isObject(data)) {
    return invalid("not a session record");
  }
  if (data.version !== 1 && data.version !== 2) {
    return invalid(`session record version ${String(data.version)}`);
  }
  if (data.mode !== undefined && data.mode !== "execute")
    return invalid("not a live agent session");
  if (
    data.id !== record.sessionId ||
    record.id !== sessionRecordId(record.sessionId)
  )
    return invalid("wrong session identity");
  if (!AGENT_ROLES.some((role) => role === data.role)) {
    return invalid(`unknown role ${String(data.role)}`);
  }
  const scopeError = agentScopeProblem(data.scope, data.version);
  if (scopeError) return invalid(scopeError);
  if (!Array.isArray(data.messages) || !Array.isArray(data.runs)) {
    return invalid("no messages");
  }
  if (
    data.runs.some(
      (run) =>
        !isObject(run) ||
        !isObject(run.context) ||
        agentScopeProblem(run.context.scope, data.version) !== undefined ||
        scratchpadScopeMismatch(data.scope, run.context.scope),
    )
  )
    return invalid("invalid run context scope");
  if (data.shownProse !== undefined && !isObject(data.shownProse))
    return invalid("invalid shown prose");
  if (!NEXT_MOVES.includes(data.next)) {
    return invalid(`unknown next move ${String(data.next)}`);
  }
  if (typeof data.systemPrompt !== "string" || typeof data.steps !== "number") {
    return invalid("no system prompt or step count");
  }
  if (data.sampler !== undefined && !isObject(data.sampler)) {
    return invalid("a sampler that isn't an object");
  }
  if (data.model !== undefined && typeof data.model !== "string") {
    return invalid("a model that isn't a string");
  }
  // The runner wrote it, and the fields it reads were checked above.
  const session = data as unknown as AgentSession;
  return ok({
    ...session,
    whole: true,
    ...(session.sampler
      ? { sampler: withoutOutputLimit(session.sampler) }
      : {}),
  });
}

/** A step of such a session. */
export function readStep(
  record: StoredAgentRecord,
): Result<AgentStep, AgentRecordError> {
  const data = record.data;
  if (
    record.kind !== "step" ||
    !isObject(data) ||
    data.version !== 1 ||
    data.session !== record.sessionId ||
    typeof data.index !== "number" ||
    record.id !== stepRecordId(record.sessionId, data.index) ||
    !isObject(data.request) ||
    !isObject(data.response) ||
    !Array.isArray(data.calls)
  ) {
    return err({
      kind: "invalid_agent_record",
      id: record.id,
      message: "not a step record of this version",
    });
  }
  // The runner wrote it, and the fields replay reads were checked above.
  return ok(data as unknown as AgentStep);
}

/** A session with every step it recorded, in order. */
export type SessionLog = {
  session: AgentSession;
  steps: AgentStep[];
  /** What going on with it takes; absent for one an earlier build kept. */
  pieces?: {
    /** What was said before it began. */
    history: readonly ChatMessage[];
    /** How many times its prompt, model or sampler were set. */
    settings: number;
  };
};

export type LoadSessionError =
  | StorageError
  | AgentRecordError
  | { kind: "no_session"; id: string };

/** The session `id` and its steps, as stored. */
export function loadSessionLog(
  storage: StorageAdapter,
  id: string,
): ResultAsync<SessionLog, LoadSessionError> {
  return storage.agentRecords
    .listForSession(id)
    .mapErr((error): LoadSessionError => error)
    .andThen((records) => {
      if (isInPieces(id, records)) return readPieces(id, records);
      const head = records.find((r) => r.id === sessionRecordId(id));
      if (head === undefined) {
        return err<SessionLog, LoadSessionError>({ kind: "no_session", id });
      }
      const session = readSession(head);
      if (session.isErr()) return err(session.error);
      const steps: AgentStep[] = [];
      for (const record of records) {
        if (record.kind !== "step") continue;
        const step = readStep(record);
        if (step.isErr()) return err(step.error);
        steps.push(step.value);
      }
      return ok({ session: session.value, steps });
    });
}

/** Every stored session, oldest first. */
export function listSessions(
  storage: StorageAdapter,
): ResultAsync<AgentSession[], LoadSessionError> {
  return storage.agentRecords
    .list()
    .mapErr((error): LoadSessionError => error)
    .andThen((records) =>
      ResultAsync.combine(
        records
          .filter(
            ({ id, sessionId }) =>
              id === sessionRecordId(sessionId) ||
              id === headRecordId(sessionId),
          )
          .map(({ sessionId }) => loadSessionLog(storage, sessionId)),
      ),
    )
    .map((logs) =>
      logs
        .map(({ session }) => session)
        .sort((a, b) => a.createdAt - b.createdAt),
    );
}
