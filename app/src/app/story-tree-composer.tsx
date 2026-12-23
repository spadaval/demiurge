/**
 * The box at the foot of a story tree's page (DESIGN.md, Story trees): what
 * comes next, asked of the model or written by hand.
 */

import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUp,
  Feather,
  Plus,
  SlidersHorizontal,
  Split,
  Square,
} from "lucide-react";
import { type KeyboardEvent, useDeferredValue, useMemo } from "react";
import { labelOf } from "~/generate/profile";
import { shortcutLabel } from "~/generate/shortcuts";
import { branchesFrom } from "~/trees/path";
import type { StoryTree, TreeNode } from "~/trees/records";
import { ComposerBox } from "./composer";
import { useServices, useStore } from "./hooks";
import type { PromptTab } from "./story-tree-prompt";
import { EMPTY_DRAFT } from "./story-trees";

export function StoryTreeComposer({
  tree,
  node,
  fieldId,
  onPrompt,
}: {
  tree: StoryTree;
  /** What this goes on from; none for a new start. */
  node: TreeNode | undefined;
  fieldId: string;
  onPrompt: (tab: PromptTab) => void;
}) {
  const { trees, generation } = useServices();
  const profile = useStore(generation.profile);
  const draft = useStore(trees.drafts).get(tree.id) ?? EMPTY_DRAFT;
  const instructions = useStore(trees.prompt);
  // What was asked is open to be changed, and has a button of its own.
  const asking = useStore(trees.again).has(node?.id ?? "");
  const writing = useStore(trees.runs).get(node?.id ?? "")?.state === "writing";
  const { text, own } = draft;
  // The request follows the typing without holding it up on a long story.
  const asked = useDeferredValue(own ? "" : text);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the service reads the place, instructions and model itself
  const preview = useMemo(
    () => trees.preview(tree, asked),
    [trees, tree, asked, node, instructions, profile],
  );
  const tooLong =
    !own &&
    preview.isOk() &&
    preview.value.leftOut.length + preview.value.shortened.length > 0;
  const typed = text.trim() !== "";
  const goesOn = !typed && !own && node !== undefined;
  const ready = !writing && (typed || (goesOn && !asking));
  const forks = node !== undefined && branchesFrom(tree, node.id).length > 0;
  const submit = () => {
    if (!ready) return;
    void (own ? trees.addOwn(tree.id) : trees.send(tree.id));
    // The button pressed is another one now, and a space there would press
    // it. A phone's keyboard stays down.
    if (!window.matchMedia("(pointer: coarse)").matches)
      document.getElementById(fieldId)?.focus({ preventScroll: true });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    // Enter on a button presses it.
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    // A prompt is a line, so Enter sends it. Writing has lines of its own,
    // and so does a phone's keyboard, which has no Shift+Enter.
    const plain =
      !own &&
      !event.shiftKey &&
      !event.altKey &&
      typed &&
      !window.matchMedia("(pointer: coarse)").matches;
    if (!event.ctrlKey && !event.metaKey && !plain) return;
    event.preventDefault();
    submit();
  };
  const label = own
    ? node
      ? "Write what comes next yourself"
      : "Write the first piece yourself"
    : node === undefined
      ? "What do you want to write?"
      : forks
        ? "What else could happen from here?"
        : "What happens next?";
  const action = own
    ? { word: "Add", icon: Plus }
    : !goesOn
      ? { word: "Write", icon: ArrowUp }
      : forks
        ? { word: "Another way", icon: Split }
        : { word: "Continue", icon: ArrowRight };
  return (
    <form
      className="tree-composer"
      aria-label={node ? "Go on" : "Begin"}
      data-own={own || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={onKeyDown}
    >
      {tooLong && (
        <p className="field-hint" data-left-out="">
          This story is longer than the model can read, so some of it won’t be
          sent.{" "}
          <button
            type="button"
            className="text-action"
            onClick={() => onPrompt("next")}
          >
            See what is left out
          </button>
        </p>
      )}
      <ComposerBox
        label={label}
        fieldId={fieldId}
        value={text}
        autoFocus={tree.nodes.length === 0}
        onChange={(next) => trees.setDraft(tree.id, { own, text: next })}
        send={action.word}
        named={action.icon}
        blocked={
          ready
            ? null
            : asking && !typed
              ? "Send or cancel the changed request first"
              : "Write something first"
        }
        shortcut={
          own || goesOn
            ? shortcutLabel("generate")
            : "Enter; Shift+Enter for a new line"
        }
        ariaShortcut="Control+Enter Meta+Enter"
        instead={
          writing ? (
            <button
              type="button"
              className="button"
              title="Stop writing (Esc)"
              aria-keyshortcuts="Escape"
              onClick={() => node && void trees.stop(node.id)}
            >
              <Square size={16} fill="currentColor" aria-hidden="true" />
              Stop
            </button>
          ) : undefined
        }
      >
        <button
          type="button"
          className="button button-ghost button-small"
          aria-label="Write it myself"
          aria-pressed={own}
          title={
            own
              ? "Ask the model instead"
              : "Write this piece yourself, without the model"
          }
          onClick={() => {
            trees.setDraft(tree.id, { text, own: !own });
            document.getElementById(fieldId)?.focus();
          }}
        >
          <Feather size={16} aria-hidden="true" />
          <span>Write it myself</span>
        </button>
        <button
          type="button"
          className="button button-ghost button-small"
          data-tool="instructions"
          aria-label="Instructions"
          title="What the model is told: your instructions and the next request"
          onClick={() => onPrompt("instructions")}
        >
          <SlidersHorizontal size={16} aria-hidden="true" />
          <span>Instructions</span>
        </button>
        {!own && (
          <Link
            to="/settings"
            search={{ section: "writing" }}
            className="tree-model"
            title="The model that writes. Change it in Settings."
          >
            {profile ? profile.model || labelOf(profile) : "Choose a model"}
          </Link>
        )}
      </ComposerBox>
    </form>
  );
}
