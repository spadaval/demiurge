/**
 * The sidebar's World: folders in their order, each with its articles, and
 * the articles in no folder at the end, as `wikiTree` gives them. A row drags
 * into a folder, or onto the World heading to leave every folder.
 */
import { type HTMLAttributes, useCallback, useMemo } from "react";
import { formatRef } from "~/story/refs";
import type { Ref } from "~/story/story";
import { activeStory } from "~/story/trash";
import { type WikiArticle, type WikiTreeFolder, wikiTree } from "~/story/wiki";
import { worldTab } from "~/workspace/tabs";
import { ArticleCreationProblem } from "./article-create";
import { useRowDrag } from "./drag";
import { useServices, useStore } from "./hooks";
import { folderOf, isFiled } from "./object-menus";
import { objectKey, untitled } from "./objects";
import { RailTree, type TreeRow } from "./rail-tree";
import { treeKey } from "./sidebar";
import { folderTab } from "./tab-routes";
import { flatFolders } from "./wiki-model";

type Filed =
  | { readonly kind: "folder"; readonly id: string }
  | { readonly kind: "article"; readonly ref: Ref };

export function worldRows(
  tree: ReturnType<typeof wikiTree>,
  folded: ReadonlySet<string>,
): TreeRow[] {
  const rows: TreeRow[] = [];
  const article = ({ kind, record }: WikiArticle, depth: number) => {
    const ref: Ref = { kind, id: record.id };
    const target = { kind: "article", ref } as const;
    rows.push({
      key: objectKey(target),
      depth,
      name: record.name,
      label: record.name.trim() || "Untitled",
      tabs: [
        worldTab(formatRef(ref)),
        ...(record.documentId === undefined ? [] : [record.documentId]),
      ],
      target,
    });
  };
  const folder = (
    { folder: f, folders, articles }: WikiTreeFolder,
    depth: number,
  ) => {
    const fold = treeKey("folder", f.id);
    const open = !folded.has(fold);
    rows.push({
      key: `folder:${f.id}`,
      depth,
      name: f.name,
      label: f.name.trim() || untitled("folder"),
      tabs: [folderTab(f.id)],
      target: { kind: "folder", id: f.id },
      ...(folders.length + articles.length > 0
        ? { fold: { key: fold, open } }
        : {}),
      count: folders.length + articles.length,
      inside: { kind: "folder", id: f.id },
    });
    if (!open) return;
    for (const child of folders) folder(child, depth + 1);
    for (const each of articles) article(each, depth + 1);
  };
  for (const each of tree.folders) folder(each, 0);
  for (const each of tree.articles) article(each, 0);
  return rows;
}

/** The World's tree, and what its heading does with a row dropped on it. */
export function useWorldTree() {
  const { bible, folders: pages, objects, sidebar } = useServices();
  const state = useStore(bible.state);
  const creating = useStore(pages.creation);
  const { foldedTree } = useStore(sidebar);
  const story = useMemo(
    () => (state.kind === "ready" ? activeStory(state.story) : null),
    [state],
  );
  const tree = useMemo(() => (story ? wikiTree(story) : null), [story]);
  const folders = useMemo(
    () => (tree ? flatFolders(tree.folders) : []),
    [tree],
  );
  const rows = useMemo(
    () => (tree ? worldRows(tree, foldedTree) : []),
    [tree, foldedTree],
  );
  const dnd = useRowDrag<Filed>();

  const pathTo = useCallback(
    (key: string) => {
      if (!story || !tree) return null;
      const target = worldRows(tree, new Set()).find(
        (r) => r.key === key,
      )?.target;
      if (!target || !isFiled(target)) return null;
      const parent = folderOf(target, story);
      if (parent === null) return [];
      const above = folders.find((f) => f.folder.id === parent)?.ancestors;
      return [...(above ?? []), parent].map((id) => treeKey("folder", id));
    },
    [story, tree, folders],
  );

  const into = (id: string | null) =>
    dnd.dropOn((from) => {
      if (!story || folderOf(from, story) === id) return null;
      if (from.kind === "folder" && id !== null) {
        const to = folders.find((f) => f.folder.id === id);
        if (from.id === id || to?.ancestors.includes(from.id)) return null;
      }
      return { hint: "inside", run: () => void objects.file(from, id) };
    });

  return {
    empty: tree !== null && rows.length === 0,
    heading: into(null) as HTMLAttributes<HTMLElement>,
    body: (
      <>
        {state.kind === "error" && (
          // The page announces it; the drawer covers the page.
          <p className="rail-note">{state.message}</p>
        )}
        <RailTree
          label="World"
          rows={rows}
          pathTo={pathTo}
          drag={({ target }) =>
            target?.kind === "folder"
              ? {
                  ...dnd.drag({ kind: "folder", id: target.id }),
                  ...into(target.id),
                }
              : target?.kind === "article"
                ? dnd.drag({ kind: "article", ref: target.ref })
                : {}
          }
        />
        <ArticleCreationProblem />
        {creating.problem && (
          <p className="rail-note" role="alert">
            Folder not created. {creating.problem}
          </p>
        )}
      </>
    ),
  };
}
