/**
 * A story tree's page (DESIGN.md, Story trees): an outline of the tree, and
 * the one page that is open, ending with the list of what could happen next. What they do is `story-trees.ts`; where they sit is the
 * Arrangement block of `story-tree.css`.
 */

import { Link } from "@tanstack/react-router";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerLeftUp,
  Ellipsis,
  Feather,
  FileSearch,
  ListTree,
  Pencil,
  RefreshCw,
  SendHorizontal,
  Square,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  branchSizes,
  isIdea,
  keptCopiesOf,
  nodeCount,
  nodeName,
  pathTo,
  shownNodes,
  treeName,
  versionsOf,
} from "~/trees/path";
import type { StoryTree, TreeNode } from "~/trees/records";
import { useServices, useStore } from "./hooks";
import { caretToEnd, IdeaField, StoryTreeNext } from "./story-tree-next";
import {
  Choice,
  copyKey,
  TreeCopy,
  TreeText,
  whyRecovered,
} from "./story-tree-notes";
import { StoryTreeOutline } from "./story-tree-outline";
import { StoryTreeSent } from "./story-tree-sent";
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
  const addId = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  /** In a narrow pane the outline and the page take turns. */
  const [view, setView] = useState<"piece" | "outline">("piece");
  const [sent, setSent] = useState(false);
  const writable = !trees.readOnly && !tree.removed;
  const outlined = tree.nodes.length > 0;

  const run = node && runs.get(node.id);
  // Nothing follows an idea until its page is written.
  const unwritten = node !== undefined && isIdea(node) && !run?.text;
  // The open page, or else one above it that is being tried again.
  const writing =
    path.filter(({ id }) => runs.get(id)?.state === "writing").at(-1)?.id ??
    null;

  // Suggestions belong to this visit to this page. Going to another page
  // drops them (`go` in `story-trees.ts`), and so does leaving the tree.
  useEffect(() => () => trees.dropSuggestions(tree.id), [trees, tree.id]);

  // Another page opens at its own start.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the place is what changed
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [place]);

  /** Where the focus goes once what held it is gone. */
  const [landing, setLanding] = useState<"outline" | "next" | null>(null);
  useEffect(() => {
    if (!landing) return;
    setLanding(null);
    if (landing === "next") {
      sheet.current
        ?.querySelector<HTMLElement>(".tree-next")
        ?.focus({ preventScroll: true });
      return;
    }
    const row = sheet.current?.querySelector<HTMLElement>(CURRENT_ROW);
    row?.focus({ preventScroll: true });
    // In a narrow pane the outline may be the view that is hidden. A field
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
    // The field is there now, but in a narrow pane only once the view turns.
    requestAnimationFrame(() => document.getElementById(addId)?.focus());
  };
  const remove = async (id: string, from: "outline" | "next" = "outline") => {
    if (await trees.prune(tree.id, id)) setLanding(from);
  };
  const undo = async () => {
    await trees.undo(tree.id);
    setLanding("outline");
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
      >
        {outlined ? (
          <StoryTreeOutline
            tree={tree}
            place={place}
            path={path}
            writable={writable}
            onGo={go}
            onStart={begin}
            onDelete={(id) => void remove(id)}
            onUndo={() => void undo()}
            onSettled={() => setLanding("outline")}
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
              onSent={() => setSent(true)}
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
                onGo={go}
              />
            ) : (
              writable && (
                <header className="tree-start">
                  <h2>{outlined ? "Start again" : "How does it start?"}</h2>
                  <p>
                    Write down an idea, or as many as you have. Each one can
                    become a page, and every page ends with its own list of what
                    could happen next.
                  </p>
                </header>
              )
            )}
            {!writing && !unwritten && (
              <StoryTreeNext
                // What is typed or offered here belongs to this page.
                key={`after ${node?.id}`}
                tree={tree}
                node={node}
                fieldId={addId}
                writable={writable}
                onGo={go}
                onDelete={(id) => void remove(id, "next")}
              />
            )}
          </div>
          <Toast tree={tree} writable={writable} onUndo={() => void undo()} />
        </div>
      </article>
      <WritingStatus writing={writing} />
      {sent && node && (
        <StoryTreeSent tree={tree} node={node} onClose={() => setSent(false)} />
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
  onSent,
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
  onSent: () => void;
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
  const tool = (
    name: string,
    icon: ReactNode,
    onPress: () => void,
    more: {
      readonly title?: string;
      readonly off?: boolean;
      readonly keepFocus?: boolean;
      /** In the narrowest panes it is in the More menu instead. */
      readonly spare?: boolean;
    } = {},
  ) => (
    <button
      type="button"
      className="tree-tool"
      aria-label={name}
      data-spare={more.spare}
      title={more.title ?? name}
      disabled={more.off}
      // Taking the focus from the text would close and save it first, and the
      // press would then open it again.
      onMouseDown={
        more.keepFocus ? (event) => event.preventDefault() : undefined
      }
      onClick={onPress}
    >
      {icon}
      <span>{name}</span>
    </button>
  );
  const size = { size: 15, "aria-hidden": true } as const;
  const copy = () =>
    void navigator.clipboard
      .writeText(run?.text || node?.text || "")
      .then(() => setCopied(node?.id ?? null));
  const nothing = !node?.text && !run?.text;
  const deletes =
    after > 0
      ? `Delete this and ${nodeCount(after)} after it. You can undo it.`
      : "Delete. You can undo it.";
  return (
    <div className="tree-toolbar" role="toolbar" aria-label="This page">
      <button
        type="button"
        className="tree-tool tree-outline-toggle"
        aria-label="Pages"
        aria-pressed={outline}
        title="Show every page in this story tree"
        onClick={onOutline}
      >
        <ListTree {...size} />
        <span>Pages</span>
      </button>
      {/* Where the outline, which has its own, is out of sight. */}
      {writable && undo && !outline && (
        <button
          type="button"
          className="tree-tool tree-toolbar-undo"
          aria-label={undo}
          title={undo}
          onClick={onUndo}
        >
          <Undo2 {...size} />
        </button>
      )}
      {node && (
        <div className="tree-piece-tools">
          <VersionSwitch tree={tree} node={node} onGo={onGo} />
          <span className="tree-toolbar-gap" />
          {writing &&
            writable &&
            tool(
              "Stop",
              <Square size={13} fill="currentColor" aria-hidden="true" />,
              () => void trees.stop(node.id),
              { title: "Stop writing (Esc)" },
            )}
          {writable &&
            !writing &&
            node.direction !== "" &&
            node.text !== "" &&
            tool(
              "Regenerate",
              <RefreshCw {...size} />,
              () => void trees.regenerate(tree.id, node.id),
              {
                title:
                  "Regenerate: write another version of this now. This one is kept.",
              },
            )}
          {writable &&
            (editing
              ? tool(
                  "Done",
                  <Check {...size} />,
                  () => void trees.saveEdit(node.id),
                  { title: "Save and close (Esc)", keepFocus: true },
                )
              : tool(
                  "Edit",
                  <Pencil {...size} />,
                  () => trees.edit(tree.id, node.id),
                  { off: writing, title: "Edit (or double-click the text)" },
                ))}
          {tool(
            copied === node.id ? "Copied" : "Copy",
            copied === node.id ? <Check {...size} /> : <Copy {...size} />,
            copy,
            { off: nothing, title: "Copy the text", spare: true },
          )}
          {writable &&
            tool("Delete", <Trash2 {...size} />, () => onDelete(node.id), {
              title: deletes,
              spare: true,
            })}
          <More
            items={[
              {
                name: copied === node.id ? "Copied" : "Copy the text",
                icon: <Copy {...size} />,
                onPress: copy,
                spare: true,
                off: nothing,
              },
              {
                name: "What was sent",
                icon: <FileSearch {...size} />,
                onPress: onSent,
              },
              ...(writable
                ? [
                    {
                      name: "Delete",
                      icon: <Trash2 {...size} />,
                      title: deletes,
                      onPress: () => onDelete(node.id),
                      spare: true,
                    },
                  ]
                : []),
            ]}
          />
        </div>
      )}
    </div>
  );
}

interface MenuItem {
  readonly name: string;
  readonly icon: ReactNode;
  readonly title?: string;
  readonly onPress: () => void;
  /** It has a tool of its own, except where the pane is too narrow for it. */
  readonly spare?: boolean;
  readonly off?: boolean;
}

/** What is seldom wanted, a press away. */
function More({ items }: { items: readonly MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  /** Moves the focus by `step` among the items that are shown. */
  const move = (step: number) => {
    const shown = [
      ...(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? []),
    ].filter(
      (item) => !item.disabled && getComputedStyle(item).display !== "none",
    );
    const at = shown.indexOf(document.activeElement as HTMLButtonElement);
    shown.at((at + step) % shown.length)?.focus();
  };
  // A menu takes the focus as it opens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as it opens
  useEffect(() => {
    if (open) move(1);
  }, [open]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only sees the menu's own focus and keys
    <div
      className="tree-more"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === "Escape") {
          setOpen(false);
          opener.current?.focus();
        } else if (event.key === "ArrowDown") move(1);
        else if (event.key === "ArrowUp") move(-1);
        else return;
        event.preventDefault();
      }}
    >
      <button
        ref={opener}
        type="button"
        className="tree-icon"
        aria-label="More"
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Ellipsis size={17} aria-hidden="true" />
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="More">
          {items.map(({ name, icon, title, onPress, spare, off }) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              className="tree-tool"
              data-spare={spare}
              title={title}
              disabled={off}
              onClick={() => {
                setOpen(false);
                // A dialog gives the focus back to what had it.
                opener.current?.focus();
                onPress();
              }}
            >
              {icon}
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Moves between the pages written for the same idea. */
function VersionSwitch({
  tree,
  node,
  onGo,
}: {
  tree: StoryTree;
  node: TreeNode;
  onGo: (node: string) => void;
}) {
  const siblings = versionsOf(tree, node);
  if (siblings.length < 2) return null;
  const at = siblings.findIndex(({ id }) => id === node.id);
  const step = (by: number) => {
    const next = siblings[at + by];
    return {
      type: "button" as const,
      className: "tree-icon",
      "aria-disabled": next === undefined || undefined,
      onClick: () => next && onGo(next.id),
    };
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: two buttons and their count, not a form's fieldset
    <div className="tree-switch" role="group" aria-label="Other versions">
      <button {...step(-1)} aria-label="Previous version">
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <span aria-live="polite">
        <span className="tree-switch-word">Version </span>
        {at + 1} of {siblings.length}
      </span>
      <button {...step(1)} aria-label="Next version">
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

// -------------------------------------------------------------------- page

function Piece({
  tree,
  node,
  parent,
  run,
  writable,
  onGo,
}: {
  tree: StoryTree;
  node: TreeNode;
  parent: TreeNode | undefined;
  run: NodeRun | undefined;
  writable: boolean;
  onGo: (node: string) => void;
}) {
  const { trees } = useServices();
  const editing = useStore(trees.edits).has(node.id);
  /** Where a double-click opened the text; its start otherwise. */
  const caret = useRef(0);
  const writing = run?.state === "writing";
  const text = run && run.state !== "failed" ? run.text : node.text;
  const idea = isIdea(node) && !writing;
  /** The idea is open to be changed; otherwise an edit is of the text. */
  const [changing, setChanging] = useState(false);
  return (
    <section
      className="tree-piece"
      aria-label={nodeName(node)}
      data-node={node.id}
      aria-busy={writing || undefined}
    >
      {parent && (
        <button
          type="button"
          className="tree-from"
          title="Go to the page before this one"
          onClick={() => onGo(parent.id)}
        >
          <CornerLeftUp size={14} aria-hidden="true" />
          <span className="visually-hidden">Follows </span>
          <span>{nodeName(parent)}</span>
        </button>
      )}
      {node.recovered && (
        <p className="story-tree-note">{whyRecovered(tree, node)}</p>
      )}
      {idea && writable ? (
        changing ? (
          <div className="tree-asking">
            <IdeaField
              tree={tree}
              node={node}
              onClose={() => setChanging(false)}
            />
          </div>
        ) : (
          <button
            type="button"
            className="tree-asked"
            title="Change this idea"
            onClick={() => setChanging(true)}
          >
            <span className="visually-hidden">Change this idea: </span>
            <span className="tree-asked-words">{node.direction}</span>
            <Pencil size={13} aria-hidden="true" />
          </button>
        )
      ) : (
        <Asked tree={tree} node={node} writable={writable && !writing} />
      )}
      {editing && !changing ? (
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
      {idea && !writable && <p className="tree-waiting">Not written yet.</p>}
      {idea && writable && (!editing || changing) && (
        <div className="tree-unwritten">
          {!run && (
            <button
              type="button"
              className="button button-primary"
              title="Let the model write this page"
              onClick={() => void trees.regenerate(tree.id, node.id)}
            >
              <Feather size={15} aria-hidden="true" />
              Write
            </button>
          )}
          <button
            type="button"
            className="tree-blank"
            onClick={() => trees.edit(tree.id, node.id)}
          >
            Or type this page yourself…
          </button>
        </div>
      )}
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
          <p>Another device edited this page at the same time. It says:</p>
          {kept.direction !== node.direction && (
            <p className="tree-asked">{kept.direction}</p>
          )}
          <TreeText text={kept.text} />
        </Choice>
      ))}
    </section>
  );
}

/** The idea a page was written for. Changing it writes a page of its own. */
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
        <span className="visually-hidden">The idea: </span>
        {node.direction}
      </p>
    );
  if (!changed)
    return (
      <button
        type="button"
        className="tree-asked"
        title="Change this and write it as another page. This one is kept."
        onClick={() => trees.startAgain(tree.id, node.id)}
      >
        <span className="visually-hidden">Change the idea and write it: </span>
        <span className="tree-asked-words">{node.direction}</span>
        <Pencil size={13} aria-hidden="true" />
      </button>
    );
  const ready = changed.direction.trim() !== "";
  const send = () => {
    if (ready) void trees.sendAgain(node.id);
  };
  return (
    <form
      className="tree-asking"
      aria-label="Change the idea and write it"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <textarea
        aria-label="The changed idea"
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
        className="tree-icon"
        aria-label="Cancel"
        title="Leave it as it was (Esc)"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => trees.cancelAgain(node.id)}
      >
        <X size={16} aria-hidden="true" />
      </button>
      <button
        type="submit"
        className="button"
        title="Write it as another page (Enter). This one is kept."
        disabled={!ready}
        onMouseDown={(event) => event.preventDefault()}
      >
        Write
        <SendHorizontal size={14} aria-hidden="true" />
      </button>
    </form>
  );
}

/**
 * Where in a page's text the word is that a double-click selected. The page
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
          save();
        }}
      />
      {edit.problem && (
        <div className="story-tree-note story-tree-problem" role="alert">
          <p>{edit.problem}</p>
          <div className="tree-buttons">
            <button type="button" className="button" onClick={save}>
              Save again
            </button>
            <button
              type="button"
              className="button"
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

/** What to do when a page's writing ended badly. */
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
      className="button"
      onClick={() => void trees.regenerate(tree.id, node.id)}
    >
      <RefreshCw size={14} aria-hidden="true" />
      Try again
    </button>
  );
  if (run === undefined) return null;
  const unsaved = run.state === "unsaved";
  return (
    <div className="story-tree-note story-tree-problem" role="alert">
      <p>{run.problem}</p>
      <div className="tree-buttons">
        {unsaved ? (
          <button
            type="button"
            className="button"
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
            className="button"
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

/** What needs the writer about the tree, or about a page that isn't open. */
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
          <p>This story tree was removed. Everything in it is kept.</p>
          {!trees.readOnly && (
            <button
              type="button"
              className="button"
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
                className="tree-link"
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
                className="tree-link"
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

// -------------------------------------------------------------------- toast

/** What just happened, over the foot of the page, until the writer does more. */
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
      className="tree-toast"
      data-kind={notice.kind}
      role={notice.kind === "error" ? "alert" : "status"}
    >
      <p>{notice.text}</p>
      {notice.undo && writable && (
        <button type="button" className="button" onClick={onUndo}>
          <Undo2 size={14} aria-hidden="true" />
          Undo
        </button>
      )}
      {notice.settings && (
        <Link
          to="/settings"
          search={{ section: notice.settings }}
          className="button"
        >
          Open Settings
        </Link>
      )}
      <button
        type="button"
        className="tree-icon"
        aria-label="Dismiss"
        title="Dismiss"
        onClick={() => trees.dismissNotice(tree.id)}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
