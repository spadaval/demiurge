/**
 * What was sent to the model for one page, in a dialog (DESIGN.md, Story
 * trees).
 */

import { X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { draftOf } from "~/generate/draft";
import { SentPart } from "~/generate/slip-parts";
import type { StoryTree, TreeNode } from "~/trees/records";
import type { StoredTreeRequest, TreeRequest } from "~/trees/request";
import { useServices, useStore } from "./hooks";
import { type NodeRun, nodeNames } from "./story-trees";

export function StoryTreeSent({
  tree,
  node,
  onClose,
}: {
  tree: StoryTree;
  node: TreeNode;
  onClose: () => void;
}) {
  const { trees } = useServices();
  const dialog = useRef<HTMLDialogElement>(null);
  const run = useStore(trees.runs).get(node.id);
  const id = useId();
  // Closed before it leaves the page, so the focus goes back to its opener.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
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
          <h2 id={id}>What was sent for this page</h2>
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
        <SentRequest key={node.id} tree={tree} node={node} run={run} />
      </div>
    </dialog>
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
        `The first page and the nearest ones are sent. Left out: ${quoted(leftOut)}. `}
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

/** The stored request that wrote a page. */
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
  // A page asked for again has a new request as soon as that is stored, and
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
