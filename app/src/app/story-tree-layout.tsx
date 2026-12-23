import type { ReactNode } from "react";
import "./story-tree.css";

/** In a narrow pane one of these shows at a time; a wide one has both. */
export type StoryTreeView = "text" | "map";

/**
 * Where the parts of a story tree's page sit, and nothing else. It knows
 * nothing about trees, so the page can be rearranged here and in the
 * "Arrangement" block of `story-tree.css` without touching what the parts do.
 */
export function StoryTreeLayout({
  label,
  view,
  onView,
  head,
  path,
  onward,
  composer,
  map,
  notice,
}: {
  label: string;
  view: StoryTreeView;
  onView: (view: StoryTreeView) => void;
  /** The tree's name and anything that needs the writer. */
  head: ReactNode;
  /** The writing from the first node to where the writer is. */
  path: ReactNode;
  /** Where the tree already goes from here. */
  onward: ReactNode;
  /** The box for what comes next. */
  composer: ReactNode;
  /** The whole tree; null while there is nothing in it. */
  map: ReactNode;
  /** What just happened, in sight from both views. */
  notice: ReactNode;
}) {
  const choice = (which: StoryTreeView, name: string) => (
    <button
      type="button"
      aria-pressed={view === which}
      onClick={() => onView(which)}
    >
      {name}
    </button>
  );
  return (
    <article
      className="story-tree"
      aria-label={label}
      data-view={map === null ? "text" : view}
      data-alone={map === null ? "" : undefined}
    >
      {map !== null && (
        // biome-ignore lint/a11y/useSemanticElements: two views of one page, not a form's fieldset
        <div className="story-tree-views" role="group" aria-label="View">
          {choice("text", "Writing")}
          {choice("map", "Tree")}
        </div>
      )}
      <div className="story-tree-text" data-scroller="">
        <header className="story-tree-head">{head}</header>
        <div className="story-tree-path">{path}</div>
        <div className="story-tree-onward">{onward}</div>
        <div className="story-tree-composer">{composer}</div>
      </div>
      {map !== null && <div className="story-tree-map">{map}</div>}
      <div className="story-tree-notice">{notice}</div>
    </article>
  );
}
