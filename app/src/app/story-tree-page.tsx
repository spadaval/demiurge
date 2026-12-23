/**
 * A story tree's page (DESIGN.md, Story trees): an outline of the tree, the
 * one piece that is open with what can be done to it, and the box for what
 * comes next. What they do is `story-trees.ts`; where they sit is the
 * Arrangement block of `story-tree.css`.
 */

import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerLeftUp,
  FileSearch,
  Lightbulb,
  ListTree,
  MapPin,
  Pencil,
  RefreshCw,
  SquarePen,
  Trash2,
  Undo2,
  UserRound,
  X,
} from "lucide-react";
import {
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  branchesFrom,
  branchSizes,
  keptCopiesOf,
  namesApart,
  nodeCount,
  nodeName,
  pathTo,
  shownNodes,
  treeName,
} from "~/trees/path";
import type { StoryTree, TreeNode } from "~/trees/records";
import { useServices, useStore } from "./hooks";
import {
  MenuButton,
  type MenuItem,
  menuItems,
  SEPARATOR,
  keys as shortcut,
  useMenu,
} from "./menu";
import { StoryTreeComposer } from "./story-tree-composer";
import {
  Choice,
  copyKey,
  TreeCopy,
  TreeText,
  whyRecovered,
} from "./story-tree-notes";
import { StoryTreeOutline } from "./story-tree-outline";
import { type PromptTab, StoryTreePrompt } from "./story-tree-prompt";
import type { NodeRun } from "./story-trees";
import "./story-tree.css";

export function StoryTreePage({ id }: { id: string }) {
  const { trees } = useServices();
  const state = useStore(trees.state);
  // Another tab may have written since this one read.
  useEffect(() => {
    void trees.refresh();
  }, [trees]);
  if (state.kind === "loading")
    return <output className="page-empty">Reading story trees…</output>;
  if (state.kind === "error") {
    return (
      <div className="page-empty" role="alert">
        <p>{state.message}</p>
        <button
          type="button"
          className="button"
          onClick={() => void trees.refresh()}
        >
          Try again
        </button>
      </div>
    );
  }
  const tree = state.trees.trees.find((each) => each.id === id);
  if (!tree)
    return <p className="page-empty">This story tree isn’t on this device.</p>;
  return <TreeSheet key={tree.id} tree={tree} />;
}

const CURRENT_ROW = '[role="treeitem"][tabindex="0"]';

function TreeSheet({ tree }: { tree: StoryTree }) {
  const { trees } = useServices();
  // Where the writer is follows the places they choose.
  useStore(trees.places);
  const runs = useStore(trees.runs);
  const place = trees.placeIn(tree);
  const path = useMemo(() => pathTo(tree, place), [tree, place]);
  const node = path.at(-1);
  const composerId = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  /** In a narrow pane the outline and the piece take turns. */
  const [view, setView] = useState<"piece" | "outline">("piece");
  const [prompt, setPrompt] = useState<PromptTab | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const writable = !trees.readOnly && !tree.removed;
  const outlined = tree.nodes.length > 0;

  const run = node && runs.get(node.id);
  // The open piece, or else one above it that is being tried again.
  const writing =
    path.filter(({ id }) => runs.get(id)?.state === "writing").at(-1)?.id ??
    null;

  // Another piece opens at its own start.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the place is what changed
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [place]);

  /** Where the focus goes once what held it is gone. */
  const [landing, setLanding] = useState(false);
  useEffect(() => {
    if (!landing) return;
    setLanding(false);
    const row = sheet.current?.querySelector<HTMLElement>(CURRENT_ROW);
    row?.focus({ preventScroll: true });
    // In a narrow pane the outline may be the view that is hidden. The box
    // would keep Undo's key for itself, and open a phone's keyboard.
    if (!row || document.activeElement !== row)
      scroller.current?.focus({ preventScroll: true });
  }, [landing]);

  const go = (to: string | null, open = true) => {
    if (to !== place) trees.go(tree.id, to);
    if (open) setView("piece");
  };
  const begin = () => {
    go(null);
    // The box is there now, but in a narrow pane only once the view turns.
    requestAnimationFrame(() => document.getElementById(composerId)?.focus());
  };
  const remove = async (id: string) => {
    if (await trees.prune(tree.id, id)) setLanding(true);
  };
  const undo = async () => {
    await trees.undo(tree.id);
    setLanding(true);
  };
  /** A piece's menu, from its row, its "⋯" or its text. */
  const itemsOf = (id: string): MenuItem[] => {
    const piece = tree.nodes.find((each) => each.id === id);
    if (!piece) return [];
    const busy = runs.get(id)?.state === "writing";
    const text = runs.get(id)?.text || piece.text;
    const all = branchSizes(tree).get(id) ?? 1;
    return menuItems(
      writable &&
        piece.direction !== "" && {
          label: "Regenerate",
          icon: RefreshCw,
          disabled: busy,
          run: () => {
            go(id);
            void trees.regenerate(tree.id, id);
          },
        },
      writable && {
        label: "Edit",
        icon: SquarePen,
        disabled: busy,
        run: () => {
          go(id);
          trees.edit(tree.id, id);
        },
      },
      writable && {
        label: "Rename",
        icon: Pencil,
        shortcut: "F2",
        run: () => {
          setView("outline");
          setRenaming(id);
        },
      },
      SEPARATOR,
      {
        label: "Copy text",
        icon: Copy,
        disabled: text === "",
        run: () => void navigator.clipboard.writeText(text),
      },
      {
        label: "What was sent",
        icon: FileSearch,
        run: () => {
          go(id);
          setPrompt("sent");
        },
      },
      SEPARATOR,
      writable && {
        label: all > 1 ? `Delete ${nodeCount(all)}` : "Delete",
        icon: Trash2,
        shortcut: shortcut("⌫", "Del"),
        danger: true,
        run: () => void remove(id),
      },
    );
  };

  // Escape and undo work from anywhere on the page, as they do in a document.
  // A control that goes away once pressed (Done, Undo, the open text) leaves
  // the focus on nothing, so the page the writer last touched still has them.
  const keys = useRef<(event: globalThis.KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === "Escape" && writing !== null) {
      event.preventDefault();
      void trees.stop(writing);
    }
    // A field undoes its own typing.
    const field = (event.target as Element).matches("input, textarea");
    if (
      event.key.toLowerCase() === "z" &&
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      !event.altKey &&
      !field
    ) {
      event.preventDefault();
      void undo();
    }
  };
  useEffect(() => {
    let touched = false;
    const touch = (event: Event) => {
      touched = sheet.current?.contains(event.target as Node) ?? false;
    };
    const press = (event: globalThis.KeyboardEvent) => {
      const lost = event.target === document.body && touched;
      if (lost || sheet.current?.contains(event.target as Node))
        keys.current(event);
    };
    document.addEventListener("focusin", touch);
    document.addEventListener("pointerdown", touch, true);
    document.addEventListener("keydown", press);
    return () => {
      document.removeEventListener("focusin", touch);
      document.removeEventListener("pointerdown", touch, true);
      document.removeEventListener("keydown", press);
    };
  }, []);

  return (
    <div ref={sheet} className="story-tree-sheet">
      <article
        className="story-tree"
        aria-label={treeName(tree)}
        data-view={outlined ? view : "piece"}
        data-outlined={outlined || undefined}
        data-start={(!node && writable) || undefined}
      >
        {outlined ? (
          <StoryTreeOutline
            tree={tree}
            place={place}
            path={path}
            writable={writable}
            renaming={renaming}
            onRename={setRenaming}
            itemsOf={itemsOf}
            onGo={go}
            onStart={begin}
            onDelete={(id) => void remove(id)}
            onUndo={() => void undo()}
            onSettled={() => setLanding(true)}
          />
        ) : (
          <h1 className="visually-hidden">{treeName(tree)}</h1>
        )}
        <div className="tree-main">
          {outlined && (
            <Toolbar
              tree={tree}
              node={node}
              run={run}
              writable={writable}
              outline={view === "outline"}
              onOutline={() =>
                setView(view === "outline" ? "piece" : "outline")
              }
              onGo={go}
              onDelete={(id) => void remove(id)}
              onUndo={() => void undo()}
              itemsOf={itemsOf}
            />
          )}
          <div className="tree-page" ref={scroller} tabIndex={-1}>
            <Notes tree={tree} node={node} onGo={go} />
            {node ? (
              <Piece
                key={node.id}
                tree={tree}
                node={node}
                parent={path.at(-2)}
                run={run}
                writable={writable}
                itemsOf={itemsOf}
                onGo={go}
              />
            ) : (
              writable && (
                <header className="tree-start">
                  <h2 className="page-title">
                    {outlined ? "Start from nothing" : "Start with an idea"}
                  </h2>
                  <p>
                    Each answer is a piece you can go on from, try again or take
                    another way.
                  </p>
                </header>
              )
            )}
          </div>
          <div className="tree-foot">
            <Toast tree={tree} writable={writable} onUndo={() => void undo()} />
            {writable && (
              <StoryTreeComposer
                tree={tree}
                node={node}
                fieldId={composerId}
                onPrompt={setPrompt}
              />
            )}
          </div>
          {!node && writable && <Starters tree={tree} fieldId={composerId} />}
        </div>
      </article>
      <WritingStatus writing={writing} />
      {prompt && (
        <StoryTreePrompt
          tree={tree}
          node={node}
          tab={prompt}
          onTab={setPrompt}
          onClose={() => setPrompt(null)}
        />
      )}
    </div>
  );
}

/** Tells a screen reader when writing starts and ends, not each word. */
function WritingStatus({ writing }: { writing: string | null }) {
  const wrote = useRef(false);
  if (writing !== null) wrote.current = true;
  return (
    <output className="visually-hidden" data-writing-status="">
      {writing !== null
        ? "Writing."
        : wrote.current
          ? "The writing has stopped."
          : ""}
    </output>
  );
}

// ------------------------------------------------------------------ toolbar

function Toolbar({
  tree,
  node,
  run,
  writable,
  outline,
  onOutline,
  onGo,
  onDelete,
  onUndo,
  itemsOf,
}: {
  tree: StoryTree;
  node: TreeNode | undefined;
  run: NodeRun | undefined;
  writable: boolean;
  outline: boolean;
  onOutline: () => void;
  onGo: (node: string) => void;
  onDelete: (node: string) => void;
  onUndo: () => void;
  itemsOf: (node: string) => readonly MenuItem[];
}) {
  const { trees } = useServices();
  const editing = useStore(trees.edits).has(node?.id ?? "");
  const undo = useStore(trees.undoable).get(tree.id);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  const after = useMemo(
    () => (node ? (branchSizes(tree).get(node.id) ?? 1) - 1 : 0),
    [tree, node],
  );
  const writing = run?.state === "writing";
  return (
    <div className="tree-toolbar" role="toolbar" aria-label="This piece">
      <button
        type="button"
        className="button button-ghost button-small tree-outline-toggle"
        aria-label="Pieces"
        aria-pressed={outline}
        title="Show every piece in this story tree"
        onClick={onOutline}
      >
        <ListTree size={16} aria-hidden="true" />
        <span>Pieces</span>
      </button>
      {/* Where the outline, which has its own, is out of sight. */}
      {writable && undo && !outline && (
        <button
          type="button"
          className="icon-button tree-toolbar-undo"
          aria-label={undo}
          title={undo}
          onClick={onUndo}
        >
          <Undo2 size={16} aria-hidden="true" />
        </button>
      )}
      {node && (
        <div className="tree-piece-tools">
          <VersionSwitch tree={tree} node={node} onGo={onGo} />
          {writable && node.direction !== "" && (
            <button
              type="button"
              className="button button-ghost button-small"
              aria-label="Regenerate"
              title="Regenerate: write another version now. This one is kept."
              // Not `disabled`, which would drop the focus it has.
              aria-disabled={writing || undefined}
              onClick={() => {
                if (!writing) void trees.regenerate(tree.id, node.id);
              }}
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span>Regenerate</span>
            </button>
          )}
          {writable && (
            <button
              type="button"
              className="button button-ghost button-small"
              data-tool="edit"
              aria-label={editing ? "Done" : "Edit"}
              title={
                editing
                  ? "Save and close (Esc)"
                  : "Edit (or double-click the text)"
              }
              disabled={!editing && writing}
              // Taking the focus from the text would close and save it first,
              // and the press would then open it again.
              onMouseDown={(event) => editing && event.preventDefault()}
              onClick={() =>
                editing
                  ? void trees.saveEdit(node.id)
                  : trees.edit(tree.id, node.id)
              }
            >
              {editing ? (
                <Check size={16} aria-hidden="true" />
              ) : (
                <SquarePen size={16} aria-hidden="true" />
              )}
              <span>{editing ? "Done" : "Edit"}</span>
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            data-tool="copy"
            aria-label={copied === node.id ? "Copied" : "Copy"}
            title="Copy the text"
            disabled={node.text === "" && !run?.text}
            onClick={() =>
              void navigator.clipboard
                .writeText(run?.text || node.text)
                .then(() => setCopied(node.id))
            }
          >
            {copied === node.id ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Copy size={16} aria-hidden="true" />
            )}
          </button>
          {writable && (
            <button
              type="button"
              className="icon-button"
              aria-label="Delete"
              title={
                after > 0
                  ? `Delete this and ${nodeCount(after)} after it. You can undo it.`
                  : "Delete. You can undo it."
              }
              onClick={() => onDelete(node.id)}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
          <MenuButton
            label="Actions for this piece"
            items={() => itemsOf(node.id)}
          />
        </div>
      )}
    </div>
  );
}

/** Moves between the pieces that continue from the same place. */
function VersionSwitch({
  tree,
  node,
  onGo,
}: {
  tree: StoryTree;
  node: TreeNode;
  onGo: (node: string) => void;
}) {
  const siblings = branchesFrom(tree, node.parent);
  if (siblings.length < 2) return null;
  const at = siblings.findIndex(({ id }) => id === node.id);
  const what = node.parent === null ? "start" : "version";
  const step = (by: number) => {
    const next = siblings[at + by];
    return {
      type: "button" as const,
      className: "icon-button",
      title: next ? nodeName(next) : undefined,
      "aria-disabled": next === undefined || undefined,
      onClick: () => next && onGo(next.id),
    };
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: two buttons and their count, not a form's fieldset
    <div className="tree-switch" role="group" aria-label={`Other ${what}s`}>
      <button {...step(-1)} aria-label={`Previous ${what}`}>
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <span aria-live="polite">
        <span className="tree-switch-word">
          {node.parent === null ? "Start" : "Version"}{" "}
        </span>
        {at + 1} of {siblings.length}
      </span>
      <button {...step(1)} aria-label={`Next ${what}`}>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

// -------------------------------------------------------------------- piece

function Piece({
  tree,
  node,
  parent,
  run,
  writable,
  itemsOf,
  onGo,
}: {
  tree: StoryTree;
  node: TreeNode;
  parent: TreeNode | undefined;
  run: NodeRun | undefined;
  writable: boolean;
  itemsOf: (node: string) => readonly MenuItem[];
  onGo: (node: string) => void;
}) {
  const { trees } = useServices();
  const menu = useMenu();
  const editing = useStore(trees.edits).has(node.id);
  /** Where a double-click opened the text; its start otherwise. */
  const caret = useRef(0);
  const writing = run?.state === "writing";
  const text = run && run.state !== "failed" ? run.text : node.text;
  const after = branchesFrom(tree, node.id);
  const names = namesApart(after);
  return (
    <section
      className="tree-piece"
      aria-label={nodeName(node)}
      data-node={node.id}
      aria-busy={writing || undefined}
      onContextMenu={(event) => {
        // Words picked out keep the browser's menu, which copies them.
        if (window.getSelection()?.isCollapsed === false) return;
        menu
          .context(nodeName(node), () => itemsOf(node.id))
          .onContextMenu(event);
      }}
    >
      {menu.node}
      {parent && (
        <button
          type="button"
          className="button button-ghost button-small tree-from"
          title="Go to the piece before this one"
          onClick={() => onGo(parent.id)}
        >
          <CornerLeftUp size={16} aria-hidden="true" />
          <span className="visually-hidden">Follows </span>
          <span>{nodeName(parent)}</span>
        </button>
      )}
      {node.recovered && (
        <p className="story-tree-note">{whyRecovered(tree, node)}</p>
      )}
      <Asked tree={tree} node={node} writable={writable && !writing} />
      {editing ? (
        <PieceEditor node={node.id} caret={caret} />
      ) : (
        // biome-ignore lint/a11y/noStaticElementInteractions: a shortcut for the toolbar's Edit
        <div
          onDoubleClick={(event) => {
            if (!writable || writing) return;
            caret.current = caretAt(event.currentTarget, node.text);
            trees.edit(tree.id, node.id);
          }}
        >
          <TreeText text={text} />
        </div>
      )}
      {writing && text === "" && <p className="tree-waiting">Writing…</p>}
      <RunState tree={tree} node={node} run={run} writable={writable} />
      {keptCopiesOf(tree, node.id).map(({ copy, writing: kept }) => (
        <Choice
          key={copy}
          tree={tree}
          copy={copy}
          current={{ direction: node.direction, text: node.text }}
          other={{ direction: kept.direction, text: kept.text }}
          keepLabel="Keep the one above"
          otherLabel="Use this one"
          blocked={writing || editing}
        >
          <p>Another device edited this piece at the same time. It says:</p>
          {kept.direction !== node.direction && (
            <p className="tree-asked">{kept.direction}</p>
          )}
          <TreeText text={kept.text} />
        </Choice>
      ))}
      {after.length > 0 && !writing && (
        <nav className="tree-next" aria-label="What comes after this">
          {after.map((next, index) => (
            <button key={next.id} type="button" onClick={() => onGo(next.id)}>
              <span>{names[index]}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          ))}
        </nav>
      )}
    </section>
  );
}

/** Runs once, as the field opens. */
const caretToEnd = (field: HTMLTextAreaElement | null) =>
  field?.setSelectionRange(field.value.length, field.value.length);

/** What was asked for. Pressing it changes it, to ask again beside this one. */
function Asked({
  tree,
  node,
  writable,
}: {
  tree: StoryTree;
  node: TreeNode;
  writable: boolean;
}) {
  const { trees } = useServices();
  const changed = useStore(trees.again).get(node.id);
  if (node.direction === "") return null;
  if (!writable)
    return (
      <p className="tree-asked">
        <span className="visually-hidden">You asked: </span>
        {node.direction}
      </p>
    );
  if (!changed)
    return (
      <button
        type="button"
        className="tree-asked"
        title="Change what you asked for, and write another version"
        onClick={() => trees.startAgain(tree.id, node.id)}
      >
        <span className="visually-hidden">Change what you asked: </span>
        <span className="tree-asked-words">{node.direction}</span>
        <Pencil size={16} aria-hidden="true" />
      </button>
    );
  const ready = changed.direction.trim() !== "";
  const send = () => {
    if (ready) void trees.sendAgain(node.id);
  };
  return (
    <form
      className="tree-asking"
      aria-label="Change what you asked"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <textarea
        aria-label="What to ask for"
        rows={1}
        value={changed.direction}
        // biome-ignore lint/a11y/noAutofocus: the writer pressed the prompt to change it
        autoFocus
        ref={caretToEnd}
        // Left as it was, there is nothing to send or to keep open.
        onBlur={() => {
          if (changed.direction === changed.from) trees.cancelAgain(node.id);
        }}
        onChange={(event) => trees.changeAgain(node.id, event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            trees.cancelAgain(node.id);
          } else if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            send();
          }
        }}
      />
      <button
        type="button"
        className="icon-button"
        aria-label="Cancel"
        title="Leave it as it was (Esc)"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => trees.cancelAgain(node.id)}
      >
        <X size={16} aria-hidden="true" />
      </button>
      <button
        type="submit"
        className="button button-small"
        title="Write another version (Enter). This one is kept."
        disabled={!ready}
        onMouseDown={(event) => event.preventDefault()}
      >
        Write
      </button>
    </form>
  );
}

/**
 * Where in a piece's text the word is that a double-click selected. The page
 * shows the text without its marks, so it counts the same word instead.
 */
function caretAt(shown: Element, text: string): number {
  const picked = window.getSelection();
  const word = picked?.toString().trim();
  if (!picked?.rangeCount || !word) return 0;
  const before = document.createRange();
  before.setStart(shown, 0);
  const { startContainer, startOffset } = picked.getRangeAt(0);
  if (!shown.contains(startContainer)) return 0;
  before.setEnd(startContainer, startOffset);
  let at = text.indexOf(word);
  for (let n = before.toString().split(word).length - 1; n > 0 && at >= 0; n--)
    at = text.indexOf(word, at + word.length);
  return Math.max(at, 0);
}

/** The text itself, open for typing. Leaving it saves it. */
function PieceEditor({
  node,
  caret,
}: {
  node: string;
  caret: RefObject<number>;
}) {
  const opened = useRef(false);
  const { trees } = useServices();
  const edit = useStore(trees.edits).get(node);
  if (!edit) return null;
  const save = () => void trees.saveEdit(node);
  return (
    <div className="tree-editor">
      <textarea
        aria-label="Text"
        value={edit.text}
        // biome-ignore lint/a11y/noAutofocus: the writer asked to write here
        autoFocus
        onFocus={({ target }) => {
          // Only as it opens: coming back to the window keeps the caret.
          if (opened.current) return;
          opened.current = true;
          target.setSelectionRange(caret.current, caret.current);
          caret.current = 0;
        }}
        onChange={(event) =>
          trees.changeEdit(node, { text: event.target.value })
        }
        onBlur={(event: FocusEvent<HTMLTextAreaElement>) => {
          // The whole window losing the focus is not leaving the text.
          if (document.activeElement !== event.target) save();
        }}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.nativeEvent.isComposing) return;
          const enter =
            event.key === "Enter" && (event.ctrlKey || event.metaKey);
          if (!enter && event.key !== "Escape") return;
          event.preventDefault();
          // Leaving the text saves it, and this button stays as it closes.
          const done = event.currentTarget
            .closest(".story-tree")
            ?.querySelector<HTMLElement>('[data-tool="edit"]');
          if (done?.checkVisibility()) done.focus();
          else save();
        }}
      />
      {edit.problem && (
        <div className="story-tree-note story-tree-problem" role="alert">
          <p>{edit.problem}</p>
          <div className="actions">
            <button
              type="button"
              className="button button-small"
              onClick={save}
            >
              Save again
            </button>
            <button
              type="button"
              className="button button-small"
              onClick={() => trees.discardEdit(node)}
            >
              Discard this edit
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** What to do when a piece's writing ended badly. */
function RunState({
  tree,
  node,
  run,
  writable,
}: {
  tree: StoryTree;
  node: TreeNode;
  run: NodeRun | undefined;
  writable: boolean;
}) {
  const { trees } = useServices();
  if (run?.state === "writing") return null;
  const retry = writable && node.direction !== "" && (
    <button
      type="button"
      className="button button-small"
      onClick={() => void trees.regenerate(tree.id, node.id)}
    >
      <RefreshCw size={16} aria-hidden="true" />
      Try again
    </button>
  );
  if (run === undefined)
    return writable && node.text === "" ? (
      <div className="story-tree-note">
        <p>Nothing was written for this yet.</p>
        {retry}
      </div>
    ) : null;
  const unsaved = run.state === "unsaved";
  return (
    <div className="story-tree-note story-tree-problem" role="alert">
      <p>{run.problem}</p>
      <div className="actions">
        {unsaved ? (
          <button
            type="button"
            className="button button-small"
            onClick={() => void trees.saveRun(node.id)}
          >
            Save again
          </button>
        ) : (
          retry
        )}
        {(unsaved || node.text !== "") && (
          <button
            type="button"
            className="button button-small"
            onClick={() => trees.dismissRun(node.id)}
          >
            {unsaved ? "Discard this text" : "Keep what arrived"}
          </button>
        )}
      </div>
    </div>
  );
}

// -------------------------------------------------------------------- notes

/** What needs the writer about the tree, or about a piece that isn't open. */
function Notes({
  tree,
  node,
  onGo,
}: {
  tree: StoryTree;
  node: TreeNode | undefined;
  onGo: (node: string) => void;
}) {
  const { trees } = useServices();
  const [problem, setProblem] = useState<string | null>(null);
  const elsewhere = shownNodes(tree).filter(
    (each) =>
      each.id !== node?.id &&
      (each.recovered || keptCopiesOf(tree, each.id).length > 0),
  );
  const edits = useStore(trees.edits);
  const unsaved = shownNodes(tree).filter(
    ({ id }) => id !== node?.id && edits.get(id)?.problem,
  );
  if (
    !tree.removed &&
    tree.problems.length === 0 &&
    elsewhere.length === 0 &&
    unsaved.length === 0
  )
    return null;
  return (
    <div className="tree-notes">
      {tree.removed && (
        <div className="story-tree-note">
          <p>This story tree is in Trash. Everything in it is kept.</p>
          {!trees.readOnly && (
            <button
              type="button"
              className="button button-small"
              onClick={async () => setProblem(await trees.restore(tree.id))}
            >
              Restore
            </button>
          )}
          {problem && <p role="alert">{problem}</p>}
        </div>
      )}
      {tree.problems.map((each) => (
        <TreeCopy key={copyKey(each)} tree={tree} problem={each} />
      ))}
      {unsaved.length > 0 && (
        <div className="story-tree-note story-tree-problem" role="alert">
          {unsaved.map((each) => (
            <p key={each.id}>
              Your edit to “{nodeName(each)}” isn’t saved.{" "}
              <button
                type="button"
                className="text-action"
                aria-label={`Go to the unsaved edit of ${nodeName(each)}`}
                onClick={() => onGo(each.id)}
              >
                Go to it
              </button>
            </p>
          ))}
        </div>
      )}
      {elsewhere.length > 0 && (
        <div className="story-tree-note">
          {elsewhere.map((each) => (
            <p key={each.id}>
              {each.recovered
                ? `“${nodeName(each)}” was recovered. `
                : `Two devices edited “${nodeName(each)}”. `}
              <button
                type="button"
                className="text-action"
                aria-label={`Go to ${nodeName(each)}`}
                onClick={() => onGo(each.id)}
              >
                Go to it
              </button>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// -------------------------------------------------------------------- start

/** Beginnings to finish typing, for when the box is as blank as the page. */
const STARTERS = [
  { icon: Lightbulb, name: "Ten premises", text: "Ten story premises about " },
  {
    icon: BookOpen,
    name: "An opening scene",
    text: "The opening scene of a story where ",
  },
  { icon: UserRound, name: "A character", text: "A character who " },
  { icon: MapPin, name: "A place", text: "A place where " },
] as const;

function Starters({ tree, fieldId }: { tree: StoryTree; fieldId: string }) {
  const { trees } = useServices();
  const draft = useStore(trees.drafts).get(tree.id);
  // Never over the writer's own words, only over another of these.
  const typed =
    draft !== undefined &&
    draft.text !== "" &&
    !STARTERS.some(({ text }) => text === draft.text);
  return (
    <div className="tree-starters" data-typed={typed || undefined}>
      {STARTERS.map(({ icon: Icon, name, text }) => (
        <button
          key={name}
          type="button"
          className="button button-small"
          disabled={typed}
          onClick={() => {
            trees.setDraft(tree.id, { text, own: false });
            const field = document.getElementById(fieldId);
            field?.focus();
            requestAnimationFrame(() => {
              if (field instanceof HTMLTextAreaElement)
                field.setSelectionRange(text.length, text.length);
            });
          }}
        >
          <Icon size={16} aria-hidden="true" />
          {name}
        </button>
      ))}
    </div>
  );
}

// -------------------------------------------------------------------- toast

/** What just happened, right above the box, until the writer does more. */
function Toast({
  tree,
  writable,
  onUndo,
}: {
  tree: StoryTree;
  writable: boolean;
  onUndo: () => void;
}) {
  const { trees } = useServices();
  const notice = useStore(trees.notices).get(tree.id);
  if (!notice) return null;
  return (
    <div
      className="toast tree-toast"
      data-kind={notice.kind}
      role={notice.kind === "error" ? "alert" : "status"}
    >
      <p>{notice.text}</p>
      {notice.undo && writable && (
        <button
          type="button"
          className="button button-small button-ghost"
          onClick={onUndo}
        >
          Undo
        </button>
      )}
      {notice.settings && (
        <Link
          to="/settings"
          search={{ section: "writing" }}
          className="button button-small"
        >
          Open Settings
        </Link>
      )}
      <button
        type="button"
        className="icon-button"
        aria-label="Dismiss"
        title="Dismiss"
        onClick={() => trees.dismissNotice(tree.id)}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
