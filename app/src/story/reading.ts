/**
 * What the co-author's `search`, `read` and `check` say about the bible, as
 * lines (`agent/co-author-tools.ts` offers them). They are the read queries
 * (`./queries.ts`) put together, so that one call answers what took several:
 * a record comes with everything that names it, and `check` lists what
 * disagrees, what is missing and what may be out of date.
 *
 * Refs are the same everywhere, books, chapters, folders and the world
 * included, so whatever a line names can be read or written next.
 */

import { fold } from "../find/text";
import { asWritten as writeRecord } from "./as-written";
import { containersInOrder } from "./containers";
import { storyContradictions } from "./contradictions";
import { describeEra } from "./eras";
import { storyGaps } from "./gaps";
import { storyTexts } from "./mentions";
import { CRAFT_FIELDS } from "./metadata";
import {
  backlinksQuery,
  contradictionReport,
  gapsQuery,
  listQuery,
  type ProseSource,
  readerOrderQuery,
  showQuery,
  traceQuery,
  wikiQuery,
} from "./queries";
import { describe, formatRef, gapName, parseRef, refKey } from "./refs";
import { ruleHelpLines } from "./rule-help";
import { enabledRules } from "./rules";
import { beatsOfScene, type Ref, refExists, type Story } from "./story";
import type { Prose, Suspect } from "./trace";
import { activeStory } from "./trash";
import {
  isWorldKind,
  linkId,
  stateId,
  WORLD_KINDS,
  type WorldTarget,
} from "./world-refs";
import { type ContainerKind, isContainer, nameOf } from "./write-schema";

/**
 * A record, a book, a chapter, a folder, or the world itself. `rules` is how
 * to write one, with those there are (`./rule-help.ts`).
 */
export type Readable =
  | WorldTarget
  | Ref
  | { kind: ContainerKind; id: string }
  | { kind: "world" }
  | { kind: "rules" };

/** What `read` takes that has no ID. */
const isWhole = (
  target: Readable,
): target is Extract<Readable, { kind: "world" | "rules" }> =>
  target.kind === "world" || target.kind === "rules";

export const isRecord = (target: Readable): target is Ref =>
  !isWhole(target) && !isContainer(target.kind) && !isWorldKind(target.kind);

export const readableText = (target: Readable): string =>
  isWhole(target)
    ? target.kind
    : isRecord(target)
      ? formatRef(target)
      : nameOf(target.kind, target.id);

const containerOf = (story: Story, kind: ContainerKind, id: string) =>
  (kind === "book"
    ? story.books
    : kind === "chapter"
      ? story.chapters
      : story.folders
  ).find((c) => c.id === id);

/** Whether what a ref names is there, and not in Trash. */
export const isThere = (story: Story, target: Readable): boolean =>
  isWhole(target) ||
  (isRecord(target)
    ? refExists(activeStory(story), target)
    : writeRecord(story, target) !== undefined);

/** `chapter:one ("The Lamp")`. */
function describeContainer(story: Story, kind: ContainerKind, id: string) {
  const found = containerOf(story, kind, id);
  const name =
    found === undefined ? "" : "title" in found ? found.title : found.name;
  return `${nameOf(kind, id)}${found === undefined ? " (missing)" : name.trim() === "" ? "" : ` ("${name}")`}`;
}

const field = (name: string, value: string | number | undefined) =>
  value === undefined || `${value}`.trim() === "" ? [] : [`${name}: ${value}`];

// ------------------------------------------------------------------ Reading

const scenesIn = (story: Story, key: "bookId" | "chapterId", id: string) =>
  story.scenes
    .filter((scene) => scene[key] === id)
    .map((scene) => describe(story, { kind: "scene", id: scene.id }));

function containerLines(story: Story, kind: ContainerKind, id: string) {
  const head = nameOf(kind, id);
  if (kind === "folder") {
    const folder = story.folders.find((f) => f.id === id);
    if (folder === undefined) return [head];
    const inside = [
      ...story.folders
        .filter((f) => f.parentId === id)
        .map((f) => describeContainer(story, "folder", f.id)),
      ...(["actor", "object", "entity"] as const).flatMap((of) =>
        (of === "actor"
          ? story.actors
          : of === "object"
            ? story.objects
            : story.entities
        )
          .filter((article) => article.folderId === id)
          .map((article) => describe(story, { kind: of, id: article.id })),
      ),
    ];
    return [
      head,
      ...field("name", folder.name),
      ...(folder.parentId === null
        ? []
        : [`parent: ${describeContainer(story, "folder", folder.parentId)}`]),
      ...field("description", folder.description),
      ...field("defaultKind", folder.defaultKind),
      `holds: ${inside.join(", ") || "nothing"}`,
    ];
  }
  const container =
    kind === "book"
      ? story.books.find((b) => b.id === id)
      : story.chapters.find((c) => c.id === id);
  if (container === undefined) return [head];
  const book =
    "bookId" in container && typeof container.bookId === "string"
      ? [`book: ${describeContainer(story, "book", container.bookId)}`]
      : [];
  const chapters =
    kind === "book"
      ? containersInOrder(story, "chapter", id).map((c) =>
          describeContainer(story, "chapter", c.id),
        )
      : [];
  const scenes = scenesIn(story, kind === "book" ? "bookId" : "chapterId", id);
  return [
    head,
    ...field("title", container.title),
    ...book,
    ...field("synopsis", container.synopsis),
    ...field("notes", container.notes),
    ...field("status", container.status),
    ...field("wordTarget", container.wordTarget),
    ...(kind === "book" ? craftLines(container) : []),
    ...(chapters.length === 0 ? [] : [`chapters: ${chapters.join(", ")}`]),
    `scenes, in telling order: ${scenes.join(", ") || "none"}`,
  ];
}

const craftLines = (record: object) =>
  Object.keys(CRAFT_FIELDS).flatMap((name) => {
    const value: unknown = Reflect.get(record, name);
    return typeof value === "string" ? field(name, value) : [];
  });

/** The prose is given under the record, so its place in storage isn't. */
const UNDER_THE_RECORD: ProseSource = {
  prose: [],
  proseLine: () => "",
  locate: (scene) => `scene:${scene}`,
};

/**
 * What `showQuery` calls the fields that `write` takes under another name.
 * Whoever changes a field it has read should not have to translate it.
 */
const AS_WRITTEN: Partial<Record<Ref["kind"], readonly [RegExp, string][]>> = {
  actor: [[/^member of: /, "memberOf: "]],
  drive: [
    [/^(opposes|allies|competes): /, "relations: $1 "],
    [/^life, in order:$/, "turns, in order:"],
    [/^life: live, no turns yet$/, "turns: none"],
  ],
  event: [
    [/^position: /, "when: "],
    [/^part of: /, "parent: "],
    [/^participant: /, "who: "],
    [/^because of: /, "causes: "],
    [/^canon: fixed$/, "canon: true"],
  ],
  readerQuestion: [
    [/^opens at: /, "opensAt: "],
    [/^answered at: /, "answeredAt: "],
  ],
  openQuestion: [[/^left open for the reader: /, "leftOpen: "]],
  version: [[/^told by: /, "by: "]],
  candidate: [[/^ruled out: /, "rejected: "]],
  beat: [
    [/^the reader learns: /, "learns: "],
    [/^held back: /, "holdsBack: "],
    [/^flashback: yes$/, "flashback: true"],
  ],
};

function asWritten(story: Story, ref: Ref, line: string): string {
  const folder = /^folder: .* \(([^()]+)\)$/.exec(line)?.[1];
  if (folder !== undefined && containerOf(story, "folder", folder))
    return `folder: ${describeContainer(story, "folder", folder)}`;
  const constraint =
    ref.kind === "event"
      ? story.timeline.constraints.find(({ id }) =>
          line.startsWith(`constraint ${id}: `),
        )
      : undefined;
  if (constraint !== undefined) {
    const said = line.slice(`constraint ${constraint.id}: `.length);
    // An event's `order` holds only what it says itself.
    return constraint.a === ref.id
      ? `order: ${said}`
      : `in the order of ${nameOf("event", constraint.a)}: ${said}`;
  }
  const [from, to] =
    AS_WRITTEN[ref.kind]?.find(([shown]) => shown.test(line)) ?? [];
  return from === undefined || to === undefined ? line : line.replace(from, to);
}

/** One record in full, with what names it. It has to be there. */
export function readLines(whole: Story, target: Readable): string[] {
  const story = activeStory(whole);
  if (target.kind === "rules") return ruleHelpLines(story);
  if (target.kind === "world")
    return [
      "world",
      ...field("premise", story.premise),
      ...craftLines(story),
      ...(story.eraConfig?.eras ?? []).map((era) => `era: ${describeEra(era)}`),
    ];
  if (!isRecord(target)) {
    if (isContainer(target.kind))
      return containerLines(story, target.kind, target.id);
    return [
      headOf(story, target),
      ...(target.kind === "etude"
        ? story.etudeLinks
            .filter((l) => l.etudeId === target.id)
            .map((l) => `etude-link:${linkId(l)} ${describe(story, l.target)}`)
        : []),
    ];
  }
  const shown = showQuery(story, target, UNDER_THE_RECORD).match(
    ({ lines }) =>
      lines
        .filter((line) => line !== "" && !line.startsWith("article document: "))
        .map((line) => asWritten(story, target, line)),
    ({ message }) => [message],
  );
  const scene =
    target.kind === "scene"
      ? story.scenes.find(({ id }) => id === target.id)
      : undefined;
  const homes = [
    ...(scene?.bookId === undefined
      ? []
      : [`book: ${describeContainer(story, "book", scene.bookId)}`]),
    ...(scene?.chapterId === undefined
      ? []
      : [`chapter: ${describeContainer(story, "chapter", scene.chapterId)}`]),
  ];
  const named = backlinksQuery(story, target).match(
    ({ lines, data }) =>
      Object.values(data).every((found) => found.length === 0) ? [] : lines,
    () => [],
  );
  return [
    ...shown,
    ...homes,
    ...(named.length === 0
      ? []
      : ["named by:", ...named.map((line) => `  ${line}`)]),
  ];
}

/** What the reader has been told before a scene, or by the end. */
export const toldLines = (story: Story, before: string | null): string[] =>
  readerOrderQuery(story, before ?? undefined).match(
    ({ lines }) => lines,
    ({ message }) => [message],
  );

// ---------------------------------------------------------------- Searching

export const SEARCH_KINDS = [
  ...WORLD_KINDS,
  "actor",
  "drive",
  "event",
  "book",
  "chapter",
  "scene",
  "fact",
  "reader-question",
  "open-question",
  "candidate",
  "version",
  "knowledge",
  "object",
  "entity",
  "count",
  "folder",
  "rule",
  // Last, since a world can have more of them than one answer lists.
  "beat",
] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

const listed = (whole: Story, kind: SearchKind): string[] => {
  const story = activeStory(whole);
  if (isWorldKind(kind)) return allOf(story, kind).map((t) => headOf(story, t));
  switch (kind) {
    case "book":
    case "chapter":
      return [
        ...containersInOrder(story, kind),
        ...(kind === "chapter"
          ? story.books.flatMap((b) => containersInOrder(story, kind, b.id))
          : []),
      ].map((c) => {
        const scenes = scenesIn(
          story,
          kind === "book" ? "bookId" : "chapterId",
          c.id,
        ).length;
        const book = story.chapters.find((x) => x.id === c.id)?.bookId;
        return `${describeContainer(story, kind, c.id)}${kind === "chapter" && book !== undefined ? ` in ${nameOf("book", book)}` : ""}, ${scenes} scene${scenes === 1 ? "" : "s"}`;
      });
    case "folder":
      return wikiQuery(story).lines.map((line) =>
        line
          .replace(/^(\s*)folder /, "$1folder:")
          .replace(/ \(has an article document\)$/, ""),
      );
    default:
      return listQuery(story, kind).lines;
  }
};

/** A line for each record of a kind, or of every kind under headings. */
export function listAll(story: Story, kind?: SearchKind): string[] {
  if (kind !== undefined) return listed(story, kind);
  // The folders list the articles again, so they are listed only when asked.
  return SEARCH_KINDS.filter((each) => each !== "folder").flatMap((each) => {
    const lines = listed(story, each);
    return lines.length === 0
      ? []
      : [`${each}:`, ...lines.map((line) => `  ${line}`)];
  });
}

/** Every record of a kind, or of every kind: scenes in telling order. */
export function allOf(whole: Story, kind?: SearchKind): Readable[] {
  const story = activeStory(whole);
  if (kind === undefined) return SEARCH_KINDS.flatMap((k) => allOf(story, k));
  const refs = <
    K extends Exclude<Ref["kind"], "candidate" | "beat"> | ContainerKind,
  >(
    of: K,
    items: readonly { id: string }[],
  ) => items.map(({ id }): Readable => ({ kind: of, id }) as Readable);
  switch (kind) {
    case "relationship":
      return story.relationships.map(({ id }) => ({ kind, id }));
    case "etude":
      return story.etudes.map(({ id }) => ({ kind, id }));
    case "entity-state":
      return story.entityStates.map((s) => ({ kind, id: stateId(s) }));
    case "etude-link":
      return story.etudeLinks.map((l) => ({ kind, id: linkId(l) }));
    case "actor":
      return refs("actor", story.actors);
    case "drive":
      return refs("drive", story.drives);
    case "event":
      return refs("event", story.timeline.events);
    case "book":
      return refs("book", containersInOrder(story, "book"));
    case "chapter":
      return refs("chapter", [
        ...story.books.flatMap(({ id }) =>
          containersInOrder(story, "chapter", id),
        ),
        ...containersInOrder(story, "chapter"),
      ]);
    case "scene":
      return refs("scene", story.scenes);
    case "fact":
      return refs("fact", story.facts);
    case "reader-question":
      return refs("readerQuestion", story.readerQuestions);
    case "open-question":
      return refs("openQuestion", story.openQuestions);
    case "candidate":
      return story.openQuestions.flatMap(({ id: questionId, candidates }) =>
        candidates.map(
          ({ id }): Readable => ({ kind: "candidate", questionId, id }),
        ),
      );
    case "version":
      return refs("version", story.versions);
    case "knowledge":
      return refs("knowledge", story.knowledge);
    case "object":
      return refs("object", story.objects);
    case "entity":
      return refs("entity", story.entities);
    case "count":
      return refs("count", story.counts);
    case "folder":
      return refs("folder", story.folders);
    case "rule":
      return refs("rule", story.rules);
    case "beat":
      return story.scenes.flatMap((scene) =>
        beatsOfScene(story, scene.id).map(
          ({ sceneId, id }): Readable => ({ kind: "beat", sceneId, id }),
        ),
      );
  }
}

/** One record on a line: its ref, and its name or how it starts. */
export const headOf = (story: Story, target: Readable): string =>
  isWhole(target)
    ? target.kind
    : isRecord(target)
      ? describe(story, target)
      : isContainer(target.kind)
        ? describeContainer(story, target.kind, target.id)
        : `${readableText(target)} ${JSON.stringify(writeRecord(story, target)?.record)}`;

/** Prose to search: a scene's or an article's, by its record. */
export type SearchedProse = { of: Ref; text: string };

const AROUND = 60;

/** The words around the first of `words` in `text`, on one line. */
function around(text: string, words: readonly string[]) {
  const at = Math.max(
    0,
    Math.min(
      ...words.map((word) => {
        const found = fold(text).indexOf(word);
        return found === -1 ? text.length : found;
      }),
    ),
  );
  const from = Math.max(0, at - AROUND);
  const to = Math.min(text.length, at + AROUND * 2);
  return `${from > 0 ? "…" : ""}${text.slice(from, to).replace(/\s+/g, " ").trim()}${to < text.length ? "…" : ""}`;
}

/**
 * The records and prose with every word of `text`, best first: the phrase in
 * a name, the phrase anywhere, then the words apart.
 */
export function searchRecords(
  whole: Story,
  text: string,
  prose: readonly SearchedProse[],
  kind?: SearchKind,
): { ref: string; line: string }[] {
  const story = activeStory(whole);
  const phrase = fold(text).trim().replace(/\s+/g, " ");
  const words = [...new Set(phrase.split(" "))].filter((word) => word !== "");
  if (words.length === 0) return [];
  type Field = { name: string; value: string };
  type Found = { ref: string; head: string; fields: Field[] };
  const records = new Map<string, Found>();
  const add = (of: Readable, name: string, value: string) => {
    if (value.trim() === "") return;
    const key = readableText(of);
    const record = records.get(key) ?? {
      ref: key,
      head: headOf(story, of),
      fields: [],
    };
    record.fields.push({ name, value });
    records.set(key, record);
  };
  const wanted = (each: string) => kind === undefined || kind === each;
  const named = (ref: Ref) => formatRef(ref).split(":")[0] ?? "";
  for (const kind of WORLD_KINDS) {
    if (!wanted(kind)) continue;
    for (const target of allOf(story, kind)) {
      const row = writeRecord(story, target);
      if (row)
        for (const [key, value] of Object.entries(row.record)) {
          if (typeof value === "string") {
            const linked = [
              "from",
              "to",
              "subject",
              "target",
              "event",
              "since",
              "until",
              "value",
            ].includes(key)
              ? parseRef(value).unwrapOr(undefined)
              : undefined;
            add(target, key, linked ? describe(story, linked) : value);
          } else if (
            value &&
            typeof value === "object" &&
            !Array.isArray(value) &&
            typeof value.text === "string"
          ) {
            add(target, key, value.text);
          }
        }
    }
  }
  if (wanted("actor"))
    for (const m of story.memberships)
      add(
        { kind: "actor", id: m.member },
        "memberOf",
        describe(story, { kind: "actor", id: m.group }),
      );
  if (wanted("count"))
    for (const count of story.counts)
      for (const ref of count.about ?? [])
        add({ kind: "count", id: count.id }, "about", describe(story, ref));
  for (const { ref, field: name, value } of storyTexts(story))
    if (wanted(named(ref))) add(ref, name, value);
  if (wanted("event"))
    for (const { id, tags, location } of story.timeline.events) {
      const ref: Ref = { kind: "event", id };
      add(ref, "tags", tags?.join(", ") ?? "");
      if (location) add(ref, "location", describe(story, location));
    }
  if (wanted("beat"))
    for (const beat of story.beats) {
      const ref: Ref = { kind: "beat", sceneId: beat.sceneId, id: beat.id };
      for (const field of [
        "name",
        "summary",
        "purpose",
        "learns",
        "holdsBack",
      ] as const)
        add(ref, field, beat[field] ?? "");
    }
  if (wanted("rule"))
    for (const { id, name, description, code, tags } of story.rules) {
      const ref: Ref = { kind: "rule", id };
      add(ref, "name", name);
      add(ref, "description", description);
      add(ref, "tags", tags?.join(", ") ?? "");
      add(ref, "code", code);
    }
  for (const [of, articles] of [
    ["actor", story.actors],
    ["object", story.objects],
    ["entity", story.entities],
  ] as const)
    for (const { id, aliases, tags } of articles) {
      if (!wanted(of)) continue;
      const ref: Ref = { kind: of, id };
      add(ref, "aliases", aliases?.join(", ") ?? "");
      add(ref, "tags", tags?.join(", ") ?? "");
    }
  for (const of of ["book", "chapter", "folder"] as const) {
    if (!wanted(of)) continue;
    const containers =
      of === "book"
        ? story.books
        : of === "chapter"
          ? story.chapters
          : story.folders;
    for (const c of containers) {
      const container = { kind: of, id: c.id };
      add(container, "name", "title" in c ? c.title : c.name);
      if ("synopsis" in c) {
        add(container, "synopsis", c.synopsis);
        add(container, "notes", c.notes);
      } else add(container, "description", c.description ?? "");
    }
  }
  for (const { of, text: written } of prose)
    if (wanted(named(of))) add(of, "prose", written);

  const NAMES = new Set(["name", "title", "label", "aliases"]);
  return [...records.values()]
    .flatMap(({ ref, head, fields }) => {
      const folded = fields.map((f) => ({ ...f, folded: fold(f.value) }));
      if (!words.every((word) => folded.some((f) => f.folded.includes(word))))
        return [];
      const score = (f: (typeof folded)[number]) =>
        (f.folded.includes(phrase) ? 4 : 0) +
        (NAMES.has(f.name) ? 2 : 0) +
        words.filter((word) => f.folded.includes(word)).length / words.length;
      const best = folded.reduce((a, b) => (score(b) > score(a) ? b : a));
      const from = best.folded.includes(phrase) ? [phrase] : words;
      return [
        {
          ref,
          score: score(best),
          line: `${head} ${best.name}: "${around(best.value, from)}"`,
        },
      ];
    })
    .sort((a, b) => b.score - a.score)
    .map(({ ref, line }) => ({ ref, line }));
}

// ----------------------------------------------------------------- Checking

/** Whether anything in `value` is this record's ref, or has its ID. */
function names(value: unknown, ref: Ref): boolean {
  if (ref.kind !== "beat")
    return JSON.stringify(value).includes(JSON.stringify(ref.id));
  // A beat's ID is only its own within its scene.
  if (typeof value !== "object" || value === null) return false;
  const { kind, sceneId, id }: { [key: string]: unknown } = { ...value };
  return (
    (kind === "beat" && sceneId === ref.sceneId && id === ref.id) ||
    Object.values(value).some((each) => names(each, ref))
  );
}

/**
 * Everything that disagrees and every gap, or only what is about `refs`, with
 * what may depend on them. `ruled` says what the world's rules found, in all
 * or about one ref, since they run elsewhere (`./rules.ts`).
 */
export function checkStory(
  whole: Story,
  source: ProseSource & { readonly prose: readonly Prose[] },
  refs?: readonly Ref[],
  ruled: (ref?: Ref) => readonly string[] = () => [],
): { lines: string[]; suspects: Suspect[] } {
  const story = activeStory(whole);
  const all = storyContradictions(story);
  if (refs === undefined)
    return {
      lines: [
        "Contradictions, kept until there is a good way through:",
        ...contradictionReport(all).lines,
        "",
        ...(enabledRules(story).length === 0
          ? []
          : ["The rules of this world:", ...ruled(), ""]),
        "Gaps:",
        ...gapsQuery(story).lines,
      ],
      suspects: [],
    };
  const suspects: Suspect[] = [];
  const lines = refs.flatMap((ref, i) => {
    // Nothing links to a rule, so it can only be tried.
    if (ref.kind === "rule")
      return [
        ...(i === 0 ? [] : [""]),
        `${describe(story, ref)}:`,
        ...ruled(ref),
      ];
    // A contradiction holds the IDs of what it is between, wherever it does.
    const between = all.filter(({ message: _, ...found }) => names(found, ref));
    const gaps = storyGaps(story).filter(
      (gap) => gap.ref !== null && refKey(gap.ref) === refKey(ref),
    );
    return [
      ...(i === 0 ? [] : [""]),
      `${describe(story, ref)}:`,
      ...contradictionReport(between).lines,
      ...ruled(ref),
      ...gaps.map((gap) => `- gap: ${gap.message} [${gapName(gap.kind)}]`),
      ...traceQuery(story, ref, source).match(
        ({ lines, data }) => {
          suspects.push(...data);
          return lines;
        },
        ({ message }) => [message],
      ),
    ];
  });
  return { lines, suspects };
}
