/**
 * The sidebar's World: each top folder a heading over its articles, then the
 * articles in no folder, as `wikiTree` gives them. The starter folders nobody
 * has used yet wait under one folded heading at the end. A row drags into a
 * folder, or onto the row that adds to the World to leave every folder.
 */
import { useCallback, useMemo } from "react";
import { formatRef } from "~/story/refs";
import type { Ref } from "~/story/story";
import { activeStory } from "~/story/trash";
import {
  type ArticleKind,
  STARTER_FOLDERS,
  type WikiArticle,
  type WikiTreeFolder,
  wikiTree,
} from "~/story/wiki";
import { worldTab } from "~/workspace/tabs";
import { useRowDrag } from "./drag";
import { useServices, useStore } from "./hooks";
import { folderOf, isFiled, useNewItems } from "./object-menus";
import { objectKey, untitled } from "./objects";
import { AddRow, RailTree, type TreeRow } from "./rail-tree";
import { GROUPS, treeKey } from "./sidebar";
import { folderTab } from "./tab-routes";
import { flatFolders } from "./wiki-model";

type Filed =
  | { readonly kind: "folder"; readonly id: string }
  | { readonly kind: "article"; readonly ref: Ref };

const kindOf = (article: WikiArticle): ArticleKind =>
  article.kind === "object" ? "object" : article.record.kind;

/** A starter folder as it was made, with nothing in it yet. */
const isUnused = ({ folder, folders, articles }: WikiTreeFolder) =>
  folders.length + articles.length === 0 &&
  !folder.description &&
  STARTER_FOLDERS.some((s) => s.id === folder.id && s.name === folder.name);

/** What must be open for a folder or an article's row to show. */
export function worldFolds(
  story: Parameters<typeof wikiTree>[0],
  target: Filed,
): string[] {
  const tree = wikiTree(story);
  if (
    target.kind === "folder" &&
    tree.folders.some((f) => f.folder.id === target.id && isUnused(f))
  )
    return [GROUPS.emptyFolders];
  const parent = folderOf(target, story);
  const place = flatFolders(tree.folders).find((f) => f.folder.id === parent);
  if (parent === null || !place)
    return target.kind === "article" ? [GROUPS.noFolder] : [];
  return [...place.ancestors, parent].map((id) => treeKey("folder", id));
}

export function worldRows(
  tree: ReturnType<typeof wikiTree>,
  folded: ReadonlySet<string>,
): TreeRow[] {
  const rows: TreeRow[] = [];
  const article = (each: WikiArticle, depth: number) => {
    const { kind, record } = each;
    const ref: Ref = { kind, id: record.id };
    const target = { kind: "article", ref } as const;
    rows.push({
      key: objectKey(target),
      depth,
      indent: Math.max(0, depth - 1),
      kind: kindOf(each),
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
      ...(depth === 0 ? { heading: "group" as const } : { indent: depth - 1 }),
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
  /** A heading that is no folder's, over what it holds. */
  const group = (
    key: string,
    label: string,
    count: number,
    inside: () => void,
  ) => {
    const open = !folded.has(key);
    rows.push({
      key,
      depth: 0,
      heading: "group",
      name: label,
      label,
      tabs: [],
      fold: { key, open },
      count,
    });
    if (open) inside();
  };
  const unused = tree.folders.filter(isUnused);
  for (const each of tree.folders) if (!isUnused(each)) folder(each, 0);
  if (tree.articles.length > 0) {
    // With no other heading over anything, this one would say nothing.
    if (rows.length === 0) for (const each of tree.articles) article(each, 0);
    else
      group(GROUPS.noFolder, "No folder", tree.articles.length, () => {
        for (const each of tree.articles) article(each, 1);
      });
  }
  if (unused.length > 0)
    group(GROUPS.emptyFolders, "Empty folders", unused.length, () => {
      for (const each of unused) folder(each, 1);
    });
  return rows;
}

export function WorldTree() {
  const { bible, objects, sidebar, workspace } = useServices();
  const newItems = useNewItems();
  const state = useStore(bible.state);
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
      return target && isFiled(target) ? worldFolds(story, target) : null;
    },
    [story, tree],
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

  return (
    <>
      {state.kind === "error" && (
        // The page announces it; the drawer covers the page.
        <p className="rail-note">{state.message}</p>
      )}
      <RailTree
        label="World"
        rows={rows}
        pathTo={pathTo}
        drag={({ key, target }) =>
          target?.kind === "folder"
            ? {
                ...dnd.drag({ kind: "folder", id: target.id }),
                ...into(target.id),
              }
            : target?.kind === "article"
              ? dnd.drag({ kind: "article", ref: target.ref })
              : key === GROUPS.noFolder
                ? into(null)
                : {}
        }
      />
      {!workspace.readOnly && (
        <AddRow
          label="New article or folder"
          items={() => newItems({ kind: "world" })}
          dropLabel="Move out of its folder"
          drop={into(null)}
        />
      )}
    </>
  );
}
