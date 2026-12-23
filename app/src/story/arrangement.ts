/**
 * The manuscript as a tree of books, chapters and scenes in the order they
 * are shown, and the story that shows a given tree. A move is worked out on
 * the tree of the whole story, scenes in Trash included, so every heading
 * ends up exactly where the move left it: an empty one has no scene of its
 * own to hold its place, and is anchored again here.
 */
import {
  type Container,
  containerProblem,
  siblingsInOrder,
} from "./containers";
import type { Scene, Story } from "./story";

export interface ManuscriptNode {
  readonly kind: "book" | "chapter" | "scene";
  readonly id: string;
  readonly children: readonly ManuscriptNode[];
}

export function manuscriptTree(
  story: Story,
  bookId?: string,
): ManuscriptNode[] {
  const inChapter = new Map<string, ManuscriptNode[]>();
  for (const { id, chapterId } of story.scenes)
    if (chapterId !== undefined)
      inChapter.set(chapterId, [
        ...(inChapter.get(chapterId) ?? []),
        { kind: "scene", id, children: [] },
      ]);
  const walk = (parent?: string): ManuscriptNode[] =>
    siblingsInOrder(story, parent).map(({ kind, id }) => ({
      kind,
      id,
      children:
        kind === "book"
          ? walk(id)
          : kind === "chapter"
            ? (inChapter.get(id) ?? [])
            : [],
    }));
  return walk(bookId);
}

/** The tree without the scenes `shown` leaves out. Its headings all stay. */
export const withoutScenes = (
  tree: readonly ManuscriptNode[],
  shown: ReadonlySet<string>,
): ManuscriptNode[] =>
  tree
    .filter((node) => node.kind !== "scene" || shown.has(node.id))
    .map((node) => ({
      ...node,
      children: withoutScenes(node.children, shown),
    }));

export const sameTree = (
  a: readonly ManuscriptNode[],
  b: readonly ManuscriptNode[],
): boolean =>
  a.length === b.length &&
  a.every((node, i) => {
    const other = b[i];
    return (
      other?.kind === node.kind &&
      other.id === node.id &&
      sameTree(node.children, other.children)
    );
  });

/** The first scene in a part of the tree; none when it is an empty heading. */
const firstScene = (node: ManuscriptNode): string | undefined => {
  if (node.kind === "scene") return node.id;
  for (const child of node.children) {
    const found = firstScene(child);
    if (found !== undefined) return found;
  }
  return undefined;
};

/** The scene with its parent; `null` is no book or no chapter. */
function filed(
  story: Story,
  scene: Scene,
  bookId: string | null,
  chapterId: string | null,
): Scene {
  const known =
    story.books.some((b) => b.id === scene.bookId) ||
    story.chapters.some((c) => c.id === scene.chapterId);
  // A parent whose record sync has yet to bring is kept, not cleared.
  if (bookId === null && chapterId === null && !known) return scene;
  if (
    (scene.bookId ?? null) === bookId &&
    (scene.chapterId ?? null) === chapterId
  )
    return scene;
  const { bookId: _book, chapterId: _chapter, ...rest } = scene;
  return {
    ...rest,
    ...(bookId === null ? {} : { bookId }),
    ...(chapterId === null ? {} : { chapterId }),
  };
}

/**
 * `story` with its manuscript in the order of `tree`, which must hold every
 * scene and heading of the story's own tree. Null when no story shows it, as
 * when it would split a book. Records already in place are left untouched.
 */
export function withTree(
  story: Story,
  tree: readonly ManuscriptNode[],
): Story | null {
  const left = new Map(story.scenes.map((scene) => [scene.id, scene]));
  const scenes: Scene[] = [];
  const parents = new Map<string, string | undefined>();
  const lay = (
    nodes: readonly ManuscriptNode[],
    bookId: string | null,
    chapterId: string | null,
  ): boolean =>
    nodes.every((node) => {
      if (node.kind === "book")
        return bookId === null && lay(node.children, node.id, null);
      if (node.kind === "chapter") {
        parents.set(node.id, bookId ?? undefined);
        return chapterId === null && lay(node.children, bookId, node.id);
      }
      const scene = left.get(node.id);
      if (!scene) return false;
      left.delete(node.id);
      scenes.push(filed(story, scene, bookId, chapterId));
      return true;
    });
  if (!lay(tree, null, null) || left.size > 0) return null;
  let next: Story = {
    ...story,
    scenes,
    chapters: story.chapters.map((chapter) => {
      if (!parents.has(chapter.id)) return chapter;
      const parent = parents.get(chapter.id);
      if (chapter.bookId === parent) return chapter;
      const { bookId: _book, ...rest } = chapter;
      return parent === undefined ? rest : { ...rest, bookId: parent };
    }),
  };
  // A chapter's place is within its book, so the books are placed first.
  const scopes: [string | undefined, readonly ManuscriptNode[]][] = [
    [undefined, tree],
    ...tree.flatMap((node): [string, readonly ManuscriptNode[]][] =>
      node.kind === "book" ? [[node.id, node.children]] : [],
    ),
  ];
  for (const [bookId, nodes] of scopes) {
    const now = siblingsInOrder(next, bookId);
    if (
      now.length === nodes.length &&
      now.every(
        ({ id, kind }, i) => nodes[i]?.id === id && nodes[i]?.kind === kind,
      )
    )
      continue;
    const places = new Map<
      string,
      { before: string | undefined; order: number }
    >();
    let before: string | undefined;
    for (const [order, node] of [...nodes.entries()].reverse()) {
      const first = firstScene(node);
      if (first !== undefined) before = first;
      else places.set(`${node.kind}:${node.id}`, { before, order });
    }
    const place = <T extends Container>(
      kind: "book" | "chapter",
      record: T,
    ) => {
      const to = places.get(`${kind}:${record.id}`);
      if (!to) return record;
      const { beforeSceneId: _before, ...rest } = record;
      return {
        ...rest,
        order: to.order,
        ...(to.before === undefined ? {} : { beforeSceneId: to.before }),
      } as T;
    };
    next = {
      ...next,
      books: next.books.map((b) => place("book", b)),
      chapters: next.chapters.map((c) => place("chapter", c)),
    };
  }
  return containerProblem(next) === undefined &&
    sameTree(manuscriptTree(next), tree)
    ? next
    : null;
}

/** Everything that decides the order of a manuscript, and nothing else. */
export interface Arrangement {
  readonly scenes: readonly {
    readonly id: string;
    readonly bookId: string | null;
    readonly chapterId: string | null;
  }[];
  readonly books: readonly ArrangedHeading[];
  readonly chapters: readonly (ArrangedHeading & {
    readonly bookId: string | null;
  })[];
}
interface ArrangedHeading {
  readonly id: string;
  readonly beforeSceneId: string | null;
  readonly order: number;
}

export function arrangementOf(story: Story): Arrangement {
  const heading = ({ id, beforeSceneId, order }: Container) => ({
    id,
    beforeSceneId: beforeSceneId ?? null,
    order,
  });
  return {
    scenes: story.scenes.map(({ id, bookId, chapterId }) => ({
      id,
      bookId: bookId ?? null,
      chapterId: chapterId ?? null,
    })),
    books: story.books.map(heading),
    chapters: story.chapters.map((c) => ({
      ...heading(c),
      bookId: c.bookId ?? null,
    })),
  };
}

/** What `rearrange` answers when it can't go by the order it was given. */
export const MOVED_SINCE =
  "The manuscript has changed since. Try the move again.";

/** Puts the manuscript as `to` has it; `from` is what that was planned on. */
export function rearrange(
  story: Story,
  { from, to }: { readonly from: Arrangement; readonly to: Arrangement },
): Story | string {
  if (JSON.stringify(arrangementOf(story)) !== JSON.stringify(from))
    return MOVED_SINCE;
  const byId = new Map(story.scenes.map((scene) => [scene.id, scene]));
  const scenes = to.scenes.flatMap(({ id, bookId, chapterId }) => {
    const scene = byId.get(id);
    if (!scene) return [];
    byId.delete(id);
    const { bookId: _book, chapterId: _chapter, ...rest } = scene;
    return [
      {
        ...rest,
        ...(bookId === null ? {} : { bookId }),
        ...(chapterId === null ? {} : { chapterId }),
      },
    ];
  });
  if (byId.size > 0 || scenes.length !== to.scenes.length)
    return "A move must keep every scene.";
  const place = <T extends Container>(
    record: T,
    places: readonly ArrangedHeading[],
  ): T => {
    const at = places.find((p) => p.id === record.id);
    if (!at) return record;
    const { beforeSceneId: _before, ...rest } = record;
    return {
      ...rest,
      order: at.order,
      ...(at.beforeSceneId === null ? {} : { beforeSceneId: at.beforeSceneId }),
    } as T;
  };
  const next: Story = {
    ...story,
    scenes,
    books: story.books.map((b) => place(b, to.books)),
    chapters: story.chapters.map((c) => {
      const parent = to.chapters.find((p) => p.id === c.id)?.bookId ?? null;
      const { bookId: _book, ...rest } = place(c, to.chapters);
      return parent === null ? rest : { ...rest, bookId: parent };
    }),
  };
  return containerProblem(next) ?? next;
}
