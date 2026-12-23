/**
 * What the model is told, in one dialog (DESIGN.md, Story trees): the
 * instructions every request carries, what the next one would send, and what
 * was sent for the open piece.
 */

import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { draftOf } from "~/generate/draft";
import { labelOf } from "~/generate/profile";
import { SentPart } from "~/generate/slip-parts";
import { nodeName } from "~/trees/path";
import type { StoryTree, TreeNode } from "~/trees/records";
import {
  DEFAULT_TREE_PROMPT,
  type StoredTreeRequest,
  type TreeRequest,
} from "~/trees/request";
import { useServices, useStore } from "./hooks";
import { EMPTY_DRAFT, type NodeRun, nodeNames } from "./story-trees";

export type PromptTab = "instructions" | "next" | "sent";

export function StoryTreePrompt({
  tree,
  node,
  tab,
  onTab,
  onClose,
}: {
  tree: StoryTree;
  /** The open piece; none at the start. */
  node: TreeNode | undefined;
  tab: PromptTab;
  onTab: (tab: PromptTab) => void;
  onClose: () => void;
}) {
  const { trees } = useServices();
  const dialog = useRef<HTMLDialogElement>(null);
  const run = useStore(trees.runs).get(node?.id ?? "");
  const id = useId();
  const writable = !trees.readOnly && !tree.removed;
  // Closed before it leaves the page, so the focus goes back to its opener.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Not on Close, where a dialog would put it.
    element?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    return () => element?.close();
  }, []);
  const tabs: readonly { readonly tab: PromptTab; readonly name: string }[] = [
    ...(writable
      ? ([
          { tab: "instructions", name: "Instructions" },
          { tab: "next", name: "Next request" },
        ] as const)
      : []),
    ...(node ? ([{ tab: "sent", name: "Sent for this piece" }] as const) : []),
  ];
  return (
    <dialog
      ref={dialog}
      className="tree-dialog"
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A press on the backdrop lands on the dialog itself.
      onClick={(event) => event.target === event.currentTarget && onClose()}
      // The page's own keys (Escape, undo) don't reach through it.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="tree-dialog-body">
        <header>
          <h2 id={id}>What the model is told</h2>
          <button
            type="button"
            className="tree-icon"
            aria-label="Close"
            title="Close (Esc)"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        {/* biome-ignore lint/a11y/useSemanticElements: a switch of views, not a form's fieldset */}
        <div className="tree-dialog-tabs" role="group" aria-label="Show">
          {tabs.map((each) => (
            <button
              key={each.tab}
              type="button"
              aria-pressed={tab === each.tab}
              onClick={() => onTab(each.tab)}
            >
              {each.name}
            </button>
          ))}
        </div>
        {tab === "instructions" && <Instructions />}
        {tab === "next" && <NextRequest tree={tree} node={node} />}
        {tab === "sent" && node && (
          <SentRequest key={node.id} tree={tree} node={node} run={run} />
        )}
      </div>
    </dialog>
  );
}

function Instructions() {
  const { trees } = useServices();
  const prompt = useStore(trees.prompt);
  const id = useId();
  return (
    <section>
      <p className="tree-hint" id={id}>
        Sent first with everything you ask for, in every story tree of this
        world. Saved as you type, in this browser.
      </p>
      <textarea
        className="tree-field"
        aria-label="Instructions"
        aria-describedby={id}
        value={prompt}
        onChange={(event) => trees.setPrompt(event.target.value)}
      />
      {prompt !== DEFAULT_TREE_PROMPT && (
        <button
          type="button"
          className="button"
          onClick={() => trees.setPrompt(DEFAULT_TREE_PROMPT)}
        >
          Restore the original
        </button>
      )}
    </section>
  );
}

function NextRequest({
  tree,
  node,
}: {
  tree: StoryTree;
  node: TreeNode | undefined;
}) {
  const { trees, generation } = useServices();
  const profile = useStore(generation.profile);
  const draft = useStore(trees.drafts).get(tree.id) ?? EMPTY_DRAFT;
  const asked = draft.own ? "" : draft.text;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the service reads the place and model itself
  const preview = useMemo(
    () => trees.preview(tree, asked),
    [trees, tree, asked, node, profile],
  );
  return (
    <section>
      <p className="tree-hint">
        {node
          ? `What would be sent now, to go on from “${nodeName(node)}”.`
          : "What would be sent now."}
      </p>
      {preview.match(
        (request) => (
          <RequestParts
            tree={tree}
            request={request}
            target={profile ? labelOf(profile) : ""}
            state="to send"
          />
        ),
        (problem) => (
          <p className="tree-hint">{problem}</p>
        ),
      )}
    </section>
  );
}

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
      This story is longer than the model can read.{" "}
      {leftOut.length > 0 &&
        `The first piece and the nearest ones are sent. Left out: ${quoted(leftOut)}. `}
      {shortened.length > 0 && `Sent only in part: ${quoted(shortened)}.`}
    </p>
  );
}

function RequestParts({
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
    user: "You",
    assistant: "Model",
  } as const;
  return (
    <div className="context-viewer">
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
      <p className="tree-hint">
        {target} · {request.request.endpoint} · {request.request.url}
      </p>
    </div>
  );
}

/** The stored request that wrote a piece. */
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
  // A piece asked for again has a new request as soon as that is stored, and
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
        <RequestParts
          tree={tree}
          request={found.sent}
          target={found.sent.model}
          state="as sent"
        />
      );
  }
}
