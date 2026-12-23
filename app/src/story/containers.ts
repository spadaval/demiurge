/** Durable manuscript containers. Only Story.scenes determines telling order. */
import { err, ok, type Result } from "neverthrow";
import type { AuthoredTimes, CraftMetadata } from "./metadata";
import type { Scene, Story } from "./story";

export type Container = {
  id: string;
  title: string;
  synopsis: string;
  notes: string;
  status?: string;
  wordTarget?: number;
  /** Empty containers sit before this scene, or at the end if absent. */
  beforeSceneId?: string;
  /** Orders empty siblings sharing a boundary, never populated containers. */
  order: number;
} & AuthoredTimes;
export type LegacyScene = Scene & { book?: string; chapter?: string };
export type Book = Container & CraftMetadata;
export type Chapter = Container & { bookId?: string };

export const migrationId = (kind: "book" | "chapter", sceneId: string) =>
  `demiurge:legacy-${kind}:${encodeURIComponent(sceneId)}`;

/** A pure, complete-run migration. Never call it on a v2 story. */
export function migrateContainers(
  story: Omit<Story, "scenes"> & { scenes: LegacyScene[] },
): Story {
  const books: Book[] = [];
  const chapters: Chapter[] = [];
  let book: Book | undefined;
  let chapter: Chapter | undefined;
  let previous: LegacyScene | undefined;
  const scenes = story.scenes.map((scene, index) => {
    if (index === 0 || scene.book !== previous?.book) {
      book =
        scene.book === undefined
          ? undefined
          : {
              id: migrationId("book", scene.id),
              title: scene.book,
              synopsis: "",
              notes: "",
              order: index,
            };
      if (book) books.push(book);
      chapter = undefined;
    }
    if (
      index === 0 ||
      scene.book !== previous?.book ||
      scene.chapter !== previous?.chapter
    ) {
      chapter =
        scene.chapter === undefined
          ? undefined
          : {
              id: migrationId("chapter", scene.id),
              title: scene.chapter,
              synopsis: "",
              notes: "",
              order: index,
              ...(book ? { bookId: book.id } : {}),
            };
      if (chapter) chapters.push(chapter);
    }
    previous = scene;
    const { book: _book, chapter: _chapter, ...rest } = scene;
    return {
      ...rest,
      ...(book ? { bookId: book.id } : {}),
      ...(chapter ? { chapterId: chapter.id } : {}),
    };
  });
  return { ...story, books, chapters, scenes };
}

/** Dangling parent IDs may arrive in a later sync batch. Do not repair them. */
export function containerProblem(story: Story): string | undefined {
  for (const key of ["bookId", "chapterId"] as const) {
    const finished = new Set<string>();
    let previous: string | undefined;
    for (const scene of story.scenes) {
      const id = scene[key];
      if (id !== previous) {
        if (previous !== undefined) finished.add(previous);
        if (id !== undefined && finished.has(id))
          return `This would split the ${key === "bookId" ? "book" : "chapter"} “${(key === "bookId" ? story.books : story.chapters).find((c) => c.id === id)?.title || "Untitled"}”. Move the whole ${key === "bookId" ? "book" : "chapter"}, or use the story agent to move this scene with a destination book and chapter.`;
        previous = id;
      }
      if (key === "chapterId" && id !== undefined) {
        const chapter = story.chapters.find((c) => c.id === id);
        if (chapter && chapter.bookId !== scene.bookId)
          return `The scene “${scene.title || "Untitled"}” and chapter “${chapter.title || "Untitled"}” must belong to the same book.`;
      }
    }
  }
  return undefined;
}

export function sceneMembership(
  story: Story,
  scene: Scene,
  bookId: string | null,
  chapterId: string | null,
): Result<Scene, string> {
  if (bookId !== null && !story.books.some((b) => b.id === bookId))
    return err(`book ${bookId} does not exist`);
  const chapter =
    chapterId === null
      ? undefined
      : story.chapters.find((c) => c.id === chapterId);
  if (chapterId !== null && !chapter)
    return err(`chapter ${chapterId} does not exist`);
  if (chapter && chapter.bookId !== (bookId ?? undefined))
    return err(`chapter ${chapter.id} belongs to another book`);
  const { bookId: _b, chapterId: _c, ...rest } = scene;
  return ok({
    ...rest,
    ...(bookId === null ? {} : { bookId }),
    ...(chapterId === null ? {} : { chapterId }),
  });
}

function siblingBoundary(story: Story, index: number, bookId?: string): number {
  const anchor = story.scenes[index];
  if (!anchor) return story.scenes.length;
  if (bookId === undefined && anchor.bookId !== undefined)
    return story.scenes.findIndex((s) => s.bookId === anchor.bookId);
  if (anchor.chapterId !== undefined)
    return story.scenes.findIndex((s) => s.chapterId === anchor.chapterId);
  return index;
}

/** Resolve empty placement without ever sorting populated scenes by order. */
export function containerPosition(
  story: Story,
  container: Container,
  kind: "book" | "chapter",
): number {
  const key = kind === "book" ? "bookId" : "chapterId";
  const first = story.scenes.findIndex((s) => s[key] === container.id);
  if (first !== -1) return first;
  if (kind === "chapter") {
    const parent = story.chapters.find((c) => c.id === container.id)?.bookId;
    const book = story.books.find((b) => b.id === parent);
    if (book) {
      const first = story.scenes.findIndex((s) => s.bookId === parent);
      if (first === -1) return containerPosition(story, book, "book");
      const anchor = story.scenes.findIndex(
        (s) => s.id === container.beforeSceneId && s.bookId === parent,
      );
      return anchor === -1
        ? story.scenes.reduce(
            (last, s, index) => (s.bookId === parent ? index : last),
            -1,
          ) + 1
        : siblingBoundary(story, anchor, parent);
    }
  }
  const anchor = story.scenes.findIndex(
    (s) => s.id === container.beforeSceneId,
  );
  return anchor === -1 ? story.scenes.length : siblingBoundary(story, anchor);
}

/** Sibling containers for a view: scene order wins, order breaks empty ties only. */
export function containersInOrder(
  story: Story,
  kind: "book" | "chapter",
  bookId?: string,
): Container[] {
  const key = kind === "book" ? "bookId" : "chapterId";
  const items =
    kind === "book"
      ? story.books
      : story.chapters.filter((c) => c.bookId === bookId);
  const populated = new Set(story.scenes.map((s) => s[key]));
  return [...items].sort((a, b) => {
    const position =
      containerPosition(story, a, kind) - containerPosition(story, b, kind);
    if (position) return position;
    const hasA = populated.has(a.id);
    const hasB = populated.has(b.id);
    if (hasA !== hasB) return hasA ? 1 : -1;
    return (
      (!hasA ? a.order - b.order : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
  });
}

export type ContainerFields = {
  title?: string;
  synopsis?: string;
  notes?: string;
  status?: string | null;
  wordTarget?: number | null;
};
export type ContainerCommand =
  | ({ type: "addBook"; id: string; title: string } & ContainerFields)
  | ({
      type: "addChapter";
      id: string;
      title: string;
      bookId: string | null;
    } & ContainerFields)
  | ({ type: "updateBook"; id: string } & ContainerFields)
  | ({ type: "updateChapter"; id: string } & ContainerFields)
  | { type: "moveBook"; id: string; index: number; order?: number }
  | {
      type: "moveChapter";
      id: string;
      bookId: string | null;
      index: number;
      order?: number;
    }
  /**
   * Dissolves the container: its chapters and scenes keep their place in the
   * telling and go to its parent, or to no book at all. Nothing in it goes.
   */
  | { type: "removeBook"; id: string }
  | { type: "removeChapter"; id: string };

function fields(container: Container, change: ContainerFields): Container {
  const { status: oldStatus, wordTarget: oldTarget, ...rest } = container;
  const status = change.status === undefined ? oldStatus : change.status;
  const wordTarget =
    change.wordTarget === undefined ? oldTarget : change.wordTarget;
  return {
    ...rest,
    title: change.title ?? container.title,
    synopsis: change.synopsis ?? container.synopsis,
    notes: change.notes ?? container.notes,
    ...(status == null ? {} : { status }),
    ...(wordTarget == null ? {} : { wordTarget }),
  };
}

export function applyContainerCommand(
  story: Story,
  command: ContainerCommand,
): Result<Story, string> {
  if (
    "wordTarget" in command &&
    command.wordTarget != null &&
    (!Number.isInteger(command.wordTarget) || command.wordTarget < 0)
  )
    return err("wordTarget must be a nonnegative integer");
  const isBook = command.type.endsWith("Book");
  const items = isBook ? story.books : story.chapters;
  const found = items.find((c) => c.id === command.id);
  if (command.type === "addBook" || command.type === "addChapter") {
    if (command.id.trim() === "" || found)
      return err(`container ID ${command.id} is empty or already exists`);
    if (
      command.type === "addChapter" &&
      command.bookId !== null &&
      !story.books.some((b) => b.id === command.bookId)
    )
      return err(`book ${command.bookId} does not exist`);
    const added = fields(
      {
        id: command.id,
        title: command.title,
        synopsis: "",
        notes: "",
        order: items.length,
      },
      command,
    );
    return ok(
      command.type === "addBook"
        ? { ...story, books: [...story.books, added] }
        : {
            ...story,
            chapters: [
              ...story.chapters,
              {
                ...added,
                ...(command.bookId === null ? {} : { bookId: command.bookId }),
              },
            ],
          },
    );
  }
  if (!found) return err(`container ${command.id} does not exist`);
  if (command.type === "updateBook")
    return ok({
      ...story,
      books: story.books.map((c) =>
        c.id === found.id ? fields(c, command) : c,
      ),
    });
  if (command.type === "updateChapter")
    return ok({
      ...story,
      chapters: story.chapters.map((c) =>
        c.id === found.id
          ? {
              ...fields(c, command),
              ...(c.bookId === undefined ? {} : { bookId: c.bookId }),
            }
          : c,
      ),
    });
  if (command.type === "removeBook" || command.type === "removeChapter")
    return ok(dissolve(story, command.id, isBook ? "book" : "chapter"));
  if (command.type !== "moveBook" && command.type !== "moveChapter")
    return err("unknown container command");
  if (
    command.type === "moveChapter" &&
    command.bookId !== null &&
    !story.books.some((b) => b.id === command.bookId)
  )
    return err(`book ${command.bookId} does not exist`);
  if (command.order !== undefined && !Number.isFinite(command.order))
    return err("order must be finite");
  const key = isBook ? "bookId" : "chapterId";
  const moving = story.scenes.filter((s) => s[key] === command.id);
  const rest = story.scenes.filter((s) => s[key] !== command.id);
  if (
    !Number.isInteger(command.index) ||
    command.index < 0 ||
    command.index > rest.length
  )
    return err(
      `index must be a whole number from 0 to ${rest.length} after removing the container's scenes`,
    );
  const left = rest[command.index - 1];
  const right = rest[command.index];
  if (isBook || (command.type === "moveChapter" && command.bookId === null)) {
    if (left?.bookId !== undefined && left.bookId === right?.bookId)
      return err(
        "Choose a boundary outside the neighboring book, or move the chapter into that book.",
      );
  } else if (command.type === "moveChapter") {
    const first = rest.findIndex((s) => s.bookId === command.bookId);
    const last = rest.reduce(
      (last, s, index) => (s.bookId === command.bookId ? index : last),
      -1,
    );
    if (first !== -1 && (command.index < first || command.index > last + 1))
      return err("The chapter's destination must lie within its book.");
    if (
      first === -1 &&
      left?.bookId !== undefined &&
      left.bookId === right?.bookId
    )
      return err("The empty destination book cannot split another book.");
  }
  if (left?.chapterId !== undefined && left.chapterId === right?.chapterId)
    return err("Choose a boundary outside the neighboring chapter.");
  // Save plan sends a move even when the writer kept the same position.
  // Avoid manufacturing a new anchor or rewriting an equivalent boundary.
  const sameParent =
    command.type === "moveBook" ||
    (found as Chapter).bookId === (command.bookId ?? undefined);
  if (
    sameParent &&
    (command.order === undefined || command.order === found.order) &&
    command.index ===
      containerPosition(story, found, isBook ? "book" : "chapter") &&
    !containerProblem(story)
  )
    return ok(story);
  // At book end, the next scene belongs to a different parent.
  // Linking it here would move this chapter if that scene joined the book.
  const anchor =
    command.type === "moveChapter" &&
    command.bookId !== null &&
    right?.bookId !== command.bookId
      ? undefined
      : right?.id;
  const { beforeSceneId: _anchor, ...withoutAnchor } = found;
  // Scene order alone places populated containers. Keep an existing record
  // untouched on an order-only move so it can sync beside an offline rename.
  const placed = {
    ...(moving.length && sameParent ? found : withoutAnchor),
    ...(moving.length || anchor === undefined ? {} : { beforeSceneId: anchor }),
    order: command.order ?? found.order,
  };
  if (command.type === "moveChapter") {
    const { bookId: _book, ...chapter } = placed as Chapter;
    const movedChapter = {
      ...chapter,
      ...(command.bookId === null ? {} : { bookId: command.bookId }),
    };
    const scenes = moving.map(({ bookId: _b, ...s }) => ({
      ...s,
      ...(command.bookId === null ? {} : { bookId: command.bookId }),
    }));
    const next = {
      ...story,
      chapters: story.chapters.map((c) =>
        c.id === found.id ? movedChapter : c,
      ),
      scenes: [
        ...rest.slice(0, command.index),
        ...scenes,
        ...rest.slice(command.index),
      ],
    };
    const problem = containerProblem(next);
    if (problem) return err(problem);
    return ok(preserveSiblingPlacement(story, next, moving));
  }
  const next = {
    ...story,
    books: story.books.map((b) => (b.id === found.id ? placed : b)),
    scenes: [
      ...rest.slice(0, command.index),
      ...moving,
      ...rest.slice(command.index),
    ],
  };
  const problem = containerProblem(next);
  return problem ? err(problem) : ok(next);
}

/** A book, a chapter or a scene standing directly in its parent. */
export interface Placed {
  readonly kind: "book" | "chapter" | "scene";
  readonly id: string;
  readonly position: number;
  readonly order: number;
  readonly empty: boolean;
}

/**
 * What stands directly in a book, or without one at the top of the
 * manuscript, in the order it is shown. Scenes keep the telling order; an
 * empty book or chapter stands before what shares its boundary.
 */
export function siblingsInOrder(story: Story, bookId?: string): Placed[] {
  const placed: Placed[] = [];
  const container = (kind: "book" | "chapter", c: Container) => {
    const key = kind === "book" ? "bookId" : "chapterId";
    placed.push({
      kind,
      id: c.id,
      position: containerPosition(story, c, kind),
      order: c.order,
      empty: !story.scenes.some((s) => s[key] === c.id),
    });
  };
  for (const c of story.chapters)
    if (c.bookId === bookId) container("chapter", c);
  if (bookId === undefined) for (const b of story.books) container("book", b);
  story.scenes.forEach((s, position) => {
    const direct =
      s.bookId === bookId &&
      (s.chapterId === undefined ||
        !story.chapters.some((c) => c.id === s.chapterId));
    // A missing book is shown in place while sync delivers its record.
    const orphan =
      bookId === undefined &&
      s.bookId !== undefined &&
      !story.books.some((b) => b.id === s.bookId);
    if (direct || orphan)
      placed.push({
        kind: "scene",
        id: s.id,
        position,
        order: 0,
        empty: false,
      });
  });
  return placed.sort(
    (a, b) =>
      a.position - b.position ||
      Number(b.empty) - Number(a.empty) ||
      (a.empty ? a.order - b.order : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/**
 * Anchors every empty container of `after` where it stood in `before`. Both
 * hold the same scenes in the same order; only memberships differ, which can
 * change where an anchor resolves to.
 */
function keepEmptyPlaces(before: Story, after: Story): Story {
  const hold = <T extends Chapter>(items: T[], kind: "book" | "chapter") =>
    items.map((item) => {
      const was = (kind === "book" ? before.books : before.chapters).find(
        (c) => c.id === item.id,
      );
      const key = kind === "book" ? "bookId" : "chapterId";
      if (!was || after.scenes.some((s) => s[key] === item.id)) return item;
      const at = containerPosition(before, was, kind);
      if (at === containerPosition(after, item, kind)) return item;
      const { beforeSceneId: _anchor, ...rest } = item;
      const next = after.scenes[at];
      return next && (item.bookId === undefined || next.bookId === item.bookId)
        ? ({ ...rest, beforeSceneId: next.id } as T)
        : (rest as T);
    });
  return {
    ...after,
    books: hold(after.books, "book"),
    chapters: hold(after.chapters, "chapter"),
  };
}

function dissolve(story: Story, id: string, kind: "book" | "chapter"): Story {
  if (kind === "chapter")
    return keepEmptyPlaces(story, {
      ...story,
      chapters: story.chapters.filter((c) => c.id !== id),
      scenes: story.scenes.map((s) => {
        if (s.chapterId !== id) return s;
        const { chapterId: _chapter, ...rest } = s;
        return rest;
      }),
    });
  const inside = containersInOrder(story, "chapter", id).map((c) => c.id);
  const next = keepEmptyPlaces(story, {
    ...story,
    books: story.books.filter((b) => b.id !== id),
    chapters: story.chapters.map((c) => {
      if (c.bookId !== id) return c;
      const { bookId: _book, ...rest } = c;
      return rest;
    }),
    scenes: story.scenes.map((s) => {
      if (s.bookId !== id) return s;
      const { bookId: _book, ...rest } = s;
      return rest;
    }),
  });
  // Empty chapters of the book can now share a boundary with empty roots.
  // Only then does `order` place them, so renumber just those.
  const rank = new Map<string, number>();
  for (const c of siblingsInOrder(story))
    for (const each of c.id === id ? inside : [c.id]) rank.set(each, rank.size);
  const empties = (["book", "chapter"] as const).flatMap((k) =>
    (k === "book"
      ? next.books
      : next.chapters.filter((c) => c.bookId === undefined)
    )
      .filter(
        (c) =>
          !next.scenes.some(
            (s) => s[k === "book" ? "bookId" : "chapterId"] === c.id,
          ),
      )
      .map((c) => ({ id: c.id, at: containerPosition(next, c, k) })),
  );
  const crowded = new Set(
    empties
      .filter((e) =>
        empties.some(
          (peer) =>
            peer.at === e.at &&
            peer.id !== e.id &&
            empties.some((x) => x.at === e.at && inside.includes(x.id)),
        ),
      )
      .map((e) => e.id),
  );
  const ranked = <T extends Container>(items: T[]) =>
    items.map((c) =>
      crowded.has(c.id) ? { ...c, order: rank.get(c.id) ?? c.order } : c,
    );
  return {
    ...next,
    books: ranked(next.books),
    chapters: ranked(next.chapters),
  };
}

/** What a removed book or chapter was, and held: all that Undo needs. */
export type RemovedContainer = {
  readonly chapters: readonly string[];
  readonly scenes: readonly string[];
} & (
  | { readonly kind: "book"; readonly record: Book }
  | { readonly kind: "chapter"; readonly record: Chapter }
);

/** Read this from the story before the removal. */
export function containerToRemove(
  story: Story,
  kind: "book" | "chapter",
  id: string,
): RemovedContainer | undefined {
  const key = kind === "book" ? "bookId" : "chapterId";
  const scenes = story.scenes.filter((s) => s[key] === id).map((s) => s.id);
  if (kind === "book") {
    const record = story.books.find((b) => b.id === id);
    return (
      record && {
        kind,
        record,
        scenes,
        chapters: story.chapters
          .filter((c) => c.bookId === id)
          .map((c) => c.id),
      }
    );
  }
  const record = story.chapters.find((c) => c.id === id);
  return record && { kind, record, scenes, chapters: [] };
}

/**
 * Brings back a removed book or chapter with everything written on it, and
 * whatever it held that nobody has filed elsewhere since. When its scenes no
 * longer stand together it comes back empty, rather than move any of them.
 */
export function restoreContainer(
  story: Story,
  removed: RemovedContainer,
): Result<{ story: Story; whole: boolean }, string> {
  const { kind, record } = removed;
  if (
    (kind === "book" ? story.books : story.chapters).some(
      (c) => c.id === record.id,
    )
  )
    return ok({ story, whole: true });
  let next: Story;
  if (kind === "book") {
    const chapters = new Set(
      story.chapters
        .filter(
          (c) => c.bookId === undefined && removed.chapters.includes(c.id),
        )
        .map((c) => c.id),
    );
    next = {
      ...story,
      books: [...story.books, record],
      chapters: story.chapters.map((c) =>
        chapters.has(c.id) ? { ...c, bookId: record.id } : c,
      ),
      scenes: story.scenes.map((s) =>
        s.bookId === undefined &&
        (s.chapterId === undefined
          ? removed.scenes.includes(s.id)
          : chapters.has(s.chapterId))
          ? { ...s, bookId: record.id }
          : s,
      ),
    };
  } else {
    const parent =
      record.bookId !== undefined &&
      story.books.some((b) => b.id === record.bookId)
        ? record.bookId
        : undefined;
    const { bookId: _book, ...rest } = record;
    next = {
      ...story,
      chapters: [
        ...story.chapters,
        parent === undefined ? rest : { ...rest, bookId: parent },
      ],
      scenes: story.scenes.map((s) =>
        removed.scenes.includes(s.id) &&
        s.chapterId === undefined &&
        s.bookId === parent
          ? { ...s, chapterId: record.id }
          : s,
      ),
    };
  }
  next = keepEmptyPlaces(story, next);
  if (!containerProblem(next)) return ok({ story: next, whole: true });
  const alone: Story =
    kind === "book"
      ? { ...story, books: [...story.books, record] }
      : { ...story, chapters: next.chapters };
  const problem = containerProblem(alone);
  return problem ? err(problem) : ok({ story: alone, whole: false });
}

/**
 * Where a scene belongs after a move that names no book or chapter. A scene
 * that holds its chapter (or book) alone would otherwise take the heading
 * along; instead it joins the scene it has just passed, and its old chapter
 * stays where it was, empty.
 */
export function passedMembership(
  story: Story,
  scene: Scene,
  index: number,
): { bookId: string | null; chapterId: string | null } | undefined {
  const from = story.scenes.indexOf(scene);
  const alone = (["bookId", "chapterId"] as const).some(
    (key) =>
      scene[key] !== undefined &&
      story.scenes.every((s) => s === scene || s[key] !== scene[key]),
  );
  if (from === index || !alone) return undefined;
  const others = story.scenes.filter((s) => s !== scene);
  const passed = others[index > from ? index - 1 : index];
  return (
    passed && {
      bookId: passed.bookId ?? null,
      chapterId: passed.chapterId ?? null,
    }
  );
}

/** A deletion or change of parent merges boundaries at the old location.
 * Keep the siblings left behind in their previous order, even when the
 * departing range contained the only scenes in their book or chapter. */
export function preserveSiblingPlacement(
  story: Story,
  after: Story,
  leaving: readonly Scene[],
): Story {
  const first = leaving[0];
  if (!first) return after;
  const target = after.scenes.find((s) => s.id === first.id);
  if (
    target &&
    first.bookId === target.bookId &&
    first.chapterId === target.chapterId
  )
    return after;
  // Moving between chapters within a book cannot change the book's
  // relationship to root siblings, even if it holds only this scene.
  const withinBook =
    first.bookId !== undefined && first.bookId === target?.bookId;
  const departed = new Set(leaving.map((s) => s.id));
  // Membership can change without the anchor leaving its telling boundary.
  // Keep it only if it stays in the parent and still starts a run.
  // An interior anchor would pull its heading ahead of the whole run.
  const inPlace =
    story.scenes.length === after.scenes.length &&
    story.scenes.every((s, i) => after.scenes[i]?.id === s.id);
  const repair = (kind: "book" | "chapter", items: Chapter[]) => {
    const key = kind === "book" ? "bookId" : "chapterId";
    const populated = new Set(after.scenes.map((s) => s[key]));
    const emptied = first[key];
    const changed = new Set<string>();
    // A first scene splits the empty siblings sharing its destination.
    // Compare boundaries after extracting the moved range. In particular,
    // a newly appended scene may itself be just before the old end.
    const anchors = new Map<string, string | undefined>();
    const filled = (kind === "book" ? story.books : story.chapters).find(
      (c) => c.id === target?.[key],
    );
    if (target && filled && !story.scenes.some((s) => s[key] === filled.id)) {
      const boundary = containerPosition(story, filled, kind);
      const insertion = after.scenes.indexOf(target);
      // A chapter's boundary is relative to its own book. All chapters
      // of an empty book start at offset zero, wherever the book moves.
      const parent = kind === "chapter" ? target.bookId : undefined;
      const offset = (source: Story, index: number) =>
        source.scenes
          .slice(0, index)
          .filter(
            (s) =>
              !departed.has(s.id) &&
              (parent === undefined || s.bookId === parent),
          ).length;
      if (offset(story, boundary) === offset(after, insertion)) {
        const next = after.scenes[insertion + leaving.length];
        const following =
          parent === undefined || next?.bookId === parent
            ? next?.id
            : undefined;
        let anchor: string | undefined = target.id;
        for (const peer of containersInOrder(story, kind, parent)) {
          if (peer.id === filled.id) anchor = following;
          // A sibling losing its last scene also becomes empty here.
          else if (
            !populated.has(peer.id) &&
            containerPosition(story, peer, kind) === boundary
          ) {
            anchors.set(peer.id, anchor);
          }
        }
      }
    }
    const placed = items.map((item) => {
      if (withinBook && item.bookId === undefined) return item;
      if (anchors.has(item.id)) {
        const beforeSceneId = anchors.get(item.id);
        const { beforeSceneId: _old, ...rest } = item;
        changed.add(item.id);
        return beforeSceneId === undefined ? rest : { ...rest, beforeSceneId };
      }
      const lostLast = item.id === emptied && !populated.has(item.id);
      if (
        !lostLast &&
        (item.beforeSceneId === undefined || !departed.has(item.beforeSceneId))
      )
        return item;
      // The anchor may have become an interior scene after a reorder.
      const position = containerPosition(story, item, kind);
      const next = story.scenes.find(
        (s, i) =>
          i >= position &&
          (!departed.has(s.id) ||
            (inPlace &&
              (item.bookId === undefined || target?.bookId === item.bookId) &&
              siblingBoundary(after, i, item.bookId) === i)),
      );
      const { beforeSceneId: _anchor, ...rest } = item;
      changed.add(item.id);
      return next && (item.bookId === undefined || next.bookId === item.bookId)
        ? { ...rest, beforeSceneId: next.id }
        : rest;
    });
    if (!changed.size) return placed;
    // Only empty siblings that now share a boundary need their order
    // compared. Their previous ranks keep the two groups in sequence.
    const ranked = new Map<string, number>();
    for (const item of placed) {
      if (
        !changed.has(item.id) ||
        populated.has(item.id) ||
        ranked.has(item.id)
      )
        continue;
      const boundary = containerPosition(after, item, kind);
      const peers = new Set(
        placed
          .filter(
            (c) =>
              c.bookId === item.bookId &&
              !populated.has(c.id) &&
              containerPosition(after, c, kind) === boundary,
          )
          .map((c) => c.id),
      );
      if (peers.size < 2) continue;
      containersInOrder(story, kind, item.bookId).forEach((c, i) => {
        if (peers.has(c.id)) ranked.set(c.id, i);
      });
    }
    return placed.map((item) => {
      const order = ranked.get(item.id);
      return order === undefined ? item : { ...item, order };
    });
  };
  return {
    ...after,
    books: repair("book", after.books),
    chapters: repair("chapter", after.chapters),
  };
}

/** Compatibility command: reuse only the current or adjacent titled run. */
export function setLegacySceneChapter(
  story: Story,
  id: string,
  book: string | null,
  chapter: string | null,
): Result<Story, string> {
  const index = story.scenes.findIndex((s) => s.id === id);
  const scene = story.scenes[index];
  if (!scene) return err(`scene ${id} does not exist`);
  if ([book, chapter].some((s) => s !== null && s.trim() === ""))
    return err("a book or chapter name is empty");
  const neighbors = [
    scene,
    story.scenes[index - 1],
    story.scenes[index + 1],
  ].filter((s): s is Scene => s !== undefined);
  let next = story;
  const freshId = (kind: "book" | "chapter") => {
    const items = kind === "book" ? next.books : next.chapters;
    const base = `demiurge:${kind}:${encodeURIComponent(id)}`;
    let candidate = base;
    for (let n = 2; items.some((c) => c.id === candidate); n++)
      candidate = `${base}:${n}`;
    return candidate;
  };
  let bookId: string | null = null;
  if (book !== null) {
    bookId =
      neighbors
        .map((s) =>
          next.books.find((b) => b.id === s.bookId && b.title === book),
        )
        .find((b) => b !== undefined)?.id ?? freshId("book");
    if (!next.books.some((b) => b.id === bookId))
      next = {
        ...next,
        books: [
          ...next.books,
          { id: bookId, title: book, synopsis: "", notes: "", order: index },
        ],
      };
  }
  let chapterId: string | null = null;
  if (chapter !== null) {
    chapterId =
      neighbors
        .map((s) =>
          next.chapters.find(
            (c) =>
              c.id === s.chapterId &&
              c.bookId === (bookId ?? undefined) &&
              c.title === chapter,
          ),
        )
        .find((c) => c !== undefined)?.id ?? freshId("chapter");
    if (!next.chapters.some((c) => c.id === chapterId))
      next = {
        ...next,
        chapters: [
          ...next.chapters,
          {
            id: chapterId,
            title: chapter,
            synopsis: "",
            notes: "",
            order: index,
            ...(bookId === null ? {} : { bookId }),
          },
        ],
      };
  }
  return sceneMembership(next, scene, bookId, chapterId).andThen((changed) => {
    const result = {
      ...next,
      scenes: next.scenes.map((s) => (s.id === id ? changed : s)),
    };
    const problem = containerProblem(result);
    if (problem) return err(problem);
    return ok(preserveSiblingPlacement(story, result, [scene]));
  });
}
