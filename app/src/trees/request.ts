/**
 * The request a story tree sends: the writer's prompt, the path from the
 * tree's first node to where they are, and the new direction. It is pure, so
 * the page can show the request before it goes. Nothing outside the path is
 * ever passed in, which is what keeps other branches out.
 *
 * As chat, each direction is a user turn and each text the model's reply.
 * Turns of one role in a row are joined, because many chat templates refuse
 * them. As raw completion, the path is one document of headed parts, ending
 * where the new text goes.
 *
 * When the path is longer than the model can read, the first node and the
 * nearest nodes are kept, and the ones between are left out. If even the
 * first and the last don't fit, their text is shortened: the first keeps its
 * beginning and the last its end. A direction is never cut.
 */

import { err, ok, type Result } from "neverthrow";
import {
  buildRequest,
  estimateTokens,
  framingReserve,
  replyRoom,
} from "../llm/client";
import type {
  BackendProfile,
  JsonObject,
  JsonValue,
  LlmInput,
  LlmRequest,
  TextMessage,
} from "../llm/types";
import type { NodeWriting } from "./store";

export const DEFAULT_TREE_PROMPT = `You write with an author who is trying out ideas before any of them is settled. Each message from them is a direction. Write the thing it asks for.

- Give the piece itself, and nothing around it: no greeting, no remark about the request, no summary, no closing question or offer.
- Let the direction decide the form. A scene is prose that happens on the page. A place is what it is like to be there and what is wrong with it. Rules are stated plainly, with their costs and limits. A character is a particular person, not a list of traits. Several premises are a numbered list, each one different in kind. For anything else, use the form an author would expect.
- Follow any length, number, tense, point of view or tone the direction names.
- What came earlier is settled for this branch. Build on it, stay consistent with it, and don't repeat it. If the direction changes something, the change wins.
- Where the direction leaves a choice open, make one. Prefer a specific, unexpected detail to a familiar one.
- If the direction is a question, answer it.`;

/** How many ideas to ask for at once: enough to choose from at a glance. */
const IDEAS = 5;
/** Longer than any idea should be; a model that rambles is cut here. */
const IDEA_LENGTH = 300;

const SUGGEST_PROMPT = `You help an author who is stuck decide what happens next. You offer ideas for the next page. You never write the page.

- Each idea is one sentence of at most 25 words that says what happens, concretely: who does what, what changes, what it costs.
- Make the ideas differ in kind, not in detail: a different person acts, a different thing goes wrong, a different truth comes out.
- Stay consistent with everything written so far.
- Reply with the ideas alone, one on each line. No numbers, no headings, nothing before or after them.`;

/**
 * What to send to be given ideas for what follows `path`. It is laid out as a
 * request for a page is, so it is cut the same way when it is too long.
 */
export const buildIdeasRequest = (input: {
  readonly profile: BackendProfile;
  readonly path: readonly PathNode[];
  /** What the author already has here. */
  readonly taken: readonly string[];
  /** What was suggested here and not wanted. */
  readonly passed: readonly string[];
}): Result<TreeRequest, TreeRequestError> => {
  const listed = (head: string, ideas: readonly string[]) =>
    ideas.length > 0 && `${head}\n${ideas.map((i) => `- ${i}`).join("\n")}`;
  return buildTreeRequest({
    profile: input.profile,
    prompt: SUGGEST_PROMPT,
    path: input.path,
    direction: [
      input.path.length > 0
        ? `Suggest ${IDEAS} different things that could happen next.`
        : `Suggest ${IDEAS} different ideas a story could start from.`,
      listed("I already have these, so suggest others:", input.taken),
      listed(
        "I passed over these. Suggest something of another kind:",
        input.passed,
      ),
    ]
      .filter(Boolean)
      .join("\n\n"),
  });
};

/**
 * The ideas in a reply, however the model set them out. While it is still
 * arriving, the last line may not be whole, so it waits.
 */
export function readIdeas(reply: string, whole: boolean): string[] {
  const text = reply.replace(/<think>[\s\S]*?(<\/think>|$)/g, "");
  const lines = (whole ? text : text.slice(0, text.lastIndexOf("\n") + 1))
    .split("\n")
    .map((line) => line.trim())
    // JSON's own lines, a code fence, a heading or an introduction.
    .filter((line) => /[\p{L}\p{N}]/u.test(line) && !/^(#|```)|:$/.test(line));
  const marked = /^([-*•–]|\(?\d+[.):])\s+/;
  // Among a list's own lines, one without its mark is talk around it.
  const items = lines.filter((line) => marked.test(line));
  const ideas = (items.length > 1 ? items : lines).map((line) =>
    line
      .replace(marked, "")
      .replace(/\*\*|__/g, "")
      .replace(/^["“[]+|["”\],]+$/g, "")
      .trim()
      .slice(0, IDEA_LENGTH),
  );
  return [...new Set(ideas)].filter(Boolean).slice(0, IDEAS * 2);
}

/** One node of the path, with its ID to say what was left out. */
export type PathNode = NodeWriting & { readonly id: string };

export type TreeRequest = {
  readonly request: LlmRequest;
  /** Nodes of the path that didn't fit, first to last. */
  readonly leftOut: readonly string[];
  /** Nodes whose text was cut to fit. */
  readonly shortened: readonly string[];
};

export type TreeRequestError = {
  readonly kind: "too_long";
  /** What the prompt and the direction alone need, and what there is. */
  readonly needed: number;
  readonly limit: number;
  readonly unit: string;
};

export interface TreeRequestInput {
  readonly profile: BackendProfile;
  readonly prompt: string;
  /** From the first node to the one being continued; empty for a first node. */
  readonly path: readonly PathNode[];
  readonly direction: string;
}

/** Room for a path when the model's context size isn't set, in characters. */
const DEFAULT_LIMIT = 16_000;
/** The least of a cut text worth sending, in characters. */
const SHORTEST = 200;
const TURN_FRAMING = 8;

const GAP = "[Part of what came between is left out here.]";
const CUT = "[…]";
const GIVEN = "What I have so far:";

const DIRECTION_HEAD = "### Direction";
const TEXT_HEAD = "### Text";

type Piece = NodeWriting & {
  /** Nodes just before this one were left out. */
  readonly gap?: boolean;
};

export function buildTreeRequest(
  input: TreeRequestInput,
): Result<TreeRequest, TreeRequestError> {
  const { profile, path } = input;
  const { limit, unit, size } = budgetOf(profile);
  const lay = (pieces: readonly Piece[]) => layOut(input, pieces);
  const used = (pieces: readonly Piece[]) => inputSize(lay(pieces), size);
  const fits = (pieces: readonly Piece[]) => used(pieces) <= limit;

  const done = (
    pieces: readonly Piece[],
    leftOut: readonly string[],
    shortened: readonly string[] = [],
  ) => {
    const request = buildRequest(profile, lay(pieces), {
      stream: true,
      ...stopFor(profile),
    });
    return ok({ request, leftOut, shortened });
  };

  if (!fits([])) {
    return err({ kind: "too_long", needed: used([]), limit, unit });
  }
  if (fits(path)) return done(path, []);

  // The path doesn't fit, so it has at least one node.
  const first = path[0] as PathNode;
  const last = path[path.length - 1] as PathNode;
  const between = path.slice(1, -1);
  const gap = between.length > 0;

  // The nearest nodes, for as long as they and the first one fit.
  let kept = 0;
  const withKept = (n: number): Piece[] => {
    const near = path.slice(path.length - 1 - n);
    const [nearest, ...rest] = near;
    return [
      first,
      { ...(nearest as PathNode), gap: n < between.length },
      ...rest,
    ];
  };
  if (path.length > 1 && fits(withKept(0))) {
    while (kept < between.length && fits(withKept(kept + 1))) kept++;
    return done(
      withKept(kept),
      between.slice(0, between.length - kept).map(({ id }) => id),
    );
  }

  const leftOut = between.map(({ id }) => id);
  if (path.length === 1) {
    const cut = longest(last.text, (n) => fits([endOf(last, n)]));
    return cut === null
      ? err({ kind: "too_long", needed: used([endOf(last, 0)]), limit, unit })
      : done([endOf(last, cut)], [], [last.id]);
  }
  const pair = (start: number, end: number): Piece[] => [
    startOf(first, start),
    { ...endOf(last, end), gap },
  ];
  const floor = Math.min(SHORTEST, first.text.length);
  // The last node matters most to what comes next, so it is cut only when
  // the shortest useful piece of the first leaves too little room for it.
  const end = longest(last.text, (n) => fits(pair(floor, n)));
  if (end === null) {
    return err({ kind: "too_long", needed: used(pair(0, 0)), limit, unit });
  }
  const start = longest(first.text, (n) => fits(pair(n, end))) ?? floor;
  return done(pair(start, end), leftOut, [
    ...(start < first.text.length ? [first.id] : []),
    ...(end < last.text.length ? [last.id] : []),
  ]);
}

function budgetOf(profile: BackendProfile) {
  if (!profile.contextTokens) {
    return {
      limit: DEFAULT_LIMIT,
      unit: "characters",
      size: (text: string) => text.length,
    };
  }
  const { contextTokens } = profile;
  return {
    limit: Math.max(
      0,
      contextTokens - replyRoom(contextTokens) - framingReserve,
    ),
    unit: "tokens",
    size: estimateTokens,
  };
}

/**
 * The most characters of `text` that fit, or null when fewer than are worth
 * sending do. A text shorter than that counts only whole.
 */
function longest(text: string, fits: (n: number) => boolean): number | null {
  const least = Math.min(SHORTEST, text.length);
  if (!fits(least)) return null;
  let low = least;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

const LONE_START = /^[\uDC00-\uDFFF]/;
const LONE_END = /[\uD800-\uDBFF]$/;

const startOf = (node: PathNode, n: number): Piece =>
  n >= node.text.length
    ? node
    : {
        ...node,
        text: `${node.text.slice(0, n).replace(LONE_END, "")} ${CUT}`,
      };

const endOf = (node: PathNode, n: number): Piece =>
  n >= node.text.length
    ? node
    : {
        ...node,
        text: `${CUT} ${node.text
          .slice(node.text.length - n)
          .replace(LONE_START, "")}`,
      };

function layOut(input: TreeRequestInput, pieces: readonly Piece[]): LlmInput {
  const system = [input.prompt, input.profile.guidance]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join("\n\n");
  return input.profile.layout === "completion"
    ? {
        kind: "completion",
        prompt: asDocument(system, pieces, input.direction),
      }
    : { kind: "chat", messages: asChat(system, pieces, input.direction) };
}

function asChat(
  system: string,
  pieces: readonly Piece[],
  direction: string,
): TextMessage[] {
  const turns: TextMessage[] = [];
  const say = (role: TextMessage["role"], content: string) => {
    if (content.trim() === "") return;
    const before = turns[turns.length - 1];
    if (before?.role === role) {
      turns[turns.length - 1] = {
        role,
        content: `${before.content}\n\n${content}`,
      };
    } else turns.push({ role, content });
  };
  for (const piece of pieces) {
    if (piece.gap) say("user", GAP);
    say("user", piece.direction);
    // A conversation can't open with the model's turn: writing the author
    // began with, asked of nobody, is theirs to hand over.
    if (turns.length === 0 && piece.text.trim() !== "") {
      say("user", `${GIVEN}\n\n${piece.text}`);
    } else say("assistant", piece.text);
  }
  say("user", direction);
  return system === ""
    ? turns
    : [{ role: "system", content: system }, ...turns];
}

function asDocument(
  system: string,
  pieces: readonly Piece[],
  direction: string,
): string {
  const parts = system === "" ? [] : [system];
  const add = (head: string, body: string) => {
    if (body.trim() !== "") parts.push(`${head}\n${body}`);
  };
  for (const piece of pieces) {
    if (piece.gap) parts.push(GAP);
    add(DIRECTION_HEAD, piece.direction);
    add(TEXT_HEAD, piece.text);
  }
  add(DIRECTION_HEAD, direction);
  return `${parts.join("\n\n")}\n\n${TEXT_HEAD}\n`;
}

/**
 * A raw completion runs on into a direction of its own once the text is
 * done, so it stops there, beside any stops the writer set.
 */
function stopFor(profile: BackendProfile) {
  if (profile.layout !== "completion") return {};
  const { stop } = profile.sampler;
  const own = Array.isArray(stop) ? stop : [];
  return { sampler: { stop: [...own, `\n${DIRECTION_HEAD}`] } };
}

function inputSize(input: LlmInput, size: (text: string) => number): number {
  if (input.kind === "completion") return size(input.prompt);
  return input.messages.reduce(
    (sum, { content }) => sum + size(content ?? "") + TURN_FRAMING,
    0,
  );
}

// ------------------------------------------------------------ stored requests

/**
 * What is kept of a node's request, in the `requests` collection under
 * `treeRequestId`. It holds no key: `LlmRequest` never does.
 */
export type StoredTreeRequest = TreeRequest & {
  /** What the writer called the model then. */
  readonly model: string;
};

/** One request per node: a node that is asked for again replaces its own. */
export const treeRequestId = (tree: string, node: string) =>
  `tree/${tree}/${node}`;

export const TREE_REQUEST_VERSION = 1;

export const storeTreeRequest = (sent: StoredTreeRequest): JsonObject => ({
  version: TREE_REQUEST_VERSION,
  kind: "story-tree",
  request: sent.request,
  leftOut: [...sent.leftOut],
  shortened: [...sent.shortened],
  model: sent.model,
});

const isObject = (value: JsonValue | undefined): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const strings = (value: JsonValue | undefined): string[] =>
  Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];

/** A stored request, or null when it isn't one this build can read. */
export function readTreeRequest(value: JsonValue): StoredTreeRequest | null {
  if (
    !isObject(value) ||
    value.version !== TREE_REQUEST_VERSION ||
    value.kind !== "story-tree" ||
    typeof value.model !== "string" ||
    !isObject(value.request)
  ) {
    return null;
  }
  const { profile, endpoint, url, body } = value.request;
  if (
    typeof profile !== "string" ||
    (endpoint !== "chat" && endpoint !== "completion") ||
    typeof url !== "string" ||
    !isObject(body)
  ) {
    return null;
  }
  return {
    request: { profile, endpoint, url, body },
    leftOut: strings(value.leftOut),
    shortened: strings(value.shortened),
    model: value.model,
  };
}
