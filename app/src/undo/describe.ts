/**
 * Says in words what a recorded change did: the line after an agent run, each
 * part before and after, and what an undo left as it is.
 *
 * Names come from the records as they are now, and from the log for those
 * that are gone.
 */
import type { HistoryEntry, LoggedCollectionName } from "../storage/change-log";
import type { JsonValue, StoredDocument } from "../storage/types";
import { WORLD_ENTITY_KIND_WORDS, type WorldEntityKind } from "../story/story";
import { sceneOfEvent } from "../time/timeline";
import { changedRecords, type Stayed, samePart } from "./plan";
import { ID_FIELDS, NESTED, ownsDocument, type StoryRow } from "./references";

/** One part of a record. A null side means it wasn't there. */
export interface ShownPart {
  readonly key: string;
  /** Null when the record has only this to show. */
  readonly label: string | null;
  readonly before: string | null;
  readonly after: string | null;
}

export interface ShownRecord {
  readonly key: string;
  readonly name: string;
  /** "Character", "Scene", "Fact". */
  readonly kind: string;
  readonly did: "added" | "removed" | "changed";
  readonly parts: readonly ShownPart[];
}

export interface ShownChange {
  /** "4 articles and 2 scenes". */
  readonly summary: string;
  readonly records: readonly ShownRecord[];
}

/** An older text an undo left out, in words. */
export interface ShownStay {
  readonly name: string;
  readonly kind: string;
  readonly label: string | null;
  /** Why it stayed, as the end of "Mara, Notes: …". */
  readonly why: string;
  readonly older: string | null;
}

export interface Names {
  readonly rows: ReadonlyMap<string, StoryRow>;
  readonly documents: ReadonlyMap<string, Pick<StoredDocument, "title">>;
}

type Fields = { readonly [key: string]: JsonValue };
const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: JsonValue | undefined) =>
  typeof value === "string" ? value.trim() : "";

/** What a record is counted as: one, and several. */
const GROUPS = {
  article: ["article", "articles"],
  scene: ["scene", "scenes"],
  draft: ["draft", "drafts"],
  chapter: ["chapter", "chapters"],
  book: ["book", "books"],
  event: ["event", "events"],
  fact: ["fact", "facts"],
  drive: ["drive", "drives"],
  knowledge: ["knowledge record", "knowledge records"],
  openQuestion: ["open question", "open questions"],
  readerQuestion: ["reader question", "reader questions"],
  version: ["version of an event", "versions of events"],
  membership: ["membership", "memberships"],
  count: ["count", "counts"],
  folder: ["folder", "folders"],
  tree: ["story tree", "story trees"],
  other: ["other record", "other records"],
} as const;
type Group = keyof typeof GROUPS;
/** How many groups the line names before the rest become "other records". */
const NAMED_GROUPS = 4;

const KINDS: Readonly<Record<string, string>> = {
  object: "Object",
  scene: "Scene",
  chapter: "Chapter",
  book: "Book",
  event: "Event",
  fact: "Fact",
  drive: "Drive",
  knowledge: "Knowledge",
  openQuestion: "Open question",
  readerQuestion: "Reader question",
  version: "Version of an event",
  membership: "Membership",
  count: "Count",
  folder: "Folder",
  story: "Story",
  worldMetadata: "Story",
  sceneOrder: "Scene order",
  timeline: "Story time",
  frame: "Time frame",
  correspondence: "Time frame",
  follow: "Time frame",
  position: "Event time",
  constraint: "Event order",
  cause: "Cause",
  participant: "Who was there",
  placement: "Scene time",
  reveal: "Reveal",
  deliberateGap: "Deliberate gap",
  alias: "Merged article",
  trash: "Trash",
};

/** Kept for the app itself. Nobody reading the story would know them. */
const SILENT = new Set(["wikiSeeded", "migratedEntry"]);
/** Written, still empty, with the first thing in a world that needs them. */
const FIRST = new Set(["story", "timeline", "sceneOrder"]);

/** Fields whose name in the record isn't what a writer would call them. */
const LABELS: Readonly<Record<string, string>> = {
  documentId: "Prose",
  folderId: "Folder",
  chapterId: "Chapter",
  bookId: "Book",
  actorId: "Whose",
  parentId: "Inside",
  actors: "Who is in it",
  aliases: "Other names",
  holdsBack: "Holds back",
};
/** Fields that say nothing to a reader, or say it somewhere else. */
const HIDDEN = new Set([
  "id",
  "createdAt",
  "updatedAt",
  "kind",
  "documentId",
  "version",
]);

function fieldLabel(name: string): string {
  const known = LABELS[name];
  if (known !== undefined) return known;
  const words = name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const rowId = (kind: string, id: string) => `${kind}/${encodeURIComponent(id)}`;

/** A record as the log has it: every part the change touched, laid over it. */
function rowFromLog(
  key: string,
  parts: ReadonlyMap<string, JsonValue>,
  now: StoryRow | undefined,
): StoryRow {
  const fields = [...parts].flatMap(([part, value]) =>
    part.startsWith("data:") ? [[part.slice("data:".length), value]] : [],
  );
  return {
    id: key,
    kind: key.split("/")[0] ?? "",
    data:
      now === undefined
        ? (parts.get("data") ?? Object.fromEntries(fields))
        : isFields(now.data)
          ? { ...Object.fromEntries(fields), ...now.data }
          : now.data,
  };
}

/** The names of things, whether or not they are still there. */
function createNaming({ rows, documents }: Names) {
  const row = (kind: string, id: JsonValue | undefined): string => {
    if (typeof id !== "string") return "";
    const scene = kind === "event" ? sceneOfEvent(id) : undefined;
    const found = rows.get(
      scene === undefined ? rowId(kind, id) : rowId("scene", scene),
    );
    return found ? nameOf(found) : `something removed since`;
  };
  const ref = (value: JsonValue | undefined, depth = 0): string => {
    if (!isFields(value) || typeof value.kind !== "string") return "";
    if (value.kind === "candidate")
      return row("openQuestion", value.questionId);
    if (value.kind === "document")
      return documents.get(textOf(value.id))?.title ?? "";
    return depth > 2 ? "" : row(value.kind, value.id);
  };
  const document = (id: string) => {
    for (const candidate of rows.values())
      if (ownsDocument(candidate, id)) return nameOf(candidate);
    return documents.get(id)?.title || "Untitled";
  };
  const nameOf = ({ kind, data }: StoryRow): string => {
    if (!isFields(data)) return KINDS[kind] ?? "Record";
    switch (kind) {
      case "scene":
        return (
          textOf(data.title) ||
          (documents.get(textOf(data.documentId))?.title ?? "") ||
          "Untitled scene"
        );
      case "placement":
      case "reveal":
        return row("scene", data.scene);
      case "position":
      case "participant":
        return row("event", data.event);
      case "constraint":
        return `${row("event", data.a)} and ${row("event", data.b)}`;
      case "cause":
        return `${row("event", data.cause)} led to ${row("event", data.effect)}`;
      case "membership":
        return `${row("actor", data.member)} in ${row("actor", data.group)}`;
      case "knowledge":
        return `${row("actor", data.actor)} ${textOf(data.how) || "knows"}: ${ref(data.what)}`;
      case "trash":
        return ref(data) || "Untitled";
      case "alias":
        return row(textOf(data.kind), data.to);
      case "story":
      case "worldMetadata":
        return "The story";
      case "timeline":
        return "The timeline";
    }
    for (const field of [
      "name",
      "title",
      "label",
      "want",
      "question",
      "text",
    ]) {
      const text = textOf(data[field]);
      if (text !== "") return text;
    }
    return "Untitled";
  };
  return { row, ref, document, nameOf };
}
type Naming = ReturnType<typeof createNaming>;

function kindOf({ kind, data }: StoryRow): string {
  const own = isFields(data) ? data.kind : undefined;
  if (kind === "actor")
    return own === "organization" ? "Organisation" : "Character";
  if (kind === "entity")
    return WORLD_ENTITY_KIND_WORDS[own as WorldEntityKind] ?? "Article";
  return KINDS[kind] ?? "Record";
}

/** The text of a paragraph, or of every paragraph in what holds some. */
function blockText(value: JsonValue): string {
  if (Array.isArray(value)) {
    const inline = value.some((item) => isFields(item) && "text" in item);
    return value.map(blockText).join(inline ? "" : "\n\n");
  }
  if (!isFields(value)) return "";
  if (typeof value.text === "string") return value.text;
  return blockText(value.children ?? []);
}

/** A field's value as a reader would say it. */
function say(
  value: JsonValue,
  names: Naming,
  ids: Readonly<Record<string, string>> = {},
  field = "",
): string {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    const kind = ids[field];
    return kind === undefined ? value : names.row(kind, value);
  }
  if (Array.isArray(value)) {
    const said = value.map((item) => say(item, names, ids, field));
    return said.length === 0
      ? "None"
      : said.join(value.some(isFields) ? "\n" : ", ");
  }
  if (typeof value.kind === "string" && typeof value.id === "string")
    return names.ref(value) || "something removed since";
  return Object.entries(value)
    .filter(([name]) => !HIDDEN.has(name) || name === "kind")
    .map(
      ([name, item]) => `${fieldLabel(name)}: ${say(item, names, ids, name)}`,
    )
    .join(", ");
}

const idsIn = (kind: string, field: string) => ({
  ...ID_FIELDS[kind],
  ...NESTED[kind]?.[field],
});

/** Lists of what a record holds. Only a new order of the same is news. */
const LISTS: Readonly<Record<string, string>> = {
  order: "Order of paragraphs",
  children: "Paragraphs in the AI text",
  beats: "Order of beats",
  branches: "Alternatives",
  versions: "Alternatives",
};
const listName = (part: string) => LISTS[part.split(":")[0] ?? ""];

function reordered(
  before: JsonValue | undefined,
  after: JsonValue | undefined,
) {
  if (!Array.isArray(before) || !Array.isArray(after)) return false;
  const [was, is] = [new Set(before), new Set(after)];
  return (
    before.filter((id) => is.has(id)).join("\n") !==
    after.filter((id) => was.has(id)).join("\n")
  );
}

/** What a part is called and says; null for one a reader needn't see. */
function describePart(
  collection: LoggedCollectionName,
  kind: string,
  part: string,
  names: Naming,
): { label: string; say(value: JsonValue): string } | null {
  if (collection === "storyRecords") {
    if (part === "data")
      return {
        label: kindOf({ id: "", kind, data: null }),
        say: (value) =>
          Array.isArray(value) && kind === "sceneOrder"
            ? value.map((id) => names.row("scene", id)).join("\n")
            : say(value, names, idsIn(kind, "")),
      };
    const field = part.slice("data:".length);
    if (!part.startsWith("data:") || HIDDEN.has(field)) return null;
    return {
      label: fieldLabel(field),
      say: (value) => say(value, names, idsIn(kind, field), field),
    };
  }
  if (part === "title") return { label: "Title", say: String };
  if (part.startsWith("block:"))
    return { label: "Paragraph", say: (value) => blockText(value) };
  if (part.startsWith("version:"))
    return {
      label: "Alternative",
      say: (value) =>
        isFields(value) ? blockText(value.blocks ?? value.inlines ?? []) : "",
    };
  if (part.startsWith("beat:"))
    return { label: "Beat", say: (value) => say(value, names) };
  if (part.startsWith("data:")) {
    const field = part.slice("data:".length);
    return HIDDEN.has(field)
      ? null
      : { label: fieldLabel(field), say: (value) => say(value, names) };
  }
  if (part === "data" || part === "content")
    return { label: "Contents", say: (value) => say(value, names) };
  return null;
}

/** Every field of a record at once, for one that came or went whole. */
function sayWhole(
  collection: LoggedCollectionName,
  kind: string,
  parts: Iterable<readonly [string, JsonValue]>,
  names: Naming,
): string {
  const all = [...parts];
  const order = all.find(([part]) => part === "order")?.[1];
  if (Array.isArray(order)) {
    const blocks = new Map(all);
    return order
      .map((id) => blockText(blocks.get(`block:${id}`) ?? null))
      .join("\n\n");
  }
  return all
    .flatMap(([part, value]) => {
      const described = describePart(collection, kind, part, names);
      if (described === null || value === null) return [];
      const said = described.say(value);
      if (said === "" || said === "None") return [];
      return [part === "data" ? said : `${described.label}: ${said}`];
    })
    .join("\n");
}

interface Subject {
  readonly name: string;
  readonly kind: string;
  /** What it counts as, and which one of those it is; null for neither. */
  readonly group: Group;
  readonly id: string;
}

function createSubjects(names: Names) {
  const naming = createNaming(names);
  const story = (row: StoryRow): Subject => {
    const { kind, id } = row;
    const data = isFields(row.data) ? row.data : {};
    const of = (group: Group, of = id): Subject => ({
      name: naming.nameOf(row),
      kind: kindOf(row),
      group,
      id: of,
    });
    switch (kind) {
      case "actor":
      case "object":
      case "entity":
        return of("article");
      case "placement":
      case "reveal":
        return of("scene", rowId("scene", textOf(data.scene)));
      case "position":
      case "participant":
        return of("event", rowId("event", textOf(data.event)));
      case "cause":
        return of("event", rowId("event", textOf(data.effect)));
      case "constraint":
        return of("event", rowId("event", textOf(data.a)));
      case "trash": {
        const target = names.rows.get(
          rowId(textOf(data.kind), textOf(data.id)),
        );
        return {
          ...(target ? story(target) : of("draft", textOf(data.id))),
          kind: "Trash",
        };
      }
      default:
        return of(
          kind !== "tree" && kind in GROUPS ? (kind as Group) : "other",
        );
    }
  };
  const document = (id: string): Subject => {
    for (const row of names.rows.values())
      if (ownsDocument(row, id)) return story(row);
    return {
      name: naming.document(id),
      kind: "Draft",
      group: "draft",
      id: `document/${id}`,
    };
  };
  return {
    naming,
    of(
      collection: LoggedCollectionName,
      key: string,
      documentId: string | undefined,
    ): Subject {
      const row = names.rows.get(key);
      switch (collection) {
        case "storyRecords":
          return story(
            row ?? { id: key, kind: key.split("/")[0] ?? "", data: {} },
          );
        case "documents":
        case "worldEntries":
          return document(key);
        case "annotations":
          return documentId === undefined
            ? { name: "Notes", kind: "Notes", group: "other", id: key }
            : document(documentId);
        case "treeRecords": {
          const tree = key.split("/")[0] ?? key;
          return {
            name: "Story tree",
            kind: "Story tree",
            group: "tree",
            id: tree,
          };
        }
        default:
          return {
            name: "Story time",
            kind: "Record",
            group: "other",
            id: key,
          };
      }
    },
  };
}

const LIST = new Intl.ListFormat("en-GB", { type: "conjunction" });

function summarise(subjects: readonly Subject[]): string {
  const groups = new Map<Group, Set<string>>();
  for (const { group, id } of subjects)
    groups.set(group, (groups.get(group) ?? new Set()).add(id));
  // The order of the scenes goes with the scenes that came or went.
  if (groups.has("scene")) {
    const others = groups.get("other");
    others?.delete("sceneOrder");
    if (others?.size === 0) groups.delete("other");
  }
  const named = (Object.keys(GROUPS) as Group[]).filter(
    (group) => group !== "other" && groups.has(group),
  );
  const shown = named.slice(0, NAMED_GROUPS);
  const rest =
    (groups.get("other")?.size ?? 0) +
    named
      .slice(NAMED_GROUPS)
      .reduce((sum, group) => sum + (groups.get(group)?.size ?? 0), 0);
  const count = (n: number, [one, many]: readonly [string, string]) =>
    `${n} ${n === 1 ? one : many}`;
  return LIST.format([
    ...shown.map((group) => count(groups.get(group)?.size ?? 0, GROUPS[group])),
    ...(rest > 0
      ? [count(rest, shown.length > 0 ? GROUPS.other : ["record", "records"])]
      : []),
  ]);
}

/** A record's parts before the change and after it, over all its entries. */
interface Folded {
  readonly collection: LoggedCollectionName;
  readonly key: string;
  readonly created: boolean;
  readonly deleted: boolean;
  readonly parts: ReadonlyMap<
    string,
    { readonly before?: JsonValue; readonly after?: JsonValue }
  >;
}

function fold(entries: readonly HistoryEntry[]): Folded[] {
  const inOrder = [...entries].sort((a, b) => a.seq - b.seq);
  return [...changedRecords(inOrder).values()].flatMap((records) => {
    const [first] = records;
    const last = records.at(-1);
    if (!first || !last) return [];
    const parts = new Map<string, { before?: JsonValue; after?: JsonValue }>();
    for (const record of records)
      for (const { part, before, after } of record.parts) {
        const known = parts.get(part);
        const start = known ? known.before : before;
        parts.set(part, {
          ...(start === undefined ? {} : { before: start }),
          ...(after === undefined ? {} : { after }),
        });
      }
    for (const [part, { before, after }] of parts)
      if (samePart(before, after)) parts.delete(part);
    const created = first.before === null;
    const deleted = last.after === null;
    if ((created && deleted) || parts.size === 0) return [];
    const { collection, key } = first;
    return [{ collection, key, created, deleted, parts }];
  });
}

/** The names now, and those of story records the change saw that are gone. */
function withLogged(folded: readonly Folded[], names: Names): Names {
  const rows = new Map(names.rows);
  const documents = new Map(names.documents);
  for (const { collection, key, parts } of folded) {
    const seen = new Map(
      [...parts].flatMap(([part, { before, after }]) => {
        const value = after ?? before;
        return value === undefined ? [] : [[part, value] as const];
      }),
    );
    if (collection === "storyRecords")
      rows.set(key, rowFromLog(key, seen, names.rows.get(key)));
    const title = seen.get("title");
    if (collection === "documents" && !documents.has(key))
      documents.set(key, { title: textOf(title) });
  }
  return { rows, documents };
}

/** The document an annotation is about, if the change says. */
const aboutDocument = ({ parts }: Folded) => {
  const field = parts.get("field:documentId");
  return textOf(field?.after ?? field?.before) || undefined;
};

/**
 * What the entries of one change did, or null when that is nothing a reader
 * would see. `annotated` gives the document of an annotation still there.
 */
export function describeChange(
  entries: readonly HistoryEntry[],
  names: Names,
  annotated: ReadonlyMap<string, string> = new Map(),
): ShownChange | null {
  const folded = fold(entries).filter(({ collection, key, created }) => {
    const kind = key.split("/")[0] ?? "";
    return (
      collection !== "storyRecords" ||
      !(SILENT.has(kind) || (created && FIRST.has(kind)))
    );
  });
  const subjects = createSubjects(withLogged(folded, names));
  const counted: Subject[] = [];
  const records: ShownRecord[] = [];
  for (const record of folded) {
    const { collection, key, created, deleted, parts } = record;
    const subject = subjects.of(
      collection,
      key,
      annotated.get(key) ?? aboutDocument(record),
    );
    const kind = key.split("/")[0] ?? "";
    const shown: ShownPart[] = [];
    if (created || deleted) {
      const side = created ? "after" : "before";
      const whole = sayWhole(
        collection,
        kind,
        [...parts].flatMap(([part, values]) => {
          const value = values[side];
          return value === undefined ? [] : [[part, value] as const];
        }),
        subjects.naming,
      );
      shown.push({
        key: "whole",
        label:
          kind === "trash"
            ? created
              ? "Moved to Trash"
              : "Taken out of Trash"
            : null,
        before: created || whole === "" ? null : whole,
        after: created && whole !== "" ? whole : null,
      });
    } else
      for (const [part, { before, after }] of parts) {
        const list = listName(part);
        if (list !== undefined && collection !== "storyRecords") {
          if (reordered(before, after))
            shown.push({ key: part, label: list, before: null, after: null });
          continue;
        }
        const described = describePart(collection, kind, part, subjects.naming);
        if (described === null) continue;
        shown.push({
          key: part,
          label: described.label,
          before: before === undefined ? null : described.say(before),
          after: after === undefined ? null : described.say(after),
        });
      }
    if (shown.length === 0) continue;
    counted.push(subject);
    records.push({
      key: `${collection}/${key}`,
      name: subject.name,
      kind: subject.kind,
      did: created ? "added" : deleted ? "removed" : "changed",
      parts: shown,
    });
  }
  return records.length === 0 ? null : { summary: summarise(counted), records };
}

const WHY: Readonly<Record<Stayed["reason"], string>> = {
  changed: "changed since",
  removed: "removed since",
  needed: "something written since uses it",
  missing: "it needs something that is gone",
  trashed: "its writing is in Trash",
  unreadable: "the story couldn't be read without it",
};

/** What an undo of the change with `entries` left as it is, in words. */
export function describeStay(
  stay: Stayed,
  entries: readonly HistoryEntry[],
  names: Names,
  annotated: ReadonlyMap<string, string> = new Map(),
): ShownStay {
  const { collection, key, part, older, reason } = stay;
  const folded = fold(entries);
  const subjects = createSubjects(withLogged(folded, names));
  const record = folded.find(
    (f) => f.collection === collection && f.key === key,
  );
  const { name, kind } = subjects.of(
    collection,
    key,
    annotated.get(key) ?? (record && aboutDocument(record)),
  );
  const own = key.split("/")[0] ?? "";
  if (part === null)
    return {
      name,
      kind,
      label: null,
      why: WHY[reason],
      older: isFields(older)
        ? sayWhole(collection, own, Object.entries(older), subjects.naming)
        : null,
    };
  const list = collection === "storyRecords" ? undefined : listName(part);
  const described =
    list === undefined
      ? describePart(collection, own, part, subjects.naming)
      : null;
  return {
    name,
    kind,
    label: list ?? described?.label ?? null,
    why: WHY[reason],
    older: older === null || !described ? null : described.say(older),
  };
}
