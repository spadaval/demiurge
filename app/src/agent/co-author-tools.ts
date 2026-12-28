/**
 * The tools a live session has (docs/rebuild/story-agent.md, "The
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

import { err, ok, okAsync, type Result, ResultAsync } from "neverthrow";
import { projectProse } from "../content/projections";
import { validateDocument } from "../content/schema";
import { parseToolArguments } from "../llm/parse";
import type { JsonObject, JsonValue, ToolDefinition } from "../llm/types";
import type { StorageAdapter, StorageError } from "../storage/types";
import { asWritten } from "../story/as-written";
import { loadBeats } from "../story/beats-migration";
import { type ArticleRef, isArticleRef } from "../story/commands";
import {
  counterfactualLines,
  evaluateCounterfactual,
  supposedEdit,
} from "../story/counterfactual";
import { analyzePacing, pacingLines } from "../story/pacing";
import {
  allOf,
  checkStory,
  headOf,
  isRecord,
  isThere,
  listAll,
  readableText,
  readLines,
  SEARCH_KINDS,
  type SearchedProse,
  searchRecords,
  toldLines,
} from "../story/reading";
import { formatRef } from "../story/refs";
import {
  enabledRules,
  type RuleRun,
  ruleRunLines,
  rulesNotRun,
} from "../story/rules";
import { isScratchpadId } from "../story/scratchpad-id";
import {
  freeArticleDocumentId,
  loadStory,
  type StoryStoreError,
} from "../story/store";
import { storedProse } from "../story/stored-prose";
import { type Ref, resolveRef, type Story, sameRef } from "../story/story";
import {
  array,
  boolean,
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
import { beforeRemove, planRemove, planWrite } from "../story/write";
import {
  compactWriteSchema,
  idOf,
  WRITE,
  type WriteArgs,
} from "../story/write-schema";
import { readable, removable, SUPPOSE } from "./edit-args";
import {
  blocksOf,
  EDIT_PROSE,
  editProse,
  type LiveCall,
  type ProseRead,
  readProse,
  refused,
} from "./prose-tools";
import { runScript } from "./script";
import { simulate, simulationLines } from "./simulate";
import { edit, mistakes, unreadLines } from "./story-edit";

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
    refs: array(
      readable,
      "Any refs, world for the premise, or rules for how to write one",
    ),
    at: string(
      'A scene: what the reader has been told before it. "end": what each scene tells, beside what really happened',
    ),
  },
);
const REMOVE = object(
  {},
  { refs: array(removable), restore: array(removable) },
);

const CHECK = object(
  {},
  {
    refs: array(record),
    pacing: boolean(
      "Instead, what turns in each scene, and set-ups, questions and threads gone quiet",
    ),
    suppose: SUPPOSE,
  },
);
const SIMULATE = object(
  { actors: array(idOf("actor", "actor ref")) },
  {
    atEvent: idOf("event", "What is about to happen"),
    scene: idOf("scene", "Where beats go. Alone, it needs a dated opening"),
    situation: string(
      "What the characters see around them, who is there. They read it, so no secrets",
    ),
    directorNotes: string("For the director only"),
  },
);
const RUN = object({ code: string("The body of an async function") });

/** The tool that is offered only where there is something to run it. */
export const SCRIPT_TOOL = "run";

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
    `Save connected records together in ONE call, all or none. Links take refs, including forward refs in this call. Use kind:id (actor:mara, open-question:why, reader-question:who). Invent short IDs to create, reuse to update. Omitted fields stay. Lists replace, so read first. Clear text or refs with "", lists with [], nullable fields with null.
In field hints ! marks required keys, bare fields are strings, [] lists, | alternatives. Use the exact keys without !. A candidate ref includes its open question ID. For deliberateGaps use a gap name from check.
Give each detail one home. Use actors.memberOf for group ties, relationships for other enduring bonds (relationship:id, from kind to, symmetric unless inverseKind). Use entityStates for mutable location, status or heldBy (object to actor ref), one resulting value per subject and attribute at event, omit event for baseline. Numeric ranks, reputations and supplies go in counts with about refs. Arcs go in etudes (etude:id): world uses since/until events, story spans linked scenes. Add etudeLinks to scenes, events, actors, objects, entities, drives or open questions (remove:true to unlink). Steps of a scene go in beats, in order, each with the links it alone makes, which count for the scene too. reliesOn is what has to be told by then. Reserve facts for discrete secrets, truths or rules. A law of the world that code can check goes in rules: read rules first. Bios go in notes and occurrences in events. body is an article's first prose, one paragraph a line, after its notes. Only when the writer asks for the text; once it has prose, use editProse.`,
    { ...WRITE, json: compactWriteSchema() },
    writeRecords,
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
    "Take records out of the world by ref, including relationships, Etudes and entity states. To move a state to another event, remove its old ref from search and write it at the new event. People, things, places and scenes go to Trash with their text, and restore brings those back. A book, chapter or folder goes alone: what is in it stays. The answer says what named them.",
    REMOVE,
    (input, { refs = [], restore = [] }) =>
      edit(input, beforeRemove(refs), (story) =>
        planRemove(story, { refs, restore }),
      ),
  ),
  tool(
    "check",
    "query",
    "List contradictions, what breaks the world's rules, and gaps. With refs, those about them, and the records and prose that may depend on them. A rule's ref runs it. suppose weighs an edit before you make it.",
    CHECK,
    check,
  ),
  tool(
    "simulate",
    "query",
    "Play a moment forward. Each actor is played by a model that has only what they know then, and a director who sees everything makes beats of their moves, or suggests changes upstream. Saves nothing. Costs a model call for each actor and one more, so use it when the writer asks what characters would do. Not for scripts.",
    SIMULATE,
    playOut,
  ),
  tool(
    SCRIPT_TOOL,
    "edit",
    `Run JavaScript that calls the other tools as functions, for work that repeats or depends on what is there: one change to many records, or a look through all of them by a rule. Await each call, and return what you want to see.
They take the same arguments. search gives [{ref, text}], all of them unless you set a limit. read gives [{ref, list, record, text, prose: [{id, text}]}]: record holds the fields write takes, so change it and give it back with write({[list]: [record]}). read with at takes no refs and gives lines. check gives lines, and the others what they changed. A mistake throws.
What it changed is saved as one edit when it ends, and you get one report of it. If it fails, nothing is saved. It has 15 seconds, and no page or network.`,
    RUN,
    (input, { code }) =>
      runScript(input, code, runCoAuthorTool, (document) =>
        validateDocument(document.content).match(blocksOf, () => []),
      ),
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

/** Runs a call to one of them. What the model can put right is refused. */
export function runCoAuthorTool(
  input: LiveCall,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const { name } = input.call.function;
  const called = BY_NAME.get(name);
  if (called === undefined) throw new Error(`${name} is not a co-author tool`);
  const saves = called.kind === "edit";
  const args = parseToolArguments(input.call);
  if (args.isErr())
    return okAsync(
      mistakes(name, [{ path: "", message: args.error.message }], saves),
    );
  const parsed = called.parameters.parse(args.value, "");
  return parsed.isErr()
    ? okAsync(mistakes(name, parsed.error, saves))
    : called.run(input, parsed.value);
}

/** Runs `write`, which may give an article its first text. */
function writeRecords(
  input: LiveCall,
  args: WriteArgs,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const given = (
    [
      ["actor", args.actors],
      ["entity", args.entities],
      ["object", args.objects],
    ] as const
  ).flatMap(([kind, list = []]) =>
    list
      .filter(({ body = "" }) => body.trim() !== "")
      .map(({ ref: id }) => ({ kind, id })),
  );
  if (given.length === 0)
    return edit(input, [], (story) => planWrite(story, args), undefined, args);
  return loadStory(input.storage)
    .andThen((story) =>
      combine(
        given.map((each) => {
          const target = resolveRef(story, each);
          const ref: ArticleRef = isArticleRef(target) ? target : each;
          return freeArticleDocumentId(input.storage, ref).map(
            (documentId) => [formatRef(ref), { ref, documentId }] as const,
          );
        }),
      ),
    )
    .andThen((found) => {
      const starting = new Map(found);
      const ids = new Map(
        found.map(([ref, { documentId }]) => [ref, documentId]),
      );
      return edit(
        input,
        [],
        (story) => planWrite(story, args, ids),
        starting,
        args,
      );
    });
}

const answer = (
  { call }: LiveCall,
  lines: string[],
  data: JsonValue,
  rest: Pick<StoryToolRun, "prose"> = {},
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
  return loadBeats(storage, loadStory).andThen((whole) => {
    const story = activeStory(whole);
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
          input.script
            ? allOf(story, kind)
                .slice(0, limit)
                .map((each) => ({
                  ref: readableText(each),
                  text: headOf(story, each),
                }))
            : {},
        ),
      );
    }
    return storedProse(storage, story).andThen((prose) =>
      articleProse(storage, story).map((articles) => {
        const found = searchRecords(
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
        const lines = found.map(({ line }) => line);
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
          input.script
            ? found
                .slice(0, limit ?? found.length)
                .map(({ ref, line }) => ({ ref, text: line }))
            : {},
          {},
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
  return loadBeats(input.storage, loadStory).andThen((whole) => {
    const story = activeStory(whole);
    const scene =
      at === undefined || at === "end" ? null : idOf("scene").parse(at, "at");
    const issues: Issue[] = [
      ...(refs.length === 0 && at === undefined
        ? [{ path: "refs", message: "give at least one ref" }]
        : []),
      // Records and lines can't both be what one call gives a script.
      ...(input.script && refs.length > 0 && at !== undefined
        ? [
            {
              path: "at",
              message:
                "in a script, read the records in one call and give at, with no refs, in another",
            },
          ]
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
    if (issues.length > 0) return okAsync(mistakes("read", issues, false));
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
        input.script && at !== undefined
          ? told
          : input.script
            ? refs.map((target, i) => {
                const prose = found[i] ?? null;
                return {
                  ref: readableText(target),
                  ...(asWritten(story, target) ?? {}),
                  text: [
                    ...readLines(story, target),
                    ...(typeof prose === "string" ? [`prose: ${prose}`] : []),
                  ].join("\n"),
                  prose:
                    prose === null || typeof prose === "string"
                      ? []
                      : prose.blocks.map(({ id, text }) => ({ id, text })),
                };
              })
            : { refs: refs.map(readableText) },
        {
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

/**
 * What the world's rules say, in all or about a ref, as lines for a check. A
 * rule asked for by its ref is tried by itself, also when it is off.
 */
async function ruledBy(
  { rules, signal, script }: LiveCall,
  story: Story,
  refs: readonly Ref[],
): Promise<(ref?: Ref) => string[]> {
  if (rules === undefined)
    return (ref) =>
      rulesNotRun(
        story,
        ref?.kind === "rule"
          ? story.rules.filter(({ id }) => id === ref.id)
          : ref === undefined
            ? undefined
            : [],
      );
  const tried = story.rules.filter(({ id }) =>
    refs.some((ref) => ref.kind === "rule" && ref.id === id),
  );
  const [all, alone] = await Promise.all([
    refs.length > tried.length || refs.length === 0
      ? // A script's copy may never be saved, so it isn't the world's last run.
        script
        ? rules.test(story, enabledRules(story), signal)
        : rules.run(story)
      : NOTHING_RUN,
    tried.length > 0 ? rules.test(story, tried, signal) : NOTHING_RUN,
  ]);
  const said = (run: RuleRun) =>
    run.findings.length + run.errors.length === 0
      ? ["Nothing breaks what was checked."]
      : ruleRunLines(run);
  return (ref) => {
    if (ref === undefined) return said(all);
    if (ref.kind === "rule")
      return said({
        findings: alone.findings.filter(({ ruleId }) => ruleId === ref.id),
        errors: alone.errors.filter(({ ruleId }) => ruleId === ref.id),
      });
    return ruleRunLines({
      findings: all.findings.filter(({ refs }) =>
        refs.some((each) => sameRef(each, ref)),
      ),
      // A rule that failed may have had something to say about it.
      errors: all.errors,
    });
  };
}

const NOTHING_RUN: RuleRun = { findings: [], errors: [] };

function check(
  input: LiveCall,
  { refs, pacing = false, suppose }: Infer<typeof CHECK>,
): ResultAsync<StoryToolRun, StoryStoreError> {
  return loadBeats(input.storage, loadStory).andThen((whole) => {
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
    if (issues.length > 0) return okAsync(mistakes("check", issues, false));
    return ResultAsync.fromSafePromise(supposed(input, whole, suppose)).andThen(
      (edit) => {
        if (edit.isErr())
          return okAsync(
            mistakes(
              "check",
              edit.error.map(({ path, message }) => ({
                path: ["suppose", path].filter((part) => part !== "").join("."),
                message,
              })),
              false,
            ),
          );
        const asked = [
          ...(pacing ? [pacingLines(story, analyzePacing(story))] : []),
          ...(edit.value.length > 0 ? [edit.value] : []),
        ];
        const all = (parts: readonly string[][]) =>
          parts.flatMap((lines, i) => (i === 0 ? lines : ["", ...lines]));
        if (asked.length > 0 && !refs?.length)
          return okAsync(answer(input, all(asked), { refs: [], suspects: [] }));
        return ResultAsync.combine([
          storedProse(input.storage, story),
          ResultAsync.fromSafePromise(ruledBy(input, story, refs ?? [])),
        ] as const).map(([prose, ruled]) => {
          const { lines, suspects } = checkStory(
            story,
            prose,
            refs?.length ? refs : undefined,
            ruled,
          );
          return answer(
            input,
            all([[...lines, ...unreadLines(prose)], ...asked]),
            {
              refs: (refs ?? []).map(formatRef),
              suspects: suspects.map((found) => suspectData(found, prose)),
            },
            {},
            notRead(prose),
          );
        });
      },
    );
  });
}

/** Plays a moment out (`./simulate.ts`). What came of it is only told. */
function playOut(
  input: LiveCall,
  { actors, atEvent, scene, situation, directorNotes }: Infer<typeof SIMULATE>,
): ResultAsync<StoryToolRun, StoryStoreError> {
  const { model, storage, rules, signal, now } = input;
  if (model === undefined || input.script)
    return okAsync(
      refused("simulate", "not_available", "There is no model to play it."),
    );
  return loadBeats(storage, loadStory).andThen((story) =>
    simulate(
      story,
      {
        actorIds: actors,
        atEventId: atEvent,
        sceneId: scene,
        situation,
        directorNotes,
      },
      { model, storage, sandbox: rules?.sandbox, signal, now },
    )
      .map((run) =>
        answer(input, simulationLines(story, run), {
          refs: [
            ...run.players.map(({ actorId }) => `actor:${actorId}`),
            ...(scene === undefined ? [] : [`scene:${scene}`]),
          ],
          status: run.status,
          // The requests hold what was sent, and these what came back.
          calls: [
            ...run.players,
            ...(run.director === null ? [] : [run.director]),
          ].map(({ requestId, reply }) => ({ request: requestId, reply })),
        }),
      )
      .orElse(({ path, message }) =>
        okAsync(mistakes("simulate", [{ path, message }], false)),
      ),
  );
}

/** What a supposed edit would do, as lines, or what is wrong with it. */
async function supposed(
  { rules, signal }: LiveCall,
  whole: Story,
  edit: Infer<typeof SUPPOSE> | undefined,
): Promise<Result<string[], Issue[]>> {
  if (edit === undefined) return ok([]);
  const commands = supposedEdit(whole, edit.write, edit.remove);
  if (commands.isErr()) return err(commands.error);
  const found = await evaluateCounterfactual(whole, commands.value, {
    ...(rules ? { sandbox: rules.sandbox } : {}),
    signal,
  });
  return found
    .map((each) => counterfactualLines(whole, each))
    .mapErr(({ issues }) => issues);
}
