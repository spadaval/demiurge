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
import { failure } from "../storage/internal";
import { createMemoryStorage } from "../storage/memory";
import type {
  StorageAdapter,
  StoredAgentRecord,
  StoredDocument,
  StoredStoryRecord,
} from "../storage/types";
import { checkStoredRecord } from "../storage/world-file";
import { applyStoryCommands } from "../story/commands";
import {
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
  storyTool,
  storyToolDefinitions,
} from "../story/tools";
import { activeStory, ownedDocuments } from "../story/trash";
import { type ModelBinding, toolAccess } from "./profiles";
import {
  checkGuards,
  effects,
  effectValues,
  json,
  object,
  PROPOSAL_MUTATIONS,
  type ProposalPlan,
  type ProposalProblem,
  planProposal,
  problem,
  proposalCommand,
  same,
} from "./proposal-plan";
import type { Complete, RunOptions } from "./runner";

export const PROPOSAL_VERSION = 1;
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
  version: 1;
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
const generationsOf = (records: readonly StoredStoryRecord[]) =>
  Object.fromEntries(records.map((r) => [r.id, r.generation ?? null]));
export const proposalRecord = (p: Proposal): StoredAgentRecord => ({
  id: proposalRecordId(p.id),
  sessionId: p.id,
  kind: "proposal",
  data: json(p),
  updatedAt: p.updatedAt,
});

/** Validate on every load, including records received from import or sync.
 * A stored review must equal a fresh simulation of its recorded commands. */
export function readProposal(
  record: StoredAgentRecord,
): Result<Proposal, ProposalError> {
  const parsed = recordSchema.parse(record.data, "");
  if (record.kind !== "proposal" || parsed.isErr())
    return err(problem("Not a proposal of the supported schema."));
  const d = parsed.value;
  if (
    d.version !== PROPOSAL_VERSION ||
    d.id !== record.sessionId ||
    record.id !== proposalRecordId(d.id) ||
    !d.id.trim() ||
    d.updatedAt !== record.updatedAt
  )
    return err(problem("Wrong proposal version or identity."));
  if (
    d.maxSteps < 1 ||
    d.maxSteps > 32 ||
    d.steps.length > d.maxSteps ||
    d.calls.length > 256 ||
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
  for (const document of d.documents) {
    const valid = checkStoredRecord("documents", document, "documents");
    if (
      valid.isErr() ||
      valid.value.purpose !== undefined ||
      !ownedDocuments(activeStory(snapshot.value)).has(valid.value.id)
    )
      return err(problem("Invalid proposal snapshot document."));
  }
  const ids = new Set<string>();
  const recorded: ToolCall[] = [];
  for (const step of d.steps) {
    if (!object(step.request.body))
      return err(problem("Invalid staged request."));
    const response = completionSchema.parse(step.response, "");
    if (response.isErr()) {
      if (["pending", "applied"].includes(d.state))
        return err(problem("Invalid staged response."));
      continue;
    }
    for (const call of response.value.toolCalls) {
      if (
        ["pending", "applied"].includes(d.state) &&
        (!call.id || ids.has(call.id))
      )
        return err(problem("Duplicate tool call identity."));
      ids.add(call.id);
      if (["pending", "applied"].includes(d.state)) {
        const tool = storyTool(call.function.name);
        const args = parseToolArguments(call);
        if (
          !d.offered.includes(call.function.name) ||
          !tool ||
          args.isErr() ||
          tool.parameters.parse(args.value, "").isErr()
        )
          return err(problem("Invalid or unoffered staged call."));
      }
      if (storyTool(call.function.name)?.kind === "mutation")
        recorded.push(call);
    }
  }
  // An attempt may fail part way through validating a turn. Only completed
  // attempts need an exact match with all mutation calls in their responses.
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
  return ok({ ...d, snapshot: snapshot.value } as unknown as Proposal);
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
  return storage.agentRecords.list().andThen((records) => {
    const proposals: Proposal[] = [];
    for (const record of records)
      if (record.kind === "proposal") {
        const read = readProposal(record);
        if (read.isErr()) return err(read.error);
        proposals.push(read.value);
      }
    return ok(proposals);
  });
}

export type StageSpec = {
  id?: string;
  source: ProposalSource;
  systemPrompt?: string;
  offered?: readonly string[];
  maxSteps?: number;
};
export type ProposalServiceOptions = {
  storage: StorageAdapter;
  binding: ModelBinding;
  complete?: Complete;
  now?: () => number;
};
export function createProposalService({
  storage,
  binding,
  complete = send,
  now = Date.now,
}: ProposalServiceOptions) {
  // Transitions share the story queue, including decline during collection.
  const persist = (p: Proposal, run: RunOptions = {}) =>
    transactStory(
      storage,
      (story) =>
        loadProposal(storage, p.id).andThen((old) => {
          if (old.state !== "collecting")
            return err(problem("This staging attempt has ended."));
          if (
            p.state === "pending" &&
            (run.signal?.aborted || run.shouldPause?.())
          ) {
            p.state = run.signal?.aborted ? "cancelled" : "failed";
            p.reason = run.signal?.aborted ? "Stopped" : "Paused";
            p.review = null;
          }
          return ok({
            story,
            alongside: [
              { kind: "saveAgentRecord" as const, record: proposalRecord(p) },
            ],
            value: p,
          });
        }),
      now(),
    );

  async function collect(
    spec: StageSpec,
    run: RunOptions,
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
    const started = await transactStory(
      storage,
      (story) =>
        storage.agentRecords.listForSession(id).andThen((existing) =>
          storage.storyRecords.list().andThen((records) =>
            storage.documents.list().andThen((documents) => {
              if (existing.length)
                return err(
                  problem(
                    "This run ID is already in use. Retry with a fresh run.",
                  ),
                );
              if (
                offered.some(
                  (n) =>
                    access === "none" ||
                    (access === "queries" && storyTool(n)?.kind !== "query"),
                )
              )
                return err(problem("The binding does not allow these tools."));
              const p: Proposal = {
                version: 1,
                mode: "stage",
                id,
                source: structuredClone(spec.source),
                systemPrompt:
                  spec.systemPrompt ??
                  "Propose connected story changes for the writer to review.",
                documents: documents.filter(
                  (d) =>
                    d.purpose === undefined &&
                    ownedDocuments(activeStory(story)).has(d.id),
                ),
                state: "collecting",
                reason: null,
                snapshot: story,
                generations: generationsOf(records),
                offered,
                maxSteps: spec.maxSteps ?? 12,
                calls: [],
                steps: [],
                review: null,
                outcome: null,
                createdAt: now(),
                updatedAt: now(),
              };
              const valid = readProposal(proposalRecord(p));
              return valid.map(() => ({
                story,
                alongside: [
                  {
                    kind: "saveAgentRecord" as const,
                    record: proposalRecord(p),
                  },
                ],
                value: p,
              }));
            }),
          ),
        ),
      now(),
    );
    if (started.isErr()) return err(started.error);
    const p = started.value;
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
      const records = await importSnapshot(isolated, p.snapshot, p.documents);
      if (records.isErr()) return err(records.error);
      const messages: ChatMessage[] = [
        {
          role: "system",
          content: `${p.systemPrompt}\nStage mode: mutations are queued, never applied. Supply canonical string IDs; forward references may name later creates. Finish with a tool-free response. Queries read the original active snapshot.`,
        },
        {
          role: "user",
          content: `${p.source.text}${p.source.context === undefined ? "" : `\n\n${p.source.context}`}`,
        },
      ];
      const seen = new Set<string>();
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
          request,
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
        const { toolCalls, text, finishReason } = response.value;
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
          return persist(p, run);
        }
        if (finishReason !== "tool_calls" && finishReason !== "stop")
          return stop("failed", "The model response was interrupted.");
        messages.push({
          role: "assistant",
          content: text || null,
          tool_calls: toolCalls,
        });
        for (const call of toolCalls) {
          const haltCall = interrupted();
          if (haltCall)
            return stop(
              haltCall === "Stopped" ? "cancelled" : "failed",
              haltCall,
            );
          if (!call.id || seen.has(call.id) || seen.size >= 256)
            return stop("failed", "Duplicate or excessive tool calls.");
          seen.add(call.id);
          const tool = storyTool(call.function.name);
          if (!offered.includes(call.function.name) || !tool)
            return stop("failed", "The model called an unoffered tool.");
          let content: string;
          if (tool.kind === "mutation") {
            const command = proposalCommand(call, offered);
            if (command.isErr()) return stop("failed", command.error.message);
            p.calls.push(call);
            content = JSON.stringify({
              ok: true,
              kind: "queued",
              tool: call.function.name,
              applied: false,
            });
          } else {
            const queried = await executeStoryToolCall(isolated, call);
            if (queried.isErr())
              return stop("failed", JSON.stringify(queried.error));
            if (!queried.value.result.ok)
              return stop("failed", queried.value.result.error.message);
            content = queried.value.message.content;
          }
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
      return stop("failed", "Step limit reached before a complete response.");
    } finally {
      isolated.close();
    }
  }

  function stage(
    spec: StageSpec,
    run: RunOptions = {},
  ): ResultAsync<Proposal, ProposalError> {
    return new ResultAsync(
      collect(spec, run).catch((cause) =>
        err(failure({ operation: "save", collection: "agentRecords" }, cause)),
      ),
    );
  }
  function accept(id: string): ResultAsync<Proposal, ProposalError> {
    return transactStory(
      storage,
      (story) =>
        loadProposal(storage, id).andThen((p) => {
          if (p.state === "applied")
            return okAsync({ story, alongside: [], value: p });
          if (p.state !== "pending" || !p.review)
            return errAsync(
              problem("Only a complete pending proposal can be accepted."),
            );
          return storage.storyRecords.list().andThen((records) => {
            const generations = generationsOf(records);
            const checked = checkGuards(
              story,
              generations,
              p.review?.guards ?? [],
            );
            if (checked.isErr()) return err(checked.error);
            const planned = planProposal(
              story,
              p.calls,
              p.offered,
              generations,
            );
            if (planned.isErr()) return err(planned.error);
            if (
              !same(
                effectValues(planned.value.effects),
                effectValues(p.review?.effects ?? []),
              )
            )
              return err(problem("The proposed effects changed since review."));
            const commands = planned.value.order.map(
              (i) =>
                proposalCommand(
                  p.calls[i] as ToolCall,
                  p.offered,
                )._unsafeUnwrap().command,
            );
            const at = now();
            const applied = applyStoryCommands(story, commands, at);
            if (applied.isErr()) return err(applied.error);
            return effects(story, applied.value.story).map((changes) => {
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
              return {
                story: applied.value.story,
                alongside: [
                  {
                    kind: "saveAgentRecord" as const,
                    record: proposalRecord(p),
                  },
                ],
                value: p,
              };
            });
          });
        }),
      now(),
    );
  }
  function decline(id: string): ResultAsync<Proposal, ProposalError> {
    return transactStory(
      storage,
      (story) =>
        loadProposal(storage, id).andThen((p) => {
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
      now(),
    );
  }
  return { stage, accept, decline };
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
    return await createProposalService({
      storage,
      binding,
      complete: (_profile, request) => {
        const step = proposal.steps[next++];
        if (!step || !same(step.request, request))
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
    }).stage({
      systemPrompt: proposal.systemPrompt,
      source: proposal.source,
      offered: proposal.offered,
      maxSteps: proposal.maxSteps,
    });
  } finally {
    storage.close();
  }
}
