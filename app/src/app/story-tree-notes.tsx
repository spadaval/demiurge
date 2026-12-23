/**
 * How a page's text is set in a story tree (DESIGN.md, Story trees), and why
 * a branch was recovered from a gap.
 */

import { useMemo } from "react";
import { parseGeneratedText } from "~/content/generated-text";
import type { StoryTree, TreeNode } from "~/trees/records";
import { FormattedInlines } from "./formatted-text";

const HEADING = /^#{1,6}\s+/;
const LIST_ITEM = /^(?:[-*•]|\d+[.)])\s/;

/**
 * A node's text, set as reading: a paragraph per line, with emphasis read
 * the way generated prose is and the headings and lists a set of rules or
 * premises comes with.
 */
export function TreeText({ text }: { text: string }) {
  const paragraphs = useMemo(() => parseGeneratedText(text), [text]);
  if (paragraphs.length === 0) return null;
  return (
    <div className="tree-text">
      {paragraphs.map(({ children }, index) => {
        const [first, ...rest] = children;
        const start = first && !("type" in first) ? first : null;
        const heading = start !== null && HEADING.test(start.text);
        const inlines =
          heading && start
            ? [{ ...start, text: start.text.replace(HEADING, "") }, ...rest]
            : children;
        const className = heading
          ? "tree-text-heading"
          : start && LIST_ITEM.test(start.text)
            ? "tree-text-item"
            : undefined;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a text's paragraphs never reorder
          <p key={index} className={className}>
            <FormattedInlines inlines={inlines} />
          </p>
        );
      })}
    </div>
  );
}

export function whyRecovered(tree: StoryTree, node: TreeNode): string {
  return tree.problems.some(
    (problem) => problem.kind === "cycle" && problem.nodes.includes(node.id),
  )
    ? "Recovered branch. Its pages each said they continued from another of them, in a circle, so it starts at the oldest one. Nothing is lost."
    : "Recovered branch. The part it continued from hasn’t reached this device, so it starts here. It goes back to its place if that part arrives.";
}
