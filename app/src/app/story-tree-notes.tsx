/**
 * What needs the writer in a story tree (DESIGN.md, Story trees): writing two
 * devices left for one record, and branches recovered from a gap. Also how a
 * page's text is set, which these notes and the page share.
 */

import { type ReactNode, useMemo, useState } from "react";
import { parseGeneratedText } from "~/content/generated-text";
import { nodeName } from "~/trees/path";
import type { StoryTree, TreeNode, TreeProblem } from "~/trees/records";
import type { RecordWriting } from "~/trees/store";
import { FormattedInlines } from "./formatted-text";
import { useServices } from "./hooks";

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

export const copyKey = (problem: TreeProblem) =>
  problem.kind === "edited_twice" ? problem.copy : JSON.stringify(problem);

/** A losing edit that belongs to the tree itself, or to a node that's gone. */
export function TreeCopy({
  tree,
  problem,
}: {
  tree: StoryTree;
  problem: TreeProblem;
}) {
  if (problem.kind !== "edited_twice") return null;
  const { copy, kept } = problem;
  if (kept.kind === "unknown") {
    return (
      <p className="story-tree-note">
        Another device changed this tree with a newer version of Demiurge.
        Update this one to see the change. Nothing is lost.
      </p>
    );
  }
  if (kept.kind === "tree") {
    const current = tree.title === null ? null : { title: tree.title };
    return (
      <Choice
        tree={tree}
        copy={copy}
        current={current}
        other={{ title: kept.title }}
        keepLabel={`Keep “${tree.title || "no title"}”`}
        otherLabel={`Use “${kept.title || "no title"}”`}
      >
        <p>
          Another device called this tree “{kept.title || "no title"}” at the
          same time.
        </p>
      </Choice>
    );
  }
  const node = tree.nodes.find(({ id }) => id === kept.node);
  if (kept.kind === "label") {
    const mine = node?.label || "no name";
    const theirs = kept.label || "no name";
    return (
      <Choice
        tree={tree}
        copy={copy}
        current={{ label: node?.label ?? "" }}
        other={{ label: kept.label }}
        keepLabel={`Keep “${mine}”`}
        otherLabel={`Use “${theirs}”`}
      >
        <p>
          Two devices named “
          {node
            ? nodeName({ direction: node.direction, text: node.text })
            : "a page no longer here"}
          ” at the same time: here “{mine}”, there “{theirs}”.
        </p>
      </Choice>
    );
  }
  if (node) return null;
  const { direction, text } = kept;
  return (
    <Choice
      tree={tree}
      copy={copy}
      current={null}
      other={{ direction, text }}
      keepLabel=""
      otherLabel="Put it back"
    >
      <p>
        Another device deleted this page while it was being edited here. The
        edit is kept:
      </p>
      {direction && <p className="tree-asked">{direction}</p>}
      <TreeText text={text} />
    </Choice>
  );
}

/** Two devices' writing for one record: the writer keeps either. */
export function Choice({
  tree,
  copy,
  current,
  other,
  keepLabel,
  otherLabel,
  blocked = false,
  children,
}: {
  tree: StoryTree;
  copy: string;
  /** Null when there is nothing to keep but the copy. */
  current: RecordWriting | null;
  other: RecordWriting;
  keepLabel: string;
  otherLabel: string;
  blocked?: boolean;
  children: ReactNode;
}) {
  const { trees } = useServices();
  const [problem, setProblem] = useState<string | null>(null);
  const settle = async (wanted: RecordWriting) =>
    setProblem(await trees.settle(tree.id, copy, current, wanted));
  return (
    <div className="story-tree-note tree-kept">
      {children}
      {!trees.readOnly && (
        <div className="actions">
          {current && (
            <button
              type="button"
              className="button button-small"
              disabled={blocked}
              onClick={() => void settle(current)}
            >
              {keepLabel}
            </button>
          )}
          <button
            type="button"
            className="button button-small"
            disabled={blocked}
            onClick={() => void settle(other)}
          >
            {otherLabel}
          </button>
        </div>
      )}
      {problem && <p role="alert">{problem}</p>}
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
