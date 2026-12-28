/** Staging has its own durable record and never creates a live session or
 * step. Retry uses a fresh run ID; an interrupted attempt cannot be resumed. */
import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  ResultAsync,
} from "neverthrow";
import { buildRequest, send } from "../llm/client";
import { parseToolArguments } from "../llm/parse";
import type {
  ChatMessage,
  JsonValue,
  LlmRequest,
  ToolCall,
  ToolResultMessage,
} from "../llm/types";
import type { ChangeOrigin } from "../storage/change-log";
import { failure } from "../storage/internal";
import { MAX_KEY_LENGTH, MAX_RECORD_BYTES } from "../storage/limits";
import { createMemoryStorage } from "../storage/memory";
import { recordedAs } from "../storage/origin";
import type {
  StorageAdapter,
  StorageError,
  StoredAgentRecord,
  StoredDocument,
} from "../storage/types";
import { applyStoryCommands } from "../story/commands";
import { isScratchpadId } from "../story/scratchpad-id";
import {
  loadStoryIdentities,
  type StoryRecordChange,
  type StoryStoreError,
  saveStory,
  transactStory,
} from "../story/store";
import { type Story, storyFromJson } from "../story/story";
import {
  array,
  integer,
  nullable,
  oneOf,
  type Schema,
  object as shape,
  string,
} from "../story/tool-schema";
import {
  executeStoryToolCall,
  STORY_TOOLS,
  type StoryToolRefusal,
  type StoryToolResult,
  storyTool,
  storyToolDefinitions,
  storyToolResultContent,
} from "../story/tools";
import { activeStory, trashedDocuments } from "../story/trash";
import { type ModelBinding, toolAccess } from "./profiles";
import {
  checkGuards,
  effects,
  effectValues,
  json,
  keptCalls,
  object,
  PROPOSAL_MUTATIONS,
  type ProposalPlan,
  type ProposalProblem,
  planProposal,
  problem,
  proposalCommand,
  same,
} from "./proposal-plan";
import {
  type RunOptions as AgentRunOptions,
  type Complete,
  conversationIds,
} from "./runner";

export type RunOptions = AgentRunOptions & {
  /** Checked before each model call and each tool call; true stops there. */
  shouldPause?: () => boolean;
};

/**
 * The model's calls as the conversation will hold them. Arguments that
 * aren't a JSON object are sent back as `{}`, since some servers refuse to
 * render a turn holding broken JSON; the tool result tells the model what was
 * wrong.
 */
function conversationCalls(
  messages: readonly ChatMessage[],
  calls: readonly ToolCall[],
  step: number,
): ToolCall[] {
  const ids = conversationIds(
    messages.flatMap((message) =>
      "tool_calls" in message ? message.tool_calls.map(({ id }) => id) : [],
    ),
    calls,
    step,
  );
  return calls.map((call, index) => ({
    ...call,
    id: ids[index] ?? call.id,
    function: {
      ...call.function,
      arguments: parseToolArguments(call).isOk()
        ? call.function.arguments
        : "{}",
    },
  }));
}

/** In version 1 a call could link to a record created later in the run, and
 * one refused call ended it. Since version 2 each call is checked against what
 * comes before it, and a refused call is answered and left out of the set.
 * It also saves the conversation once (`savedRequest`). New runs are version 2.
 * Saved version 1 records still load by their rules. */
export type ProposalVersion = 1 | 2;
export const PROPOSAL_VERSION: ProposalVersion = 2;
/** Tool calls a whole run may make, over all its steps. */
const MAX_CALLS = 256;
export const proposalRecordId = (id: string) => `${id}/proposal`;
export const PROPOSAL_TOOLS = STORY_TOOLS.filter(
  (t) => t.kind === "query" || PROPOSAL_MUTATIONS.some((n) => n === t.name),
).map((t) => t.name);
export type ProposalSource = { kind: string; text: string; context?: string };
export type ProposalStep = {
  request: LlmRequest;
  response: JsonValue;
  answers: ToolResultMessage[];
};
export type Proposal = {
  version: ProposalVersion;
  mode: "stage";
  id: string;
  source: ProposalSource;
  systemPrompt: string;
  documents: StoredDocument[];
  state:
    | "collecting"
    | "pending"
    | "applied"
    | "declined"
    | "failed"
    | "cancelled";
  reason: string | null;
  snapshot: Story;
  generations: Record<string, string | null>;
  offered: string[];
  maxSteps: number;
  calls: ToolCall[];
  steps: ProposalStep[];
  review: ProposalPlan | null;
  outcome: { at: number; changes: readonly StoryRecordChange[] } | null;
  createdAt: number;
  updatedAt: number;
};
export type ProposalError = StoryStoreError | ProposalProblem;
const jsonSchema: Schema<JsonValue> = {
  json: {},
  parse: (v) => {
    try {
      return ok(json(v));
    } catch {
      return err([{ path: "", message: "Expected JSON." }]);
    }
  },
};
const callSchema = shape({
  id: string(),
  type: oneOf(["function"]),
  function: shape({ name: string(), arguments: string() }),
});
const completionSchema = shape({
  text: string(),
  toolCalls: array(callSchema),
  logprobs: jsonSchema,
  finishReason: nullable(string()),
  model: nullable(string()),
});
const sourceSchema = shape(
  { kind: string(), text: string() },
  { context: string() },
);
const recordSchema = shape({
  version: integer(),
  mode: oneOf(["stage"]),
  id: string(),
  source: sourceSchema,
  systemPrompt: string(),
  documents: array(jsonSchema),
  state: oneOf([
    "collecting",
    "pending",
    "applied",
    "declined",
    "failed",
    "cancelled",
  ]),
  reason: nullable(string()),
  snapshot: jsonSchema,
  generations: jsonSchema,
  offered: array(string()),
  maxSteps: integer(),
  calls: array(callSchema),
  steps: array(
    shape({
      request: shape({
        profile: string(),
        endpoint: oneOf(["chat"]),
        url: string(),
        body: jsonSchema,
      }),
      response: jsonSchema,
      answers: array(
        shape({
          role: oneOf(["tool"]),
          tool_call_id: string(),
          content: string(),
        }),
      ),
    }),
  ),
  review: nullable(jsonSchema),
  outcome: nullable(
    shape({
      at: integer(),
      changes: array(
        shape({
          id: string(),
          kind: string(),
          before: nullable(jsonSchema),
          after: nullable(jsonSchema),
        }),
      ),
    }),
  ),
  createdAt: integer(),
  updatedAt: integer(),
});
// Older builds check every key of the embedded story too. Keep its
// original array order for replay, omitting only unused new collections.
function proposalSnapshot(story: Story) {
  const result: Partial<Story> = { ...story };
  for (const key of [
    "beats",
    "rules",
    "relationships",
    "entityStates",
    "etudes",
    "etudeLinks",
  ] as const)
    if (story[key].length === 0) delete result[key];
  return result;
}
export const proposalRecord = (p: Proposal): StoredAgentRecord => ({
  id: proposalRecordId(p.id),
  sessionId: p.id,
  kind: "proposal",
  data: json({ ...p, snapshot: proposalSnapshot(p.snapshot) }),
  updatedAt: p.updatedAt,
});

// Leave room for a terminal reason even when collection fills the record.
const durableLimit = MAX_RECORD_BYTES - 1024;
const recordBytes = (p: Proposal) =>
  new TextEncoder().encode(JSON.stringify(proposalRecord(p))).byteLength;
const sizeProblem = () =>
  problem(
    "This proposal is too large to save and sync. Use a smaller source or fewer changes.",
  );
function fits(p: Proposal): boolean {
  if (recordBytes(p) > durableLimit) return false;
  if (p.state !== "pending" || !p.review) return true;
  // Acceptance duplicates canonical before/after values in its atomic outcome.
  return (
    recordBytes({
      ...p,
      state: "applied",
      updatedAt: Number.MAX_SAFE_INTEGER,
      outcome: {
        at: Number.MAX_SAFE_INTEGER,
        changes: p.review.effects.map(({ id, kind, before, after }) => ({
          id,
          kind,
          before,
          after,
        })),
      },
    }) <= durableLimit
  );
}
/** The rules each version of a run was told. `readProposal` compares them with
 * the saved requests, so changing one here makes saved reviews unreadable:
 * different rules need a new version. */
const STAGE_RULES: Record<ProposalVersion, string> = {
  1: "Stage mode: mutations are queued, never applied. Supply canonical string IDs; forward references may name later creates. Finish with a tool-free response. Queries read the original active snapshot.",
  2: "Stage mode: mutations are queued, never applied. Supply canonical string IDs. A call can refer to a record that exists or to one an earlier call created, so create a record before you link to it. A refused call is not queued: read the reason, correct the call and make it again. Queries read the original active snapshot, without what you have queued. Finish with a tool-free response.",
};
export const proposalInitialMessages = (
  p: Pick<Proposal, "version" | "systemPrompt" | "source">,
): ChatMessage[] => [
  {
    role: "system",
    content: `${p.systemPrompt}\n${STAGE_RULES[p.version]}`,
  },
  {
    role: "user",
    content: `${p.source.text}${p.source.context === undefined ? "" : `\n\n${p.source.context}`}`,
  },
];
const queuedAnswer = (call: ToolCall) =>
  JSON.stringify({
    ok: true,
    kind: "queued",
    tool: call.function.name,
    applied: false,
  });
/** The request as step `index` saves it. Every request repeats the conversation
 * so far, and what the model read of the world with it, so saving each one
 * whole would pass the record limit in a few steps on a world of some hundred
 * records. After the first, `readProposal` rebuilds the messages from the
 * steps before and the tools from `offered`. */
function savedRequest(
  version: ProposalVersion,
  index: number,
  request: LlmRequest,
): LlmRequest {
  if (version === 1 || index === 0) return request;
  const { messages: _messages, tools: _tools, ...body } = request.body;
  return { ...request, body };
}
const refusedAnswer = (
  call: ToolCall,
  kind: "unknown_tool" | "refused",
  message: string,
) => {
  const error: StoryToolRefusal = { kind, message };
  const refused: StoryToolResult = {
    ok: false,
    tool: call.function.name,
    error,
  };
  return storyToolResultContent(refused);
};

/** What a saved answer did with its call, or null if no run of this version
 * writes such an answer. Only a queued call is part of the proposal. A refusal
 * is taken as recorded: it can't put anything in the set, and deciding it again
 * would make saved reviews unreadable whenever a rule or its wording changes. */
function answerKind(
  version: ProposalVersion,
  call: ToolCall,
  offered: readonly string[],
  text: string,
): "queued" | "query" | "refused" | null {
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch {
    return null;
  }
  if (!object(content) || content.tool !== call.function.name) return null;
  if (content.ok === false)
    return version > 1 &&
      object(content.error) &&
      typeof content.error.kind === "string" &&
      typeof content.error.message === "string"
      ? "refused"
      : null;
  const tool = storyTool(call.function.name);
  const args = parseToolArguments(call);
  if (
    !tool ||
    !offered.includes(tool.name) ||
    args.isErr() ||
    tool.parameters.parse(args.value, "").isErr()
  )
    return null;
  if (tool.kind === "mutation")
    return text === queuedAnswer(call) ? "queued" : null;
  return content.ok === true &&
    content.kind === "query" &&
    Array.isArray(content.lines) &&
    content.lines.every((line) => typeof line === "string") &&
    Object.hasOwn(content, "data")
    ? "query"
    : null;
}

/** Validate on every load, including records received from import or sync.
 * A stored review must equal a fresh simulation of its recorded commands. */
export function readProposal(
  record: StoredAgentRecord,
): Result<Proposal, ProposalError> {
  const parsed = recordSchema.parse(record.data, "");
  if (record.kind !== "proposal" || parsed.isErr())
    return err(problem("Not a proposal of the supported schema."));
  const d = parsed.value;
  const version = d.version;
  if (
    (version !== 1 && version !== 2) ||
    d.id !== record.sessionId ||
    record.id !== proposalRecordId(d.id) ||
    !d.id.trim() ||
    record.id.length > MAX_KEY_LENGTH ||
    d.updatedAt !== record.updatedAt
  )
    return err(problem("Wrong proposal version or identity."));
  if (
    d.maxSteps < 1 ||
    d.maxSteps > 32 ||
    d.steps.length > d.maxSteps ||
    d.calls.length > MAX_CALLS ||
    new Set(d.offered).size !== d.offered.length ||
    d.offered.some((n) => !PROPOSAL_TOOLS.includes(n))
  )
    return err(problem("Invalid proposal bounds or offered tools."));
  const snapshot = storyFromJson(d.snapshot);
  if (snapshot.isErr()) return err(snapshot.error);
  if (
    !object(d.generations) ||
    Object.values(d.generations).some(
      (v) => v !== null && typeof v !== "string",
    )
  )
    return err(problem("Invalid identity generations."));
  if (d.documents.length)
    return err(
      problem("Proposal documents must remain in memory, not durable records."),
    );
  const complete = d.state === "pending" || d.state === "applied";
  const ids = new Set<string>();
  const recorded: ToolCall[] = [];
  const messages = proposalInitialMessages({ ...d, version });
  let requestConfig: JsonValue | undefined;
  for (const [index, step] of d.steps.entries()) {
    if (!object(step.request.body))
      return err(problem("Invalid staged request."));
    if (!complete) continue;
    const { messages: sent, tools, ...config } = step.request.body;
    const whole = version === 1 || index === 0;
    if (
      (whole
        ? !same(sent ?? null, messages) ||
          !same(tools ?? [], storyToolDefinitions(d.offered))
        : sent !== undefined || tools !== undefined) ||
      (requestConfig !== undefined &&
        !same(requestConfig, { ...step.request, body: config }))
    )
      return err(
        problem(
          "Staged request differs from the recorded conversation or offered tools.",
        ),
      );
    requestConfig = json({ ...step.request, body: config });
    const response = completionSchema.parse(step.response, "");
    if (response.isErr()) return err(problem("Invalid staged response."));
    const { toolCalls, text, finishReason } = response.value;
    const final = index === d.steps.length - 1;
    if (
      final
        ? toolCalls.length !== 0 || finishReason !== "stop"
        : toolCalls.length === 0 ||
          !["tool_calls", "stop"].includes(finishReason ?? "")
    )
      return err(
        problem("The staged run is incomplete or has an early final response."),
      );
    if (step.answers.length !== toolCalls.length)
      return err(problem("Missing or extra staged tool answers."));
    if (toolCalls.length)
      messages.push({
        role: "assistant",
        content: text || null,
        tool_calls: conversationCalls(messages, toolCalls, index),
      });
    for (const [i, call] of toolCalls.entries()) {
      if (!call.id || ids.has(call.id) || ids.size >= MAX_CALLS)
        return err(problem("Duplicate or excessive tool call identity."));
      ids.add(call.id);
      const answer = step.answers[i];
      if (!answer || answer.tool_call_id !== call.id)
        return err(problem("Staged tool answer identity differs."));
      const kind = answerKind(version, call, d.offered, answer.content);
      if (kind === null)
        return err(problem("Invalid staged call or recorded answer."));
      if (kind === "queued") recorded.push(call);
      messages.push(answer);
    }
  }
  // An attempt may fail part way through validating a turn. Only completed
  // attempts need an exact match with all queued calls in their responses.
  if (["pending", "applied"].includes(d.state) && !same(recorded, d.calls))
    return err(problem("Calls do not match the staged responses."));
  for (const call of d.calls) {
    const valid = proposalCommand(call, d.offered);
    if (valid.isErr()) return err(valid.error);
  }
  if (["pending", "applied"].includes(d.state)) {
    const final = completionSchema.parse(d.steps.at(-1)?.response, "");
    if (
      final.isErr() ||
      final.value.toolCalls.length ||
      final.value.finishReason !== "stop"
    )
      return err(problem("The staged run has not finished."));
    const planned = planProposal(
      snapshot.value,
      d.calls,
      d.offered,
      d.generations as Record<string, string | null>,
    );
    if (planned.isErr()) return err(planned.error);
    if (!same(planned.value, d.review))
      return err(problem("The saved review differs from the simulated set."));
  } else if (d.review !== null || d.outcome !== null)
    return err(
      problem("An incomplete attempt cannot hold an acceptable review."),
    );
  if (d.state === "applied") {
    if (
      !object(d.outcome) ||
      typeof d.outcome.at !== "number" ||
      !Array.isArray(d.outcome.changes)
    )
      return err(problem("Missing applied outcome."));
  } else if (d.outcome !== null)
    return err(problem("Only an applied proposal can hold an outcome."));
  // Strict outer shape, commands, snapshot, identity and derived review were
  // checked above. Requests/responses remain JSON inspection data, never tools.
  const proposal = { ...d, snapshot: snapshot.value } as unknown as Proposal;
  if (recordBytes(proposal) > MAX_RECORD_BYTES) return err(sizeProblem());
  return ok(proposal);
}

export function loadProposal(
  storage: StorageAdapter,
  id: string,
): ResultAsync<Proposal, ProposalError> {
  return storage.agentRecords.load(proposalRecordId(id)).andThen(readProposal);
}
export function listProposals(
  storage: StorageAdapter,
): ResultAsync<Proposal[], ProposalError> {
  return proposalInventory(storage).map(({ proposals }) => proposals);
}

/** Invalid imports remain visible as inert diagnostics, without hiding valid siblings. */
export function proposalInventory(storage: StorageAdapter) {
  return storage.agentRecords.list().map((records) => {
    const proposals: Proposal[] = [];
    const invalid: { id: string; message: string }[] = [];
    for (const record of records) {
      if (record.kind !== "proposal") continue;
      const read = readProposal(record);
      if (read.isOk()) proposals.push(read.value);
      else
        invalid.push({
          id: record.id,
          message:
            "This saved review is unsupported or invalid. It cannot change the story. Keep a backup and open it with a compatible app.",
        });
    }
    return { proposals, invalid };
  });
}

export type StageSpec = {
  id?: string;
  source: ProposalSource;
  systemPrompt?: string;
  offered?: readonly string[];
  maxSteps?: number;
  /** Process requires a decision on the outstanding set before another run. */
  exclusive?: boolean;
};
export type ProposalServiceOptions = {
  storage: StorageAdapter;
  binding: ModelBinding;
  complete?: Complete;
  now?: () => number;
};
export function createProposalService(options: ProposalServiceOptions) {
  return proposalService(options);
}
function proposalService(
  {
    storage,
    binding: configuredBinding,
    complete = send,
    now = Date.now,
  }: ProposalServiceOptions,
  /** A recording to run again by its own rules, with the answers it was given. */
  recording?: {
    version: ProposalVersion;
    answers: ReadonlyMap<string, ToolResultMessage>;
  },
) {
  async function collect(
    spec: StageSpec,
    run: RunOptions,
    binding: ModelBinding,
  ): Promise<Result<Proposal, ProposalError>> {
    const id = spec.id ?? `proposal:${crypto.randomUUID()}`;
    const access = toolAccess("plan", binding);
    const offered = [
      ...(spec.offered ??
        PROPOSAL_TOOLS.filter(
          (n) =>
            access === "all" ||
            (access === "queries" && storyTool(n)?.kind === "query"),
        )),
    ];
    let snapshotDocuments: StoredDocument[] = [];
    // Pin the initial record and prose once prepared. A reopened attempt must
    // neither adopt a newer snapshot nor mistake our own commit for another run.
    let initial: Proposal | undefined;
    const recorded = recordedAs(storage, proposalOrigin(id));
    const started = await transactStory(
      recorded,
      (story, storage) =>
        ResultAsync.combine([
          storage.agentRecords.listForSession(id),
          storage.agentRecords
            .load(proposalRecordId(id))
            .map((record): StoredAgentRecord | null => record)
            .orElse((error) =>
              error.kind === "not_found" ? okAsync(null) : errAsync(error),
            ),
        ]).andThen(([existing, record]) => {
          const committed =
            initial !== undefined &&
            existing.length === 1 &&
            record !== null &&
            same(record, proposalRecord(initial)) &&
            same(existing[0], record);
          if ((existing.length || record !== null) && !committed)
            return errAsync(
              problem("This run ID is already in use. Retry with a fresh run."),
            );
          return (
            spec.exclusive
              ? proposalInventory(storage)
              : okAsync({ proposals: [], invalid: [] })
          ).andThen((inventory) => {
            if (
              spec.exclusive &&
              (inventory.invalid.length ||
                inventory.proposals.some(
                  (p) =>
                    !(committed && p.id === id) &&
                    (p.state === "pending" || p.state === "collecting"),
                ))
            )
              return errAsync(
                problem(
                  "Open the saved story review and accept or decline it before another Process run. Unsupported reviews need a compatible app.",
                ),
              );
            const prepared = initial
              ? okAsync(initial)
              : loadStoryIdentities(storage).andThen((generations) =>
                  loadSnapshotDocuments(storage, story, offered).andThen(
                    (documents) => {
                      if (
                        offered.some(
                          (n) =>
                            access === "none" ||
                            (access === "queries" &&
                              storyTool(n)?.kind !== "query"),
                        )
                      )
                        return err(
                          problem("The binding does not allow these tools."),
                        );
                      const p: Proposal = {
                        version: recording?.version ?? PROPOSAL_VERSION,
                        mode: "stage",
                        id,
                        source: structuredClone(spec.source),
                        systemPrompt:
                          spec.systemPrompt ??
                          "Propose connected story changes for the writer to review.",
                        documents: [],
                        state: "collecting",
                        reason: null,
                        snapshot: story,
                        generations,
                        offered,
                        maxSteps: spec.maxSteps ?? 12,
                        calls: [],
                        steps: [],
                        review: null,
                        outcome: null,
                        createdAt: now(),
                        updatedAt: now(),
                      };
                      if (!fits(p)) return err(sizeProblem());
                      return readProposal(proposalRecord(p)).map(() => {
                        initial = structuredClone(p);
                        snapshotDocuments = structuredClone(documents);
                        return initial;
                      });
                    },
                  ),
                );
            return prepared.map((p) => ({
              story,
              alongside: committed
                ? []
                : [
                    {
                      kind: "saveAgentRecord" as const,
                      record: proposalRecord(p),
                    },
                  ],
              value: p,
            }));
          });
        }),
      now(),
    );
    if (started.isErr()) return err(started.error);
    const p = started.value;
    let saved = structuredClone(p);
    // Each transition owns an exact predecessor and successor. State/ID/clock
    // equality alone cannot authorize replacing a record received on reopen.
    const persist = (next: Proposal, run: RunOptions = {}) => {
      const predecessor = structuredClone(saved);
      const desired = structuredClone(next);
      let successor: Proposal | undefined;
      let reconciled = false;
      let oversized = false;
      return transactStory(
        recorded,
        (story, storage) =>
          storage.agentRecords
            .load(proposalRecordId(id))
            .andThen((record) =>
              readProposal(record).map((old) => ({ record, old })),
            )
            .andThen(({ record, old }) => {
              reconciled =
                successor !== undefined &&
                same(record, proposalRecord(successor));
              // Check the committed successor before consulting Stop/Pause: a
              // signal arriving after publication cannot undo that real commit.
              if (reconciled) return ok({ story, alongside: [], value: old });
              if (
                old.state !== "collecting" ||
                !same(record, proposalRecord(predecessor))
              )
                return err(
                  problem("This staging attempt has ended or changed."),
                );
              if (!successor) {
                successor = desired;
                if (
                  successor.state === "pending" &&
                  (run.signal?.aborted || run.shouldPause?.())
                ) {
                  successor.state = run.signal?.aborted
                    ? "cancelled"
                    : "failed";
                  successor.reason = run.signal?.aborted ? "Stopped" : "Paused";
                  successor.review = null;
                }
                if (!fits(successor)) {
                  oversized = true;
                  successor = {
                    ...predecessor,
                    state: "failed",
                    reason: sizeProblem().message,
                    review: null,
                    outcome: null,
                    updatedAt: now(),
                  };
                }
              }
              return ok({
                story,
                alongside: [
                  {
                    kind: "saveAgentRecord" as const,
                    record: proposalRecord(successor),
                  },
                ],
                value: successor,
              });
            }),
        now(),
        () =>
          !reconciled &&
          successor?.state === "pending" &&
          (run.signal?.aborted || run.shouldPause?.())
            ? err({
                kind: "invalid_story",
                message: "The proposal was interrupted before its final save.",
              })
            : ok(undefined),
      ).andThen((value) => {
        saved = structuredClone(value);
        return oversized ? err(sizeProblem()) : ok(value);
      });
    };
    const stop = (state: "failed" | "cancelled", reason: string) => {
      p.state = state;
      p.reason = reason;
      p.updatedAt = now();
      p.review = null;
      return persist(p);
    };
    const interrupted = () =>
      run.signal?.aborted ? "Stopped" : run.shouldPause?.() ? "Paused" : null;
    // Query the active snapshot, including only the documents present when
    // staging started. No provider wait holds the canonical writer queue.
    const isolated = createMemoryStorage();
    try {
      const records = await importSnapshot(
        isolated,
        p.snapshot,
        snapshotDocuments,
      );
      if (records.isErr()) return err(records.error);
      const messages = proposalInitialMessages(p);
      const seen = new Set<string>();
      // Each call is checked as the last of the set so far, so a set of queued
      // calls always plans, and the model hears of a mistake where it made it.
      const answerCall = async (
        call: ToolCall,
      ): Promise<Result<string, StoryStoreError>> => {
        const recorded = recording?.answers.get(call.id);
        if (recorded) return ok(recorded.content);
        const tool = storyTool(call.function.name);
        if (!offered.includes(call.function.name) || !tool)
          return ok(
            refusedAnswer(
              call,
              "unknown_tool",
              `There is no tool ${call.function.name} here. The tools are ${offered.join(", ")}.`,
            ),
          );
        if (tool.kind === "query")
          return executeStoryToolCall(isolated, call).map(
            ({ message }) => message.content,
          );
        return ok(
          planProposal(
            p.snapshot,
            [...p.calls, call],
            p.offered,
            p.generations,
          ).match(
            () => queuedAnswer(call),
            ({ message }) => refusedAnswer(call, "refused", message),
          ),
        );
      };
      let refusedLast = false;
      for (let index = 0; index < p.maxSteps; index++) {
        const halt = interrupted();
        if (halt)
          return stop(halt === "Stopped" ? "cancelled" : "failed", halt);
        const request = buildRequest(
          binding.profile,
          {
            kind: "chat",
            messages: structuredClone(messages),
            tools: storyToolDefinitions(offered),
          },
          {
            stream: binding.stream ?? false,
            ...(binding.sampler === undefined
              ? {}
              : { sampler: binding.sampler }),
          },
        );
        const step: ProposalStep = {
          request: savedRequest(p.version, index, request),
          response: { pending: true },
          answers: [],
        };
        p.steps.push(step);
        p.updatedAt = now();
        const requested = await persist(p);
        if (requested.isErr()) return err(requested.error);
        const haltBeforeSend = interrupted();
        if (haltBeforeSend)
          return stop(
            haltBeforeSend === "Stopped" ? "cancelled" : "failed",
            haltBeforeSend,
          );
        const answer = await complete(binding.profile, request, {
          ...(run.signal === undefined ? {} : { signal: run.signal }),
          ...(run.onEvent === undefined
            ? {}
            : {
                onDelta: (delta) =>
                  run.onEvent?.({ kind: "delta", step: index + 1, delta }),
              }),
        });
        step.response = answer.isOk()
          ? json(answer.value)
          : { error: answer.error.message };
        p.updatedAt = now();
        if (answer.isErr())
          return stop(
            answer.error.kind === "aborted" ? "cancelled" : "failed",
            answer.error.message,
          );
        const haltAfter = interrupted();
        if (haltAfter)
          return stop(
            haltAfter === "Stopped" ? "cancelled" : "failed",
            haltAfter,
          );
        const response = completionSchema.parse(answer.value, "");
        if (response.isErr())
          return stop("failed", "Invalid model response schema.");
        const { text, finishReason } = response.value;
        // The conversation can't hold every call as written. Save the text the
        // model wrote, under the ID the conversation gives it.
        const sent = conversationCalls(
          messages,
          response.value.toolCalls,
          index,
        );
        const toolCalls = response.value.toolCalls.map((call, i) => ({
          ...call,
          id: sent[i]?.id ?? call.id,
        }));
        step.response = json({ ...response.value, toolCalls });
        if (!toolCalls.length) {
          if (finishReason !== "stop")
            return stop("failed", "The model did not finish its response.");
          const planned = planProposal(
            p.snapshot,
            p.calls,
            p.offered,
            p.generations,
          );
          if (planned.isErr()) return stop("failed", planned.error.message);
          p.review = planned.value;
          p.state = "pending";
          const published = await persist(p, run);
          const stopped = interrupted();
          return published.isErr() && stopped
            ? stop(stopped === "Stopped" ? "cancelled" : "failed", stopped)
            : published;
        }
        if (finishReason !== "tool_calls" && finishReason !== "stop")
          return stop("failed", "The model response was interrupted.");
        messages.push({
          role: "assistant",
          content: text || null,
          tool_calls: sent,
        });
        refusedLast = false;
        for (const call of toolCalls) {
          const haltCall = interrupted();
          if (haltCall)
            return stop(
              haltCall === "Stopped" ? "cancelled" : "failed",
              haltCall,
            );
          if (seen.size >= MAX_CALLS)
            return stop(
              "failed",
              `The model made more than ${MAX_CALLS} tool calls without finishing, so there is nothing to review. Try again with less text, or with a different model.`,
            );
          seen.add(call.id);
          const answered = await answerCall(call);
          if (answered.isErr())
            return stop("failed", JSON.stringify(answered.error));
          const content = answered.value;
          const kind = answerKind(p.version, call, offered, content);
          if (kind === "queued") p.calls.push(call);
          if (kind === "refused") refusedLast = true;
          const message: ToolResultMessage = {
            role: "tool",
            tool_call_id: call.id,
            content,
          };
          messages.push(message);
          step.answers.push(message);
        }
        const saved = await persist(p);
        if (saved.isErr()) return err(saved.error);
      }
      return stop(
        "failed",
        refusedLast
          ? `The model kept proposing changes that don't fit this world and used all ${p.maxSteps} of its steps, so there is nothing to review. Try again, or use a different model.`
          : `The model used all ${p.maxSteps} of its steps without finishing, so there is nothing to review. Try again with less text, or with a different model.`,
      );
    } finally {
      isolated.close();
    }
  }

  function stage(
    spec: StageSpec,
    run: RunOptions = {},
  ): ResultAsync<Proposal, ProposalError> {
    return new ResultAsync(
      // Capture before joining the writer queue. The caller may reuse its
      // source or change Settings while queued or between model responses.
      collect(
        structuredClone(spec),
        { ...run },
        structuredClone(configuredBinding),
      ).catch((cause) =>
        err(failure({ operation: "save", collection: "agentRecords" }, cause)),
      ),
    );
  }
  const { accept, decline } = createProposalDecisions(storage, now);

  return { stage, accept, decline };
}

/** A caller keeps this capability only while these exact review controls exist.
 * Copy the proposal when opening; never substitute a later load at decision time. */
export type ReviewedProposal = {
  proposal: Proposal;
  valid: () => boolean;
  /** Recheck the active version inside the writer queue. */
  current?: () => ResultAsync<boolean, StorageError>;
};
function checkReviewed(
  p: Proposal,
  decision?: ReviewedProposal,
): Result<void, ProposalError> {
  if (!decision) return ok(undefined);
  if (!decision.valid())
    return err(
      problem(
        "This review has closed or its world or worldline changed. Reopen it.",
      ),
    );
  // Terminal states may be retried after an interrupted acknowledgement. All
  // immutable content must still match, even with identical IDs and clocks.
  const content = ({
    state: _state,
    reason: _reason,
    review: _review,
    outcome: _outcome,
    updatedAt: _updatedAt,
    ...rest
  }: Proposal) => rest;
  if (
    !same(content(p), content(decision.proposal)) ||
    (p.state === "pending" && !same(p, decision.proposal))
  )
    return err(
      problem(
        "The saved proposal changed since this review. Close and reopen it before deciding.",
      ),
    );
  return ok(undefined);
}

/** The change that has all proposal `id` wrote, so Undo can take it back. */
export const proposalChange = (id: string) => `proposal/${id}`;
/** What the change log records proposal `id` as, from first draft to apply. */
const proposalOrigin = (id: string): ChangeOrigin => ({
  who: "agent",
  change: proposalChange(id),
  why: { session: id },
});

/** Local decisions need neither a configured model nor a provider connection. */
export function createProposalDecisions(
  storage: StorageAdapter,
  now = Date.now,
) {
  /** `leftOut` has the record IDs of effects the writer doesn't want. What
   * needs one of them is left out too. The outcome lists what was added. */
  function accept(
    id: string,
    decision?: ReviewedProposal,
    leftOut: readonly string[] = [],
  ): ResultAsync<Proposal, ProposalError> {
    // Headless callers also pin the content before joining the writer queue.
    // UI callers supply the earlier copy actually displayed by their controls.
    if (!decision)
      return loadProposal(storage, id).andThen((proposal) =>
        accept(id, { proposal, valid: () => true }, leftOut),
      );
    return transactStory(
      recordedAs(storage, proposalOrigin(id)),
      (story, storage) =>
        loadProposal(storage, id).andThen((p) =>
          (decision?.current?.() ?? okAsync(true)).andThen((current) => {
            if (!current)
              return errAsync(
                problem(
                  "The open worldline changed. Close and reopen the review.",
                ),
              );
            const checkedReview = checkReviewed(p, decision);
            if (checkedReview.isErr()) return errAsync(checkedReview.error);
            if (p.state === "applied")
              return okAsync({ story, alongside: [], value: p });
            if (p.state !== "pending" || !p.review)
              return errAsync(
                problem("Only a complete pending proposal can be accepted."),
              );
            // Part of a set is planned again on the snapshot the writer saw, so
            // a change to what only left-out records touch refuses nothing.
            const kept = leftOut.length ? keptCalls(p, leftOut) : ok(p.calls);
            if (kept.isErr()) return errAsync(kept.error);
            const calls = kept.value;
            const part = leftOut.length
              ? planProposal(p.snapshot, calls, p.offered, p.generations)
              : ok(p.review);
            if (part.isErr()) return errAsync(part.error);
            const reviewed = part.value;
            return loadStoryIdentities(storage).andThen((generations) => {
              const checked = checkGuards(story, generations, reviewed.guards);
              if (checked.isErr()) return err(checked.error);
              const planned = planProposal(
                story,
                calls,
                p.offered,
                generations,
              );
              if (planned.isErr()) return err(planned.error);
              if (
                !same(
                  effectValues(planned.value.effects),
                  effectValues(reviewed.effects),
                )
              )
                return err(
                  problem("The proposed effects changed since review."),
                );
              const commands = planned.value.order.map(
                (i) =>
                  proposalCommand(
                    calls[i] as ToolCall,
                    p.offered,
                  )._unsafeUnwrap().command,
              );
              const at = now();
              const applied = applyStoryCommands(story, commands, at);
              if (applied.isErr()) return err(applied.error);
              return effects(story, applied.value.story).andThen((changes) => {
                p.state = "applied";
                p.updatedAt = at;
                p.outcome = {
                  at,
                  changes: changes.map(({ id, kind, before, after }) => ({
                    id,
                    kind,
                    before,
                    after,
                  })),
                };
                if (!fits(p)) return err(sizeProblem());
                return ok({
                  story: applied.value.story,
                  alongside: [
                    {
                      kind: "saveAgentRecord" as const,
                      record: proposalRecord(p),
                    },
                  ],
                  value: p,
                });
              });
            });
          }),
        ),
      now(),
      () =>
        decision?.valid() === false
          ? err({
              kind: "invalid_story",
              message:
                "This review has closed or its world or worldline changed. Reopen it.",
            })
          : ok(undefined),
    );
  }
  function decline(
    id: string,
    decision?: ReviewedProposal,
  ): ResultAsync<Proposal, ProposalError> {
    if (!decision)
      return loadProposal(storage, id).andThen((proposal) =>
        decline(id, { proposal, valid: () => true }),
      );
    return transactStory(
      recordedAs(storage, proposalOrigin(id)),
      (story, storage) =>
        loadProposal(storage, id).andThen((p) =>
          (decision?.current?.() ?? okAsync(true)).andThen((current) => {
            if (!current)
              return errAsync(
                problem(
                  "The open worldline changed. Close and reopen the review.",
                ),
              );
            const checkedReview = checkReviewed(p, decision);
            if (checkedReview.isErr()) return errAsync(checkedReview.error);
            if (p.state === "declined")
              return ok({ story, alongside: [], value: p });
            if (p.state !== "pending" && p.state !== "collecting")
              return err(problem("This proposal can no longer be declined."));
            p.state = "declined";
            p.review = null;
            p.updatedAt = now();
            return ok({
              story,
              alongside: [
                { kind: "saveAgentRecord" as const, record: proposalRecord(p) },
              ],
              value: p,
            });
          }),
        ),
      now(),
      () =>
        decision?.valid() === false
          ? err({
              kind: "invalid_story",
              message:
                "This review has closed or its world or worldline changed. Reopen it.",
            })
          : ok(undefined),
    );
  }
  return { accept, decline };
}

/** Load only active owned prose, without opening Scratchpad or loose documents. */
export function loadSnapshotDocuments(
  storage: StorageAdapter,
  story: Story,
  offered: readonly string[],
) {
  if (
    !offered.some(
      (name) =>
        storyTool(name)?.kind === "query" && storyTool(name)?.readsProse,
    )
  )
    return okAsync<StoredDocument[], StorageError>([]);
  const active = activeStory(story);
  const hidden = trashedDocuments(story);
  const ids = new Set(
    [
      ...active.scenes,
      ...active.actors,
      ...active.objects,
      ...active.entities,
    ].flatMap((r) =>
      r.documentId === undefined ||
      isScratchpadId(r.documentId) ||
      hidden.has(r.documentId)
        ? []
        : [r.documentId],
    ),
  );
  return ResultAsync.combine(
    [...ids].map((id) =>
      storage.documents
        .load(id)
        .map((doc): StoredDocument | null =>
          doc.purpose === undefined ? doc : null,
        )
        .orElse((error) =>
          error.kind === "not_found" ? okAsync(null) : errAsync(error),
        ),
    ),
  ).map((docs) => docs.filter((d): d is StoredDocument => d !== null));
}

async function importSnapshot(
  storage: StorageAdapter,
  story: Story,
  documents: readonly StoredDocument[],
) {
  // Canonical serialization validates every stored record before queries run.
  const saved = await saveStory(storage, story);
  if (saved.isErr()) return saved;
  return storage.batch(
    documents.map((record) => ({ kind: "saveDocument" as const, record })),
  );
}

/** Replay is inspection on an isolated adapter. Its returned pending record
 * cannot be accepted through the original adapter and it never publishes. */
export async function replayProposal(
  proposal: Proposal,
  binding: ModelBinding,
): Promise<Result<Proposal, ProposalError>> {
  const valid = readProposal(proposalRecord(proposal));
  if (valid.isErr()) return err(valid.error);
  if (proposal.state !== "pending" && proposal.state !== "applied")
    return err(
      problem(
        "An incomplete staging attempt is inspection data and cannot be replayed into a review.",
      ),
    );
  const storage = createMemoryStorage();
  try {
    const saved = await importSnapshot(
      storage,
      proposal.snapshot,
      proposal.documents,
    );
    if (saved.isErr()) return err(saved.error);
    let next = 0;
    return await proposalService(
      {
        storage,
        binding,
        complete: (_profile, request) => {
          const index = next++;
          const step = proposal.steps[index];
          if (
            !step ||
            !same(step.request, savedRequest(proposal.version, index, request))
          )
            return errAsync({
              kind: "malformed",
              url: request.url,
              message: "Replay request differs.",
            });
          const response = completionSchema.parse(step.response, "");
          return response.isErr()
            ? errAsync({
                kind: "malformed",
                url: request.url,
                message: "Recorded provider error.",
              })
            : okAsync({ ...response.value, logprobs: null });
        },
      },
      {
        version: proposal.version,
        answers: new Map(
          proposal.steps
            .flatMap((s) => s.answers)
            .map((a) => [a.tool_call_id, a]),
        ),
      },
    ).stage({
      systemPrompt: proposal.systemPrompt,
      source: proposal.source,
      offered: proposal.offered,
      maxSteps: proposal.maxSteps,
    });
  } finally {
    storage.close();
  }
}
