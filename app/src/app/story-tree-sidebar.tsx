import { useCallback, useMemo } from "react";
import { treeName } from "~/trees/path";
import { useServices, useStore } from "./hooks";
import { RailTree, type TreeRow } from "./rail-tree";
import { treeTab } from "./tab-routes";
import "./story-tree.css";

/** The sidebar's Story trees. Removed ones wait in Trash. */
export function useStoryTreeRows(): readonly TreeRow[] {
  const { trees } = useServices();
  const state = useStore(trees.state);
  return useMemo(
    () =>
      state.kind !== "ready"
        ? []
        : state.trees.trees
            .filter((tree) => !tree.removed)
            .map((tree) => ({
              key: `tree:${tree.id}`,
              depth: 0,
              name: tree.title ?? "",
              label: treeName(tree),
              tabs: [treeTab(tree.id)],
              target: { kind: "tree" as const, id: tree.id },
            })),
    [state],
  );
}

export function StoryTreeList({ rows }: { rows: readonly TreeRow[] }) {
  const { trees } = useServices();
  const state = useStore(trees.state);
  const pathTo = useCallback(
    (key: string) => (key.startsWith("tree:") ? [] : null),
    [],
  );
  return (
    <>
      {state.kind === "error" && (
        <p className="rail-note" role="alert">
          {state.message}{" "}
          <button
            type="button"
            className="text-action"
            onClick={() => void trees.refresh()}
          >
            Try again
          </button>
        </p>
      )}
      <RailTree label="Story trees" rows={rows} pathTo={pathTo} />
    </>
  );
}
