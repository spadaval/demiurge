/**
 * The sidebar's Manuscript: books and chapters as headings over their scenes,
 * in reading order, with the loose drafts under their own. Scenes drag between chapters,
 * chapters between books.
 */
import { useCallback, useMemo } from "react";
import {
  type Drop,
  placeContainer,
  placeScene,
  type Unit,
} from "~/story/manuscript-moves";
import { isScratchpadId } from "~/story/scratchpad-id";
import { activeStory, ownedDocuments, trashedDocuments } from "~/story/trash";
import { worldTab } from "~/workspace/tabs";
import { useRowDrag } from "./drag";
import { useServices, useStore } from "./hooks";
import type { ManuscriptView, SceneRow } from "./manuscript";
import { useDocumentName } from "./names";
import { useNewItems } from "./object-menus";
import { untitled } from "./objects";
import { AddRow, RailTree, type TreeRow } from "./rail-tree";
import { GROUPS, treeKey } from "./sidebar";
import { containerTab } from "./tab-routes";

interface ManuscriptRow extends TreeRow {
  /** The headings it stands under. */
  readonly bookId?: string;
  readonly chapterId?: string;
}

export function manuscriptRows(
  view: ManuscriptView,
  folded: ReadonlySet<string>,
  nameOf: (documentId: string) => string | undefined,
): ManuscriptRow[] {
  const rows: ManuscriptRow[] = [];
  const scene = (
    row: SceneRow,
    depth: number,
    under: { bookId?: string; chapterId?: string },
  ) => {
    const name =
      (row.documentId === undefined ? row.title : nameOf(row.documentId)) ?? "";
    const details = worldTab(`scene:${row.id}`);
    rows.push({
      key: `scene:${row.id}`,
      depth,
      name,
      label: name.trim() || untitled("scene"),
      tabs:
        row.documentId === undefined ? [details] : [row.documentId, details],
      target: { kind: "scene", id: row.id },
      position: row.position,
      planned: row.documentId === undefined,
      ...under,
    });
  };
  for (const book of view.books) {
    const titled = book.title !== null;
    const under = titled ? { bookId: book.id } : {};
    if (book.title !== null) {
      const fold = treeKey("book", book.id);
      const open = !folded.has(fold);
      rows.push({
        key: `book:${book.id}`,
        depth: 0,
        heading: "book",
        name: book.title,
        label: book.title.trim() || untitled("book"),
        tabs: [containerTab("book", book.id)],
        target: { kind: "book", id: book.id },
        ...(book.entries.length > 0 ? { fold: { key: fold, open } } : {}),
        count: book.scenes.length,
        inside: { kind: "book", id: book.id },
        ...under,
      });
      if (!open) continue;
    }
    const depth = titled ? 1 : 0;
    for (const entry of book.entries) {
      if (!("kind" in entry)) {
        scene(entry, depth, under);
        continue;
      }
      const fold = treeKey("chapter", entry.id);
      const open = !folded.has(fold);
      const inside = { ...under, chapterId: entry.id };
      rows.push({
        key: `chapter:${entry.id}`,
        depth,
        heading: "group",
        name: entry.title,
        label: entry.title.trim() || untitled("chapter"),
        tabs: [containerTab("chapter", entry.id)],
        target: { kind: "chapter", id: entry.id },
        ...(entry.scenes.length > 0 ? { fold: { key: fold, open } } : {}),
        count: entry.scenes.length,
        inside: { kind: "chapter", id: entry.id },
        ...inside,
      });
      if (open) for (const row of entry.scenes) scene(row, depth + 1, inside);
    }
  }
  return rows;
}

/** Documents that are no scene's prose and no article's. */
function useDrafts(): readonly { id: string; title: string }[] {
  const { articleDrafts, manuscript, workspace, bible } = useServices();
  const state = useStore(manuscript.state);
  const documents = useStore(workspace.documents);
  const reading = useStore(bible.state);
  const links = useStore(articleDrafts.links);
  const problem = useStore(bible.error);
  return useMemo(() => {
    // Without a sound reading, everything would look like a loose draft.
    if (reading.kind !== "ready" || state.kind !== "ready" || problem !== null)
      return [];
    const owned = ownedDocuments(reading.story);
    const removed = trashedDocuments(reading.story);
    return documents.filter(
      ({ id }) =>
        !isScratchpadId(id) &&
        !owned.has(id) &&
        !links.has(id) &&
        !removed.has(id) &&
        !state.view.scenes.has(id),
    );
  }, [reading, state, documents, links, problem]);
}

export function ManuscriptTree() {
  const { bible, manuscript, objects, sidebar, workspace } = useServices();
  const newItems = useNewItems();
  const problem = useStore(bible.error);
  const state = useStore(manuscript.state);
  const { foldedTree } = useStore(sidebar);
  const nameOf = useDocumentName();
  const drafts = useDrafts();
  const view = state.kind === "ready" ? state.view : null;
  const dnd = useRowDrag<Unit>();
  const rows = useMemo(() => {
    const all: ManuscriptRow[] = view
      ? manuscriptRows(view, foldedTree, nameOf)
      : [];
    if (drafts.length === 0) return all;
    const open = !foldedTree.has(GROUPS.drafts);
    all.push({
      key: GROUPS.drafts,
      depth: 0,
      heading: "group",
      name: "Drafts",
      label: "Drafts",
      tabs: [],
      fold: { key: GROUPS.drafts, open },
      count: drafts.length,
    });
    if (open)
      for (const { id, title } of drafts)
        all.push({
          key: `draft:${id}`,
          depth: 1,
          name: title,
          label: title.trim() || "Untitled",
          tabs: [id],
          target: { kind: "draft", id },
        });
    return all;
  }, [view, foldedTree, nameOf, drafts]);

  const pathTo = useCallback(
    (key: string) => {
      if (key.startsWith("draft:")) return [GROUPS.drafts];
      if (!view) return null;
      const row = manuscriptRows(view, new Set(), () => undefined).find(
        (r) => r.key === key,
      );
      if (!row) return null;
      return [
        ...(row.bookId !== undefined && row.target?.kind !== "book"
          ? [treeKey("book", row.bookId)]
          : []),
        ...(row.chapterId !== undefined && row.target?.kind !== "chapter"
          ? [treeKey("chapter", row.chapterId)]
          : []),
      ];
    },
    [view],
  );

  /** Where a dragged row would land on this one, or null if it can't. */
  const landing = (from: Unit, index: number, at: number) => {
    const row = rows[index];
    const to = row?.target;
    const reading = bible.state.get();
    if (!row || !to || reading.kind !== "ready") return null;
    if (to.kind !== "book" && to.kind !== "chapter" && to.kind !== "scene")
      return null;
    const story = activeStory(reading.story);
    const open = row.fold?.open === true && (row.count ?? 0) > 0;
    const edge: Drop = open ? "start" : "end";
    if (from.kind === "scene") {
      if (to.kind === "scene") {
        const hint = at < 0.5 ? ("before" as const) : ("after" as const);
        const where = { beside: to.id, drop: hint } as const;
        return placeScene(story, from.id, where)?.length
          ? { hint, run: () => void objects.placeScene(from.id, where) }
          : null;
      }
      const home = {
        bookId: row.bookId ?? null,
        chapterId: row.chapterId ?? null,
      };
      const where = { home, drop: open ? "start" : "end" } as const;
      return placeScene(story, from.id, where)?.length
        ? {
            hint: "inside" as const,
            run: () => void objects.placeScene(from.id, where),
          }
        : null;
    }
    const unit = { kind: from.kind, id: from.id };
    const place = (
      target: Unit,
      drop: Drop,
      hint: "before" | "after" | "inside",
    ) =>
      placeContainer(story, unit, target, drop)?.length
        ? { hint, run: () => void objects.placeContainer(unit, target, drop) }
        : null;
    if (from.kind === "chapter" && to.kind === "book")
      return place({ kind: "book", id: to.id }, edge, "inside");
    if (to.kind === from.kind && (at < 0.5 || open))
      return place({ kind: from.kind, id: to.id }, "before", "before");
    // Below the last row of a chapter or book is after the whole of it.
    const own = from.kind === "chapter" ? row.chapterId : row.bookId;
    const next = rows[index + 1];
    if (
      own === undefined ||
      (from.kind === "chapter" ? next?.chapterId : next?.bookId) === own
    )
      return null;
    return place({ kind: from.kind, id: own }, "after", "after");
  };

  return (
    <>
      {state.kind === "error" && (
        // The focused page already announces a shared read error.
        <p
          className="rail-note"
          role={state.message === problem ? undefined : "alert"}
        >
          {state.message}
        </p>
      )}
      {view?.ungrouped && (
        <output className="rail-note">
          Book and chapter assignments conflict. Showing scenes in reading order
          without headings.
        </output>
      )}
      <RailTree
        label="Manuscript"
        rows={rows}
        pathTo={pathTo}
        drag={(row, index) => {
          const { target } = row;
          return target?.kind === "book" ||
            target?.kind === "chapter" ||
            target?.kind === "scene"
            ? {
                ...dnd.drag({ kind: target.kind, id: target.id }),
                ...dnd.dropOn((from, at) => landing(from, index, at)),
              }
            : {};
        }}
      />
      {!workspace.readOnly && (
        <AddRow
          label="New scene or chapter"
          items={() => newItems({ kind: "manuscript" })}
        />
      )}
    </>
  );
}
