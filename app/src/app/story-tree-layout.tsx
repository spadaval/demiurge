import type { ReactNode } from "react";
import "./story-tree.css";

/**
 * Where the parts of a story tree's page sit, and nothing else. It knows
 * nothing about trees, so the page can be rearranged here and in the
 * "Arrangement" block of `story-tree.css` without touching what the parts do.
 */
export function StoryTreeLayout({
  label,
  head,
  path,
  onward,
  composer,
}: {
  label: string;
  /** The tree's name and anything that needs the writer. */
  head: ReactNode;
  /** The writing from the first node to where the writer is. */
  path: ReactNode;
  /** Where the tree already goes from here. */
  onward: ReactNode;
  /** The box for what comes next. */
  composer: ReactNode;
}) {
  return (
    <article className="story-tree" aria-label={label}>
      <header className="story-tree-head">{head}</header>
      <div className="story-tree-path">{path}</div>
      <div className="story-tree-onward">{onward}</div>
      <div className="story-tree-composer">{composer}</div>
    </article>
  );
}
