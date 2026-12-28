/**
 * How a live session reads and edits prose (docs/rebuild/story-agent.md,
 * "Editing prose"): `read` gives a scene's or an article's text with its
 * record, as blocks with IDs, and `editProse` replaces, inserts and deletes
 * blocks by those IDs, or starts a text where there is none.
 * `./co-author-tools.ts` offers both.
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
import { inlinesText } from "../content/inlines";
import { addressableBlocks, withoutRanges } from "../content/projections";
import { type ContentDocument, validateDocument } from "../content/schema";
import type { ToolCall } from "../llm/types";
import { hashRecord } from "../storage/canonical";
import type {
  AnnotationRecord,
  BatchWrite,
  StorageAdapter,
  StorageError,
  StoredAgentRecord,
  StoredDocument,
} from "../storage/types";
import { articleNotes, linkText, notesDocument } from "../story/article-text";
import { isArticleRef, type StoryCommand } from "../story/commands";
import { formatRef, parseRef } from "../story/refs";
import type { WorldRulesService } from "../story/rules";
import { hasScratchpadPurpose, isScratchpadId } from "../story/scratchpad-id";
import {
  articleDocument,
  executeStoryPlan,
  freeArticleDocumentId,
  inStoryQueue,
  loadStory,
  loadStoryInQueue,
  type StoryStoreError,
} from "../story/store";
import { type Ref, refExists, resolveRef, type Story } from "../story/story";
import {
  array,
  convert,
  type Infer,
  nullable,
  object,
  string,
} from "../story/tool-schema";
import type { ShownProse, StoryToolResult, StoryToolRun } from "../story/tools";
import { refLabel } from "../story/touches";
import { activeStory } from "../story/trash";
import type { StoryPlan } from "../story/write";
import { passagesLost } from "../undo/passages";
import type {
  OutsideError,
  OutsideRequest,
  OutsideWritten,
} from "../workspace/workspace";
import type { AgentSession } from "./records";
import type { ScriptHost } from "./script-host";
import type { SimulationModel } from "./simulate";

/** Where prose is while the agent works: the open editors, or only storage. */
export interface ProseHost {
  /** What an open editor holds now; undefined when none has the document. */
  live(documentId: string): unknown;
  /**
   * Writes under the open editors (`Workspace.writeOutside`). `starting` are
   * the records whose first text it is, which the writer may be typing now.
   */
  write<T, E>(
    request: OutsideRequest<T, E>,
    starting?: readonly Ref[],
  ): ResultAsync<T, E | OutsideError>;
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

export const EDIT_PROSE = object(
  {
    ref: convert(
      string("The scene, actor, object or entity whose text it is"),
      parseRef,
    ),
    request: string(
      "The words of the writer's latest message that ask for this change to the text, copied exactly",
    ),
  },
  {
    replace: array(
      object({
        block: string("A paragraph's ID, from read"),
        text: string(
          "Its whole new text, without the ID or the marker before it. Words that stay the same keep their formatting and links",
        ),
      }),
    ),
    insert: array(
      object({
        after: nullable(
          string(
            "The ID it goes after; null for the start, and for a text that has nothing yet",
          ),
        ),
        text: string("New paragraphs, one per line"),
      }),
    ),
    delete: array(string("A paragraph's ID")),
  },
);

// ------------------------------------------------------------------ Running

export interface LiveCall {
  /** Storage that records what it writes as the session's run. */
  readonly storage: StorageAdapter;
  readonly host: ProseHost;
  readonly session: AgentSession;
  readonly call: ToolCall;
  readonly now: () => number;
  /** The session and step with the answer in them, to save with the edit. */
  readonly log: (
    run: StoryToolRun,
    after?: Story,
  ) => readonly StoredAgentRecord[];
  /** Runs what the model wrote for `run`. Without it `run` isn't offered. */
  readonly scripts?: ScriptHost;
  /**
   * Runs the world's rules for `check`, in the browser's sandbox. It is apart
   * from `scripts`, which outside a browser may be a place that keeps nothing
   * in. Without it `check` says which rules it left out.
   */
  readonly rules?: WorldRulesService;
  /**
   * The session's own model, for `simulate` to play characters with. Without
   * it `simulate` is refused.
   */
  readonly model?: SimulationModel;
  /** Aborted when the writer stops the run. */
  readonly signal?: AbortSignal;
  /** Told of each call a script makes, as it begins. */
  readonly doing?: (call: ToolCall) => void;
  /**
   * Set when a script makes the call (`./script.ts`), on its own copy of the
   * world. It is told the commands an edit made there.
   */
  readonly script?: {
    planned(commands: readonly StoryCommand[], plan?: StoryPlan): void;
  };
}

export const refused = (
  tool: string,
  code: string,
  message: string,
): StoryToolRun => ({
  result: { ok: false, tool, error: { kind: "refused", code, message } },
  changes: [],
});

interface Place {
  readonly target: Ref;
  readonly of: string;
  /** Null when nobody has started the text. */
  readonly documentId: string | null;
  /** The notes a first text starts from; "" when there are none. */
  readonly notes: string;
}

/** The document a ref's prose is in, or why it can have none. */
function placeOf(whole: Story, asked: Ref): Result<Place, string> {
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
  return isScratchpadId(documentId)
    ? err(missing(of))
    : ok({
        target,
        of,
        documentId: documentId ?? null,
        notes: isArticleRef(target) ? articleNotes(story, target) : "",
      });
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

/** A document's paragraphs as `read` gives them to a script. */
export const blocksOf = (document: ContentDocument) =>
  addressableBlocks(document).map(({ block, text, cuts }) => ({
    id: block.id,
    text: withoutRanges(text, cuts),
  }));

/** A record's prose as the model is given it. */
export interface ProseRead {
  readonly documentId: string;
  /** One for each paragraph, with its ID. */
  readonly lines: readonly string[];
  readonly blocks: readonly { id: string; text: string }[];
  readonly shown: ShownProse;
}

/**
 * The prose of a record as it is now, typing not saved yet included; or why
 * there is none to give, for a record that could have some.
 */
export function readProse(
  { storage, host }: Pick<LiveCall, "storage" | "host">,
  story: Story,
  asked: Ref,
): ResultAsync<ProseRead | string, StorageError> {
  const place = placeOf(story, asked);
  if (place.isErr()) return okAsync(place.error);
  const { of, documentId } = place.value;
  if (documentId === null)
    return okAsync(
      `${of} has none yet.${place.value.notes === "" ? "" : " Its notes stand in for it."}`,
    );
  return loadDocument(storage, documentId).andThen((stored) => {
    if (stored === null) return okAsync(missing(of));
    const open = host.live(documentId);
    const document = validateDocument(
      open === undefined ? stored.content : canonicalize(open),
    );
    if (document.isErr()) return okAsync(missing(of));
    return ResultAsync.fromSafePromise(shownOf(document.value)).map(
      (shown): ProseRead => ({
        documentId,
        lines: linesOf(document.value),
        blocks: blocksOf(document.value),
        shown,
      }),
    );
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
  const run = session.runs.at(-1);
  // What the writer sent while the turn ran is part of what they asked.
  const said = spoken(
    [run, ...(run?.joined ?? [])].map((each) => each?.message).join("\n"),
  );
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

/**
 * A text opened but never written holds one empty paragraph for the caret.
 * What is put in such a text takes its place, and the beat it was on.
 */
function withoutBlank(
  document: ContentDocument,
  edits: BlockEdits,
): BlockEdits {
  const blank = document.every(
    (block) => block.type === "p" && inlinesText(block.children).trim() === "",
  );
  if (!blank || edits.insert.length === 0) return edits;
  const named = new Set([
    ...edits.replace.map(({ block }) => block),
    ...edits.delete,
  ]);
  return {
    ...edits,
    insert: edits.insert.map(({ after, text }) => ({
      after: after ?? document[0]?.id ?? null,
      text,
    })),
    delete: [
      ...edits.delete,
      ...document.map(({ id }) => id).filter((id) => !named.has(id)),
    ],
  };
}

interface Refusal {
  readonly kind: "refusal";
  readonly run: StoryToolRun;
}

/** Runs an `editProse` call. What the model can put right is a refusal. */
export function editProse(
  { storage, host, session, call, now, log, script }: LiveCall,
  {
    ref: asked,
    request,
    replace = [],
    insert = [],
    delete: removed = [],
  }: Infer<typeof EDIT_PROSE>,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const tool = call.function.name;
  const edits: BlockEdits = { replace, insert, delete: removed };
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
        throw new Stop(refuse("not_read", `Read ${of} before editing it.`));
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
        withoutBlank(before, edits),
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
      const prose = [
        { documentId, shown: await shownAfter(result, seen, touched) },
      ];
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

  /**
   * The first text of a record: its document and the link to it, in one. An
   * article's notes stay in it, after what is written.
   */
  const start = ({
    target,
    of,
    notes,
  }: Place): ResultAsync<
    StoryToolRun,
    Refusal | StoryStoreError | OutsideError
  > => {
    if (
      edits.replace.length + edits.delete.length > 0 ||
      edits.insert.some(({ after }) => after !== null)
    )
      return errAsync(
        refuse(
          "no_prose",
          `${of} has no prose yet, so there are no blocks to name. To start it, give the text as one insert whose after is null.${notes === "" ? "" : " To change its notes, use write."}`,
        ),
      );
    type Made = {
      documentId: string;
      made: EditedDocument;
      touched: ReadonlySet<string>;
      shown: ShownProse;
    };
    const make = async (): Promise<Result<Made, Refusal | StorageError>> => {
      // The same call makes the same document, so a recorded session replays.
      const base = [session.id, session.runs.length, call.id, of].join("/");
      const id =
        notes.trim() !== "" && isArticleRef(target)
          ? await freeArticleDocumentId(storage, target)
          : ok(`a${(await hashRecord(base)).slice(0, 20)}`);
      if (id.isErr()) return err(id.error);
      const documentId = id.value;
      const before = notesDocument(documentId, notes);
      const made = editBlocks(
        before,
        edits,
        // The document's name says who started it, unless it is the article's.
        await blockIds([before.length > 0 ? base : documentId], before, []),
      );
      if (made.isErr()) return err(refuse("refused", made.error));
      const touched = new Set(made.value.inserted.map(({ id }) => id));
      const shown = await shownAfter(made.value, [], touched);
      return ok({ documentId, made: made.value, touched, shown });
    };
    return new ResultAsync(make()).andThen(
      ({ documentId, made, touched, shown }) => {
        const at = now();
        const link: StoryCommand[] = isArticleRef(target)
          ? linkText(target, documentId, notes)
          : [{ type: "setSceneDocument", id: target.id, documentId }];
        const documentIn = (story: Story): StoredDocument => ({
          id: documentId,
          title: refLabel(story, target),
          content: made.document,
          updatedAt: at,
        });
        const run = (changes: StoryToolRun["changes"]): StoryToolRun => ({
          prose: [{ documentId, shown }],
          result: answer(tool, of, documentId, edits, made, touched, 0, {
            notes: notes.trim() !== "",
          }),
          changes,
        });
        return host.write<StoryToolRun, Refusal | StoryStoreError>(
          {
            documents: new Set([documentId]),
            write: () =>
              executeStoryPlan<Refusal>(storage, {
                removals: [],
                now: at,
                plan: (story) =>
                  placeOf(story, target)
                    .mapErr((message) => refuse("no_prose", message))
                    .andThen((place) =>
                      place.documentId === null && place.notes === notes
                        ? ok(link)
                        : err(refuse("changed", stale(of, []))),
                    ),
                alongside: (story) => [
                  { kind: "saveDocument", record: documentIn(story) },
                ],
                log: ({ changes, story }) => {
                  script?.planned(link);
                  return okAsync(log(run(changes), story));
                },
              }).map(({ changes, before }) => ({
                value: run(changes),
                written: { ...NOTHING, documents: [documentIn(before)] },
              })),
          },
          [target],
        );
      },
    );
  };

  return loadStory(storage)
    .mapErr((error): Refusal | StoryStoreError | OutsideError => error)
    .andThen((story) => {
      const place = placeOf(story, asked);
      if (place.isErr()) return errAsync(refuse("no_prose", place.error));
      const { of, documentId } = place.value;
      if (documentId === null) return start(place.value);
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
        case "held_open":
          return okAsync(busy(tool, error));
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

/** Why nothing was written under an editor the writer has open. */
export const busy = (
  tool: string,
  error: Extract<OutsideError, { kind: "blocked" | "held_open" }>,
): StoryToolRun =>
  refused(
    tool,
    "busy",
    error.kind === "blocked"
      ? error.message
      : `The text can't be edited now, so nothing was: ${HELD[error.refusal.kind]}.`,
  );

export const NOTHING: OutsideWritten = {
  documents: [],
  annotations: [],
  removedAnnotations: [],
  closed: [],
};

const stale = (of: string, blocks: readonly string[]) =>
  `${of} changed since you read it${blocks.length === 0 ? "" : ` (${blocks.join(", ")})`}, so nothing was edited. Read it again, see whether the change is still wanted, and retry.`;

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
  /** Set when this is its first text, and whether its notes are in it now. */
  started?: { readonly notes: boolean },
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
        : `${started ? "Started" : "Edited"} ${of}: ${did}. The blocks you wrote are now:`,
      ...linesOf(document, written),
      ...(started?.notes
        ? ["Its notes are the paragraphs after them now, and no longer notes."]
        : []),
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
