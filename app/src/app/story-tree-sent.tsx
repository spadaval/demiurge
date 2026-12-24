/**
 * What was sent to the model for one page, in a dialog (DESIGN.md, Story
 * trees).
 */

import { useEffect, useState } from "react";
import { draftOf } from "~/generate/draft";
import { SentPart } from "~/generate/slip-parts";
import type { StoryTree, TreeNode } from "~/trees/records";
import type { StoredTreeRequest, TreeRequest } from "~/trees/request";
import { Dialog } from "./dialog";
import { useServices, useSlow, useStore } from "./hooks";
import { type NodeRun, nodeNames } from "./story-trees";
import { SYNC_WORDS } from "./sync-words";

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
  const run = useStore(trees.runs).get(node.id);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keeps the page's own keys (Escape, undo) from reaching through the dialog
    <div onKeyDown={(event) => event.stopPropagation()}>
      <Dialog title="What was sent for this page" onClose={onClose} wide easy>
        <div className="tree-sent">
          <SentRequest key={node.id} tree={tree} node={node} run={run} />
        </div>
      </Dialog>
    </div>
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
    <p className="field-hint" data-left-out="">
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
      <p className="field-hint">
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
  const slow = useSlow(found.kind === "loading");
  switch (found.kind) {
    case "loading":
      return slow ? <p className="field-hint">{SYNC_WORDS.fetching}</p> : null;
    case "none":
      return (
        <p className="field-hint">
          No model wrote this, so there is no request to show.
        </p>
      );
    case "problem":
      return (
        <p className="field-hint" role="alert">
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
