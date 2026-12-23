/**
 * Where a scene, chapter or book can go, and the story command that puts it
 * there. Drag, Alt+↑/↓, "Move to…" and Scene order all ask here, so a move
 * means the same thing whichever way the writer makes it: a scene that
 * crosses a heading joins what is under it, and an emptied chapter stays.
 *
 * A place is chosen among what the writer sees, but the move is worked out
 * on the whole story, with the scenes in Trash where they stand, beside the
 * very neighbour it was chosen by. What it comes to is checked against what
 * was meant; one that would come out otherwise is refused, never misplaced.
 */
import {
  arrangementOf,
  type ManuscriptNode,
  manuscriptTree,
  sameTree,
  withoutScenes,
  withTree,
} from "~/story/arrangement";
import type { StoryCommand } from "~/story/commands";
import {
  applyContainerCommand,
  type ContainerCommand,
} from "~/story/containers";
import type { Story } from "~/story/story";
import { activeStory, canonicalStory } from "~/story/trash";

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

type Tree = readonly ManuscriptNode[];

/** The whole manuscript, and the part of it the writer sees. */
function read(story: Story) {
  const whole = canonicalStory(story);
  const shown = new Set(activeStory(whole).scenes.map((s) => s.id));
  const tree = manuscriptTree(whole);
  return { whole, shown, tree, seen: withoutScenes(tree, shown) };
}

const is = (unit: Unit) => (node: Unit) =>
  node.kind === unit.kind && node.id === unit.id;

function find(tree: Tree, unit: Unit): ManuscriptNode | undefined {
  for (const node of tree) {
    const found = is(unit)(node) ? node : find(node.children, unit);
    if (found) return found;
  }
  return undefined;
}

/** The heading right over a unit; null at the top of the manuscript. */
function parentOf(
  tree: Tree,
  unit: Unit,
  parent: ManuscriptNode | null = null,
): ManuscriptNode | null | undefined {
  for (const node of tree) {
    if (is(unit)(node)) return parent;
    const found = parentOf(node.children, unit, node);
    if (found !== undefined) return found;
  }
  return undefined;
}

const without = (tree: Tree, unit: Unit): Tree =>
  tree
    .filter((node) => !is(unit)(node))
    .map((node) => ({ ...node, children: without(node.children, unit) }));

/** Beside a unit, or at an edge of a heading or, for null, of it all. */
type Place =
  | { readonly beside: Unit; readonly drop: "before" | "after" }
  | { readonly into: Unit | null; readonly drop: "start" | "end" };

function put(tree: Tree, node: ManuscriptNode, place: Place): Tree {
  const edge = (children: Tree): Tree =>
    place.drop === "start" ? [node, ...children] : [...children, node];
  if ("into" in place && place.into === null) return edge(tree);
  return tree.flatMap((each) => {
    if ("beside" in place) {
      if (is(place.beside)(each))
        return place.drop === "before" ? [node, each] : [each, node];
    } else if (place.into && is(place.into)(each))
      return [{ ...each, children: edge(each.children) }];
    return [{ ...each, children: put(each.children, node, place) }];
  });
}

/**
 * The story with a chapter whose book is gone taken out of it: such a
 * chapter has no place in the manuscript until it is moved to one.
 */
function adopted(whole: Story, { kind, id }: Unit): Story {
  const lost = whole.chapters.find((c) => kind === "chapter" && c.id === id);
  if (!lost?.bookId || whole.books.some((b) => b.id === lost.bookId))
    return whole;
  const free = <T extends { bookId?: string }>({ bookId: _, ...rest }: T) =>
    rest;
  return {
    ...whole,
    chapters: whole.chapters.map((c) => (c === lost ? free(c) : c)),
    scenes: whole.scenes.map((s) => (s.chapterId === id ? free(s) : s)),
  };
}

/** The command that moves a unit to its place; null if it can't stand there. */
function move(story: Story, unit: Unit, place: Place): StoryCommand[] | null {
  const stored = canonicalStory(story);
  const { whole, shown, tree, seen } = read(adopted(stored, unit));
  const node = find(tree, unit);
  const visible = find(seen, unit);
  if (!node || !visible) return null;
  const wanted = put(without(seen, unit), visible, place);
  if (!find(wanted, unit)) return null;
  if (whole === stored && sameTree(wanted, seen)) return [];
  const next = withTree(whole, put(without(tree, unit), node, place));
  if (!next || !sameTree(withoutScenes(manuscriptTree(next), shown), wanted))
    return null;
  // What the sidebar will draw, from the same story it draws it from.
  if (!sameTree(manuscriptTree(activeStory(next)), wanted)) return null;
  return [
    {
      type: "arrangeManuscript",
      from: arrangementOf(stored),
      to: arrangementOf(next),
    },
  ];
}

/** Puts a chapter or book beside another, or a chapter into a book. */
export function placeContainer(
  story: Story,
  unit: Container,
  target: Unit | null,
  drop: Drop,
): StoryCommand[] | null {
  if (target?.id === unit.id) return null;
  if (drop === "start" || drop === "end") {
    if (target && (target.kind !== "book" || unit.kind !== "chapter"))
      return null;
    return move(story, unit, { into: target, drop });
  }
  if (!target || target.kind === "scene") return null;
  if (unit.kind === "book" && parentOf(read(story).tree, target)) return null;
  return move(story, unit, { beside: target, drop });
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
  const scene: Unit = { kind: "scene", id };
  if ("beside" in to)
    return to.beside === id
      ? null
      : move(story, scene, {
          beside: { kind: "scene", id: to.beside },
          drop: to.drop,
        });
  const { bookId, chapterId } = to.home;
  const into: Unit | null =
    chapterId !== null
      ? { kind: "chapter", id: chapterId }
      : bookId !== null
        ? { kind: "book", id: bookId }
        : null;
  return move(story, scene, { into, drop: to.drop });
}

/** A run of scenes a scene can step through: its heading's, or loose ones. */
interface Home {
  /** Where a scene goes when the run has none to stand beside. */
  readonly into: Unit | null;
  readonly scenes: string[];
}

/** Every run in order, empty headings included. */
function homes(tree: Tree, parent: ManuscriptNode | null = null): Home[] {
  if (parent && tree.length === 0) return [{ into: parent, scenes: [] }];
  const found: Home[] = [];
  let run: string[] | null = null;
  for (const node of tree) {
    if (node.kind === "scene") {
      if (!run) {
        run = [];
        found.push({ into: parent, scenes: run });
      }
      run.push(node.id);
      continue;
    }
    run = null;
    found.push(...homes(node.children, node));
  }
  return found;
}

/**
 * One place up or down. At the edge of its chapter a scene joins the next
 * one, and a chapter at the edge of its book the next book. A scene lands
 * beside the one it reaches, so any heading it leaves is behind it, emptied
 * or not, and the same key goes on to the end of the manuscript. Null there.
 */
export function step(
  story: Story,
  unit: Unit,
  direction: Direction,
): StoryCommand[] | null {
  const { seen } = read(story);
  const by = direction === "down" ? 1 : -1;
  const past = direction === "down" ? "after" : "before";
  const short = direction === "down" ? "before" : "after";
  const edge = direction === "down" ? "start" : "end";
  if (unit.kind === "scene") {
    const all = homes(seen);
    const at = all.findIndex((h) => h.scenes.includes(unit.id));
    const here = all[at];
    if (!here) return null;
    const beside = here.scenes[here.scenes.indexOf(unit.id) + by];
    if (beside) return placeScene(story, unit.id, { beside, drop: past });
    const next = all[at + by];
    if (!next) return null;
    const first = next.scenes.at(direction === "down" ? 0 : -1);
    return first
      ? placeScene(story, unit.id, { beside: first, drop: short })
      : move(story, unit, { into: next.into, drop: edge });
  }
  const parent = parentOf(seen, unit);
  if (parent === undefined) return null;
  const list = parent?.children ?? seen;
  const beside = list[list.findIndex(is(unit)) + by];
  if (beside) return move(story, unit, { beside, drop: past });
  if (!parent) return null;
  const books = seen.filter((node) => node.kind === "book");
  const next = books[books.findIndex(is(parent)) + by];
  return next ? move(story, unit, { into: next, drop: edge }) : null;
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
  const added = applyContainerCommand(canonicalStory(story), add);
  // The command itself says why it is refused.
  if (added.isErr()) return [add];
  const { tree } = read(added.value);
  const list = parentOf(tree, unit)?.children ?? tree;
  const beside = list.find(
    (node) => node.kind !== "scene" && node.id === where.after,
  );
  const into: Unit | null =
    where.bookId === undefined ? null : { kind: "book", id: where.bookId };
  return [
    add,
    ...(move(
      added.value,
      unit,
      beside ? { beside, drop: "after" } : { into, drop: "end" },
    ) ?? []),
  ];
}

/** The book a chapter made at the top of the manuscript goes in: the last. */
export const lastBook = (story: Story): string | undefined =>
  read(story)
    .seen.filter((node) => node.kind === "book")
    .at(-1)?.id;
