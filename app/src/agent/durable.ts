/**
 * The one module that imports `pi-durable`, the library that runs a discussion
 * with the co-author (`./runner.ts`). Nothing else may, so that the library
 * can be replaced by changing this file, and so that a page that never talks
 * to the co-author never loads it.
 *
 * `openWorldStore` keeps the library's own state in the world's storage. Each
 * of its commits is one agent record, never changed once written, and opening
 * the store plays them again, which is how the library's own file store
 * works:
 *
 *     <conversation>/state/000001    { version, seq, writes }
 *
 * They say only how far the library has got. What was said, asked and changed
 * is in records of our own (`./conversation.ts`) that are read without it, so
 * the commits stay on the device: the change log doesn't name them and sync
 * doesn't send them (`isLocalAgentRecord` in `../storage/change-log.ts`).
 */

import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type {
  Api,
  AssistantMessage,
  Message,
  Model,
} from "@earendil-works/pi-ai";
import { createModels, createProvider } from "@earendil-works/pi-ai/models";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import {
  AssistantEntry,
  type CommitResult,
  CompactionTask,
  ConversationIdle,
  type Cursor,
  createRegistry,
  defineEntry,
  defineExtension,
  defineTool,
  Harness,
  hook,
  LiveDoc,
  MemoryStorage,
  type RunFailureReason,
  type Seq,
  type StorageWrite,
  ToolResultEntry,
  ToolTask,
  UserEntry,
  type UserInput,
} from "@earendil-works/pi-durable";
import { parseToolArguments } from "../llm/parse";
import type { ChatMessage, JsonObject, ToolCall } from "../llm/types";
import type {
  StorageAdapter,
  StorageError,
  StoredAgentRecord,
} from "../storage/types";
import type { Given } from "./conversation";

const STATE_VERSION = 1;

/** The commits are apart from the session's own records, which are read often. */
const stateSession = (conversation: string) => `${conversation}/state`;

const stateRecordId = (conversation: string, seq: number) =>
  `${stateSession(conversation)}/${String(seq).padStart(6, "0")}`;

/** The world couldn't store or give back the library's state. */
export class DurableStorageError extends Error {
  override readonly name = "DurableStorageError";
}

const commitOf = (
  record: StoredAgentRecord,
): { seq: Seq; writes: readonly StorageWrite[] } => {
  const data = record.data;
  if (
    typeof data !== "object" ||
    data === null ||
    Array.isArray(data) ||
    data.version !== STATE_VERSION ||
    typeof data.seq !== "number" ||
    !Array.isArray(data.writes)
  )
    throw new DurableStorageError(`${record.id} is not a commit of this build`);
  // `WorldStore.commit` wrote it, and playing it again checks every ID in it.
  return data as unknown as { seq: Seq; writes: readonly StorageWrite[] };
};

/**
 * The library's store, over the world's. Everything is read from memory, and
 * a commit is one record more, saved before the library hears that it stands.
 */
class WorldStore extends MemoryStorage {
  constructor(
    private readonly world: Pick<StorageAdapter, "batch">,
    private readonly owner: string,
  ) {
    super();
  }

  replay(records: readonly StoredAgentRecord[]): void {
    const commits = records.map(commitOf).sort((a, b) => a.seq - b.seq);
    for (const { seq, writes } of commits)
      this.prepareCommit(writes, seq).apply();
  }

  override async commit(
    batches: readonly (readonly StorageWrite[])[],
    receive: (index: number, seq: Seq) => void,
    _context: Context,
  ): Promise<CommitResult> {
    const records: StoredAgentRecord[] = [];
    const seqs: Seq[] = [];
    let refused: { error: unknown } | undefined;
    const at = Date.now();
    for (const batch of batches) {
      try {
        const prepared = this.prepareCommit(batch);
        records.push({
          id: stateRecordId(this.owner, prepared.seq),
          sessionId: stateSession(this.owner),
          kind: "state",
          data: {
            version: STATE_VERSION,
            seq: prepared.seq,
            writes: prepared.writes as unknown as JsonValue[],
          },
          updatedAt: at,
        });
        seqs.push(prepared.apply());
      } catch (error) {
        refused = { error };
        break;
      }
    }
    if (records.length > 0) {
      const saved = await this.world.batch(
        records.map((record) => ({ kind: "saveAgentRecord", record })),
      );
      // Memory is ahead of the world now. The throw ends the library's
      // session, and the next one is opened from what the world holds.
      if (saved.isErr())
        throw new DurableStorageError(
          `The agent's state couldn't be saved (${saved.error.kind})`,
          { cause: saved.error },
        );
    }
    for (const [index, seq] of seqs.entries()) receive(index, seq);
    return refused === undefined
      ? { kind: "stored", stored: seqs.length }
      : { kind: "refused", stored: seqs.length, refused: refused.error };
  }
}

/** The library's store for `conversation`, as the world last held it. */
export async function openWorldStore(
  storage: Pick<StorageAdapter, "batch" | "agentRecords">,
  conversation: string,
): Promise<MemoryStorage> {
  const records = await storage.agentRecords.listForSession(
    stateSession(conversation),
  );
  if (records.isErr())
    throw new DurableStorageError(
      `The agent's state couldn't be read (${records.error.kind})`,
      { cause: records.error },
    );
  const store = new WorldStore(storage, conversation);
  store.replay(records.value);
  return store;
}

// ------------------------------------------------------------------ Running

/** What the model answered, or why it didn't. */
export type DurableReply =
  | {
      ok: true;
      text: string;
      /** Each with an ID no other call of the conversation has. */
      calls: readonly ToolCall[];
      /** The answer's own. */
      id?: string;
      /** The size of what was sent and answered, as the client counts it. */
      tokens: number;
    }
  /** `too_long` shortens the conversation and asks once more. */
  | { ok: false; reason: "failed" | "too_long"; message: string };

/**
 * What the library asks of the runner. Any of them may throw, which halts
 * the go with that error and leaves what was asked for still to do.
 */
export interface DurableHost {
  /** Every tool a call may name, offered or not. */
  readonly tools: readonly string[];
  /** The conversation's room in the model's window, as `tokens` counts. */
  readonly room: number;
  /** The most model calls with tools that one go may make. */
  readonly maxSteps: number;
  /**
   * The conversation so far, for a store that has nothing yet, and the IDs
   * of the writer's messages in it.
   */
  seed(): { messages: readonly Given[]; said: readonly string[] };
  /**
   * The ID of the newest answer in our own records, once its calls are all
   * answered. A store that never heard it is behind them, and is made again.
   */
  readonly newest?: string;
  /**
   * Asks the model. `messages` has no system prompt, and `ids` are those of
   * its messages that were given with one.
   */
  ask(
    messages: readonly ChatMessage[],
    ids: ReadonlySet<string>,
    signal: AbortSignal,
  ): Promise<DurableReply>;
  /** The summary that takes the place of `messages`, or why there is none. */
  summarize(
    messages: readonly ChatMessage[],
    ids: ReadonlySet<string>,
    signal: AbortSignal,
  ): Promise<{ ok: true; text: string } | { ok: false; message: string }>;
  /**
   * Runs a call and gives what the model is told. It is asked again for a
   * call that a closed page left running, so it must not do the work twice.
   */
  run(callId: string, signal: AbortSignal): Promise<string>;
  /**
   * What the model is told about a call, given what the library would tell
   * it. The library answers those it never ran: for a tool that isn't
   * there, or because the writer stopped.
   */
  answered(callId: string, told: string): Promise<string>;
}

/** How a go ended. `limit`: it made `maxSteps` calls. */
export type DurableEnd =
  | { kind: "answered" }
  | { kind: "stopped" }
  | { kind: "limit" }
  | { kind: "failed"; message: string };

/** A message of the writer's. Its ID keeps it from being given twice. */
export type Said = { id: string; text: string };

export interface DurableConversation {
  /** Whether it was given message `id`. */
  has(id: string): Promise<boolean>;
  /** Whether a turn is going on, or was when the page closed. */
  busy(): Promise<boolean>;
  /** Gives it messages of the writer's and works until nothing is left. */
  say(messages: readonly Said[]): Promise<DurableEnd>;
  /**
   * Gives it a message while it works, to be seen with the results of the
   * calls being made now. False, and nothing given, when it isn't working.
   */
  join(message: Said): Promise<boolean>;
  /** Takes up what a closed page, a failure or a stop cut off. */
  goOn(): Promise<DurableEnd>;
  /** Stops the go: the model call is dropped and the calls are answered. */
  stop(): Promise<void>;
  /** Ends it for now. What it was doing is taken up by `goOn`. */
  close(): Promise<void>;
}

const context = BACKGROUND_CONTEXT;
const PROVIDER = "world";
const MODEL = "co-author";
const API: Api = "demiurge";

/** Which of the writer's messages a store made from our records began with. */
const SeedEntry = defineEntry<{ said: string[] }>("demiurge.seed");

const usage = (tokens: number): AssistantMessage["usage"] => ({
  input: tokens,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: tokens,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
});

const assistant = (
  content: AssistantMessage["content"],
  stopReason: AssistantMessage["stopReason"],
  tokens: number,
  { errorMessage, id }: { errorMessage?: string; id?: string } = {},
): AssistantMessage => ({
  role: "assistant",
  content,
  api: API,
  provider: PROVIDER,
  model: MODEL,
  usage: usage(tokens),
  stopReason,
  timestamp: Date.now(),
  ...(errorMessage === undefined ? {} : { errorMessage }),
  ...(id === undefined ? {} : { responseId: id }),
});

/** The writer's words, with which message they are in the library's field for that. */
const userContent = (text: string, id?: string): UserInput =>
  id === undefined ? text : [{ type: "text", text, textSignature: id }];

/** The IDs `messages` were given with. */
const idsIn = (messages: readonly Message[]): Set<string> =>
  new Set(
    messages.flatMap((message) =>
      message.role === "user" && typeof message.content !== "string"
        ? message.content.flatMap((part) =>
            part.type === "text" && part.textSignature !== undefined
              ? [part.textSignature]
              : [],
          )
        : message.role === "assistant" && message.responseId !== undefined
          ? [message.responseId]
          : [],
    ),
  );

const answer = (
  text: string,
  calls: readonly ToolCall[],
): AssistantMessage["content"] => [
  ...(text === "" ? [] : [{ type: "text" as const, text }]),
  ...calls.map((call) => ({
    type: "toolCall" as const,
    id: call.id,
    name: call.function.name,
    arguments: parseToolArguments(call).unwrapOr({}) as JsonObject,
  })),
];

const aborted = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
  });

const textOf = (content: Message["content"]): string =>
  typeof content === "string"
    ? content
    : content.map((part) => (part.type === "text" ? part.text : "")).join("");

/** The library's messages as the app's client sends them. */
function toChat(messages: readonly Message[]): ChatMessage[] {
  return messages.flatMap((message): ChatMessage[] => {
    switch (message.role) {
      case "user":
        return [{ role: "user", content: textOf(message.content) }];
      case "toolResult":
        return [
          {
            role: "tool",
            tool_call_id: message.toolCallId,
            content: textOf(message.content),
          },
        ];
      case "assistant": {
        const text = textOf(message.content);
        const calls = message.content.flatMap((part): ToolCall[] =>
          part.type === "toolCall"
            ? [
                {
                  id: part.id,
                  type: "function",
                  function: {
                    name: part.name,
                    arguments: JSON.stringify(part.arguments),
                  },
                },
              ]
            : [],
        );
        return calls.length === 0
          ? [{ role: "assistant", content: text }]
          : [
              {
                role: "assistant",
                content: text === "" ? null : text,
                tool_calls: calls,
              },
            ];
      }
      default:
        // The system prompt and the tools are the runner's.
        return [];
    }
  });
}

/** An entry of the library's transcript for a message it never saw. */
function entryOf(
  { id, message }: Given,
  names: ReadonlyMap<string, string>,
): { kind: string; model: Message[]; data?: JsonValue } | null {
  const timestamp = Date.now();
  switch (message.role) {
    case "system":
      return null;
    case "user":
      return {
        kind: UserEntry.kind,
        model: [
          {
            role: "user",
            content: userContent(message.content, id),
            timestamp,
          },
        ],
      };
    case "tool":
      return {
        kind: ToolResultEntry.kind,
        data: { diagnostics: [] },
        model: [
          {
            role: "toolResult",
            toolCallId: message.tool_call_id,
            toolName: names.get(message.tool_call_id) ?? "",
            content: [{ type: "text", text: message.content }],
            isError: false,
            timestamp,
          },
        ],
      };
    default: {
      const calls = "tool_calls" in message ? message.tool_calls : [];
      return {
        kind: AssistantEntry.kind,
        model: [
          assistant(
            answer(message.content ?? "", calls),
            calls.length === 0 ? "stop" : "toolUse",
            0,
            id === undefined ? {} : { id },
          ),
        ],
      };
    }
  }
}

/**
 * The conversation `id`, ready to go on. What the store lacks is taken from
 * `host.seed()`, so a store can always be made again from our own records.
 *
 * It is made again when it is behind them: an answer is kept before the
 * library hears it, and a stop or a closed page can come between. Going on
 * without that answer would ask for it a second time, or leave the model
 * without what the writer was shown.
 */
export async function openConversation(
  storage: Pick<StorageAdapter, "batch" | "agentRecords">,
  id: string,
  host: DurableHost,
): Promise<DurableConversation> {
  const talk = await open(storage, id, host);
  if (host.newest === undefined || (await talk.heard()) === host.newest)
    return talk;
  await talk.close();
  await forget(storage, id);
  return open(storage, id, host);
}

/**
 * Takes the library's state away, newest first: whatever is left when the
 * page closes in the middle is the state as it once was, and still behind.
 */
async function forget(
  storage: Pick<StorageAdapter, "agentRecords">,
  id: string,
): Promise<void> {
  const failed = (cause: StorageError) =>
    new DurableStorageError(
      `The agent's state couldn't be made again (${cause.kind})`,
      { cause },
    );
  const records = await storage.agentRecords.listForSession(stateSession(id));
  if (records.isErr()) throw failed(records.error);
  const ids = records.value.map((record) => record.id).sort();
  for (const record of ids.reverse()) {
    const gone = await storage.agentRecords.delete(record);
    if (gone.isErr()) throw failed(gone.error);
  }
}

async function open(
  storage: Pick<StorageAdapter, "batch" | "agentRecords">,
  id: string,
  host: DurableHost,
): Promise<DurableConversation & { heard(): Promise<string | undefined> }> {
  const store = await openWorldStore(storage, id);
  const model: Model<Api> = {
    id: MODEL,
    name: MODEL,
    api: API,
    provider: PROVIDER,
    baseUrl: "",
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: host.room,
    maxTokens: host.room,
  };
  /** Why the last summary couldn't be made. */
  let unsummarized: string | undefined;
  /** Rejects with what halted the go: the store's error, or the host's. */
  const halted = Promise.withResolvers<never>();
  halted.promise.catch(() => undefined);
  /**
   * What the host does for the library. When it throws, the library hears
   * nothing until it is closed, so it takes the work for unfinished. After a
   * stop it is only waited for, since a call may be saving what it did.
   */
  const asked = async <T>(
    signal: AbortSignal | undefined,
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> => {
    const until = signal ?? new AbortController().signal;
    try {
      return await work(until);
    } catch (cause) {
      if (!until.aborted) {
        halted.reject(cause);
        await aborted(until);
      }
      throw cause;
    }
  };
  /** As `asked`, for the model: its answer is of no use after a stop. */
  const awaited = <T>(
    signal: AbortSignal | undefined,
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<T | null> =>
    asked(signal, (until) =>
      Promise.race([work(until), aborted(until).then(() => null)]),
    );

  const stream = (
    _model: Model<Api>,
    { messages }: { messages: readonly Message[] },
    options?: { signal?: AbortSignal },
  ) => {
    const events = createAssistantMessageEventStream();
    const fail = (message: string, reason: "error" | "aborted" = "error") => {
      const failed = assistant([], reason, 0, { errorMessage: message });
      events.push({ type: "error", reason, error: failed });
      events.end(failed);
    };
    const ask = async () => {
      if (unsummarized !== undefined) {
        const message = unsummarized;
        unsummarized = undefined;
        return fail(message);
      }
      const reply = await awaited(options?.signal, (signal) =>
        host.ask(toChat(messages), idsIn(messages), signal),
      );
      if (reply === null || options?.signal?.aborted)
        return fail("Stopped", "aborted");
      if (!reply.ok)
        return fail(
          reply.reason === "too_long"
            ? `prompt is too long: ${reply.message}`
            : reply.message,
        );
      const reason = reply.calls.length === 0 ? "stop" : "toolUse";
      const message = assistant(
        answer(reply.text, reply.calls),
        reason,
        reply.tokens,
        reply.id === undefined ? {} : { id: reply.id },
      );
      events.push({ type: "done", reason, message });
      events.end(message);
    };
    ask().catch((cause: unknown) => fail(String(cause)));
    return events;
  };

  const models = createModels();
  models.setProvider(
    createProvider({
      id: PROVIDER,
      // The app's client knows the keys, and the library is told of none.
      auth: {
        apiKey: { name: PROVIDER, resolve: async () => ({ auth: {} }) },
      },
      models: [model],
      api: { stream, streamSimple: stream },
    }),
  );

  const registry = createRegistry();
  registry.install(
    defineExtension({
      name: "co-author",
      tools: host.tools.map((name) =>
        defineTool({
          name,
          description: "",
          // The tool itself says what is wrong with its arguments.
          parameters: { type: "object" },
          replay: "safe",
          outputLimits: {
            maxBytes: Number.MAX_SAFE_INTEGER,
            maxLines: Number.MAX_SAFE_INTEGER,
          },
          execute: async (_args, api, { abortSignal }) => ({
            output: [
              {
                type: "text" as const,
                text: await asked(abortSignal, (signal) =>
                  host.run(api.callId, signal),
                ),
              },
            ],
          }),
        }),
      ),
      hooks: [
        hook(ToolTask, {
          afterTool: async (call, result, _api, { abortSignal }) => ({
            ...(result.control ? { control: result.control } : {}),
            output: [
              {
                type: "text" as const,
                text: await asked(abortSignal, () =>
                  host.answered(call.id, textOf(result.output ?? [])),
                ),
              },
            ],
          }),
        }),
        hook(CompactionTask, {
          beforeCompact: async ({ messages }, _api, { abortSignal }) => {
            const summary = await awaited(abortSignal, (signal) =>
              host.summarize(toChat(messages), idsIn(messages), signal),
            );
            if (summary === null) return { kind: "decline" };
            if (summary.ok) return { kind: "summary", summary: summary.text };
            // The library would summarize with a prompt of its own. Declining
            // and failing the request that needed the room is the same end.
            unsummarized = summary.message;
            return { kind: "decline" };
          },
        }),
      ],
    }),
  );

  const harness = await Harness.open(
    store,
    {
      models,
      registry,
      settings: {
        // The writer tries a failed call again; the runner keeps each.
        retry: { enabled: false, maxRetries: 0 },
        compaction: {
          // The library counts what came since the last answer more
          // generously than the app's client does.
          reserveTokens: Math.floor(host.room / 6),
          keepRecentTokens: Math.floor(host.room / 8),
          backgroundTokens: 0,
        },
        progress: { persistWithinMs: Number.POSITIVE_INFINITY },
        toolExecution: "sequential",
        steeringMode: "all",
      },
      onReport: (report) => {
        if (report.kind === "storage_failed") halted.reject(report.error);
        // A page that closed on a call is what it is there for.
        else if (report.kind !== "task_interrupted")
          console.warn("The co-author's library reported", report);
      },
    },
    context,
  );
  /** `work`, unless the go is halted, which would leave it waiting. */
  const guarded = <T>(work: Promise<T>): Promise<T> =>
    Promise.race([halted.promise, work]);

  const { messages: seed, said } = host.seed();
  const names = new Map(
    seed.flatMap(({ message }) =>
      "tool_calls" in message
        ? message.tool_calls.map((call) => [call.id, call.function.name])
        : [],
    ),
  );
  const agent = {
    model: { provider: PROVIDER, modelId: MODEL },
    maxTurns: host.maxSteps,
  };
  const root = await guarded(
    harness.root(context, {
      agent,
      init: async (tx, conversation) => {
        await tx.appendEntry(SeedEntry, conversation, {
          data: { said: [...said] },
        });
        for (const given of seed) {
          const entry = entryOf(given, names);
          if (entry) await tx.appendEntry(conversation, entry);
        }
      },
    }),
  );
  if ((await guarded(root.agent(context))).maxTurns !== host.maxSteps)
    await guarded(root.configure({ maxTurns: host.maxSteps }, context));

  const input = ({ id, text }: Said) => ({
    type: "input" as const,
    content: userContent(text, id),
    requestId: id,
    whenBusy: "steer" as const,
    // Stopping doesn't take back what the writer said.
    onAbort: "keep" as const,
  });
  const live = () => guarded(harness.snapshot(LiveDoc, root.id, context));
  const settled = async () => {
    await guarded(root.waitForIdle(context));
    return (await live())?.runFailure;
  };
  const first = (
    await guarded(root.entries({ order: "ascending" }, 2, undefined, context))
  ).items.find((entry) => SeedEntry.is(entry));
  const seeded = new Set(SeedEntry.is(first) ? first.data.said : []);

  return {
    heard: async () => {
      let cursor: Cursor | undefined;
      do {
        const page = await guarded(root.entries({}, 50, cursor, context));
        for (const { kind, model } of page.items)
          if (kind === AssistantEntry.kind)
            for (const id of idsIn(model ?? [])) return id;
        cursor = page.next;
      } while (cursor !== undefined);
      return undefined;
    },
    has: async (id) =>
      seeded.has(id) ||
      (await store.submissionByRequest(root.id, id, context)) !== undefined,
    busy: async () => (await live())?.run !== undefined,
    say: async (messages) => {
      const last = messages.at(-1);
      // An input starts a run at once, which would answer the first before
      // it was given the second. Only the last is one; the rest are written.
      for (const message of messages) {
        const entry = entryOf(
          { id: message.id, message: { role: "user", content: message.text } },
          names,
        );
        await guarded(
          root.submit(
            message === last || entry === null
              ? input(message)
              : { type: "write", requestId: message.id, entry },
            context,
          ),
        );
      }
      return endOf(await settled());
    },
    join: async (message) => {
      try {
        await guarded(
          root.submit({ ...input(message), whenIdle: "reject" }, context),
        );
        return true;
      } catch (cause) {
        if (cause instanceof ConversationIdle) return false;
        throw cause;
      }
    },
    goOn: async () => {
      if ((await live())?.run !== undefined) {
        harness.resume();
        const failure = await settled();
        // The page closed on a model call, which only ends the go.
        if (failure?.reason !== "interrupted") return endOf(failure);
      }
      await guarded(root.submit({ type: "continue" }, context));
      return endOf(await settled());
    },
    stop: async () => {
      await guarded(root.abort(context));
    },
    // What halted it was told to whoever waited for it.
    close: () => harness.close(context).catch(() => undefined),
  };
}

function endOf(
  failure: { reason: RunFailureReason; detail?: string } | undefined,
): DurableEnd {
  if (failure === undefined) return { kind: "answered" };
  switch (failure.reason) {
    // It had answered all there was.
    case "nothing_to_answer":
      return { kind: "answered" };
    case "aborted":
      return { kind: "stopped" };
    case "turn_limit":
      return { kind: "limit" };
    default:
      return { kind: "failed", message: failure.detail ?? failure.reason };
  }
}
