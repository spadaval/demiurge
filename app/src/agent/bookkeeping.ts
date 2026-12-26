import { activeStory, trashedDocuments } from "../story/trash";
/**
 * Bounded Pi Agent Core bookkeeping for one open scene or World Wiki article.
 *
 * The agent is strictly read-only against storage:
 * - It runs real story query tools (`show`, `wiki`, `list`, `backlinks`,
 *   `scenes`, `touches`, `mentions`, `contradictions`, `readerOrder`) through
 *   `executeStoryTool`.
 * - It proposes updates only through staging tools (`propose_summary`,
 *   `propose_fact`, `propose_discrepancy`), which build existing `StoryCommand`
 *   values kept in memory for writer review. Nothing is written to the story
 *   bible until the writer explicitly applies a suggestion.
 *
 * `@earendil-works/pi-agent-core` and `@earendil-works/pi-ai` are loaded lazily
 * via dynamic `import()` on the first bookkeeping run so initial page load
 * stays light and offline-friendly.
 */

import type {
  Agent,
  AgentEvent,
  AgentTool,
  AgentToolResult,
  StreamFn,
} from "@earendil-works/pi-agent-core";
import type { AssistantMessage, TextContent } from "@earendil-works/pi-ai";
import { err, ok, type Result } from "neverthrow";
import { canonicalize } from "../content/canonicalize";
import { projectProse } from "../content/projections";
import { isRecord } from "../llm/parse";
import type { BackendProfile, Fetch, JsonValue } from "../llm/types";
import { createMemoryStorage } from "../storage/memory";
import type { StorageAdapter } from "../storage/types";
import type { ArticleRef, StoryCommand } from "../story/commands";
import { describe, formatRef, parseRef } from "../story/refs";
import { wordCount } from "../story/render";
import { projectScene, sceneEvidence } from "../story/scene-evidence";
import { isScratchpadId } from "../story/scratchpad-id";
import {
  articleOfDocument,
  loadStory,
  loadStoryIdentities,
  saveStory,
  storyRecordId,
  transactStory,
} from "../story/store";
import {
  ENTITY_STATE_KEY,
  ETUDE_LINK_KEY,
  type Ref,
  refExists,
  type Story,
} from "../story/story";
import { executeStoryTool, storyTool } from "../story/tools";
import { refLabel } from "../story/touches";
import type { DocumentSession } from "../workspace/document-session";
import {
  type BookkeepingApproval,
  planBookkeepingApproval,
} from "./bookkeeping-approval";
import {
  createLlmStreamFn,
  modelForProfile,
  type PiAiTransportHelpers,
} from "./bookkeeping-transport";
import { checkGuards, planStoryCommands } from "./proposal-plan";
import { loadSnapshotDocuments } from "./proposals";

/** Story query tools the bounded bookkeeping agent may call. Read-only only. */
export const BOOKKEEPING_QUERY_TOOL_NAMES = [
  "show",
  "wiki",
  "list",
  "backlinks",
  "scenes",
  "touches",
  "mentions",
  "contradictions",
  "readerOrder",
] as const;

export const BOOKKEEPING_LIMITS = {
  maxTurns: 8,
  maxToolCalls: 24,
  maxSuggestions: 8,
  maxProseChars: 8_000,
  maxToolResultChars: 5_000,
} as const;

export interface BookkeepingBounds {
  readonly maxTurns?: number;
  readonly maxToolCalls?: number;
  readonly maxSuggestions?: number;
  readonly maxProseChars?: number;
  readonly maxToolResultChars?: number;
}

/** Snapshot of the active prose in an open editor, fingerprinted for stale detection. */
export interface ProseSnapshot {
  readonly documentId: string;
  /** Optional caller-supplied branch/alternative key, included in the fingerprint. */
  readonly activeKey: string | null;
  readonly prose: string;
  readonly boundedProse: string;
  readonly truncated: boolean;
  readonly wordCount: number;
  /** Exact fingerprint of canonical editor children + documentId + activeKey. */
  readonly fingerprint: string;
}

/** What bible record (if any) the open document belongs to. */
export type BookkeepingSubject =
  | {
      readonly kind: "scene";
      readonly id: string;
      readonly ref: { readonly kind: "scene"; readonly id: string };
      readonly title: string;
      readonly currentSummary: string;
      readonly documentId: string;
    }
  | {
      readonly kind: "article";
      readonly ref: ArticleRef;
      readonly name: string;
      readonly currentNotes: string;
      readonly currentSummary: string;
      readonly documentId: string;
    }
  | {
      readonly kind: "document";
      readonly documentId: string;
      readonly title: string;
    };

export type BookkeepingSuggestionKind = "summary" | "fact" | "discrepancy";

export interface SuggestionSubjectRef {
  readonly ref: string;
  readonly label: string;
}

/** One staged bookkeeping proposal awaiting writer review. */
export interface BookkeepingSuggestion {
  readonly id: string;
  readonly kind: BookkeepingSuggestionKind;
  readonly title: string;
  readonly text: string;
  readonly previousText?: string;
  readonly subjects: readonly SuggestionSubjectRef[];
  readonly rationale: string;
  readonly evidence?: string;
  /** Exact existing bible command to execute only if the writer approves. */
  readonly command: StoryCommand;
  readonly approval?: BookkeepingApproval;
}

export interface BookkeepingToolTrace {
  readonly toolName: string;
  readonly kind: "query" | "proposal";
  readonly ok: boolean;
  readonly summary: string;
}

export interface BookkeepingProgress {
  readonly phase: "loading" | "thinking" | "tool" | "done";
  readonly detail: string;
}

export interface BookkeepingResult {
  readonly snapshot: ProseSnapshot;
  readonly subject: BookkeepingSubject;
  readonly suggestions: readonly BookkeepingSuggestion[];
  readonly toolTrace: readonly BookkeepingToolTrace[];
  readonly note: string;
  readonly turns: number;
  readonly toolCalls: number;
  readonly reachedLimit: boolean;
}

export interface BookkeepingError {
  readonly kind:
    | "aborted"
    | "storage"
    | "model"
    | "empty_prose"
    | "private_document";
  readonly message: string;
}

export interface RunBookkeepingOptions {
  readonly storage: StorageAdapter;
  readonly profile: BackendProfile;
  readonly snapshot: ProseSnapshot;
  readonly fallbackTitle: string;
  readonly bounds?: BookkeepingBounds;
  readonly signal?: AbortSignal;
  readonly fetch?: Fetch;
  /** Optional override for tests; defaults to `app/src/llm` transport via Pi `StreamFn`. */
  readonly streamFn?: StreamFn;
  /** Whether the default LLM transport should request SSE streaming. Defaults to `true`. */
  readonly stream?: boolean;
  readonly onProgress?: (progress: BookkeepingProgress) => void;
}

interface PiBookkeepingRuntime {
  readonly Agent: typeof Agent;
  readonly ai: PiAiTransportHelpers;
}

let runtimePromise: Promise<PiBookkeepingRuntime> | null = null;

/** Lazily loads Pi Agent Core and Pi AI helpers once per browser session. */
export function loadPiBookkeepingRuntime(): Promise<PiBookkeepingRuntime> {
  runtimePromise ??= Promise.all([
    import("@earendil-works/pi-agent-core"),
    import("@earendil-works/pi-ai"),
  ]).then(([agentMod, aiMod]) => ({
    Agent: agentMod.Agent,
    ai: {
      createAssistantMessageEventStream:
        aiMod.createAssistantMessageEventStream,
      getCurrentSystemPrompt: aiMod.getCurrentSystemPrompt,
      getCurrentTools: aiMod.getCurrentTools,
    },
  }));
  return runtimePromise;
}

/** Deterministic two-lane 32-bit FNV-1a fingerprint (fast, synchronous, collision-resistant). */
function fingerprintText(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `v1:${input.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}

function fallbackPlainText(nodes: unknown): string {
  if (!Array.isArray(nodes)) return "";
  const extract = (node: unknown): string => {
    if (typeof node !== "object" || node === null) return "";
    const record = node as { text?: unknown; children?: unknown };
    if (typeof record.text === "string") return record.text;
    return Array.isArray(record.children)
      ? record.children.map(extract).join("")
      : "";
  };
  return nodes
    .map(extract)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .join("\n\n");
}

function truncateText(
  text: string,
  maxChars: number,
  marker: string,
): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };
  const keep = Math.max(0, maxChars - marker.length);
  return {
    text: `${text.slice(0, keep).trimEnd()}${marker}`,
    truncated: true,
  };
}

/**
 * Captures the active prose and exact structural fingerprint of `session`.
 * Any prose edit, block replacement, or alternative passage switch changes
 * the fingerprint immediately.
 */
export function captureProseSnapshot(
  session: Pick<DocumentSession, "documentId" | "editor">,
  options: {
    readonly activeKey?: string | null;
    readonly maxProseChars?: number;
  } = {},
): ProseSnapshot {
  const canonical = canonicalize(session.editor.children);
  const projected = projectProse(canonical);
  const prose = projected.isOk()
    ? projected.value.text.trim()
    : fallbackPlainText(canonical).trim();
  const maxChars = options.maxProseChars ?? BOOKKEEPING_LIMITS.maxProseChars;
  const bounded = truncateText(
    prose,
    maxChars,
    "\n\n[… prose truncated to bookkeeping limit …]",
  );
  const activeKey = options.activeKey ?? null;
  const fingerprint = fingerprintText(
    JSON.stringify({
      documentId: session.documentId,
      activeKey,
      content: canonical,
    }),
  );
  return {
    documentId: session.documentId,
    activeKey,
    prose,
    boundedProse: bounded.text,
    truncated: bounded.truncated,
    wordCount: prose === "" ? 0 : wordCount(prose),
    fingerprint,
  };
}

/** True when `session`'s active prose or alternative no longer matches `snapshot`. */
export function isSnapshotStale(
  snapshot: ProseSnapshot,
  session: Pick<DocumentSession, "documentId" | "editor">,
  activeKey?: string | null,
): boolean {
  const live = captureProseSnapshot(session, {
    activeKey: activeKey ?? snapshot.activeKey,
  });
  return live.fingerprint !== snapshot.fingerprint;
}

/** Resolves whether `documentId` is a scene, a World Wiki article, or an unlinked document. */
export function resolveBookkeepingSubject(
  story: Story,
  documentId: string,
  fallbackTitle: string,
): BookkeepingSubject {
  story = activeStory(story);
  const scene = story.scenes.find((s) => s.documentId === documentId);
  if (scene !== undefined) {
    return {
      kind: "scene",
      id: scene.id,
      ref: { kind: "scene", id: scene.id },
      title: scene.title,
      currentSummary: scene.summary,
      documentId,
    };
  }
  const article = articleOfDocument(story, documentId);
  if (article !== undefined) {
    const record =
      article.ref.kind === "actor"
        ? story.actors.find((a) => a.id === article.ref.id)
        : article.ref.kind === "object"
          ? story.objects.find((a) => a.id === article.ref.id)
          : story.entities.find((a) => a.id === article.ref.id);
    const currentNotes = record?.notes ?? "";
    const currentSummary = record?.summary ?? "";
    return {
      kind: "article",
      ref: article.ref,
      name: article.name,
      currentNotes,
      currentSummary,
      documentId,
    };
  }
  return {
    kind: "document",
    documentId,
    title: fallbackTitle || "Untitled",
  };
}

function slugifyId(raw: string, fallback: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || fallback;
}

function mintFreshId(
  preferred: string | undefined,
  text: string,
  fallbackPrefix: string,
  existingIds: ReadonlySet<string>,
): string {
  const base = slugifyId(
    preferred && preferred.trim() !== "" ? preferred : text,
    fallbackPrefix,
  );
  if (!existingIds.has(base)) return base;
  for (let n = 2; n < 10_000; n++) {
    const candidate = `${base}-${n}`;
    if (!existingIds.has(candidate)) return candidate;
  }
  return `${base}-${Date.now()}`;
}

function parseValidatedRefs(
  story: Story,
  rawRefs: readonly string[],
): Result<{ refs: Ref[]; display: SuggestionSubjectRef[] }, string> {
  const refs: Ref[] = [];
  const display: SuggestionSubjectRef[] = [];
  const seen = new Set<string>();
  for (const raw of rawRefs) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const parsed = parseRef(trimmed);
    if (parsed.isErr()) {
      return err(parsed.error);
    }
    const formatted = formatRef(parsed.value);
    if (seen.has(formatted)) continue;
    if (!refExists(activeStory(story), parsed.value)) {
      return err(
        `Record "${formatted}" does not exist in the story bible. Query wiki or list to find existing refs.`,
      );
    }
    seen.add(formatted);
    refs.push(parsed.value);
    display.push({
      ref: formatted,
      label: refLabel(story, parsed.value),
    });
  }
  return ok({ refs, display });
}

function summaryCommandForSubject(
  subject: BookkeepingSubject,
  summary: string,
): StoryCommand | null {
  if (subject.kind === "scene") {
    return { type: "updateScene", id: subject.id, summary };
  }
  if (subject.kind === "article") {
    return { type: "setArticleMetadata", ref: subject.ref, summary };
  }
  return null;
}

function buildSystemPrompt(subject: BookkeepingSubject): string {
  const targetDescription =
    subject.kind === "scene"
      ? `scene ${formatRef(subject.ref)} ("${subject.title}")`
      : subject.kind === "article"
        ? `World Wiki article ${formatRef(subject.ref)} ("${subject.name}")`
        : `unlinked document "${subject.title}"`;

  return [
    "You are Demiurge's bounded story-bible bookkeeping reviewer.",
    "Your job is strictly read-only inspection and staging concise, high-signal suggestions for the writer to approve or dismiss.",
    "",
    "Rules:",
    "1. First inspect the relevant story bible state using read-only query tools (for example `show`, `wiki`, `list`, `backlinks`, or `contradictions`) so your suggestions are grounded in existing records and refs.",
    "2. Never invent record IDs when referencing existing subjects. Use exact `kind:id` refs returned by query tools (e.g. `actor:mara`, `entity:old-mill`, `object:lantern`, `scene:s1`).",
    "3. Only stage genuinely useful suggestions:",
    "   - `propose_summary`: propose an updated concise scene summary or article summary when the current summary is missing or clearly out of date with the active prose.",
    "   - `propose_fact`: only a discrete secret, truth or rule grounded in prose. Keep biography in notes, occurrences in events and changing state in its own record.",
    "   - `propose_discrepancy`: flag a concrete discrepancy or contradiction between the active prose and existing bible records (staged as a conflict open question).",
    "For a scene, check structural contradictions against EntityState (location, heldBy and status), Relationship, Membership, Count and its subjects, Knowledge and Etude. Inspect linked records and event boundaries. Separate what the viewpoint knows in story time from what the reader knows in telling order. Check premature disclosures. An uncertain value or a change during the scene alone proves no conflict.",
    "4. Do not duplicate facts or conflicts already recorded in the bible. Stay concise, faithful to the prose, and finish once you have checked the bible and staged any worthwhile suggestions.",
    `You are reviewing the active prose of ${targetDescription}.`,
  ].join("\n");
}

function buildUserPrompt(
  story: Story,
  subject: BookkeepingSubject,
  snapshot: ProseSnapshot,
): string {
  const headerLines: string[] = [];
  if (subject.kind === "scene") {
    const scene = story.scenes.find((s) => s.id === subject.ref.id);
    if (scene) {
      const context = projectScene(story, scene.id);
      const evidence = sceneEvidence(story, scene, context);
      headerLines.push(
        "Resolved scene state",
        ...evidence.lines,
        ...evidence.depicted,
        ...evidence.peopleLines,
        ...[...evidence.cards]
          .filter(([ref]) => !ref.startsWith("actor:"))
          .map(([ref, lines]) => `${ref} ${lines.join(", ")}`),
        "Reader already told",
        ...context.reader.told.map((t) => describe(story, t.ref)),
        "Withheld",
        ...[
          ...new Map(
            [...context.reader.withheld, ...scene.withholds].map((ref) => [
              formatRef(ref),
              describe(story, ref),
            ]),
          ).values(),
        ],
      );
    }
    headerLines.push(
      `Target: Scene ${formatRef(subject.ref)} — "${subject.title}"`,
    );
    headerLines.push(
      `Current bible summary: ${subject.currentSummary.trim() || "(empty)"}`,
    );
  } else if (subject.kind === "article") {
    headerLines.push(
      `Target: World Wiki article ${formatRef(subject.ref)} — "${subject.name}"`,
    );
    headerLines.push(
      `Current bible summary: ${subject.currentSummary.trim() || "(empty)"}`,
      `Author notes (retain separately): ${subject.currentNotes.trim() || "(empty)"}`,
    );
  } else {
    headerLines.push(
      `Target: Document "${subject.title}" (not linked to a scene or article)`,
    );
  }
  headerLines.push("");
  headerLines.push("Active prose:");
  headerLines.push("---");
  headerLines.push(snapshot.boundedProse);
  headerLines.push("---");
  headerLines.push(
    `Word count: ${snapshot.wordCount}${snapshot.truncated ? " (truncated)" : ""}`,
  );
  headerLines.push("");
  headerLines.push(
    subject.kind === "scene"
      ? "Check the resolved scene state above first; use query tools for details not already shown, then stage any warranted summary, inferred fact, or discrepancy suggestions. End with a single brief sentence summarizing what you checked."
      : "Inspect the relevant bible records with query tools, then stage any warranted summary, inferred fact, or discrepancy suggestions. End with a single brief sentence summarizing what you checked.",
  );
  return headerLines.join("\n");
}

function textResult(
  text: string,
  details: JsonValue,
  isError = false,
): AgentToolResult<JsonValue> {
  return {
    content: [{ type: "text", text }],
    details,
    ...(isError ? { isError: true } : {}),
  };
}

function createQueryTools(
  storage: StorageAdapter,
  maxToolResultChars: number,
  onTrace: (entry: BookkeepingToolTrace) => void,
): AgentTool<Record<string, unknown>, JsonValue>[] {
  const tools: AgentTool<Record<string, unknown>, JsonValue>[] = [];

  for (const name of BOOKKEEPING_QUERY_TOOL_NAMES) {
    const spec = storyTool(name);
    if (!spec || spec.kind !== "query") continue;

    tools.push({
      name: spec.name,
      label: `Query ${spec.name}`,
      description: spec.description,
      parameters: spec.parameters.json as Record<string, unknown>,
      execute: async (_toolCallId, params) => {
        const ran = await executeStoryTool(storage, spec.name, params);
        if (ran.isErr()) {
          const message = `Could not read story bible: ${ran.error.kind}`;
          onTrace({
            toolName: spec.name,
            kind: "query",
            ok: false,
            summary: message,
          });
          return textResult(
            message,
            { ok: false, error: ran.error.kind },
            true,
          );
        }
        const toolResult = ran.value;
        if (!toolResult.ok) {
          onTrace({
            toolName: spec.name,
            kind: "query",
            ok: false,
            summary: toolResult.error.message,
          });
          return textResult(
            toolResult.error.message,
            { ok: false, error: toolResult.error.kind },
            true,
          );
        }
        const linesText =
          toolResult.kind === "query"
            ? toolResult.lines.join("\n")
            : toolResult.lines.join("\n");
        const bounded = truncateText(
          linesText || "(empty result)",
          maxToolResultChars,
          "\n[… truncated …]",
        );
        const firstLine =
          toolResult.lines.find((line) => line.trim() !== "") ?? "ok";
        onTrace({
          toolName: spec.name,
          kind: "query",
          ok: true,
          summary: firstLine.slice(0, 100),
        });
        return textResult(bounded.text, {
          ok: true,
          truncated: bounded.truncated,
          lineCount: toolResult.lines.length,
        });
      },
    });
  }

  return tools;
}

const PROPOSE_SUMMARY_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "rationale"],
  properties: {
    summary: {
      type: "string",
      description:
        "Concise updated summary for the current scene or concise summary for the current World Wiki article.",
    },
    rationale: {
      type: "string",
      description:
        "Brief reason why this summary improves or updates the bible record.",
    },
    evidence: {
      type: "string",
      description:
        "Optional brief quote from the active prose supporting this summary.",
    },
  },
};

const PROPOSE_FACT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["text", "subjects", "rationale"],
  properties: {
    id: {
      type: "string",
      description: "Optional short kebab-case fact ID slug.",
    },
    text: {
      type: "string",
      description: "A discrete secret, truth or rule.",
    },
    subjects: {
      type: "array",
      items: { type: "string" },
      minItems: 1,
      description:
        "Existing bible refs this fact is about (e.g. actor:mara, entity:harbor, scene:s1).",
    },
    rationale: {
      type: "string",
      description: "Why this fact is inferred from the active prose.",
    },
    evidence: {
      type: "string",
      description: "Optional brief quote from the active prose.",
    },
  },
};

const PROPOSE_DISCREPANCY_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["description", "subjects", "rationale"],
  properties: {
    id: {
      type: "string",
      description: "Optional short kebab-case conflict ID slug.",
    },
    description: {
      type: "string",
      description:
        "Clear statement or question naming the discrepancy or contradiction for the writer to resolve.",
    },
    subjects: {
      type: "array",
      items: { type: "string" },
      minItems: 1,
      description:
        "Existing bible refs involved in this discrepancy (e.g. scene:s1, actor:mara).",
    },
    rationale: {
      type: "string",
      description:
        "What the active prose says versus what the story bible records.",
    },
    evidence: {
      type: "string",
      description: "Optional brief quote from the active prose.",
    },
  },
};

function createProposalTools(
  story: Story,
  subject: BookkeepingSubject,
  maxSuggestions: number,
  suggestions: BookkeepingSuggestion[],
  onTrace: (entry: BookkeepingToolTrace) => void,
): AgentTool<Record<string, unknown>, JsonValue>[] {
  const reservedFactIds = new Set(story.facts.map((f) => f.id));
  const reservedQuestionIds = new Set(story.openQuestions.map((q) => q.id));
  let counter = 0;

  const nextSuggestionId = (prefix: string) => {
    counter += 1;
    return `${prefix}-${counter}`;
  };

  const proposeSummary: AgentTool<Record<string, unknown>, JsonValue> = {
    name: "propose_summary",
    label: "Propose summary",
    description:
      "Stage an updated concise summary for the current scene or concise summary for the current World Wiki article. Held for writer review; never writes directly.",
    parameters: PROPOSE_SUMMARY_SCHEMA,
    execute: async (_toolCallId, params) => {
      if (!isRecord(params))
        return textResult("Expected an object.", { ok: false }, true);
      const summary =
        typeof params.summary === "string" ? params.summary.trim() : "";
      const rationale =
        typeof params.rationale === "string" ? params.rationale.trim() : "";
      const evidence =
        typeof params.evidence === "string" ? params.evidence.trim() : "";

      if (!summary) {
        onTrace({
          toolName: "propose_summary",
          kind: "proposal",
          ok: false,
          summary: "Empty summary refused",
        });
        return textResult("Summary must be non-empty.", { ok: false }, true);
      }

      const command = summaryCommandForSubject(subject, summary);
      if (command === null) {
        const msg =
          "This document is not linked to a scene or World Wiki article, so no summary target exists.";
        onTrace({
          toolName: "propose_summary",
          kind: "proposal",
          ok: false,
          summary: msg,
        });
        return textResult(msg, { ok: false }, true);
      }

      const previousText =
        subject.kind === "scene"
          ? subject.currentSummary
          : subject.kind === "article"
            ? subject.currentSummary
            : "";

      const subjectEntry: SuggestionSubjectRef =
        subject.kind === "scene"
          ? { ref: formatRef(subject.ref), label: subject.title }
          : {
              ref: formatRef(
                (subject as Extract<BookkeepingSubject, { kind: "article" }>)
                  .ref,
              ),
              label: (
                subject as Extract<BookkeepingSubject, { kind: "article" }>
              ).name,
            };

      const existingIndex = suggestions.findIndex((s) => s.kind === "summary");
      if (existingIndex === -1 && suggestions.length >= maxSuggestions) {
        return textResult(
          `Suggestion limit (${maxSuggestions}) reached.`,
          { ok: false },
          true,
        );
      }

      const staged: BookkeepingSuggestion = {
        id:
          existingIndex === -1
            ? nextSuggestionId("summary")
            : (suggestions[existingIndex]?.id ?? nextSuggestionId("summary")),
        kind: "summary",
        title: subject.kind === "scene" ? "Scene summary" : "Article summary",
        text: summary,
        ...(previousText.trim() !== "" ? { previousText } : {}),
        subjects: [subjectEntry],
        rationale: rationale || "Updated to reflect the active prose.",
        ...(evidence !== "" ? { evidence } : {}),
        command,
      };

      if (existingIndex !== -1) {
        suggestions[existingIndex] = staged;
      } else {
        suggestions.push(staged);
      }

      onTrace({
        toolName: "propose_summary",
        kind: "proposal",
        ok: true,
        summary: `Staged ${staged.title.toLowerCase()}`,
      });
      return textResult(
        `Staged ${staged.title.toLowerCase()} for writer review (not written to bible).`,
        { ok: true, id: staged.id },
      );
    },
  };

  const proposeFact: AgentTool<Record<string, unknown>, JsonValue> = {
    name: "propose_fact",
    label: "Propose inferred fact",
    description:
      "Stage a discrete secret, truth or rule linked to existing subject refs (`addFact`). Flag conflicting state, ties or numbers with propose_discrepancy.",
    parameters: PROPOSE_FACT_SCHEMA,
    execute: async (_toolCallId, params) => {
      if (!isRecord(params))
        return textResult("Expected an object.", { ok: false }, true);
      if (suggestions.length >= maxSuggestions) {
        return textResult(
          `Suggestion limit (${maxSuggestions}) reached.`,
          { ok: false },
          true,
        );
      }
      const text = typeof params.text === "string" ? params.text.trim() : "";
      const rationale =
        typeof params.rationale === "string" ? params.rationale.trim() : "";
      const evidence =
        typeof params.evidence === "string" ? params.evidence.trim() : "";
      const preferredId =
        typeof params.id === "string" ? params.id.trim() : undefined;
      const rawSubjects = Array.isArray(params.subjects)
        ? params.subjects.filter((s): s is string => typeof s === "string")
        : [];

      if (!text) {
        return textResult("Fact text must be non-empty.", { ok: false }, true);
      }
      const validated = parseValidatedRefs(story, rawSubjects);
      if (validated.isErr()) {
        onTrace({
          toolName: "propose_fact",
          kind: "proposal",
          ok: false,
          summary: validated.error,
        });
        return textResult(validated.error, { ok: false }, true);
      }
      if (validated.value.refs.length === 0) {
        return textResult(
          "Provide at least one existing bible ref in `subjects`.",
          { ok: false },
          true,
        );
      }

      const duplicate = suggestions.some(
        (s) => s.kind === "fact" && s.text.toLowerCase() === text.toLowerCase(),
      );
      if (duplicate) {
        return textResult("That fact is already staged.", { ok: true });
      }

      const factId = mintFreshId(preferredId, text, "fact", reservedFactIds);
      reservedFactIds.add(factId);

      const staged: BookkeepingSuggestion = {
        id: nextSuggestionId("fact"),
        kind: "fact",
        title: "Inferred fact",
        text,
        subjects: validated.value.display,
        rationale: rationale || "Inferred from the active prose.",
        ...(evidence !== "" ? { evidence } : {}),
        command: {
          type: "addFact",
          id: factId,
          text,
          about: validated.value.refs,
        },
      };
      suggestions.push(staged);
      onTrace({
        toolName: "propose_fact",
        kind: "proposal",
        ok: true,
        summary: `Staged fact (${validated.value.display.map((d) => d.label).join(", ")})`,
      });
      return textResult(
        `Staged inferred fact "${factId}" about ${validated.value.refs.map((r) => describe(story, r)).join(", ")} for writer review (not written to bible).`,
        { ok: true, id: staged.id, factId },
      );
    },
  };

  const proposeDiscrepancy: AgentTool<Record<string, unknown>, JsonValue> = {
    name: "propose_discrepancy",
    label: "Propose discrepancy",
    description:
      "Stage a discrepancy or contradiction between the active prose and existing bible records (`addOpenQuestion` with `conflict: true`). Held for writer review; never writes directly.",
    parameters: PROPOSE_DISCREPANCY_SCHEMA,
    execute: async (_toolCallId, params) => {
      if (!isRecord(params))
        return textResult("Expected an object.", { ok: false }, true);
      if (suggestions.length >= maxSuggestions) {
        return textResult(
          `Suggestion limit (${maxSuggestions}) reached.`,
          { ok: false },
          true,
        );
      }
      const description =
        typeof params.description === "string" ? params.description.trim() : "";
      const rationale =
        typeof params.rationale === "string" ? params.rationale.trim() : "";
      const evidence =
        typeof params.evidence === "string" ? params.evidence.trim() : "";
      const preferredId =
        typeof params.id === "string" ? params.id.trim() : undefined;
      const rawSubjects = Array.isArray(params.subjects)
        ? params.subjects.filter((s): s is string => typeof s === "string")
        : [];

      if (!description) {
        return textResult(
          "Discrepancy description must be non-empty.",
          { ok: false },
          true,
        );
      }
      const validated = parseValidatedRefs(story, rawSubjects);
      if (validated.isErr()) {
        onTrace({
          toolName: "propose_discrepancy",
          kind: "proposal",
          ok: false,
          summary: validated.error,
        });
        return textResult(validated.error, { ok: false }, true);
      }
      if (validated.value.refs.length === 0) {
        return textResult(
          "Provide at least one existing bible ref in `subjects`.",
          { ok: false },
          true,
        );
      }

      const duplicate = suggestions.some(
        (s) =>
          s.kind === "discrepancy" &&
          s.text.toLowerCase() === description.toLowerCase(),
      );
      if (duplicate) {
        return textResult("That discrepancy is already staged.", { ok: true });
      }

      const questionId = mintFreshId(
        preferredId,
        description,
        "conflict",
        reservedQuestionIds,
      );
      reservedQuestionIds.add(questionId);

      const staged: BookkeepingSuggestion = {
        id: nextSuggestionId("discrepancy"),
        kind: "discrepancy",
        title: "Discrepancy",
        text: description,
        subjects: validated.value.display,
        rationale:
          rationale || "Conflicts with existing records in the story bible.",
        ...(evidence !== "" ? { evidence } : {}),
        command: {
          type: "addOpenQuestion",
          id: questionId,
          question: description,
          about: validated.value.refs,
          conflict: true,
        },
      };
      suggestions.push(staged);
      onTrace({
        toolName: "propose_discrepancy",
        kind: "proposal",
        ok: true,
        summary: `Staged discrepancy (${validated.value.display.map((d) => d.label).join(", ")})`,
      });
      return textResult(
        `Staged discrepancy "${questionId}" for writer review (not written to bible).`,
        { ok: true, id: staged.id, questionId },
      );
    },
  };

  return [proposeSummary, proposeFact, proposeDiscrepancy];
}

function lastAssistantText(messages: readonly { role: string }[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const candidate = messages[i];
    if (!candidate || candidate.role !== "assistant") continue;
    const assistant = candidate as AssistantMessage;
    const text = assistant.content
      .filter((part): part is TextContent => part.type === "text")
      .map((part) => part.text)
      .join("")
      .trim();
    if (text !== "") return text;
  }
  return "";
}

/** Enumerate a read projection without passing it to the canonical serializer. */
function activeIdentities(story: Story): string[] {
  const active = activeStory(story);
  return (
    [
      ["actor", active.actors],
      ["object", active.objects],
      ["entity", active.entities],
      ["scene", active.scenes],
      ["drive", active.drives],
      ["fact", active.facts],
      ["knowledge", active.knowledge],
      ["version", active.versions],
      ["membership", active.memberships],
      ["relationship", active.relationships],
      ["etude", active.etudes],
      ["openQuestion", active.openQuestions],
      ["readerQuestion", active.readerQuestions],
      ["count", active.counts],
      ["event", active.timeline.events],
      ["book", active.books],
      ["chapter", active.chapters],
      ["folder", active.folders],
    ] as const
  )
    .flatMap(([kind, records]) =>
      records.map((record) => storyRecordId(kind, record.id)),
    )
    .concat(
      active.entityStates.map((s) =>
        storyRecordId("entityState", ...ENTITY_STATE_KEY(s)),
      ),
      active.etudeLinks.map((l) =>
        storyRecordId("etudeLink", ...ETUDE_LINK_KEY(l)),
      ),
    );
}

/**
 * Runs a bounded Pi Agent Core bookkeeping review on `options.snapshot`.
 *
 * Never mutates storage. Returns staged suggestions with exact `StoryCommand`s
 * for writer review, or an error (`aborted`, `empty_prose`, `storage`, `model`).
 */
export async function runBookkeeping(
  options: RunBookkeepingOptions,
): Promise<Result<BookkeepingResult, BookkeepingError>> {
  const { storage, profile, fallbackTitle, signal, onProgress } = options;
  const snapshot = structuredClone(options.snapshot);

  if (signal?.aborted) {
    return err({
      kind: "aborted",
      message: "Bookkeeping review was cancelled.",
    });
  }
  if (isScratchpadId(snapshot.documentId))
    return err({
      kind: "private_document",
      message: "The World Scratchpad is excluded from model requests.",
    });
  if (snapshot.prose === "") {
    return err({
      kind: "empty_prose",
      message: "Write some prose before running bookkeeping.",
    });
  }

  onProgress?.({ phase: "loading", detail: "Loading story bible…" });
  const loaded = await transactStory(storage, (story, attempt) =>
    loadStoryIdentities(attempt).andThen((generations) =>
      loadSnapshotDocuments(attempt, story, BOOKKEEPING_QUERY_TOOL_NAMES).map(
        (documents) => ({
          story,
          alongside: [],
          value: { story, generations, documents },
        }),
      ),
    ),
  );
  if (loaded.isErr()) {
    return err({
      kind: "storage",
      message: `Could not read story bible (${loaded.error.kind}).`,
    });
  }
  if (signal?.aborted) {
    return err({
      kind: "aborted",
      message: "Bookkeeping review was cancelled.",
    });
  }

  if (trashedDocuments(loaded.value.story).has(snapshot.documentId))
    return err({
      kind: "storage",
      message: "This document is in Trash. Restore it before bookkeeping.",
    });
  const { story, generations, documents } = loaded.value;
  const subject = resolveBookkeepingSubject(
    story,
    snapshot.documentId,
    fallbackTitle,
  );

  const owner = subject.kind === "document" ? undefined : subject.ref;
  const sourcePlan = planStoryCommands(
    story,
    [],
    generations,
    owner ? [owner] : [],
    snapshot.documentId,
  );
  if (sourcePlan.isErr())
    return err({ kind: "storage", message: sourcePlan.error.message });
  const frozen = createMemoryStorage();
  try {
    const imported = await saveStory(frozen, story);
    if (imported.isErr())
      return err({
        kind: "storage",
        message: "Could not capture the story snapshot.",
      });
    const copied = await frozen.batch(
      documents.map((record) => ({
        kind: "saveDocument" as const,
        record:
          record.id === snapshot.documentId
            ? {
                ...record,
                content: [
                  {
                    type: "p",
                    id: "bookkeeping-live",
                    children: [{ text: snapshot.prose }],
                  },
                ],
              }
            : record,
      })),
    );
    if (copied.isErr())
      return err({
        kind: "storage",
        message: "Could not capture active prose.",
      });
    // Queries and proposals share one active snapshot. Before each further send,
    // refuse removed/recreated material even if no view observed its removal.
    const snapshotRecords = activeIdentities(story);
    const removed = (): BookkeepingError => ({
      kind: "storage",
      message:
        "The review source or snapshot was removed or replaced. Restore it and re-review.",
    });
    const unreadable = (): BookkeepingError => ({
      kind: "storage",
      message:
        "Could not check the current story. Reconnect storage, then re-review.",
    });
    let unavailable: BookkeepingError | null = null;
    const canSend = async (): Promise<Result<void, BookkeepingError>> => {
      const current = await loadStory(storage);
      const identities = await loadStoryIdentities(storage);
      if (current.isErr() || identities.isErr()) return err(unreadable());
      if (trashedDocuments(current.value).has(snapshot.documentId))
        return err(removed());
      const source = await storage.documents.load(snapshot.documentId);
      if (source.isErr())
        return err(
          source.error.kind === "not_found" ? removed() : unreadable(),
        );
      if (source.value.purpose !== undefined) return err(removed());
      if (
        checkGuards(
          current.value,
          identities.value,
          sourcePlan.value.guards,
          true,
        ).isErr()
      )
        return err(removed());
      const live = new Set(activeIdentities(current.value));
      return snapshotRecords.every(
        (id) =>
          live.has(id) &&
          (identities.value[id] ?? null) === (generations[id] ?? null) &&
          (identities.value[`trash/${id}`] ?? null) ===
            (generations[`trash/${id}`] ?? null),
      )
        ? ok(undefined)
        : err(removed());
    };
    onProgress?.({ phase: "loading", detail: "Loading Pi agent…" });
    const runtime = await loadPiBookkeepingRuntime();
    if (signal?.aborted) {
      return err({
        kind: "aborted",
        message: "Bookkeeping review was cancelled.",
      });
    }

    const maxTurns = options.bounds?.maxTurns ?? BOOKKEEPING_LIMITS.maxTurns;
    const maxToolCalls =
      options.bounds?.maxToolCalls ?? BOOKKEEPING_LIMITS.maxToolCalls;
    const maxSuggestions =
      options.bounds?.maxSuggestions ?? BOOKKEEPING_LIMITS.maxSuggestions;
    const maxToolResultChars =
      options.bounds?.maxToolResultChars ??
      BOOKKEEPING_LIMITS.maxToolResultChars;

    const suggestions: BookkeepingSuggestion[] = [];
    const toolTrace: BookkeepingToolTrace[] = [];
    let turns = 0;
    let toolCalls = 0;
    let reachedLimit = false;

    const queryTools = createQueryTools(frozen, maxToolResultChars, (entry) => {
      toolTrace.push(entry);
    });
    const proposalTools = createProposalTools(
      story,
      subject,
      maxSuggestions,
      suggestions,
      (entry) => {
        toolTrace.push(entry);
      },
    );

    const transport: StreamFn =
      options.streamFn ??
      createLlmStreamFn(profile, runtime.ai, {
        ...(options.fetch ? { fetch: options.fetch } : {}),
        ...(options.stream !== undefined ? { stream: options.stream } : {}),
      });

    const agent = new runtime.Agent({
      initialState: {
        systemPrompt: buildSystemPrompt(subject),
        model: modelForProfile(profile),
        thinkingLevel: "off",
        tools: [...queryTools, ...proposalTools],
      },
      streamFn: async (...args) => {
        if (signal?.aborted)
          throw new Error("Bookkeeping review was cancelled.");
        const allowed = await canSend();
        if (allowed.isErr()) {
          unavailable = allowed.error;
          throw new Error(allowed.error.message);
        }
        return transport(...args);
      },
      toolExecution: "sequential",
      identity: { attribution: null },
      beforeToolCall: async ({ toolCall }) => {
        if (signal?.aborted) {
          return { block: true, reason: "Review cancelled.", terminate: true };
        }
        if (toolCalls >= maxToolCalls) {
          reachedLimit = true;
          return {
            block: true,
            reason: `Bookkeeping tool-call limit (${maxToolCalls}) reached. Stop calling tools.`,
            terminate: true,
          };
        }
        toolCalls += 1;
        onProgress?.({
          phase: "tool",
          detail: `Running ${toolCall.name}…`,
        });
        return undefined;
      },
      finishTurn: async () => {
        turns += 1;
        if (turns >= maxTurns) {
          reachedLimit = true;
          return { action: "end" };
        }
        return undefined;
      },
    });

    const handleAbort = () => agent.abort();
    signal?.addEventListener("abort", handleAbort, { once: true });

    let failedMessage: AssistantMessage | null = null;
    const unsubscribe = agent.subscribe((event: AgentEvent) => {
      if (event.type === "turn_start") {
        onProgress?.({
          phase: "thinking",
          detail:
            turns === 0
              ? "Reviewing against story bible…"
              : "Analyzing findings…",
        });
      } else if (
        event.type === "message_end" &&
        event.message.role === "assistant"
      ) {
        const assistant = event.message as AssistantMessage;
        if (
          assistant.stopReason === "error" ||
          assistant.stopReason === "aborted"
        ) {
          failedMessage = assistant;
        }
      }
    });

    try {
      await agent.prompt(
        buildUserPrompt(activeStory(story), subject, snapshot),
      );
      await agent.waitForIdle();
    } catch (cause) {
      if (signal?.aborted) {
        return err({
          kind: "aborted",
          message: "Bookkeeping review was cancelled.",
        });
      }
      return err(
        unavailable ?? {
          kind: "model",
          message: cause instanceof Error ? cause.message : String(cause),
        },
      );
    } finally {
      unsubscribe();
      signal?.removeEventListener("abort", handleAbort);
    }

    if (signal?.aborted) {
      return err({
        kind: "aborted",
        message: "Bookkeeping review was cancelled.",
      });
    }

    if (unavailable) return err(unavailable);
    const allowed = await canSend();
    if (allowed.isErr()) return err(allowed.error);

    const failure = failedMessage as AssistantMessage | null;
    if (failure !== null) {
      if (failure.stopReason === "aborted") {
        return err({
          kind: "aborted",
          message: failure.errorMessage ?? "Bookkeeping review was cancelled.",
        });
      }
      return err({
        kind: "model",
        message:
          failure.errorMessage ??
          agent.state.errorMessage ??
          "The bookkeeping model request failed.",
      });
    }

    const reviewed: BookkeepingSuggestion[] = [];
    for (const suggestion of suggestions) {
      const planned = planBookkeepingApproval(
        story,
        generations,
        suggestion.command,
        snapshot.documentId,
        owner,
        snapshot.fingerprint,
      );
      if (planned.isErr())
        return err({ kind: "storage", message: planned.error.message });
      reviewed.push(
        Object.freeze({
          ...suggestion,
          command: planned.value.command,
          approval: planned.value,
        }),
      );
    }
    const note = lastAssistantText(agent.state.messages);
    onProgress?.({ phase: "done", detail: "Review ready." });

    return ok({
      snapshot,
      subject,
      suggestions: reviewed,
      toolTrace,
      note,
      turns,
      toolCalls,
      reachedLimit,
    });
  } finally {
    frozen.close();
  }
}
