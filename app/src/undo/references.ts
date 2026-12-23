/**
 * What a stored story record points at, as the IDs of other story records and
 * of documents. A story with a dangling reference still loads (`story/story.ts`),
 * so undo asks here before it takes away something later work uses.
 */
import type { JsonValue } from "../storage/types";
import { type StoryRecordKind, storyRecordId } from "../story/store";
import { REF_KINDS } from "../story/story";
import { sceneOfEvent, WORLD_FRAME } from "../time/timeline";

type Fields = { readonly [key: string]: JsonValue };

export interface StoryRow {
  readonly id: string;
  readonly kind: string;
  readonly data: JsonValue;
}

/** Fields that hold an ID or a list of IDs, by the kind of record they name. */
export const ID_FIELDS: Readonly<
  Record<string, Readonly<Record<string, StoryRecordKind>>>
> = {
  actor: { folderId: "folder" },
  object: { folderId: "folder" },
  entity: { folderId: "folder" },
  drive: { actorId: "actor", origins: "event" },
  readerQuestion: { opensAt: "scene", answeredAt: "scene" },
  scene: {
    actors: "actor",
    viewpoint: "actor",
    bookId: "book",
    chapterId: "chapter",
    depicts: "event",
    pressures: "drive",
  },
  chapter: { bookId: "book" },
  cause: { cause: "event", effect: "event" },
  version: { event: "event", by: "actor" },
  knowledge: { actor: "actor", since: "event", until: "event" },
  participant: { event: "event" },
  membership: {
    member: "actor",
    group: "actor",
    since: "event",
    until: "event",
  },
  folder: { parentId: "folder" },
  position: { event: "event", frame: "frame" },
  constraint: { a: "event", b: "event" },
  placement: { scene: "scene" },
  frame: { reference: "frame" },
  correspondence: { frame: "frame", from: "event", to: "event" },
  follow: { frame: "frame" },
  reveal: { scene: "scene", since: "event" },
};

/** The same, for the objects some records list. */
export const NESTED: Readonly<
  Record<
    string,
    Readonly<Record<string, Readonly<Record<string, StoryRecordKind>>>>
  >
> = {
  drive: {
    relations: { to: "drive" },
    turns: { at: "event", into: "drive" },
  },
  count: { values: { at: "event" } },
  placement: { constraints: { event: "event" } },
};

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

/** The story records `row` names. It never names itself. */
export function referencesOf(row: StoryRow): ReadonlySet<string> {
  const found = new Set<string>();
  const add = (kind: StoryRecordKind, id: JsonValue) => {
    if (typeof id !== "string") return;
    const at = target(kind, id);
    if (at !== null && at !== row.id) found.add(at);
  };
  const fields = (
    data: Fields,
    names: Readonly<Record<string, StoryRecordKind>>,
  ) => {
    for (const [name, kind] of Object.entries(names))
      for (const id of items(data[name])) add(kind, id);
  };
  /** Refs (`{kind, id}`) wherever a record holds them. */
  const refs = (value: JsonValue) => {
    if (Array.isArray(value)) for (const item of value) refs(item);
    else if (isFields(value)) {
      const { kind, id, questionId } = value;
      if (kind === "candidate" && typeof questionId === "string")
        add("openQuestion", questionId);
      else if (typeof kind === "string" && isRefKind(kind) && id !== undefined)
        add(kind as StoryRecordKind, id);
      for (const item of Object.values(value))
        if (item !== undefined) refs(item);
    }
  };
  const { kind, data } = row;
  if (!isFields(data)) return found;
  fields(data, ID_FIELDS[kind] ?? {});
  for (const [list, names] of Object.entries(NESTED[kind] ?? {}))
    for (const item of items(data[list]))
      if (isFields(item)) fields(item, names);
  if (kind === "trash" && typeof data.kind === "string") {
    if (data.kind !== "document")
      add(data.kind as StoryRecordKind, data.id ?? null);
  } else if (kind === "alias" && typeof data.kind === "string") {
    // The one it goes to; the other no longer exists.
    add(data.kind as StoryRecordKind, data.to ?? null);
  } else {
    // An entity's own `kind` and `id` read as a ref only at the top level.
    for (const value of Object.values(data))
      if (value !== undefined) refs(value);
  }
  return found;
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
