/**
 * What happens next (DESIGN.md, Story trees): the one list at the end of
 * every page of a story tree. It has the pages that follow, the ideas nobody
 * has written yet, a field for another idea, and ideas from the model when
 * the writer asks for some. Having an idea and writing its page are separate
 * acts, and only the second uses the Writing model.
 */

import {
  ArrowRight,
  Feather,
  FileText,
  Lightbulb,
  LoaderCircle,
  Pencil,
  Plus,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import {
  type KeyboardEvent,
  useDeferredValue,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { shortcutLabel } from "~/generate/shortcuts";
import { isIdea, namesApart, nodeCount, waysFrom } from "~/trees/path";
import type { StoryTree, TreeNode } from "~/trees/records";
import { focusOnOpen } from "./focus-keeper";
import { useServices, useStore } from "./hooks";
import { type MenuItem, useMenu } from "./menu";

const icon = { size: 16, "aria-hidden": true } as const;

export function StoryTreeNext({
  tree,
  node,
  fieldId,
  writable,
  itemsOf,
  onGo,
  onDelete,
}: {
  tree: StoryTree;
  /** The page they follow; none for ways to start. */
  node: TreeNode | undefined;
  fieldId: string;
  writable: boolean;
  /** What can be done to a page or an idea, wherever its menu opens. */
  itemsOf: (node: string) => readonly MenuItem[];
  onGo: (node: string) => void;
  onDelete: (node: string) => void;
}) {
  const { trees } = useServices();
  const menu = useMenu();
  const runs = useStore(trees.runs);
  const title = useId();
  const ways = useMemo(() => waysFrom(tree, node?.id ?? null), [tree, node]);
  const names = namesApart(ways.map((way) => way.node));
  if (!writable && ways.length === 0) return null;
  return (
    <section className="tree-next" aria-labelledby={title} tabIndex={-1}>
      <h2 id={title} className="section-title">
        {node ? "What happens next" : "Ways to start"}
      </h2>
      {ways.length > 0 && (
        <ul>
          {ways.map((way, index) => {
            const run = runs.get(way.node.id);
            return (
              <li
                key={way.node.id}
                {...menu.context(names[index] ?? "", () =>
                  itemsOf(way.node.id),
                )}
              >
                {isIdea(way.node) && run?.state !== "writing" ? (
                  <Idea
                    tree={tree}
                    node={way.node}
                    failed={run !== undefined}
                    writable={writable}
                    onGo={onGo}
                    onDelete={onDelete}
                  />
                ) : (
                  <button
                    type="button"
                    className="tree-way"
                    onClick={() => onGo(way.node.id)}
                  >
                    {run?.state === "writing" ? (
                      <LoaderCircle {...icon} className="tree-spin" />
                    ) : (
                      <FileText {...icon} />
                    )}
                    <span>{names[index]}</span>
                    {way.versions > 1 && <small>{way.versions} versions</small>}
                    <ArrowRight {...icon} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {menu.node}
      {writable && <AddIdea tree={tree} node={node} fieldId={fieldId} />}
      {writable && <Offered tree={tree} />}
    </section>
  );
}

/** An idea with no page: open it, change it, write it, or throw it away. */
function Idea({
  tree,
  node,
  failed,
  writable,
  onGo,
  onDelete,
}: {
  tree: StoryTree;
  node: TreeNode;
  /** Writing it was tried, and nothing came. */
  failed: boolean;
  writable: boolean;
  onGo: (node: string) => void;
  onDelete: (node: string) => void;
}) {
  const { trees } = useServices();
  const [changing, setChanging] = useState(false);
  const Icon = failed ? TriangleAlert : Lightbulb;
  if (changing)
    return (
      <div className="tree-way" data-idea="">
        <Icon {...icon} />
        <IdeaField tree={tree} node={node} onClose={() => setChanging(false)} />
      </div>
    );
  return (
    <div className="tree-way" data-idea="" data-failed={failed || undefined}>
      <button
        type="button"
        className="tree-way-open"
        title={
          writable ? "Open it, to write its page yourself" : "Open this idea"
        }
        onClick={() => onGo(node.id)}
      >
        <Icon {...icon} />
        <span>
          {node.label || node.direction}
          {failed && <small> The writing failed</small>}
        </span>
      </button>
      {writable && (
        <span className="tree-way-actions">
          <button
            type="button"
            className="icon-button"
            aria-label={`Change the idea: ${node.direction}`}
            title="Change this idea"
            onClick={() => setChanging(true)}
          >
            <Pencil {...icon} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={`Delete the idea: ${node.direction}`}
            title="Delete this idea. You can undo it."
            onClick={() => onDelete(node.id)}
          >
            <Trash2 {...icon} />
          </button>
          <button
            type="button"
            className="button button-ghost button-small"
            aria-label={`Write: ${node.direction}`}
            title="Write a page for this idea now"
            onClick={() => void trees.regenerate(tree.id, node.id)}
          >
            <Feather {...icon} />
            Write
          </button>
        </span>
      )}
    </div>
  );
}

/** Runs once, as the field opens. */
export const caretToEnd = (field: HTMLTextAreaElement | null) => {
  focusOnOpen(field);
  field?.setSelectionRange(field.value.length, field.value.length);
};

/**
 * An idea's own words, open for typing. Enter or leaving saves them, and
 * Escape puts them back. An idea can't be emptied: Delete is for that.
 */
export function IdeaField({
  tree,
  node,
  onClose,
}: {
  tree: StoryTree;
  node: TreeNode;
  onClose: () => void;
}) {
  const { trees } = useServices();
  const edit = useStore(trees.edits).get(node.id);
  const closed = useRef(false);
  // It is an edit like any other, so leaving the app waits for it too.
  useLayoutEffect(
    () => trees.edit(tree.id, node.id),
    [trees, tree.id, node.id],
  );
  // Done and Undo end the edit from outside, and the field goes with it.
  const had = useRef(false);
  useLayoutEffect(() => {
    if (edit) had.current = true;
    else if (had.current && !closed.current) {
      closed.current = true;
      onClose();
    }
  }, [edit, onClose]);
  const close = async (keep: boolean) => {
    if (closed.current) return;
    closed.current = true;
    if (keep && edit?.direction.trim()) {
      trees.changeEdit(node.id, { direction: edit.direction.trim() });
      await trees.saveEdit(node.id);
    } else trees.discardEdit(node.id);
    // Not saved: it stays open, with what is wrong under it.
    if (trees.edits.get().has(node.id)) closed.current = false;
    else onClose();
  };
  return (
    <span className="tree-idea-field">
      <textarea
        aria-label="This idea"
        rows={1}
        value={edit?.direction ?? node.direction}
        ref={caretToEnd}
        onChange={(event) =>
          trees.changeEdit(node.id, { direction: event.target.value })
        }
        onBlur={(event) => {
          // The whole window losing the focus is not leaving the field.
          if (document.activeElement !== event.target) void close(true);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (
            event.key !== "Escape" &&
            (event.key !== "Enter" || event.shiftKey)
          )
            return;
          event.preventDefault();
          void close(event.key === "Enter");
        }}
      />
      {edit?.problem && <span role="alert">{edit.problem}</span>}
    </span>
  );
}

function AddIdea({
  tree,
  node,
  fieldId,
}: {
  tree: StoryTree;
  node: TreeNode | undefined;
  fieldId: string;
}) {
  const { trees, generation } = useServices();
  const profile = useStore(generation.profile);
  const offered = useStore(trees.suggestions).has(tree.id);
  const text = useStore(trees.drafts).get(tree.id) ?? "";
  const typed = text.trim() !== "";
  // An empty tree is this field. Only as it opens.
  const [first] = useState(tree.nodes.length === 0);
  // The check follows the typing without holding it up on a long story.
  const asked = useDeferredValue(text);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the service reads the place and model itself
  const unsent = useMemo(
    () =>
      trees
        .preview(tree, asked)
        .map(({ leftOut, shortened }) => leftOut.length + shortened.length)
        .unwrapOr(0),
    [trees, tree, asked, node, profile],
  );
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (event.shiftKey || event.altKey) return;
    event.preventDefault();
    void (event.ctrlKey || event.metaKey
      ? trees.writeDraft(tree.id)
      : trees.addIdea(tree.id));
  };
  return (
    <>
      <form
        className="tree-add"
        onSubmit={(event) => {
          event.preventDefault();
          void trees.addIdea(tree.id);
          // Save goes once the field is empty. A phone's keyboard stays down.
          if (!window.matchMedia("(pointer: coarse)").matches)
            document.getElementById(fieldId)?.focus({ preventScroll: true });
        }}
      >
        <Plus {...icon} />
        <textarea
          id={fieldId}
          aria-label="Add an idea"
          placeholder="Add an idea…"
          rows={1}
          value={text}
          ref={first ? focusOnOpen : null}
          onChange={(event) => trees.setDraft(tree.id, event.target.value)}
          onKeyDown={onKeyDown}
        />
        {/* Once there are some, what asks for others is above them. */}
        {!typed && !offered && (
          <button
            type="button"
            className="button button-ghost button-small"
            title="Ask the Brainstorm model for a few ideas. It writes no pages."
            onClick={() => void trees.suggest(tree.id)}
          >
            <Sparkles {...icon} />
            Suggest
          </button>
        )}
        {typed && (
          <span className="tree-way-actions">
            <button
              type="submit"
              className="button button-ghost button-small"
              title="Keep this idea for later (Enter)"
            >
              Save
            </button>
            <button
              type="button"
              className="button button-primary button-small"
              title={`Write a page for it now (${shortcutLabel("generate")})`}
              onClick={() => void trees.writeDraft(tree.id)}
            >
              <Feather {...icon} />
              Write
            </button>
          </span>
        )}
      </form>
      {unsent > 0 && (
        <p className="field-hint" data-left-out="">
          This story is longer than the Writing model can read, so{" "}
          {nodeCount(unsent)} of it won’t be sent in full. The first page and
          the nearest ones are. A larger context window in Settings sends more.
        </p>
      )}
    </>
  );
}

/** Ideas from the Brainstorm model, which are the writer's only once kept. */
function Offered({ tree }: { tree: StoryTree }) {
  const { trees } = useServices();
  const offer = useStore(trees.suggestions).get(tree.id);
  const block = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const shown = offer !== undefined;
  // The button that was pressed is gone, and this one stands in for it.
  useLayoutEffect(() => {
    if (shown) button.current?.focus({ preventScroll: true });
  }, [shown]);
  const count = offer?.ideas.length;
  // They arrive below the fold on a phone. Followed only until the writer
  // turns to something else.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each one that arrives makes the block taller
  useLayoutEffect(() => {
    if (document.activeElement === button.current)
      block.current?.scrollIntoView({ block: "nearest" });
  }, [shown, count]);
  if (!offer) return null;
  const { state, ideas, problem } = offer;
  const asking = state === "asking";
  return (
    <div ref={block} className="tree-offered" aria-busy={asking || undefined}>
      <header>
        <output>
          {ideas.length > 0
            ? "Keep the ones you want. The rest go when you leave this page."
            : asking
              ? "Thinking of ideas…"
              : ""}
        </output>
        <button
          ref={button}
          type="button"
          className="button button-ghost button-small"
          title={
            asking
              ? "Stop, and keep the ideas that came"
              : "Ask for ideas of another kind, in place of these"
          }
          onClick={() =>
            asking ? trees.stopSuggesting(tree.id) : void trees.suggest(tree.id)
          }
        >
          {asking ? (
            <Square size={16} fill="currentColor" aria-hidden="true" />
          ) : (
            <Sparkles {...icon} />
          )}
          {asking ? "Stop" : "Suggest others"}
        </button>
      </header>
      {ideas.length > 0 && (
        <ul>
          {ideas.map((idea) => (
            <li key={idea} className="tree-way" data-offered="">
              <Sparkles {...icon} />
              <span>{idea}</span>
              <span className="tree-way-actions">
                <button
                  type="button"
                  className="button button-ghost button-small"
                  aria-label={`Keep: ${idea}`}
                  title="Add it to your ideas"
                  onClick={() => void trees.keep(tree.id, idea)}
                >
                  Keep
                </button>
                <button
                  type="button"
                  className="button button-ghost button-small"
                  aria-label={`Write: ${idea}`}
                  title="Keep it and write its page now"
                  onClick={() => void trees.keep(tree.id, idea, true)}
                >
                  <Feather {...icon} />
                  Write
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {problem && (
        <p className="story-tree-note story-tree-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
