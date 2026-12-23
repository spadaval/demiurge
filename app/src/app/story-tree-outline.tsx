/**
 * A story tree as an outline beside the open page (DESIGN.md, Story trees):
 * a row for each page, with the menu the open page has too, and the deleted
 * ones waiting underneath. `trees/outline.ts` decides the rows.
 */

import {
  ChevronsDownUp,
  ChevronsUpDown,
  Ellipsis,
  Feather,
  GitCompare,
  Lightbulb,
  LoaderCircle,
  Pencil,
  Plus,
  TriangleAlert,
  Undo2,
  Unplug,
} from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type OutlineRow, outlineOf } from "~/trees/outline";
import {
  isIdea,
  keptCopiesOf,
  namesApart,
  nodeCount,
  prunedBranches,
  treeName,
} from "~/trees/path";
import type { StoryTree, TreeNode } from "~/trees/records";
import { Chevron } from "./chevron";
import { useServices, useStore } from "./hooks";
import { InlineRename } from "./inline-rename";
import { keys, type MenuItem, menuItems, useMenu } from "./menu";
import type { NodeEdit, NodeRun } from "./story-trees";

const NO_FOLDS: readonly string[] = [];

/** What a row's mark says about its page. */
type PieceState =
  | "writing"
  | "failed"
  | "unsaved"
  | "idea"
  | "twice"
  | "recovered"
  | "own"
  | "written";

const STATES: {
  readonly [state in PieceState]: {
    /** In place of the dot an ordinary page has. */
    readonly icon?: typeof Feather;
    /** Said aloud and in the tooltip; nothing for the ordinary ones. */
    readonly says?: string;
  };
} = {
  writing: { icon: LoaderCircle, says: "Writing" },
  failed: { icon: TriangleAlert, says: "The writing failed" },
  unsaved: { icon: TriangleAlert, says: "Not saved yet" },
  idea: { icon: Lightbulb, says: "An idea, not written yet" },
  twice: { icon: GitCompare, says: "Edited on two devices" },
  recovered: { icon: Unplug, says: "Recovered" },
  own: { icon: Feather },
  written: {},
};

function stateOf(
  tree: StoryTree,
  node: TreeNode,
  run: NodeRun | undefined,
  edit: NodeEdit | undefined,
): PieceState {
  if (edit?.problem) return "unsaved";
  if (run) return run.state;
  if (keptCopiesOf(tree, node.id).length > 0) return "twice";
  if (node.recovered) return "recovered";
  if (isIdea(node)) return "idea";
  return node.direction === "" ? "own" : "written";
}

export interface OutlineProps {
  readonly tree: StoryTree;
  readonly place: string | null;
  readonly path: readonly TreeNode[];
  readonly writable: boolean;
  /** The page whose name is being edited in its row. */
  readonly renaming: string | null;
  readonly onRename: (node: string | null) => void;
  /** What can be done to a page, wherever its menu opens. */
  readonly itemsOf: (node: string) => readonly MenuItem[];
  /** Goes to a page; `open` when the writer means to read it now. */
  readonly onGo: (node: string, open: boolean) => void;
  readonly onStart: () => void;
  readonly onDelete: (node: string) => void;
  readonly onUndo: () => void;
  /** What held the focus is gone, and it belongs in the outline. */
  readonly onSettled: () => void;
}

export function StoryTreeOutline(props: OutlineProps) {
  const { tree, place, path, writable, renaming } = props;
  const { itemsOf, onRename, onGo, onDelete, onSettled } = props;
  const { trees } = useServices();
  const runs = useStore(trees.runs);
  const edits = useStore(trees.edits);
  const folds = useStore(trees.folds).get(tree.id) ?? NO_FOLDS;
  const undo = useStore(trees.undoable).get(tree.id);
  const menu = useMenu();
  const [menuOf, setMenuOf] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => outlineOf(tree, folds), [tree, folds]);
  const nodes = useMemo(
    () => new Map(tree.nodes.map((node) => [node.id, node])),
    [tree],
  );
  const above = new Set(path.map(({ id }) => id));
  // Inside a fold, the nearest row above stands for where the writer is.
  const stop =
    [...path].reverse().find(({ id }) => rows.some((row) => row.id === id))
      ?.id ?? rows[0]?.id;

  // Only the outline's own scroller: `scrollIntoView` would also move the
  // workspace around it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `stop` is what moved
  useLayoutEffect(() => {
    const box = list.current;
    const row = box?.querySelector('[role="treeitem"][tabindex="0"]');
    if (!box || !row) return;
    const at = row.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    if (at.top < view.top) box.scrollTop += at.top - view.top;
    else if (at.bottom > view.bottom) box.scrollTop += at.bottom - view.bottom;
  }, [stop]);

  const focusRow = (id: string) =>
    list.current
      ?.querySelector<HTMLElement>(
        `[role="treeitem"][data-id="${CSS.escape(id)}"]`,
      )
      ?.focus({ preventScroll: true });
  const goTo = (row: OutlineRow | undefined) => {
    if (!row) return;
    onGo(row.id, false);
    focusRow(row.id);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (
      target.getAttribute("role") !== "treeitem" ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return;
    const at = rows.findIndex(({ id }) => id === target.dataset.id);
    const row = rows[at];
    if (!row) return;
    const act: { readonly [key: string]: (() => void) | undefined } = {
      ArrowDown: () => goTo(rows[at + 1]),
      ArrowUp: () => goTo(rows[at - 1]),
      Home: () => goTo(rows[0]),
      End: () => goTo(rows.at(-1)),
      ArrowRight: () =>
        row.folded
          ? trees.fold(tree.id, row.id, false)
          : row.below > 0 && goTo(rows[at + 1]),
      ArrowLeft: () =>
        row.foldable && !row.folded
          ? trees.fold(tree.id, row.id, true)
          : goTo(rows.find(({ id }) => id === row.parent)),
      Enter: () => onGo(row.id, true),
      " ": () => onGo(row.id, true),
      ...(writable && {
        F2: () => onRename(row.id),
        Delete: () => onDelete(row.id),
        Backspace: () => onDelete(row.id),
      }),
    };
    const action = act[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  // One function for every row, so a row redraws only when it changes.
  const latest = useRef({ onGo, onRename, onSettled });
  latest.current = { onGo, onRename, onSettled };
  const onRow = useCallback(
    (id: string, what: RowAction) => {
      switch (what) {
        case "open":
          return latest.current.onGo(id, true);
        case "rename":
          return latest.current.onRename(id);
        case "renamed":
          latest.current.onRename(null);
          return latest.current.onSettled();
        case "fold":
        case "unfold":
          return trees.fold(tree.id, id, what === "fold");
      }
    },
    [trees, tree.id],
  );
  const openMenu = useRef<RowMenu>(() => {});
  openMenu.current = (id, event) => {
    const row = rows.find((each) => each.id === id);
    if (!row) return;
    const items = () => [
      ...menuItems(
        (row.foldable || row.folded) && {
          label: row.folded ? "Unfold" : "Fold",
          icon: row.folded ? ChevronsUpDown : ChevronsDownUp,
          shortcut: row.folded ? "→" : "←",
          run: () => trees.fold(tree.id, id, !row.folded),
        },
      ),
      ...itemsOf(id),
    ];
    setMenuOf(id);
    const context = menu.context(row.name, items);
    if (event.type === "click")
      menu.openUnder(event.currentTarget, row.name, items());
    else if (event.type === "contextmenu")
      context.onContextMenu(event as MouseEvent<HTMLElement>);
    else context.onKeyDown(event as KeyboardEvent<HTMLElement>);
  };
  const onMenu = useCallback<RowMenu>(
    (id, event) => openMenu.current(id, event),
    [],
  );

  return (
    <aside className="tree-outline" aria-label="Pages of this story tree">
      <header className="tree-outline-head">
        <TreeTitle tree={tree} writable={writable} />
        {writable && (
          <button
            type="button"
            className="icon-button"
            aria-label={undo ?? "Nothing to undo"}
            title={
              undo ? `${undo} (${keys("⌘Z", "Ctrl+Z")})` : "Nothing to undo"
            }
            aria-disabled={undo === undefined || undefined}
            onClick={props.onUndo}
          >
            <Undo2 size={16} aria-hidden="true" />
          </button>
        )}
      </header>
      <div
        ref={list}
        className="tree-outline-rows"
        role="tree"
        aria-label="Pages"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {rows.map((row) => {
          const node = nodes.get(row.id);
          if (!node) return null;
          return (
            <Row
              key={row.id}
              id={row.id}
              name={row.name}
              indent={row.indent}
              level={row.level}
              continues={row.continues}
              position={row.position}
              siblings={row.siblings}
              below={row.below}
              foldable={row.foldable}
              folded={row.folded}
              asked={node.direction}
              state={stateOf(tree, node, runs.get(row.id), edits.get(row.id))}
              current={row.id === place}
              above={above.has(row.id)}
              stop={row.id === stop}
              writable={writable}
              menuOpen={menu.isOpen && menuOf === row.id}
              renaming={
                renaming === row.id && writable ? (
                  <InlineRename
                    label={`Name of ${row.name}`}
                    name={node.label || row.name}
                    clears
                    onSave={(label) => trees.label(tree.id, row.id, label)}
                    onClose={() => onRow(row.id, "renamed")}
                  />
                ) : null
              }
              onAct={onRow}
              onMenu={onMenu}
            />
          );
        })}
      </div>
      {menu.node}
      <footer className="tree-outline-foot">
        {writable && (
          <button
            type="button"
            className="button button-ghost button-small tree-new-start"
            title="Begin again from nothing, in this tree"
            onClick={props.onStart}
          >
            <Plus size={16} aria-hidden="true" />
            New start
          </button>
        )}
        <Deleted {...props} />
      </footer>
    </aside>
  );
}

type RowAction = "open" | "rename" | "renamed" | "fold" | "unfold";
/** Its "⋯", a right-click, and the Menu key all open one menu. */
type RowMenu = (
  id: string,
  event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>,
) => void;

const Row = memo(function Row({
  id,
  name,
  indent,
  level,
  continues,
  position,
  siblings,
  below,
  foldable,
  folded,
  asked,
  state,
  current,
  above,
  stop,
  writable,
  menuOpen,
  renaming,
  onAct,
  onMenu,
}: {
  id: string;
  name: string;
  indent: number;
  level: number;
  continues: number;
  position: number;
  siblings: number;
  below: number;
  foldable: boolean;
  folded: boolean;
  asked: string;
  state: PieceState;
  current: boolean;
  /** On the way from the start to where the writer is. */
  above: boolean;
  /** Tab lands here. */
  stop: boolean;
  writable: boolean;
  menuOpen: boolean;
  renaming: ReactNode;
  onAct: (id: string, what: RowAction) => void;
  onMenu: RowMenu;
}) {
  const { icon: Icon, says } = STATES[state];
  return (
    <div
      role="treeitem"
      data-id={id}
      data-state={state}
      data-continues={continues > 0 || undefined}
      data-above={above || undefined}
      data-menu={menuOpen || undefined}
      className="tree-row"
      style={{ "--indent": indent, "--up": continues } as CSSProperties}
      tabIndex={stop ? 0 : -1}
      aria-label={[name, says, folded && `${nodeCount(below)} folded away`]
        .filter(Boolean)
        .join(". ")}
      aria-level={level}
      aria-posinset={position}
      aria-setsize={siblings}
      aria-selected={current}
      aria-expanded={foldable || folded ? !folded : undefined}
      title={[asked || name, says].filter(Boolean).join("\n")}
      onClick={() => onAct(id, "open")}
      onDoubleClick={() => writable && onAct(id, "rename")}
      onContextMenu={(event) => onMenu(id, event)}
      // The tree takes the other keys for all of its rows.
      onKeyDown={(event) => {
        if (
          event.key === "ContextMenu" ||
          (event.shiftKey && event.key === "F10")
        )
          onMenu(id, event);
      }}
    >
      {foldable || folded ? (
        <button
          // A pointer's way: the keyboard has Left and Right on the row.
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className="tree-row-fold"
          onClick={(event) => {
            event.stopPropagation();
            onAct(id, folded ? "unfold" : "fold");
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <Chevron />
        </button>
      ) : (
        <span className="tree-row-fold" />
      )}
      <span className="tree-row-mark" aria-hidden="true">
        {Icon && <Icon size={16} />}
      </span>
      {renaming ?? (
        <>
          <span className="tree-row-name">{name}</span>
          {folded && <span className="count">{below}</span>}
          <button
            type="button"
            className="icon-button"
            aria-label={`Actions for ${name}`}
            title={`Actions for ${name}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            tabIndex={stop ? 0 : -1}
            onClick={(event) => {
              event.stopPropagation();
              onMenu(id, event);
            }}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <Ellipsis size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
});

function TreeTitle({ tree, writable }: { tree: StoryTree; writable: boolean }) {
  const { trees } = useServices();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const name = treeName(tree);
  if (open && writable)
    return (
      <InlineRename
        label="Title of this story tree"
        name={tree.title ?? ""}
        placeholder={name}
        clears
        onSave={(title) => trees.rename(tree.id, title)}
        onClose={() => {
          setOpen(false);
          requestAnimationFrame(() => button.current?.focus());
        }}
      />
    );
  return (
    <h1>
      {writable ? (
        <button
          ref={button}
          type="button"
          className="button button-ghost button-small"
          aria-label={`Rename story tree ${name}`}
          title={`Rename ${name}`}
          onClick={() => setOpen(true)}
        >
          <span>{name}</span>
          <Pencil size={16} aria-hidden="true" />
        </button>
      ) : (
        <span title={name}>{name}</span>
      )}
    </h1>
  );
}

function Deleted({ tree, writable, onSettled }: OutlineProps) {
  const { trees } = useServices();
  const [problem, setProblem] = useState<string | null>(null);
  const deleted = useMemo(() => prunedBranches(tree), [tree]);
  if (deleted.length === 0) return null;
  const names = namesApart(deleted.map(({ node }) => node));
  return (
    <details className="tree-deleted">
      <summary>
        Deleted <span className="count">{deleted.length}</span>
      </summary>
      {problem && <p role="alert">{problem}</p>}
      <ul>
        {deleted.map(({ node, count, inside, editedTwice, added }, index) => {
          const notes = [
            editedTwice > 0 &&
              "Part of it was edited on two devices. Both texts are kept, and you can choose once it is restored.",
            added > 0 &&
              `Another device added ${nodeCount(added)} to it after it was deleted.`,
            inside > 0 &&
              "Something inside it was deleted on its own, and stays deleted.",
          ].filter((note) => note !== false);
          return (
            <li key={node.id}>
              <div>
                <span title={names[index]}>{names[index]}</span>
                {count > 1 && <span className="count">{nodeCount(count)}</span>}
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
              {notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
