/**
 * How a session of the story agent is kept, in the `agentRecords`
 * collection: in pieces that are written once, so that a step of a long
 * conversation adds, and sends to the server, only what is new.
 *
 *     <session>/start              what it began with
 *     <session>/settings/000001    its prompt, model and sampler, from then on
 *     <session>/run/000001         a message of the writer's and its context
 *     <session>/joined/000001      a message sent while the co-author worked
 *     <session>/step/000001        a model call and the tool calls it made
 *     <session>/conversation       the head: how many there are of each
 *
 * Only the head, and the step whose calls are being answered, are written
 * again. An edit is saved in one batch with both. The head isn't called
 * `session`, which is how builds before this tell that they can't read it.
 *
 * A step keeps its request as what it adds to the step before: the runs of
 * messages it took over from it, and the messages that are new. Reading them
 * in order gives every request whole again, as `AgentStep` has it.
 *
 * `./durable.ts` keeps the state of the library that runs a session beside
 * these. Everything a session needs is here, so that state can be made again.
 */

import { err, ok, type Result } from "neverthrow";
import type {
  ChatMessage,
  JsonObject,
  JsonValue,
  LlmRequest,
  Sampler,
  ToolCall,
} from "../llm/types";
import type { StoredAgentRecord } from "../storage/types";
import type { ShownProse } from "../story/tools";
import { toolTurnContent } from "./co-author-tools";
import { type AgentScope, packetText } from "./context";
import { AGENT_ROLES, type AgentRole } from "./profiles";
import type {
  AgentRecordError,
  AgentRun,
  AgentSession,
  AgentStep,
  JoinedMessage,
  NextMove,
  SessionLog,
  StopReason,
} from "./records";
import { agentScopeProblem, scopeVersion } from "./scope";

const PIECES_VERSION = 1;

type Start = {
  version: typeof PIECES_VERSION;
  role: AgentRole;
  scope: AgentScope;
  maxSteps: number;
  /** What was said before it began, without the system prompt. */
  history: ChatMessage[];
  /** What it had been shown of the prose, when it takes up another session. */
  shownProse?: Record<string, ShownProse>;
  createdAt: number;
};

type Settings = { systemPrompt: string; model?: string; sampler?: Sampler };

type Head = {
  version: typeof PIECES_VERSION;
  settings: number;
  runs: number;
  steps: number;
  next: NextMove;
  stopped: StopReason | null;
  updatedAt: number;
};

type Joined = JoinedMessage & { run: number };

/** Messages `from` up to `to` of what the conversation held, or a new one. */
type Part =
  | [from: number, to: number]
  | ChatMessage
  /** A user message with other messages written out in it (`transcript`). */
  | { before: string; told: Part[]; after: string };

type SentRequest = Omit<LlmRequest, "body"> & {
  /** Without the messages and the tools. */
  body: JsonObject;
  messages: Part[];
  /** Null when they are those of the step before; absent for none. */
  tools?: JsonValue;
};

type StoredStep = Omit<AgentStep, "request" | "version" | "session"> & {
  version: 2;
  request: SentRequest;
};

// ---------------------------------------------------------------------- IDs

const numbered = (index: number) => String(index).padStart(6, "0");

export const headRecordId = (session: string) => `${session}/conversation`;

const pieceId = (
  session: string,
  kind: "settings" | "run" | "joined" | "step",
  index: number,
) => `${session}/${kind}/${numbered(index)}`;

/** Whether `records` hold session `id` in pieces. */
export const isInPieces = (
  id: string,
  records: readonly StoredAgentRecord[],
): boolean => records.some((record) => record.id === headRecordId(id));

const PIECES: readonly string[] = [
  "conversation",
  "start",
  "settings",
  "run",
  "joined",
];

/** Whether a record is one of these pieces, which builds before can't read. */
export const isPiece = ({ kind, data }: StoredAgentRecord): boolean =>
  PIECES.includes(kind) ||
  (kind === "step" && isObject(data) && data.version === 2);

/**
 * Whether a session read from the server has all its pieces: what arrives
 * one at a time may be there in part.
 */
export function hasAllPieces(records: readonly StoredAgentRecord[]): boolean {
  const head = records.find(({ kind }) => kind === "conversation");
  if (head === undefined || !isObject(head.data)) return false;
  const { settings, runs, steps } = head.data;
  const count = (of: string) =>
    records.filter(({ kind }) => kind === of).length;
  const joined = records.map(({ kind, data }) =>
    kind === "step" && isObject(data) ? Number(data.joined ?? 0) : 0,
  );
  return (
    count("joined") >= Math.max(...joined) &&
    count("start") === 1 &&
    count("settings") >= Number(settings) &&
    count("run") >= Number(runs) &&
    count("step") >= Number(steps)
  );
}

// ----------------------------------------------------------------- Messages

/** The message a run sends: its context, then what the writer says. */
export const runMessage = (run: AgentRun): ChatMessage => ({
  role: "user",
  content: `${run.editedContext ?? packetText(run.context)}\n\n# The writer says\n\n${run.message}`,
});

/**
 * A message sent meanwhile. It has a context only when it is about something
 * that the turn it joins has none of.
 */
export const joinedMessage = ({
  message,
  context,
}: JoinedMessage): ChatMessage => ({
  role: "user",
  content: `${context ? `${packetText(context)}\n\n` : ""}# The writer adds, while you work\n\n${message}`,
});

/** The calls of a step under the IDs the conversation has for them. */
export function stepCalls(step: AgentStep): ToolCall[] {
  if (!step.response.ok) return [];
  return step.response.completion.toolCalls.map((call, index) => ({
    ...call,
    id: step.callIds?.[index] ?? call.id,
    function: {
      ...call.function,
      arguments: isJsonObject(call.function.arguments)
        ? call.function.arguments
        : "{}",
    },
  }));
}

const isJsonObject = (text: string): boolean => {
  try {
    return isObject(JSON.parse(text));
  } catch {
    return false;
  }
};

/** What a step added to the conversation: the answer and its calls' answers. */
export function stepMessages(step: AgentStep): ChatMessage[] {
  if (!step.response.ok || step.summary) return [];
  const { text } = step.response.completion;
  const calls = stepCalls(step);
  return calls.length === 0
    ? [{ role: "assistant", content: text }]
    : [
        {
          role: "assistant",
          content: text === "" ? null : text,
          tool_calls: calls,
        },
        ...step.calls.map(
          ({ call, result }): ChatMessage => ({
            role: "tool",
            tool_call_id: call.id,
            content: toolTurnContent(result),
          }),
        ),
      ];
}

/** The last step that asked the co-author itself. */
export const lastRequest = (
  steps: readonly AgentStep[],
): AgentStep | undefined => steps.filter((step) => !step.summary).at(-1);

/** A message, and which one of ours it is. */
export type Given = { id?: string; message: ChatMessage };

/**
 * Who said what, for whoever holds the conversation: a run's message, the
 * n-th message sent meanwhile, a step's answer. Words are no way to tell
 * them apart, since the writer may say the same thing twice.
 */
export const runMessageId = (run: number) => `run/${run}`;
export const joinedMessageId = (index: number) => `joined/${index}`;
export const answerId = (step: number) => `step/${step}`;

/**
 * What the writer has said up to run `run`, in order: each run's message,
 * then those sent during it.
 */
export function saidIn(
  runs: readonly AgentRun[],
  run = runs.length,
): { id: string; message: ChatMessage }[] {
  let joined = 0;
  return runs.slice(0, run).flatMap((each) => [
    { id: runMessageId(each.index), message: runMessage(each) },
    ...(each.joined ?? []).map((message) => ({
      id: joinedMessageId(++joined),
      message: joinedMessage(message),
    })),
  ]);
}

/**
 * The conversation after `steps`, as the next request of run `run` sends it,
 * without the system prompt: the last request, what came of it, and what the
 * writer has said since.
 */
export function givenAfter(
  history: readonly ChatMessage[],
  runs: readonly AgentRun[],
  steps: readonly AgentStep[],
  run: number,
): Given[] {
  const last = lastRequest(steps);
  const before = last ? sentMessages(last).slice(1) : history;
  const sent = new Set([
    ...runs
      .filter(({ index, takenUp }) => takenUp || index <= (last?.run ?? 0))
      .map(({ index }) => runMessageId(index)),
    ...Array.from({ length: last?.joined ?? 0 }, (_, index) =>
      joinedMessageId(index + 1),
    ),
  ]);
  return [
    ...before.map((message) => ({ message })),
    ...(last ? stepMessages(last) : []).map((message) => ({
      ...(message.role === "assistant" && last
        ? { id: answerId(last.index) }
        : {}),
      message,
    })),
    ...saidIn(runs, run).filter(({ id }) => !sent.has(id)),
  ];
}

export const messagesAfter = (
  ...conversation: Parameters<typeof givenAfter>
): ChatMessage[] => givenAfter(...conversation).map(({ message }) => message);

/** How many messages the writer has sent while the co-author worked. */
export const joinedCount = (runs: readonly AgentRun[]): number =>
  runs.reduce((count, { joined }) => count + (joined?.length ?? 0), 0);

/**
 * Whether the last step of a run answers all the writer said: it calls no
 * tool, and it was sent every message there is.
 */
export function answersAll(
  runs: readonly AgentRun[],
  steps: readonly AgentStep[],
): boolean {
  const last = lastRequest(steps);
  return (
    last?.response.ok === true &&
    last.response.completion.toolCalls.length === 0 &&
    (last.joined ?? 0) >= joinedCount(runs)
  );
}

/** The messages of a step's request. */
export const sentMessages = (step: AgentStep): ChatMessage[] =>
  // The client's `buildRequest` put them there, and `readPieces` puts back
  // the same.
  (step.request.body.messages ?? []) as ChatMessage[];

/**
 * Messages written out, for a model that is to sum them up and not to answer
 * them. Stored steps are read back through it, so a change to it needs a new
 * kind of part.
 */
export const transcript = (messages: readonly ChatMessage[]): string =>
  messages
    .flatMap((message): string[] => {
      switch (message.role) {
        case "system":
          return [];
        case "user":
          return [`[Writer]\n${message.content}`];
        case "tool":
          return [`[Tool result]\n${message.content}`];
        default:
          return [
            ...(message.content ? [`[Co-author]\n${message.content}`] : []),
            ...("tool_calls" in message
              ? message.tool_calls.map(
                  (call) =>
                    `[Co-author calls ${call.function.name}]\n${call.function.arguments}`,
                )
              : []),
          ];
      }
    })
    .join("\n\n");

/** The question that sums up `messages`: written out, between two texts. */
export type SummaryRequest = {
  before: string;
  messages: readonly ChatMessage[];
  after: string;
};

export const summaryMessage = (asked: SummaryRequest): ChatMessage => ({
  role: "user",
  content: asked.before + transcript(asked.messages) + asked.after,
});

// ------------------------------------------------------------------ Writing

const toJson = (value: unknown): JsonValue => JSON.parse(JSON.stringify(value));

const record = (
  session: string,
  id: string,
  kind: string,
  data: unknown,
  updatedAt: number,
): StoredAgentRecord => ({
  id,
  sessionId: session,
  kind,
  data: toJson(data),
  updatedAt,
});

/** The records a new session starts as. */
export function startRecords(
  session: AgentSession,
  history: readonly ChatMessage[],
): StoredAgentRecord[] {
  const start: Start = {
    version: PIECES_VERSION,
    role: session.role,
    scope: session.scope,
    maxSteps: session.maxSteps,
    history: [...history],
    ...(Object.keys(session.shownProse ?? {}).length > 0
      ? { shownProse: session.shownProse }
      : {}),
    createdAt: session.createdAt,
  };
  return [
    record(
      session.id,
      `${session.id}/start`,
      "start",
      start,
      session.createdAt,
    ),
    settingsRecord(session, 1),
    ...session.runs.map((run) => runRecord(session.id, run)),
    headRecord(session, 1),
  ];
}

export function settingsRecord(
  session: AgentSession,
  index: number,
): StoredAgentRecord {
  const { systemPrompt, model, sampler } = session;
  const settings: Settings = {
    systemPrompt,
    ...(model === undefined ? {} : { model }),
    ...(sampler === undefined ? {} : { sampler }),
  };
  return record(
    session.id,
    pieceId(session.id, "settings", index),
    "settings",
    settings,
    session.updatedAt,
  );
}

export function headRecord(
  session: AgentSession,
  settings: number,
): StoredAgentRecord {
  const head: Head = {
    version: PIECES_VERSION,
    settings,
    runs: session.runs.length,
    steps: session.steps,
    next: session.next,
    stopped: session.stopped,
    updatedAt: session.updatedAt,
  };
  return record(
    session.id,
    headRecordId(session.id),
    "conversation",
    head,
    session.updatedAt,
  );
}

export const runRecord = (
  session: string,
  { joined: _, ...run }: AgentRun,
): StoredAgentRecord =>
  record(session, pieceId(session, "run", run.index), "run", run, run.at);

export function joinedRecord(
  session: string,
  index: number,
  run: number,
  message: JoinedMessage,
): StoredAgentRecord {
  const joined: Joined = { ...message, run };
  return record(
    session,
    pieceId(session, "joined", index),
    "joined",
    joined,
    message.at,
  );
}

/**
 * The record of `step`. `previous` is the last request before it
 * (`lastRequest`), `held` what the conversation held as it was sent
 * (`messagesAfter`), and `asked` the question of a step that sums up.
 */
export function stepRecord(
  step: AgentStep,
  previous: AgentStep | undefined,
  held: readonly ChatMessage[],
  asked?: SummaryRequest,
): StoredAgentRecord {
  const { request, session, ...rest } = step;
  const { messages: _, tools, ...body } = request.body;
  const [system, ...sent] = sentMessages(step);
  const pool = poolOf(previous, held);
  const parts: Part[] = asked
    ? [
        ...(system ? partsOf([system], pool) : []),
        {
          before: asked.before,
          told: partsOf(asked.messages, pool),
          after: asked.after,
        },
      ]
    : partsOf([...(system ? [system] : []), ...sent], pool);
  const stored: StoredStep = {
    ...rest,
    version: 2,
    request: {
      ...request,
      body,
      messages: parts,
      ...(tools === undefined
        ? {}
        : {
            tools: same(tools, previous?.request.body.tools) ? null : tools,
          }),
    },
  };
  return record(
    session,
    pieceId(session, "step", step.index),
    "step",
    stored,
    step.finishedAt,
  );
}

/** What parts count from: the last system message, then the conversation. */
const poolOf = (
  previous: AgentStep | undefined,
  held: readonly ChatMessage[],
): ChatMessage[] => [
  ...(previous ? sentMessages(previous).slice(0, 1) : []),
  ...held,
];

const texts = new WeakMap<object, string>();
function textOf(message: ChatMessage): string {
  let text = texts.get(message);
  if (text === undefined) {
    text =
      message.role === "assistant" && "tool_calls" in message
        ? JSON.stringify([message.role, message.content, message.tool_calls])
        : message.role === "tool"
          ? JSON.stringify([
              message.role,
              message.content,
              message.tool_call_id,
            ])
          : JSON.stringify([message.role, message.content]);
    texts.set(message, text);
  }
  return text;
}

const same = (a: JsonValue | undefined, b: JsonValue | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

function partsOf(
  messages: readonly ChatMessage[],
  pool: readonly ChatMessage[],
): Part[] {
  const places = new Map<string, number[]>();
  for (const [index, message] of pool.entries()) {
    const text = textOf(message);
    places.set(text, [...(places.get(text) ?? []), index]);
  }
  const parts: Part[] = [];
  let next = 0;
  for (const message of messages) {
    const found = places.get(textOf(message)) ?? [];
    const at = found.find((index) => index >= next) ?? found[0];
    const last = parts.at(-1);
    if (at === undefined) parts.push(message);
    else if (Array.isArray(last) && last[1] === at) last[1] = at + 1;
    else parts.push([at, at + 1]);
    if (at !== undefined) next = at + 1;
  }
  return parts;
}

// ------------------------------------------------------------------ Reading

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

class Unreadable extends Error {}

function messagesOf(
  parts: readonly Part[],
  pool: readonly ChatMessage[],
): ChatMessage[] {
  return parts.flatMap((part): ChatMessage[] => {
    if (Array.isArray(part)) {
      const [from, to] = part;
      if (!(from >= 0 && to > from && to <= pool.length))
        throw new Unreadable("it names messages that aren't here");
      return pool.slice(from, to);
    }
    return "told" in part
      ? [
          summaryMessage({
            before: part.before,
            messages: messagesOf(part.told, pool),
            after: part.after,
          }),
        ]
      : [part];
  });
}

/** The pieces of one kind, in order, with none left out. */
function piecesOf<T>(
  id: string,
  records: readonly StoredAgentRecord[],
  kind: "settings" | "run" | "joined" | "step",
): T[] {
  const found = records
    .filter((each) => each.kind === kind)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  return found.map((each, index) => {
    if (each.id !== pieceId(id, kind, index + 1) || !isObject(each.data))
      throw new Unreadable(`${kind} ${index + 1} is missing`);
    // `runner.ts` wrote it; what is read back is checked as it is used.
    return each.data as T;
  });
}

/** Session `id` from its pieces, with every request whole again. */
export function readPieces(
  id: string,
  records: readonly StoredAgentRecord[],
): Result<SessionLog, AgentRecordError> {
  const invalid = (record: string, message: string) =>
    err<SessionLog, AgentRecordError>({
      kind: "invalid_agent_record",
      id: record,
      message,
    });
  const data = (key: string) => records.find((each) => each.id === key)?.data;
  const head = data(headRecordId(id));
  const start = data(`${id}/start`);
  for (const [key, piece] of [
    [headRecordId(id), head],
    [`${id}/start`, start],
  ] as const)
    if (!isObject(piece) || piece.version !== PIECES_VERSION)
      return invalid(
        key,
        isObject(piece)
          ? `record version ${String(piece.version)}`
          : "it is missing",
      );
  // Their versions were checked, and the runner wrote what they hold.
  const { next, stopped, steps: count, updatedAt } = head as unknown as Head;
  const began = start as unknown as Start;
  if (!AGENT_ROLES.some((role) => role === began.role))
    return invalid(`${id}/start`, `unknown role ${String(began.role)}`);
  const problem = agentScopeProblem(began.scope, scopeVersion(began.scope));
  if (problem) return invalid(`${id}/start`, problem);
  try {
    const all = piecesOf<Settings>(id, records, "settings");
    const settings = all.at(-1);
    if (settings === undefined) return invalid(id, "it has no prompt");
    const joined = piecesOf<Joined>(id, records, "joined");
    const runs = piecesOf<AgentRun>(id, records, "run").map((run) => {
      const added = joined
        .filter((each) => each.run === run.index)
        .map(({ run: _, ...message }) => message);
      return added.length === 0 ? run : { ...run, joined: added };
    });
    const steps: AgentStep[] = [];
    const shownProse = { ...began.shownProse };
    for (const stored of piecesOf<StoredStep>(id, records, "step")) {
      const { request, ...rest } = stored;
      if (rest.version !== 2) throw new Unreadable("a step of another version");
      const previous = lastRequest(steps);
      const pool = poolOf(
        previous,
        messagesAfter(began.history, runs, steps, rest.run),
      );
      const { messages, tools, body, ...sent } = request;
      const { stream, ...settled } = body;
      const allTools = tools === null ? previous?.request.body.tools : tools;
      steps.push({
        ...rest,
        session: id,
        request: {
          ...sent,
          // In the order `buildRequest` sends them.
          body: {
            ...settled,
            messages: messagesOf(messages, pool),
            ...(allTools === undefined ? {} : { tools: allTools }),
            ...(stream === undefined ? {} : { stream }),
          },
        },
      });
      for (const call of rest.calls) Object.assign(shownProse, call.shown);
    }
    return ok({
      session: {
        version: scopeVersion(began.scope),
        mode: "execute",
        id,
        role: began.role,
        scope: began.scope,
        ...settings,
        maxSteps: began.maxSteps,
        messages: [
          { role: "system", content: settings.systemPrompt },
          ...messagesAfter(began.history, runs, steps, runs.length),
        ],
        runs,
        next,
        stopped,
        steps: count,
        shownProse,
        createdAt: began.createdAt,
        updatedAt,
      },
      steps,
      pieces: { history: began.history, settings: all.length },
    });
  } catch (cause) {
    if (cause instanceof Unreadable) return invalid(id, cause.message);
    throw cause;
  }
}
