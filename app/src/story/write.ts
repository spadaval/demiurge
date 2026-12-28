/**
 * Works out the commands (`./commands.ts`) that make the bible say what a
 * co-author's `write` or `remove` asked for, against the story as it is.
 *
 * - Records are made first and linked after, so they can name each other in
 *   any order. A command is only made for something that differs.
 * - A field left out stays as it is. A list that is given replaces the list,
 *   and what that took off is kept in `dropped`, to be told to the model.
 * - Every mistake is found in one go, each with the path of the field it is
 *   in. With any, there is no plan, so nothing is saved.
 *
 * Nothing here saves. `executeStoryPlan` (`./store.ts`) plans and saves in
 * one step, so no other edit comes in between.
 */

import { err, ok, type Result } from "neverthrow";
import { editBlocks } from "../content/block-edits";
import type { ContentDocument } from "../content/schema";
import { eventWithin, resolveEventHierarchy } from "../time/hierarchy";
import { type Duration, WORLD_FRAME } from "../time/timeline";
import {
  articleBlockId,
  articleDocumentId,
  articleNotes,
  linkText,
  notesDocument,
} from "./article-text";
import {
  type ArticleRef,
  applyStoryCommand,
  type StoryCommand,
} from "./commands";
import { containersInOrder } from "./containers";
import { type Era, eraProblem, erasOf } from "./eras";
import { placeContainer, placeScene } from "./manuscript-moves";
import { describe, formatRef } from "./refs";
import {
  type Article,
  BEAT_LINK_KINDS,
  beatNamed,
  beatsOfScene,
  type DriveRelationType,
  type EntityState,
  type Etude,
  isAnswered,
  normalizedRelationship,
  normalizeStateAttribute,
  type Ref,
  type RefKind,
  type Relationship,
  refExists,
  resolveRef,
  SCENE_LINK_KINDS,
  type Story,
  sameStoryRecord,
} from "./story";
import type { Issue } from "./tool-schema";
import { refLabel } from "./touches";
import { activeStory, inTrash } from "./trash";
import { positionFrom } from "./when";
import { isWorldKind, linkId, stateId, type WorldTarget } from "./world-refs";
import {
  type ContainerKind,
  idLike,
  isContainer,
  kindName,
  nameOf,
  type WriteArgs,
  type WriteKind,
  type Written,
} from "./write-schema";

/** What replacing a list took off it. */
export type Dropped = { ref: string; field: string; items: string[] };

export type StoryPlan = {
  commands: StoryCommand[];
  /** Refs, with books, chapters and folders written the same way. */
  created: string[];
  /** The fields that changed on each record that was there. */
  changed: { ref: string; fields: string[] }[];
  removed: string[];
  restored: string[];
  dropped: Dropped[];
  /** Text that was written over, and what it said. */
  replaced: { ref: string; field: string; was: string }[];
  /** What else it did that the call didn't say. */
  notes: string[];
  /** The documents of articles whose first text it wrote, to save with it. */
  texts: FirstText[];
};

export type FirstText = {
  ref: ArticleRef;
  documentId: string;
  title: string;
  content: ContentDocument;
};

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Each once, by what it says. */
const distinct = <T>(items: readonly T[]): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = JSON.stringify(item);
    return seen.has(key) ? false : seen.add(key);
  });
};

const eventRef = (id: string) => nameOf("event", id);

/** Records of a kind that aren't in Trash. */
function idsOf(story: Story, kind: WriteKind): readonly { id: string }[] {
  switch (kind) {
    case "relationship":
      return story.relationships;
    case "etude":
      return story.etudes;
    case "entity-state":
      return story.entityStates.map((s) => ({ id: stateId(s) }));
    case "etude-link":
      return story.etudeLinks.map((l) => ({ id: linkId(l) }));
    case "actor":
      return story.actors;
    case "drive":
      return story.drives;
    case "fact":
      return story.facts;
    case "readerQuestion":
      return story.readerQuestions;
    case "event":
      return story.timeline.events;
    case "scene":
      return story.scenes;
    case "openQuestion":
      return story.openQuestions;
    case "version":
      return story.versions;
    case "knowledge":
      return story.knowledge;
    case "object":
      return story.objects;
    case "entity":
      return story.entities;
    case "count":
      return story.counts;
    case "rule":
      return story.rules;
    case "book":
      return story.books;
    case "chapter":
      return story.chapters;
    case "folder":
      return story.folders;
  }
}

/** Whether one word is the other with a letter or two mistyped. */
function mistyped(a: string, b: string): boolean {
  const most = Math.min(a.length, b.length) < 6 ? 1 : 2;
  if (Math.abs(a.length - b.length) > most) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, letter] of [...a].entries()) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++)
      next.push(
        Math.min(
          (row[j] ?? 0) + (letter === b[j] ? 0 : 1),
          (row[j + 1] ?? 0) + 1,
          (next[j] ?? 0) + 1,
        ),
      );
    row = next;
  }
  return (row[b.length] ?? 0) <= most;
}

/** The records a ref most likely meant: the same ID, part of it, or a typo. */
function likely(story: Story, kind: WriteKind, id: string): string {
  const wanted = id.toLowerCase();
  const kinds: readonly WriteKind[] = [
    kind,
    ...(["actor", "entity", "object", "event", "fact", "drive"] as const),
  ];
  const near = distinct(
    kinds.flatMap((k, i) =>
      idsOf(story, k)
        .filter(({ id: other }) => {
          const name = other.toLowerCase();
          return (
            name === wanted ||
            (i === 0 &&
              wanted.length > 2 &&
              name.length > 2 &&
              (name.includes(wanted) ||
                wanted.includes(name) ||
                mistyped(name, wanted)))
          );
        })
        .map(({ id: other }) =>
          isContainer(k) || isWorldKind(k)
            ? nameOf(k, other)
            : describe(story, { kind: k, id: other }),
        ),
    ),
  ).slice(0, 3);
  return near.length === 0 ? "" : ` Did you mean ${near.join(" or ")}?`;
}

/** The story as the plan so far leaves it, and what went wrong on the way. */
class Draft {
  story: Story;
  readonly commands: StoryCommand[] = [];
  readonly issues: Issue[] = [];
  readonly created = new Set<string>();
  readonly changed = new Map<string, Set<string>>();
  readonly dropped: Dropped[] = [];
  readonly replaced: StoryPlan["replaced"] = [];
  readonly notes: string[] = [];
  readonly texts: FirstText[] = [];
  /** Records this call couldn't make, so links to them aren't news. */
  readonly failed = new Set<string>();
  private seen: { story: Story; active: Story } | undefined;

  constructor(
    readonly before: Story,
    /** The IDs first texts get, by article, where the usual one is taken. */
    readonly documentIds: ReadonlyMap<string, string> = new Map(),
  ) {
    this.story = before;
  }

  /** The story without what is in Trash. */
  get active(): Story {
    if (this.seen?.story !== this.story)
      this.seen = { story: this.story, active: activeStory(this.story) };
    return this.seen.active;
  }

  fail(path: string, message: string) {
    this.issues.push({ path, message });
  }

  /** Applies a command, or says at `path` why it can't be. */
  run(path: string, command: StoryCommand): boolean {
    const change = applyStoryCommand(this.story, command);
    if (change.isErr()) {
      this.fail(path, change.error.message);
      return false;
    }
    this.story = change.value.story;
    this.commands.push(command);
    return true;
  }

  /** Applies a command that changes `field` of a record. */
  change(path: string, ref: string, field: string, command: StoryCommand) {
    if (!this.run(path, command) || this.created.has(ref)) return;
    const fields = this.changed.get(ref) ?? new Set();
    this.changed.set(ref, fields.add(field));
  }

  drop(ref: string, field: string, items: readonly string[]) {
    if (items.length > 0) this.dropped.push({ ref, field, items: [...items] });
  }

  has(kind: WriteKind, id: string) {
    return idsOf(this.active, kind).some((record) => record.id === id);
  }

  /** The ID a record goes by now: one folded into another is the other. */
  current(kind: WriteKind, id: string): string {
    return isContainer(kind) || isWorldKind(kind)
      ? id
      : resolveRef(this.story, { kind, id }).id;
  }

  /** The ID a field names, or undefined with an issue when there is none. */
  one(path: string, kind: WriteKind, given: string): string | undefined {
    const id = this.current(kind, given);
    if (this.has(kind, id)) return id;
    const ref = nameOf(kind, id);
    if (!this.failed.has(ref)) this.fail(path, this.absent(ref, kind, id));
    return undefined;
  }

  many(path: string, kind: WriteKind, given: readonly string[]) {
    const ids = given.map((id, i) => this.one(`${path}[${i}]`, kind, id));
    const found = ids.filter((id) => id !== undefined);
    return found.length === ids.length ? distinct(found) : undefined;
  }

  ref(path: string, given: Ref): Ref | undefined {
    const ref = resolveRef(this.story, given);
    if (refExists(this.active, ref)) return ref;
    const text = formatRef(ref);
    if (!this.failed.has(text))
      this.fail(
        path,
        ref.kind === "candidate" || ref.kind === "beat"
          ? `${text} does not exist. Add it in the same call, or correct the ref.`
          : this.absent(text, ref.kind, ref.id),
      );
    return undefined;
  }

  refs(path: string, given: readonly Ref[]) {
    const all = given.map((ref, i) => this.ref(`${path}[${i}]`, ref));
    const found = all.filter((ref) => ref !== undefined);
    return found.length === all.length ? distinct(found) : undefined;
  }

  private absent(ref: string, kind: WriteKind, id: string) {
    // An ID is a short word or two joined up. A sentence was meant as one.
    if (/\s/.test(id))
      return `"${id}" is not a ref. Write it as ${/^[aeiou]/.test(kindName(kind)) ? "an" : "a"} ${kindName(kind)} of its own in this call, and give that one's ref here.`;
    return inTrash(this.story, { kind, id })
      ? `${ref} is in Trash. Bring it back with remove's restore, or leave it out.`
      : `${ref} does not exist. Add it in the same call, or correct the ref.${likely(this.active, kind, id)}`;
  }

  /** What an ID can't be made as, before a command says so less clearly. */
  taken(path: string, kind: WriteKind, id: string): boolean {
    if (!inTrash(this.story, { kind, id })) return false;
    this.fail(
      path,
      `${nameOf(kind, id)} is in Trash. Bring it back with remove's restore first, or use another ID.`,
    );
    return true;
  }

  plan(): Result<StoryPlan, Issue[]> {
    if (this.issues.length > 0) return err(this.issues);
    return ok({
      commands: this.commands,
      created: [...this.created],
      changed: [...this.changed].map(([ref, fields]) => ({
        ref,
        fields: [...fields],
      })),
      removed: [],
      restored: [],
      dropped: this.dropped,
      replaced: this.replaced,
      notes: this.notes,
      texts: this.texts,
    });
  }
}

/** One record of the call: where it is in it, and its ref as text. */
type Entry<R> = {
  readonly at: string;
  readonly id: string;
  readonly ref: string;
  readonly isNew: boolean;
  readonly given: R;
};

/** The records of a list, each once. */
function entries<R extends { ref: string }>(
  draft: Draft,
  list: string,
  kind: WriteKind,
  records: readonly R[] = [],
): Entry<R>[] {
  const first = new Map<string, number>();
  return records.flatMap((given, i) => {
    const at = `${list}[${i}]`;
    const id = draft.current(kind, given.ref);
    const ref = nameOf(kind, id);
    const earlier = first.get(id);
    if (earlier !== undefined) {
      draft.fail(
        at,
        `${ref} is also ${list}[${earlier}]. Give each record once.`,
      );
      return [];
    }
    first.set(id, i);
    const isNew = !draft.has(kind, id);
    if (isNew && draft.taken(`${at}.ref`, kind, id)) {
      draft.failed.add(ref);
      return [];
    }
    return [{ at, id, ref, isNew, given }];
  });
}

/**
 * Makes a new record. The fields it can't do without are named when they are
 * missing, with what else could have been meant.
 */
function create<R extends object>(
  draft: Draft,
  /** Null for a kind whose IDs are unique only under another record. */
  kind: WriteKind | null,
  entry: Entry<R>,
  needs: readonly (keyof R & string)[],
  command: () => StoryCommand | undefined,
) {
  const lacking = needs.filter((field) => entry.given[field] === undefined);
  const failed = draft.issues.length;
  if (lacking.length > 0) {
    draft.fail(
      entry.at,
      `${entry.ref} is new, so it needs ${lacking.join(" and ")}. If you meant one that is there, correct the ref.${kind === null ? "" : likely(draft.active, kind, entry.id)}`,
    );
  } else {
    const make = command();
    if (make && draft.run(entry.at, make)) {
      draft.created.add(entry.ref);
      return;
    }
  }
  if (draft.issues.length > failed || lacking.length > 0)
    draft.failed.add(entry.ref);
}

/**
 * The entries with those that others need first. `needs` gives the ID of
 * another entry that has to come before; a circle is an issue on its first.
 */
function inOrder<R>(
  draft: Draft,
  all: readonly Entry<R>[],
  field: string,
  needs: (given: R) => string | undefined,
): Entry<R>[] {
  const waiting = [...all];
  const sorted: Entry<R>[] = [];
  while (waiting.length > 0) {
    const next = waiting.findIndex(
      ({ given }) => !waiting.some(({ id }) => id === needs(given)),
    );
    if (next === -1) {
      const [first] = waiting;
      if (first)
        draft.fail(
          `${first.at}.${field}`,
          `goes round in a circle: ${waiting.map(({ ref }) => ref).join(", ")} each wait for another of them.`,
        );
      return sorted;
    }
    sorted.push(...waiting.splice(next, 1));
  }
  return sorted;
}

/** The given fields that differ from the record's, by name. */
function differing<T extends object, K extends keyof T & string>(
  given: T,
  record: object,
  fields: readonly K[],
): Partial<Pick<T, K>> {
  const found: Partial<Pick<T, K>> = {};
  for (const field of fields) {
    const value = given[field];
    if (value === undefined) continue;
    const was: unknown = Reflect.get(record, field);
    if (!same(value ?? undefined, was)) found[field] = value;
  }
  return found;
}

/** Text that says something, where a name or a status is only a label. */
const isProse = (text: string) => text.trim().split(/\s+/).length > 3;

/** One command for the text fields that differ, and which they were. */
function patch<T extends object, K extends keyof T & string>(
  draft: Draft,
  entry: Entry<T>,
  record: object | undefined,
  fields: readonly K[],
  command: (changed: Partial<Pick<T, K>>) => StoryCommand,
) {
  if (record === undefined) return;
  const found = differing(entry.given, record, fields);
  const names = Object.keys(found);
  if (names.length === 0) return;
  const make = command(found);
  if (!draft.created.has(entry.ref))
    for (const name of names) {
      const was: unknown = Reflect.get(record, name);
      const now = String(Reflect.get(found, name) ?? "");
      if (typeof was === "string" && isProse(was) && !now.includes(was.trim()))
        draft.replaced.push({ ref: entry.ref, field: name, was: was.trim() });
    }
  for (const [i, name] of names.entries())
    if (i === 0) draft.change(entry.at, entry.ref, name, make);
    else if (!draft.created.has(entry.ref))
      draft.changed.get(entry.ref)?.add(name);
}

/** Replaces a list of refs or IDs when it differs, noting what it drops. */
function replaceList<T>(
  draft: Draft,
  { at, ref }: Pick<Entry<unknown>, "at" | "ref">,
  field: string,
  was: readonly T[],
  now: readonly T[] | undefined,
  text: (item: T) => string,
  command: (now: T[]) => StoryCommand,
) {
  if (now === undefined || same(was.map(text), now.map(text))) return;
  draft.change(`${at}.${field}`, ref, field, command([...now]));
  const kept = new Set(now.map(text));
  draft.drop(
    ref,
    field,
    was.map(text).filter((item) => !kept.has(item)),
  );
}

const find = <T extends { id: string }>(items: readonly T[], id: string) =>
  items.find((item) => item.id === id);

/** An ID nothing in `taken` has, starting from a readable one. */
function freshId(base: string, taken: readonly { id: string }[]) {
  let id = base;
  for (let n = 2; taken.some((item) => item.id === id); n++)
    id = `${base}-${n}`;
  return id;
}

// ---------------------------------------------------------------- The kinds

const CRAFT = [
  "summary",
  "genre",
  "style",
  "tense",
  "pov",
  "eraNotes",
] as const;

function writeWorld(draft: Draft, given: WriteArgs["world"]) {
  if (given === undefined) return;
  const entry = { at: "world", id: "", ref: "world", isNew: false, given };
  patch(draft, entry, draft.story, ["premise"], ({ premise }) => ({
    type: "setPremise",
    premise: premise ?? "",
  }));
  patch(draft, entry, draft.story, CRAFT, (changed) => ({
    type: "setWorldMetadata",
    ...changed,
  }));
  if (given.eras !== undefined) writeEras(draft, given.eras);
}

function writeEras(
  draft: Draft,
  given: NonNullable<NonNullable<WriteArgs["world"]>["eras"]>,
) {
  const was = draft.story.eraConfig?.eras ?? [];
  const eras: Era[] = [];
  for (const era of given) {
    // The one there with its label, or its name when the label changes.
    const known =
      was.find(({ label }) => label === era.label) ??
      was.find(
        ({ name, label }) =>
          name === era.name && !given.some((other) => other.label === label),
      );
    const id =
      known?.id ?? freshId(idLike(era.label) || "era", [...was, ...eras]);
    eras.push({ id, ...era });
  }
  const problem = eraProblem(eras);
  if (problem !== undefined) {
    draft.fail(`world.eras[${problem.index}]`, problem.message);
    return;
  }
  if (sameStoryRecord(was, eras)) return;
  draft.change("world.eras", "world", "eras", { type: "setEraConfig", eras });
  const kept = new Set(eras.map((era) => era.id));
  draft.drop(
    "world",
    "eras",
    was.filter((era) => !kept.has(era.id)).map((era) => era.label),
  );
}

function writeFolders(draft: Draft, given: WriteArgs["folders"]) {
  const all = inOrder(
    draft,
    entries(draft, "folders", "folder", given),
    "parent",
    ({ parent }) => parent ?? undefined,
  );
  for (const entry of all) {
    const { at, id, ref, given } = entry;
    const parentId =
      given.parent == null
        ? given.parent
        : draft.one(`${at}.parent`, "folder", given.parent);
    if (entry.isNew)
      create(draft, "folder", entry, ["name"], () => ({
        type: "addFolder",
        id,
        name: given.name ?? "",
        parentId: parentId ?? null,
      }));
    const folder = find(draft.story.folders, id);
    if (folder === undefined) continue;
    patch(draft, entry, folder, ["name"], ({ name }) => ({
      type: "renameFolder",
      id,
      name: name ?? "",
    }));
    if (parentId !== undefined && parentId !== folder.parentId)
      draft.change(`${at}.parent`, ref, "parent", {
        type: "moveFolder",
        id,
        parentId,
      });
    patch(draft, entry, folder, ["description", "defaultKind"], (changed) => ({
      type: "setFolderMetadata",
      id,
      ...changed,
    }));
  }
}

type ArticleKind = "actor" | "object" | "entity";
type WrittenArticle = Pick<
  Written<"objects">,
  "body" | "summary" | "aliases" | "tags" | "status" | "folder"
>;

/** What every article has besides its name, kind and notes. */
function writeArticle(
  draft: Draft,
  kind: ArticleKind,
  entry: Entry<WrittenArticle>,
  article: Article | undefined,
) {
  if (article === undefined) return;
  const { at, id, ref, given } = entry;
  const target: ArticleRef = { kind, id };
  writeBody(draft, entry, target, article);
  for (const field of ["aliases", "tags"] as const) {
    const now = given[field];
    if (now === undefined) continue;
    replaceList(
      draft,
      entry,
      field,
      article[field] ?? [],
      distinct(now),
      (item) => item,
      (items) => ({
        type: "setArticleMetadata",
        ref: target,
        [field]: items.length === 0 ? null : items,
      }),
    );
  }
  patch(draft, entry, article, ["summary", "status"], (changed) => ({
    type: "setArticleMetadata",
    ref: target,
    ...changed,
  }));
  // A new one was put in its folder as it was made.
  if (given.folder === undefined || entry.isNew) return;
  const folderId =
    given.folder === null
      ? null
      : draft.one(`${at}.folder`, "folder", given.folder);
  if (folderId === undefined || folderId === (article.folderId ?? null)) return;
  draft.change(`${at}.folder`, ref, "folder", {
    type: "fileArticle",
    ref: target,
    folderId,
  });
}

/**
 * An article's first text: its notes, which stop being notes, then `body`.
 * Text that is there is changed paragraph by paragraph, with `editProse`.
 */
function writeBody(
  draft: Draft,
  { at, ref, given }: Entry<WrittenArticle>,
  target: ArticleRef,
  article: Article,
) {
  const { body } = given;
  if (body === undefined) return;
  const path = `${at}.body`;
  if (article.documentId !== undefined)
    return draft.fail(
      path,
      `${ref} already has prose. Read it, and change it with editProse.`,
    );
  if (body.trim() === "") return;
  const documentId = draft.documentIds.get(ref) ?? articleDocumentId(target);
  const notes = articleNotes(draft.story, target);
  const before = notesDocument(documentId, notes);
  let next = before.length;
  const made = editBlocks(
    before,
    {
      replace: [],
      insert: [{ after: before.at(-1)?.id ?? null, text: body }],
      delete: [],
    },
    () => articleBlockId(documentId, next++),
  );
  if (made.isErr()) return draft.fail(path, made.error);
  for (const command of linkText(target, documentId, notes))
    draft.change(path, ref, "body", command);
  draft.texts.push({
    ref: target,
    documentId,
    title: refLabel(draft.story, target),
    content: made.value.document,
  });
  if (before.length > 0)
    draft.notes.push(
      `The notes of ${ref} are the first paragraphs of its prose now, and no longer notes.`,
    );
}

/** Where a new article goes; an unknown folder is an issue, and no command. */
function filed(draft: Draft, { at, given }: Entry<WrittenArticle>) {
  if (given.folder == null)
    return given.folder === null ? { folderId: null } : {};
  const folderId = draft.one(`${at}.folder`, "folder", given.folder);
  return folderId === undefined ? undefined : { folderId };
}

function makeArticles(draft: Draft, args: WriteArgs) {
  const actors = entries(draft, "actors", "actor", args.actors);
  const entities = entries(draft, "entities", "entity", args.entities);
  const objects = entries(draft, "objects", "object", args.objects);
  for (const entry of actors.filter(({ isNew }) => isNew)) {
    const { id, given } = entry;
    create(draft, "actor", entry, ["name", "kind"], () => {
      const folder = filed(draft, entry);
      return (
        folder && {
          type: "addActor",
          id,
          name: given.name ?? "",
          kind: given.kind ?? "person",
          notes: given.notes ?? "",
          ...folder,
        }
      );
    });
  }
  for (const entry of entities.filter(({ isNew }) => isNew)) {
    const { id, given } = entry;
    create(draft, "entity", entry, ["name", "kind"], () => {
      const folder = filed(draft, entry);
      return (
        folder && {
          type: "addEntity",
          id,
          name: given.name ?? "",
          kind: given.kind ?? "note",
          notes: given.notes ?? "",
          ...folder,
        }
      );
    });
  }
  for (const entry of objects.filter(({ isNew }) => isNew)) {
    const { id, given } = entry;
    create(draft, "object", entry, ["name"], () => {
      const folder = filed(draft, entry);
      return (
        folder && {
          type: "addObject",
          id,
          name: given.name ?? "",
          notes: given.notes ?? "",
          ...folder,
        }
      );
    });
  }
  return { actors, entities, objects };
}

function writeArticles(
  draft: Draft,
  { actors, entities, objects }: ReturnType<typeof makeArticles>,
) {
  for (const entry of actors) {
    const { id } = entry;
    patch(
      draft,
      entry,
      find(draft.story.actors, id),
      ["name", "kind", "notes"],
      (changed) => ({ type: "updateActor", id, ...changed }),
    );
    writeArticle(draft, "actor", entry, find(draft.story.actors, id));
    writeMemberships(draft, entry);
  }
  for (const entry of entities) {
    const { id } = entry;
    patch(
      draft,
      entry,
      find(draft.story.entities, id),
      ["name", "kind", "notes"],
      (changed) => ({ type: "updateEntity", id, ...changed }),
    );
    writeArticle(draft, "entity", entry, find(draft.story.entities, id));
  }
  for (const entry of objects) {
    const { id } = entry;
    patch(
      draft,
      entry,
      find(draft.story.objects, id),
      ["name", "notes"],
      (changed) => ({ type: "updateObject", id, ...changed }),
    );
    writeArticle(draft, "object", entry, find(draft.story.objects, id));
  }
}

/** When something held from and to; undefined with an issue for no event. */
function span(
  draft: Draft,
  at: string,
  given: { since?: string | null; until?: string | null },
) {
  const end = (key: "since" | "until") => {
    const id = given[key];
    return id == null ? id : draft.one(`${at}.${key}`, "event", id);
  };
  const [since, until] = [end("since"), end("until")];
  const missing =
    (given.since != null && since === undefined) ||
    (given.until != null && until === undefined);
  return missing
    ? undefined
    : {
        ...(since === undefined ? {} : { since }),
        ...(until === undefined ? {} : { until }),
      };
}

/** The same, for a new record, which has nothing to clear. */
const held = (range: { since?: string | null; until?: string | null }) => ({
  ...(range.since == null ? {} : { since: range.since }),
  ...(range.until == null ? {} : { until: range.until }),
});

function writeMemberships(draft: Draft, entry: Entry<Written<"actors">>) {
  const { at, id, ref, given } = entry;
  if (given.memberOf === undefined || !draft.has("actor", id)) return;
  let left = draft.active.memberships.filter((m) => m.member === id);
  const wanted = given.memberOf.flatMap((each, i) => {
    const path = `${at}.memberOf[${i}]`;
    const group = draft.one(`${path}.group`, "actor", each.group);
    const range = span(draft, path, each);
    return group === undefined || range === undefined
      ? []
      : [{ path, group, ...held(range) }];
  });
  // One that is exactly there first, so someone who left and rejoined keeps
  // both, then any other of the same group.
  const matched = new Map<(typeof wanted)[number], string>();
  for (const exact of [true, false])
    for (const want of wanted) {
      if (matched.has(want)) continue;
      const found = left.find(
        (m) =>
          m.group === want.group &&
          (!exact || (m.since === want.since && m.until === want.until)),
      );
      if (found === undefined) continue;
      matched.set(want, found.id);
      left = left.filter((m) => m !== found);
    }
  for (const want of wanted) {
    const { path, group, ...range } = want;
    const membership = find(draft.story.memberships, matched.get(want) ?? "");
    if (membership === undefined) {
      draft.change(path, ref, "memberOf", {
        type: "addMembership",
        id: freshId(`${id}-in-${group}`, draft.story.memberships),
        member: id,
        group,
        ...range,
      });
    } else if (
      membership.since !== range.since ||
      membership.until !== range.until
    ) {
      draft.change(path, ref, "memberOf", {
        type: "updateMembership",
        id: membership.id,
        since: range.since ?? null,
        until: range.until ?? null,
      });
    }
  }
  if (draft.issues.length > 0) return;
  for (const membership of left)
    draft.change(`${at}.memberOf`, ref, "memberOf", {
      type: "removeMembership",
      id: membership.id,
    });
  draft.drop(
    ref,
    "memberOf",
    left.map(({ group }) => nameOf("actor", group)),
  );
}

function makeEvents(draft: Draft, args: WriteArgs) {
  const all = entries(draft, "events", "event", args.events);
  for (const entry of all.filter(({ isNew }) => isNew))
    create(draft, "event", entry, ["label"], () => ({
      type: "addEvent",
      id: entry.id,
      label: entry.given.label ?? "",
      summary: entry.given.summary ?? "",
    }));
  return all;
}

/**
 * Puts events inside others. In a call that turns a nesting around (a war is
 * part of its battle, and should be the other way), one has to come out
 * before the other can go in, so each waits until it can. Those left when
 * none can would go round in a circle, and the first of them says so.
 */
function nestEvents(draft: Draft, events: readonly Entry<Written<"events">>[]) {
  const all = () => draft.story.timeline.events;
  // One that is gone, as sync can leave it, is none (`asWritten`).
  const stored = (id: string) =>
    find(all(), find(all(), id)?.parentEventId ?? "")?.id ?? null;
  let waiting = events.flatMap(({ at, id, ref, given }) => {
    if (given.parent === undefined || !draft.has("event", id)) return [];
    const parent =
      given.parent === null
        ? null
        : draft.one(`${at}.parent`, "event", given.parent);
    return parent === undefined || parent === stored(id)
      ? []
      : [{ at, id, ref, parent }];
  });
  while (waiting.length > 0) {
    const next =
      waiting.find(
        ({ id, parent }) => parent === null || !eventWithin(all(), parent, id),
      ) ?? waiting[0];
    if (next === undefined) return;
    waiting = waiting.filter((each) => each !== next);
    const failed = draft.issues.length;
    draft.change(`${next.at}.parent`, next.ref, "parent", {
      type: "setEventParent",
      event: next.id,
      parentEventId: next.parent,
    });
    if (draft.issues.length > failed) return;
  }
}

const INVERSE = {
  before: "after",
  after: "before",
  during: undefined,
  simultaneous: "simultaneous",
} as const;

function writeEvent(draft: Draft, entry: Entry<Written<"events">>) {
  const { at, id, ref, given } = entry;
  if (!draft.has("event", id)) return;
  patch(
    draft,
    entry,
    find(draft.story.timeline.events, id),
    ["label", "summary"],
    (changed) => ({ type: "describeEvent", id, ...changed }),
  );

  // Read here, where the eras this call names are there too.
  const when =
    given.when == null
      ? ok(given.when)
      : positionFrom(given.when, erasOf(draft.story));
  if (when.isErr())
    for (const { path, message } of when.error)
      draft.fail(`${at}.when.${path}`, message);
  else if (when.value !== undefined) {
    const was = draft.story.timeline.positions.find(
      (p) => p.event === id && p.frame === WORLD_FRAME,
    );
    const now = when.value;
    if (
      now === null
        ? was !== undefined
        : was === undefined ||
          was.start !== now.start ||
          was.end !== now.end ||
          (was.precision ?? undefined) !== now.precision
    )
      draft.change(`${at}.when`, ref, "when", {
        type: "setPosition",
        event: id,
        frame: WORLD_FRAME,
        position: now,
      });
  }

  if (given.who !== undefined) {
    const was = draft.active.participants.filter((p) => p.event === id);
    const kept = new Set<string>();
    let whole = true;
    for (const [i, { ref: named, role }] of given.who.entries()) {
      const who = draft.ref(`${at}.who[${i}].ref`, named);
      if (who === undefined) {
        whole = false;
        continue;
      }
      kept.add(formatRef(who));
      if (was.some((p) => same(p.who, who) && p.role === role)) continue;
      draft.change(`${at}.who[${i}]`, ref, "who", {
        type: "setParticipant",
        event: id,
        who,
        role,
      });
    }
    const gone = was.filter((p) => whole && !kept.has(formatRef(p.who)));
    for (const { who } of gone)
      draft.change(`${at}.who`, ref, "who", {
        type: "removeParticipant",
        event: id,
        who,
      });
    draft.drop(
      ref,
      "who",
      gone.map((p) => formatRef(p.who)),
    );
  }

  const causes =
    given.causes && draft.many(`${at}.causes`, "event", given.causes);
  if (causes !== undefined) {
    const was = draft.story.causes
      .filter((c) => c.effect === id)
      .map((c) => c.cause);
    for (const cause of causes.filter((c) => !was.includes(c)))
      draft.change(`${at}.causes`, ref, "causes", {
        type: "addCause",
        cause,
        effect: id,
      });
    const gone = was.filter((c) => !causes.includes(c));
    for (const cause of gone)
      draft.change(`${at}.causes`, ref, "causes", {
        type: "removeCause",
        cause,
        effect: id,
      });
    draft.drop(ref, "causes", gone.map(eventRef));
  }

  if (given.order !== undefined) writeOrder(draft, entry, given.order);
  writeEventDetails(draft, entry);
}

function writeEventDetails(draft: Draft, entry: Entry<Written<"events">>) {
  const { at, id, ref, given } = entry;
  const event = find(draft.active.timeline.events, id);
  if (event === undefined) return;
  replaceList(
    draft,
    entry,
    "tags",
    event.tags ?? [],
    given.tags && distinct(given.tags),
    (tag) => tag,
    (tags) => ({ type: "setEventDetails", id, tags }),
  );
  if (given.location !== undefined) {
    const location =
      given.location === null
        ? null
        : draft.ref(`${at}.location`, given.location);
    if (location !== undefined && !same(location, event.location ?? null))
      draft.change(`${at}.location`, ref, "location", {
        type: "setEventDetails",
        id,
        location,
      });
  }
  if (given.canon !== undefined && given.canon !== (event.canon ?? false))
    draft.change(`${at}.canon`, ref, "canon", {
      type: "setEventDetails",
      id,
      canon: given.canon,
    });
}

/** The constraints an event states about itself. One stated by the other
 * event counts as said, and is the other event's to drop. */
function writeOrder(
  draft: Draft,
  { at, id, ref }: Entry<Written<"events">>,
  order: NonNullable<Written<"events">["order"]>,
) {
  const gapOf = (duration: Duration | null | undefined) =>
    duration == null ? null : [duration.amount, duration.tolerance ?? null];
  const own = draft.story.timeline.constraints.filter((c) => c.a === id);
  const kept = new Set<string>();
  let whole = true;
  for (const [i, { relation, event, duration }] of order.entries()) {
    const path = `${at}.order[${i}]`;
    const other = draft.one(`${path}.event`, "event", event);
    if (other === undefined) {
      whole = false;
      continue;
    }
    const said = draft.story.timeline.constraints.find(
      (c) =>
        same(gapOf(c.duration), gapOf(duration)) &&
        ((c.a === id && c.b === other && c.relation === relation) ||
          (c.a === other && c.b === id && c.relation === INVERSE[relation])),
    );
    if (said !== undefined) {
      kept.add(said.id);
      continue;
    }
    draft.change(path, ref, "order", {
      type: "constrain",
      id: freshId(
        `${id}-${relation}-${other}`,
        draft.story.timeline.constraints,
      ),
      a: id,
      relation,
      b: other,
      ...(duration === undefined ? {} : { duration }),
    });
  }
  const gone = own.filter((c) => whole && !kept.has(c.id));
  for (const constraint of gone)
    draft.change(`${at}.order`, ref, "order", {
      type: "removeConstraint",
      id: constraint.id,
    });
  draft.drop(
    ref,
    "order",
    gone.map((c) => `${c.relation} ${eventRef(c.b)}`),
  );
}

function makeDrives(draft: Draft, args: WriteArgs) {
  const all = entries(draft, "drives", "drive", args.drives);
  for (const entry of all.filter(({ isNew }) => isNew)) {
    const { at, id, given } = entry;
    create(draft, "drive", entry, ["want"], () => {
      const actorId =
        given.actor == null
          ? null
          : draft.one(`${at}.actor`, "actor", given.actor);
      return actorId === undefined
        ? undefined
        : {
            type: "addDrive",
            id,
            actorId,
            want: given.want ?? "",
            stakes: given.stakes ?? "",
            method: given.method ?? "",
          };
    });
  }
  return all;
}

const pairKey = (a: string, b: string) => JSON.stringify([a, b].sort());

function writeDrives(draft: Draft, all: readonly Entry<Written<"drives">>[]) {
  // A relation is one record between two drives, so one drive's list doesn't
  // drop what another's in the same call asks for.
  const asked = new Set(
    all.flatMap(({ id, given }) =>
      (given.relations ?? []).map(({ drive }) =>
        pairKey(id, draft.current("drive", drive)),
      ),
    ),
  );
  for (const entry of all) {
    const { at, id, ref, given } = entry;
    const drive = find(draft.active.drives, id);
    if (drive === undefined) continue;
    patch(draft, entry, drive, ["want", "stakes", "method"], (changed) => ({
      type: "updateDrive",
      id,
      ...changed,
    }));
    if (given.actor !== undefined && !entry.isNew) {
      const actorId =
        given.actor === null
          ? null
          : draft.one(`${at}.actor`, "actor", given.actor);
      if (actorId !== undefined && actorId !== drive.actorId)
        draft.change(`${at}.actor`, ref, "actor", {
          type: "updateDrive",
          id,
          actorId,
        });
    }
    replaceList(
      draft,
      entry,
      "origins",
      drive.origins,
      given.origins && draft.many(`${at}.origins`, "event", given.origins),
      eventRef,
      (origins) => ({ type: "setDriveOrigins", id, origins }),
    );
    if (given.relations !== undefined)
      writeRelations(draft, entry, given.relations, asked);
    if (given.turns !== undefined) writeTurns(draft, entry, given.turns);
  }
}

function writeRelations(
  draft: Draft,
  { at, id, ref }: Entry<Written<"drives">>,
  relations: NonNullable<Written<"drives">["relations"]>,
  asked: ReadonlySet<string>,
) {
  const related = () =>
    new Map<string, DriveRelationType>(
      draft.active.drives.flatMap((d) =>
        d.relations.flatMap(({ to, type }): [string, DriveRelationType][] =>
          d.id === id ? [[to, type]] : to === id ? [[d.id, type]] : [],
        ),
      ),
    );
  let whole = true;
  for (const [i, { drive, type }] of relations.entries()) {
    const path = `${at}.relations[${i}]`;
    const other = draft.one(`${path}.drive`, "drive", drive);
    if (other === undefined) {
      whole = false;
      continue;
    }
    const was = related().get(other);
    if (was === type) continue;
    if (was !== undefined)
      draft.change(path, ref, "relations", {
        type: "unrelateDrives",
        a: id,
        b: other,
      });
    draft.change(path, ref, "relations", {
      type: "relateDrives",
      from: id,
      to: other,
      relation: type,
    });
  }
  if (!whole) return;
  const gone = [...related()].filter(
    ([other]) => !asked.has(pairKey(id, other)),
  );
  for (const [other] of gone)
    draft.change(`${at}.relations`, ref, "relations", {
      type: "unrelateDrives",
      a: id,
      b: other,
    });
  draft.drop(
    ref,
    "relations",
    gone.map(([other, type]) => `${type} ${nameOf("drive", other)}`),
  );
}

/** A drive's life in order: what is the same so far stays, the rest is redone. */
function writeTurns(
  draft: Draft,
  { at, id, ref }: Entry<Written<"drives">>,
  turns: NonNullable<Written<"drives">["turns"]>,
) {
  const was = find(draft.active.drives, id)?.turns ?? [];
  const now = turns.map((turn, i) => {
    const path = `${at}.turns[${i}]`;
    const event =
      turn.at === undefined
        ? undefined
        : draft.one(`${path}.at`, "event", turn.at);
    const into =
      turn.into === undefined
        ? undefined
        : draft.one(`${path}.into`, "drive", turn.into);
    return {
      how: turn.how,
      ...(event === undefined ? {} : { at: event }),
      ...(into === undefined ? {} : { into }),
      note: turn.note ?? "",
    };
  });
  const text = (turn: (typeof now)[number]) =>
    JSON.stringify([turn.how, turn.at ?? null, turn.into ?? null, turn.note]);
  let shared = 0;
  while (
    shared < was.length &&
    shared < now.length &&
    text(was[shared] as (typeof now)[number]) ===
      text(now[shared] as (typeof now)[number])
  )
    shared++;
  for (let index = was.length - 1; index >= shared; index--)
    draft.change(`${at}.turns`, ref, "turns", {
      type: "removeDriveTurn",
      drive: id,
      index,
    });
  for (const [i, turn] of now.entries())
    if (i >= shared)
      draft.change(`${at}.turns[${i}]`, ref, "turns", {
        type: "addDriveTurn",
        drive: id,
        ...turn,
      });
  const kept = new Set(now.map(text));
  draft.drop(
    ref,
    "turns",
    was
      .filter((turn) => !kept.has(text(turn)))
      .map(
        (turn) =>
          `${turn.how}${turn.at === undefined ? "" : ` at ${eventRef(turn.at)}`}`,
      ),
  );
}

type ContainerEntry = Entry<
  Written<"books"> & Pick<Written<"chapters">, "book">
>;

function writeContainers(
  draft: Draft,
  kind: Exclude<ContainerKind, "folder">,
  records: WriteArgs["books"] | WriteArgs["chapters"],
) {
  const list = `${kind}s`;
  const all: ContainerEntry[] = inOrder(
    draft,
    entries(draft, list, kind, records),
    "after",
    ({ after }) => siblingId(kind, after),
  );
  const DETAILS = ["synopsis", "notes", "status", "wordTarget"] as const;
  for (const entry of all) {
    const { at, id, ref, given } = entry;
    const book =
      given.book == null
        ? given.book
        : draft.one(`${at}.book`, "book", given.book);
    if (given.book != null && book === undefined) {
      draft.failed.add(ref);
      continue;
    }
    if (entry.isNew)
      create(draft, kind, entry, ["title"], () =>
        kind === "book"
          ? { type: "addBook", id, title: given.title ?? "" }
          : {
              type: "addChapter",
              id,
              title: given.title ?? "",
              bookId: book ?? null,
            },
      );
    const records = kind === "book" ? draft.story.books : draft.story.chapters;
    const container = find(records, id);
    if (container === undefined) continue;
    patch(draft, entry, container, ["title", ...DETAILS], (changed) => ({
      type: kind === "book" ? "updateBook" : "updateChapter",
      id,
      ...changed,
    }));
    if (kind === "book")
      patch(draft, entry, container, CRAFT, (changed) => ({
        type: "setBookMetadata",
        id,
        ...changed,
      }));
    placeHeading(draft, kind, entry, book);
  }
}

/** The sibling an `after` names, or undefined for the start. */
function siblingId(kind: WriteKind, after: string | undefined) {
  return after === undefined || after === "start"
    ? undefined
    : after.slice(nameOf(kind, "").length);
}

function placeHeading(
  draft: Draft,
  kind: "book" | "chapter",
  { at, id, ref, given, isNew }: ContainerEntry,
  book: string | null | undefined,
) {
  const parent = () => find(draft.story.chapters, id)?.bookId ?? null;
  const moves = book !== undefined && book !== parent();
  if (given.after === undefined && !moves && !isNew) return;
  const home = book === undefined ? parent() : book;
  const into =
    kind === "chapter" && home !== null
      ? ({ kind: "book", id: home } as const)
      : null;
  const sibling = siblingId(kind, given.after);
  let commands: StoryCommand[] | null;
  if (sibling !== undefined) {
    const beside = draft.one(`${at}.after`, kind, sibling);
    if (beside === undefined) return;
    const theirs = find(draft.story.chapters, beside)?.bookId;
    // After the last chapter of another book is the start of this one.
    const first =
      into !== null &&
      theirs !== into.id &&
      containersInOrder(draft.story, "chapter", theirs).at(-1)?.id === beside;
    commands = first
      ? placeContainer(draft.story, { kind, id }, into, "start")
      : placeContainer(
          draft.story,
          { kind, id },
          { kind, id: beside },
          "after",
        );
  } else
    commands = placeContainer(
      draft.story,
      { kind, id },
      into,
      given.after === undefined ? "end" : "start",
    );
  if (commands === null) {
    draft.fail(
      `${at}.after`,
      `${ref} can't go there: a ${kind} goes beside another ${kind}${kind === "chapter" ? ", or in a book" : ""}.`,
    );
    return;
  }
  for (const command of commands)
    draft.change(`${at}.after`, ref, "place", command);
  if (kind === "chapter" && book !== undefined && parent() !== book)
    draft.fail(
      `${at}.after`,
      `${given.after} is not in ${book === null ? "no book" : nameOf("book", book)}, so ${ref} can't be both there and after it. Give one of the two.`,
    );
}

function writeScenes(draft: Draft, given: WriteArgs["scenes"]) {
  const all = entries(draft, "scenes", "scene", given);
  for (const entry of all.filter(({ isNew }) => isNew))
    create(draft, "scene", entry, ["title"], () => ({
      type: "addScene",
      id: entry.id,
      title: entry.given.title ?? "",
      summary: entry.given.summary ?? "",
    }));
  for (const entry of inOrder(draft, all, "after", ({ after }) =>
    siblingId("scene", after),
  ))
    placeWritten(draft, entry);
  return all;
}

function placeWritten(draft: Draft, entry: Entry<Written<"scenes">>) {
  const { at, id, ref, given } = entry;
  const now = () => find(draft.active.scenes, id);
  const scene = now();
  if (scene === undefined) return;
  const chapterId =
    given.chapter == null
      ? given.chapter
      : draft.one(`${at}.chapter`, "chapter", given.chapter);
  const bookGiven =
    given.book == null
      ? given.book
      : draft.one(`${at}.book`, "book", given.book);
  if (
    (given.chapter != null && chapterId === undefined) ||
    (given.book != null && bookGiven === undefined)
  )
    return;
  const chapterBook =
    chapterId == null
      ? undefined
      : (find(draft.active.chapters, chapterId)?.bookId ?? null);
  if (
    bookGiven !== undefined &&
    chapterBook !== undefined &&
    bookGiven !== chapterBook
  ) {
    draft.fail(
      `${at}.book`,
      `${nameOf("chapter", chapterId ?? "")} is ${chapterBook === null ? "in no book" : `in ${nameOf("book", chapterBook)}`}. Leave book out: a scene is in its chapter's book.`,
    );
    return;
  }
  const at_ = {
    bookId: scene.bookId ?? null,
    chapterId: scene.chapterId ?? null,
  };
  // Moving to a book, and saying no chapter, leaves the one it was in.
  const home =
    chapterId != null
      ? { bookId: chapterBook ?? null, chapterId }
      : bookGiven !== undefined
        ? {
            bookId: bookGiven,
            chapterId:
              chapterId === null || bookGiven !== at_.bookId
                ? null
                : at_.chapterId,
          }
        : chapterId === null
          ? { ...at_, chapterId: null }
          : undefined;
  const sibling = siblingId("scene", given.after);
  let commands: StoryCommand[] | null = [];
  if (sibling !== undefined) {
    const beside = draft.one(`${at}.after`, "scene", sibling);
    if (beside === undefined) return;
    const other = find(draft.active.scenes, beside);
    // "In chapter two, after the last scene of chapter one" is its start.
    commands =
      home !== undefined &&
      !same(home, {
        bookId: other?.bookId ?? null,
        chapterId: other?.chapterId ?? null,
      })
        ? placeScene(draft.story, id, { home, drop: "start" })
        : placeScene(draft.story, id, { beside, drop: "after" });
  } else if (given.after !== undefined) {
    const first = draft.active.scenes.find((s) => s.id !== id);
    commands =
      home !== undefined
        ? placeScene(draft.story, id, { home, drop: "start" })
        : first === undefined
          ? []
          : placeScene(draft.story, id, { beside: first.id, drop: "before" });
  } else if (home !== undefined && !same(home, at_))
    commands = placeScene(draft.story, id, { home, drop: "end" });
  if (commands === null) {
    draft.fail(`${at}.after`, `${ref} can't go there.`);
    return;
  }
  for (const command of commands)
    draft.change(`${at}.after`, ref, "place", command);
  if (sibling !== undefined) {
    const order = draft.active.scenes.map((each) => each.id);
    if (order[order.indexOf(id) - 1] !== draft.current("scene", sibling)) {
      draft.fail(
        `${at}.after`,
        `${nameOf("scene", sibling)} is not in the chapter or book given, nor the last before it, so ${ref} can't be both there and after it. Give one of the two.`,
      );
      return;
    }
  }
  // It went where the scene it follows is, which the call didn't say.
  const landed = now();
  if (home !== undefined || landed === undefined) return;
  if (landed.chapterId !== undefined && landed.chapterId !== scene.chapterId)
    draft.notes.push(
      `${ref} is now in ${nameOf("chapter", landed.chapterId)}, with the scene it follows.`,
    );
  else if (landed.chapterId === undefined && scene.chapterId !== undefined)
    draft.notes.push(
      `${ref} is no longer in a chapter, like the scene it follows.`,
    );
}

function writeSceneLinks(
  draft: Draft,
  all: readonly Entry<Written<"scenes">>[],
) {
  for (const entry of all) {
    const { at, id, ref, given } = entry;
    const scene = find(draft.active.scenes, id);
    if (scene === undefined) continue;
    patch(draft, entry, scene, ["title", "summary"], (changed) => ({
      type: "updateScene",
      id,
      ...changed,
    }));
    replaceList(
      draft,
      entry,
      "actors",
      scene.actors,
      given.actors && draft.many(`${at}.actors`, "actor", given.actors),
      (actor) => nameOf("actor", actor),
      (actors) => ({ type: "setSceneActors", id, actors }),
    );
    if (given.viewpoint !== undefined) {
      const actor =
        given.viewpoint === null
          ? null
          : draft.one(`${at}.viewpoint`, "actor", given.viewpoint);
      if (actor !== undefined && actor !== (scene.viewpoint ?? null))
        draft.change(`${at}.viewpoint`, ref, "viewpoint", {
          type: "setSceneViewpoint",
          id,
          actor,
        });
    }
    replaceList(
      draft,
      entry,
      "depicts",
      scene.depicts,
      given.depicts && draft.many(`${at}.depicts`, "event", given.depicts),
      eventRef,
      (depicts) => ({ type: "setSceneEvents", id, depicts }),
    );
    replaceList(
      draft,
      entry,
      "pressures",
      scene.pressures,
      given.pressures &&
        draft.many(`${at}.pressures`, "drive", given.pressures),
      (drive) => nameOf("drive", drive),
      (pressures) => ({ type: "setScenePressures", id, pressures }),
    );
    for (const how of SCENE_LINK_KINDS)
      replaceList(
        draft,
        entry,
        how,
        scene[how],
        given[how] && draft.refs(`${at}.${how}`, given[how]),
        formatRef,
        (refs) => ({ type: "setSceneLinks", id, how, refs }),
      );
    replaceList(
      draft,
      entry,
      "reliesOn",
      scene.reliesOn ?? [],
      given.reliesOn && draft.refs(`${at}.reliesOn`, given.reliesOn),
      formatRef,
      (refs) => ({ type: "setSceneReliesOn", id, refs }),
    );
    replaceList(
      draft,
      entry,
      "tags",
      scene.tags ?? [],
      given.tags && distinct(given.tags),
      (tag) => tag,
      (tags) => ({
        type: "setSceneMetadata",
        id,
        tags: tags.length === 0 ? null : tags,
      }),
    );
    patch(draft, entry, scene, ["status"], (changed) => ({
      type: "setSceneMetadata",
      id,
      ...changed,
    }));
  }
}

type BeatEntry = Entry<Written<"beats">> & { sceneId: string };

/** New beats, and each one that is given a place put there. */
function makeBeats(
  draft: Draft,
  records: WriteArgs["beats"] = [],
): BeatEntry[] {
  const first = new Map<string, number>();
  const byScene = new Map<string, BeatEntry[]>();
  for (const [i, given] of records.entries()) {
    const at = `beats[${i}]`;
    const { id } = given.ref;
    const sceneId = draft.one(`${at}.ref`, "scene", given.ref.sceneId);
    if (sceneId === undefined) {
      draft.failed.add(formatRef(given.ref));
      continue;
    }
    const ref = formatRef({ kind: "beat", sceneId, id });
    const earlier = first.get(ref);
    if (earlier !== undefined) {
      draft.fail(
        at,
        `${ref} is also beats[${earlier}]. Give each record once.`,
      );
      continue;
    }
    first.set(ref, i);
    const isNew = beatNamed(draft.active, { sceneId, id }) === undefined;
    byScene.set(sceneId, [
      ...(byScene.get(sceneId) ?? []),
      { at, id, ref, isNew, given, sceneId },
    ]);
  }
  const all = [...byScene.values()].flat();
  const beside = ({ after }: Written<"beats">) =>
    after === undefined || after === "start" ? undefined : after;
  for (const [sceneId, own] of byScene)
    for (const { at, id, ref, isNew, given } of inOrder(
      draft,
      own,
      "after",
      (given) => beside(given)?.id,
    )) {
      const order = beatsOfScene(draft.active, sceneId).map((beat) => beat.id);
      const others = order.filter((other) => other !== id);
      const follows = beside(given);
      const index =
        given.after === undefined
          ? others.length
          : follows === undefined
            ? 0
            : draft.current("scene", follows.sceneId) === sceneId
              ? others.indexOf(follows.id) + 1
              : 0;
      if (follows !== undefined && index === 0) {
        if (isNew) draft.failed.add(ref);
        const beside = formatRef(follows);
        if (!draft.failed.has(beside))
          draft.fail(
            `${at}.after`,
            `${beside} is not another beat of ${nameOf("scene", sceneId)}. Give a beat of the same scene, or "start" for first.`,
          );
        continue;
      }
      if (isNew)
        create(draft, null, { at, id, ref, isNew, given }, ["name"], () => ({
          type: "addBeat",
          sceneId,
          id,
          index,
          name: given.name ?? "",
          summary: given.summary ?? "",
          purpose: given.purpose ?? "",
          ...(given.learns ? { learns: given.learns } : {}),
          ...(given.holdsBack ? { holdsBack: given.holdsBack } : {}),
        }));
      else if (given.after !== undefined && order.indexOf(id) !== index)
        draft.change(`${at}.after`, ref, "place", {
          type: "moveBeat",
          sceneId,
          id,
          index,
        });
    }
  return all;
}

function writeBeats(draft: Draft, all: readonly BeatEntry[]) {
  for (const entry of all) {
    const { at, id, sceneId, given } = entry;
    const beat = beatNamed(draft.active, { sceneId, id });
    if (beat === undefined) continue;
    patch(
      draft,
      entry,
      { ...beat, flashback: beat.flashback ?? false },
      ["name", "summary", "purpose", "learns", "holdsBack", "flashback"],
      ({ learns, holdsBack, ...changed }) => ({
        type: "setBeat",
        sceneId,
        id,
        ...changed,
        ...(learns === undefined ? {} : { learns: learns ?? "" }),
        ...(holdsBack === undefined ? {} : { holdsBack: holdsBack ?? "" }),
      }),
    );
    replaceList(
      draft,
      entry,
      "depicts",
      beat.depicts ?? [],
      given.depicts && draft.many(`${at}.depicts`, "event", given.depicts),
      eventRef,
      (depicts) => ({ type: "setBeatEvents", sceneId, id, depicts }),
    );
    replaceList(
      draft,
      entry,
      "pressures",
      beat.pressures ?? [],
      given.pressures &&
        draft.many(`${at}.pressures`, "drive", given.pressures),
      (drive) => nameOf("drive", drive),
      (pressures) => ({ type: "setBeatPressures", sceneId, id, pressures }),
    );
    for (const how of BEAT_LINK_KINDS)
      replaceList(
        draft,
        entry,
        how,
        beat[how] ?? [],
        given[how] && draft.refs(`${at}.${how}`, given[how]),
        formatRef,
        (refs) => ({ type: "setBeatLinks", sceneId, id, how, refs }),
      );
  }
}

function makeCounts(draft: Draft, args: WriteArgs) {
  const all = entries(draft, "counts", "count", args.counts);
  for (const entry of all.filter(({ isNew }) => isNew))
    create(draft, "count", entry, ["label"], () => ({
      type: "addCount",
      id: entry.id,
      label: entry.given.label ?? "",
      notes: entry.given.notes ?? "",
    }));
  return all;
}

function writeCounts(draft: Draft, all: readonly Entry<Written<"counts">>[]) {
  for (const entry of all) {
    const { at, id, ref, given } = entry;
    const count = find(draft.story.counts, id);
    if (count === undefined) continue;
    const of =
      given.of == null ? given.of : draft.one(`${at}.of`, "count", given.of);
    if (given.of != null && of === undefined) continue;
    const { of: _, ...rest } = given;
    patch(
      draft,
      { ...entry, given: { ...rest, ...(of === undefined ? {} : { of }) } },
      count,
      ["label", "notes", "total", "of", "threshold", "direction"],
      (changed) => ({ type: "updateCount", id, ...changed }),
    );
    if (given.about !== undefined)
      replaceList(
        draft,
        entry,
        "about",
        find(draft.active.counts, id)?.about ?? [],
        draft.refs(`${at}.about`, given.about),
        formatRef,
        (about) => ({ type: "updateCount", id, about }),
      );
    if (given.values === undefined) continue;
    const kept = new Set<string>();
    let whole = true;
    for (const [i, value] of given.values.entries()) {
      const path = `${at}.values[${i}]`;
      const event = draft.one(`${path}.at`, "event", value.at);
      if (event === undefined) {
        whole = false;
        continue;
      }
      if (kept.has(event))
        draft.fail(path, `${eventRef(event)} already has a value here.`);
      kept.add(event);
      const was = count.values.find((v) => v.at === event);
      if (
        was?.value === value.value &&
        (value.note === undefined || value.note === was.note)
      )
        continue;
      draft.change(path, ref, "values", {
        type: "setCount",
        id,
        at: event,
        value: value.value,
        ...(value.note === undefined ? {} : { note: value.note }),
      });
    }
    const gone = count.values.filter((v) => whole && !kept.has(v.at));
    for (const value of gone)
      draft.change(`${at}.values`, ref, "values", {
        type: "setCount",
        id,
        at: value.at,
        value: null,
      });
    draft.drop(
      ref,
      "values",
      gone.map((v) => `${v.value} at ${eventRef(v.at)}`),
    );
  }
}

type CandidateEntry = Entry<Written<"candidates">> & { questionId: string };

/** Facts, questions, answers and accounts, made with nothing linked yet. */
function makeStatements(draft: Draft, args: WriteArgs) {
  const facts = entries(draft, "facts", "fact", args.facts);
  for (const entry of facts.filter(({ isNew }) => isNew))
    create(draft, "fact", entry, ["text"], () => ({
      type: "addFact",
      id: entry.id,
      text: entry.given.text ?? "",
      about: [],
    }));
  const questions = entries(
    draft,
    "openQuestions",
    "openQuestion",
    args.openQuestions,
  );
  for (const entry of questions.filter(({ isNew }) => isNew))
    create(draft, "openQuestion", entry, ["question"], () => ({
      type: "addOpenQuestion",
      id: entry.id,
      question: entry.given.question ?? "",
      about: [],
      conflict: entry.given.conflict ?? false,
    }));
  const candidates = makeCandidates(draft, args.candidates);
  const readers = entries(
    draft,
    "readerQuestions",
    "readerQuestion",
    args.readerQuestions,
  );
  for (const entry of readers.filter(({ isNew }) => isNew))
    create(draft, "readerQuestion", entry, ["question"], () => ({
      type: "addReaderQuestion",
      id: entry.id,
      question: entry.given.question ?? "",
    }));
  const versions = entries(draft, "versions", "version", args.versions);
  for (const entry of versions.filter(({ isNew }) => isNew)) {
    const { at, id, given } = entry;
    create(draft, "version", entry, ["event", "text"], () => {
      const event = draft.one(`${at}.event`, "event", given.event ?? "");
      return event === undefined
        ? undefined
        : { type: "addVersion", id, event, text: given.text ?? "", by: [] };
    });
  }
  const knowledge = inOrder(
    draft,
    entries(draft, "knowledge", "knowledge", args.knowledge),
    "what",
    ({ what }) => (what?.kind === "knowledge" ? what.id : undefined),
  );
  for (const entry of knowledge.filter(({ isNew }) => isNew)) {
    const { at, id, given } = entry;
    create(draft, "knowledge", entry, ["actor", "how", "what"], () => {
      const actor = draft.one(`${at}.actor`, "actor", given.actor ?? "");
      const what = given.what && draft.ref(`${at}.what`, given.what);
      const range = span(draft, at, given);
      return actor === undefined || what === undefined || range === undefined
        ? undefined
        : {
            type: "addKnowledge",
            id,
            actor,
            how: given.how ?? "knows",
            what,
            ...held(range),
          };
    });
  }
  return { facts, questions, candidates, readers, versions, knowledge };
}

function makeCandidates(
  draft: Draft,
  records: WriteArgs["candidates"] = [],
): CandidateEntry[] {
  const seen = new Set<string>();
  return records.flatMap((given, i) => {
    const at = `candidates[${i}]`;
    const { questionId, id } = given.ref;
    const ref = formatRef(given.ref);
    if (seen.has(ref)) {
      draft.fail(at, `${ref} is given twice. Give each record once.`);
      return [];
    }
    seen.add(ref);
    if (draft.one(`${at}.ref`, "openQuestion", questionId) === undefined) {
      draft.failed.add(ref);
      return [];
    }
    const isNew = !refExists(draft.active, given.ref);
    const entry = { at, id, ref, isNew, given, questionId };
    if (isNew)
      create(draft, "openQuestion", entry, ["answer"], () => ({
        type: "addCandidate",
        questionId,
        id,
        answer: given.answer ?? "",
        touches: [],
      }));
    return [entry];
  });
}

function writeStatements(
  draft: Draft,
  {
    facts,
    questions,
    candidates,
    readers,
    versions,
    knowledge,
  }: ReturnType<typeof makeStatements>,
) {
  for (const entry of facts) {
    const { at, id, given } = entry;
    const fact = find(draft.active.facts, id);
    if (fact === undefined) continue;
    patch(draft, entry, fact, ["text"], (changed) => ({
      type: "updateFact",
      id,
      ...changed,
    }));
    replaceList(
      draft,
      entry,
      "about",
      fact.about,
      given.about && draft.refs(`${at}.about`, given.about),
      formatRef,
      (about) => ({ type: "updateFact", id, about }),
    );
  }
  for (const entry of versions) {
    const { at, id, ref, given } = entry;
    const version = find(draft.active.versions, id);
    if (version === undefined) continue;
    patch(draft, entry, version, ["text"], (changed) => ({
      type: "updateVersion",
      id,
      ...changed,
    }));
    if (given.event !== undefined && !entry.isNew) {
      const event = draft.one(`${at}.event`, "event", given.event);
      if (event !== undefined && event !== version.event)
        draft.change(`${at}.event`, ref, "event", {
          type: "updateVersion",
          id,
          event,
        });
    }
    replaceList(
      draft,
      entry,
      "by",
      version.by,
      given.by && draft.many(`${at}.by`, "actor", given.by),
      (actor) => nameOf("actor", actor),
      (by) => ({ type: "updateVersion", id, by }),
    );
  }
  for (const entry of candidates) {
    const { at, id, given, questionId } = entry;
    const candidate = draft.active.openQuestions
      .find((q) => q.id === questionId)
      ?.candidates.find((c) => c.id === id);
    if (candidate === undefined) continue;
    patch(draft, entry, candidate, ["answer"], (changed) => ({
      type: "updateCandidate",
      questionId,
      id,
      ...changed,
    }));
    replaceList(
      draft,
      entry,
      "touches",
      candidate.touches,
      given.touches && draft.refs(`${at}.touches`, given.touches),
      formatRef,
      (touches) => ({ type: "updateCandidate", questionId, id, touches }),
    );
  }
  for (const entry of questions) writeQuestion(draft, entry);
  // After the answers, so one that is no longer chosen can be ruled out.
  for (const entry of candidates) {
    const candidate = draft.active.openQuestions
      .find((q) => q.id === entry.questionId)
      ?.candidates.find((c) => c.id === entry.id);
    patch(draft, entry, candidate, ["rejected"], ({ rejected }) => ({
      type: "rejectCandidate",
      questionId: entry.questionId,
      id: entry.id,
      reason: rejected ?? null,
    }));
  }
  for (const entry of readers) {
    const { at, id, ref, given } = entry;
    const question = find(draft.active.readerQuestions, id);
    if (question === undefined) continue;
    patch(draft, entry, question, ["question"], (changed) => ({
      type: "updateReaderQuestion",
      id,
      question: changed.question ?? "",
    }));
    const end = (key: "opensAt" | "answeredAt") => {
      const scene = given[key];
      return scene === undefined
        ? (question[key] ?? null)
        : scene === null
          ? null
          : draft.one(`${at}.${key}`, "scene", scene);
    };
    const [opensAt, answeredAt] = [end("opensAt"), end("answeredAt")];
    if (opensAt === undefined || answeredAt === undefined) continue;
    if (
      opensAt !== (question.opensAt ?? null) ||
      answeredAt !== (question.answeredAt ?? null)
    )
      draft.change(at, ref, "scenes", {
        type: "setReaderQuestionScenes",
        id,
        opensAt,
        answeredAt,
      });
  }
  for (const entry of knowledge) writeKnowledge(draft, entry);
}

function writeQuestion(draft: Draft, entry: Entry<Written<"openQuestions">>) {
  const { at, id, ref, given } = entry;
  const question = find(draft.active.openQuestions, id);
  if (question === undefined) return;
  patch(draft, entry, question, ["question", "conflict"], (changed) => ({
    type: "updateOpenQuestion",
    id,
    ...changed,
  }));
  replaceList(
    draft,
    entry,
    "about",
    question.about,
    given.about && draft.refs(`${at}.about`, given.about),
    formatRef,
    (about) => ({ type: "updateOpenQuestion", id, about }),
  );
  if (given.answer === null) {
    if (isAnswered(question))
      draft.change(`${at}.answer`, ref, "answer", {
        type: "unanswerOpenQuestion",
        id,
      });
  } else if (given.answer !== undefined) {
    const path = `${at}.answer`;
    const chosen = draft.ref(path, given.answer);
    if (chosen?.kind === "candidate" && chosen.questionId !== id)
      draft.fail(
        path,
        `${formatRef(chosen)} is a candidate of another question.`,
      );
    else if (chosen !== undefined && chosen.id !== question.answer)
      draft.change(path, ref, "answer", {
        type: "answerOpenQuestion",
        id,
        candidateId: chosen.id,
      });
  }
  patch(draft, entry, question, ["leftOpen"], ({ leftOpen }) => ({
    type: "leaveForReader",
    id,
    reason: leftOpen ?? null,
  }));
}

function writeKnowledge(draft: Draft, entry: Entry<Written<"knowledge">>) {
  const { at, id, ref, given } = entry;
  const known = find(draft.active.knowledge, id);
  // A new one was made with everything it has.
  if (known === undefined || entry.isNew) return;
  if (given.actor !== undefined) {
    const actor = draft.one(`${at}.actor`, "actor", given.actor);
    if (actor !== undefined && actor !== known.actor)
      draft.fail(
        `${at}.actor`,
        `${ref} is what ${nameOf("actor", known.actor)} knows. Add another knowledge record for ${nameOf("actor", actor)}, and remove this one if it is wrong.`,
      );
  }
  patch(draft, entry, known, ["how"], (changed) => ({
    type: "updateKnowledge",
    id,
    ...changed,
  }));
  if (given.what !== undefined) {
    const what = draft.ref(`${at}.what`, given.what);
    if (what !== undefined && formatRef(what) !== formatRef(known.what))
      draft.change(`${at}.what`, ref, "what", {
        type: "updateKnowledge",
        id,
        what,
      });
  }
  const range = span(draft, at, given);
  if (range === undefined) return;
  patch(
    draft,
    { ...entry, given: range },
    known,
    ["since", "until"],
    (changed) => ({ type: "updateKnowledge", id, ...changed }),
  );
}

function writeGaps(draft: Draft, given: WriteArgs["deliberateGaps"] = []) {
  for (const [i, { gap, reason, ref: about }] of given.entries()) {
    const path = `deliberateGaps[${i}]`;
    const ref = about === undefined ? null : draft.ref(`${path}.ref`, about);
    if (ref === undefined) continue;
    const marked = draft.active.deliberateGaps.find(
      (mark) =>
        mark.gap === gap &&
        (mark.ref === null || ref === null
          ? mark.ref === ref
          : formatRef(mark.ref) === formatRef(ref)),
    );
    if ((marked?.reason ?? null) === reason) continue;
    draft.change(
      path,
      ref === null ? "world" : formatRef(ref),
      "deliberate gap",
      reason === null
        ? { type: "unmarkGapDeliberate", gap, ref }
        : { type: "markGapDeliberate", gap, ref, reason },
    );
  }
}

function writeRules(draft: Draft, given: WriteArgs["rules"]) {
  for (const entry of entries(draft, "rules", "rule", given)) {
    const { at, id, ref, given } = entry;
    if (entry.isNew) {
      create(draft, "rule", entry, ["name", "code"], () => ({
        type: "addRule",
        id,
        name: given.name ?? "",
        description: given.description ?? "",
        code: given.code ?? "",
        enabled: given.enabled ?? true,
        tags: given.tags ?? [],
      }));
      continue;
    }
    const rule = find(draft.active.rules, id);
    if (rule === undefined) continue;
    patch(
      draft,
      entry,
      rule,
      ["name", "description", "enabled"],
      (changed) => ({ type: "updateRule", id, ...changed }),
    );
    // Apart from the words, which are quoted back when they are written over.
    if (given.code !== undefined && given.code !== rule.code)
      draft.change(`${at}.code`, ref, "code", {
        type: "updateRule",
        id,
        code: given.code,
      });
    replaceList(
      draft,
      entry,
      "tags",
      rule.tags ?? [],
      given.tags && distinct(given.tags),
      (tag) => tag,
      (tags) => ({ type: "updateRule", id, tags }),
    );
  }
}

/** The commands that make `story` say what `args` gives, or every mistake. */
export function planWrite(
  story: Story,
  args: WriteArgs,
  documentIds?: ReadonlyMap<string, string>,
): Result<StoryPlan, Issue[]> {
  const draft = new Draft(story, documentIds);
  writeWorld(draft, args.world);
  // Everything is made, bare, before anything is linked.
  writeFolders(draft, args.folders);
  const articles = makeArticles(draft, args);
  const events = makeEvents(draft, args);
  const drives = makeDrives(draft, args);
  writeContainers(draft, "book", args.books);
  writeContainers(draft, "chapter", args.chapters);
  const scenes = writeScenes(draft, args.scenes);
  const beats = makeBeats(draft, args.beats);
  const counts = makeCounts(draft, args);
  const statements = makeStatements(draft, args);

  writeArticles(draft, articles);
  nestEvents(draft, events);
  for (const entry of events) writeEvent(draft, entry);
  writeDrives(draft, drives);
  writeCounts(draft, counts);
  writeStatements(draft, statements);
  writeSceneLinks(draft, scenes);
  writeBeats(draft, beats);
  writeWorldRecords(draft, args);
  writeGaps(draft, args.deliberateGaps);
  writeRules(draft, args.rules);
  return draft.plan();
}

// -------------------------------------------------------------- Taking away

/** A ref `remove` takes: any record's, or a book's, chapter's or folder's. */
export type Removable = Ref | WorldTarget | { kind: ContainerKind; id: string };

export const removableText = (target: Removable): string =>
  target.kind === "candidate" || target.kind === "beat"
    ? formatRef(target)
    : nameOf(target.kind, target.id);

const REMOVES = {
  actor: "removeActor",
  drive: "removeDrive",
  fact: "removeFact",
  readerQuestion: "removeReaderQuestion",
  event: "removeEvent",
  scene: "removeScene",
  openQuestion: "removeOpenQuestion",
  version: "removeVersion",
  knowledge: "removeKnowledge",
  object: "removeObject",
  entity: "removeEntity",
  count: "removeCount",
  rule: "removeRule",
  book: "removeBook",
  chapter: "removeChapter",
  folder: "removeFolder",
  relationship: "removeRelationship",
  etude: "removeEtude",
} as const satisfies Record<
  RefKind | ContainerKind | "relationship" | "etude",
  StoryCommand["type"]
>;

const RESTORES: Partial<
  Record<Removable["kind"], Extract<StoryCommand, { id: string }>["type"]>
> = {
  actor: "restoreActor",
  scene: "restoreScene",
  object: "restoreObject",
  entity: "restoreEntity",
};

/** Compound keys come from search and read. Match their canonical encoding
 * against active records inside the edit, without parsing user-supplied IDs.
 * Neither kind owns an editor that needs closing before the story is read. */
function removeCommand(
  target: Removable,
  story?: Story,
): StoryCommand | undefined {
  switch (target.kind) {
    case "entity-state": {
      const state = story?.entityStates.find((s) => stateId(s) === target.id);
      if (!state) return undefined;
      const { subject, attribute, event } = state;
      return {
        type: "removeEntityState",
        subject,
        attribute,
        ...(event === undefined ? {} : { event }),
      };
    }
    case "etude-link": {
      const link = story?.etudeLinks.find((l) => linkId(l) === target.id);
      return link && { type: "removeEtudeLink", ...link };
    }
    case "candidate":
      return {
        type: "removeCandidate",
        questionId: target.questionId,
        id: target.id,
      };
    case "beat":
      return { type: "removeBeat", sceneId: target.sceneId, id: target.id };
    default:
      return { type: REMOVES[target.kind], id: target.id };
  }
}

export const beforeRemove = (refs: readonly Removable[]) =>
  refs.flatMap((target) => removeCommand(target) ?? []);

export const removedBy = (command: StoryCommand): string | undefined => {
  if (command.type === "removeEntityState")
    return nameOf("entity-state", stateId(command));
  if (command.type === "removeEtudeLink")
    return nameOf("etude-link", linkId(command));
  if (command.type === "removeCandidate")
    return formatRef({
      kind: "candidate",
      questionId: command.questionId,
      id: command.id,
    });
  if (command.type === "removeBeat")
    return formatRef({
      kind: "beat",
      sceneId: command.sceneId,
      id: command.id,
    });
  const kind = (Object.keys(REMOVES) as (keyof typeof REMOVES)[]).find(
    (each) => REMOVES[each] === command.type,
  );
  return kind === undefined || !("id" in command)
    ? undefined
    : nameOf(kind, command.id);
};

/**
 * What several plans did, made one after another, as one: a record made and
 * then changed was made, and one made and then removed never was.
 */
export function onePlan(plans: readonly StoryPlan[]): StoryPlan {
  const created = new Set<string>();
  const removed = new Set<string>();
  const restored = new Set<string>();
  const changed = new Map<string, Set<string>>();
  for (const plan of plans) {
    for (const ref of plan.created)
      if (!removed.delete(ref)) created.add(ref);
      else changed.set(ref, new Set(["everything"]));
    for (const ref of plan.restored)
      if (!removed.delete(ref)) restored.add(ref);
    for (const { ref, fields } of plan.changed)
      if (!created.has(ref))
        changed.set(ref, new Set([...(changed.get(ref) ?? []), ...fields]));
    for (const ref of plan.removed) {
      changed.delete(ref);
      if (!created.delete(ref) && !restored.delete(ref)) removed.add(ref);
    }
  }
  const field = (of: { ref: string; field: string }) =>
    JSON.stringify([of.ref, of.field]);
  const replaced = new Map<string, StoryPlan["replaced"][number]>();
  const dropped = new Map<string, Dropped>();
  // Said of a record that was there before and still is.
  const kept = ({ ref }: { ref: string }) => changed.has(ref);
  for (const plan of plans) {
    // What the first one wrote over is what was there to begin with.
    for (const each of plan.replaced)
      if (kept(each) && !replaced.has(field(each)))
        replaced.set(field(each), each);
    for (const each of plan.dropped)
      if (kept(each))
        dropped.set(field(each), {
          ...each,
          items: distinct([
            ...(dropped.get(field(each))?.items ?? []),
            ...each.items,
          ]),
        });
  }
  return {
    commands: plans.flatMap(({ commands }) => commands),
    created: [...created],
    changed: [...changed].map(([ref, fields]) => ({
      ref,
      fields: [...fields],
    })),
    removed: [...removed],
    restored: [...restored],
    dropped: [...dropped.values()],
    replaced: [...replaced.values()],
    notes: distinct(plans.flatMap(({ notes }) => notes)),
    texts: plans.flatMap(({ texts }) => texts),
  };
}

const partsOf = (story: Story, id: string) =>
  resolveEventHierarchy(story.timeline.events).children.get(id) ?? [];

export function planRemove(
  story: Story,
  {
    refs,
    restore,
  }: { refs: readonly Removable[]; restore: readonly Removable[] },
): Result<StoryPlan, Issue[]> {
  const draft = new Draft(story);
  const known = (target: Removable) =>
    target.kind === "candidate" || target.kind === "beat"
      ? refExists(draft.active, target)
      : draft.has(target.kind, target.id);
  const there = new Set(refs.filter(known).map(removableText));
  const restored: string[] = [];
  for (const [i, target] of restore.entries()) {
    const type = RESTORES[target.kind];
    const text = removableText(target);
    if (type === undefined || !inTrash(story, target))
      draft.fail(`restore[${i}]`, `${text} is not in Trash.`);
    else if (
      draft.run(`restore[${i}]`, { type, id: target.id } as StoryCommand)
    )
      restored.push(text);
  }
  const removed: string[] = [];
  /** Events that were part of one this takes away. */
  const moved = new Set<string>();
  for (const [i, target] of refs.entries()) {
    const text = removableText(target);
    const path = `refs[${i}]`;
    if (!there.has(text)) {
      if (target.kind === "candidate" || target.kind === "beat")
        draft.fail(path, `${text} does not exist.`);
      else {
        // Not there before the restores, and found now.
        const found = draft.one(path, target.kind, target.id);
        if (found === target.id)
          draft.fail(path, `${text} is also in restore. Give one of the two.`);
        else if (found !== undefined)
          draft.fail(
            path,
            `${text} was merged into ${nameOf(target.kind, found)}. To take that one away, give its ref.`,
          );
      }
      continue;
    }
    // One that went with another in the list is gone as asked.
    const parts =
      target.kind === "event" ? partsOf(draft.story, target.id) : [];
    if (known(target)) {
      const command = removeCommand(target, draft.active);
      if (!command) throw new Error(`Missing removal command for ${text}`);
      if (!draft.run(path, command)) continue;
    }
    for (const part of parts) moved.add(part);
    if (!removed.includes(text)) removed.push(text);
  }
  const { parents } = resolveEventHierarchy(draft.story.timeline.events);
  for (const part of moved) {
    if (!draft.has("event", part)) continue;
    const parent = parents.get(part);
    draft.notes.push(
      `${eventRef(part)} is now part of ${parent === undefined ? "no other event" : eventRef(parent)}.`,
    );
  }
  return draft.plan().map((plan) => ({ ...plan, removed, restored }));
}

/** Full-record setters need the previous values of omitted fields. All
 * possible link targets have been created before this pass. */
function writeWorldRecords(draft: Draft, args: WriteArgs) {
  const span = (
    given: { since?: string | null; until?: string | null },
    was?: { since?: string; until?: string },
  ) => {
    const since = given.since === undefined ? was?.since : given.since;
    const until = given.until === undefined ? was?.until : given.until;
    return { ...(since ? { since } : {}), ...(until ? { until } : {}) };
  };
  function save<T extends Relationship | Etude | EntityState>(
    at: string,
    ref: string,
    was: T | undefined,
    next: T,
    command: StoryCommand,
  ) {
    if (was && sameStoryRecord(was, next)) return;
    if (!draft.run(at, command)) return;
    if (!was) {
      draft.created.add(ref);
      return;
    }
    const fields = new Set<string>();
    for (const key of new Set([...Object.keys(was), ...Object.keys(next)])) {
      const old: unknown = Reflect.get(was, key);
      const value: unknown = Reflect.get(next, key);
      if (same(old, value)) continue;
      fields.add(key);
      if (typeof old === "string" && isProse(old))
        draft.replaced.push({ ref, field: key, was: old });
    }
    draft.changed.set(ref, fields);
  }
  for (const { at, ref, id, given: g } of entries(
    draft,
    "relationships",
    "relationship",
    args.relationships,
  )) {
    const was = find(draft.active.relationships, id);
    const from = g.from ? draft.ref(`${at}.from`, g.from) : was?.from;
    const to = g.to ? draft.ref(`${at}.to`, g.to) : was?.to;
    const kind = g.kind ?? was?.kind;
    if (!from || !to || !kind) {
      draft.fail(at, "A relationship needs from, to and kind.");
      continue;
    }
    const inverseKind =
      g.inverseKind === undefined ? was?.inverseKind : g.inverseKind;
    const next = normalizedRelationship({
      id,
      from,
      to,
      kind,
      ...(inverseKind ? { inverseKind } : {}),
      note: g.note ?? was?.note ?? "",
      ...span(g, was),
    });
    save(at, ref, was, next, { type: "setRelationship", ...next });
  }
  for (const { at, ref, id, given: g } of entries(
    draft,
    "etudes",
    "etude",
    args.etudes,
  )) {
    const was = find(draft.story.etudes, id);
    const title = g.title ?? was?.title;
    const scope = g.scope ?? was?.scope;
    if (!title || !scope) {
      draft.fail(at, "An Etude needs title and scope.");
      continue;
    }
    const outcome = g.outcome === undefined ? was?.outcome : g.outcome;
    const trajectory =
      g.trajectory === undefined ? was?.trajectory : g.trajectory;
    const next = {
      id,
      title,
      scope,
      summary: g.summary ?? was?.summary ?? "",
      ...span(g, was),
      ...(outcome ? { outcome } : {}),
      ...(trajectory ? { trajectory } : {}),
    };
    save(at, ref, was, next, { type: "setEtude", ...next });
  }
  const seen = new Set<string>();
  for (const [i, g] of (args.entityStates ?? []).entries()) {
    const at = `entityStates[${i}]`;
    const subject = draft.ref(`${at}.subject`, g.subject);
    const value =
      typeof g.value === "string" ? g.value : draft.ref(`${at}.value`, g.value);
    if (!subject || value === undefined) continue;
    const key = {
      subject,
      attribute: normalizeStateAttribute(g.attribute),
      ...(g.event ? { event: g.event } : {}),
    };
    const id = stateId(key);
    const ref = nameOf("entity-state", id);
    if (seen.has(ref)) {
      draft.fail(at, "Give one value per subject, attribute and event.");
      continue;
    }
    seen.add(ref);
    const was = draft.active.entityStates.find((s) => stateId(s) === id);
    const note = g.note === undefined ? was?.note : g.note;
    const next = {
      ...key,
      id: g.id ?? was?.id ?? id,
      value,
      ...(note != null ? { note } : {}),
    };
    save(at, ref, was, next, { type: "setEntityState", ...next });
  }
  for (const [i, g] of (args.etudeLinks ?? []).entries()) {
    const at = `etudeLinks[${i}]`;
    const target = g.remove ? g.target : draft.ref(`${at}.target`, g.target);
    if (!target) continue;
    const link = { etudeId: g.etude, target };
    const id = linkId(link);
    const ref = nameOf("etude-link", id);
    if (seen.has(ref)) {
      draft.fail(at, "Give each Etude link once.");
      continue;
    }
    seen.add(ref);
    if (g.remove) {
      draft.change(at, nameOf("etude", g.etude), "etudeLinks", {
        type: "removeEtudeLink",
        ...link,
      });
      draft.drop(nameOf("etude", g.etude), "etudeLinks", [formatRef(target)]);
    } else if (
      !draft.active.etudeLinks.some((l) => linkId(l) === id) &&
      draft.run(at, { type: "setEtudeLink", ...link })
    )
      draft.created.add(ref);
  }
}
