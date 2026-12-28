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

import { err, ok, type Result } from "neverthrow";
import type { JsonObject, JsonValue } from "../llm/types";
import { ERA_DIRECTIONS } from "./eras";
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
import { checkWhen, gapFrom } from "./when";
import { isWorldKind, type WorldKind } from "./world-refs";

/** What `write` names besides the records a `Ref` does. */
export type ContainerKind = "book" | "chapter" | "folder";
export type WriteKind = RefKind | ContainerKind | WorldKind;

const CONTAINERS = ["book", "chapter", "folder"] as const;
export const isContainer = (kind: string): kind is ContainerKind =>
  CONTAINERS.some((k) => k === kind);

/** `actor`, `open-question`: a kind as a ref writes it. */
export const kindName = (kind: WriteKind): string =>
  isContainer(kind) || isWorldKind(kind) ? kind : KIND_NAMES[kind];

/** The ref of a record or a container, as text. */
export const nameOf = (kind: WriteKind, id: string) =>
  `${kindName(kind)}:${id}`;

/** `Mara Vance` as an ID: `mara-vance`. */
export const idLike = (words: string) =>
  words
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 4)
    .join("-");

/**
 * An ID of one kind, from its ref or on its own. An ID with a colon in it
 * has to be given as a ref, since `person:mara` is a wrong kind and no ID.
 */
export const idOf = (kind: WriteKind, description?: string): Schema<string> =>
  convert(string(description), (text) => {
    const colon = text.indexOf(":");
    const prefix = text.slice(0, colon);
    const wanted = kindName(kind);
    if (colon !== -1 && prefix !== wanted)
      return err(`must be ${wanted}:id, not "${text}"`);
    const id = text.slice(colon + 1);
    if (id.trim() === "") return err(`must be ${wanted}:id`);
    return /\s/.test(id)
      ? err(
          `must be ${wanted}:id, with no spaces, not "${text}". For a new one, make up a short ID, such as ${wanted}:${idLike(id)}, and write the record under it in this call.`,
        )
      : ok(id);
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

export type BeatRef = Extract<Ref, { kind: "beat" }>;
const beatRef = (description?: string): Schema<BeatRef> =>
  convert(string(description), (text) =>
    parseRef(text)
      .mapErr(() => undefined)
      .andThen((ref) => (ref.kind === "beat" ? ok(ref) : err(undefined)))
      .mapErr(
        () =>
          `must be beat:scene-id/its-id, under the scene it is a step of, not "${text}"`,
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
const actors = array(idOf("actor", "actor ref"));
const refs = array(anyRef);
const during = { since: clearable(event), until: clearable(event) };

const article = {
  notes: text,
  body: text,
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
const after = (kind: ContainerKind | "scene", joins = "") =>
  convert(string(`A ${kind}, or "start"${joins}`), (text) =>
    text === "start"
      ? ok(text)
      : text === ""
        ? err(
            `can't be cleared: give ${kindName(kind)}:id, or "start" for first`,
          )
        : idOf(kind)
            .parse(text, "")
            .map((id) => nameOf(kind, id)),
  );

/** Kept as text: a year can be in an era that this same call names. */
const when = convert(
  object(
    {
      start: string(
        '1954, 1954-10, 1954-10-12 or "1954-10-12 21:00". Before year 0 is negative: -1000. With world.eras, 312 BT or 312-10-04 BT too',
      ),
    },
    {
      end: text,
      precision: string('Your words on how exact it is: "roughly"'),
    },
  ),
  checkWhen,
);

/** Known by its label: nothing links to an era, so its ID isn't asked for. */
const era = object(
  {
    label: string("BT"),
    name: string("Before Tide"),
    direction: oneOf(ERA_DIRECTIONS),
    epoch: integer("Its year 0, as a plain year. From 0, 14 BT is -14"),
  },
  { present: number("Its year now") },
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
  world: object({}, { premise: text, ...craft, eras: array(era) }),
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
        memberOf: array(
          object({ group: idOf("actor") }, during),
          "Joining or leaving a group belongs here. Give since (joining event ref) and until (leaving event ref) when known.",
        ),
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
        parent: clearable(idOf("event", "The larger event")),
        who: array(object({ ref: anyRef, role: text })),
        causes: events,
        order: array(order),
        tags: texts,
        location: clearable(anyRef),
        canon: boolean("Fixed: it has to happen"),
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
        origins: array(idOf("event", "event ref")),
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
  relationships: array(
    object(
      { ref: idOf("relationship") },
      {
        from: anyRef,
        to: anyRef,
        kind: text,
        inverseKind: clearableText,
        note: text,
        ...during,
      },
    ),
  ),
  entityStates: array(
    object(
      {
        subject: anyRef,
        attribute: text,
        value: either(
          convert(
            string("ref or text"),
            (value): Result<string | Ref, string> =>
              /^[a-z-]+:\S+$/.test(value) ? parseRef(value) : ok(value),
          ),
          convert(object({ text }), (literal) => ok(literal.text)),
        ),
      },
      { id: text, event: clearable(event), note: clearableText },
    ),
  ),
  etudes: array(
    object(
      { ref: idOf("etude") },
      {
        title: text,
        summary: text,
        scope: oneOf(["world", "story"]),
        ...during,
        outcome: clearable(oneOf(["resolved", "abandoned"])),
        trajectory: clearable(string("how it goes if nobody steps in")),
      },
    ),
  ),
  etudeLinks: array(
    object({ etude: idOf("etude"), target: anyRef }, { remove: boolean() }),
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
        about: refs,
        total: nullable(number()),
        of: clearable(idOf("count")),
        threshold: nullable(threshold),
        direction: clearable(oneOf(COUNT_DIRECTIONS)),
        values: array(
          object(
            { at: idOf("event", "event ref"), value: number() },
            { note: text },
          ),
        ),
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
        leftOpen: clearable(
          string("reason only if never answered; omit while open"),
        ),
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
      { ...container, ...craft, after: after("book") },
    ),
  ),
  chapters: array(
    object(
      { ref: idOf("chapter") },
      {
        ...container,
        book: clearable(idOf("book")),
        after: after("chapter", ". Alone, it also joins that one's book"),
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
        after: after("scene", ". Alone, it also joins that one's chapter"),
        actors,
        viewpoint: clearable(idOf("actor", "actor ref")),
        depicts: array(idOf("event", "event ref")),
        pressures: array(idOf("drive", "drive ref")),
        reveals: refs,
        implies: refs,
        withholds: refs,
        plants: refs,
        paysOff: refs,
        reliesOn: refs,
        tags: texts,
        status: clearableText,
      },
    ),
  ),
  beats: array(
    object(
      { ref: beatRef("beat:scene-id/its-id") },
      {
        name: text,
        after: convert(
          string('beat ref or "start"'),
          (text): Result<BeatRef | "start", string> =>
            text === "start"
              ? ok(text)
              : beatRef()
                  .parse(text, "")
                  .mapErr(
                    () => `must be beat:scene-id/its-id, or "start" for first`,
                  ),
        ),
        summary: text,
        purpose: text,
        learns: clearable(string("by the reader")),
        holdsBack: clearableText,
        flashback: boolean(),
        depicts: array(idOf("event", "event ref")),
        pressures: array(idOf("drive", "drive ref")),
        reveals: refs,
        implies: refs,
        withholds: refs,
        plants: refs,
        paysOff: refs,
        reliesOn: refs,
      },
    ),
  ),
  rules: array(
    object(
      { ref: idOf("rule", "rule:id") },
      {
        name: text,
        description: text,
        code: text,
        enabled: boolean(),
        tags: texts,
      },
    ),
  ),
  readerQuestions: array(
    object(
      { ref: idOf("readerQuestion") },
      {
        question: text,
        opensAt: clearable(idOf("scene", "scene ref")),
        answeredAt: clearable(idOf("scene", "scene ref")),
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

/**
 * Keep the nested JSON schema for the most common linked writes. For other
 * lists give the model the same fields as a compact type signature. Generate
 * these from the parser, including nested required keys and enum choices,
 * so adding a field cannot leave it out of the instructions.
 */
function signature(value: JsonValue | undefined): string {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Missing write field schema");
  const { type, description, properties, required } = value;
  if (Array.isArray(value.anyOf)) return value.anyOf.map(signature).join("|");
  if (Array.isArray(value.enum)) return value.enum.join("|");
  if (type === "array") return `[${signature(value.items) || "string"}]`;
  if (
    type === "object" &&
    properties &&
    typeof properties === "object" &&
    Array.isArray(required)
  ) {
    const fields = Object.entries(properties).map(([name, field]) => {
      const shape = signature(field);
      return (
        name + (required.includes(name) ? "!" : "") + (shape ? `:${shape}` : "")
      );
    });
    return `{${fields.join(", ")}}`;
  }
  if (description && type !== "string") return `${type} (${description})`;
  return String(description ?? (type === "string" ? "" : type));
}

export function compactWriteSchema(): JsonObject {
  const properties: JsonObject = {};
  for (const [key, { json }] of Object.entries(WRITE_FIELDS)) {
    if (["actors", "events", "knowledge", "facts"].includes(key)) {
      properties[key] = json;
    } else if (json.type === "array") {
      properties[key] = {
        type: "array",
        items: { type: "object", description: signature(json.items) },
      };
    } else {
      properties[key] = { type: "object", description: signature(json) };
    }
  }
  return { type: "object", properties };
}
