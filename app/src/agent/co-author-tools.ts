/**
 * The six tools a live session has (docs/rebuild/story-agent.md, "The
 * tools"): `search`, `read` and `check` say what the world holds, `write`
 * and `remove` change its records, and `editProse` its text.
 *
 * `write` takes what the records should say. `../story/write.ts` works out
 * the story commands, and they are saved as one edit with the session and the
 * step that asked for it: all of it lands, or none does.
 *
 * What the model is sent back is the lines of the answer as plain text. The
 * whole result stays in the session's log.
 */

import { err, ok, okAsync, type Result, type ResultAsync } from "neverthrow";
import { projectProse } from "../content/projections";
import { parseToolArguments } from "../llm/parse";
import type { JsonObject, JsonValue, ToolDefinition } from "../llm/types";
import type { StorageAdapter, StorageError } from "../storage/types";
import type { StoryCommand } from "../story/commands";
import { editReportLines, editSetReport } from "../story/edit-report";
import { suspectLines } from "../story/queries";
import {
  checkStory,
  isRecord,
  isThere,
  listAll,
  type Readable,
  readableText,
  readLines,
  SEARCH_KINDS,
  type SearchedProse,
  searchLines,
  toldLines,
} from "../story/reading";
import { formatRef, parseRef } from "../story/refs";
import { isScratchpadId } from "../story/scratchpad-id";
import { linkedSources } from "../story/sources";
import {
  executeStoryPlan,
  loadStory,
  type StoryExecuted,
  type StoryStoreError,
} from "../story/store";
import {
  type StoredProse,
  storedProse,
  unreadProse,
} from "../story/stored-prose";
import type { Ref, Story } from "../story/story";
import {
  array,
  convert,
  type Infer,
  type Issue,
  integer,
  object,
  oneOf,
  type Schema,
  string,
} from "../story/tool-schema";
import {
  notRead,
  type StoryToolResult,
  type StoryToolRun,
  storyToolResultContent,
  suspectData,
} from "../story/tools";
import { activeStory } from "../story/trash";
import {
  planRemove,
  planWrite,
  type Removable,
  removeCommand,
  type StoryPlan,
} from "../story/write";
import { idOf, isContainer, WRITE } from "../story/write-schema";
import {
  EDIT_PROSE,
  editProse,
  type LiveCall,
  type ProseRead,
  readProse,
  refused,
} from "./prose-tools";

/** `actor:mara`, `chapter:one`, or `world`. */
const readable: Schema<Readable> = convert(
  string(),
  (text): Result<Readable, string> => {
    if (text === "world") return ok({ kind: "world" });
    const kind = text.slice(0, text.indexOf(":"));
    if (!isContainer(kind)) return parseRef(text);
    const id = idOf(kind).parse(text, "");
    return id.isOk() ? ok({ kind, id: id.value }) : err(`must be ${kind}:id`);
  },
);
const removable: Schema<Removable> = convert(readable, (target) =>
  target.kind === "world" ? err("can't be the world") : ok(target),
);
const record: Schema<Ref> = convert(readable, (target) =>
  isRecord(target) ? ok(target) : err(`must be a record, not ${target.kind}`),
);

const SEARCH = object(
  {},
  {
    text: string("Words to find in records and prose"),
    kind: oneOf(SEARCH_KINDS),
    limit: integer(),
  },
);
const READ = object(
  {},
  {
    refs: array(readable, "Any refs, or world for the premise"),
    at: string(
      'A scene: what the reader has been told before it. "end": what each scene tells, beside what really happened',
    ),
  },
);
const REMOVE = object(
  {},
  { refs: array(removable), restore: array(removable) },
);
const CHECK = object({}, { refs: array(record) });

interface CoAuthorTool {
  readonly name: string;
  readonly kind: "query" | "edit";
  readonly description: string;
  readonly parameters: Schema<unknown>;
  run(
    input: LiveCall,
    args: unknown,
  ): ResultAsync<StoryToolRun, StoryStoreError>;
}

function tool<T>(
  name: string,
  kind: CoAuthorTool["kind"],
  description: string,
  parameters: Schema<T>,
  run: (input: LiveCall, args: T) => ResultAsync<StoryToolRun, StoryStoreError>,
): CoAuthorTool {
  return {
    name,
    kind,
    description,
    parameters: { json: parameters.json, parse: parameters.parse },
    // The arguments were parsed by `parameters`, so they are `T`.
    run: (input, args) => run(input, args as T),
  };
}

export const CO_AUTHOR_TOOLS: readonly CoAuthorTool[] = [
  tool(
    "search",
    "query",
    "Find records and prose with all these words, best first. Without text, list what the world holds, scenes in telling order. One line each, with its ref.",
    SEARCH,
    search,
  ),
  tool(
    "read",
    "query",
    "Read records in full, with everything that names them. A scene or article comes with its prose, each paragraph after its ID.",
    READ,
    read,
  ),
  tool(
    "write",
    "edit",
    `Create or change any number of records in one call, saved together or not at all. Send a whole set of connected records at once: they can name each other in any order.
Every ref is kind:id. A ref that exists is changed; a new one, with an ID you make up, is created. Fields that link to other records take refs, never words: write the fact, event or question as a record of its own. Fields you leave out stay as they are. A list you give replaces the whole list. "" clears a field.
The answer says what changed, what it dropped or wrote over, contradictions it added and text that may now be wrong.`,
    WRITE,
    (input, args) => edit(input, [], (story) => planWrite(story, args)),
  ),
  tool(
    "editProse",
    "edit",
    "Write prose: change text by paragraph ID, or start the text of a scene or article that has none with one insert after null. Only when the writer's latest message asks for the text itself, and only what it asks for. Never for a question or a plan. Read it first. All of one call applies, or none.",
    EDIT_PROSE,
    editProse,
  ),
  tool(
    "remove",
    "edit",
    "Take records out of the world. People, things, places and scenes go to Trash with their text, and restore brings those back. A book, chapter or folder goes alone: what is in it stays. The answer says what named them.",
    REMOVE,
    (input, { refs = [], restore = [] }) =>
      edit(input, refs.map(removeCommand), (story) =>
        planRemove(story, { refs, restore }),
      ),
  ),
  tool(
    "check",
    "query",
    "List contradictions and gaps. With refs, those about them, and the records and prose that may depend on them.",
    CHECK,
    check,
  ),
];

const BY_NAME = new Map(CO_AUTHOR_TOOLS.map((each) => [each.name, each]));

/** Whether a tool changes the story or its prose. */
export const isEdit = (name: string) => BY_NAME.get(name)?.kind === "edit";

/**
 * A schema as it is sent. The parser refuses unknown fields with a message
 * the model can act on, so saying at every level that there are none, or that
 * none is required, only makes each request bigger.
 */
function sent(value: JsonValue | undefined): JsonValue {
  if (Array.isArray(value)) return value.map(sent);
  if (typeof value !== "object" || value === null) return value ?? null;
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([key, each]) =>
          !(key === "additionalProperties" && each === false) &&
          !(key === "required" && Array.isArray(each) && each.length === 0),
      )
      .map(([key, each]) => [key, sent(each)]),
  );
}

export const coAuthorToolDefinition = ({
  name,
  description,
  parameters,
}: CoAuthorTool): ToolDefinition => ({
  type: "function",
  function: {
    name,
    description,
    parameters: sent(parameters.json) as JsonObject,
  },
});

/** A result as the text of its tool turn. */
export function toolTurnContent(result: StoryToolResult): string {
  if (!BY_NAME.has(result.tool)) return storyToolResultContent(result);
  return result.ok ? result.lines.join("\n") : result.error.message;
}

// ------------------------------------------------------------------ Running

const notSaved = (name: string) =>
  isEdit(name) ? "Nothing was saved. Put these right and call again:" : "";

/** Every mistake in a call at once, each after the field it is in. */
/**
 * One line for each mistake. One made again with another value, such as 28
 * dates written wrong in the same way, is explained once.
 */
function mistakeLines(issues: readonly Issue[]): string[] {
  const alike = new Map<string, { first: Issue; more: string[] }>();
  for (const issue of issues) {
    const value = /^"[^"]*"/.exec(issue.message)?.[0];
    const key = issue.message.slice(value?.length ?? 0);
    const known = alike.get(key);
    if (known === undefined || value === undefined)
      alike.set(value === undefined ? `${issue.path} ${key}` : key, {
        first: issue,
        more: [],
      });
    else known.more.push(`${issue.path} (${value})`);
  }
  return [...alike.values()].flatMap(({ first: { path, message }, more }) => [
    path === "" ? `- ${message}` : `- ${path}: ${message}`,
    ...(more.length === 0 ? [] : [`  The same goes for ${more.join(", ")}.`]),
  ]);
}

const mistakes = (name: string, issues: Issue[]): StoryToolRun => ({
  result: {
    ok: false,
    tool: name,
    error: {
      kind: "invalid_arguments",
      message: [notSaved(name), ...mistakeLines(issues)]
        .filter((line) => line !== "")
        .join("\n"),
      issues,
    },
  },
  changes: [],
});

/** Runs a call to one of the six. What the model can put right is refused. */
export function runCoAuthorTool(
  input: LiveCall,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const { name } = input.call.function;
  const called = BY_NAME.get(name);
  if (called === undefined) throw new Error(`${name} is not a co-author tool`);
  const args = parseToolArguments(input.call);
  if (args.isErr())
    return okAsync(mistakes(name, [{ path: "", message: args.error.message }]));
  const parsed = called.parameters.parse(args.value, "");
  return parsed.isErr()
    ? okAsync(mistakes(name, parsed.error))
    : called.run(input, parsed.value);
}

const answer = (
  { call }: LiveCall,
  lines: string[],
  data: JsonObject,
  rest: Pick<StoryToolRun, "sources" | "prose">,
  unread: ReturnType<typeof notRead> = {},
): StoryToolRun => ({
  ...rest,
  result: {
    ok: true,
    tool: call.function.name,
    kind: "query",
    lines,
    data,
    ...unread,
  },
  changes: [],
});

const unreadLines = (prose: StoredProse) =>
  prose.notRead.map(
    ({ scene, message }) =>
      `Not read: the prose of scene:${scene} (${message}).`,
  );

/** The first `limit` lines, and how many there were after them. */
const cut = (lines: readonly string[], limit: number, more: string) =>
  lines.length <= limit
    ? [...lines]
    : [...lines.slice(0, limit), `…and ${lines.length - limit} more. ${more}`];

const FOUND = 30;
const LISTED = 300;

function search(
  input: LiveCall,
  { text, kind, limit }: Infer<typeof SEARCH>,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const { storage } = input;
  return loadStory(storage).andThen((whole) => {
    const story = activeStory(whole);
    const sources = linkedSources(story);
    const most = (usual: number) => Math.max(1, limit ?? usual);
    if (text === undefined || text.trim() === "") {
      const lines = listAll(story, kind);
      return okAsync(
        answer(
          input,
          lines.length === 0
            ? [
                kind === undefined
                  ? "Nothing is written down yet."
                  : `There is no ${kind} yet.`,
              ]
            : cut(lines, most(LISTED), "Give a kind, some text, or a limit."),
          {},
          { sources },
        ),
      );
    }
    return storedProse(storage, story).andThen((prose) =>
      articleProse(storage, story).map((articles) => {
        const lines = searchLines(
          story,
          text,
          [
            ...prose.prose.map(
              (scene): SearchedProse => ({
                of: { kind: "scene", id: scene.scene },
                text: scene.text,
              }),
            ),
            ...articles,
          ],
          kind,
        );
        return answer(
          input,
          [
            ...(lines.length === 0
              ? [
                  `Nothing has ${JSON.stringify(text)}. Try fewer words, or list a kind without text.`,
                ]
              : cut(lines, most(FOUND), "Add words, a kind or a limit.")),
            ...unreadLines(prose),
          ],
          {},
          { sources },
          notRead(prose),
        );
      }),
    );
  });
}

/** The text of every article that has some, as it is stored. */
function articleProse(
  storage: StorageAdapter,
  story: Story,
): ResultAsync<SearchedProse[], StorageError> {
  const articles = (["actor", "object", "entity"] as const).flatMap((kind) =>
    (kind === "actor"
      ? story.actors
      : kind === "object"
        ? story.objects
        : story.entities
    ).flatMap(({ id, documentId }) =>
      documentId === undefined || isScratchpadId(documentId)
        ? []
        : [{ of: { kind, id } satisfies Ref, documentId }],
    ),
  );
  return storage.documents.list().map((documents) => {
    const byId = new Map(documents.map((each) => [each.id, each]));
    return articles.flatMap(({ of, documentId }) => {
      const projection = projectProse(byId.get(documentId)?.content);
      return projection.isErr() ? [] : [{ of, text: projection.value.text }];
    });
  });
}

function read(
  input: LiveCall,
  { refs = [], at }: Infer<typeof READ>,
): ResultAsync<StoryToolRun, StoryStoreError> {
  return loadStory(input.storage).andThen((whole) => {
    const story = activeStory(whole);
    const scene =
      at === undefined || at === "end" ? null : idOf("scene").parse(at, "at");
    const issues: Issue[] = [
      ...(refs.length === 0 && at === undefined
        ? [{ path: "refs", message: "give at least one ref" }]
        : []),
      ...refs.flatMap((target, i) =>
        isThere(story, target)
          ? []
          : [
              {
                path: `refs[${i}]`,
                message: `${readableText(target)} does not exist. Find it with search.`,
              },
            ],
      ),
      ...(scene?.isErr() ? scene.error : []),
      ...(scene?.isOk() && !story.scenes.some((s) => s.id === scene.value)
        ? [{ path: "at", message: `scene:${scene.value} does not exist` }]
        : []),
    ];
    if (issues.length > 0) return okAsync(mistakes("read", issues));
    // Only what the refs reach could be in the answer, unless one is a whole.
    const roots = refs.every(isRecord) && at === undefined;
    const sources = linkedSources(
      story,
      roots ? new Set(refs.map(readableText)) : undefined,
    );
    const texts = refs.map(
      (target): ResultAsync<ProseRead | string | null, StorageError> =>
        isRecord(target) && hasProse(target)
          ? readProse(input, story, target)
          : okAsync(null),
    );
    return combine(texts).map((found) => {
      const lines = refs.flatMap((target, i) => {
        const prose = found[i] ?? null;
        return [
          ...(i === 0 ? [] : [""]),
          ...readLines(story, target),
          ...(prose === null
            ? []
            : typeof prose === "string"
              ? [`prose: ${prose}`]
              : ["prose, each paragraph after its ID:", ...prose.lines]),
        ];
      });
      const told =
        at === undefined
          ? []
          : toldLines(story, scene?.isOk() ? scene.value : null);
      return answer(
        input,
        [
          ...lines,
          ...(lines.length > 0 && told.length > 0 ? [""] : []),
          ...told,
        ],
        { refs: refs.map(readableText) },
        {
          sources,
          prose: found.flatMap((prose) =>
            prose === null || typeof prose === "string"
              ? []
              : [{ documentId: prose.documentId, shown: prose.shown }],
          ),
        },
      );
    });
  });
}

const hasProse = ({ kind }: Ref) =>
  kind === "scene" ||
  kind === "actor" ||
  kind === "object" ||
  kind === "entity";

/** One after another, in order. */
const combine = <T, E>(
  all: readonly ResultAsync<T, E>[],
): ResultAsync<T[], E> =>
  all.reduce<ResultAsync<T[], E>>(
    (done, next) => done.andThen((list) => next.map((each) => [...list, each])),
    okAsync([]),
  );

function check(
  input: LiveCall,
  { refs }: Infer<typeof CHECK>,
): ResultAsync<StoryToolRun, StoryStoreError> {
  return loadStory(input.storage).andThen((whole) => {
    const story = activeStory(whole);
    const issues = (refs ?? []).flatMap((ref, i) =>
      isThere(story, ref)
        ? []
        : [
            {
              path: `refs[${i}]`,
              message: `${formatRef(ref)} does not exist. Find it with search.`,
            },
          ],
    );
    if (issues.length > 0) return okAsync(mistakes("check", issues));
    return storedProse(input.storage, story).map((prose) => {
      const { lines, suspects } = checkStory(
        story,
        prose,
        refs?.length ? refs : undefined,
      );
      return answer(
        input,
        [...lines, ...unreadLines(prose)],
        {
          refs: (refs ?? []).map(formatRef),
          suspects: suspects.map((found) => suspectData(found, prose)),
        },
        { sources: linkedSources(story) },
        notRead(prose),
      );
    });
  });
}

// ------------------------------------------------------------------ Editing

type Mistaken = { readonly kind: "mistaken"; readonly issues: Issue[] };

/** At most this much of a text that was written over is given back. */
const WAS = 600;

/** At most this many suspects are listed. `check` gives the rest. */
const SUSPECTS = 20;

/**
 * Plans an edit on the story as it is, and saves it with the session's own
 * records. `removals` are what it may take away.
 */
function edit(
  { storage, call, now, log }: LiveCall,
  removals: readonly StoryCommand[],
  plan: (story: Story) => Result<StoryPlan, Issue[]>,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const { name } = call.function;
  let planned: StoryPlan | undefined;
  let logged: StoryToolRun | undefined;
  return executeStoryPlan<Mistaken>(storage, {
    removals,
    now: now(),
    plan: (story) =>
      plan(story)
        .map((made) => {
          planned = made;
          return made.commands;
        })
        .mapErr((issues) => ({ kind: "mistaken", issues })),
    // The answer has to be known before the save, to be saved with it.
    log: (executed) => {
      if (planned === undefined) throw new Error("An edit ran with no plan.");
      return editAnswer(storage, name, planned, executed).map((run) => {
        logged = run;
        return log(run, executed.story);
      });
    },
  })
    .map((): StoryToolRun => {
      if (logged === undefined)
        throw new Error("An edit saved with no answer.");
      return logged;
    })
    .orElse((error) => {
      switch (error.kind) {
        case "mistaken":
          return okAsync(mistakes(name, error.issues));
        // The plan was tried on this very story, so these are rare: a loose
        // document, say. The model can still act on what they say.
        case "invalid_command":
        case "unknown_id":
        case "duplicate_id":
        case "self_relation":
        case "relation_exists":
          return okAsync(
            refused(name, error.kind, `Nothing was saved. ${error.message}`),
          );
        default:
          return err(error);
      }
    });
}

function editAnswer(
  storage: StorageAdapter,
  tool: string,
  plan: StoryPlan,
  { before, story: after, changes }: StoryExecuted,
): ResultAsync<StoryToolRun, StoryStoreError> {
  // A failed prose read narrows the report without losing a valid edit.
  return storedProse(storage, after)
    .orElse((error) =>
      okAsync<StoredProse, StoryStoreError>(unreadProse(after, error)),
    )
    .map((prose): StoryToolRun => {
      const changed = plan.changed.map(({ ref }) => ref);
      const report = editSetReport(before, after, plan.commands, {
        prose: prose.prose,
        written: new Set([...plan.created, ...changed]),
      });
      const { suspects, countNotes } = report;
      const more = suspects.length - SUSPECTS;
      const about = new Set(changed);
      const said = [
        ...(plan.created.length === 0
          ? []
          : [`Created ${plan.created.join(", ")}.`]),
        ...(plan.changed.length === 0
          ? []
          : [
              `Changed ${plan.changed.map(({ ref, fields }) => `${ref} (${fields.join(", ")})`).join(", ")}.`,
            ]),
        ...(plan.removed.length === 0
          ? []
          : [`Removed ${plan.removed.join(", ")}.`]),
        ...(plan.restored.length === 0
          ? []
          : [`Brought back ${plan.restored.join(", ")}.`]),
      ];
      const lines = [
        ...(said.length === 0
          ? ["Nothing changed: it already says that."]
          : said),
        ...plan.dropped.map(
          ({ ref, field, items }) =>
            `Dropped from ${ref} ${field}: ${items.join(", ")}.`,
        ),
        ...plan.replaced.map(
          ({ ref, field, was }) =>
            `Wrote over ${ref} ${field}, which said: "${was.length > WAS ? `${was.slice(0, WAS)}…` : was}"`,
        ),
        ...(plan.replaced.length === 0
          ? []
          : [
              "If any of that is still true and the new text leaves it out, write the field again with it in.",
            ]),
        ...plan.notes,
        ...namedRemoved(before, plan.removed),
        ...editReportLines(
          after,
          { ...report, droppedLinks: null, stale: null },
          { source: prose },
        ),
        ...countNotes.flatMap((stale) =>
          editReportLines(
            after,
            {
              timelineProblems: [],
              contradictions: [],
              alsoRemoved: [],
              crossedLinks: [],
              droppedLinks: null,
              stale,
            },
            { source: prose },
          ),
        ),
        ...(suspects.length === 0
          ? []
          : [
              "What may still say the old version, likeliest first (nothing was rewritten):",
              ...suspectLines(after, prose, suspects.slice(0, SUSPECTS)),
              ...(more > 0
                ? [
                    `…and ${more} more. Check ${[...about].join(", ")} for the rest.`,
                  ]
                : []),
            ]),
        ...unreadLines(prose),
      ];
      return {
        sources: [
          ...new Set([...linkedSources(before), ...linkedSources(after)]),
        ],
        result: {
          ok: true,
          tool,
          kind: "write",
          lines,
          created: [...plan.created, ...plan.restored],
          changed,
          removed: plan.removed,
          timelineProblems: report.timelineProblems,
          contradictions: report.contradictions,
          suspects: suspects.map((found) => suspectData(found, prose)),
          ...notRead(prose),
        },
        changes,
      };
    });
}

/** What named each removed record, which now says less than it did. */
function namedRemoved(before: Story, removed: readonly string[]): string[] {
  return removed.flatMap((text) => {
    const target = parseRef(text);
    if (target.isErr()) return [];
    const lines = readLines(before, target.value);
    const at = lines.indexOf("named by:");
    return at === -1
      ? []
      : [
          `${text} was named by:`,
          ...lines.slice(at + 1).filter((line) => !line.endsWith(":")),
        ];
  });
}
