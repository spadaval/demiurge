/**
 * The whole of a story tree beside its path (DESIGN.md, Story trees): what
 * each node is called and what needs saying about it, the actions on the
 * current one, and the branches pruned from it. `tree-map.tsx` draws it and
 * `trees/layout.ts` decides where the nodes go.
 */

import { FoldVertical, Pencil, Scissors, UnfoldVertical } from "lucide-react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { type LayoutNode, type LayoutSize, layoutTree } from "~/trees/layout";
import {
  branchSizes,
  keptCopiesOf,
  namesApart,
  nodeCount,
  nodeName,
  prunedBranches,
  shownNodes,
  snippet,
} from "~/trees/path";
import type { StoryTree, TreeNode } from "~/trees/records";
import { useServices, useStore } from "./hooks";
import { MenuButton, type MenuItem, menuItems, SEPARATOR } from "./menu";
import type { NodeRun } from "./story-trees";
import { type MapItem, TreeMap } from "./tree-map";

const SIZE: LayoutSize = { width: 176, height: 66, gap: 18, drop: 40 };
const NO_FOLDS: readonly string[] = [];

export interface StoryTreeMapProps {
  readonly tree: StoryTree;
  readonly place: string | null;
  readonly path: readonly TreeNode[];
  readonly writable: boolean;
  readonly onGo: (node: string) => void;
  /** Shows the node's path for reading and writing. */
  readonly onOpen: () => void;
  readonly onRegenerate: (node: string) => void;
  readonly onPrune: (node: string) => void;
  /** Once a branch is back, or a name is set: the focus belongs in the map. */
  readonly onSettled: () => void;
}

export function StoryTreeMap(props: StoryTreeMapProps) {
  const { tree, place, path, writable, onGo, onOpen, onPrune } = props;
  const { trees } = useServices();
  const runs = useStore(trees.runs);
  const folds = useStore(trees.folds).get(tree.id) ?? NO_FOLDS;
  const [renaming, setRenaming] = useState<string | null>(null);
  // Leaving the node ends its renaming, however the writer left. Otherwise the
  // form would open again, and take the focus, whenever they came past it.
  if (renaming !== null && renaming !== place) setRenaming(null);
  const sizes = useMemo(() => branchSizes(tree), [tree]);
  const words = useMemo(() => wordsOf(tree), [tree]);
  const total = sizes.size;

  const items = useMemo(() => {
    const folded = new Set(folds);
    const onPath = new Set(path.map(({ id }) => id));
    const hidden = new Set<string>();
    const all = shownNodes(tree);
    const siblings = new Map<string | null, number>();
    for (const { parent } of all)
      siblings.set(parent, (siblings.get(parent) ?? 0) + 1);
    const seen = new Map<string | null, number>();
    return all.flatMap((node): MapItem[] => {
      const { id, parent } = node;
      if (parent !== null && (hidden.has(parent) || folded.has(parent))) {
        hidden.add(id);
        return [];
      }
      const position = (seen.get(parent) ?? 0) + 1;
      seen.set(parent, position);
      const below = (sizes.get(id) ?? 1) - 1;
      const said = words.get(id);
      const state = runState(runs.get(id)) ?? said?.state ?? null;
      return [
        {
          id,
          parent,
          name: said?.name ?? nodeName(node),
          hint: state ?? said?.taste ?? "",
          notable: state !== null,
          onPath: onPath.has(id),
          position,
          siblings: siblings.get(parent) ?? 1,
          below,
          folded: below > 0 && folded.has(id),
        },
      ];
    });
  }, [tree, folds, path, sizes, words, runs]);

  // Placed again only when its shape changes, not when its words do.
  const shape = JSON.stringify(items.map(({ id, parent }) => [id, parent]));
  const layout = useMemo(() => {
    const nodes = JSON.parse(shape) as [string, string | null][];
    return layoutTree(
      nodes.map(([id, parent]): LayoutNode => ({ id, parent })),
      SIZE,
    );
  }, [shape]);

  const node = path.at(-1);
  const rename = (id: string) => {
    onGo(id);
    setRenaming(id);
  };
  /** What can be done to a node, from its box or from the bar below. */
  const menuFor = (id: string): MenuItem[] => {
    const size = sizes.get(id) ?? 1;
    const folded = folds.includes(id);
    return menuItems(
      writable && {
        label: "Rename",
        icon: Pencil,
        shortcut: "F2",
        run: () => rename(id),
      },
      size > 1 && {
        label: folded ? `Unfold ${size - 1} below` : "Fold",
        icon: folded ? UnfoldVertical : FoldVertical,
        shortcut: "Space",
        run: () => trees.fold(tree.id, id, !folded),
      },
      SEPARATOR,
      writable && {
        label: pruneLabel(size),
        icon: Scissors,
        shortcut: "Del",
        danger: true,
        run: () => onPrune(id),
      },
    );
  };
  return (
    <div className="tree-overview">
      {total > 0 ? (
        <TreeMap
          label={`The whole tree, ${nodeCount(total)}`}
          items={items}
          layout={layout}
          size={SIZE}
          current={place}
          onGo={onGo}
          onOpen={(id) => {
            onGo(id);
            onOpen();
          }}
          onFold={(id, folded) => trees.fold(tree.id, id, folded)}
          onRename={writable ? rename : undefined}
          menuFor={menuFor}
          onRemove={writable ? onPrune : undefined}
        />
      ) : (
        <p className="tree-overview-empty">Every branch is pruned.</p>
      )}
      <div className="tree-overview-foot">
        {node && (
          <NodeBar
            {...props}
            node={node}
            items={() => menuFor(node.id)}
            renaming={renaming === node.id}
            onRenamed={() => {
              setRenaming(null);
              props.onSettled();
            }}
          />
        )}
        <PrunedList {...props} />
      </div>
    </div>
  );
}

/** What each node says when nothing is happening to it. */
function wordsOf(tree: StoryTree) {
  const edited = new Set(
    tree.problems.flatMap((problem) =>
      problem.kind === "edited_twice" && problem.kept.kind === "node"
        ? [problem.kept.node]
        : [],
    ),
  );
  return new Map(
    shownNodes(tree).map((node) => {
      const name = nodeName(node);
      const taste = snippet(node.text);
      const state =
        edited.has(node.id) && keptCopiesOf(tree, node.id).length > 0
          ? "Edited on two devices"
          : node.recovered
            ? "Recovered branch"
            : node.text === ""
              ? "Nothing written yet"
              : null;
      return [
        node.id,
        { name, taste: taste === name ? "" : taste, state },
      ] as const;
    }),
  );
}

function runState(run: NodeRun | undefined): string | null {
  switch (run?.state) {
    case "writing":
      return "Writing…";
    case "failed":
      return "The writing failed";
    case "unsaved":
      return "Not saved yet";
    default:
      return null;
  }
}

/** The current node's name and what can be done with it from here. */
function NodeBar({
  tree,
  node,
  items,
  writable,
  renaming,
  onRenamed,
  onOpen,
  onRegenerate,
}: StoryTreeMapProps & {
  node: TreeNode;
  items: () => readonly MenuItem[];
  renaming: boolean;
  onRenamed: () => void;
}) {
  const { trees } = useServices();
  const writing = useStore(trees.runs).get(node.id)?.state === "writing";
  if (renaming && writable)
    return (
      <RenameForm key={node.id} tree={tree} node={node} onClose={onRenamed} />
    );
  return (
    // biome-ignore lint/a11y/useSemanticElements: actions on one node, not a form's fieldset
    <div
      className="tree-overview-node"
      role="group"
      aria-label={`Selected: ${nodeName(node)}`}
    >
      <p>{nodeName(node)}</p>
      <button
        type="button"
        className="button button-ghost button-small tree-overview-open"
        onClick={onOpen}
      >
        Read and write
      </button>
      {writable && node.text !== "" && !writing && (
        <button
          type="button"
          className="button button-ghost button-small"
          onClick={() => onRegenerate(node.id)}
        >
          Regenerate
        </button>
      )}
      {items().length > 0 && (
        <MenuButton label="Actions for this node" items={items} />
      )}
    </div>
  );
}

export const pruneLabel = (size: number) =>
  size > 1 ? `Prune ${nodeCount(size)}` : "Prune";

function RenameForm({
  tree,
  node,
  onClose,
}: {
  tree: StoryTree;
  node: TreeNode;
  onClose: () => void;
}) {
  const { trees } = useServices();
  const id = useId();
  const [label, setLabel] = useState(node.label);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className="tree-overview-rename"
      aria-label={`Rename ${nodeName(node)}`}
      onSubmit={async (event) => {
        event.preventDefault();
        const refused = await trees.label(tree.id, node.id, label);
        if (refused === null) onClose();
        else setProblem(refused);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        onClose();
      }}
    >
      <label className="visually-hidden" htmlFor={id}>
        Name in the tree
      </label>
      <input
        id={id}
        value={label}
        placeholder={nodeName({ direction: node.direction, text: node.text })}
        // biome-ignore lint/a11y/noAutofocus: the writer opened this to type a name
        autoFocus
        onFocus={(event) => event.target.select()}
        onChange={(event) => setLabel(event.target.value)}
      />
      <button type="submit" className="button">
        Save name
      </button>
      <button type="button" className="button button-ghost" onClick={onClose}>
        Cancel
      </button>
      {problem && <p role="alert">{problem}</p>}
    </form>
  );
}

function PrunedList({ tree, writable, onSettled }: StoryTreeMapProps) {
  const { trees } = useServices();
  const [problem, setProblem] = useState<string | null>(null);
  const pruned = useMemo(() => prunedBranches(tree), [tree]);
  if (pruned.length === 0) return null;
  const names = namesApart(pruned.map(({ node }) => node));
  const total = pruned.length;
  return (
    <details className="tree-pruned">
      <summary>
        {total === 1 ? "1 pruned branch" : `${total} pruned branches`}
      </summary>
      {problem && <p role="alert">{problem}</p>}
      <ul>
        {pruned.map(({ node, count, inside, editedTwice, added }, index) => {
          const notes: ReactNode[] = [];
          if (editedTwice > 0)
            notes.push(
              `${editedTwice === 1 ? "A node" : nodeCount(editedTwice)} in it ${editedTwice === 1 ? "was" : "were"} edited on two devices. The second text is kept, and you can choose once it is restored.`,
            );
          if (added > 0)
            notes.push(
              `Another device added ${nodeCount(added)} to it after it was pruned.`,
            );
          if (inside > 0)
            notes.push(
              `${inside === 1 ? "A smaller branch" : `${inside} smaller branches`} inside it ${inside === 1 ? "was pruned on its own and stays" : "were pruned on their own and stay"} pruned.`,
            );
          return (
            <li key={node.id}>
              <div>
                <span>
                  {names[index]} · {nodeCount(count)}
                </span>
                {writable && (
                  <button
                    type="button"
                    className="button button-ghost button-small"
                    aria-label={`Restore ${names[index]}, ${nodeCount(count)}`}
                    onClick={async () => {
                      const refused = await trees.restoreBranch(
                        tree.id,
                        node.id,
                      );
                      setProblem(refused);
                      if (refused === null) onSettled();
                    }}
                  >
                    Restore
                  </button>
                )}
              </div>
              {notes.map((note, at) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a branch's notes never reorder
                <p key={at}>{note}</p>
              ))}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
