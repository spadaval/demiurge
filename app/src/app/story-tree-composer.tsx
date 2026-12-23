/**
 * The box at the foot of a story tree's page (DESIGN.md, Story trees): what
 * comes next, asked of the model or written by hand.
 */

import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Feather,
  Plus,
  SendHorizontal,
  SlidersHorizontal,
  Split,
  Square,
} from "lucide-react";
import { type KeyboardEvent, useDeferredValue, useMemo } from "react";
import { shortcutLabel } from "~/generate/shortcuts";
import { branchesFrom } from "~/trees/path";
import type { StoryTree, TreeNode } from "~/trees/records";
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
    if (ready) void (own ? trees.addOwn(tree.id) : trees.send(tree.id));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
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
  const Icon = own
    ? Plus
    : !goesOn
      ? SendHorizontal
      : forks
        ? Split
        : ArrowRight;
  const action = own
    ? "Add"
    : !goesOn
      ? "Write"
      : forks
        ? "Another way"
        : "Continue";
  return (
    <form
      className="tree-composer"
      aria-label={node ? "Go on" : "Begin"}
      data-own={own || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {tooLong && (
        <p className="tree-hint" data-left-out="">
          This story is longer than the model can read, so some of it won’t be
          sent.{" "}
          <button
            type="button"
            className="tree-link"
            onClick={() => onPrompt("next")}
          >
            See what is left out
          </button>
        </p>
      )}
      <div className="tree-composer-box">
        <textarea
          id={fieldId}
          aria-label={label}
          placeholder={label}
          rows={1}
          value={text}
          // biome-ignore lint/a11y/noAutofocus: an empty tree is this box
          autoFocus={tree.nodes.length === 0}
          onChange={(event) =>
            trees.setDraft(tree.id, { own, text: event.target.value })
          }
          onKeyDown={onKeyDown}
        />
        <div className="tree-composer-bar">
          <button
            type="button"
            className="tree-tool"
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
            <Feather size={15} aria-hidden="true" />
            <span>Write it myself</span>
          </button>
          <button
            type="button"
            className="tree-tool"
            aria-label="Instructions"
            title="What the model is told: your instructions and the next request"
            onClick={() => onPrompt("instructions")}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            <span>Instructions</span>
          </button>
          {!own && (
            <Link
              to="/settings"
              search={{ section: "writing" }}
              className="tree-model"
              title="The model that writes. Change it in Settings."
            >
              {profile ? (profile.model ?? profile.name) : "Choose a model"}
            </Link>
          )}
          {writing ? (
            <button
              type="button"
              className="button tree-send"
              title="Stop writing (Esc)"
              aria-keyshortcuts="Escape"
              onClick={() => node && void trees.stop(node.id)}
            >
              <Square size={13} fill="currentColor" aria-hidden="true" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              className="button button-primary tree-send"
              disabled={!ready}
              title={
                own
                  ? `Add it (${shortcutLabel("generate")})`
                  : goesOn
                    ? `Let the model go on from here${forks ? ", beside what already follows" : ""} (${shortcutLabel("generate")})`
                    : "Write it (Enter; Shift+Enter for a new line)"
              }
            >
              {action}
              <Icon size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
