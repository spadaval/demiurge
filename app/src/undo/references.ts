/**
 * What a stored story record points at. A story with a dangling reference
 * still loads (`story/story.ts`), so undo asks here before it takes away
 * something later work uses.
 *
 * `RULES` says what every field that could hold an ID is. It is checked
 * against the record types, so a new field that nobody has classified here
 * doesn't compile.
 */
import type { JsonValue } from "../storage/types";
import type { Book, Chapter } from "../story/containers";
import type { EraConfig } from "../story/eras";
import type { AuthoredTimes, CraftMetadata } from "../story/metadata";
import { type StoryRecordKind, storyRecordId } from "../story/store";
import {
  type Actor,
  type ArticleAlias,
  type Beat,
  type Cause,
  type Count,
  type DeliberateGap,
  type Drive,
  type EntityState,
  type Etude,
  type EtudeLink,
  type Fact,
  type Knowledge,
  type Membership,
  type OpenQuestion,
  type Participant,
  REF_KINDS,
  type ReaderQuestion,
  type Ref,
  type Relationship,
  type Scene,
  type Story,
  type StoryObject,
  type StoryRule,
  type Version,
  type WikiFolder,
  type WorldEntity,
} from "../story/story";
import type { TrashTarget } from "../story/trash";
import {
  type Constraint,
  type Correspondence,
  type FactRef,
  type Following,
  type Frame,
  type Position,
  type Reveal,
  type ScenePlacement,
  sceneOfEvent,
  type TimeEvent,
  type Timeline,
  WORLD_FRAME,
} from "../time/timeline";

import type { Authority } from "../world/facts";

type Fields = { readonly [key: string]: JsonValue };

export interface StoryRow {
  readonly id: string;
  readonly kind: string;
  readonly data: JsonValue;
}

/** What `storyToRecords` stores under each kind. */
interface RecordData {
  story: Pick<Story, "version" | "premise">;
  worldMetadata: CraftMetadata & AuthoredTimes;
  trash: TrashTarget;
  scratchpad: NonNullable<Story["scratchpad"]>;
  eraConfig: EraConfig;
  actor: Actor;
  drive: Drive;
  fact: Fact;
  readerQuestion: ReaderQuestion;
  scene: Scene;
  beat: Beat;
  rule: StoryRule;
  sceneOrder: string[];
  book: Book;
  chapter: Chapter;
  openQuestion: OpenQuestion;
  cause: Cause;
  deliberateGap: DeliberateGap;
  version: Version;
  knowledge: Knowledge;
  object: StoryObject;
  participant: Participant;
  count: Count;
  membership: Membership;
  relationship: Relationship;
  entityState: EntityState;
  etude: Etude;
  etudeLink: EtudeLink;
  entity: WorldEntity;
  folder: WikiFolder;
  wikiSeeded: true;
  migratedEntry: string;
  alias: ArticleAlias;
  timeline: Pick<Timeline, "version" | "worldUnit">;
  event: TimeEvent;
  position: Position;
  constraint: Constraint;
  placement: ScenePlacement;
  frame: Frame;
  correspondence: Correspondence;
  follow: Following;
  reveal: Reveal;
}

/** What a string, or each string of a list, is. */
type IdRule =
  /** The ID of a record of this kind. */
  | StoryRecordKind
  /** The ID of a record of the kind its neighbour `kind` names. */
  | "byKind"
  /** A document or world entry. */
  | "document"
  /** The document that is the record's own prose (`documentOf`). */
  | "prose"
  /** One of the same question's candidates. */
  | "candidate"
  /** Words, or something else that names no record. */
  | "text";

type Item<T> =
  NonNullable<T> extends readonly (infer Each)[]
    ? NonNullable<Each>
    : NonNullable<T>;

/** Whether it could name something. A number or a fixed set of words can't. */
type CanName<T> = [T] extends [string]
  ? string extends T
    ? true
    : false
  : [T] extends [object | string]
    ? true
    : false;

type RuleFor<T> = [T] extends [string]
  ? IdRule
  : [T] extends [Ref | string]
    ? "ref"
    : [T] extends [FactRef]
      ? "fact"
      : [T] extends [Authority]
        ? "authority"
        : {
            readonly [Field in keyof T as CanName<Item<T[Field]>> extends true
              ? Field
              : never]-?: RuleFor<Item<T[Field]>>;
          };

/** As `RULES` reads when its record's type no longer matters. */
type Rule =
  | IdRule
  | "ref"
  | "fact"
  | "authority"
  | { readonly [field: string]: Rule };

const CRAFT = {
  summary: "text",
  genre: "text",
  style: "text",
  tense: "text",
  pov: "text",
  eraNotes: "text",
} as const;
const ARTICLE = {
  id: "text",
  name: "text",
  notes: "text",
  documentId: "prose",
  folderId: "folder",
  summary: "text",
  aliases: "text",
  tags: "text",
  status: "text",
} as const;
const CONTAINER = {
  id: "text",
  title: "text",
  synopsis: "text",
  notes: "text",
  status: "text",
  beforeSceneId: "scene",
} as const;
const DURATION = { frame: "frame" } as const;

const TYPED_RULES: {
  readonly [Kind in StoryRecordKind]: CanName<
    Item<RecordData[Kind]>
  > extends true
    ? RuleFor<Item<RecordData[Kind]>>
    : null;
} = {
  story: { premise: "text" },
  worldMetadata: CRAFT,
  trash: { id: "byKind", documentId: "prose" },
  // Its one document has a fixed ID, and is never unmade.
  scratchpad: {},
  // Eras are named by nobody: a stored time is a number.
  eraConfig: { eras: { id: "text", label: "text", name: "text" } },
  actor: ARTICLE,
  object: ARTICLE,
  entity: ARTICLE,
  drive: {
    id: "text",
    actorId: "actor",
    want: "text",
    stakes: "text",
    method: "text",
    origins: "event",
    relations: { to: "drive" },
    turns: { at: "event", into: "drive", note: "text" },
  },
  fact: { id: "text", text: "text", about: "ref" },
  readerQuestion: {
    id: "text",
    question: "text",
    opensAt: "scene",
    answeredAt: "scene",
  },
  scene: {
    id: "text",
    title: "text",
    summary: "text",
    actors: "actor",
    viewpoint: "actor",
    documentId: "prose",
    bookId: "book",
    chapterId: "chapter",
    depicts: "event",
    pressures: "drive",
    reveals: "ref",
    implies: "ref",
    withholds: "ref",
    plants: "ref",
    paysOff: "ref",
    reliesOn: "ref",
    // Its beats are kept by their own records. It only puts them in order.
    beats: "text",
    tags: "text",
    status: "text",
  },
  beat: {
    id: "text",
    sceneId: "scene",
    name: "text",
    summary: "text",
    purpose: "text",
    learns: "text",
    holdsBack: "text",
    depicts: "event",
    pressures: "drive",
    reveals: "ref",
    implies: "ref",
    withholds: "ref",
    plants: "ref",
    paysOff: "ref",
    reliesOn: "ref",
  },
  // Its code names records in words of its own, and only reads them.
  rule: {
    id: "text",
    name: "text",
    description: "text",
    code: "text",
    tags: "text",
  },
  // Its scenes are kept by their own records. It only puts them in order.
  sceneOrder: "text",
  book: { ...CRAFT, ...CONTAINER },
  chapter: { ...CONTAINER, bookId: "book" },
  openQuestion: {
    id: "text",
    question: "text",
    about: "ref",
    candidates: {
      id: "text",
      answer: "text",
      touches: "ref",
      rejected: "text",
    },
    answer: "candidate",
    leftOpen: "text",
    // Kept as it read, whether or not its candidates are still there.
    superseded: { candidate: "text", answer: "text", by: "text" },
  },
  cause: { cause: "event", effect: "event" },
  deliberateGap: { ref: "ref", reason: "text" },
  version: { id: "text", event: "event", text: "text", by: "actor" },
  knowledge: {
    id: "text",
    actor: "actor",
    what: "ref",
    since: "event",
    until: "event",
  },
  participant: { event: "event", who: "ref", role: "text" },
  relationship: {
    id: "text",
    from: "ref",
    to: "ref",
    kind: "text",
    inverseKind: "text",
    note: "text",
    since: "event",
    until: "event",
  },
  entityState: {
    id: "text",
    subject: "ref",
    attribute: "text",
    event: "event",
    value: "ref",
    note: "text",
  },
  etude: {
    id: "text",
    title: "text",
    summary: "text",
    since: "event",
    until: "event",
    trajectory: "text",
  },
  etudeLink: { etudeId: "etude", target: "ref" },
  count: {
    about: "ref",
    id: "text",
    label: "text",
    notes: "text",
    of: "count",
    values: { at: "event", note: "text" },
  },
  membership: {
    id: "text",
    member: "actor",
    group: "actor",
    since: "event",
    until: "event",
  },
  folder: {
    id: "text",
    name: "text",
    parentId: "folder",
    description: "text",
  },
  wikiSeeded: null,
  // The document is only noted as dealt with.
  migratedEntry: "text",
  // Goes to `to`. `from` no longer exists.
  alias: { from: "text", to: "byKind" },
  timeline: { worldUnit: "text" },
  event: {
    id: "text",
    label: "text",
    summary: "text",
    parentEventId: "event",
    tags: "text",
    location: "ref",
  },
  position: {
    event: "event",
    frame: "frame",
    precision: "text",
    authority: "authority",
  },
  constraint: {
    id: "text",
    a: "event",
    b: "event",
    duration: DURATION,
    authority: "authority",
  },
  placement: {
    scene: "scene",
    constraints: { event: "event", duration: DURATION },
    authority: "authority",
  },
  frame: { id: "text", label: "text", unit: "text", reference: "frame" },
  correspondence: {
    id: "text",
    frame: "frame",
    from: "event",
    to: "event",
    authority: "authority",
  },
  follow: { entity: "document", frame: "frame" },
  reveal: {
    id: "text",
    scene: "scene",
    entry: "document",
    fact: "fact",
    since: "event",
    authority: "authority",
  },
};
const RULES: Readonly<Record<string, Rule | null>> = TYPED_RULES;

/** Rules that aren't a kind of record. */
const NO_KIND: ReadonlySet<string> = new Set([
  "byKind",
  "document",
  "prose",
  "candidate",
  "text",
  "ref",
  "fact",
  "authority",
] satisfies Rule[]);

/** The kind of record each field names, in one field of a record or in all. */
export function idKinds(
  kind: string,
  field?: string,
): Readonly<Record<string, string>> {
  const found: Record<string, string> = {};
  const read = (name: string, rule: Rule | undefined) => {
    if (typeof rule === "object")
      for (const [inner, item] of Object.entries(rule)) read(inner, item);
    else if (rule !== undefined && !NO_KIND.has(rule)) found[name] = rule;
  };
  const rule = RULES[kind] ?? undefined;
  if (field === undefined || typeof rule !== "object") read("", rule);
  else read(field, rule[field]);
  return found;
}

const isFields = (value: JsonValue | undefined): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const items = (value: JsonValue | undefined): readonly JsonValue[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

const isRefKind = (kind: string) =>
  (REF_KINDS as readonly string[]).includes(kind);

/** The record ID `kind:id` names; null for what isn't a record of its own. */
function target(kind: StoryRecordKind, id: string): string | null {
  if (kind === "frame" && id === WORLD_FRAME) return null;
  // A scene's event isn't stored: it exists while the scene does.
  const scene = kind === "event" ? sceneOfEvent(id) : undefined;
  return scene === undefined
    ? storyRecordId(kind, id)
    : storyRecordId("scene", scene);
}

const candidateId = (question: string, id: string) =>
  `${storyRecordId("openQuestion", question)}/candidate/${encodeURIComponent(id)}`;

/** What others can name `row` by: itself, and what is only a part of it. */
export function namesOf({ id, kind, data }: StoryRow): readonly string[] {
  if (kind !== "openQuestion" || !isFields(data)) return [id];
  return [
    id,
    ...items(data.candidates).flatMap((each) =>
      isFields(each) && typeof each.id === "string"
        ? [candidateId(String(data.id), each.id)]
        : [],
    ),
  ];
}

export interface References {
  /** Names of story records and of what is in them (`namesOf`). */
  readonly records: ReadonlySet<string>;
  /** Documents and world entries, other than the record's own prose. */
  readonly documents: ReadonlySet<string>;
}

/** What `row` names. It never names itself. */
export function referencesOf(row: StoryRow): References {
  const records = new Set<string>();
  const documents = new Set<string>();
  const add = (kind: StoryRecordKind, id: JsonValue | undefined) => {
    if (typeof id !== "string") return;
    const at = target(kind, id);
    if (at !== null && at !== row.id) records.add(at);
  };
  const addRef = (ref: JsonValue) => {
    if (!isFields(ref)) return;
    const { kind, id, questionId, sceneId } = ref;
    if (kind === "candidate" && typeof questionId === "string") {
      add("openQuestion", questionId);
      if (typeof id === "string") records.add(candidateId(questionId, id));
    } else if (
      kind === "beat" &&
      typeof sceneId === "string" &&
      typeof id === "string"
    ) {
      const at = storyRecordId("beat", sceneId, id);
      if (at !== row.id) records.add(at);
    } else if (typeof kind === "string" && isRefKind(kind))
      add(kind as StoryRecordKind, id);
  };
  const read = (value: JsonValue | undefined, rule: Rule, beside: Fields) => {
    for (const item of items(value)) {
      if (typeof rule === "object") {
        if (isFields(item))
          for (const [field, inner] of Object.entries(rule))
            read(item[field], inner, item);
      } else if (rule === "ref") addRef(item);
      else if (rule === "fact") {
        if (isFields(item) && typeof item.target === "string")
          documents.add(item.target);
      } else if (
        typeof item !== "string" ||
        rule === "text" ||
        rule === "authority"
      )
        continue;
      else if (rule === "document") documents.add(item);
      else if (rule === "candidate")
        records.add(candidateId(String(beside.id), item));
      else if (rule === "byKind") {
        if (beside.kind !== "document")
          add(beside.kind as StoryRecordKind, item);
      } else if (rule !== "prose") add(rule, item);
    }
  };
  const rule = RULES[row.kind];
  if (rule) read(row.data, rule, isFields(row.data) ? row.data : {});
  return { records, documents };
}

/** The document a record's prose is, or that it reserves in Trash. */
export function documentOf(row: StoryRow): string | null {
  const { kind, data } = row;
  if (!isFields(data)) return null;
  if (kind === "trash" && data.kind === "document")
    return typeof data.id === "string" ? data.id : null;
  return typeof data.documentId === "string" ? data.documentId : null;
}

/** The records whose prose a document is; a Trash marker only reserves it. */
export const ownsDocument = (row: StoryRow, document: string) =>
  row.kind !== "trash" && documentOf(row) === document;
