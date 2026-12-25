/**
 * What the co-author's `write` takes: a list for each kind of record, each
 * record under its ref with the fields it should have (`./write.ts` works out
 * the commands). Its JSON Schema is sent with every request, so it is kept
 * small: refs and clearing are explained once, in the tool's description.
 *
 * Every ref is written `kind:id`. A field that can only name one kind takes
 * the bare ID as well, since the text of the bible sometimes shows it so. An
 * empty string, or null, clears a field that can be cleared.
 */

import { err, ok } from "neverthrow";
import { ARTICLE_KINDS } from "./metadata";
import { KIND_NAMES, parseRef } from "./refs";
import {
  COUNT_DIRECTIONS,
  DRIVE_TURN_HOWS,
  GAP_KINDS,
  KNOWLEDGE_HOWS,
  type Ref,
  type RefKind,
  WORLD_ENTITY_KINDS,
} from "./story";
import {
  array,
  boolean,
  convert,
  either,
  type Infer,
  integer,
  nullable,
  number,
  object,
  oneOf,
  type Schema,
  string,
} from "./tool-schema";
import { gapFrom, positionFrom } from "./when";

/** What `write` names besides the records a `Ref` does. */
export type ContainerKind = "book" | "chapter" | "folder";
export type WriteKind = RefKind | ContainerKind;

const CONTAINERS = ["book", "chapter", "folder"] as const;
export const isContainer = (kind: string): kind is ContainerKind =>
  CONTAINERS.some((k) => k === kind);

/** `actor`, `open-question`: a kind as a ref writes it. */
export const kindName = (kind: WriteKind): string =>
  isContainer(kind) ? kind : KIND_NAMES[kind];

const NAMES = new Set<string>([...Object.values(KIND_NAMES), ...CONTAINERS]);

/** The ref of a record or a container, as text. */
export const nameOf = (kind: WriteKind, id: string) =>
  `${kindName(kind)}:${id}`;

/** An ID of one kind, from its ref or on its own. */
export const idOf = (kind: WriteKind): Schema<string> =>
  convert(string(), (text) => {
    const colon = text.indexOf(":");
    const prefix = text.slice(0, colon);
    const wanted = kindName(kind);
    if (colon !== -1 && prefix !== wanted && NAMES.has(prefix))
      return err(`must be ${wanted}:id, not "${text}"`);
    const id = prefix === wanted ? text.slice(colon + 1) : text;
    return id.trim() === "" ? err(`must be ${wanted}:id`) : ok(id);
  });

/** Any record's ref. Words in its place are the likeliest mistake. */
const anyRef: Schema<Ref> = convert(string("A ref"), (text) =>
  parseRef(text).mapErr((message) =>
    /^[a-z-]+:\S/.test(text)
      ? message
      : `"${text}" is not a ref. Write it as a record in this call, such as a fact, and give that one's ref here.`,
  ),
);

export type CandidateRef = Extract<Ref, { kind: "candidate" }>;
const candidateRef: Schema<CandidateRef> = convert(
  string("candidate:question-id/its-id"),
  (text) =>
    parseRef(text)
      .mapErr(() => undefined)
      .andThen((ref) => (ref.kind === "candidate" ? ok(ref) : err(undefined)))
      .mapErr(
        () =>
          `must be candidate:question-id/its-id, under the open question it answers, not "${text}"`,
      ),
);

/** The value, or null for an empty string or null, which clear the field. */
const clearable = <T>(base: Schema<T>): Schema<T | null> => ({
  json: base.json,
  parse: (value, path) =>
    value === null || value === "" ? ok(null) : base.parse(value, path),
});

const text = string();
const texts = array(text);
const clearableText = clearable(text);
const event = idOf("event");
const events = array(event);
const actors = array(idOf("actor"));
const refs = array(anyRef);
const during = { since: clearable(event), until: clearable(event) };

const article = {
  notes: text,
  summary: clearableText,
  aliases: texts,
  tags: texts,
  status: clearableText,
  folder: clearable(idOf("folder")),
};

const craft = {
  summary: clearableText,
  genre: clearableText,
  style: clearableText,
  tense: clearableText,
  pov: clearableText,
  eraNotes: clearableText,
};

const container = {
  title: text,
  synopsis: text,
  notes: text,
  status: clearableText,
  wordTarget: nullable(integer()),
};

/** A place in the telling: right after a sibling, or first. */
const after = (kind: WriteKind, joins: string) =>
  string(`A ${kind}, or "start". Alone, it also joins that one's ${joins}`);

const when = convert(
  object(
    {
      start: string(
        '1954, 1954-10, 1954-10-12 or "1954-10-12 21:00". Years before year 0 are negative: -1000. Say in the world\'s eraNotes what year 0 is',
      ),
    },
    {
      end: text,
      precision: string('Your words on how exact it is: "roughly"'),
    },
  ),
  positionFrom,
);

const order = convert(
  object(
    {
      relation: oneOf(["before", "after", "during", "simultaneous"]),
      event,
    },
    { gap: string("How long: 3d, 2w, 4mo, 1.5y"), tolerance: text },
  ),
  ({ relation, event, ...rest }) =>
    gapFrom(rest).map((duration) => ({
      relation,
      event,
      ...(duration === undefined ? {} : { duration }),
    })),
);

const threshold = either(number(), oneOf(["more_than_half"]));

/** `drive-without-origin`, as `check` prints it, or with underscores. */
const gap = convert(string("As check names it"), (name) => {
  const found = GAP_KINDS.find((k) => k === name.replaceAll("-", "_"));
  return found === undefined
    ? err(`must be a gap as check names it, not "${name}"`)
    : ok(found);
});

export const WRITE_FIELDS = {
  world: object({}, { premise: text, ...craft }),
  folders: array(
    object(
      { ref: idOf("folder") },
      {
        name: text,
        parent: clearable(idOf("folder")),
        description: clearableText,
        defaultKind: clearable(oneOf(ARTICLE_KINDS)),
      },
    ),
  ),
  actors: array(
    object(
      { ref: idOf("actor") },
      {
        name: text,
        kind: oneOf(
          ["person", "organization"],
          "person is any being that acts: an AI or a god too",
        ),
        ...article,
        memberOf: array(object({ group: idOf("actor") }, during)),
      },
    ),
  ),
  entities: array(
    object(
      { ref: idOf("entity") },
      { name: text, kind: oneOf(WORLD_ENTITY_KINDS), ...article },
    ),
  ),
  objects: array(object({ ref: idOf("object") }, { name: text, ...article })),
  events: array(
    object(
      { ref: event },
      {
        label: text,
        summary: string("What really happened"),
        when: nullable(when),
        who: array(object({ ref: anyRef, role: text })),
        causes: events,
        order: array(order),
      },
    ),
  ),
  drives: array(
    object(
      { ref: idOf("drive") },
      {
        actor: clearable(idOf("actor")),
        want: text,
        stakes: text,
        method: text,
        origins: events,
        relations: array(
          object({
            drive: idOf("drive"),
            type: oneOf(["opposes", "allies", "competes"]),
          }),
        ),
        turns: array(
          object(
            { how: oneOf(DRIVE_TURN_HOWS) },
            { at: event, into: idOf("drive"), note: text },
          ),
        ),
      },
    ),
  ),
  facts: array(object({ ref: idOf("fact") }, { text, about: refs })),
  versions: array(
    object({ ref: idOf("version") }, { event, text, by: actors }),
  ),
  knowledge: array(
    object(
      { ref: idOf("knowledge") },
      {
        actor: idOf("actor"),
        how: oneOf(KNOWLEDGE_HOWS),
        what: anyRef,
        ...during,
      },
    ),
  ),
  counts: array(
    object(
      { ref: idOf("count") },
      {
        label: text,
        notes: text,
        total: nullable(number()),
        of: clearable(idOf("count")),
        threshold: nullable(threshold),
        direction: clearable(oneOf(COUNT_DIRECTIONS)),
        values: array(object({ at: event, value: number() }, { note: text })),
      },
    ),
  ),
  openQuestions: array(
    object(
      { ref: idOf("openQuestion") },
      {
        question: text,
        about: refs,
        conflict: boolean(),
        answer: clearable(candidateRef),
        leftOpen: clearableText,
      },
    ),
  ),
  candidates: array(
    object(
      { ref: candidateRef },
      { answer: text, touches: refs, rejected: clearableText },
    ),
  ),
  books: array(
    object(
      { ref: idOf("book") },
      { ...container, ...craft, after: string('A book, or "start"') },
    ),
  ),
  chapters: array(
    object(
      { ref: idOf("chapter") },
      {
        ...container,
        book: clearable(idOf("book")),
        after: after("chapter", "book"),
      },
    ),
  ),
  scenes: array(
    object(
      { ref: idOf("scene") },
      {
        title: text,
        summary: text,
        book: clearable(idOf("book")),
        chapter: clearable(idOf("chapter")),
        after: after("scene", "chapter"),
        actors,
        viewpoint: clearable(idOf("actor")),
        depicts: events,
        pressures: array(idOf("drive")),
        reveals: refs,
        implies: refs,
        withholds: refs,
        plants: refs,
        paysOff: refs,
        tags: texts,
        status: clearableText,
      },
    ),
  ),
  readerQuestions: array(
    object(
      { ref: idOf("readerQuestion") },
      {
        question: text,
        opensAt: clearable(idOf("scene")),
        answeredAt: clearable(idOf("scene")),
      },
    ),
  ),
  deliberateGaps: array(
    object({ gap, reason: clearableText }, { ref: anyRef }),
  ),
};

export const WRITE = object({}, WRITE_FIELDS);

export type WriteArgs = Infer<typeof WRITE>;
/** One record of a list `write` takes. */
export type Written<K extends keyof WriteArgs> =
  NonNullable<WriteArgs[K]> extends readonly (infer R)[] ? R : never;
