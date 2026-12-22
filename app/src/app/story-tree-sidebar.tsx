import { Link, useNavigate } from "@tanstack/react-router";
import { ListTree, Pencil, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { treeName } from "~/trees/path";
import type { StoryTree } from "~/trees/records";
import { activeTab } from "~/workspace/tabs";
import { useServices, useStore } from "./hooks";
import { tabRoute, treeTab } from "./tab-routes";
import "./story-tree.css";

/**
 * The sidebar's Story trees (DESIGN.md, Sidebar): a row for each, which
 * opens it, and a pencil to rename or remove it. Removed ones wait in a fold
 * at the foot until they are restored.
 */
export function StoryTreeList() {
  const { trees, workspace } = useServices();
  const navigate = useNavigate();
  const state = useStore(trees.state);
  const current = activeTab(useStore(workspace.tabs));
  const [editing, setEditing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  /** The tree just removed, whose Restore takes the focus. */
  const [removed, setRemoved] = useState<string | null>(null);
  // Opens for a tree removed now; the writer folds it as they like.
  const [showGone, setShowGone] = useState(false);
  const all = state.kind === "ready" ? state.trees.trees : [];
  const gone = all.filter((tree) => tree.removed);

  const create = async () => {
    if (creating) return;
    setCreating(true);
    const tree = await trees.create();
    setCreating(false);
    setProblem(
      tree === null ? "The story tree couldn’t be saved. Try again." : null,
    );
    if (tree !== null) await navigate(tabRoute(treeTab(tree)));
  };
  return (
    <>
      {state.kind === "error" && (
        <p className="rail-empty" role="alert">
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
      {problem && (
        <p className="rail-empty" role="alert">
          {problem}
        </p>
      )}
      <ul className="document-list tree-rows" aria-label="Story trees">
        {all
          .filter((tree) => !tree.removed)
          .map((tree) => (
            <li key={tree.id}>
              <div className="manuscript-item">
                <Link
                  {...tabRoute(treeTab(tree.id))}
                  title={treeName(tree)}
                  aria-current={
                    current === treeTab(tree.id) ? "page" : undefined
                  }
                >
                  <ListTree size={15} aria-hidden="true" />
                  <span>{treeName(tree)}</span>
                </Link>
                {!trees.readOnly && (
                  <button
                    type="button"
                    className="manuscript-edit"
                    aria-label={`Edit story tree ${treeName(tree)}`}
                    aria-expanded={editing === tree.id}
                    onClick={() =>
                      setEditing(editing === tree.id ? null : tree.id)
                    }
                  >
                    <Pencil size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
              {editing === tree.id && (
                <TreeForm
                  tree={tree}
                  onClose={() => setEditing(null)}
                  onRemoved={() => {
                    setEditing(null);
                    setRemoved(tree.id);
                    setShowGone(true);
                  }}
                />
              )}
            </li>
          ))}
      </ul>
      {!trees.readOnly && (
        <div className="sidebar-actions">
          <button
            type="button"
            className="rail-action"
            disabled={state.kind !== "ready"}
            aria-disabled={creating || undefined}
            onClick={() => void create()}
          >
            <Plus size={16} aria-hidden="true" />
            New story tree
          </button>
        </div>
      )}
      {gone.length > 0 && (
        <details
          className="tree-removed"
          open={showGone}
          onToggle={(event) => setShowGone(event.currentTarget.open)}
        >
          <summary>Removed story trees</summary>
          <ul>
            {gone.map((tree) => (
              <RemovedRow
                key={tree.id}
                tree={tree}
                focus={tree.id === removed}
              />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function RemovedRow({ tree, focus }: { tree: StoryTree; focus: boolean }) {
  const { trees } = useServices();
  const [problem, setProblem] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focus) button.current?.focus();
  }, [focus]);
  return (
    <li>
      <span>
        {treeName(tree)}
        {problem && <span role="alert"> {problem}</span>}
      </span>
      {!trees.readOnly && (
        <button
          type="button"
          ref={button}
          className="text-action"
          aria-label={`Restore story tree ${treeName(tree)}`}
          onClick={async () => setProblem(await trees.restore(tree.id))}
        >
          Restore
        </button>
      )}
    </li>
  );
}

function TreeForm({
  tree,
  onClose,
  onRemoved,
}: {
  tree: StoryTree;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const { trees } = useServices();
  const [title, setTitle] = useState(tree.title ?? "");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (change: Promise<string | null>, done: () => void) => {
    setPending(true);
    const refused = await change;
    setPending(false);
    if (refused === null) done();
    else setProblem(refused);
  };
  return (
    <form
      className="manuscript-plan"
      aria-label={`Edit story tree ${treeName(tree)}`}
      onSubmit={(event) => {
        event.preventDefault();
        void run(trees.rename(tree.id, title), onClose);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <fieldset disabled={pending}>
        <legend>Edit story tree</legend>
        <label>
          Title
          <input
            value={title}
            // The name it goes by until it has a title.
            placeholder={treeName({ ...tree, title: null })}
            // biome-ignore lint/a11y/noAutofocus: the writer opened this to rename the tree
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        {problem && <p role="alert">{problem}</p>}
        <div className="manuscript-plan-actions">
          <button type="submit">Save title</button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void run(trees.remove(tree.id), onRemoved)}
          >
            Remove tree
          </button>
        </div>
      </fieldset>
    </form>
  );
}
