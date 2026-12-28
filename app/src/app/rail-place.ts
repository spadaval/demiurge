/**
 * Where a page stands in the sidebar: the half it belongs to, and what has to
 * be open for its row to show. The sidebar follows the page through this.
 */
import type { Ref, Story } from "~/story/story";
import { SCRATCHPAD_TAB, sheetName } from "~/workspace/tabs";
import { type InspectorView, parseAt } from "./inspector-model";
import { GROUPS, type SidebarPlace, treeKey } from "./sidebar";
import {
  containerOfTab,
  folderOfTab,
  treeOfTab,
  worldTabAt,
} from "./tab-routes";
import { worldFolds } from "./wiki-tree";

/** The planning pages at the foot of each half. */
export const LENSES = {
  manuscript: ["reader-order", "questions"],
  world: ["timeline", "etudes", "contradictions", "rules"],
} as const satisfies Record<string, readonly InspectorView[]>;

const page = (mode: "manuscript" | "world"): SidebarPlace => ({
  mode,
  folds: [],
});

const viewPlace = (view: InspectorView) =>
  page(
    LENSES.manuscript.some((each) => each === view) ? "manuscript" : "world",
  );

function scenePlace(story: Story, id: string): SidebarPlace {
  const scene = story.scenes.find((s) => s.id === id);
  return {
    mode: "manuscript",
    folds: [
      ...(scene?.bookId === undefined ? [] : [treeKey("book", scene.bookId)]),
      ...(scene?.chapterId === undefined
        ? []
        : [treeKey("chapter", scene.chapterId)]),
    ],
  };
}

function recordPlace(story: Story, ref: Ref): SidebarPlace {
  switch (ref.kind) {
    case "scene":
      return scenePlace(story, ref.id);
    case "actor":
    case "object":
    case "entity":
      return {
        mode: "world",
        folds: worldFolds(story, { kind: "article", ref }),
      };
    case "openQuestion":
    case "candidate":
    case "readerQuestion":
      return viewPlace("questions");
    default:
      return page("world");
  }
}

/** A page of prose: a scene's, an article's, or a loose draft. */
function documentPlace(story: Story, documentId: string): SidebarPlace {
  const linked = (record: { documentId?: string }) =>
    record.documentId === documentId;
  const scene = story.scenes.find(linked);
  if (scene) return scenePlace(story, scene.id);
  for (const [kind, records] of [
    ["actor", story.actors],
    ["object", story.objects],
    ["entity", story.entities],
  ] as const) {
    const record = records.find(linked);
    if (record) return recordPlace(story, { kind, id: record.id });
  }
  return { mode: "manuscript", folds: [GROUPS.drafts] };
}

/**
 * Null for a page that is in neither half, such as Home or a discussion;
 * undefined while the story that would tell is still being read.
 */
export function placeOfTab(
  tab: string,
  story: Story | null,
): SidebarPlace | undefined {
  if (tab === SCRATCHPAD_TAB || treeOfTab(tab) !== null)
    return page("manuscript");
  const at = worldTabAt(tab);
  if (at !== null) {
    const shown = parseAt(at);
    if (shown.kind === "view") return viewPlace(shown.view);
    if (shown.kind === "people") return page("world");
    if (shown.kind === "unknown") return null;
    return story ? recordPlace(story, shown.ref) : undefined;
  }
  const folder = folderOfTab(tab);
  const container = containerOfTab(tab);
  if (folder === null && !container && sheetName(tab) !== null) return null;
  if (!story) return undefined;
  if (folder !== null)
    return {
      mode: "world",
      folds: worldFolds(story, { kind: "folder", id: folder }),
    };
  if (container) {
    const book =
      container.kind === "chapter"
        ? story.chapters.find((c) => c.id === container.id)?.bookId
        : undefined;
    return {
      mode: "manuscript",
      folds: book === undefined ? [] : [treeKey("book", book)],
    };
  }
  return documentPlace(story, tab);
}
