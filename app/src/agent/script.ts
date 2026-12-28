/**
 * The co-author's `run`: a script the model writes, which calls the other
 * tools as functions (docs/rebuild/story-agent.md, "Scripts").
 *
 * The script never has the world. Each call it makes is run here, by the tool
 * itself, on a copy of the world in memory. When the script ends, the
 * commands and the texts its calls made on the copy are saved to the world as
 * one edit, with the session's log of it. A script that fails saves nothing.
 *
 * The world can change while a script runs, since the writer goes on writing.
 * Then nothing is merged: the script runs again on the world as it is.
 */

import {
  err,
  errAsync,
  ok,
  okAsync,
  type Result,
  ResultAsync,
} from "neverthrow";
import { canonicalize } from "../content/canonicalize";
import { validateDocument } from "../content/schema";
import type { JsonValue } from "../llm/types";
import { canonicalJson } from "../storage/canonical";
import { createMemoryStorage } from "../storage/memory";
import type {
  AnnotationRecord,
  BatchWrite,
  StorageAdapter,
  StorageError,
  StoredDocument,
} from "../storage/types";
import type { StoryCommand } from "../story/commands";
import { parseRef } from "../story/refs";
import {
  executeStoryPlan,
  loadStory,
  type StoryExecuted,
  type StoryStoreError,
  withRemovals,
} from "../story/store";
import type { Ref, Story } from "../story/story";
import type {
  ProseResult,
  ShownProse,
  StoryToolRun,
  WriteResult,
} from "../story/tools";
import { onePlan, removedBy, type StoryPlan } from "../story/write";
import {
  type LiveCall,
  type ProseHost,
  refused,
  STORED_PROSE,
} from "./prose-tools";
import type { ScriptAnswer, ScriptEnd } from "./script-host";
import { editAnswer, mistakeLines } from "./story-edit";

/** What a script can call: the other tools, by their names. */
export const SCRIPT_CALLS = [
  "search",
  "read",
  "write",
  "editProse",
  "remove",
  "check",
] as const;

/** How often a script starts over when the world changed under it. */
const TRIES = 3;

/** At most this much of what a script returned and printed goes back. */
const RETURNED = 30_000;

type Dispatch = (input: LiveCall) => ResultAsync<StoryToolRun, StoryStoreError>;

// ------------------------------------------------------------------ The copy

interface Copy {
  readonly storage: StorageAdapter;
  readonly story: Story;
  readonly documents: ReadonlyMap<string, StoredDocument>;
  readonly annotations: readonly AnnotationRecord[];
}

/** The world as it is, typing not saved yet included, in memory. */
function copyWorld(
  storage: StorageAdapter,
  host: ProseHost,
): ResultAsync<Copy, StoryStoreError> {
  const copy = createMemoryStorage();
  return ResultAsync.combine([
    storage.storyRecords.list(),
    storage.documents.list(),
    storage.annotations.list(),
  ] as const).andThen(([records, stored, annotations]) => {
    const documents = stored.map((document): StoredDocument => {
      const open = host.live(document.id);
      if (open === undefined) return document;
      return validateDocument(canonicalize(open)).match(
        (content) => ({ ...document, content }),
        () => document,
      );
    });
    return copy
      .batch([
        ...records.map(
          (record): BatchWrite => ({ kind: "saveStoryRecord", record }),
        ),
        ...documents.map(
          (record): BatchWrite => ({ kind: "saveDocument", record }),
        ),
        ...annotations.map(
          (record): BatchWrite => ({ kind: "saveAnnotation", record }),
        ),
      ])
      .andThen(() => loadStory(copy))
      .map((story) => ({
        storage: copy,
        story,
        documents: new Map(documents.map((each) => [each.id, each])),
        annotations,
      }));
  });
}

const says = (value: unknown) =>
  canonicalJson(JSON.parse(JSON.stringify(value)));

// ----------------------------------------------------------------- The calls

/** What the script's calls did to its copy. */
interface Done {
  readonly commands: StoryCommand[];
  readonly plans: StoryPlan[];
  /** The last answer for each document written in. */
  readonly prose: Map<string, ProseResult>;
  /** Every block written, for the texts the session is now shown. */
  readonly written: Map<string, Set<string>>;
  readonly shown: Map<string, ShownProse>;
  /** Records whose first text it wrote. */
  readonly started: Ref[];
  /** The documents of those that `write` gave their first text. */
  readonly texts: Set<string>;
  /** The copy itself failed, which no script can put right. */
  broken: StoryStoreError | null;
}

const newDone = (): Done => ({
  commands: [],
  plans: [],
  prose: new Map(),
  written: new Map(),
  shown: new Map(),
  started: [],
  texts: new Set(),
  broken: null,
});

/** What a call gives the script. */
function answerOf({ result }: StoryToolRun): ScriptAnswer {
  if (!result.ok) {
    const { error } = result;
    return {
      ok: false,
      message: `${result.tool}: ${
        error.kind === "invalid_arguments"
          ? mistakeLines(error.issues).join("\n")
          : error.message
      }`,
    };
  }
  switch (result.kind) {
    case "query":
      return {
        ok: true,
        value: result.tool === "check" ? result.lines : result.data,
      };
    case "write": {
      const { created, changed, removed } = result;
      return { ok: true, value: { created, changed, removed } };
    }
    case "prose":
      return { ok: true, value: { blocks: result.blocks } };
    default:
      return { ok: true, value: result.lines };
  }
}

/** Answers a script's calls on its copy, and keeps what they did. */
function answering(
  { session, call, doing, rules, signal }: LiveCall,
  { storage, documents }: Copy,
  at: number,
  dispatch: Dispatch,
  done: Done,
) {
  const seen = { ...session, shownProse: { ...session.shownProse } };
  let made = 0;
  return async (name: string, args: JsonValue): Promise<ScriptAnswer> => {
    const own: LiveCall["call"] = {
      id: `${call.id}/${made++}`,
      type: "function",
      function: { name, arguments: JSON.stringify(args) },
    };
    doing?.(own);
    const ran = await dispatch({
      storage,
      host: STORED_PROSE,
      session: seen,
      call: own,
      now: () => at,
      log: () => [],
      ...(rules ? { rules } : {}),
      ...(signal ? { signal } : {}),
      script: {
        planned(commands, plan) {
          done.commands.push(...commands);
          if (!plan) return;
          done.plans.push(plan);
          for (const { ref, documentId } of plan.texts) {
            done.started.push(ref);
            done.texts.add(documentId);
          }
        },
      },
    });
    if (ran.isErr()) {
      done.broken = ran.error;
      return { ok: false, message: "The world can't be read." };
    }
    const { result, prose = [] } = ran.value;
    for (const { documentId, shown } of prose)
      seen.shownProse[documentId] = shown;
    if (result.ok && result.kind === "prose") {
      const { documentId, of, blocks } = result;
      if (!documents.has(documentId) && !done.prose.has(documentId)) {
        const target = parseRef(of);
        if (target.isOk()) done.started.push(target.value);
      }
      done.prose.set(documentId, result);
      done.written.set(
        documentId,
        new Set([
          ...(done.written.get(documentId) ?? []),
          ...blocks.map(({ id }) => id),
        ]),
      );
      done.shown.set(documentId, seen.shownProse[documentId] ?? []);
    }
    return answerOf(ran.value);
  };
}

// ---------------------------------------------------------------- The answer

/** What the script gave back, as the model reads it. */
function saidLines(end: ScriptEnd): string[] {
  const returned =
    end.kind === "failed" || end.value === null
      ? []
      : typeof end.value === "string"
        ? [end.value]
        : Array.isArray(end.value) &&
            end.value.length > 0 &&
            end.value.every((each) => typeof each === "string")
          ? end.value
          : [JSON.stringify(end.value)];
  const all = [...end.printed, ...returned].join("\n");
  return all === ""
    ? []
    : all.length <= RETURNED
      ? [all]
      : [
          `${all.slice(0, RETURNED)}…`,
          `(${all.length - RETURNED} more characters were cut off. Return only what you need.)`,
        ];
}

/** A result for the texts written in, each once, with its blocks as they are. */
function proseResults(
  tool: string,
  done: Done,
  after: ReadonlyMap<string, readonly { id: string; text: string }[]>,
): ProseResult[] {
  return [...done.prose].map(([documentId, { of }]) => {
    const written = done.written.get(documentId);
    const blocks = (after.get(documentId) ?? []).filter(({ id }) =>
      written?.has(id),
    );
    return {
      ok: true,
      tool,
      kind: "prose",
      of,
      documentId,
      lines: [
        `Wrote in the text of ${of}:`,
        ...blocks.map(({ id, text }) => `[${id}] ${text}`),
      ],
      blocks: blocks.map(({ id, text }) => ({ id, text: text.slice(0, 80) })),
    };
  });
}

// --------------------------------------------------------------- The running

/** The world isn't what the script ran on any more. */
type Moved = { readonly kind: "moved" };
const MOVED: Moved = { kind: "moved" };

export function runScript(
  input: LiveCall,
  code: string,
  dispatch: Dispatch,
  /** The blocks of a document, as `read` gives them. */
  blocksOf: (document: StoredDocument) => { id: string; text: string }[],
): ResultAsync<StoryToolRun, StoryStoreError> {
  const { scripts, storage, host, signal, call, now } = input;
  const tool = call.function.name;
  if (scripts === undefined) throw new Error("There is nowhere to run scripts");
  const stopped = () =>
    refused(tool, "cancelled", "The writer stopped it. Nothing was saved.");

  const attempt = async (
    left: number,
  ): Promise<Result<StoryToolRun, StoryStoreError>> => {
    const copied = await copyWorld(storage, host);
    if (copied.isErr()) return err(copied.error);
    const copy = copied.value;
    const at = now();
    const done = newDone();
    const end = await scripts.run({
      code,
      names: SCRIPT_CALLS,
      call: answering(input, copy, at, dispatch, done),
      signal,
    });
    if (done.broken) return err(done.broken);
    if (signal?.aborted) return ok(stopped());
    if (end.kind === "failed")
      return ok(
        refused(
          tool,
          "script_failed",
          [
            `The script failed, so nothing was saved. ${end.message}`,
            ...(end.printed.length === 0
              ? []
              : ["It had printed:", ...saidLines(end)]),
          ].join("\n"),
        ),
      );
    const saved = await save(input, copy, at, done, end, blocksOf);
    if (saved.isOk()) return ok(saved.value);
    const { error } = saved;
    switch (error.kind) {
      case "moved":
        return left > 1
          ? attempt(left - 1)
          : ok(
              refused(
                tool,
                "changed",
                "Nothing was saved: the writer kept changing the world while the script ran. Try again, with less in one script.",
              ),
            );
      case "blocked":
      case "held":
        return ok(refused(tool, "busy", `Nothing was saved. ${error.message}`));
      case "invalid_command":
        return ok(
          refused(tool, error.kind, `Nothing was saved. ${error.message}`),
        );
      default:
        return err(error);
    }
  };
  return new ResultAsync(attempt(TRIES));
}

type Unsaved =
  | Moved
  | StoryStoreError
  | { readonly kind: "blocked" | "held"; readonly message: string };

/** Saves what a script did to its copy, if the world is still what it copied. */
function save(
  { storage, host, call, session, log }: LiveCall,
  copy: Copy,
  at: number,
  done: Done,
  end: ScriptEnd,
  blocksOf: (document: StoredDocument) => { id: string; text: string }[],
): ResultAsync<StoryToolRun, Unsaved> {
  const tool = call.function.name;
  const plan = onePlan(done.plans);
  const said = saidLines(end);
  const ids = [...new Set([...done.prose.keys(), ...done.texts])];

  const answered = (
    prose: ProseResult[],
    write: StoryToolRun | null,
  ): StoryToolRun => {
    const result = write?.result;
    const written: WriteResult | null =
      result?.ok && result.kind === "write" ? result : null;
    return {
      prose: [...done.prose.keys()].map((documentId) => ({
        documentId,
        shown: shownNow(
          done.shown.get(documentId) ?? [],
          session.shownProse?.[documentId] ?? [],
          done.written.get(documentId) ?? new Set(),
        ),
      })),
      result: {
        ok: true,
        tool,
        kind: "run",
        lines: [
          ...(said.length === 0 && written === null && prose.length === 0
            ? ["The script ended. It returned nothing and changed nothing."]
            : said),
          ...(written === null && prose.length === 0
            ? []
            : [...(said.length === 0 ? [] : [""]), "Saved, as one edit:"]),
          ...(written?.lines ?? []),
          ...prose.flatMap(({ lines }) => lines),
        ],
        write: written,
        prose,
      },
      changes: [],
    };
  };
  if (done.commands.length === 0 && ids.length === 0)
    return okAsync(answered([], null));

  // Asked again once older beats are moved into the story, which is no change.
  let unmoved = false;
  const work = async (): Promise<Result<StoryToolRun, Unsaved>> => {
    const texts = await textsAfter(copy, ids);
    if (texts.isErr()) return err(texts.error);
    const { documents, annotations } = texts.value;
    const prose = proseResults(
      tool,
      done,
      new Map(documents.map((each) => [each.id, blocksOf(each)])),
    );
    let run: StoryToolRun | undefined;
    const write = () =>
      stillThere(storage, copy, ids).andThen(() =>
        executeStoryPlan<Moved>(storage, {
          removals: [],
          now: at,
          plan: (story) => {
            unmoved ||= says(story) === says(copy.story);
            return unmoved ? ok(done.commands) : err(MOVED);
          },
          alongside: () => [
            ...documents.map(
              (record): BatchWrite => ({ kind: "saveDocument", record }),
            ),
            ...annotations.map(
              (record): BatchWrite => ({ kind: "saveAnnotation", record }),
            ),
          ],
          log: (executed: StoryExecuted) =>
            (done.plans.length === 0
              ? okAsync<StoryToolRun | null, StoryStoreError>(null)
              : editAnswer(copy.storage, tool, plan, executed)
            ).map((answer) => {
              run = { ...answered(prose, answer), changes: executed.changes };
              return log(run, executed.story);
            }),
        }).map(() => {
          if (run === undefined) throw new Error("A script saved unanswered.");
          return {
            value: run,
            written: {
              documents,
              annotations,
              removedAnnotations: [],
              closed: [],
            },
          };
        }),
      );
    const removed = new Set(plan.removed);
    const removals = done.commands.filter((command) => {
      const ref = removedBy(command);
      return ref !== undefined && removed.delete(ref);
    });
    return withRemovals<StoryToolRun, Moved | Held>(storage, removals, () =>
      ids.length === 0
        ? write().map(({ value }) => value)
        : host
            .write<StoryToolRun, Moved | StoryStoreError>(
              { documents: new Set(ids), write },
              done.started,
            )
            .mapErr((error): Moved | Held | StoryStoreError =>
              error.kind === "held_open"
                ? {
                    kind: "held",
                    message:
                      "A text it wrote in is open and can't be changed now. Try again in a moment.",
                  }
                : error.kind === "blocked"
                  ? { kind: "blocked", message: error.message }
                  : error,
            ),
    );
  };
  return new ResultAsync(work());
}
type Held = { readonly kind: "blocked" | "held"; readonly message: string };

/** The texts the script wrote, and the notes on them that moved with them. */
function textsAfter(
  copy: Copy,
  ids: readonly string[],
): ResultAsync<
  { documents: StoredDocument[]; annotations: AnnotationRecord[] },
  StorageError
> {
  const before = new Map(copy.annotations.map((each) => [each.id, says(each)]));
  return ResultAsync.combine([
    ResultAsync.combine(ids.map((id) => copy.storage.documents.load(id))),
    ResultAsync.combine(
      ids.map((id) => copy.storage.annotations.listForDocument(id)),
    ),
  ] as const).map(([documents, annotations]) => ({
    documents,
    annotations: annotations
      .flat()
      .filter((each) => before.get(each.id) !== says(each)),
  }));
}

/** Whether the texts it wrote in still are what it was given. */
function stillThere(
  storage: StorageAdapter,
  { documents, annotations }: Copy,
  ids: readonly string[],
): ResultAsync<null, Moved | StorageError> {
  return ResultAsync.combine(
    ids.map((id) =>
      storage.documents
        .load(id)
        .map((document): string | null => says(document.content))
        .orElse((error) =>
          error.kind === "not_found" ? okAsync(null) : errAsync(error),
        )
        .andThen((content) =>
          storage.annotations
            .listForDocument(id)
            .map((notes) => says([content, notes])),
        )
        .map((now) => {
          const was = documents.get(id);
          return (
            now ===
            says([
              was === undefined ? null : says(was.content),
              annotations.filter(({ documentId }) => documentId === id),
            ])
          );
        }),
    ),
  ).andThen((same) => (same.every(Boolean) ? okAsync(null) : errAsync(MOVED)));
}

/**
 * What the model has been shown of a text: the blocks it wrote, which the
 * answer gives, and what it had read before. What only its script read, it
 * has to read before editing it.
 */
function shownNow(
  now: ShownProse,
  before: ShownProse,
  written: ReadonlySet<string>,
): ShownProse {
  const seen = new Map(before);
  return now.map(([id, hash]) => [
    id,
    written.has(id) ? hash : (seen.get(id) ?? null),
  ]);
}
