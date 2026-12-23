/**
 * Where a scene, chapter or book can go, and the story commands that put it
 * there. Drag, Alt+↑/↓, "Move to…" and Scene order all ask here, so a move
 * means the same thing whichever way the writer makes it: a scene that
 * crosses a heading joins what is under it, and an emptied chapter stays.
 *
 * Everything is worked out on the story as the writer sees it. The commands
 * translate their places when some scenes are in Trash.
 */
import type { StoryCommand } from "~/story/commands";
import {
  applyContainerCommand,
  type ContainerCommand,
  containerPosition,
  siblingsInOrder,
} from "~/story/containers";
import type { Scene, Story } from "~/story/story";

export type Direction = "up" | "down";
export interface Unit {
  readonly kind: "book" | "chapter" | "scene";
  readonly id: string;
}
type Container = Unit & { readonly kind: "book" | "chapter" };

/** Where a dragged row goes, in relation to the row it is dropped on. */
export type Drop = "before" | "after" | "start" | "end";

/** A scene's destination: a chapter, a book outside its chapters, or neither. */
export interface SceneHome {
  readonly bookId: string | null;
  readonly chapterId: string | null;
}

const holds = (unit: Unit) => (scene: Scene) =>
  unit.kind === "book"
    ? scene.bookId === unit.id
    : unit.kind === "chapter"
      ? scene.chapterId === unit.id
      : scene.id === unit.id;

const parentOf = (story: Story, unit: Container): string | undefined =>
  unit.kind === "chapter"
    ? story.chapters.find((c) => c.id === unit.id)?.bookId
    : undefined;

const exists = (story: Story, { kind, id }: Unit) =>
  (kind === "book"
    ? story.books
    : kind === "chapter"
      ? story.chapters
      : story.scenes
  ).some((x) => x.id === id);

const siblings = (story: Story, bookId?: string): Unit[] =>
  siblingsInOrder(story, bookId).map(({ kind, id }) => ({ kind, id }));

const insert = <T>(list: readonly T[], at: number, item: T): T[] => [
  ...list.slice(0, at),
  item,
  ...list.slice(at),
];

/** One past the last scene `test` accepts. */
const endOf = (scenes: readonly Scene[], test: (scene: Scene) => boolean) =>
  scenes.reduce((end, scene, i) => (test(scene) ? i + 1 : end), 0);

const same = (a: readonly Unit[], b: readonly Unit[]) =>
  a.length === b.length && a.every((unit, i) => unit.id === b[i]?.id);

/** The moves that make `wanted` the order of what stands in `bookId`. */
function arrange(
  story: Story,
  unit: Container,
  bookId: string | undefined,
  wanted: readonly Unit[],
): StoryCommand[] | null {
  if (parentOf(story, unit) === bookId && same(siblings(story, bookId), wanted))
    return [];
  const commands: ContainerCommand[] = [];
  let now = story;
  const put = (moving: Container): boolean => {
    const rest = now.scenes.filter((s) => !holds(moving)(s));
    const at = wanted.findIndex((u) => u.id === moving.id);
    const has = (u: Unit) => rest.some(holds(u));
    const next = wanted.slice(at + 1).find(has);
    const previous = wanted.slice(0, at).reverse().find(has);
    const book = now.books.find((b) => b.id === bookId);
    const index = next
      ? rest.findIndex(holds(next))
      : previous
        ? endOf(rest, holds(previous))
        : book
          ? now.scenes
              .slice(0, containerPosition(now, book, "book"))
              .filter((s) => !holds(moving)(s)).length
          : rest.length;
    // `order` only means something between empty neighbours.
    const order = now.scenes.some(holds(moving)) ? {} : { order: at };
    const command: ContainerCommand =
      moving.kind === "book"
        ? { type: "moveBook", id: moving.id, index, ...order }
        : {
            type: "moveChapter",
            id: moving.id,
            bookId: bookId ?? null,
            index,
            ...order,
          };
    const moved = applyContainerCommand(now, command);
    if (moved.isErr()) return false;
    now = moved.value;
    commands.push(command);
    return true;
  };
  if (!put(unit)) return null;
  // An empty heading has no scene to hold its place beside a full one, so
  // moving past it means moving it to the other side.
  if (!same(siblings(now, bookId), wanted))
    for (const peer of wanted)
      if (
        peer.kind !== "scene" &&
        !now.scenes.some(holds(peer)) &&
        !put(peer as Container)
      )
        return null;
  return same(siblings(now, bookId), wanted) ? commands : null;
}

/** Puts a chapter or book beside another, or a chapter into a book. */
export function placeContainer(
  story: Story,
  unit: Container,
  target: Unit | null,
  drop: Drop,
): StoryCommand[] | null {
  if (!exists(story, unit) || (target && !exists(story, target))) return null;
  if (target?.id === unit.id) return null;
  const into =
    drop === "start" || drop === "end"
      ? target?.kind === "book" && unit.kind === "chapter"
        ? target.id
        : target
          ? null
          : undefined
      : target?.kind === "chapter"
        ? parentOf(story, target as Container)
        : target?.kind === "scene"
          ? null
          : undefined;
  if (into === null) return null;
  if (unit.kind === "book" && into !== undefined) return null;
  const others = siblings(story, into).filter((u) => u.id !== unit.id);
  const beside = others.findIndex((u) => u.id === target?.id);
  const at =
    drop === "start"
      ? 0
      : drop === "end"
        ? others.length
        : beside + Number(drop === "after");
  return arrange(story, unit, into, insert(others, at, unit));
}

/** Moves a scene to the start or end of a home, or beside another scene. */
export function placeScene(
  story: Story,
  id: string,
  to:
    | { readonly beside: string; readonly drop: "before" | "after" }
    | {
        readonly home: SceneHome;
        readonly drop: "start" | "end";
      },
): StoryCommand[] | null {
  const from = story.scenes.findIndex((s) => s.id === id);
  const scene = story.scenes[from];
  if (!scene) return null;
  const rest = story.scenes.filter((s) => s.id !== id);
  let home: SceneHome;
  let index: number;
  if ("beside" in to) {
    const at = rest.findIndex((s) => s.id === to.beside);
    const peer = rest[at];
    if (!peer) return null;
    home = { bookId: peer.bookId ?? null, chapterId: peer.chapterId ?? null };
    index = at + Number(to.drop === "after");
  } else {
    home = to.home;
    const chapter = story.chapters.find((c) => c.id === home.chapterId);
    const book = story.books.find((b) => b.id === home.bookId);
    if ((home.chapterId && !chapter) || (home.bookId && !book)) return null;
    const unit: Container | null = chapter
      ? { kind: "chapter", id: chapter.id }
      : book
        ? { kind: "book", id: book.id }
        : null;
    if (!unit) index = to.drop === "start" ? 0 : rest.length;
    else if (rest.some(holds(unit)))
      index =
        to.drop === "start"
          ? rest.findIndex(holds(unit))
          : endOf(rest, holds(unit));
    else
      index = story.scenes
        .slice(
          0,
          chapter
            ? containerPosition(story, chapter, "chapter")
            : book
              ? containerPosition(story, book, "book")
              : 0,
        )
        .filter((s) => s.id !== id).length;
  }
  if (
    index === from &&
    home.bookId === (scene.bookId ?? null) &&
    home.chapterId === (scene.chapterId ?? null)
  )
    return [];
  return [{ type: "moveScene", id, index, ...home }];
}

/** The runs of scenes a scene can step through, empty headings included. */
function homes(story: Story): { home: SceneHome; scenes: string[] }[] {
  const found: { home: SceneHome; scenes: string[] }[] = [];
  const walk = (bookId: string | null) => {
    const inside = siblings(story, bookId ?? undefined);
    if (bookId !== null && inside.length === 0)
      found.push({ home: { bookId, chapterId: null }, scenes: [] });
    let run: string[] | null = null;
    for (const unit of inside) {
      if (unit.kind === "scene") {
        if (!run) {
          run = [];
          found.push({ home: { bookId, chapterId: null }, scenes: run });
        }
        run.push(unit.id);
        continue;
      }
      run = null;
      if (unit.kind === "book") walk(unit.id);
      else
        found.push({
          home: { bookId, chapterId: unit.id },
          scenes: story.scenes.filter(holds(unit)).map((s) => s.id),
        });
    }
  };
  walk(null);
  return found;
}

/**
 * One place up or down. At the edge of its chapter a scene joins the next
 * one, and a chapter at the edge of its book the next book. Null at either
 * end of the manuscript.
 */
export function step(
  story: Story,
  unit: Unit,
  direction: Direction,
): StoryCommand[] | null {
  const by = direction === "down" ? 1 : -1;
  const drop = direction === "down" ? "after" : "before";
  const edge = direction === "down" ? "start" : "end";
  if (unit.kind === "scene") {
    const all = homes(story);
    const at = all.findIndex((h) => h.scenes.includes(unit.id));
    const here = all[at];
    if (!here) return null;
    const beside = here.scenes[here.scenes.indexOf(unit.id) + by];
    if (beside) return placeScene(story, unit.id, { beside, drop });
    const next = all[at + by];
    if (!next) return null;
    const first = direction === "down" ? next.scenes[0] : next.scenes.at(-1);
    return first
      ? placeScene(story, unit.id, {
          beside: first,
          drop: direction === "down" ? "before" : "after",
        })
      : placeScene(story, unit.id, { home: next.home, drop: edge });
  }
  const container = unit as Container;
  const bookId = parentOf(story, container);
  const list = siblings(story, bookId);
  const at = list.findIndex((u) => u.id === unit.id);
  if (at === -1) return null;
  if (list[at + by]) {
    const others = list.filter((_, i) => i !== at);
    return arrange(story, container, bookId, insert(others, at + by, unit));
  }
  if (bookId === undefined) return null;
  const books = siblings(story).filter((u) => u.kind === "book");
  const next = books[books.findIndex((b) => b.id === bookId) + by];
  return next ? placeContainer(story, container, next, edge) : null;
}

/** A new, untitled chapter or book: at the end, or directly after another. */
export function addContainer(
  story: Story,
  unit: Container,
  where: { readonly bookId?: string; readonly after?: string },
): StoryCommand[] {
  const add: ContainerCommand =
    unit.kind === "book"
      ? { type: "addBook", id: unit.id, title: "" }
      : {
          type: "addChapter",
          id: unit.id,
          title: "",
          bookId: where.bookId ?? null,
        };
  const added = applyContainerCommand(story, add);
  if (added.isErr()) return [add];
  const others = siblings(added.value, where.bookId).filter(
    (u) => u.id !== unit.id,
  );
  const beside = others.findIndex((u) => u.id === where.after);
  const at = beside === -1 ? others.length : beside + 1;
  return [
    add,
    ...(arrange(added.value, unit, where.bookId, insert(others, at, unit)) ??
      []),
  ];
}

/** The book a chapter made at the top of the manuscript goes in: the last. */
export const lastBook = (story: Story): string | undefined =>
  siblings(story)
    .reverse()
    .find((u) => u.kind === "book")?.id;
