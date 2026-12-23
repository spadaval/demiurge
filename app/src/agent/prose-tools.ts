/**
 * The tools a live session reads and edits prose with
 * (docs/rebuild/story-agent.md, "Editing prose"): `readProse` gives a scene's
 * or an article's text as blocks with IDs, and `editProse` replaces, inserts
 * and deletes blocks by those IDs.
 *
 * They aren't story tools: proposals and bookkeeping, which offer
 * `STORY_TOOLS`, never have them.
 *
 * - An edit applies only to blocks as the session was last shown them. What
 *   each said is kept on the session as a hash, so a change by anybody since,
 *   typing not saved yet included, refuses the edit and leaves the text alone.
 * - An edit quotes the words of the writer's message that ask for it. One that
 *   can't is refused.
 * - The document, its beats and alternatives, the session and its step are one
 *   write, so an edit is never saved without the record of who asked for it.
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
  beatsAnnotationId,
  branchBlockIds,
  branchesAnnotationId,
  editBeats,
  editBranches,
  parseBeatsRecord,
  parseBranchesRecord,
  serializeBeatsRecord,
  serializeBranchesRecord,
} from "../app/passages-model";
import {
  type BlockEdits,
  type EditedDocument,
  editBlocks,
  shownBlock,
} from "../content/block-edits";
import { canonicalize } from "../content/canonicalize";
import { addressableBlocks, withoutRanges } from "../content/projections";
import { type ContentDocument, validateDocument } from "../content/schema";
import { parseToolArguments } from "../llm/parse";
import type { JsonValue, ToolCall, ToolDefinition } from "../llm/types";
import { hashRecord } from "../storage/canonical";
import type {
  AnnotationRecord,
  BatchWrite,
  StorageAdapter,
  StorageError,
  StoredAgentRecord,
} from "../storage/types";
import { formatRef } from "../story/refs";
import { hasScratchpadPurpose, isScratchpadId } from "../story/scratchpad-id";
import { linkedSources } from "../story/sources";
import {
  articleDocument,
  inStoryQueue,
  loadStory,
  loadStoryInQueue,
  type StoryStoreError,
} from "../story/store";
import { type Ref, refExists, resolveRef, type Story } from "../story/story";
import {
  array,
  type Infer,
  nullable,
  object,
  ref,
  type Schema,
  string,
} from "../story/tool-schema";
import type { ShownProse, StoryToolResult, StoryToolRun } from "../story/tools";
import { activeStory } from "../story/trash";
import { passagesLost } from "../undo/passages";
import type {
  OutsideError,
  OutsideRequest,
  OutsideWritten,
} from "../workspace/workspace";
import type { AgentSession } from "./records";

/** Where prose is while the agent works: the open editors, or only storage. */
export interface ProseHost {
  /** What an open editor holds now; undefined when none has the document. */
  live(documentId: string): unknown;
  /** Writes under the open editors (`Workspace.writeOutside`). */
  write<T, E>(request: OutsideRequest<T, E>): ResultAsync<T, E | OutsideError>;
}

/** Storage with no editors open: a script, or a test. */
export const STORED_PROSE: ProseHost = {
  live: () => undefined,
  write<T, E>({ documents, write }: OutsideRequest<T, E>) {
    return write(documents)
      .map(({ value }) => value)
      .mapErr((error) => {
        if (isUnheld(error))
          throw new Error("A prose edit asked for more than its document.");
        return error as E | OutsideError;
      });
  },
};
const isUnheld = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "kind" in error &&
  error.kind === "unheld";

// ------------------------------------------------------------------ The tools

const OF =
  "the scene, or the actor, object or entity whose article it is (scene:storm, actor:mara)";

const READ = object({ of: ref(OF) });
const EDIT = object({
  of: ref(OF),
  request: string(
    "The words of the writer's latest message that ask for this change to the text, copied exactly",
  ),
  replace: array(
    object({
      block: string("The block's ID, from readProse"),
      text: string(
        "Its whole new text: one paragraph, without the ID or the marker before it",
      ),
    }),
    "Blocks to rewrite. Give words that stay the same exactly as they are: they keep their formatting and links",
  ),
  insert: array(
    object({
      after: nullable(
        string("The ID of the block it goes after; null for the start"),
      ),
      text: string("New paragraphs, one per line"),
    }),
    "New paragraphs",
  ),
  delete: array(string("A block's ID"), "Blocks to remove"),
});

interface ProseTool {
  readonly name: "readProse" | "editProse";
  readonly kind: "query" | "edit";
  readonly description: string;
  readonly parameters: Pick<Schema<unknown>, "json">;
}

export const PROSE_TOOLS: readonly ProseTool[] = [
  {
    name: "readProse",
    kind: "query",
    description:
      "Read the prose of a scene, or of an article that has some, as it is now: one block per line, each with its ID in brackets. Read before editing: editProse takes these IDs.",
    parameters: READ,
  },
  {
    name: "editProse",
    kind: "edit",
    description:
      "Change prose that is already written: replace, insert and delete blocks by ID. Use it only when the writer's latest message asks for the text itself to change, never for a question, a discussion, or a request to plan or to change the bible. It is applied at once, and the writer can undo everything the message led to together. Change only what was asked. Everything in one call applies together or not at all; if a block changed since you read it, nothing is applied: read again, then retry.",
    parameters: EDIT,
  },
];

const BY_NAME = new Map<string, ProseTool>(
  PROSE_TOOLS.map((tool) => [tool.name, tool]),
);

export const proseTool = (name: string): ProseTool | undefined =>
  BY_NAME.get(name);

export const proseToolDefinition = ({
  name,
  description,
  parameters,
}: ProseTool): ToolDefinition => ({
  type: "function",
  function: { name, description, parameters: parameters.json },
});

// ------------------------------------------------------------------ Running

export interface ProseCall {
  /** Storage that records what it writes as the session's run. */
  readonly storage: StorageAdapter;
  readonly host: ProseHost;
  readonly session: AgentSession;
  readonly call: ToolCall;
  readonly now: () => number;
  /** The session and step with the answer in them, to save with the edit. */
  readonly log: (run: StoryToolRun) => readonly StoredAgentRecord[];
}

const refused = (
  tool: string,
  code: string,
  message: string,
): StoryToolRun => ({
  result: { ok: false, tool, error: { kind: "refused", code, message } },
  changes: [],
});

/** Runs a prose tool call. What the model can put right is a refusal. */
export function runProseTool(
  input: ProseCall,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const { name } = input.call.function;
  const invalid = (issues: { path: string; message: string }[]) =>
    okAsync<StoryToolRun, StoryStoreError>({
      result: {
        ok: false,
        tool: name,
        error: {
          kind: "invalid_arguments",
          message: `The arguments for ${name} don't fit its schema: ${issues
            .map(({ path, message }) => `${path} ${message}`.trim())
            .join("; ")}`,
          issues,
        },
      },
      changes: [],
    });
  const args = parseToolArguments(input.call);
  if (args.isErr()) return invalid([{ path: "", message: args.error.message }]);
  if (name === "readProse") {
    const parsed = READ.parse(args.value, "");
    return parsed.isErr() ? invalid(parsed.error) : read(input, parsed.value);
  }
  const parsed = EDIT.parse(args.value, "");
  return parsed.isErr() ? invalid(parsed.error) : edit(input, parsed.value);
}

/** The document a ref's prose is in, or why there is none to give. */
function placeOf(
  whole: Story,
  asked: Ref,
): Result<{ of: string; documentId: string }, string> {
  // The Scratchpad, and what is in Trash, are no part of this story.
  const story = activeStory(whole);
  const target = resolveRef(story, asked);
  const of = formatRef(target);
  if (!refExists(story, target)) return err(`${of} does not exist.`);
  if (!["scene", "actor", "object", "entity"].includes(target.kind))
    return err(
      `${of} has no prose of its own: only a scene, an actor, an object or an entity does.`,
    );
  const documentId =
    target.kind === "scene"
      ? story.scenes.find(({ id }) => id === target.id)?.documentId
      : articleDocument(story, target);
  return documentId === undefined || isScratchpadId(documentId)
    ? err(`${of} has no prose yet. Only the writer can start it.`)
    : ok({ of, documentId });
}

const missing = (of: string) => `${of} has no prose that can be read.`;

/** Every block's hash as the model would see it now, in order. */
const shownOf = async (document: ContentDocument): Promise<ShownProse> =>
  Promise.all(
    addressableBlocks(document).map(async (entry) => [
      entry.block.id,
      (await hashRecord(shownBlock(entry))).slice(0, 16),
    ]),
  );

const linesOf = (document: ContentDocument, only?: ReadonlySet<string>) =>
  addressableBlocks(document)
    .filter(({ block }) => only?.has(block.id) ?? true)
    .map(
      ({ block, marker, text, cuts }) =>
        `[${block.id}] ${marker}${withoutRanges(text, cuts)}`,
    );

function read(
  { storage, host, call }: ProseCall,
  { of: asked }: Infer<typeof READ>,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const tool = call.function.name;
  return loadStory(storage).andThen((story) => {
    const place = placeOf(story, asked);
    if (place.isErr())
      return okAsync<StoryToolRun, StoryStoreError>(
        refused(tool, "no_prose", place.error),
      );
    const { of, documentId } = place.value;
    return loadDocument(storage, documentId).andThen((stored) => {
      if (stored === null)
        return okAsync(refused(tool, "no_prose", missing(of)));
      const open = host.live(documentId);
      const document = validateDocument(
        open === undefined ? stored.content : canonicalize(open),
      );
      if (document.isErr())
        return okAsync(refused(tool, "no_prose", missing(of)));
      const lines = linesOf(document.value);
      return ResultAsync.fromSafePromise(shownOf(document.value)).map(
        (shown): StoryToolRun => ({
          sources: linkedSources(story, new Set([of])),
          prose: { documentId, shown },
          result: {
            ok: true,
            tool,
            kind: "query",
            lines,
            data: { ref: of, blocks: lines.length } satisfies JsonValue,
          },
          changes: [],
        }),
      );
    });
  });
}

/** A document that may be read here; null when it is gone or isn't prose. */
const loadDocument = (storage: StorageAdapter, id: string) =>
  orNull(storage.documents.load(id)).map((document) =>
    document === null || hasScratchpadPurpose(document) ? null : document,
  );

const orNull = <T>(
  from: ResultAsync<T, StorageError>,
): ResultAsync<T | null, StorageError> =>
  from.orElse((error) =>
    error.kind === "not_found" ? okAsync(null) : errAsync(error),
  );

/** Text to look for a quote in: case, spacing and quote marks aside. */
const spoken = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201a\u201b]/g, "'")
    .replace(/[\u201c-\u201f\u00ab\u00bb]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Why an edit isn't the writer's to have asked for; null when it is. */
function unasked(session: AgentSession, request: string): string | null {
  const said = spoken(session.runs.at(-1)?.message ?? "");
  const quote = spoken(request).replace(/^["']+|["']+$/g, "");
  return /[\p{L}\p{N}]/u.test(quote) && said.includes(quote)
    ? null
    : "request must be words copied from the writer's latest message that ask for the text to change. If nothing there does, leave the prose alone and answer instead.";
}

/** Blocks the edit names that aren't as the session was shown them. */
function staleBlocks(
  edits: BlockEdits,
  seen: ShownProse,
  now: ShownProse,
): string[] {
  const before = new Map(seen);
  const after = new Map(now);
  const stale = new Set<string>();
  const named = [
    ...edits.replace.map(({ block }) => block),
    ...edits.delete,
    ...edits.insert.flatMap(({ after }) => after ?? []),
  ];
  for (const id of named)
    if (!before.get(id) || before.get(id) !== after.get(id)) stale.add(id);
  // Between which two blocks an insert goes is part of what was read.
  const next = (list: ShownProse, id: string | null) =>
    list[id === null ? 0 : list.findIndex(([at]) => at === id) + 1]?.[0];
  for (const { after: id } of edits.insert) {
    const following = next(now, id);
    if (
      following !== next(seen, id) ||
      (following !== undefined && !before.get(following))
    )
      stale.add(following ?? id ?? "the start");
  }
  return [...stale];
}

interface Refusal {
  readonly kind: "refusal";
  readonly run: StoryToolRun;
}

function edit(
  { storage, host, session, call, now, log }: ProseCall,
  { of: asked, request, ...edits }: Infer<typeof EDIT>,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const tool = call.function.name;
  const refuse = (code: string, message: string): Refusal => ({
    kind: "refusal",
    run: refused(tool, code, message),
  });
  const why = unasked(session, request);
  if (why !== null) return okAsync(refused(tool, "not_asked", why));
  if (edits.replace.length + edits.insert.length + edits.delete.length === 0)
    return okAsync(refused(tool, "nothing", "There is nothing in the edit."));

  type Done = {
    readonly value: StoryToolRun;
    readonly written: OutsideWritten;
  };
  const work = (documentId: string, of: string) => {
    // A commit whose answer was lost is tried again, on its own result.
    let tried: { readonly content: string; readonly done: Done } | undefined;
    const attempt = async (current: StorageAdapter): Promise<Done> => {
      const story = take(await loadStoryInQueue(current));
      const place = placeOf(story, asked);
      if (place.isErr()) throw new Stop(refuse("no_prose", place.error));
      // Its document changed hands since it was held.
      if (place.value.documentId !== documentId)
        throw new Stop(refuse("changed", stale(of, [])));
      const stored = take(await loadDocument(current, documentId));
      const valid = stored && validateDocument(stored.content);
      if (!stored || !valid || valid.isErr())
        throw new Stop(refuse("no_prose", missing(of)));
      if (tried && JSON.stringify(stored.content) === tried.content)
        return tried.done;
      const before = valid.value;
      const seen = session.shownProse?.[documentId];
      if (seen === undefined)
        throw new Stop(
          refuse("not_read", `Read ${of} with readProse before editing it.`),
        );
      const shown = await shownOf(before);
      const changed = staleBlocks(edits, seen, shown);
      if (changed.length > 0)
        throw new Stop(refuse("changed", stale(of, changed)));

      const beatsRecord = take(
        await orNull(current.annotations.load(beatsAnnotationId(documentId))),
      );
      const branchesRecord = take(
        await orNull(
          current.annotations.load(branchesAnnotationId(documentId)),
        ),
      );
      // A record this version can't read is left exactly as it is.
      const beats = beatsRecord && parseBeatsRecord(beatsRecord).unwrapOr(null);
      const branches =
        branchesRecord && parseBranchesRecord(branchesRecord).unwrapOr(null);

      const at = now();
      const made = editBlocks(
        before,
        edits,
        await blockIds(
          [session.id, call.id, documentId],
          before,
          branches ? branchBlockIds(branches) : [],
        ),
      );
      if (made.isErr()) throw new Stop(refuse("refused", made.error));
      const result = made.value;
      const touched = new Set([
        ...result.changed.keys(),
        ...result.inserted.map(({ id }) => id),
      ]);
      const prose = {
        documentId,
        shown: await shownAfter(result, seen, touched),
      };
      const answered = (closed: number): StoryToolRun => ({
        prose,
        result: answer(tool, of, documentId, edits, result, touched, closed),
        changes: [],
      });
      if (touched.size === 0 && result.removed.size === 0)
        return { value: answered(0), written: NOTHING };

      const edited = { before, after: result.document, ...result };
      const nextBeats = beats && editBeats(beats, edited);
      const document = { ...stored, content: result.document, updatedAt: at };
      const followed =
        branches &&
        editBranches(branches, (nextBeats ?? beats)?.anchors ?? {}, edited, at);
      // A passage none of whose text is left has no place to put a version, so
      // it closes, as when older text is put back. An undo brings it back.
      const lost = branches
        ? passagesLost(
            { branches: branchesRecord, document: stored },
            {
              branches: serializeBranchesRecord(
                documentId,
                followed ?? branches,
                at,
              ),
              document,
            },
          )
        : new Set<string>();
      const nextBranches =
        branches && lost.size > 0
          ? {
              ...(followed ?? branches),
              branches: (followed ?? branches).branches.filter(
                ({ id }) => !lost.has(id),
              ),
            }
          : followed;
      const run = answered(lost.size);
      const annotations: AnnotationRecord[] = [
        ...(nextBeats ? [serializeBeatsRecord(documentId, nextBeats, at)] : []),
        ...(nextBranches
          ? [serializeBranchesRecord(documentId, nextBranches, at)]
          : []),
      ];
      const done: Done = {
        value: run,
        written: {
          documents: [document],
          annotations,
          removedAnnotations: [],
          closed: [],
        },
      };
      tried = { content: JSON.stringify(document.content), done };
      take(
        await current.batch([
          { kind: "saveDocument", record: document },
          ...annotations.map(
            (record): BatchWrite => ({ kind: "saveAnnotation", record }),
          ),
          ...log(run).map(
            (record): BatchWrite => ({ kind: "saveAgentRecord", record }),
          ),
        ]),
      );
      return done;
    };
    return (current: StorageAdapter) =>
      new ResultAsync(
        attempt(current).then(
          (value) => ok(value),
          (cause: unknown) => {
            if (cause instanceof Stop)
              return err(cause.reason as Refusal | StoryStoreError);
            throw cause;
          },
        ),
      );
  };

  return loadStory(storage)
    .mapErr((error): Refusal | StoryStoreError | OutsideError => error)
    .andThen((story) => {
      const place = placeOf(story, asked);
      if (place.isErr()) return errAsync(refuse("no_prose", place.error));
      const { of, documentId } = place.value;
      const attempt = work(documentId, of);
      return host.write({
        documents: new Set([documentId]),
        write: () => inStoryQueue(storage, attempt),
      });
    })
    .orElse((error) => {
      switch (error.kind) {
        case "refusal":
          return okAsync(error.run);
        case "blocked":
          return okAsync(refused(tool, "busy", error.message));
        case "held_open":
          return okAsync(
            refused(
              tool,
              "busy",
              `The text can't be edited now, so nothing was: ${HELD[error.refusal.kind]}.`,
            ),
          );
        default:
          return errAsync(error);
      }
    });
}

const HELD = {
  generating: "other text is being written into it",
  read_only: "it is open for reading only",
  unsaved: "what the writer typed there isn't saved yet",
  closed: "it was being closed; try again",
} as const;

const NOTHING: OutsideWritten = {
  documents: [],
  annotations: [],
  removedAnnotations: [],
  closed: [],
};

const stale = (of: string, blocks: readonly string[]) =>
  `${of} changed since you read it${blocks.length === 0 ? "" : ` (${blocks.join(", ")})`}, so nothing was edited. Read it again with readProse, see whether the change is still wanted, and retry.`;

/** Ends an attempt with the error it carries. */
class Stop extends Error {
  constructor(readonly reason: Refusal | StoryStoreError) {
    super(reason.kind);
  }
}
const take = <T>(result: Result<T, StoryStoreError>): T => {
  if (result.isErr()) throw new Stop(result.error);
  return result.value;
};

/**
 * IDs for new blocks. The same call on the same text gives the same ones, so a
 * recorded session replays, and none is one the document or an alternative
 * already has.
 */
async function blockIds(
  call: readonly string[],
  document: ContentDocument,
  others: readonly string[],
): Promise<() => string> {
  const base = (await hashRecord(call)).slice(0, 12);
  const taken = new Set(others);
  for (const block of document) {
    taken.add(block.id);
    if (block.type === "ai_segment")
      for (const { id } of block.children) taken.add(id);
  }
  let n = 0;
  return () => {
    let id: string;
    do id = `a${base}${(n++).toString(36)}`;
    while (taken.has(id));
    return id;
  };
}

/**
 * What the session has been shown once an edit is made: the blocks it wrote as
 * they are now, and every other as it was when it was read. One the writer
 * added or changed meanwhile still has to be read.
 */
async function shownAfter(
  { document }: EditedDocument,
  seen: ShownProse,
  touched: ReadonlySet<string>,
): Promise<ShownProse> {
  const before = new Map(seen);
  return (await shownOf(document)).map(([id, hash]) => [
    id,
    touched.has(id) ? hash : (before.get(id) ?? null),
  ]);
}

function answer(
  tool: string,
  of: string,
  documentId: string,
  edits: BlockEdits,
  { document, inserted }: EditedDocument,
  touched: ReadonlySet<string>,
  /** Passages whose other versions left the page with their text. */
  closed: number,
): StoryToolResult {
  const count = (n: number, did: string) => (n === 0 ? [] : [`${n} ${did}`]);
  const did = [
    ...count(edits.replace.length, "replaced"),
    ...count(inserted.length, "inserted"),
    ...count(edits.delete.length, "deleted"),
  ].join(", ");
  const deleted = new Set(edits.delete);
  const written = new Set([...touched].filter((id) => !deleted.has(id)));
  return {
    ok: true,
    tool,
    kind: "prose",
    of,
    lines: [
      touched.size === 0 && deleted.size === 0
        ? `${of} already says that.`
        : `Edited ${of}: ${did}. The blocks you wrote are now:`,
      ...linesOf(document, written),
      ...(closed === 0
        ? []
        : [
            `The writer kept other versions of ${closed === 1 ? "a passage" : `${closed} passages`} you deleted. They left the page with it. Tell the writer that Undo brings them back.`,
          ]),
    ],
    documentId,
    blocks: addressableBlocks(document)
      .filter(({ block }) => written.has(block.id))
      .map(({ block, text, cuts }) => ({
        id: block.id,
        text: withoutRanges(text, cuts).slice(0, 80),
      })),
  };
}
