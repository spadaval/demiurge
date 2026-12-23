/**
 * A story tree's page (DESIGN.md, Story trees): the path to where the writer
 * is, read as one text, and the box for what comes next. The parts are here;
 * where they sit is `story-tree-layout.tsx`, and what they do is
 * `story-trees.ts`.
 */

import { Link } from "@tanstack/react-router";
import {
  ChevronLeft,
  ChevronRight,
  FileSearch,
  Pencil,
  Scissors,
  Sprout,
} from "lucide-react";
import {
  type ReactNode,
  useDeferredValue,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { parseGeneratedText } from "~/content/generated-text";
import { draftOf } from "~/generate/draft";
import { labelOf } from "~/generate/profile";
import { ARIA_SHORTCUTS, shortcutLabel } from "~/generate/shortcuts";
import { SentPart } from "~/generate/slip-parts";
import {
  branchesFrom,
  branchSizes,
  keptCopiesOf,
  namesApart,
  newestIn,
  nodeName,
  pathTo,
  shownNodes,
  treeName,
} from "~/trees/path";
import type { StoryTree, TreeNode, TreeProblem } from "~/trees/records";
import {
  DEFAULT_TREE_PROMPT,
  type StoredTreeRequest,
  type TreeRequest,
} from "~/trees/request";
import type { NodeWriting, RecordWriting } from "~/trees/store";
import { ComposerBox } from "./composer";
import { useServices, useStore } from "./hooks";
import {
  keys,
  MenuButton,
  type MenuItem,
  menuItems,
  SEPARATOR,
  useMenu,
} from "./menu";
import { FormattedInlines } from "./passages";
import { StoryTreeLayout, type StoryTreeView } from "./story-tree-layout";
import { pruneLabel, StoryTreeMap } from "./story-tree-map";
import { EMPTY_DRAFT, type NodeRun, nodeNames } from "./story-trees";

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
  return <TreeSheet tree={tree} />;
}

/** Brings the start of a node's writing to the top of the text. */
function bring(sheet: HTMLElement | null, id: string) {
  const node = sheet?.querySelector(`[data-node="${CSS.escape(id)}"]`);
  const page = node?.closest("[data-scroller]");
  // Only the text's own scroller: `scrollIntoView` would also scroll the
  // workspace around it, which hides its overflow and can't scroll back.
  if (node && page)
    page.scrollTop +=
      node.getBoundingClientRect().top - page.getBoundingClientRect().top;
}

function TreeSheet({ tree }: { tree: StoryTree }) {
  const { trees } = useServices();
  // Where the writer is follows the places they choose.
  useStore(trees.places);
  const runs = useStore(trees.runs);
  const place = trees.placeIn(tree);
  const path = useMemo(() => pathTo(tree, place), [tree, place]);
  const composerId = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<StoryTreeView>("text");
  const writable = !trees.readOnly && !tree.removed;
  const sizes = useMemo(() => branchSizes(tree), [tree]);

  // The lowest one: a node above can be tried again while others follow it.
  const writing =
    path.filter(({ id }) => runs.get(id)?.state === "writing").at(-1)?.id ??
    null;
  // Bring the start of new writing into view, once: the text then grows
  // below it and the page stays where the writer is reading.
  useEffect(() => {
    if (writing !== null) bring(sheet.current, writing);
  }, [writing]);
  /** The node chosen in the map, which the text beside it then shows. */
  const chosen = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (place !== null && chosen.current === place) bring(sheet.current, place);
    chosen.current = null;
  }, [place]);

  /**
   * Where the focus goes once what held it is gone: the current box when the
   * writer is in the map, or else the end of the text.
   */
  const [landing, setLanding] = useState<"map" | "text" | null>(null);
  useEffect(() => {
    if (landing === null) return;
    setLanding(null);
    const find = (selector: string) =>
      sheet.current?.querySelector<HTMLElement>(selector);
    const land =
      (landing === "map" && find('[role="treeitem"][tabindex="0"]')) ||
      find(".tree-node[data-last]") ||
      find("[data-undo]");
    land?.focus({ preventScroll: true });
  }, [landing]);
  const prune = async (node: string, from: "map" | "text") => {
    if (await trees.prune(tree.id, node)) setLanding(from);
  };
  const regenerate = (node: string) => {
    // The form is in the text, which has to show before it can be focused.
    flushSync(() => {
      setView("text");
      trees.startAgain(tree.id, node);
    });
    const field = sheet.current?.querySelector<HTMLTextAreaElement>(
      `[data-again="${CSS.escape(node)}"]`,
    );
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  };

  const branchFrom = (node: string | null) => {
    trees.go(tree.id, node);
    document.getElementById(composerId)?.focus();
  };
  const onward = branchesFrom(tree, place).filter(({ id }) => id !== place);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape stops the writing from any control on the page, as it does in a document
    <div
      ref={sheet}
      className="story-tree-sheet"
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          writing === null
        )
          return;
        event.preventDefault();
        void trees.stop(writing);
      }}
    >
      <StoryTreeLayout
        label={treeName(tree)}
        view={view}
        onView={setView}
        head={<TreeHead tree={tree} path={path} />}
        path={
          <>
            {path.map((node, depth) => (
              <PathNode
                // By depth, so moving to another branch keeps the switch the
                // writer pressed, and its focus.
                // biome-ignore lint/suspicious/noArrayIndexKey: position on the path is the identity
                key={depth}
                tree={tree}
                node={node}
                last={depth === path.length - 1}
                size={sizes.get(node.id) ?? 1}
                writable={writable}
                onBranch={branchFrom}
                onRegenerate={regenerate}
                onRegenerated={() => setLanding("text")}
                onPrune={(id) => void prune(id, "text")}
              />
            ))}
            <WritingStatus writing={writing} />
          </>
        }
        onward={
          onward.length > 0 ? (
            <Onward
              tree={tree}
              nodes={onward}
              label={place === null ? "Beginnings" : "Goes on to"}
            />
          ) : null
        }
        composer={
          writable ? (
            <Composer
              tree={tree}
              place={place}
              path={path}
              fieldId={composerId}
            />
          ) : null
        }
        map={
          tree.nodes.length > 0 ? (
            <StoryTreeMap
              tree={tree}
              place={place}
              path={path}
              writable={writable}
              onGo={(node) => {
                if (node === place) return;
                chosen.current = node;
                trees.go(tree.id, node);
              }}
              onOpen={() => {
                flushSync(() => setView("text"));
                const last = sheet.current?.querySelector<HTMLElement>(
                  ".tree-node[data-last]",
                );
                last?.focus({ preventScroll: true });
                if (last?.dataset.node) bring(sheet.current, last.dataset.node);
              }}
              onRegenerate={regenerate}
              onPrune={(node) => void prune(node, "map")}
              onSettled={() => setLanding("map")}
            />
          ) : null
        }
        notice={
          <TreeNoticeBar
            tree={tree}
            writable={writable}
            onUndone={() => setLanding(view)}
          />
        }
      />
    </div>
  );
}

/** Tells a screen reader when writing starts and ends, not each word. */
function WritingStatus({ writing }: { writing: string | null }) {
  const wrote = useRef(false);
  if (writing !== null) wrote.current = true;
  return (
    <output className="visually-hidden">
      {writing !== null
        ? "Writing."
        : wrote.current
          ? "The writing has stopped."
          : ""}
    </output>
  );
}

// ------------------------------------------------------------------- head

function TreeHead({
  tree,
  path,
}: {
  tree: StoryTree;
  path: readonly TreeNode[];
}) {
  const { trees } = useServices();
  const [problem, setProblem] = useState<string | null>(null);
  const here = new Set(path.map(({ id }) => id));
  const shown = new Map(shownNodes(tree).map((node) => [node.id, node]));
  // What needs the writer on another branch, where they wouldn't see it.
  const elsewhere = [...shown.values()].filter(
    (node) =>
      !here.has(node.id) &&
      (node.recovered || keptCopiesOf(tree, node.id).length > 0),
  );
  return (
    <>
      {/* Until it has a title, its name is only the first direction, which
          the page already opens with. */}
      <h1 className={tree.title ? "page-title" : "visually-hidden"}>
        {treeName(tree)}
      </h1>
      {tree.removed && (
        <div className="story-tree-note">
          <p>This story tree is in Trash.</p>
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
      {elsewhere.length > 0 && (
        <div className="story-tree-note">
          {elsewhere.map((node) => (
            <p key={node.id}>
              {node.recovered
                ? `“${nodeName(node)}” is a recovered branch. `
                : `Two devices edited “${nodeName(node)}”. `}
              <button
                type="button"
                className="text-action"
                aria-label={`Go to ${nodeName(node)}`}
                onClick={() => trees.go(tree.id, node.id)}
              >
                Go to it
              </button>
            </p>
          ))}
        </div>
      )}
    </>
  );
}

const copyKey = (problem: TreeProblem) =>
  problem.kind === "edited_twice" ? problem.copy : JSON.stringify(problem);

/** A losing edit that belongs to the tree itself, or to a node that's gone. */
function TreeCopy({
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
            : "a node no longer here"}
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
        Another device deleted this node while it was being edited here. The
        edit is kept:
      </p>
      <Writing direction={direction} text={text} />
    </Choice>
  );
}

/** Two devices' writing for one record: the writer keeps either. */
function Choice({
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
        <div className="tree-buttons">
          {current && (
            <button
              type="button"
              className="button"
              disabled={blocked}
              onClick={() => void settle(current)}
            >
              {keepLabel}
            </button>
          )}
          <button
            type="button"
            className="button"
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

// ------------------------------------------------------------------- path

const HEADING = /^#{1,6}\s+/;
const LIST_ITEM = /^(?:[-*•]|\d+[.)])\s/;

/**
 * A node's text, set as reading: a paragraph per line, with emphasis read
 * the way generated prose is and the headings and lists a set of rules or
 * premises comes with.
 */
function TreeText({ text }: { text: string }) {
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

function Writing({ direction, text }: NodeWriting) {
  return (
    <>
      {direction && (
        <p className="tree-direction">
          <span className="visually-hidden">You asked: </span>
          {direction}
        </p>
      )}
      <TreeText text={text} />
    </>
  );
}

function PathNode({
  tree,
  node,
  last,
  size,
  writable,
  onBranch,
  onRegenerate,
  onRegenerated,
  onPrune,
}: {
  tree: StoryTree;
  node: TreeNode;
  last: boolean;
  /** How many nodes pruning it hides. */
  size: number;
  writable: boolean;
  onBranch: (node: string | null) => void;
  onRegenerate: (node: string) => void;
  /** The new branch is under way and the form is gone. */
  onRegenerated: () => void;
  onPrune: (node: string) => void;
}) {
  const { trees } = useServices();
  const run = useStore(trees.runs).get(node.id);
  const edit = useStore(trees.edits).get(node.id);
  const asking = useStore(trees.again).has(node.id);
  // Named by node: the same component shows another one after a switch.
  const [requestOf, setRequestOf] = useState<string | null>(null);
  const showRequest = requestOf === node.id;
  const name = nodeName(node);
  const writing = run?.state === "writing";
  const menu = useMenu();
  const items = (): MenuItem[] =>
    edit || writing
      ? []
      : menuItems(
          writable && {
            label: "Edit",
            icon: Pencil,
            run: () => trees.edit(tree.id, node.id),
          },
          {
            label: showRequest ? "Hide request" : "Show request",
            icon: FileSearch,
            run: () => setRequestOf(showRequest ? null : node.id),
          },
          SEPARATOR,
          writable &&
            node.parent === null && {
              label: "New beginning",
              icon: Sprout,
              run: () => onBranch(null),
            },
          SEPARATOR,
          writable && {
            label: pruneLabel(size),
            icon: Scissors,
            danger: true,
            run: () => onPrune(node.id),
          },
        );
  return (
    <section
      className="tree-node"
      aria-label={name}
      data-node={node.id}
      data-last={last ? "" : undefined}
      aria-busy={writing || undefined}
      // Takes the focus when the writer opens it from the map.
      tabIndex={-1}
      // Words selected here are for copying, which is the browser's menu.
      {...menu.context(`Actions for ${name}`, () =>
        window.getSelection()?.isCollapsed === false ? [] : items(),
      )}
    >
      <BranchSwitch tree={tree} node={node} />
      {node.recovered && (
        <p className="story-tree-note">{whyRecovered(tree, node)}</p>
      )}
      {edit ? (
        <NodeEditor node={node.id} />
      ) : (
        <Writing
          direction={node.direction}
          text={run && run.state !== "failed" ? run.text : node.text}
        />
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
          blocked={writing || edit !== undefined}
        >
          <p>Another device edited this node at the same time. It says:</p>
          <Writing direction={kept.direction} text={kept.text} />
        </Choice>
      ))}
      {!edit && !writing && (
        <div className="tree-node-actions">
          {writable && !last && (
            <button
              type="button"
              className="button button-ghost button-small tree-quiet"
              aria-label={`Branch from here: ${name}`}
              title="Go on from here another way"
              onClick={() => onBranch(node.id)}
            >
              Branch
            </button>
          )}
          {writable && node.text !== "" && (
            <button
              type="button"
              className="button button-ghost button-small tree-quiet"
              aria-label={`Regenerate ${name}`}
              title="Write another beside this one"
              onClick={() => onRegenerate(node.id)}
            >
              Regenerate
            </button>
          )}
          <span className="tree-quiet">
            <MenuButton label={`Actions for ${name}`} items={items} />
          </span>
        </div>
      )}
      {asking && writable && (
        <AgainForm node={node.id} onDone={onRegenerated} />
      )}
      {showRequest && (
        <SentRequest key={node.id} tree={tree} node={node} run={run} />
      )}
      {menu.node}
    </section>
  );
}

/** Regenerates a node, with its direction ready to be changed first. */
function AgainForm({ node, onDone }: { node: string; onDone: () => void }) {
  const { trees } = useServices();
  const asked = useStore(trees.again).get(node);
  if (!asked) return null;
  const ready = asked.direction.trim() !== "";
  const send = async () => {
    if (!ready) return;
    await trees.sendAgain(node);
    if (!trees.again.get().has(node)) onDone();
  };
  const cancel = () => {
    trees.cancelAgain(node);
    onDone();
  };
  return (
    <form
      className="tree-again"
      aria-label="Regenerate"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          void send();
        }
      }}
    >
      <label className="field">
        Ask again for
        <textarea
          data-again={node}
          value={asked.direction}
          onChange={(event) => trees.changeAgain(node, event.target.value)}
        />
        <span className="field-hint">
          The new text is a branch beside this one, which stays.
        </span>
      </label>
      <div className="tree-buttons">
        <button
          type="submit"
          className="button"
          disabled={!ready}
          aria-keyshortcuts={ARIA_SHORTCUTS.generate}
          title={shortcutLabel("generate")}
        >
          Write another
        </button>
        <button type="button" className="button button-ghost" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function whyRecovered(tree: StoryTree, node: TreeNode): string {
  return tree.problems.some(
    (problem) => problem.kind === "cycle" && problem.nodes.includes(node.id),
  )
    ? "Recovered branch. Its nodes each said they continued from another of them, in a circle, so it starts at the oldest one. Nothing is lost."
    : "Recovered branch. The part it continued from hasn’t reached this device, so it starts here. It goes back to its place if that part arrives.";
}

/** Moves between the nodes that continue from the same place. */
function BranchSwitch({ tree, node }: { tree: StoryTree; node: TreeNode }) {
  const { trees } = useServices();
  const siblings = branchesFrom(tree, node.parent);
  if (siblings.length < 2) return null;
  const at = siblings.findIndex(({ id }) => id === node.id);
  const what = node.parent === null ? "Beginning" : "Branch";
  const step = (by: number) => {
    const next = siblings[at + by];
    return {
      "aria-disabled": next === undefined || undefined,
      onClick: () => {
        if (next) trees.go(tree.id, newestIn(tree, next.id));
      },
    };
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: two buttons and their count, not a form's fieldset
    <div
      className="tree-switch"
      role="group"
      aria-label={node.parent === null ? "Beginnings" : "Branches"}
    >
      <button
        type="button"
        className="icon-button"
        aria-label={`Previous ${what.toLowerCase()}`}
        {...step(-1)}
      >
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <span aria-live="polite">
        {what} {at + 1} of {siblings.length}
      </span>
      <button
        type="button"
        className="icon-button"
        aria-label={`Next ${what.toLowerCase()}`}
        {...step(1)}
      >
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Stop while a node is written, and what to do when it ended badly. */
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
  const retry = (
    <button
      type="button"
      className="button"
      onClick={() => void trees.retry(tree.id, node.id)}
    >
      Try again
    </button>
  );
  if (run === undefined) {
    return writable && node.text === "" && node.direction !== "" ? (
      <div className="story-tree-note">
        <p>Nothing was written for this yet.</p>
        {retry}
      </div>
    ) : null;
  }
  if (run.state === "writing") {
    return (
      <div className="tree-node-actions">
        <span className="tree-writing">Writing…</span>
        <button
          type="button"
          className="button button-small"
          aria-keyshortcuts={ARIA_SHORTCUTS.stop}
          title={shortcutLabel("stop")}
          onClick={() => void trees.stop(node.id)}
        >
          Stop
        </button>
      </div>
    );
  }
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
          writable && retry
        )}
        {(unsaved || node.text !== "") && (
          <button
            type="button"
            className="button button-ghost"
            onClick={() => trees.dismissRun(node.id)}
          >
            {unsaved ? "Discard this text" : "Keep it as it is"}
          </button>
        )}
      </div>
      {!unsaved && node.text !== "" && (
        <p>Trying again writes a new branch beside this one.</p>
      )}
    </div>
  );
}

function NodeEditor({ node }: { node: string }) {
  const { trees } = useServices();
  const edit = useStore(trees.edits).get(node);
  const id = useId();
  if (!edit) return null;
  const field = (name: "direction" | "text", label: string, focus = false) => (
    <div className="field">
      <label htmlFor={`${id}-${name}`}>{label}</label>
      <textarea
        id={`${id}-${name}`}
        className={name === "text" ? "tree-field-text" : undefined}
        value={edit[name]}
        // biome-ignore lint/a11y/noAutofocus: the writer pressed Edit to write here
        autoFocus={focus}
        onChange={(event) =>
          trees.changeEdit(node, { [name]: event.target.value })
        }
      />
    </div>
  );
  return (
    <form
      className="tree-form"
      onSubmit={(event) => {
        event.preventDefault();
        void trees.saveEdit(node);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          void trees.saveEdit(node);
        }
      }}
    >
      {field("direction", "Direction")}
      {field("text", "Text", true)}
      {edit.problem && (
        <p className="story-tree-note story-tree-problem" role="alert">
          {edit.problem}
        </p>
      )}
      <div className="tree-buttons">
        <button
          type="submit"
          className="button button-primary"
          disabled={edit.saving}
        >
          {edit.saving ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          className="button button-ghost"
          disabled={edit.saving}
          onClick={() => trees.discardEdit(node)}
        >
          Discard edit
        </button>
      </div>
    </form>
  );
}

function Onward({
  tree,
  nodes,
  label,
}: {
  tree: StoryTree;
  nodes: readonly TreeNode[];
  label: string;
}) {
  const { trees } = useServices();
  const id = useId();
  const names = namesApart(nodes);
  return (
    <>
      <h2 className="section-title" id={id}>
        {label}
      </h2>
      <ul className="rows tree-onward-list" aria-labelledby={id}>
        {nodes.map((node, index) => (
          <li key={node.id}>
            <button
              type="button"
              onClick={() => trees.go(tree.id, newestIn(tree, node.id))}
            >
              {names[index]}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------- requests

/** What of the path a request leaves out; nothing when it holds it all. */
function LeftOut({
  tree,
  request,
}: {
  tree: StoryTree;
  request: Pick<TreeRequest, "leftOut" | "shortened">;
}) {
  const { leftOut, shortened } = request;
  if (leftOut.length === 0 && shortened.length === 0) return null;
  const quoted = (ids: readonly string[]) =>
    nodeNames(tree, ids)
      .map((name) => `“${name}”`)
      .join(", ");
  return (
    <p className="tree-hint" data-left-out="">
      This path is longer than the model can read.{" "}
      {leftOut.length > 0 &&
        `The first part and the nearest ones are sent. Left out: ${quoted(leftOut)}. `}
      {shortened.length > 0 && `Sent only in part: ${quoted(shortened)}.`}
    </p>
  );
}

function RequestPanel({
  tree,
  request,
  target,
  state,
}: {
  tree: StoryTree;
  request: TreeRequest;
  target: string;
  state: string;
}) {
  const { input, parameters } = draftOf(request.request);
  const roles = {
    system: "Instructions",
    user: "Author",
    assistant: "Model",
  } as const;
  return (
    <section className="tree-panel context-viewer" aria-label="Request">
      <p className="tree-hint">
        {target} · {request.request.endpoint} · {request.request.url}
      </p>
      <LeftOut tree={tree} request={request} />
      {input?.kind === "chat" &&
        input.messages.map(({ role, content }, index) => (
          <SentPart
            // biome-ignore lint/suspicious/noArrayIndexKey: a request's messages never reorder
            key={index}
            label={roles[role]}
            kind={role}
            value={content}
            state={state}
          />
        ))}
      {input?.kind === "completion" && (
        <SentPart
          label="Prompt"
          kind="prompt"
          value={input.prompt}
          state={state}
        />
      )}
      <SentPart
        label="Parameters (JSON)"
        kind="parameters"
        value={parameters}
        state={state}
        code
      />
    </section>
  );
}

/** The stored request that wrote a node. */
function SentRequest({
  tree,
  node,
  run,
}: {
  tree: StoryTree;
  node: TreeNode;
  run: NodeRun | undefined;
}) {
  const { trees } = useServices();
  const [found, setFound] = useState<
    | { readonly kind: "loading" }
    | { readonly kind: "none" }
    | { readonly kind: "problem"; readonly text: string }
    | { readonly kind: "sent"; readonly sent: StoredTreeRequest }
  >({ kind: "loading" });
  // A node asked for again has a new request as soon as that is stored, and
  // not another with each word that arrives.
  const requested = run?.requested ?? false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    let current = true;
    void trees.requestOf(tree.id, node.id).then((result) => {
      if (!current) return;
      setFound(
        result.match(
          (sent) => (sent ? { kind: "sent", sent } : { kind: "none" }),
          (text) => ({ kind: "problem", text }),
        ),
      );
    });
    return () => {
      current = false;
    };
  }, [trees, tree.id, node.id, requested]);
  switch (found.kind) {
    case "loading":
      return null;
    case "none":
      return (
        <p className="tree-hint">
          No model wrote this, so there is no request to show.
        </p>
      );
    case "problem":
      return (
        <p className="tree-hint" role="alert">
          {found.text}
        </p>
      );
    case "sent":
      return (
        <RequestPanel
          tree={tree}
          request={found.sent}
          target={found.sent.model}
          state="as sent"
        />
      );
  }
}

// ------------------------------------------------------------------ notice

/** What just happened in a tree, and what the writer can do about it. */
function TreeNoticeBar({
  tree,
  writable,
  onUndone,
}: {
  tree: StoryTree;
  writable: boolean;
  onUndone: () => void;
}) {
  const { trees } = useServices();
  const notice = useStore(trees.notices).get(tree.id);
  if (!notice) return null;
  return (
    <div
      className={
        notice.kind === "error"
          ? "tree-notice story-tree-problem"
          : "tree-notice"
      }
      role={notice.kind === "error" ? "alert" : "status"}
    >
      <p>{notice.text}</p>
      <div className="tree-buttons">
        {notice.undo && writable && (
          <button
            type="button"
            className="button"
            data-undo=""
            onClick={async () => {
              await trees.undoPrune(tree.id);
              if (!trees.notices.get().has(tree.id)) onUndone();
            }}
          >
            Undo
          </button>
        )}
        {notice.settings && (
          <Link
            to="/settings"
            search={{ section: "writing" }}
            className="button button-ghost"
          >
            Open Settings
          </Link>
        )}
        <button
          type="button"
          className="button button-ghost"
          onClick={() => trees.dismissNotice(tree.id)}
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- composer

function Composer({
  tree,
  place,
  path,
  fieldId,
}: {
  tree: StoryTree;
  place: string | null;
  path: readonly TreeNode[];
  fieldId: string;
}) {
  const { trees, generation } = useServices();
  const profile = useStore(generation.profile);
  const draft = useStore(trees.drafts).get(tree.id) ?? EMPTY_DRAFT;
  const prompt = useStore(trees.prompt);
  const [panel, setPanel] = useState<"prompt" | "request" | null>(null);
  const headingId = useId();
  const promptId = useId();
  // The request follows the typing without holding it up on a long path.
  const direction = useDeferredValue(draft.direction);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the service reads the place, prompt and model itself
  const preview = useMemo(
    () => trees.preview(tree, direction),
    [trees, tree, direction, place, prompt, profile],
  );
  const own = draft.text !== null;
  const empty = path.length === 0;
  const ready = own ? draft.text?.trim() !== "" : draft.direction.trim() !== "";
  const submit = () => {
    if (ready) void (own ? trees.addOwn(tree.id) : trees.send(tree.id));
  };
  const toggle = (which: "prompt" | "request") =>
    setPanel(panel === which ? null : which);
  return (
    <form
      className="tree-composer"
      data-open={empty ? undefined : ""}
      aria-label={empty ? "Begin" : "Go on"}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={(event) => {
        if (
          event.key === "Enter" &&
          (event.ctrlKey || event.metaKey) &&
          !(event.target instanceof Element && event.target.id === promptId)
        ) {
          event.preventDefault();
          submit();
        }
      }}
    >
      {tree.nodes.length === 0 && (
        <h2 className="page-title" id={headingId}>
          What do you want to write?
        </h2>
      )}
      {own && (
        <div className="field tree-own">
          <label htmlFor={fieldId}>What it is, if you like</label>
          <textarea
            id={fieldId}
            className="tree-own-direction"
            rows={1}
            value={draft.direction}
            onChange={(event) =>
              trees.setDraft(tree.id, {
                ...draft,
                direction: event.target.value,
              })
            }
          />
        </div>
      )}
      <ComposerBox
        // A new box for each kind, so the one just opened takes the focus.
        key={own ? "own" : "ask"}
        {...(own ? {} : { fieldId })}
        label={
          own
            ? "Your text"
            : empty
              ? "What do you want to write?"
              : "What comes next?"
        }
        placeholder={
          own
            ? "Write it here"
            : empty
              ? "A scene, a place, the rules of a magic, a person, ten premises…"
              : "What comes next?"
        }
        labelledBy={tree.nodes.length === 0 && !own ? headingId : undefined}
        value={own ? (draft.text ?? "") : draft.direction}
        // An empty tree is this box, and "Write it yourself" asks for one.
        autoFocus={own || tree.nodes.length === 0}
        onChange={(value) =>
          trees.setDraft(
            tree.id,
            own ? { ...draft, text: value } : { ...draft, direction: value },
          )
        }
        send={own ? "Add" : "Write"}
        blocked={ready ? null : "Write something first."}
        shortcut={keys("⌘↩", "Ctrl+Enter")}
        ariaShortcut={ARIA_SHORTCUTS.generate}
      >
        <button
          type="button"
          className="button button-ghost button-small"
          onClick={() =>
            trees.setDraft(tree.id, { ...draft, text: own ? null : "" })
          }
        >
          {!own
            ? "Write it yourself"
            : draft.text
              ? "Discard your text"
              : "Let the model write it"}
        </button>
        {!own && (
          <>
            <button
              type="button"
              className="button button-ghost button-small"
              aria-expanded={panel === "prompt"}
              onClick={() => toggle("prompt")}
            >
              Instructions
            </button>
            <button
              type="button"
              className="button button-ghost button-small"
              aria-expanded={panel === "request"}
              onClick={() => toggle("request")}
            >
              Request
            </button>
          </>
        )}
        {!profile && !own && (
          <Link
            to="/settings"
            search={{ section: "writing" }}
            className="button button-ghost button-small"
          >
            Choose a Writing model
          </Link>
        )}
      </ComposerBox>
      {!own && preview.isOk() && (
        <LeftOut tree={tree} request={preview.value} />
      )}
      {panel === "prompt" && !own && (
        <div className="tree-panel field">
          <label htmlFor={promptId}>Instructions sent with every request</label>
          <textarea
            id={promptId}
            value={prompt}
            onChange={(event) => trees.setPrompt(event.target.value)}
          />
          <p className="field-hint">
            For every story tree in this world, in this browser. The Writing
            model’s guidance from Settings follows it.
          </p>
          {prompt !== DEFAULT_TREE_PROMPT && (
            <button
              type="button"
              className="text-action"
              onClick={() => trees.setPrompt(DEFAULT_TREE_PROMPT)}
            >
              Go back to the original
            </button>
          )}
        </div>
      )}
      {panel === "request" &&
        !own &&
        preview.match(
          (request) => (
            <RequestPanel
              tree={tree}
              request={request}
              target={profile ? labelOf(profile) : ""}
              state="to send"
            />
          ),
          (problem) => <p className="tree-hint tree-panel">{problem}</p>,
        )}
    </form>
  );
}
