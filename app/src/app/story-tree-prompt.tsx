/**
 * What the model is told, in one dialog (DESIGN.md, Story trees): the
 * instructions every request carries, what the next one would send, and what
 * was sent for the open piece.
 */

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
import { Dialog } from "./dialog";
import { useServices, useStore } from "./hooks";
import { Segmented } from "./segmented";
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
  const run = useStore(trees.runs).get(node?.id ?? "");
  const body = useRef<HTMLDivElement>(null);
  const writable = !trees.readOnly && !tree.removed;
  // Not on Close, where a dialog would put it.
  useLayoutEffect(() => {
    body.current?.querySelector<HTMLElement>("input:checked")?.focus();
  }, []);
  const tabs: readonly { readonly value: PromptTab; readonly label: string }[] =
    [
      ...(writable
        ? ([
            { value: "instructions", label: "Instructions" },
            { value: "next", label: "Next request" },
          ] as const)
        : []),
      ...(node ? ([{ value: "sent", label: "What was sent" }] as const) : []),
    ];
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keeps the page's own keys (Escape, undo) from reaching through the dialog
    <div onKeyDown={(event) => event.stopPropagation()}>
      <Dialog title="What the model is told" onClose={onClose} wide easy>
        <div className="tree-prompt" ref={body}>
          {tabs.length > 1 && (
            <fieldset>
              <legend className="visually-hidden">Show</legend>
              <Segmented options={tabs} value={tab} onChange={onTab} />
            </fieldset>
          )}
          {tab === "instructions" && <Instructions />}
          {tab === "next" && <NextRequest tree={tree} node={node} />}
          {tab === "sent" && node && (
            <SentRequest key={node.id} tree={tree} node={node} run={run} />
          )}
        </div>
      </Dialog>
    </div>
  );
}

function Instructions() {
  const { trees } = useServices();
  const prompt = useStore(trees.prompt);
  const id = useId();
  return (
    <section>
      <p className="field-hint" id={id}>
        Sent first with every request, in every story tree of this world. Saved
        as you type, in this browser.
      </p>
      <textarea
        aria-label="Instructions"
        aria-describedby={id}
        value={prompt}
        onChange={(event) => trees.setPrompt(event.target.value)}
      />
      {prompt !== DEFAULT_TREE_PROMPT && (
        <button
          type="button"
          className="button button-small"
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
      <p className="field-hint">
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
          <p className="field-hint">{problem}</p>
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
    <p className="field-hint" data-left-out="">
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
      <p className="field-hint">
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
